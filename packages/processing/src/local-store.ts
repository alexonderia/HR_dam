import { createWriteStream, mkdirSync } from "node:fs";
import { mkdir, open, readFile, readdir, rename, stat, unlink } from "node:fs/promises";
import { dirname, join, resolve, posix } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import type { BlobStore, Task, TaskStore } from "./types.js";

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

// All mutations of a volume must be owned by one API process. Sharing this
// mutex across instances in that process also protects admission/idempotency.
const writes = new Map<string, Promise<void>>();

/** Local files and versioned JSON, with atomic rename and one writer process. */
export class LocalStore implements BlobStore {
  readonly directory: string;
  constructor(directory = process.env.GUEST_DATA_DIR || "var/guest") {
    this.directory = resolve(directory);
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    mkdirSync(join(this.directory, "files"), { recursive: true, mode: 0o700 });
    mkdirSync(join(this.directory, "records"), { recursive: true, mode: 0o700 });
    mkdirSync(join(this.directory, "staging"), { recursive: true, mode: 0o700 });
  }
  private filePath(key: string, area = "files") {
    if (!key || key.includes("\\") || key.split("/").some(part => !part || part === "." || part === ".." || /[\x00-\x1f:]/.test(part)))
      throw new Error("Invalid storage key");
    return join(this.directory, area, ...key.split("/"));
  }
  private async locked<T>(key: string, action: () => Promise<T>): Promise<T> {
    const path = this.filePath(key), previous = writes.get(path) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>(resolve => { release = resolve; });
    writes.set(path, next);
    await previous;
    try { return await action(); }
    finally { release(); if (writes.get(path) === next) writes.delete(path); }
  }
  private async commit(temporary: string, destination: string) {
    const file = await open(temporary, "r+");
    try { await file.sync(); } finally { await file.close(); }
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await rename(temporary, destination);
    if (process.platform !== "win32") {
      const directory = await open(dirname(destination), "r");
      try { await directory.sync(); } finally { await directory.close(); }
    }
  }
  async put(key: string, source: Readable | Buffer, size: number, _mime: string) {
    const destination = this.filePath(key);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error("Invalid file size");
    const temporary = join(this.directory, "staging", randomUUID());
    let written = 0;
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      written += chunk.length;
      callback(written > size ? new Error("File exceeds declared size") : null, chunk);
    } });
    try {
      await pipeline(Buffer.isBuffer(source) ? Readable.from([source]) : source, meter,
        createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
      if (written !== size) throw new Error("File size does not match declared size");
      await this.commit(temporary, destination);
    } finally { await unlink(temporary).catch(error => { if (!missing(error)) throw error; }); }
  }
  async get(key: string) {
    const file = await open(this.filePath(key), "r");
    return file.createReadStream();
  }
  async remove(key: string) {
    await this.locked(key, async () => {
      for (const area of ["records", "files"]) await unlink(this.filePath(key, area)).catch(error => { if (!missing(error)) throw error; });
    });
  }
  async json<T>(key: string): Promise<{ value: T; version: string } | null> {
    try { return JSON.parse(await readFile(this.filePath(key, "records"), "utf8")); }
    catch (error) { if (missing(error)) return null; throw error; }
  }
  async conditional(key: string, value: unknown, version: string | null) {
    return this.locked(key, async () => {
      const old = await this.json(key);
      if ((old?.version || null) !== version) return false;
      const temporary = join(this.directory, "staging", randomUUID());
      try {
        const file = await open(temporary, "wx", 0o600);
        try { await file.writeFile(JSON.stringify({ value, version: randomUUID() })); } finally { await file.close(); }
        await this.commit(temporary, this.filePath(key, "records"));
        return true;
      } finally { await unlink(temporary).catch(error => { if (!missing(error)) throw error; }); }
    });
  }
  async *keys(prefix: string): AsyncGenerator<string> {
    const directory = prefix.endsWith("/") ? prefix.slice(0, -1) : posix.dirname(prefix);
    const seen = new Set<string>();
    const walk = async function* (path: string, keyPrefix: string): AsyncGenerator<string> {
      const entries = await readdir(path, { withFileTypes: true }).catch(error => { if (missing(error)) return []; throw error; });
      for (const entry of entries) {
        const key = keyPrefix + entry.name;
        if (entry.isDirectory()) yield* walk(join(path, entry.name), key + "/");
        else if (entry.isFile()) yield key;
      }
    };
    for (const area of ["records", "files"]) {
      const root = directory && directory !== "." ? this.filePath(directory, area) : join(this.directory, area);
      for await (const key of walk(root, directory && directory !== "." ? directory + "/" : ""))
        if (key.startsWith(prefix) && !seen.has(key)) { seen.add(key); yield key; }
    }
  }
  async cleanupStaging(now = Date.now()) {
    for (const name of await readdir(join(this.directory, "staging"))) {
      const path = join(this.directory, "staging", name);
      try { if ((await stat(path)).mtimeMs < now - 3600000) await unlink(path); }
      catch (error) { if (!missing(error)) throw error; }
    }
  }
  async verifyAtomicWrites() {
    const prefix = `probes/${randomUUID()}`;
    try {
      for (let round = 0; round < 5; round++) {
        const key = `${prefix}/${round}`;
        const created = await Promise.all(Array.from({ length: 8 }, (_, revision) => this.conditional(key, { revision }, null)));
        if (created.filter(Boolean).length !== 1) throw new Error("Local conditional create is not atomic");
        const current = await this.json(key);
        const written = await Promise.all(Array.from({ length: 8 }, (_, revision) => this.conditional(key, { revision }, current!.version)));
        if (written.filter(Boolean).length !== 1) throw new Error("Local compare-and-swap is not atomic");
      }
    } finally { for await (const key of this.keys(prefix)) await this.remove(key); }
  }
}

export class GuestTaskStore implements TaskStore {
  constructor(readonly objects: LocalStore) {}
  async create(task: Task) {
    if (!await this.objects.conditional(`tasks/${task.id}/state.json`, task, null)) throw new Error("Task already exists");
  }
  async read(id: string) {
    const r = await this.objects.json<Task>(`tasks/${id}/state.json`);
    return r ? { task: r.value, version: r.version } : null;
  }
  replace(task: Task, version: string) { return this.objects.conditional(`tasks/${task.id}/state.json`, task, version); }
  async *list() {
    for await (const key of this.objects.keys("tasks/")) {
      const match = /^tasks\/([a-f0-9-]{36})\/state\.json$/.exec(key);
      if (match) yield match[1];
    }
  }
}
