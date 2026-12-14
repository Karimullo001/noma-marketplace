import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const stagingOrigin = "https://noma-marketplace-zzzzz13.vercel.app";

function runRegistration(scenario: string) {
  const mockTelegram = `
    const ids = { "42001": "customer", "42002": "seller", "42003": "admin" };
    const registered = new Map();
    globalThis.fetch = async (url, options) => {
      const [, id, method] = /bot(\\d+):[^/]+\\/(\\w+)$/.exec(url);
      const role = ids[id];
      const data = options?.body ? JSON.parse(options.body) : {};
      console.log(role, method, data.url ?? "");
      if (process.env.TEST_SCENARIO === "network-failure") throw new Error(url);
      let result = true;
      if (method === "getMe") {
        result = { id: Number(id), is_bot: true, username: "noma_test_" + role + "_bot" };
        if (process.env.TEST_SCENARIO === "wrong-bot" && role === "admin") result.username = "nomaadmin_bot";
      }
      if (method === "getWebhookInfo") {
        result = { url: registered.get(role) ?? "" };
        if (process.env.TEST_SCENARIO === "live-webhook" && role === "seller") {
          result.url = "https://noma-marketplace-1.vercel.app/api/telegram/seller/webhook";
        }
      }
      if (method === "setWebhook") registered.set(role, data.url);
      return new Response(JSON.stringify({ ok: true, result }));
    };
  `;
  return spawnSync(process.execPath, [
    "--import", `data:text/javascript;base64,${Buffer.from(mockTelegram).toString("base64")}`,
    "scripts/register-staging-webhooks.mjs",
  ], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      TEST_SCENARIO: scenario,
      TELEGRAM_CUSTOMER_BOT_TOKEN: "42001:buyer-fixture-token",
      TELEGRAM_SELLER_BOT_TOKEN: "42002:seller-fixture-token",
      TELEGRAM_ADMIN_BOT_TOKEN: "42003:admin-fixture-token",
      TELEGRAM_CUSTOMER_WEBHOOK_SECRET: "c".repeat(32),
      TELEGRAM_SELLER_WEBHOOK_SECRET: "s".repeat(32),
      TELEGRAM_ADMIN_WEBHOOK_SECRET: "a".repeat(32),
    },
  });
}

describe("staging Telegram registration", () => {
  it.each(["wrong-bot", "live-webhook"])("makes no changes when preflight detects %s", (scenario) => {
    const result = runRegistration(scenario);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("getMe");
    expect(result.stdout).not.toContain("setWebhook");
  });

  it("sets and verifies only the three staging webhook URLs", () => {
    const result = runRegistration("ok");
    expect(result.status, result.stderr).toBe(0);
    for (const role of ["customer", "seller", "admin"]) {
      expect(result.stdout).toContain(`${role} setWebhook ${stagingOrigin}/api/telegram/${role}/webhook`);
      expect(result.stdout.match(new RegExp(`${role} getWebhookInfo`, "g"))).toHaveLength(2);
    }
  });

  it("omits tokens from network errors", () => {
    const result = runRegistration("network-failure");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("getMe");
    expect(result.stderr).not.toContain("fixture-token");
  });
});
