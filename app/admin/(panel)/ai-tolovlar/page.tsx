import Link from "next/link";
import { AiPaymentDecision } from "@/components/admin/ai-payment-decision";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth/guards";
import { AI_RECEIPT_BUCKET } from "@/lib/payments/ai-receipts";
import { formatPrice } from "@/lib/utils";
import { redirect } from "next/navigation";

export default async function AiPaymentsPage() {
  const access = await requireAdmin();
  if (!access.ok) redirect("/admin/2fa?next=/admin/ai-tolovlar");
  const admin = createAdminSupabaseClient();
  const result = await admin?.from("payment_requests")
    .select("id,reference_code,plan,amount_uzs,payment_receipts(storage_path)")
    .not("buyer_user_id", "is", null).in("status", ["submitted", "late_submitted"]).order("created_at").limit(100);
  const payments = await Promise.all((result?.data ?? []).map(async (payment) => {
    const path = payment.payment_receipts.find((receipt) => receipt.storage_path?.startsWith("ai/"))?.storage_path;
    const signed = path ? await admin?.storage.from(AI_RECEIPT_BUCKET).createSignedUrl(path, 600) : null;
    return { ...payment, receipt: signed?.data?.signedUrl };
  }));

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-8">
      <Link className="text-sm underline" href="/admin">Admin paneli</Link>
      <h1 className="text-2xl font-bold">AI obuna to‘lovlari</h1>
      {(!result || result.error) ? <p role="alert">Navbatni yuklab bo‘lmadi.</p>
        : !payments.length && <p>Tekshiruvdagi to‘lovlar yo‘q.</p>}
      {payments.map((payment) => (
        <section key={payment.id} className="space-y-3 rounded-xl border border-border bg-white p-4">
          <h2 className="font-bold">{payment.reference_code} · {payment.plan} · {formatPrice(payment.amount_uzs)}</h2>
          {payment.receipt ? (
            <>
              <a href={payment.receipt} target="_blank" rel="noreferrer" className="text-sm underline">Chekni ochish</a>
              <p className="text-sm">Bank tarixidan kirimni toping. Qabul qiluvchi karta, summa va izoh kodini chek bilan solishtiring.</p>
              <AiPaymentDecision id={payment.id} />
            </>
          ) : <p role="alert">Chekni ochib bo‘lmadi. Sahifani yangilang.</p>}
        </section>
      ))}
    </main>
  );
}
