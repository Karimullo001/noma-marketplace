import {redirect} from "next/navigation";
import {requireUser,requireAdmin,requireRole} from "@/lib/auth/guards";
import {createAdminSupabaseClient} from "@/lib/supabase/admin";
import {ReturnActions} from "./return-actions";
import {z} from "zod";
const labels:Record<string,string>={requested:"Sotuvchi ko‘rib chiqmoqda",approved:"Qaytarishga ruxsat berildi",rejected:"Rad etildi",escalated:"Admin ko‘rib chiqmoqda",return_shipped:"Qaytarish yo‘lda",received:"Sotuvchi mahsulotni oldi",refunded:"Pul qaytarildi"};
export async function ReturnsPage({role,order}:{role:"customer"|"seller"|"admin";order?:string}){
  const guard=await (role==="admin"?requireAdmin():role==="seller"?requireRole(["seller"]):requireUser());
  if(!guard.ok)redirect(role==="admin"?"/admin/2fa":role==="seller"?"/sotuvchi/kirish":"/xaridor/kirish");
  const db=createAdminSupabaseClient(true);
  if(!db)throw Error("Database unavailable");
  let query=db.from("orders").select("id,order_number,payment_status,total_amount,return_requests(status,comment,seller_reply,photos,seller_reply_deadline_at)").eq("status","delivered").order("updated_at",{ascending:false});
  if(role==="customer"){
    if(!z.string().uuid().safeParse(order).success)redirect("/xaridor/buyurtmalar");
    query=query.eq("customer_id",guard.ctx.userId).eq("id",order);
  }else{
    query=query.not("return_requests","is",null);
    if(role==="seller"){
      if(!guard.ctx.store)redirect("/sotuvchi");
      query=query.eq("store_id",guard.ctx.store.id);
    }
  }
  const {data,error}=await query.limit(100);
  if(error)throw Error("Arizalarni yuklab bo‘lmadi");
  return <main className="mx-auto max-w-xl p-4 space-y-4 text-sm">
    <h1 className="text-xl font-bold">Qaytarish arizalari</h1>
    {!data?.length&&<p>Arizalar topilmadi.</p>}
    {await Promise.all((data||[]).map(async row=>{
      const r=row.return_requests[0],s=r?.status;
      const actions=role==="customer" ? !s?["requested"]:s==="requested"||s==="rejected"?["escalated"]:
        s==="approved"?["return_shipped",...(row.payment_status==="paid"?["refunded"]:[])]:s==="received"&&row.payment_status==="paid"?["refunded"]:[]
        :role==="admin"?s==="escalated"?["approved","rejected"]:[]:s==="requested"?["approved","rejected"]:s==="return_shipped"?["received"]:[];
      const url=r?.photos?.[0]?(await db.storage.from("return-evidence").createSignedUrl(r.photos[0],300)).data?.signedUrl:null;
      return <section key={row.id} className="space-y-3 border rounded-xl p-4">
        <strong>{row.order_number} · {row.total_amount} so‘m</strong>
        {r&&<><p>{labels[s]||s}</p><p>{r.comment}</p><p>{r.seller_reply}</p></>}
        {url&&<a target="_blank" rel="noreferrer" className="underline" href={url}>Rasmni ko‘rish</a>}
        <ReturnActions order={row.id} role={role} actions={actions}/>
      </section>
    }))}
  </main>;
}
