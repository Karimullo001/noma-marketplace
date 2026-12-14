import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { z } from "zod";

const favSchema = z.object({ product_id: z.string().uuid(), favorited: z.boolean().optional() });

export async function GET() {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase!
    .from("favorites")
    .select("id, product_id, product:products(*, store:stores(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs), brand:brands(*), variants:product_variants(*))")
    .eq("user_id", guard.ctx.userId)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ favorites: data ?? [] });
}

export async function POST(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = favSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Mahsulot ID noto'g'ri" }, { status: 400 });

  const supabase = await createServerSupabaseClient();
  const userId = guard.ctx.userId;
  const productId = parsed.data.product_id;
  let desired = parsed.data.favorited;
  // Older clients sent a toggle without the desired state.
  if (desired === undefined) {
    const { data, error } = await supabase!.from("favorites").select("id")
      .eq("user_id", userId).eq("product_id", productId).maybeSingle();
    if (error) return NextResponse.json({ error: "Sevimlilar yuklanmadi." }, { status: 503 });
    desired = !data;
  }

  const { error } = desired
    ? await supabase!.from("favorites").upsert({ user_id: userId, product_id: productId }, {
        onConflict: "user_id,product_id", ignoreDuplicates: true,
      })
    : await supabase!.from("favorites").delete().eq("user_id", userId).eq("product_id", productId);

  if (error) return NextResponse.json({ error: "Sevimlilar saqlanmadi." }, { status: 400 });
  return NextResponse.json({ favorited: desired });
}
