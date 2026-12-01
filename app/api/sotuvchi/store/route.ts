import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { storeCreateSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils";

type WorkingHoursDay = { open: string; close: string } | null;
type WorkingHours = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", WorkingHoursDay>;

function normalizeWorkingHours(value?: string): { value?: WorkingHours; error?: string } {
  if (!value?.trim()) return {};
  const input = value.trim();
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

  const makeDay = (open: unknown, close: unknown): WorkingHoursDay | undefined => {
    if (open === null && close === null) return null;
    if (typeof open !== "string" || typeof close !== "string") return undefined;
    if (!timePattern.test(open) || !timePattern.test(close) || open >= close) return undefined;
    return { open, close };
  };

  if (input.startsWith("{")) {
    let parsed: unknown;
    try { parsed = JSON.parse(input); }
    catch { return { error: "Ish vaqtining JSON formati noto'g'ri." }; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: "Haftalik ish jadvali obyekt bo'lishi kerak." };
    }
    const source = parsed as Record<string, unknown>;
    const result = {} as WorkingHours;
    for (const day of days) {
      const raw = source[day];
      if (raw === null || raw === undefined) { result[day] = null; continue; }
      if (typeof raw !== "object" || Array.isArray(raw)) {
        return { error: day + " kuni uchun ish vaqti noto'g'ri." };
      }
      const item = raw as Record<string, unknown>;
      const normalized = makeDay(item.open, item.close);
      if (normalized === undefined) return { error: day + " kuni uchun ochilish/yopilish vaqti noto'g'ri." };
      result[day] = normalized;
    }
    return { value: result };
  }

  const match = input.match(/^((?:[01]\d|2[0-3]):[0-5]\d)\s*[-–]\s*((?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!match || match[1] >= match[2]) {
    return { error: "Ish vaqtini HH:MM - HH:MM formatida kiriting yoki haftalik JSON jadval yuboring." };
  }
  const weekdayHours = { open: match[1], close: match[2] };
  return { value: { mon: weekdayHours, tue: weekdayHours, wed: weekdayHours, thu: weekdayHours, fri: weekdayHours, sat: weekdayHours, sun: null } };
}

export async function GET() {
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ store: guard.ctx.store ?? null });
}

export async function POST(request: Request) {
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = storeCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Do'kon ma'lumotlari noto'g'ri" },
      { status: 400 }
    );
  }

  const supabase = createAdminSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  const hours = normalizeWorkingHours(parsed.data.working_hours);
  if (hours.error) return NextResponse.json({ error: hours.error }, { status: 400 });

  const socialLinks: Record<string, string> = {
    ...(guard.ctx.store?.social_links ?? {}),
  };
  delete socialLinks.working_hours;
  if (parsed.data.telegram !== undefined) {
    if (parsed.data.telegram) socialLinks.telegram = parsed.data.telegram;
    else delete socialLinks.telegram;
  }
  if (parsed.data.instagram !== undefined) {
    if (parsed.data.instagram) socialLinks.instagram = parsed.data.instagram;
    else delete socialLinks.instagram;
  }
  if (parsed.data.banner_url !== undefined) {
    if (parsed.data.banner_url) socialLinks.banner_url = parsed.data.banner_url;
    else delete socialLinks.banner_url;
  }

  if (guard.ctx.store) {
    const updatePayload = {
      name: parsed.data.name,
      description: parsed.data.description,
      address: parsed.data.address,
      city: parsed.data.city,
      category: parsed.data.category,
      phone: parsed.data.phone,
      logo_url: parsed.data.logo_url ?? guard.ctx.store.logo_url,
      social_links: socialLinks,
      ...(hours.value ? { working_hours: hours.value } : {}),
    };
    const { data, error } = await supabase
      .from("stores")
      .update(updatePayload)
      .eq("id", guard.ctx.store.id)
      .eq("seller_id", guard.ctx.userId)
      .select("*")
      .single();

    if (error) {
      console.error("[Store API] Update failed:", error.message);
      return NextResponse.json({ error: "Do'kon ma'lumotlarini saqlab bo'lmadi" }, { status: 400 });
    }
    return NextResponse.json({ store: data });
  }

  const uniqueSlug = `${slugify(parsed.data.name)}-${Date.now().toString(36).slice(-4)}`;

  const { data, error } = await supabase
    .from("stores")
    .insert({
      seller_id: guard.ctx.userId,
      name: parsed.data.name,
      slug: uniqueSlug,
      description: parsed.data.description,
      address: parsed.data.address,
      city: parsed.data.city,
      category: parsed.data.category,
      phone: parsed.data.phone,
      logo_url: parsed.data.logo_url ?? null,
      social_links: socialLinks,
      ...(hours.value ? { working_hours: hours.value } : {}),
      status: "active",
      verification_status: "pending",
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Notify admin bot on new store creation
  import("@/lib/telegram/events").then(({ notifyAdminNewStore }) => {
    notifyAdminNewStore(data.id).catch((err) => {
      console.error("[Store API] Failed to notify admin bot of new store:", err);
    });
  });

  return NextResponse.json({ store: data, requiresVerification: true }, { status: 201 });
}
