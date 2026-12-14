import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/telegram/payment/webhook/route";

const { rpc, send, allowed, claim, from } = vi.hoisted(() => ({
  rpc: vi.fn(), send: vi.fn(), allowed: vi.fn(), claim: vi.fn(), from: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ rpc, from }) }));
vi.mock("@/lib/telegram/config", () => ({
  TELEGRAM_CONFIG: {}, verifyBotWebhookSecret: () => true,
  getAdminChatIds: () => ["710"], isAdminChatId: allowed,
}));
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: claim,
  completeProcessedResponse: async (_bot: string, _id: number, response: Response) => response,
  failProcessedUpdate: vi.fn(),
}));
vi.mock("@/lib/telegram/callback-guard", () => ({ claimCallbackTap: async () => true }));
vi.mock("@/lib/telegram/client", () => ({
  sendTelegramMessage: send, editTelegramMessageText: vi.fn(),
  answerTelegramCallbackQuery: vi.fn(), escapeHtml: (value: string) => value,
}));

function request(update: object) {
  return new NextRequest("http://localhost/api/telegram/payment/webhook", {
    method: "POST", body: JSON.stringify(update),
  });
}
const message = {
  message_id: 500, chat: { id: 14, type: "private" }, from: { id: 14 },
  caption: "NM-ABCD2",
};
const file = { file_id: "telegram-pdf", file_unique_id: "stable-pdf", mime_type: "application/pdf", file_size: 1024 };

beforeEach(() => {
  vi.resetAllMocks();
  claim.mockResolvedValue(true);
});

it("submits a PDF with its reference and queues review only once for a replayed update", async () => {
  rpc.mockResolvedValue({ data: { status: "submitted" } });
  claim.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const update = { update_id: 620, message: { ...message, document: file } };
  const responses = await Promise.all([POST(request(update)), POST(request(update))]);
  expect(responses.map(({ status }) => status)).toEqual([200, 200]);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("submit_payment_receipt", {
    p_telegram_id: "14", p_reference_code: "NM-ABCD2", p_file_id: "telegram-pdf",
    p_file_unique_id: "stable-pdf", p_file_type: "document", p_admin_chat_ids: ["710"],
  });
});

it("rejects oversized receipt files explicitly", async () => {
  const response = await POST(request({
    update_id: 621,
    message: { ...message, document: { ...file, file_size: 11 * 1024 * 1024 } },
  }));
  expect(response.status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith("payment", 14, expect.objectContaining({ text: expect.stringContaining("10 MB") }));
});

it("allows only an administrator to approve a receipt", async () => {
  const response = await POST(request({
    update_id: 622, callback_query: {
      id: "receipt-approval", from: { id: 14 },
      message: { ...message, message_id: 501 },
      data: "pay_approve:ac0fbf95-8a46-49ff-bbef-feaa99adcd27",
    },
  }));
  expect(response.status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
});

it("returns only payment requests belonging to the private-chat sender", async () => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [{ reference_code: "NM-ABCD2", status: "submitted" }] }),
  };
  from.mockReturnValue(query);
  const response = await POST(request({ update_id: 623, message: { ...message, text: "/holat" } }));
  expect(response.status).toBe(200);
  expect(query.eq).toHaveBeenCalledWith("telegram_id", "14");
  expect(send).toHaveBeenCalledWith("payment", 14, expect.objectContaining({
    text: expect.stringContaining("NM-ABCD2"),
  }));
});
