import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
import "./generate-keys.mjs";
let content = await readFile(".env", "utf8").catch(() => "");
const present = parseEnv(content);
const defaults = {
  APP_ORIGIN: "http://localhost:3000", RABBITMQ_ADMIN_USER: "hr_admin", RABBITMQ_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  GUEST_AMQP_PASSWORD: randomBytes(24).toString("hex"),
  PREPARE_AMQP_PASSWORD: randomBytes(24).toString("hex"), EVALUATE_AMQP_PASSWORD: randomBytes(24).toString("hex"),
  ...Object.fromEntries(["GUEST_JOB", "GUEST_COOKIE"].flatMap(name => ["PRIVATE", "PUBLIC"].map(kind => [`${name}_${kind}_KEY_FILE`, `.secrets/${name.toLowerCase().replaceAll("_", "-")}-${kind.toLowerCase()}.pem`]))),
};
for (const [name, value] of Object.entries(defaults)) if (!present[name]) { content += `\n${name}=${value}`; present[name] = value; }
await writeFile(".env", content.trimEnd() + "\n", { mode: 0o600 });
console.log("Environment prepared; existing settings preserved. Secrets were not printed.");
