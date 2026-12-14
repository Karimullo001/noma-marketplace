import { afterEach, expect, it, vi } from "vitest";
import { authenticateTelegramMiniApp } from "@/lib/telegram/mini-app-auth";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("requires an affirmative session result before the app can navigate", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false, error: "Ruxsat yo‘q" })));
  await expect(authenticateTelegramMiniApp("/api/auth/telegram-admin-webapp", "signed-data"))
    .resolves.toEqual({ ok: false, error: "Ruxsat yo‘q" });
});

it("ends the logo loading state when the auth request stalls", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn((_url, options: RequestInit) => new Promise((_resolve, reject) => {
    options.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  })));
  const auth = authenticateTelegramMiniApp("/api/auth/telegram-seller-webapp", "signed-data");
  await vi.advanceTimersByTimeAsync(15000);
  await expect(auth).resolves.toMatchObject({ ok: false, error: expect.stringContaining("Qayta") });
});
