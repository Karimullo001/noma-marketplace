"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { RecipientLinkFields } from "@/components/shared/transfer-links";
import { Upload, Check, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { APP_CONFIG } from "@/lib/config";
import type { Store } from "@/types/database";
import { useLocale } from "@/components/shared/locale-provider";

export function StoreFormClient({
  userId,
  existingStore,
  initialClickUrl = "", initialPaymeUrl = "",
  paymentCardNumber = "",
  paymentCardHolderName = "",
  redirectToAfterSave = "/sotuvchi",
}: {
  userId: string;
  existingStore: Store | null;
  initialClickUrl?: string; initialPaymeUrl?: string;
  paymentCardNumber?: string;
  paymentCardHolderName?: string;
  redirectToAfterSave?: string;
}) {
  const router = useRouter();
  const { t } = useLocale();
  const [name, setName] = useState(existingStore?.name || "");
  const [description, setDescription] = useState(existingStore?.description || "");
  const [address, setAddress] = useState(existingStore?.address || "");
  const [city, setCity] = useState(existingStore?.city || APP_CONFIG.defaultCity);
  const [category, setCategory] = useState(existingStore?.category || "Erkaklar va ayollar kiyimlari");
  const [phone, setPhone] = useState(existingStore?.phone || "+998");
  const [logoUrl, setLogoUrl] = useState(existingStore?.logo_url || "");
  const [telegram, setTelegram] = useState(existingStore?.social_links?.telegram || "");
  const [instagram, setInstagram] = useState(existingStore?.social_links?.instagram || "");
  const [cardNumber, setCardNumber] = useState(paymentCardNumber);
  const [cardHolderName, setCardHolderName] = useState(paymentCardHolderName);
  const [clickUrl, setClickUrl] = useState(initialClickUrl);
  const [paymeUrl, setPaymeUrl] = useState(initialPaymeUrl);
  const [clearPaymentCard, setClearPaymentCard] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const supabase = createClient();
    if (!supabase) {
      setError("Supabase Storage ulanmagan.");
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setError("Logotip JPEG, PNG yoki WebP bo'lishi va 5 MB dan oshmasligi kerak.");
      e.target.value = "";
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const filePath = `${userId}/logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("store-logos")
        .upload(filePath, file, { upsert: true });

      if (upErr) {
        setError(`Rasm yuklashda xatolik: ${upErr.message}`);
        return;
      }

      const { data: pub } = supabase.storage.from("store-logos").getPublicUrl(filePath);
      setLogoUrl(pub.publicUrl);
    } catch (uploadError: unknown) {
      setError(uploadError instanceof Error ? uploadError.message : "Logotip yuklashda xatolik yuz berdi.");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const res = await fetch("/api/sotuvchi/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          address,
          city,
          category,
          phone,
          logo_url: logoUrl || null,
          telegram,
          instagram,
          payment_card_number: cardNumber.replace(/\D/g, "") || undefined,
          payment_card_holder_name: cardHolderName.trim() || undefined,
          click_url: clickUrl, payme_url: paymeUrl,
          clear_payment_card: clearPaymentCard,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Do'kon ma'lumotlari saqlanmadi.");
        return;
      }
      setSaved(true);
      router.push(redirectToAfterSave);
      router.refresh();
    } catch {
      setError("Server bilan bog'lanishda xatolik.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white p-6 sm:p-8 rounded-3xl border border-border shadow-sm space-y-4">
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {saved && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <Check className="w-4 h-4" /> Saqlandi!
        </div>
      )}

      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-muted border border-border overflow-hidden flex items-center justify-center shrink-0">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Logo" className="w-full h-full object-cover" />
          ) : (
            <Upload className="w-5 h-5 text-muted-foreground" />
          )}
        </div>
        <div className="space-y-1">
          <label className="text-xs font-bold text-primary block">{t("storeLogo")}</label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleLogoUpload}
            disabled={uploading}
            className="text-xs"
          />
          {uploading && <span className="text-[11px] text-accent block">Yuklanmoqda...</span>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("storeName")}</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("storeNamePlaceholder")}
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("profilePhone")} *</label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+998901234567"
            className="w-full h-10 rounded-xl border border-border px-3 text-sm font-mono bg-background"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("storeCategory")}</label>
          <input
            type="text"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder={t("storeCategoryPlaceholder")}
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("city")}</label>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          >
            {APP_CONFIG.supportedCities.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="text-xs font-semibold text-primary block mb-1">{t("storeAddress")}</label>
        <input
          type="text"
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder={t("storeAddressPlaceholder")}
          className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
        />
      </div>

      <div>
        <label className="text-xs font-semibold text-primary block mb-1">{t("storeDescription")}</label>
        <textarea
          required
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("storeDescriptionPlaceholder")}
          className="w-full rounded-xl border border-border p-3 text-sm bg-background"
        />
      </div>

      <div className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-primary">{t("cardPaymentDetails")}</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
            Xaridor buyurtma berib, siz uni qabul qilganingizdan keyin rekvizitlarni ko&apos;radi.
            CVV, PIN va SMS-kod kiritmang.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-primary block mb-1">{t("cardNumber16")}</label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={19}
              required={!existingStore}
              value={cardNumber}
              onChange={(e) => {
                setClickUrl(""); setPaymeUrl("");
                setCardNumber(e.target.value.replace(/[^0-9 ]/g, ""));
                setClearPaymentCard(false);
              }}
              placeholder="8600 0000 0000 0000"
              className="w-full h-10 rounded-xl border border-border px-3 text-sm font-mono bg-white"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-primary block mb-1">{t("cardOwner")}</label>
            <input
              type="text"
              autoComplete="off"
              maxLength={100}
              required={!existingStore || Boolean(cardNumber)}
              value={cardHolderName}
              onChange={(e) => {
                setCardHolderName(e.target.value);
                setClearPaymentCard(false);
              }}
              placeholder={t("cardHolderPlaceholder")}
              className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-white"
            />
          </div>
        </div>
        <RecipientLinkFields clickUrl={clickUrl} paymeUrl={paymeUrl} onClickUrl={setClickUrl} onPaymeUrl={setPaymeUrl} />
        {existingStore && (paymentCardNumber || cardNumber) && (
          <button
            type="button"
            onClick={() => {
              setClickUrl(""); setPaymeUrl("");
              setCardNumber("");
              setCardHolderName("");
              setClearPaymentCard(true);
            }}
            className="text-[11px] font-semibold text-rose-700 hover:underline"
          >
            {t("removeCardDetails")}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("telegramOptional")}</label>
          <input
            type="text"
            value={telegram}
            onChange={(e) => setTelegram(e.target.value)}
            placeholder="@username"
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-primary block mb-1">{t("instagramOptional")}</label>
          <input
            type="text"
            value={instagram}
            onChange={(e) => setInstagram(e.target.value)}
            placeholder="instagram_nomi"
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="w-full py-3.5 rounded-xl bg-accent hover:bg-accent-700 text-white text-sm font-bold transition disabled:opacity-50"
      >
        {saving ? t("saving") : existingStore ? t("storeSaveChanges") : t("launchStore")}
      </button>
    </form>
  );
}
