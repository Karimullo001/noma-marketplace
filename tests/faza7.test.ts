
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: vi.fn(async () => true),
  completeProcessedResponse: vi.fn(async (_bot: string, _updateId: number | undefined, response: Response) => response),
  failProcessedUpdate: vi.fn(async () => undefined),
}));

import { describe, expect, it, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

describe("FAZA 7 Security Audit, Load Test (p95 < 800ms), Backup & Docs", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  it("handles 50 parallel webhook requests with 0% error and p95 < 800ms", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 1 } }),
      }))
    );

    const { POST } = await import("@/app/api/telegram/customer/webhook/route");

    const latencies: number[] = [];
    const results = await Promise.all(
      Array.from({ length: 50 }, async (_, idx) => {
        const req = new NextRequest("http://localhost:3000/api/telegram/customer/webhook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            update_id: 880000 + idx,
            message: {
              message_id: idx + 1,
              chat: { id: 900000 + idx },
              from: { id: 900000 + idx, first_name: "Test" },
              text: "/yordam",
            },
          }),
        });
        const t0 = Date.now();
        const res = await POST(req);
        latencies.push(Date.now() - t0);
        return res.status;
      })
    );

    expect(results.every((s) => s === 200)).toBe(true);
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95) - 1];
    expect(p95).toBeLessThan(800);
  });

  it("enforces CRON_SECRET (401) on all cron endpoints and webhook GET warm endpoints", async () => {
    const worker = await import("@/app/api/cron/worker/route");
    const warm = await import("@/app/api/cron/warm/route");
    const subs = await import("@/app/api/cron/subscriptions/route");
    const cleanup = await import("@/app/api/cron/cleanup/route");
    const reports = await import("@/app/api/cron/reports/route");
    const custWebhook = await import("@/app/api/telegram/customer/webhook/route");
    const payWebhook = await import("@/app/api/telegram/payment/webhook/route");

    const unauthPost = () => new NextRequest("http://localhost:3000/api/cron/worker", { method: "POST" });
    const unauthGet = () => new NextRequest("http://localhost:3000/api/telegram/customer/webhook", { method: "GET" });

    expect((await worker.POST(unauthPost())).status).toBe(401);
    expect((await warm.POST(unauthPost())).status).toBe(401);
    expect((await subs.POST(unauthPost())).status).toBe(401);
    expect((await cleanup.POST(unauthPost())).status).toBe(401);
    expect((await reports.POST(unauthPost())).status).toBe(401);
    expect((await custWebhook.GET(unauthGet())).status).toBe(401);
    expect((await payWebhook.GET(unauthGet())).status).toBe(401);
  });

  it("verifies backup workflow, audit/key-rotation scripts, and go-live/guide docs exist", () => {
    const requiredFiles = [
      ".github/workflows/backup.yml",
      ".github/workflows/ci.yml",
      "scripts/verify-audit.mjs",
      "scripts/rotate-key.mjs",
      "scripts/smoke.mjs",
      "scripts/register-webhooks.mjs",
      "docs/NOMA_RULES.md",
      "docs/ARCHITECTURE.md",
      "docs/SCHEMA_MAP.md",
      "docs/RUNBOOK.md",
      "docs/ENVIRONMENTS.md",
      "docs/GO_LIVE.md",
      "docs/guides/xaridor.md",
      "docs/guides/sotuvchi.md",
      "docs/guides/admin.md",
    ];
    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(true);
    }
  });
});
