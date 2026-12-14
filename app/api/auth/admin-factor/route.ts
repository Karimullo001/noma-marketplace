import {NextResponse} from "next/server";
import {getAuthenticatedContext} from "@/lib/auth/guards";
import {adminVerified,factorCookie,factorValue} from "@/lib/auth/admin-factor";
import {isAdminChatId} from "@/lib/telegram/config";
import {createAdminSupabaseClient} from "@/lib/supabase/admin";
import {generateTotpSecret,verifyTotpCode} from "@/lib/totp";
import {encryptSensitive,decryptSensitive} from "@/lib/crypto";
export const dynamic="force-dynamic";

async function identity() {
  const ctx=await getAuthenticatedContext();
  if(ctx?.profile.role!=="admin" || !isAdminChatId(ctx.profile.telegram_id)) return null;
  return String(ctx.profile.telegram_id);
}
const fail=(status:number)=>NextResponse.json({verified:false},{status});
export async function GET(){
  const id=await identity();
  return id ? NextResponse.json({verified:await adminVerified(id)}, {headers:{"Cache-Control":"no-store"}}) : fail(403);
}
export async function POST(request:Request){
  if(!request.headers.get("content-type")?.startsWith("application/json")) return fail(400);
  const id=await identity();
  const db=createAdminSupabaseClient(true);
  if(!id || !db) return fail(403);
  const body=await request.json().catch(()=>null);
  if(body?.setup===true){
    await db.from("admin_users").upsert({telegram_id:id,role:"superadmin"},{onConflict:"telegram_id",ignoreDuplicates:true});
    const enc=encryptSensitive(generateTotpSecret());
    await db.from("admin_users").update({totp_secret_encrypted:enc.ciphertext,totp_key_version:enc.keyVersion})
      .eq("telegram_id",id).eq("is_active",true).eq("totp_enabled",false).is("totp_secret_encrypted",null);
  }
  const {data:row}=await db.from("admin_users").select("totp_secret_encrypted,totp_key_version,totp_enabled")
    .eq("telegram_id",id).eq("is_active",true).maybeSingle();
  if(!row?.totp_secret_encrypted) return fail(503);
  const secret=decryptSensitive(row.totp_secret_encrypted,row.totp_key_version);
  if(body?.setup===true) return NextResponse.json({secret:row.totp_enabled?undefined:secret},{headers:{"Cache-Control":"no-store"}});
  if(typeof body?.code!=="string" || !/^\d{6}$/.test(body.code)) return fail(400);
  if((await db.rpc("claim_factor_attempt",{p_id:id})).data!==true) return fail(429);
  const now=Date.now();
  const step=[0,-1,1].map(offset=>Math.floor(now/30000)+offset).find(t=>verifyTotpCode(secret,body.code,t*30000,0));
  if(!step) return fail(403);
  const {data}=await db.from("admin_users").update({last_factor_step:step,totp_enabled:true,factor_attempts:0,
    verified_until:new Date(now+900000).toISOString()}).eq("telegram_id",id).eq("is_active",true)
    .eq("totp_secret_encrypted",row.totp_secret_encrypted).lt("last_factor_step",step).select("id").maybeSingle();
  if(!data) return fail(403);
  const proof=encryptSensitive(factorValue(id,step));
  const response=NextResponse.json({verified:true});
  response.cookies.set(factorCookie,proof.keyVersion+"."+proof.ciphertext,{path:"/",httpOnly:true,
    secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:900});
  return response;
}
