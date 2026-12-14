import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const miniAppCookie = "noma_telegram_session";

export function inTelegramApp() {
  return cookies().get(miniAppCookie)?.value === "1";
}

export function telegramSessionResponse(data: object) {
  const response = NextResponse.json(data);
  response.cookies.set(miniAppCookie, "1", {
    httpOnly: true, path: "/", secure: process.env.NODE_ENV === "production", sameSite: "lax",
  });
  return response;
}

export const starsRequired = "Telegram ichida AI obunasi va look paketlari Telegram Stars orqali sotiladi. Stars to‘lovi hozircha ulanmagan.";
