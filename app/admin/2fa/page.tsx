"use client";
import {useEffect,useState} from "react";
const send=(body:object)=>fetch("/api/auth/admin-factor",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
export default function Factor(){
  const [secret,setSecret]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(true);
  useEffect(()=>{send({setup:true}).then(async res=>{
    if(!res.ok) throw Error();
    setSecret((await res.json()).secret || "");setBusy(false);
  }).catch(()=>setError("Admin bot orqali qayta kiring."));},[]);
  return <form className="mx-auto max-w-sm p-5 space-y-4" onSubmit={async e=>{
    e.preventDefault(); if(busy)return;
    const code=new FormData(e.currentTarget).get("code");
    setBusy(true);
    try{
      const res=await send({code});
      if(!res.ok) {setError(res.status===429?"15 daqiqadan so‘ng qayta urining.":"Yangi kodni kiriting.");return;}
      const next=new URLSearchParams(location.search).get("next");
      location.replace(next && ["/admin","/admin/ai-tolovlar","/admin/qaytarish","/admin/monitoring","/admin/tg"].includes(next)?next:"/admin");
    }catch{setError("Ulanish xatosi.");}finally{setBusy(false);}
  }}>
    <h1 className="text-lg font-bold">NOMA Admin · 2FA</h1>
    {secret && <p>Authenticator ilovasida yangi vaqtga bog‘liq hisob yarating. Maxfiy kalitni hech kimga bermang. <code className="block break-all">{secret}</code></p>}
    <label className="block">Ilovadagi 6 xonali kod<input className="block w-full rounded-xl border p-3" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
    <button className="rounded-xl bg-primary text-white p-3" disabled={busy}>Tasdiqlash</button>
    {error && <p role="alert">{error}</p>}
  </form>
}
