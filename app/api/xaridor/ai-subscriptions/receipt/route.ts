import { inTelegramApp, starsRequired } from "@/lib/telegram/payment-context";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { AI_RECEIPT_BUCKET, MAX_RECEIPT_SIZE, readAiReceipt } from "@/lib/payments/ai-receipts";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;
  if (inTelegramApp()) return NextResponse.json({ error: starsRequired }, { status: 409 });
  const form = await request.formData().catch(() => null);
  const requestId = z.string().uuid().safeParse(form?.get("request_id"));
  const file = form?.get("receipt");
  if (!requestId.success || !(file instanceof File) || file.size > MAX_RECEIPT_SIZE) {
    return NextResponse.json({ error: "PDF, JPG yoki PNG chekni 4 MB gacha yuklang." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const receipt = readAiReceipt(bytes);
  if (!receipt) return NextResponse.json({ error: "Chek formati noto‘g‘ri." }, { status: 400 });

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Chek xizmati vaqtincha mavjud emas." }, { status: 503 });
  const { data: payment, error: paymentError } = await admin.from("payment_requests")
    .select("status,expires_at").eq("id", requestId.data).eq("buyer_user_id", guard.ctx.userId).maybeSingle();
  if (paymentError) return NextResponse.json({ error: "To‘lov so‘rovini yuklab bo‘lmadi." }, { status: 503 });
  if (!payment) return NextResponse.json({ error: "To‘lov so‘rovi topilmadi." }, { status: 404 });
  if (payment.status === "pending" && Date.parse(payment.expires_at) <= Date.now()) {
    return NextResponse.json({ error: "So‘rov muddati tugagan. Tarifni qayta tanlang." }, { status: 409 });
  }

  const path = `ai/${requestId.data}/${receipt.digest}.${receipt.extension}`;
  const bucket = admin.storage.from(AI_RECEIPT_BUCKET);
  if (payment.status === "pending") {
    const { error } = await bucket.upload(path, bytes, { contentType: receipt.contentType, upsert: false });
    if (error && !("statusCode" in error && String(error.statusCode) === "409") && error.message !== "The resource already exists") {
      return NextResponse.json({ error: "Chekni saqlab bo‘lmadi." }, { status: 503 });
    }
  }
  const { data: status, error } = await admin.rpc("submit_ai_stylist_receipt", {
    p_user_id: guard.ctx.userId, p_request_id: requestId.data, p_path: path, p_digest: receipt.digest,
  });
  if (error) return NextResponse.json({ error: "Chekni qabul qilib bo‘lmadi." }, { status: 503 });
  if (status === "duplicate") {
    await bucket.remove([path]);
    return NextResponse.json({ error: "Bu chek boshqa so‘rov uchun yuborilgan." }, { status: 409 });
  }
  if (status !== "submitted") {
    const { data: stored } = await admin.from("payment_receipts").select("id").eq("storage_path", path).maybeSingle();
    if (!stored && payment.status === "pending") await bucket.remove([path]);
    return NextResponse.json({ error: "Bu so‘rov endi chek qabul qilmaydi." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
