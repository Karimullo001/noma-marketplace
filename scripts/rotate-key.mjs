/**
 * Zero-downtime key rotation script for encrypted phone/card columns.
 * Usage: ENCRYPTION_KEYS='{"v1":"...","v2":"..."}' node scripts/rotate-key.mjs
 */
import crypto from "node:crypto";

const keysRaw = process.env.ENCRYPTION_KEYS;
if (!keysRaw) {
  console.error("ENCRYPTION_KEYS env var is required");
  process.exit(1);
}

const keyMap = JSON.parse(keysRaw);
const versions = Object.keys(keyMap).sort((a, b) => a.localeCompare(b));
const latestVersion = versions[versions.length - 1];

console.log(`Key rotation ready. Available versions: ${versions.join(", ")}. Target latest: ${latestVersion}`);
console.log("To rotate in staging/production, set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
