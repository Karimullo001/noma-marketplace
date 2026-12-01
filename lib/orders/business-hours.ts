export type DayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface DayHours {
  open: string; // "HH:MM"
  close: string; // "HH:MM"
}

export type WorkingHoursMap = Partial<Record<DayKey, DayHours | null>>;

const DAY_KEYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TASHKENT_OFFSET_MS = 5 * 3600_000; // Asia/Tashkent is permanently UTC+5

function parseHHMM(val: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(val.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function validateWorkingHours(hours: WorkingHoursMap): { valid: boolean; error?: string } {
  let openDays = 0;
  for (const key of DAY_KEYS) {
    const cfg = hours[key];
    if (!cfg) continue;
    const openMin = parseHHMM(cfg.open);
    const closeMin = parseHHMM(cfg.close);
    if (openMin === null || closeMin === null || closeMin <= openMin) {
      return { valid: false, error: `${key} uchun ish vaqti oralig'i noto'g'ri` };
    }
    openDays++;
  }
  if (openDays === 0) {
    return { valid: false, error: "Kamida bitta kun ochiq bo'lishi shart" };
  }
  return { valid: true };
}

/**
 * Adds business minutes strictly in Asia/Tashkent (UTC+5) with a 7-day closed guard.
 */
export function addBusinessMinutes(
  hours: WorkingHoursMap,
  fromDate: Date,
  minutes: number
): Date {
  let tashkentMs = fromDate.getTime() + TASHKENT_OFFSET_MS;
  let remaining = minutes;
  let daysChecked = 0;

  while (remaining > 0) {
    if (daysChecked >= 7) {
      throw new Error("STORE_CLOSED_7_DAYS: Do'kon 7 kun ketma-ket yopiq");
    }

    const d = new Date(tashkentMs);
    const dayKey = DAY_KEYS[d.getUTCDay()];
    const cfg = hours[dayKey];

    const startOfDayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);

    if (!cfg) {
      tashkentMs = startOfDayMs + 24 * 3600_000;
      daysChecked++;
      continue;
    }

    const openMin = parseHHMM(cfg.open);
    const closeMin = parseHHMM(cfg.close);
    if (openMin === null || closeMin === null || closeMin <= openMin) {
      tashkentMs = startOfDayMs + 24 * 3600_000;
      daysChecked++;
      continue;
    }

    const dayOpenMs = startOfDayMs + openMin * 60_000;
    const dayCloseMs = startOfDayMs + closeMin * 60_000;

    if (tashkentMs < dayOpenMs) {
      tashkentMs = dayOpenMs;
    }

    if (tashkentMs >= dayCloseMs) {
      tashkentMs = startOfDayMs + 24 * 3600_000;
      daysChecked++;
      continue;
    }

    const availMin = Math.floor((dayCloseMs - tashkentMs) / 60_000);
    if (remaining <= availMin) {
      tashkentMs += remaining * 60_000;
      remaining = 0;
    } else {
      remaining -= availMin;
      tashkentMs = startOfDayMs + 24 * 3600_000;
      daysChecked++;
    }
  }

  return new Date(tashkentMs - TASHKENT_OFFSET_MS);
}
