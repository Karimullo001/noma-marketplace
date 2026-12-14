import { expect, it, vi } from "vitest";
import MonitoringPage from "@/app/admin/(panel)/monitoring/page";
import AdminPage from "@/app/admin/(panel)/page";

const { getAdmin, guard } = vi.hoisted(() => ({ getAdmin: vi.fn(), guard: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: guard }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: getAdmin }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
it.each([AdminPage, MonitoringPage])("checks the admin identity before a privileged page reads data", async (page) => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: false });
  await expect(page({})).rejects.toThrow("NEXT_REDIRECT");
  expect(guard).toHaveBeenCalledOnce();
  expect(getAdmin).not.toHaveBeenCalled();
});
