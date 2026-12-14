"use client";
import {useState} from "react";
const labels:Record<string,string>={requested:"Qaytarish arizasini yuborish",approved:"Qaytarishga roziman",rejected:"Rad etish",escalated:"Adminga yuborish",return_shipped:"Mahsulotni qaytardim",received:"Mahsulotni oldim",refunded:"Qaytarilgan pulni oldim"};
export function ReturnActions({role,order,actions}:{role:string;order:string;actions:string[]}){
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  if(!actions.length)return null;
  return <form className="space-y-3" onSubmit={async e=>{
    e.preventDefault();
    const button=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    if(busy||!button||!window.confirm(button.innerText+"?"))return;
    const data=new FormData(e.currentTarget);
    data.set("action",button.value);data.set("order",order);data.set("role",role);
    setBusy(true);
    try{
      const r=await fetch("/api/returns",{method:"POST",body:data});
      if(r.ok){location.reload();return;}
      setError(r.status===403?"Hisobingizga qayta kiring.":"Ariza holati va ma’lumotlarni tekshiring.");
    }catch{setError("Ulanish xatosi.");}finally{setBusy(false);}
  }}>
    <textarea className="block border rounded-xl p-3 w-full" name="note" aria-label="Izoh" placeholder="Sabab yoki izoh" required={actions.includes("requested")} minLength={3} maxLength={800}/>
    {actions.includes("requested")&&<label className="block">Rasm (JPG, PNG, 4 MB gacha)<input type="file" name="photo" accept="image/jpeg,image/png"/></label>}
    {actions.map(a=><button key={a} value={a} disabled={busy} className="mr-2 rounded-xl bg-primary text-white p-3">{labels[a]}</button>)}
    {error&&<p role="alert">{error}</p>}
  </form>;
}
