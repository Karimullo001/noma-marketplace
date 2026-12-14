type TelegramMiniAppAuthEndpoint =
  | "/api/auth/telegram-webapp"
  | "/api/auth/telegram-seller-webapp"
  | "/api/auth/telegram-admin-webapp";

export async function authenticateTelegramMiniApp(endpoint: TelegramMiniAppAuthEndpoint, initData: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData }),
      signal: controller.signal,
    });
    const data = await response.json() as { ok?: boolean; error?: string };
    return { ok: response.ok && data.ok === true, error: data.error };
  } catch {
    return { ok: false, error: "Telegram orqali kirish yakunlanmadi. Qayta urinib ko‘ring." };
  } finally {
    clearTimeout(timeout);
  }
}
