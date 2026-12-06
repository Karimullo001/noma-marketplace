"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Trash2, Check, Camera, ExternalLink } from "lucide-react";
import { APP_CONFIG } from "@/lib/config";
import type { Address, Profile } from "@/types/database";
import { LocationPicker, type SelectedLocation } from "@/components/shared/location-picker";

export function ProfileClient({
  profile,
  addresses,
}: {
  profile: Profile;
  addresses: Address[];
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(profile.full_name || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || "");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [label, setLabel] = useState("Uy");
  const [location, setLocation] = useState<SelectedLocation | null>(null);

  const [compSubject, setCompSubject] = useState("");
  const [compDesc, setCompDesc] = useState("");
  const [compStatus, setCompStatus] = useState<string | null>(null);
  const [compError, setCompError] = useState<string | null>(null);
  const [compLoading, setCompLoading] = useState(false);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrMsg(null);
    setSavedMsg(null);
    setAvatarUploading(true);
    try {
      const payload = new FormData();
      payload.append("file", file);
      const res = await fetch("/api/xaridor/profile/avatar", { method: "POST", body: payload });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrMsg(data.error || "Profil rasmi yuklanmadi.");
        return;
      }
      setAvatarUrl(data.avatar_url || "");
      setSavedMsg("Profil rasmi yangilandi.");
      router.refresh();
    } catch {
      setErrMsg("Rasm yuklashda internet xatoligi yuz berdi.");
    } finally {
      setAvatarUploading(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    setErrMsg(null);
    try {
      const res = await fetch("/api/xaridor/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName, phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrMsg(data.error || "Profil ma'lumotlari saqlanmadi.");
        return;
      }
      setSavedMsg("Profil yangilandi");
      router.refresh();
    } catch {
      setErrMsg("Server bilan aloqa uzildi. Profil saqlanmadi.");
    }
  };

  const addAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!location) {
      setErrMsg("Manzilni xaritadan belgilang.");
      return;
    }
    try {
      const res = await fetch("/api/xaridor/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          city: APP_CONFIG.defaultCity,
          street_address: `Xaritada belgilangan joy (${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)})`,
          latitude: location.latitude,
          longitude: location.longitude,
          phone: phone.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrMsg(data.error || "Manzil qo'shilmadi");
        return;
      }
      setLocation(null);
      setSavedMsg("Manzil saqlandi.");
      router.refresh();
    } catch {
      setErrMsg("Server bilan aloqa uzildi. Manzil saqlanmadi.");
    }
  };

  const deleteAddress = async (id: string) => {
    setErrMsg(null);
    setSavedMsg(null);
    try {
      const res = await fetch(`/api/xaridor/addresses?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrMsg(data.error || "Manzil o'chirilmadi.");
        return;
      }
      setSavedMsg("Manzil o'chirildi.");
      router.refresh();
    } catch {
      setErrMsg("Server bilan aloqa uzildi. Manzil o'chirilmadi.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0F172A] text-white rounded-2xl p-5 flex items-center gap-4 shadow-md">
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleAvatarChange}
          className="hidden"
          aria-label="Profil rasmini tanlash"
        />
        <button
          type="button"
          onClick={() => avatarInputRef.current?.click()}
          disabled={avatarUploading}
          className="relative w-16 h-16 rounded-2xl border border-white/25 bg-white/10 overflow-hidden shrink-0 flex items-center justify-center disabled:opacity-60"
          aria-label="Profil rasmini o'zgartirish"
        >
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="Profil rasmi" className="w-full h-full object-cover" />
          ) : (
            <span className="text-2xl font-black">{fullName.trim().charAt(0).toUpperCase() || "N"}</span>
          )}
          <span className="absolute bottom-0 inset-x-0 bg-black/55 py-1 flex items-center justify-center">
            <Camera className="w-3.5 h-3.5" />
          </span>
        </button>
        <div className="min-w-0">
          <h1 className="text-lg font-black truncate">{fullName || "NOMA Xaridor"}</h1>
          <p className="text-xs text-slate-300 truncate">
            {profile.telegram_username ? `@${profile.telegram_username}` : profile.email || "NOMA Market"}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {avatarUploading ? "Rasm yuklanmoqda..." : "Rasm ustiga bosing — galereyadan almashtiring"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <form id="profile-editor" onSubmit={saveProfile} className="bg-white rounded-2xl border border-border p-6 space-y-4">
        <h2 className="text-base font-bold text-primary">Shaxsiy ma&apos;lumotlar</h2>
        {savedMsg && (
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 text-xs inline-flex items-center gap-1.5">
            <Check className="w-4 h-4" /> {savedMsg}
          </div>
        )}
        {errMsg && <div className="p-2.5 rounded-xl bg-rose-50 text-rose-800 text-xs">{errMsg}</div>}
        <div>
          <label className="text-xs font-semibold block mb-1">Ism familiya</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full h-10 rounded-xl border border-border px-3 text-sm bg-background"
          />
        </div>
        <div>
          <label className="text-xs font-semibold block mb-1">Telefon raqami</label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+998901234567"
            className="w-full h-10 rounded-xl border border-border px-3 text-sm font-mono bg-background"
          />
        </div>
        {profile.email && (
          <div className="text-xs text-muted-foreground">Email: {profile.email}</div>
        )}
        <button type="submit" className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold">
          Saqlash
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-border p-6 space-y-4">
        <h2 className="text-base font-bold text-primary">Saqlangan manzillar</h2>
        <div className="space-y-2">
          {addresses.length === 0 ? (
            <p className="text-xs text-muted-foreground">Saqlangan manzil yo&apos;q.</p>
          ) : (
            addresses.map((a) => (
              <div key={a.id} className="p-3 rounded-xl bg-muted/50 border border-border flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-primary inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-accent" /> {a.label} ({a.city})
                  </span>
                  <div className="text-muted-foreground">{a.street_address} • {a.phone}</div>
                  {a.latitude != null && a.longitude != null && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${a.latitude}&mlon=${a.longitude}#map=17/${a.latitude}/${a.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-accent"
                    >
                      Xaritada ko&apos;rish <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <button type="button" onClick={() => deleteAddress(a.id)} className="text-muted-foreground hover:text-rose-600">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        <form onSubmit={addAddress} className="pt-3 border-t border-border space-y-3">
          <h3 className="text-xs font-bold text-primary">Yangi manzil qo&apos;shish</h3>
          <div className="space-y-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Uy / Ishxona"
              className="h-9 rounded-lg border border-border px-3 text-xs bg-background"
            />
          </div>
          <p className="text-[11px] text-muted-foreground">Manzil uchun telefon: {phone.trim() || "Shaxsiy ma’lumotlarda telefon kiriting"}</p>
          <LocationPicker value={location} onChange={setLocation} height={220} />
          {!location && <p className="text-[11px] text-rose-600">Saqlash uchun xaritadan joyni belgilang.</p>}
          <button type="submit" className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold">
            Manzil qo&apos;shish
          </button>
        </form>
      </div>

      {/* Shikoyat / Murojaat */}
      <div className="bg-white p-6 rounded-2xl border border-border space-y-4">
        <div>
          <h3 className="text-sm font-bold text-primary">Yordam va murojaat</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Savol, taklif yoki shikoyatingizni shu yerda yuboring. Murojaatingiz NOMA ma&apos;muriyatiga yetkaziladi.
          </p>
        </div>
        {compStatus && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
            {compStatus}
          </div>
        )}
        {compError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            {compError}
          </div>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (compLoading) return;
            setCompStatus(null);
            setCompError(null);
            setCompLoading(true);
            try {
              const res = await fetch("/api/complaints", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  subject: compSubject,
                  description: compDesc,
                  target_type: "platform",
                  phone: phone || profile.phone || "",
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) {
                setCompError(data.error || "Murojaat yuborilmadi. Qayta urinib ko'ring.");
                return;
              }
              setCompStatus("Murojaatingiz NOMA ma'muriyatiga yuborildi.");
              setCompSubject("");
              setCompDesc("");
            } catch {
              setCompError("Internet bilan bog'liq xatolik. Qayta urinib ko'ring.");
            } finally {
              setCompLoading(false);
            }
          }}
          className="space-y-3"
        >
          <input
            type="text"
            required
            value={compSubject}
            onChange={(e) => setCompSubject(e.target.value)}
            placeholder="Mavzu (masalan: Buyurtma kechikdi)"
            className="w-full h-9 rounded-lg border border-border px-3 text-xs bg-background"
          />
          <textarea
            rows={3}
            required
            value={compDesc}
            onChange={(e) => setCompDesc(e.target.value)}
            placeholder="Batafsil izoh yozing..."
            className="w-full rounded-lg border border-border p-3 text-xs bg-background resize-none"
          />
          <button type="submit" disabled={compLoading} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold disabled:opacity-50">
            {compLoading ? "Yuborilmoqda..." : "Murojaatni yuborish"}
          </button>
        </form>
      </div>
      </div>
    </div>
  );
}
