import {NextResponse} from "next/server";
import {z} from "zod";
import {requireUser,requireAdmin,requireRole} from "@/lib/auth/guards";
import {createAdminSupabaseClient} from "@/lib/supabase/admin";
import {readAiReceipt} from "@/lib/payments/ai-receipts";

const action=z.object({order:z.string().uuid(),role:z.enum(["customer","seller","admin"]),
  action:z.enum(["requested","approved","rejected","escalated","return_shipped","received","refunded"]),
  note:z.string().trim().max(800).optional()});
export async function POST(request:Request){
  const fail=(status:number)=>NextResponse.json({ok:false},{status});
  if(request.headers.get("origin")!==new URL(request.url).origin && request.headers.get("origin")!==process.env.NEXT_PUBLIC_SITE_URL) return fail(403);
  const form=await request.formData().catch(()=>null);
  if(!form) return fail(400);
  const result=action.safeParse(Object.fromEntries(form));
  if(!result.success)return fail(400);
  const {role,order,note,action:next}=result.data;
  const guard=await (role==="admin"?requireAdmin():role==="seller"?requireRole(["seller"]):requireUser());
  if(!guard.ok)return guard.response;
  const db=createAdminSupabaseClient();
  if(!db)return fail(503);
  const file=form.get("photo");
  const bucket=db.storage.from("return-evidence");
  let path=null;
  if(file instanceof File && file.size){
    if(next!=="requested" || file.size>4000000)return fail(400);
    const bytes=Buffer.from(await file.arrayBuffer());
    const image=readAiReceipt(bytes);
    if(!image?.contentType.startsWith("image/"))return fail(400);
    path=guard.ctx.userId+"/"+crypto.randomUUID()+"."+image.extension;
    if((await bucket.upload(path,bytes,{contentType:image.contentType})).error)return fail(503);
  }
  const {data,error}=await db.rpc("manage_market_return",{p_order:order,p_actor:guard.ctx.userId,p_role:role,
    p_action:next,p_note:note||null,p_photo:path});
  if(error||!data){if(path&&!error)await bucket.remove([path]);return fail(error?503:409);}
  return NextResponse.json({ok:true});
}
