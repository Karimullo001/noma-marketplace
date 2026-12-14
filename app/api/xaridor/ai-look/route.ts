import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { aiPlanAllowsPhotos } from "@/lib/ai/offers";
import { AI_MODELS, getCandidateLimitForPlan, type AiPlanTier } from "@/lib/ai/models";
import { isOpenAIConfigured, V2_CONFIG } from "@/lib/config";
import { validStylistImage } from "@/lib/ai/input-image";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const OCCASION_CATEGORY_MAP: Record<string, string[]> = {
  "klassik": ["kostyum", "ko'ylak", "shim", "tuflya", "galstuk", "poyabzal", "klassik", "rasmiy", "to'y", "libos", "ofis"],
  "to'y": ["kostyum", "ko'ylak", "shim", "tuflya", "galstuk", "poyabzal", "klassik", "rasmiy", "to'y", "libos"],
  "sport": ["krossofka", "sport", "futbolka", "shim", "erkin", "jogger", "trener"],
  "casual": ["futbolka", "jinsi", "krossofka", "casual", "kundalik", "erkin", "ko'ylak"],
  "bahorgi": ["ko'ylak", "yubka", "yengil", "bahor", "bluzka", "poyabzal", "sandal"],
  "elegant": ["ko'ylak", "kostyum", "tuflya", "klassik", "poyabzal", "libos", "rasmiy"],
};

function getRelevantCategories(prompt: string): string[] {
  const lower = prompt.toLowerCase();
  const matched: string[] = [];
  for (const [keyword, cats] of Object.entries(OCCASION_CATEGORY_MAP)) {
    if (lower.includes(keyword)) {
      matched.push(...cats);
    }
  }
  return Array.from(new Set(matched));
}

