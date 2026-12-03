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
assert.deepEqual(Object.keys(base.services).sort(), ["clamav", "frontend", "guest-api", "rabbitmq", "rabbitmq-init"].sort());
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
  assert.equal(shares(name, "frontend"), false);
  assert.ok(!(processor.volumes || []).some(v => v.source === "guest_data"));
  assert.deepEqual(processor.secrets.map(s => s.source), ["guest-job-public"]);
}
assert.ok(!base.services.frontend.depends_on);
assert.ok(base.services["guest-api"].environment.PROCESSING_AMQP_URL.endsWith("/hr-guest"));
assert.equal(base.services["guest-api"].environment.GUEST_DATA_DIR, "/var/lib/hr-dam/guest");
assert.equal(Number(base.services["guest-api"].environment.GUEST_RESULT_TTL_MS), 172800000);
assert.ok(base.services["guest-api"].container_name, "single writer API must not scale through Compose");
assert.ok(base.services["guest-api"].volumes.some(v => v.source === "guest_data"));
assert.ok(!/S3|seaweed/i.test(JSON.stringify(full)), "retired object storage must not be configured");
assert.equal(shares("resume-parser", "ollama"), false);
assert.equal(shares("resume-evaluator", "ollama"), true);
const mac = resolve(["processing"], ["docker-compose.yml", "docker-compose.local-ollama.yml", "docker-compose.mac.yml"]);
assert.equal(Number(mac.services["guest-api"].environment.PROCESSING_TIMEOUT_MS), 10800000);
assert.equal(Number(mac.services["resume-evaluator"].environment.OLLAMA_NUM_CTX), 8192);
for (const files of [["docker-compose.yml", "tests/compose.processing.yml", "tests/compose.processing-networks.yml"], ["docker-compose.yml", "tests/compose.processing.yml", "tests/compose.processors.yml"]]) resolve(["test", "processing"], files);
console.log("PASS guest-only Compose, isolated workers, private storage, model overrides and QA configurations");
