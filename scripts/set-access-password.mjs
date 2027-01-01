import { pbkdf2Sync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const target = resolve("supabase/functions/.env");
const password = process.env.PORTFOLIO_ACCESS_PASSWORD;
if (!password) {
  throw new Error(
    "Set PORTFOLIO_ACCESS_PASSWORD in the environment before running this script",
  );
}

function readEnv(path) {
  if (!existsSync(path)) return new Map();
  const entries = new Map();
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    entries.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  return entries;
}

const values = readEnv(target);
const rootEnv = readEnv(resolve(".env"));
if (!values.has("PORTFOLIO_ACCESS_TOKEN") && rootEnv.has("PORTFOLIO_ACCESS_TOKEN")) {
  values.set("PORTFOLIO_ACCESS_TOKEN", rootEnv.get("PORTFOLIO_ACCESS_TOKEN"));
}

const iterations = 210_000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, iterations, 32, "sha256");
values.set(
  "PORTFOLIO_ACCESS_PASSWORD_HASH",
  `pbkdf2_sha256$${iterations}$${salt.toString("base64")}$${hash.toString("base64")}`,
);
if (!values.has("PORTFOLIO_SESSION_SECRET")) {
  values.set("PORTFOLIO_SESSION_SECRET", randomBytes(32).toString("hex"));
}
if (!values.has("PORTFOLIO_RATE_LIMIT_SECRET")) {
  values.set("PORTFOLIO_RATE_LIMIT_SECRET", randomBytes(32).toString("hex"));
}
values.set(
  "ALLOWED_ORIGINS",
  values.get("ALLOWED_ORIGINS") ||
    "http://127.0.0.1:5173,http://localhost:5173",
);

const order = [
  "PORTFOLIO_ACCESS_TOKEN",
  "PORTFOLIO_ACCESS_PASSWORD_HASH",
  "PORTFOLIO_SESSION_SECRET",
  "PORTFOLIO_RATE_LIMIT_SECRET",
  "ALLOWED_ORIGINS",
];
const content = order
  .filter((key) => values.has(key))
  .map((key) => `${key}=${values.get(key)}`)
  .join("\n") + "\n";
writeFileSync(target, content, { mode: 0o600 });
chmodSync(target, 0o600);
console.log("Updated ignored Supabase function secrets file.");
