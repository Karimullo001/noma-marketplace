/**
 * NOMA Telegram Webhooks Registration Script (config-driven, per-bot secrets, getWebhookInfo check)
 * Usage: node scripts/register-webhooks.mjs https://noma-marketplace-1.vercel.app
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

const siteUrl = (process.argv[2] || env.APP_BASE_URL || env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");

if (!siteUrl || !siteUrl.startsWith("https://") || !URL.canParse(siteUrl) || new URL(siteUrl).origin !== siteUrl) {
  console.error("Xatolik: Ommaviy sayt domenini (URL) ko'rsating!");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function safeTelegramCall(url, body, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(10000),
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error("Telegram rejected request");
      return result;
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(1000);
    }
  }
}

export const BOT_DEFINITIONS = [
  {
    key: "customer",
    name: "Xaridor Boti (@noma_marketbot)",
    token: env.TELEGRAM_CUSTOMER_BOT_TOKEN,
    secret: env.TELEGRAM_CUSTOMER_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET,
    webhookPath: "/api/telegram/customer/webhook",
    allowedUpdates: ["message", "callback_query"],
    commands: [
      { command: "start", description: "Do'konni ochish" },
      { command: "buyurtmalar", description: "Buyurtmalarim holati" },
      { command: "yordam", description: "Yordam va aloqa" },
    ],
    isCustomer: true,
  },
  {
    key: "seller",
    name: "Sotuvchi Boti (@noma_sotuvchibot)",
    token: env.TELEGRAM_SELLER_BOT_TOKEN,
    secret: env.TELEGRAM_SELLER_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET,
    webhookPath: "/api/telegram/seller/webhook",
    allowedUpdates: ["message", "callback_query"],
    commands: [
      { command: "start", description: "Botni ishga tushirish" },
      { command: "ombor", description: "Kam qolgan tovarlar" },
      { command: "buyurtmalar", description: "Do‘kon buyurtmalari" },
      { command: "tahlil", description: "Sotuv tahlili" },
      { command: "yordam", description: "Sotuvchi qo'llanmasi" },
    ],
  },
  {
    key: "admin",
    name: "Admin Boti (@nomaadmin_bot)",
    token: env.TELEGRAM_ADMIN_BOT_TOKEN,
    secret: env.TELEGRAM_ADMIN_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET,
    webhookPath: "/api/telegram/admin/webhook",
    allowedUpdates: ["message", "callback_query"],
    commands: [
      { command: "start", description: "Admin paneli" },
      { command: "statistika", description: "Platforma statistikasi" },
      { command: "panel", description: "Veb panelga o'tish" },
      { command: "obunalar", description: "Obuna to‘lovlarini tekshirish" },
    ],
  },
  {
    key: "payment",
    name: "To'lov Boti",
    token: env.TELEGRAM_PAYMENT_BOT_TOKEN,
    secret: env.TELEGRAM_PAYMENT_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET,
    webhookPath: "/api/telegram/payment/webhook",
    allowedUpdates: ["message", "callback_query"],
    commands: [
      { command: "start", description: "To'lovni boshlash" },
      { command: "holat", description: "Arizalar va obuna holati" },
      { command: "murojaat", description: "Yordam va nizo" },
      { command: "yordam", description: "Yo'riqnoma" },
    ],
  },
];

async function register() {
  console.log(`\n🚀 NOMA Telegram botlari uchun Webhooklarni sozlash...\nSayt manzili: ${siteUrl}\n`);

  const configured = BOT_DEFINITIONS.filter(bot => bot.key !== "payment" || bot.token);
  if (configured.some(bot => !bot.token || !bot.secret || !/^[A-Za-z0-9_-]{1,256}$/.test(bot.secret)) ||
      new Set(configured.map(bot => bot.token)).size !== configured.length ||
      new Set(configured.map(bot => bot.secret)).size !== configured.length) {
    console.error("Har bir botga alohida token va webhook siri kerak.");
    process.exitCode = 1;
    return;
  }
  for (const bot of configured) {
    if (!bot.token) {
      console.warn(`⚠️ ${bot.name} tokeni topilmadi`);
      continue;
    }

    const webhookUrl = `${siteUrl}${bot.webhookPath}`;
    const body = {
      url: webhookUrl,
      drop_pending_updates: false,
      allowed_updates: bot.allowedUpdates,
    };
    if (bot.secret) {
      body.secret_token = bot.secret;
    }

    try {
      const data = await safeTelegramCall(`https://api.telegram.org/bot${bot.token}/setWebhook`, body);
      if (data.ok) {
        console.log(`✅ ${bot.name}: Webhook o'rnatildi -> ${webhookUrl}`);
      } else {
        console.error(`❌ ${bot.name}: Xatolik: ${data.description}`);
      }

      const info = await safeTelegramCall(`https://api.telegram.org/bot${bot.token}/getWebhookInfo`);
      if (info.result?.url !== webhookUrl) throw new Error("Webhook mismatch");
      if (info.ok && info.result) {
        console.log(
          `   getWebhookInfo: url=${info.result.url}, pending=${info.result.pending_update_count}, last_error=${info.result.last_error_message || "none"}`
        );
      }

      await safeTelegramCall(`https://api.telegram.org/bot${bot.token}/setMyCommands`, {
        commands: bot.commands,
      });

      if (bot.isCustomer) {
        await safeTelegramCall(`https://api.telegram.org/bot${bot.token}/setChatMenuButton`, {
          menu_button: {
            type: "web_app",
            text: "🛍 Do'kon",
            web_app: { url: `${siteUrl}/xaridor/tg` },
          },
        });
      }
    } catch {
      console.error(`❌ ${bot.name}: Webhook yoki menyuni sozlab bo‘lmadi.`);
      process.exitCode = 1;
    }

    await sleep(500);
  }
}

register();
