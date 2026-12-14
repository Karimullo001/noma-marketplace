/**
 * MVP order payments: cash at hand-over or a seller-confirmed card transfer.
 * Click/Payme online acquiring stays disabled until real merchant credentials are configured.
 */
export type SupportedPaymentMethod = "cash_on_delivery" | "card_on_delivery" | "click" | "payme";

export interface PaymentInitResult {
  supported: boolean;
  provider: SupportedPaymentMethod;
  status: "unpaid" | "pending";
  redirectUrl?: string;
  message: string;
}

export function getAvailablePaymentMethods() {
  return [
    {
      id: "cash_on_delivery" as const,
      name: "Naqd pul",
      description: "Buyurtma topshirilganda naqd pul bilan to'lash.",
      enabled: true,
    },
    {
      id: "card_on_delivery" as const,
      name: "Karta orqali",
      description: "Buyurtma qabul qilingach, sotuvchining kartasiga o‘tkazish.",
      enabled: true,
    },
    {
      id: "click" as const,
      name: "Click (Tez kunda)",
      description: "Onlayn merchant integratsiyasi hali ulanmagan.",
      enabled: false,
    },
    {
      id: "payme" as const,
      name: "Payme (Tez kunda)",
      description: "Onlayn merchant integratsiyasi hali ulanmagan.",
      enabled: false,
    },
  ];
}

export function initializePayment(method: SupportedPaymentMethod): PaymentInitResult {
  if (method === "cash_on_delivery" || method === "card_on_delivery") {
    return {
      supported: true,
      provider: method,
      status: "unpaid",
      message: method === "cash_on_delivery"
        ? "To'lov buyurtma topshirilganda naqd pulda amalga oshiriladi."
        : "Sotuvchi qabul qilgach, buyurtmada karta va to‘lov summasi ko‘rsatiladi.",
    };
  }
  return {
    supported: false,
    provider: method,
    status: "unpaid",
    message: `${method.toUpperCase()} onlayn to'lov tizimi hali sozlanmagan.`,
  };
}
