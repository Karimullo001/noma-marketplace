import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { storeCreateSchema, storeUpdateSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils";
import { encryptStorePaymentCard, mergeStoreRecipientLinks } from "@/lib/payments/store-card";
import { readSellerStoreCard } from "@/lib/payments/store-card-access";
import { STORE_SAFE_COLUMNS } from "@/lib/payments/store-safe-columns";
import type { Store } from "@/types/database";

async function serializeSellerStore(row: Store | null | undefined, userId: string) {
  if (!row) return null;
  const card = await readSellerStoreCard(userId, row.id);
  return {
    ...row,
    click_url: card?.clickUrl || "",
    payme_url: card?.paymeUrl || "",
    payment_card_number: card?.cardNumber || "",
    payment_card_holder_name: card?.cardHolderName || "",
  };
}

export async function GET() {
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ store: await serializeSellerStore(guard.ctx.store, guard.ctx.userId) });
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

  const parsed = (guard.ctx.store ? storeUpdateSchema : storeCreateSchema).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Do'kon ma'lumotlari noto'g'ri" },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });

  const socialLinks: Record<string, string> = {
    ...((guard.ctx.store?.social_links as Record<string, string> | undefined) || {}),
  };
  if (parsed.data.telegram !== undefined) socialLinks.telegram = parsed.data.telegram;
  if (parsed.data.instagram !== undefined) socialLinks.instagram = parsed.data.instagram;
  if (parsed.data.banner_url) socialLinks.banner_url = parsed.data.banner_url;
  if (parsed.data.working_hours !== undefined) socialLinks.working_hours = parsed.data.working_hours;

  let cardUpdate: Record<string, string | null> = {};
  if (parsed.data.clear_payment_card) {
    cardUpdate = { card_encrypted: null, card_key_version: null, card_hash: null };
  } else if (parsed.data.payment_card_number) {
    try {
      const needsPreviousLinks = parsed.data.click_url === undefined || parsed.data.payme_url === undefined;
      const previous = guard.ctx.store && needsPreviousLinks ? await readSellerStoreCard(guard.ctx.userId, guard.ctx.store.id) : null;
      const links = mergeStoreRecipientLinks(parsed.data.payment_card_number, parsed.data, previous);
      cardUpdate = encryptStorePaymentCard(
        parsed.data.payment_card_number,
        parsed.data.payment_card_holder_name || "", links.clickUrl, links.paymeUrl
      );
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Karta ma'lumotlari noto'g'ri." },
        { status: 400 }
      );
    }
  }

  // The card fields are managed columns protected by a database trigger.
  // Use service role only when changing those fields, after requireRole has
  // verified the seller and the update remains constrained to their store ID.
  const writer = Object.keys(cardUpdate).length > 0
    ? createAdminSupabaseClient()
    : supabase;
  if (!writer) {
    return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });
  }

  const baseValues = {
    name: parsed.data.name,
    description: parsed.data.description,
    address: parsed.data.address,
    city: parsed.data.city,
    category: parsed.data.category,
    phone: parsed.data.phone,
    logo_url: parsed.data.logo_url ?? guard.ctx.store?.logo_url ?? null,
    social_links: socialLinks,
    ...cardUpdate,
  };

  if (guard.ctx.store) {
    const { data, error } = await writer
      .from("stores")
      .update(baseValues)
      .eq("id", guard.ctx.store.id)
      .eq("seller_id", guard.ctx.userId)
      .select(STORE_SAFE_COLUMNS)
      .single();

    if (error || !data) {
      console.error("[Store API] Store update failed:", error?.code || "no-data");
      return NextResponse.json({ error: "Do'kon ma'lumotlarini saqlab bo'lmadi." }, { status: 400 });
    }
    return NextResponse.json({ store: await serializeSellerStore(data as Store, guard.ctx.userId) });
  }

  const uniqueSlug = `${slugify(parsed.data.name)}-${Date.now().toString(36).slice(-4)}`;
  const { data, error } = await writer
    .from("stores")
    .insert({
      ...baseValues,
      seller_id: guard.ctx.userId,
      slug: uniqueSlug,
      status: "active",
      verification_status: "pending",
    })
    .select(STORE_SAFE_COLUMNS)
    .single();

  if (error || !data) {
    console.error("[Store API] Store create failed:", error?.code || "no-data");
    return NextResponse.json({ error: "Do'kon yaratib bo'lmadi." }, { status: 400 });
  }

  await import("@/lib/telegram/events").then(({ notifyAdminNewStore }) => {
    return notifyAdminNewStore(data.id).catch((err) => {
      console.error("[Store API] Failed to notify admin bot of new store:", err);
    });
  });

  return NextResponse.json({ store: await serializeSellerStore(data as Store, guard.ctx.userId) }, { status: 201 });
}
