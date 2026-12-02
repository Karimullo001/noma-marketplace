import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { productFormSchema } from "@/lib/validation/schemas";
import { slugify } from "@/lib/utils";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;
  if (!guard.ctx.store) return NextResponse.json({ error: "Do'kon topilmadi" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  const { data: existing, error: existingError } = await supabase
    .from("products")
    .select("id, store_id, moderation_status")
    .eq("id", id)
    .eq("store_id", guard.ctx.store.id)
    .maybeSingle();

  if (existingError) {
    console.error("[Seller Product API] Failed to load product:", existingError.message);
    return NextResponse.json({ error: "Mahsulotni tekshirib bo'lmadi" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Mahsulot topilmadi" }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  // Quick archive / restore toggle
  if (typeof body.is_archived === "boolean" && Object.keys(body).length <= 2) {
    const { data, error } = await supabase
      .from("products")
      .update({
        is_archived: body.is_archived,
        // Restoring an archived listing requires a fresh moderation pass.
        is_active: false,
        moderation_status: body.is_archived ? existing.moderation_status : "pending",
      })
      .eq("id", id)
      .eq("store_id", guard.ctx.store.id)
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ product: data });
  }

  const parsed = productFormSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ma'lumotlar noto'g'ri" },
      { status: 400 }
    );
  }

  let brandId: string | null = null;
  if (parsed.data.brand_name?.trim()) {
    const brandSlug = slugify(parsed.data.brand_name);
    const { data: foundBrand, error: brandLookupError } = await supabase.from("brands").select("id").eq("slug", brandSlug).maybeSingle();
    if (brandLookupError) {
      console.error("[Seller Product API] Brand lookup failed:", brandLookupError.message);
      return NextResponse.json({ error: "Brendni tekshirib bo'lmadi" }, { status: 500 });
    }
    if (foundBrand) {
      brandId = foundBrand.id;
    } else {
      const { data: createdBrand, error: brandCreateError } = await supabase
        .from("brands")
        .insert({ name: parsed.data.brand_name.trim(), slug: brandSlug })
        .select("id")
        .single();
      if (brandCreateError) {
        console.error("[Seller Product API] Brand creation failed:", brandCreateError.message);
        return NextResponse.json({ error: "Brendni saqlab bo'lmadi" }, { status: 500 });
      }
      brandId = createdBrand.id;
    }
  }

  const { data: updated, error: updErr } = await supabase
    .from("products")
    .update({
      category_id: parsed.data.category_id,
      brand_id: brandId,
      name: parsed.data.name,
      description: parsed.data.description,
      gender: parsed.data.gender,
      material: parsed.data.material || null,
      condition: parsed.data.condition,
      base_price: parsed.data.base_price,
      discount_price: parsed.data.discount_price ?? null,
      images: parsed.data.images,
      moderation_status: "pending",
      is_active: false,
    })
    .eq("id", id)
    .eq("store_id", guard.ctx.store.id)
    .select("*")
    .single();

  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 400 });

  // Sync variants
  for (const v of parsed.data.variants) {
    if (v.id) {
      const { data: updatedVariant, error: variantUpdateError } = await supabase
        .from("product_variants")
        .update({
          size: v.size,
          color: v.color,
          color_hex: v.color_hex || null,
          sku: v.sku || null,
          stock_quantity: v.stock_quantity,
        })
        .eq("id", v.id)
        .eq("product_id", id)
        .select("id")
        .maybeSingle();

      if (variantUpdateError || !updatedVariant) {
        console.error("[Seller Product API] Variant update failed:", variantUpdateError?.message || "Variant not found for this product");
        return NextResponse.json({ error: "Mahsulot varianti yangilanmadi" }, { status: 400 });
      }
    } else {
      const { error: variantInsertError } = await supabase.from("product_variants").upsert(
        {
          product_id: id,
          size: v.size,
          color: v.color,
          color_hex: v.color_hex || null,
          sku: v.sku || null,
          stock_quantity: v.stock_quantity,
        },
        { onConflict: "product_id,size,color" }
      );

      if (variantInsertError) {
        console.error("[Seller Product API] Variant insert failed:", variantInsertError.message);
        return NextResponse.json({ error: "Yangi mahsulot varianti saqlanmadi" }, { status: 400 });
      }
    }
  }

  return NextResponse.json({ product: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;
  if (!guard.ctx.store) return NextResponse.json({ error: "Do'kon topilmadi" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });
  const { error } = await supabase
    .from("products")
    .update({ is_archived: true, is_active: false })
    .eq("id", id)
    .eq("store_id", guard.ctx.store.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ success: true });
}
