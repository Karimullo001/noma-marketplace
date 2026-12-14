import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getSellerCodeExpiryHours, isTelegramConfigured } from "@/lib/config";
import { generateOneTimeSellerCode, getCodePrefix, hashInvitationCode } from "@/lib/security/code-hash";
import { sendSellerCodeToAdminTelegram } from "@/lib/telegram/bot";
import { z } from "zod";

const adminAppActionSchema = z.object({
  action: z.enum(["revoke_code", "regenerate_code"]),
  application_id: z.string().uuid(),
  code_id: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const guard = await requireRole(["admin"]);
  if (!guard.ok) return guard.response;

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = adminAppActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "So'rov parametrlari noto'g'ri" }, { status: 400 });
  }

  const regenerate = parsed.data.action === "regenerate_code";
  if (regenerate && !isTelegramConfigured()) {
    return NextResponse.json({ error: "Telegram bot sozlanmagan" }, { status: 503 });
  }

  const plaintextCode = regenerate ? generateOneTimeSellerCode() : null;
  const codePrefix = plaintextCode ? getCodePrefix(plaintextCode) : null;
  const expiresAt = new Date(Date.now() + getSellerCodeExpiryHours() * 3600_000).toISOString();

  const { data: decision, error } = await adminClient.rpc("set_seller_invitation", {
    p_application_id: parsed.data.application_id,
    p_actor_id: guard.ctx.userId,
    p_code_hash: plaintextCode ? hashInvitationCode(plaintextCode) : null,
    p_code_prefix: codePrefix,
    p_expires_at: regenerate ? expiresAt : null,
  });

  if (error || !decision) {
    console.error("[Admin Applications] Invitation action failed:", error);
    return NextResponse.json({ error: "Taklif kodini yangilab bo'lmadi" }, { status: 503 });
  }
  if (decision.status === "not_found") {
    return NextResponse.json({ error: "Ariza topilmadi" }, { status: 404 });
  }
  if (decision.status === "already_approved") {
    return NextResponse.json({ error: "Ariza allaqachon tasdiqlangan" }, { status: 409 });
  }
  if (decision.status === "duplicate") {
    return NextResponse.json({ success: true, message: "Bu amal avval bajarilgan" });
  }

  if (plaintextCode) {
    const delivery = await sendSellerCodeToAdminTelegram({
      applicantName: decision.full_name,
      applicantEmail: decision.email,
      code: plaintextCode,
      expiresAtIso: expiresAt,
      isRegenerated: true,
    });

    if (!delivery.sent) {
      const { error: revokeError } = await adminClient.from("seller_invitation_codes")
        .update({ is_revoked: true }).eq("id", decision.code_id).eq("is_used", false);
      if (revokeError) console.error("[Admin Applications] Undelivered code revocation failed:", revokeError);
      return NextResponse.json({ error: delivery.error || "Telegram xabar yuborilmadi" }, { status: 502 });
    }
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: regenerate ? "REGENERATE_INVITATION_CODE" : "REVOKE_INVITATION_CODE",
    entityType: "seller_application",
    entityId: parsed.data.application_id,
    details: { applicant_email: decision.email, ...(codePrefix ? { code_prefix: codePrefix } : {}) },
  });

  return NextResponse.json({
    success: true,
    message: regenerate ? "Yangi kod Telegram botga yuborildi" : "Kod bekor qilindi",
  });
}
