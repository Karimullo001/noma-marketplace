import { inTelegramApp, starsRequired } from "@/lib/telegram/payment-context";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { getAiOffer } from "@/lib/ai/offers";
import { encryptStorePaymentCard } from "@/lib/payments/store-card";
import { getAiPaymentDetails, unpackWebTransfer } from "@/lib/payments/ai-receipts";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;
  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Obunalar vaqtincha mavjud emas." }, { status: 503 });

  const [usage, history] = await Promise.all([
    admin.rpc("get_ai_stylist_usage", { p_user_id: guard.ctx.userId }),
    admin.from("payment_requests").select("id, plan, amount_uzs, reference_code, status, expires_at, reject_reason")
      .eq("buyer_user_id", guard.ctx.userId).order("created_at", { ascending: false }).limit(10),
  ]);
  if (usage.error || history.error) {
    return NextResponse.json({ error: "Obunalarni yuklab bo‘lmadi." }, { status: 503 });
  }
  const requests = history.data ?? [];
  const pendingIds = requests.filter((row) => row.status === "pending" && Date.parse(row.expires_at) > Date.now()).map((row) => row.id);
  const destinations: Record<string, ReturnType<typeof getAiPaymentDetails>> = {};
  if (!inTelegramApp() && pendingIds.length) {
    const { data, error } = await admin.from("web_transfer_destinations")
      .select("request_id,card_encrypted,card_key_version").in("request_id", pendingIds);
    if (error) return NextResponse.json({ error: "Rekvizitlarni yuklab bo‘lmadi." }, { status: 503 });
    try {
      // Older requests predate destination snapshots.
      for (const id of pendingIds) destinations[id] = getAiPaymentDetails();
      for (const row of data ?? []) destinations[row.request_id] = unpackWebTransfer(row);
    } catch {
      return NextResponse.json({ error: "Saqlangan karta rekvizitlarini ochib bo‘lmadi." }, { status: 503 });
    }
  }
  return NextResponse.json({ usage: usage.data, history: requests, destinations });
}

export async function POST(request: Request) {
  const guard = await requireUser();
  if (!guard.ok) return guard.response;
  if (inTelegramApp()) return NextResponse.json({ error: starsRequired }, { status: 409 });
  const body = await request.json().catch(() => null);
  const offer = getAiOffer(body?.offer);
  if (!offer) return NextResponse.json({ error: "Tarif yoki paket topilmadi." }, { status: 400 });

  const admin = createAdminSupabaseClient();
  const paymentDetails = getAiPaymentDetails();
  if (!admin || !paymentDetails) {
    return NextResponse.json({ error: "Obuna to‘lovi vaqtincha sozlanmagan." }, { status: 503 });
  }

  try {
    const card = encryptStorePaymentCard(paymentDetails.cardNumber, paymentDetails.holder, paymentDetails.clickUrl ?? undefined, paymentDetails.paymeUrl ?? undefined);
    const { data, error } = await admin.rpc("create_web_subscription_transfer", {
      p_user: guard.ctx.userId, p_plan: offer.code, p_card: card.card_encrypted, p_version: card.card_key_version, p_recipient: card.card_hash,
    });
    if (error || !data?.id) throw new Error("Request unavailable");
    const snapshot = await admin.from("web_transfer_destinations").select("card_encrypted,card_key_version")
      .eq("request_id", data.id).single();
    if (snapshot.error || !snapshot.data) throw new Error("Destination unavailable");
    return NextResponse.json({ payment: data, paymentDetails: unpackWebTransfer(snapshot.data) });
  } catch {
    return NextResponse.json({ error: "To‘lov so‘rovini yaratib bo‘lmadi." }, { status: 503 });
  }
}
