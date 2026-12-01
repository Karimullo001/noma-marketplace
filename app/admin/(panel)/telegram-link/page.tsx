import { AdminTelegramLinkClient } from "@/components/admin/admin-telegram-link-client";

export const dynamic = "force-dynamic";

export default function AdminTelegramLinkPage() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          NOMA Admin Security
        </p>
        <h1 className="mt-2 text-2xl font-bold">Telegram va 2FA sozlamalari</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          To'lovlarni admin bot orqali tasdiqlashdan oldin Telegram akkauntingizni bog'lang va ikki bosqichli tekshiruvni yoqing.
        </p>
      </div>
      <AdminTelegramLinkClient />
    </main>
  );
}
