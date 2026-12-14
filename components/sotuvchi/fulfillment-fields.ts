import type { Locale } from "@/lib/i18n";
import type { OrderStatus } from "@/types/database";

const prompts = {
  uz: {
    fare: "Taksi narxi (so‘m). Bu summa buyurtmaga qo‘shiladi. Taksiga siz to‘laysiz. Bepul yetkazish uchun 0 kiriting.",
    taxi: "Taksi avtomobilining modeli, rangi va davlat raqamini kiriting.",
    code: "Xaridorning 4 xonali olib ketish kodini kiriting.",
    invalid: "Ma’lumotni tekshirib, qayta urinib ko‘ring.",
  },
  ru: {
    fare: "Цена такси в сумах. Она войдёт в сумму заказа. Вы платите водителю. Для бесплатной доставки укажите 0.",
    taxi: "Введите модель, цвет и номер машины такси.",
    code: "Введите четырёхзначный код самовывоза покупателя.",
    invalid: "Проверьте данные и повторите попытку.",
  },
  en: {
    fare: "Taxi fare in UZS. This is added to the order. You pay the driver. Enter 0 for free delivery.",
    taxi: "Enter the taxi model, color and license plate.",
    code: "Enter the buyer’s four-digit pickup code.",
    invalid: "Check the details and try again.",
  },
};

export function fulfillmentFields(
  order: { status: OrderStatus; fulfillment_type?: string; requires_pickup_code?: boolean },
  next: OrderStatus,
  locale: Locale,
  editor?: { fee: string; note: string },
): { delivery_fee?: number; pickup_code?: string; tracking_note?: string; delivery_method?: string } | null {
  const copy = prompts[locale];
  if (order.fulfillment_type === "pickup") {
    if (next !== "delivered" || !order.requires_pickup_code) return {};
    const code = window.prompt(copy.code)?.trim();
    if (code == null) return null;
    if (/^\d{4}$/.test(code)) return { pickup_code: code };
  } else if (next === "accepted" && order.status === "pending") {
    const fare = editor ? editor.fee.trim() : window.prompt(copy.fare)?.trim();
    if (fare == null) return null;
    if (/^\d+$/.test(fare) && Number(fare) <= 1000000) {
      if (editor && !window.confirm(copy.fare + "\n" + fare + " UZS")) return null;
      return { delivery_fee: Number(fare), delivery_method: "Taksi" };
    }
  } else if (next === "shipped" && order.status === "ready") {
    const note = editor?.note.trim() || window.prompt(copy.taxi)?.trim();
    if (note == null) return null;
    if (note.length >= 5 && note.length <= 300) return { tracking_note: note, delivery_method: "Taksi" };
  } else {
    return {};
  }
  window.alert(copy.invalid);
  return null;
}
