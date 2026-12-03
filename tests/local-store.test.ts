import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { LocalStore, GuestTaskStore, ProcessingEngine, newTask, mutateTask, finish, live, guestMetadataTtlMs } from "@hr/processing";
import { AccessError, signToken, verifyToken } from "@hr/security";
import { GuestService } from "../apps/guest-api/src/service.js";
import { createGuestApp } from "../apps/guest-api/src/app.js";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(join(tmpdir(), "hr-local-store-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const objects = new LocalStore(directory), store = new GuestTaskStore(objects);
  const engine = new ProcessingEngine("guest", store, objects, { publish: async () => {} }, keys);
  return { directory, objects, store, service: new GuestService(objects, store, engine) };
}

test("local JSON CAS serializes concurrent writers and persists complete state across instances", async t => {
  const { objects, store, directory } = await fixture(t);
  await objects.verifyAtomicWrites();
  const task = newTask("guest", "owner", "0", []);
  await store.create(task);
  const other = new GuestTaskStore(new LocalStore(directory));
  for (let round = 0; round < 5; round++) await Promise.all(Array.from({ length: 8 }, (_, i) => mutateTask(i % 2 ? store : other, task.id, current => { current.name = String(Number(current.name) + 1); })));
  assert.equal((await new GuestTaskStore(new LocalStore(directory)).read(task.id))!.task.name, "40");
  const envelope = JSON.parse(await readFile(join(directory, "records", "tasks", task.id, "state.json"), "utf8"));
  assert.equal(envelope.value.name, "40");
  assert.equal(typeof envelope.version, "string");
  assert.deepEqual(await readdir(join(directory, "staging")), []);
  const old = await objects.json("admission/state.json");
  assert.equal(old, null);
  assert.equal(await objects.conditional("admission/state.json", {}, null), true);
  const version = (await objects.json("admission/state.json"))!.version;
  await objects.remove("admission/state.json");
  await objects.conditional("admission/state.json", {}, null);
  assert.equal(await objects.conditional("admission/state.json", {}, version), false, "a removed record's version must never match its replacement");
});

test("streamed local files reject traversal, partial writes and declared-size mismatches", async t => {
  const { objects, directory } = await fixture(t), contents = Buffer.from("synthetic document");
  const key = `tasks/${randomUUID()}/files/${randomUUID()}`;
  await objects.put(key, Readable.from([contents]), contents.length, "text/plain");
  for (const size of [contents.length - 1, contents.length + 1]) await assert.rejects(objects.put(key, contents, size, "text/plain"));
  const chunks = []; for await (const chunk of await objects.get(key)) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), contents.toString(), "a failed write cannot replace a completed file");
  for (const invalid of ["../outside", "/absolute", "tasks/../../outside", "a\\b", "C:/outside", "a//b"]) {
    await assert.rejects(objects.put(invalid, contents, contents.length, "text/plain"));
    await assert.rejects(objects.conditional(invalid, {}, null));
  }
  await objects.conditional(key.replace("/files/", "/metadata/"), { synthetic: true }, null);
  const keys = []; for await (const k of objects.keys("tasks/")) keys.push(k);
  assert.equal(keys.length, 2);
  await objects.remove(key); await objects.remove(key);
  assert.deepEqual(await readdir(join(directory, "staging")), []);
  const stale = join(directory, "staging", "interrupted");
  await writeFile(stale, "synthetic partial file");
  await utimes(stale, new Date(0), new Date(0));
  await objects.cleanupStaging();
  assert.deepEqual(await readdir(join(directory, "staging")), []);
});

test("completed reports receive a full 48 hours even after a day in the processing queue", () => {
  const created = Date.now(), finished = created + 23 * 3600000;
  const task = newTask("guest", "owner", "retention", [], created);
  finish(task, finished);
  assert.equal(Date.parse(task.expires_at), finished + 48 * 3600000);
  assert.doesNotThrow(() => live(task, finished + 47 * 3600000));
  assert.throws(() => live(task, finished + 48 * 3600000), AccessError);
  finish(task, finished + 3600000);
  assert.equal(Date.parse(task.expires_at), finished + 48 * 3600000);
});

test("cleanup removes completed source bytes, keeps pending reports and fences an acknowledged report", async t => {
  const { objects, store, service } = await fixture(t);
  const task = newTask("guest", "owner", "synthetic", []), file = randomUUID();
  const key = `tasks/${task.id}/files/${file}`, bytes = Buffer.from("synthetic personal document");
  task.files.push({ file_id: file, file_name: "synthetic.txt", mime_type: "text/plain", size_bytes: bytes.length, sha256: "a".repeat(64), key });
  task.source_ids.push(file); finish(task, Date.now());
  await store.create(task); await objects.put(key, bytes, bytes.length, "text/plain");
  await service.cleanup();
  await assert.rejects(objects.get(key));
  assert.equal((await service.read(task.id, "owner")).name, "synthetic");
  await assert.rejects(service.acknowledge(task.id, "stranger"), (e: unknown) => e instanceof AccessError && e.status === 404);
  await service.acknowledge(task.id, "owner"); await service.acknowledge(task.id, "owner");
  await assert.rejects(service.read(task.id, "owner"), (e: unknown) => e instanceof AccessError && e.status === 410);
  await service.cleanup();
  const deleted = (await store.read(task.id))!.task;
  assert.equal(deleted.name, ""); assert.deepEqual(deleted.files, []); assert.deepEqual(deleted.jobs, []);
  const running = newTask("guest", "owner", "running", []); await store.create(running);
  await assert.rejects(service.acknowledge(running.id, "owner"), (e: unknown) => e instanceof AccessError && e.status === 409);
});

test("guest cookie renewal preserves ownership and covers processing plus browser-delivery retention", async t => {
  const { service } = await fixture(t);
  const server = createGuestApp(service, { cookiePrivateKey: keys.privateKey, cookiePublicKey: keys.publicKey, origin: "http://localhost:3000", secure: false, ready: () => true }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const now = Math.floor(Date.now() / 1000), id = randomUUID();
  const old = signToken({ iss: "hr-guest", aud: "hr-guest-browser", sub: id, iat: now - 60, exp: now + 172800 }, keys.privateKey, "hr-guest-session+jwt");
  const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/guest/tasks/${randomUUID()}`, { headers: { Cookie: `hr_guest=${old}` } });
  assert.equal(response.status, 404);
  const renewed = response.headers.get("set-cookie")!.split(";")[0].slice("hr_guest=".length);
  const claims = verifyToken(renewed, keys.publicKey, "hr-guest-session+jwt", "hr-guest", "hr-guest-browser");
  assert.equal(claims.sub, id);
  assert.ok(claims.exp - now > guestMetadataTtlMs / 1000);
});
