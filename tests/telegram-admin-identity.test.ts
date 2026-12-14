import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  validate: vi.fn(),
  allowed: vi.fn(),
  createClient: vi.fn(),
  verifyOtp: vi.fn(),
}));
vi.mock("@/lib/telegram/crypto", () => ({ validateTelegramWebAppData: mocks.validate }));
vi.mock("@/lib/telegram/config", () => ({
  TELEGRAM_CONFIG: { adminBotToken: "fixture", adminChatIds: ["123"] },
  isAdminChatId: mocks.allowed,
  getAdminEmailForTelegramId: () => null,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: mocks.createClient }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { verifyOtp: mocks.verifyOtp } }) }));
vi.mock("next/headers", () => ({ cookies: () => ({ getAll: () => [], set: vi.fn() }) }));

import { POST } from "@/app/api/auth/telegram-admin-webapp/route";

const profile = {
  id: "fixture-id",
  email: "test@example.invalid",
  full_name: "Fixture Admin",
  role: "admin",
  telegram_id: "123",
  is_suspended: false,
};

function client(linked: unknown, updated: unknown, dbError: unknown = null) {
  const selectTerminal = { maybeSingle: vi.fn().mockResolvedValue({ data: linked, error: null }) };
  const initialQuery = { eq: vi.fn().mockReturnValue(selectTerminal) };
  const writer = {
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: updated, error: dbError }),
  };
  const rows = {
    select: vi.fn().mockReturnValue(initialQuery),
    update: vi.fn().mockReturnValue(writer),
  };
  const generateLink = vi.fn().mockResolvedValue({ data: { properties: { hashed_token: "fixture" } }, error: null });
  mocks.createClient.mockReturnValue({ from: () => rows, auth: { admin: { generateLink } } });
  return { rows, writer, generateLink };
}

const request = () => new NextRequest("http://localhost/api/auth/telegram-admin-webapp", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ initData: "fixture" }),
});

describe("Telegram admin identity conflict", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.validate.mockReturnValue({ valid: true, user: { id: 123 } });
    mocks.allowed.mockReturnValue(true);
    mocks.verifyOtp.mockResolvedValue({ error: null });
  });

  it("stops without updates or a session for an existing non-admin link", async () => {
    const { rows, generateLink } = client({ ...profile, role: "customer" }, null);
    expect((await POST(request())).status).toBe(409);
    expect(rows.update).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("returns conflict when another update changed the identity first", async () => {
    const { writer, generateLink } = client(profile, null);
    expect((await POST(request())).status).toBe(409);
    expect(writer.eq).toHaveBeenCalledWith("role", "admin");
    expect(writer.eq).toHaveBeenCalledWith("is_suspended", false);
    expect(writer.eq).toHaveBeenCalledWith("telegram_id", "123");
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("gives no session on a unique identity conflict", async () => {
    const { generateLink } = client(profile, null, { code: "23505" });
    expect((await POST(request())).status).toBe(409);
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("keeps suspended and non-allowlisted accounts blocked", async () => {
    const { rows, generateLink } = client({ ...profile, is_suspended: true }, null);
    expect((await POST(request())).status).toBe(403);
    mocks.allowed.mockReturnValue(false);
    expect((await POST(request())).status).toBe(403);
    expect(rows.update).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("preserves sign-in for a verified active admin with their own link", async () => {
    const { generateLink } = client(profile, { id: profile.id });
    expect((await POST(request())).status).toBe(200);
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: profile.email });
    expect(mocks.verifyOtp).toHaveBeenCalledTimes(1);
  });
});
