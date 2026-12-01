import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";
import { uzPhoneSchema } from "@/lib/validation/schemas";
import { computeBlindIndex, encryptSensitive } from "@/lib/crypto";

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

  const phoneProvided = parsed.data.phone !== undefined;
  const phone = phoneProvided ? (parsed.data.phone?.trim() || null) : undefined;
  const patch: Record<string, unknown> = {
    full_name: parsed.data.full_name,
  };

  if (!phoneProvided) {
    // Preserve the existing phone and encrypted metadata when the field is omitted.
  } else if (phone) {
    patch.phone = phone;
    let encrypted: ReturnType<typeof encryptSensitive>;
    let phoneHash: string;
    try {
      encrypted = encryptSensitive(phone);
      phoneHash = computeBlindIndex(phone);
    } catch (err) {
      console.error("[Customer Profile] Phone encryption is not configured:", err);
      return NextResponse.json({ error: "Telefon ma'lumotlarini xavfsiz saqlash sozlanmagan." }, { status: 503 });
    }

    const { data: duplicate, error: duplicateError } = await admin
      .from("profiles")
      .select("id")
      .eq("phone_hash", phoneHash)
      .neq("id", guard.ctx.userId)
      .limit(1)
      .maybeSingle();

    if (duplicateError) {
      console.error("[Customer Profile] Phone duplicate check failed:", duplicateError.message);
      return NextResponse.json({ error: "Telefon raqamini tekshirib bo'lmadi." }, { status: 500 });
    }
    if (duplicate) {
      return NextResponse.json({ error: "Bu telefon raqami boshqa akkauntga biriktirilgan." }, { status: 409 });
    }

    patch.phone_encrypted = encrypted.ciphertext;
    patch.phone_key_version = encrypted.keyVersion;
    patch.phone_hash = phoneHash;
  } else if (phoneProvided) {
    patch.phone = null;
    patch.phone_encrypted = null;
    patch.phone_key_version = null;
    patch.phone_hash = null;
  }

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