export async function POST(req: NextRequest) {
  let usageId: string | undefined;
  let generated = false;
  const admin = createAdminSupabaseClient();

  try {
    const guard = await requireUser();
    if (!guard.ok) return guard.response;
    const userId = guard.ctx.userId;
    const body = await req.json().catch(() => null);
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const gender = typeof body?.gender === "string" ? body.gender.slice(0, 40) : "";
    const image = body?.image;
    if ((prompt.length < 3 && !image) || prompt.length > 1500 || (image != null && !validStylistImage(image))) {
      return NextResponse.json({ error: "So‘rov yoki rasm formatini tekshiring." }, { status: 400 });
    }
    if (!isOpenAIConfigured() || !admin) {
      return NextResponse.json({ error: "AI xizmati vaqtincha sozlanmagan." }, { status: 503 });
    }

    const { data: reservation, error: reservationError } = await admin.rpc("reserve_ai_stylist_look", {
      p_user_id: userId,
      p_has_image: Boolean(image),
      p_basic_model: AI_MODELS.basic,
      p_pro_model: AI_MODELS.pro,
    });
    if (reservationError || !reservation) {
      return NextResponse.json({ error: "AI limitini tekshirib bo‘lmadi." }, { status: 503 });
    }
    if (!reservation.success) {
      const errors: Record<string, string> = {
        image_requires_pro: "Rasm orqali qidirish Pro va Specialist tariflarida mavjud.",
        daily_cap_reached: "Kunlik limit tugadi. Keyingi kuni qayta urinib ko‘ring.",
        limit_exhausted: "Look limiti tugadi. Obuna yoki qo‘shimcha paketni tanlang.",
      };
      return NextResponse.json({
        error: errors[reservation.reason] || "Look yaratilmadi.",
        requiresPayment: reservation.reason !== "daily_cap_reached",
      }, { status: reservation.reason === "image_requires_pro" ? 403 : 429 });
    }
    usageId = reservation.usage_id;
    const plan = reservation.plan as AiPlanTier;

    // Fetch active products from catalog
    let products: Array<{
      id: string;
      slug: string;
      title: string;
      price: number;
      category: string;
      images: string[];
      description?: string;
      variants?: { color: string; size: string }[];
      store?: { name: string } | null;
    }> = [];

    if (admin) {
      const { data: dbProducts, error: catalogError } = await admin
        .from("products")
        .select("id, slug, name, base_price, discount_price, images, description, category:categories(name), store:stores!inner(name), variants:product_variants!inner(size,color)")
        .eq("is_active", true)
        .eq("is_archived", false)
        .eq("moderation_status", "approved")
        .eq("hidden_due_to_reports", false)
        .eq("store.status", "active")
        .eq("store.verification_status", "approved")
        .eq("variants.active", true)
        .gt("variants.stock_quantity", 0)
        .order("created_at", { ascending: false })
        .limit(100);
      if (catalogError) return NextResponse.json({ error: "Katalogni yuklab bo‘lmadi." }, { status: 503 });

      if (dbProducts && dbProducts.length > 0) {
        products = dbProducts.map((p) => {
          const catObj = Array.isArray(p.category) ? p.category[0] : p.category;
          const storeObj = Array.isArray(p.store) ? p.store[0] : p.store;
          return {
            id: p.id,
            slug: p.slug,
            title: p.name,
            price: Number(p.discount_price ?? p.base_price) || 0,
            category: (catObj as { name?: string } | null)?.name || "Kiyim",
            images: Array.isArray(p.images) ? p.images : [],
            description: p.description,
            variants: p.variants,
            store: storeObj as { name: string } | null,
          };
        });
      }
    }

    // Call OpenAI Chat Completions API
    const apiKey = process.env.OPENAI_API_KEY!;
    const systemPrompt = `You are NOMA AI Stilist, an elite fashion consultant for NOMA Marketplace in Namangan, Uzbekistan.
Your job is to read the user's style query in Uzbek/Russian and curate a complete, stylish, coordinated outfit/look matching real products from the catalog.

CRITICAL RULES FOR STYLE MATCHING:
1. If the user asks for "klassik" or "to'y" (wedding/formal), you MUST ONLY pick formal items: kostyum (suit), klassik ko'ylak (dress shirt), shim (trousers), tuflya (formal shoes), galstuk (tie). NEVER pick krossofka (sneakers), futbolka (t-shirt), or casual items.
2. If the user asks for "sport" or "casual", pick sporty/casual items: krossofka (sneakers), futbolka (t-shirt), sport kiyim, jinsi (jeans). NEVER pick kostyum or tuflya.
3. Each product's category tells you what type it is — USE IT. Match the category to the occasion.
4. If a product category does NOT match the requested occasion, DO NOT select it even if it's the only product available.
5. If no products match the requested occasion, return an empty selected_product_ids array and explain in description that matching products are not available yet.

Always respond in fluent, elegant Uzbek (Latin script).
You must return a valid JSON object only with this structure:
{
  "look_title": "O'zbekcha jarangdor obraz nomi (masalan: 'Klassik Bahor To'plami' yoki 'Yengil Shahar Look')",
  "description": "Nima uchun mos kelishini bitta qisqa jumlada ayting.",
  "styling_tips": ["Bitta qisqa maslahat"],
  "selected_product_ids": ["uuid_1", "uuid_2"]
}
Only pick IDs that exist in the provided catalog. If catalog is small but items match the occasion, pick 2-4 most relevant items. If NO items match the occasion, return empty array.`;

    // Filter products by occasion-relevant categories if possible
    const relevantCats = getRelevantCategories(prompt);
    let filteredProducts = products;
    if (relevantCats.length > 0) {
      const catFiltered = products.filter((p) => {
        const pCat = (p.category || "").toLowerCase();
        const pTitle = (p.title || "").toLowerCase();
        return relevantCats.some((rc) => pCat.includes(rc) || pTitle.includes(rc));
      });
      filteredProducts = catFiltered;
    }

    filteredProducts = filteredProducts.slice(0, getCandidateLimitForPlan(plan));
    if (!filteredProducts.length) {
      return NextResponse.json({ error: "Katalogda mos va omborda mavjud kiyim topilmadi." }, { status: 404 });
    }
    const userMessage = `Foydalanuvchi talabi: "${prompt}".
Jinsi / Qo'shimcha: "${gender || "Har qanday"}".
Muhim: Faqat talabga mos kategoriyali tovarlarni tanlang! Agar "klassik" yoki "to'y" so'ralsa — krossofka, futbolka tanlash MUMKIN EMAS.

Mavjud tovarlar katalogi:
${JSON.stringify(
  filteredProducts.map((p) => ({
    id: p.id,
    title: p.title,
    category: p.category,
    price: p.price,
    store: p.store?.name,
    description: p.description?.slice(0, 180),
    variants: p.variants?.slice(0, 8),
  }))
)}`;

    const userContent = image && aiPlanAllowsPhotos(plan)
      ? [{ type: "text", text: userMessage + "\nRasmdagi kiyimlarning rangi, shakli va uslubiga o‘xshash katalog mahsulotlarini tanla." },
          { type: "image_url", image_url: { url: image, detail: "low" } }]
      : userMessage;

    const openAiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(25_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: reservation.model,
        max_tokens: V2_CONFIG.aiMaxOutputTokens,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
      }),
    });

    if (!openAiRes.ok) {
      console.error("[AI Look] OpenAI error:", openAiRes.status);
      return NextResponse.json(
        { ok: false, error: "AI modelidan javob olishda xatolik yuz berdi." },
        { status: 502 }
      );
    }

    const openAiData = await openAiRes.json();
    const content = openAiData.choices?.[0]?.message?.content;
    if (!content) {
      return NextResponse.json({ ok: false, error: "AI javob qaytarmadi" }, { status: 500 });
    }

    let parsedAi: {
      look_title: string;
      description: string;
      styling_tips: string[];
      selected_product_ids: string[];
    };

    try {
      parsedAi = JSON.parse(content);
    } catch {
      return NextResponse.json({ ok: false, error: "AI javobi formatlanmadi" }, { status: 500 });
    }

    // Match selected products with full catalog details
    const selectedIds = Array.isArray(parsedAi.selected_product_ids)
      ? parsedAi.selected_product_ids
      : [];
    const matchedProducts = filteredProducts.filter((p) => selectedIds.includes(p.id));
    const totalEstimatedPrice = matchedProducts.reduce((sum, p) => sum + p.price, 0);
    if (!matchedProducts.length) {
      return NextResponse.json({ error: "Talabingizga mos kiyim topilmadi. Boshqa uslubni sinab ko‘ring." }, { status: 404 });
    }

    generated = true;
    const { data: usage } = await admin.rpc("get_ai_stylist_usage", { p_user_id: userId });

    return NextResponse.json({
      ok: true,
      look: {
        title: parsedAi.look_title || "NOMA Tanlangan Obraz",
        description: parsedAi.description || "Ushbu to'plam sizning didingizga mos ravishda saralandi.",
        stylingTips: parsedAi.styling_tips || [],
        totalPrice: totalEstimatedPrice,
        products: matchedProducts,
      },
      ...usage,
    });
  } catch (err: unknown) {
    console.error("[AI Look] Unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "Look yaratishda server xatoligi yuz berdi." },
      { status: 500 }
    );
  } finally {
    if (admin && usageId && !generated) {
      const { error } = await admin.rpc("refund_look", { p_usage_id: usageId });
      if (error) console.error("[AI Look] Usage refund failed:", error.code);
    }
  }
}
