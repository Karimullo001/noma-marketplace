import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getAuthProviderStatus } from "@/lib/config";
import { smsVerifySchema } from "@/lib/validation/schemas";
import { checkAndIncrementRateLimit, resetRateLimit } from "@/lib/security/rate-limit";
import { encryptSensitive, computeBlindIndex } from "@/lib/crypto";

export async function POST(request: Request) {
  const authStatus = getAuthProviderStatus();
  if (!authStatus.supabaseReady || !authStatus.sms) {
    return NextResponse.json(
      { error: "SMS provayderi hali sozlanmagan.", code: "PROVIDER_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov formati" }, { status: 400 });
  }

  const parsed = smsVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ma'lumotlar noto'g'ri" },
      { status: 400 }
    );
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rlKey = `sms_verify:${parsed.data.phone}:${ip}`;
  const adminClient = createAdminSupabaseClient();
  if (!adminClient) {
    return NextResponse.json({ error: "Xavfsizlik tekshiruvi vaqtincha mavjud emas." }, { status: 503 });
  }

  {
    const rl = await checkAndIncrementRateLimit(adminClient, rlKey, {
      maxAttempts: 5,
      windowMinutes: 15,
      lockoutMinutes: 15,
    });
    if (!rl.allowed) {
      return NextResponse.json({ error: rl.message }, { status: 429 });
    }
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });
  }

  const { data, error } = await supabase.auth.verifyOtp({
    phone: parsed.data.phone,
    token: parsed.data.token,
    type: "sms",
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: "Tasdiqlash kodi noto'g'ri yoki muddati tugagan." },
      { status: 400 }
    );
  }

  await resetRateLimit(adminClient, rlKey);

  let encryptedPhone: ReturnType<typeof encryptSensitive>;
  let phoneHash: string;
  try {
    encryptedPhone = encryptSensitive(parsed.data.phone);
    phoneHash = computeBlindIndex(parsed.data.phone);
  } catch (err) {
    console.error("[SMS Verify] Phone encryption is not configured:", err);
    return NextResponse.json({ error: "Telefon ma'lumotlarini xavfsiz saqlash sozlanmagan." }, { status: 503 });
  }

  const { data: duplicatePhone, error: duplicatePhoneError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("phone_hash", phoneHash)
    .neq("id", data.user.id)
    .limit(1)
    .maybeSingle();

  if (duplicatePhoneError) {
    console.error("[SMS Verify] Duplicate phone lookup failed:", duplicatePhoneError.message);
    return NextResponse.json({ error: "Telefon raqamini tekshirib bo'lmadi." }, { status: 500 });
  }
  if (duplicatePhone) {
    return NextResponse.json({ error: "Bu telefon raqami boshqa akkauntga biriktirilgan." }, { status: 409 });
  }

  const profilePatch: Record<string, unknown> = {
    phone: parsed.data.phone,
    phone_encrypted: encryptedPhone.ciphertext,
    phone_key_version: encryptedPhone.keyVersion,
    phone_hash: phoneHash,
  };
  if (parsed.data.fullName) profilePatch.full_name = parsed.data.fullName;

  const { error: profileUpdateError } = await adminClient
    .from("profiles")
    .update(profilePatch)
    .eq("id", data.user.id);

  if (profileUpdateError) {
    console.error("[SMS Verify] Profile update failed:", profileUpdateError.message);
    return NextResponse.json({ error: "Telefon tasdiqlandi, ammo profil ma'lumotlarini saqlashda xatolik yuz berdi." }, { status: 500 });
  }

  return NextResponse.json({ success: true, redirectTo: "/xaridor" });
}
