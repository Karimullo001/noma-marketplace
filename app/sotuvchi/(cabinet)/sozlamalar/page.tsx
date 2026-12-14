import React from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { StoreFormClient } from "@/components/sotuvchi/store-form-client";
import { SellerTelegramLink } from "@/components/sotuvchi/seller-telegram-link";
import { readSellerStoreCard } from "@/lib/payments/store-card-access";
import { STORE_SAFE_COLUMNS } from "@/lib/payments/store-safe-columns";
import { redirect } from "next/navigation";
import type { Store } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SellerSettingsPage() {
  const supabase = (await createServerSupabaseClient())!;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/sotuvchi/kirish");

  const { data: storeRow } = await supabase
    .from("stores")
    .select(STORE_SAFE_COLUMNS)
    .eq("seller_id", user.id)
    .single();

  const card = storeRow ? await readSellerStoreCard(user.id, storeRow.id) : null;

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-black text-primary">Do&apos;kon sozlamalari</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Do&apos;kon nomi, manzili, logotipi, aloqa va karta rekvizitlarini yangilang
        </p>
      </div>

      <SellerTelegramLink />

      <StoreFormClient
        userId={user.id}
        existingStore={storeRow as Store | null}
        initialClickUrl={card?.clickUrl} initialPaymeUrl={card?.paymeUrl}
        paymentCardNumber={card?.cardNumber || ""}
        paymentCardHolderName={card?.cardHolderName || ""}
        redirectToAfterSave="/sotuvchi/sozlamalar"
      />
    </div>
  );
}
