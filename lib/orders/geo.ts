import { V2_CONFIG } from "@/lib/config";

export interface DeliveryZones {
  "0_3": number;
  "3_7": number;
  "7_plus": number;
}

export const DEFAULT_DELIVERY_ZONES: DeliveryZones = {
  "0_3": 10000,
  "3_7": 15000,
  "7_plus": 25000,
};

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function calculateDeliveryFee(params: {
  distanceKm: number;
  maxDeliveryKm: number;
  subtotalUzs: number;
  freeDeliveryOverUzs?: number | null;
  zones?: DeliveryZones;
}): { deliverable: boolean; feeUzs: number; reason?: string } {
  if (params.distanceKm > params.maxDeliveryKm) {
    return {
      deliverable: false,
      feeUzs: 0,
      reason: `Masofa (${params.distanceKm} km) do'konning maksimal yetkazish hududidan (${params.maxDeliveryKm} km) uzoq.`,
    };
  }

  if (params.freeDeliveryOverUzs && params.subtotalUzs >= params.freeDeliveryOverUzs) {
    return { deliverable: true, feeUzs: 0 };
  }

  const zones = params.zones || DEFAULT_DELIVERY_ZONES;
  let fee = zones["7_plus"];
  if (params.distanceKm <= 3) fee = zones["0_3"];
  else if (params.distanceKm <= 7) fee = zones["3_7"];

  return { deliverable: true, feeUzs: Math.floor(fee) };
}

export function buildMapDeepLinks(lat: number, lng: number) {
  return {
    yandex: `https://yandex.uz/maps/?pt=${lng},${lat}&z=16&l=map`,
    google: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    twogis: `https://2gis.uz/geo/${lng},${lat}`,
  };
}

export function shouldShowPickupNudge(params: {
  distanceKm: number | null;
  storeLocationVerified: boolean;
  nudgeEnabled: boolean;
  alreadyDismissed: boolean;
}): boolean {
  if (!params.nudgeEnabled || params.alreadyDismissed || !params.storeLocationVerified) {
    return false;
  }
  if (params.distanceKm === null) return false;
  return params.distanceKm <= V2_CONFIG.maxNudgeKm;
}
