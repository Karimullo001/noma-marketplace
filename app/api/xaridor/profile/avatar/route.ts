import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_SIZE_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Server bazasi sozlanmagan." }, { status: 503 });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Rasm fayli noto'g'ri." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Galereyadan rasm tanlang." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json({ error: "Faqat JPG, PNG yoki WEBP rasm yuklash mumkin." }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_SIZE_BYTES) {
    return NextResponse.json({ error: "Rasm 5 MB dan kichik bo'lishi kerak." }, { status: 400 });
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const filePath = `${guard.ctx.userId}/avatar.${extension}`;
  const previousUrl = guard.ctx.profile.avatar_url;

  const { error: uploadError } = await admin.storage.from("avatars").upload(filePath, Buffer.from(await file.arrayBuffer()), {
    contentType: file.type,
    upsert: true,
    cacheControl: "3600",
  });
  if (uploadError) {
    console.error("[Profile Avatar] Upload failed:", uploadError);
    return NextResponse.json({ error: "Profil rasmi yuklanmadi. Qayta urinib ko'ring." }, { status: 500 });
  }

  const { data: publicData } = admin.storage.from("avatars").getPublicUrl(filePath);
  const avatarUrl = publicData.publicUrl;

  const { error: profileError } = await admin
    .from("profiles")
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq("id", guard.ctx.userId);

  if (profileError) {
    console.error("[Profile Avatar] Profile update failed:", profileError);
    return NextResponse.json({ error: "Rasm yuklandi, ammo profilga bog'lanmadi." }, { status: 500 });
  }

  // Remove the previous avatar only when it belongs to this user's own avatar folder.
  const bucketMarker = "/storage/v1/object/public/avatars/";
  if (previousUrl?.includes(bucketMarker)) {
    const oldPath = previousUrl.split(bucketMarker)[1]?.split("?")[0];
    if (oldPath?.startsWith(`${guard.ctx.userId}/`) && oldPath !== filePath) {
      await admin.storage.from("avatars").remove([decodeURIComponent(oldPath)]).catch(() => null);
    }
  }

  return NextResponse.json({ avatar_url: avatarUrl });
}
