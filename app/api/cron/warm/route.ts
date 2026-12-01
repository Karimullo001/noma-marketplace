import { NextRequest, NextResponse } from "next/server";
import { verifyCronSecret, TELEGRAM_CONFIG } from "@/lib/telegram/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const baseUrl = TELEGRAM_CONFIG.siteUrl.replace(/\/+$/, "");
  const secret = process.env.CRON_SECRET || "";
  const paths = [
    "/api/telegram/customer/webhook",
    "/api/telegram/seller/webhook",
    "/api/telegram/admin/webhook",
    "/api/telegram/payment/webhook",
  ];

  const results = await Promise.allSettled(
    paths.map(async (p) => {
      const res = await fetch(`${baseUrl}${p}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(5000),
      });
      return { path: p, status: res.status };
    })
  );

  return NextResponse.json({
    ok: true,
    warmed: results.map((r) => (r.status === "fulfilled" ? r.value : { error: "failed" })),
  });
}
