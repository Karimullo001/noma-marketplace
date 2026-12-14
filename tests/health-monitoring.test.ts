import { expect, it, vi } from "vitest";
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ from }) }));
vi.mock("@/lib/telegram/config", () => ({ getBotToken: () => null }));
import { GET } from "@/app/api/health/route";

it("does not report a failed outbox query as a healthy empty queue", async () => {
  from.mockImplementation((table: string) => {
    const result = table === "notifications_outbox" ? { error: { code: "DB_ERROR" } } : { data: [], count: 0 };
    const q = { select: () => q, in: () => q, eq: () => q, order: () => q, limit: () => q,
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    return q;
  });
  const result = await GET();
  expect((await result.json()).status).toBe("degraded");
  expect(result.headers.get("Cache-Control")).toContain("no-store");
});
