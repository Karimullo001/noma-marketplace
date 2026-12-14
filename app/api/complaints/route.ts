import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext, requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";
import { escapeHtml, sendTelegramMessage } from "@/lib/telegram/client";
import { getAdminChatIds } from "@/lib/telegram/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["admin"]);
  if (!guard.ok) return guard.response;

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });

  const { data: logs, error } = await admin
    .from("admin_complaint_queue")
    .select("id,actor_id,details,created_at")
    .order("resolved")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const complaints = (logs || []).map((l) => {
    const details = (l.details || {}) as Record<string, unknown>;
    return {
      id: l.id,
      reporter_id: l.actor_id,
      reporter_role: (details.actor_role as string) || "customer",
      reporter_name: (details.reporter_name as string) || "Foydalanuvchi",
      reporter_phone: (details.reporter_phone as string) || "",
      subject: (details.subject as string) || "Murojaat",
      description: (details.description as string) || "",
      target_type: (details.target_type as string) || "platform",
      status: (details.status as string) || "pending",
      admin_notes: (details.admin_notes as string) || "",
      created_at: l.created_at,
    };
  });

  return NextResponse.json({ complaints });
}

export async function POST(req: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "Shikoyat yuborish uchun tizimga kiring." }, { status: 401 });
  }

  const parsed = z.object({
    subject: z.string().trim().min(3).max(160),
    description: z.string().trim().min(5).max(3000),
    target_type: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(40).optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Mavzu va shikoyat matnini tekshiring." }, { status: 400 });
  }
  const { subject, description, phone, target_type } = parsed.data;

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });

  const reporterName = ctx.profile.full_name || ctx.email || "Foydalanuvchi";
  const reporterPhone = phone || ctx.profile.phone || "";
  const targetType = target_type || "platform";

  const { data: inserted, error } = await admin
    .from("audit_logs")
    .insert({
      actor_id: ctx.userId,
      actor_email: ctx.email,
      action: "complaint_filed",
      entity_type: "complaint",
      details: {
        actor_role: ctx.profile.role,
        reporter_name: reporterName,
        reporter_phone: reporterPhone,
        subject,
        description,
        target_type: targetType,
        status: "pending",
        admin_notes: "",
      },
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Notify all Admin Telegram bots immediately
  const adminChatIds = getAdminChatIds();
  const roleLabel = ctx.profile.role === "seller" ? "Sotuvchi" : "Xaridor";
  const msg =
    `⚠️ <b>YANGI SHIKOYAT / MUROJAAT</b>\n\n` +
    `👤 <b>Kimdan:</b> ${escapeHtml(reporterName)} (${roleLabel})\n` +
    (reporterPhone ? `📞 <b>Telefon:</b> ${escapeHtml(reporterPhone)}\n` : "") +
    `📌 <b>Mavzu:</b> ${escapeHtml(subject)}\n` +
    `📝 <b>Matn:</b> ${escapeHtml(description)}`;

  await Promise.all(adminChatIds.map((chatId) =>
    sendTelegramMessage("admin", chatId, { text: msg }).catch((err) => {
      console.error("[Complaints] Failed to notify admin chat:", err);
    })
  ));

  return NextResponse.json({ ok: true, id: inserted.id }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireRole(["admin"]);
  if (!guard.ok) return guard.response;

  const parsed = z.object({
    id: z.string().uuid(),
    status: z.enum(["pending", "investigating", "resolved"]),
    admin_notes: z.string().trim().max(3000).optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Murojaat yoki holat noto‘g‘ri." }, { status: 400 });
  }
  const body = parsed.data;

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });

  const { data, error } = await admin.rpc("decide_complaint", {
    p_id: body.id, p_actor: guard.ctx.userId, p_status: body.status, p_notes: body.admin_notes ?? null,
  });
  if (error) return NextResponse.json({ error: "Murojaat holati saqlanmadi." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Murojaat topilmadi yoki avval yopilgan." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
