import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const source = readFileSync("docker-compose.yml", "utf8");
const env = { ...process.env, ...Object.fromEntries([...source.matchAll(/\$\{([A-Z0-9_]+):\?/g)].map(m => [m[1], "architecture-test-only"])) };
const resolve = (profiles, files = ["docker-compose.yml"]) => {
  const result = spawnSync("docker", ["compose", "--env-file", ".env.example", ...files.flatMap(file => ["-f", file]), ...profiles.flatMap(p => ["--profile", p]), "config", "--format", "json"], { env, encoding: "utf8", maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const base = resolve([]), full = resolve(["*"]);
assert.deepEqual(Object.keys(base.services).sort(), ["clamav", "frontend", "guest-api", "rabbitmq", "rabbitmq-init", "s3-init", "seaweedfs"].sort());
const networks = name => Object.keys(full.services[name].networks || {});
const shares = (a, b) => networks(a).some(n => networks(b).includes(n));
for (const name of ["backend", "auth-check", "postgres", "flyway", "pgadmin"]) assert.ok(!full.services[name], `${name}: retired service`);
for (const [name, service] of Object.entries(full.services)) {
  if (name !== "frontend") assert.ok(!service.ports?.length, `${name}: public port`);
  assert.ok(!Object.keys(service.environment || {}).some(k => /^(POSTGRES|PGHOST|AUTH_|AUTHORIZED_)/.test(k)), `${name}: employee credentials`);
  assert.ok(!Object.keys(service.networks || {}).some(k => /authorized|frontend-app|frontend-auth|database/.test(k)), `${name}: employee network`);
}
for (const name of ["resume-parser", "resume-evaluator"]) {
  const processor = full.services[name];
  assert.ok(!Object.keys(processor.environment).some(k => /S3|PRIVATE_KEY/.test(k)));
  for (const other of ["seaweedfs", "frontend"]) assert.equal(shares(name, other), false);
  assert.deepEqual(processor.secrets.map(s => s.source), ["guest-job-public"]);
}
assert.ok(!base.services.frontend.depends_on);
assert.ok(base.services["guest-api"].environment.PROCESSING_AMQP_URL.endsWith("/hr-guest"));
assert.equal(base.services["s3-init"].environment.S3_BUCKET, "guest-temporary");
assert.equal(shares("resume-parser", "ollama"), false);
assert.equal(shares("resume-evaluator", "ollama"), true);
const mac = resolve(["processing"], ["docker-compose.yml", "docker-compose.local-ollama.yml", "docker-compose.mac.yml"]);
assert.equal(Number(mac.services["guest-api"].environment.PROCESSING_TIMEOUT_MS), 10800000);
assert.equal(Number(mac.services["resume-evaluator"].environment.OLLAMA_NUM_CTX), 8192);
for (const files of [["docker-compose.yml", "tests/compose.processing.yml", "tests/compose.processing-networks.yml"], ["docker-compose.yml", "tests/compose.processing.yml", "tests/compose.processors.yml"]]) resolve(["test", "processing"], files);
console.log("PASS guest-only Compose, isolated workers, private storage, model overrides and QA configurations");
