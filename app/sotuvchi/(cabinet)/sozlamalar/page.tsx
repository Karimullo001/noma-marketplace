import React from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { StoreFormClient } from "@/components/sotuvchi/store-form-client";
import { SellerTelegramLink } from "@/components/sotuvchi/seller-telegram-link";
import { decryptStorePaymentCard } from "@/lib/payments/store-card";
import type { Store } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SellerSettingsPage() {
  const supabase = (await createServerSupabaseClient())!;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: storeRow } = await supabase
    .from("stores")
    .select("*")
    .eq("seller_id", user!.id)
    .single();

  const card = storeRow
    ? decryptStorePaymentCard(storeRow.card_encrypted, storeRow.card_key_version)
    : null;
  const safeStore = storeRow
    ? (({ card_encrypted: _ciphertext, card_key_version: _keyVersion, card_hash: _blindIndex, ...safe }) => safe)(storeRow)
    : null;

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
        userId={user!.id}
        existingStore={safeStore as Store | null}
        paymentCardNumber={card?.cardNumber || ""}
        paymentCardHolderName={card?.cardHolderName || ""}
        redirectToAfterSave="/sotuvchi/sozlamalar"
      />
    </div>
  );
}
