import { getAiPaymentDetails } from "@/lib/payments/ai-receipts";
import { inTelegramApp } from "@/lib/telegram/payment-context";
import Link from "next/link";
import { cookies } from "next/headers";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { parseLocale, translate } from "@/lib/i18n";
import { BuyerSubscriptions } from "@/components/xaridor/buyer-subscriptions";

export const dynamic = "force-dynamic";

export default async function BuyerSubscriptionsPage() {
  const locale = parseLocale(cookies().get("noma_locale")?.value);
  const supabase = await createServerSupabaseClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 pb-10 pt-4 sm:px-6">
      <Link href="/xaridor/profil" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />{translate(locale, "profile")}
      </Link>
      <BuyerSubscriptions webPaymentAvailable={Boolean(getAiPaymentDetails())} signedIn={Boolean(user)} telegramApp={inTelegramApp()} />
    </div>
  );
}
