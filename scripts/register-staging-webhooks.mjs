const stagingOrigin = "https://noma-marketplace-zzzzz13.vercel.app";
const botDefinitions = [
  { role: "customer", commands: { start: "Do'konni ochish", buyurtmalar: "Buyurtmalarim holati", yordam: "Yordam va aloqa" } },
  { role: "seller", commands: { start: "Botni ishga tushirish", ombor: "Kam qolgan tovarlar", buyurtmalar: "Do‘kon buyurtmalari", tahlil: "Sotuv tahlili", yordam: "Sotuvchi qo'llanmasi" } },
  { role: "admin", commands: { start: "Admin paneli", statistika: "Platforma statistikasi", panel: "Veb panelga o'tish", obunalar: "Obuna to‘lovlarini tekshirish" } },
];

function readBotConfig({ role, commands }) {
  const envPrefix = `TELEGRAM_${role.toUpperCase()}`;
  const token = process.env[`${envPrefix}_BOT_TOKEN`]?.trim();
  const secret = process.env[`${envPrefix}_WEBHOOK_SECRET`]?.trim();
  if (!token || !/^\d+:[\w-]+$/.test(token)) {
    throw new Error(`${envPrefix}_BOT_TOKEN is missing or invalid`);
  }
  if (!secret || !/^[\w-]{32,256}$/.test(secret)) {
    throw new Error(`${envPrefix}_WEBHOOK_SECRET must contain 32–256 Telegram-compatible characters`);
  }
  return {
    role,
    token,
    secret,
    username: `noma_test_${role}_bot`,
    webhookUrl: `${stagingOrigin}/api/telegram/${role}/webhook`,
    commands: Object.entries(commands).map(([command, description]) => ({ command, description })),
  };
}

async function callTelegram(bot, method, body) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${bot.token}/${method}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json();
    if (response.ok && data.ok === true) return data.result;
  } catch {
    throw new Error(`${bot.role}: ${method} could not reach Telegram`);
  }
  throw new Error(`${bot.role}: Telegram rejected ${method}`);
}

async function registerStagingBots() {
  const bots = botDefinitions.map(readBotConfig);
  if (new Set(bots.map((bot) => bot.secret)).size !== bots.length) {
    throw new Error("Each staging bot needs its own webhook secret");
  }

  for (const bot of bots) {
    const identity = await callTelegram(bot, "getMe");
    if (!identity?.is_bot || identity.username?.toLowerCase() !== bot.username) {
      throw new Error(`${bot.role}: token must belong to @${bot.username}`);
    }
    const webhook = await callTelegram(bot, "getWebhookInfo");
    if (webhook.url && webhook.url !== bot.webhookUrl) {
      throw new Error(`${bot.role}: bot is already connected to a different webhook`);
    }
  }

  for (const bot of bots) {
    await callTelegram(bot, "setWebhook", {
      url: bot.webhookUrl,
      secret_token: bot.secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    });
    const webhook = await callTelegram(bot, "getWebhookInfo");
    if (webhook.url !== bot.webhookUrl) {
      throw new Error(`${bot.role}: Telegram returned an unexpected webhook URL`);
    }
    await callTelegram(bot, "setMyCommands", { commands: bot.commands });
    if (bot.role === "customer") {
      await callTelegram(bot, "setChatMenuButton", {
        menu_button: { type: "web_app", text: "🛍 Do'kon", web_app: { url: `${stagingOrigin}/xaridor/tg` } },
      });
    }
    console.log(`@${bot.username} → ${bot.webhookUrl}`);
  }
}

try {
  await registerStagingBots();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
