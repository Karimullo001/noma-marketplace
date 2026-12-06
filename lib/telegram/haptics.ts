/**
 * Safe Telegram Mini App haptics.
 * These calls intentionally do nothing in a regular browser or unsupported client.
 */
type TelegramImpactStyle = "light" | "medium" | "heavy" | "rigid" | "soft";
type TelegramNotificationType = "error" | "success" | "warning";

interface TelegramHapticFeedback {
  impactOccurred(style: TelegramImpactStyle): void;
  selectionChanged(): void;
  notificationOccurred(type: TelegramNotificationType): void;
}

type TelegramWindow = Window & {
  Telegram?: {
    WebApp?: {
      HapticFeedback?: TelegramHapticFeedback;
    };
  };
};

function getTelegramHaptics(): TelegramHapticFeedback | null {
  if (typeof window === "undefined") return null;
  return (window as TelegramWindow).Telegram?.WebApp?.HapticFeedback ?? null;
}

export function telegramImpact(style: TelegramImpactStyle = "light"): void {
  try {
    getTelegramHaptics()?.impactOccurred(style);
  } catch {
    // Haptics are progressive enhancement; they must never block the UI action.
  }
}

export function telegramSelectionChanged(): void {
  try {
    getTelegramHaptics()?.selectionChanged();
  } catch {
    // Ignore unsupported Telegram client implementations.
  }
}

export function telegramNotification(type: TelegramNotificationType): void {
  try {
    getTelegramHaptics()?.notificationOccurred(type);
  } catch {
    // Ignore unsupported Telegram client implementations.
  }
}
