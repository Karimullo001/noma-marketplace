import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";
import { uzPhoneSchema } from "@/lib/validation/schemas";

const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  phone: uzPhoneSchema.optional().or(z.literal("")),
});

export async function GET() {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;
  return NextResponse.json({
    profile: {
      id: guard.ctx.profile.id,
      full_name: guard.ctx.profile.full_name,
      phone: guard.ctx.profile.phone,
      role: guard.ctx.profile.role,
    },
  });
}

export async function PATCH(request: Request) {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Profil ma'lumotlari noto'g'ri" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  const { data: currentProfile, error: currentProfileError } = await admin
    .from("profiles")
    .select("phone")
    .eq("id", guard.ctx.userId)
    .maybeSingle();

  if (currentProfileError || !currentProfile) {
    console.error("[Customer Profile] Current profile lookup failed:", currentProfileError?.message || "Profile missing");
    return NextResponse.json({ error: "Profilni tekshirib bo'lmadi." }, { status: 503 });
  }

  const requestedPhone = parsed.data.phone?.trim() || null;
  const currentPhone = currentProfile.phone || null;
  if (parsed.data.phone !== undefined && requestedPhone !== currentPhone) {
    return NextResponse.json(
      { error: "Telefon raqamini o'zgartirish uchun avval SMS OTP orqali tasdiqlang. Profil oynasidan ismni yangilashingiz mumkin." },
      { status: 403 }
    );
  }

  const patch: Record<string, unknown> = {
    full_name: parsed.data.full_name,
  };

  const { data, error } = await admin
    .from("profiles")
    .update(patch)
    .eq("id", guard.ctx.userId)
    .select("id, full_name, phone, role")
    .single();

  if (error || !data) {
    console.error("[Customer Profile] Update failed:", error?.message || "Profile missing");
    return NextResponse.json({ error: "Profil ma'lumotlarini saqlab bo'lmadi." }, { status: 400 });
  }

  return NextResponse.json({ profile: data });
}
