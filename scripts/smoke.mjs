/**
 * NOMA Smoke Test Script
 * Checks /api/health, 3 bots getWebhookInfo, and cron status.
 * Usage: node scripts/smoke.mjs https://noma-marketplace-1.vercel.app
 */

import fs from "node:fs";
import path from "node:path";

const envPath = path.resolve(process.cwd(), ".env.local");
const env = { ...process.env };
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx !== -1) {
      const k = trimmed.slice(0, idx).trim();
      let v = trimmed.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!env[k]) env[k] = v;
    }
  }
}

const baseUrl = (process.argv[2] || env.APP_BASE_URL || env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

async function runSmoke() {
  let failures = 0;

  // 1. Check /api/health
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(12000) });
    const health = await res.json();
    console.log("Health:", health.status, "DB:", health.db?.ok, "Cron:", Object.keys(health.cron || {}));
    const workerTime = Date.parse(health.cron?.cron_last_worker?.ran_at);
    if (!res.ok || health.status !== "ok" ||
        ["customer", "seller", "admin"].some(role => !health.bots?.[role]?.ok) ||
        !Number.isFinite(workerTime) || Date.now() - workerTime > 5 * 60_000) {
      console.error("Check database, bot identities and the last worker run.");
      failures++;
    }
  } catch (err) {
    console.error("Health check failed:", err.message);
    failures++;
  }

  // 2. Check bots getWebhookInfo
  const bots = [
    { name: "customer", token: env.TELEGRAM_CUSTOMER_BOT_TOKEN },
    { name: "seller", token: env.TELEGRAM_SELLER_BOT_TOKEN },
    { name: "admin", token: env.TELEGRAM_ADMIN_BOT_TOKEN },
    { name: "payment", token: env.TELEGRAM_PAYMENT_BOT_TOKEN },
  ];

  for (const bot of bots) {
    if (!bot.token) {
      if (bot.name !== "payment") {
        console.error(`Bot ${bot.name}: token missing, webhook unverified`);
        failures++;
      }
      continue;
    }
    try {
      const res = await fetch(`https://api.telegram.org/bot${bot.token}/getWebhookInfo`, { signal: AbortSignal.timeout(10000) });
      const data = await res.json();
      const expected = `${baseUrl}/api/telegram/${bot.name}/webhook`;
      const recentError = data.result?.last_error_date * 1000 > Date.now() - 300_000;
      if (!res.ok || !data.ok || data.result?.url !== expected || recentError) {
        console.error(`Bot ${bot.name}: webhook unavailable, misconfigured or recently failing`);
        failures++;
      } else {
        console.log(`Bot ${bot.name}: webhook matches, pending=${data.result.pending_update_count}`);
      }
    } catch {
      console.error(`Bot ${bot.name}: webhook check failed`);
      failures++;
    }
  }

  if (failures > 0) {
    console.error(`Smoke test failed with ${failures} error(s).`);
    process.exit(1);
  }
  console.log("Smoke test passed!");
}

runSmoke();
