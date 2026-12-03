"use client";

import React, { useEffect, useRef, useState } from "react";
import { MapPin, LocateFixed, Loader2 } from "lucide-react";

export interface SelectedLocation {
  latitude: number;
  longitude: number;
}

type LeafletLatLng = { lat: number; lng: number };
type LeafletMap = {
  setView(center: [number, number], zoom: number): LeafletMap;
  on(event: "click", callback: (event: { latlng: LeafletLatLng }) => void): void;
  invalidateSize(): void;
  remove(): void;
};
type LeafletMarker = {
  addTo(map: LeafletMap): LeafletMarker;
  setLatLng(position: [number, number]): LeafletMarker;
  getLatLng(): LeafletLatLng;
  on(event: "dragend", callback: () => void): void;
};
type LeafletApi = {
  map(element: HTMLElement, options?: Record<string, unknown>): LeafletMap;
  tileLayer(url: string, options?: Record<string, unknown>): { addTo(map: LeafletMap): void };
  marker(position: [number, number], options?: Record<string, unknown>): LeafletMarker;
};

declare global {
  interface Window {
    L?: LeafletApi;
  }
}

const DEFAULT_LOCATION: SelectedLocation = {
  latitude: 40.9983,
  longitude: 71.6726,
};

function loadLeaflet(): Promise<LeafletApi> {
  return new Promise((resolve, reject) => {
    if (window.L) {
      resolve(window.L);
      return;
    }

    const styleId = "noma-leaflet-css";
    if (!document.getElementById(styleId)) {
      const link = document.createElement("link");
      link.id = styleId;
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(link);
    }

    const existing = document.getElementById("noma-leaflet-js") as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => window.L && resolve(window.L), { once: true });
      existing.addEventListener("error", () => reject(new Error("Xarita kutubxonasi yuklanmadi.")), { once: true });
      if (window.L) resolve(window.L);
      return;
    }

    const script = document.createElement("script");
    script.id = "noma-leaflet-js";
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => window.L ? resolve(window.L) : reject(new Error("Xarita ishga tushmadi."));
    script.onerror = () => reject(new Error("Xarita yuklanmadi. Internet aloqasini tekshiring."));
    document.body.appendChild(script);
  });
}

export function LocationPicker({
  value,
  onChange,
  height = 250,
}: {
  value?: SelectedLocation | null;
  onChange: (location: SelectedLocation) => void;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { valueRef.current = value; }, [value]);

  useEffect(() => {
    let disposed = false;
    let map: LeafletMap | null = null;

    loadLeaflet().then((L) => {
      if (disposed || !containerRef.current || mapRef.current) return;

      const initial = valueRef.current || DEFAULT_LOCATION;
      const center: [number, number] = [initial.latitude, initial.longitude];
      map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(center, valueRef.current ? 16 : 13);

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
      }).addTo(map);

      const marker = L.marker(center, { draggable: true }).addTo(map);
      markerRef.current = marker;
      mapRef.current = map;

      const emit = (point: LeafletLatLng) => {
        onChangeRef.current({
          latitude: Number(point.lat.toFixed(7)),
          longitude: Number(point.lng.toFixed(7)),
        });
      };

      map.on("click", (event) => {
        marker.setLatLng([event.latlng.lat, event.latlng.lng]);
        emit(event.latlng);
      });
      marker.on("dragend", () => emit(marker.getLatLng()));

      window.setTimeout(() => map?.invalidateSize(), 120);
      setLoading(false);
      setError(null);
    }).catch((reason: unknown) => {
      if (!disposed) {
        setError(reason instanceof Error ? reason.message : "Xarita yuklanmadi.");
        setLoading(false);
      }
    });

    return () => {
      disposed = true;
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const latitude = value?.latitude;
    const longitude = value?.longitude;
    if (latitude == null || longitude == null || !mapRef.current || !markerRef.current) return;
    const point: [number, number] = [latitude, longitude];
    markerRef.current.setLatLng(point);
    mapRef.current.setView(point, 16);
  }, [value?.latitude, value?.longitude]);

  const handleMyLocation = () => {
    if (!navigator.geolocation) {
      setError("Qurilmangiz joylashuvni aniqlashni qo'llab-quvvatlamaydi.");
      return;
    }
    setError(null);
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          latitude: Number(position.coords.latitude.toFixed(7)),
          longitude: Number(position.coords.longitude.toFixed(7)),
        };
        markerRef.current?.setLatLng([point.latitude, point.longitude]);
        mapRef.current?.setView([point.latitude, point.longitude], 17);
        onChangeRef.current(point);
        setLoading(false);
      },
      () => {
        setError("Joylashuvga ruxsat berilmadi. Xaritada nuqtani o'zingiz belgilang.");
        setLoading(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  };

  const selected = value || DEFAULT_LOCATION;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <MapPin className="w-3.5 h-3.5" /> Xaritadan manzilni tanlang
        </span>
        <button
          type="button"
          onClick={handleMyLocation}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-[11px] font-semibold text-[#0F172A] disabled:opacity-50"
        >
          <LocateFixed className="w-3.5 h-3.5" /> Mening joyim
        </button>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
        <div ref={containerRef} style={{ height }} className="w-full z-0" />
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/90 text-xs text-slate-600">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Xaritani yuklayapmiz...
          </div>
        )}
      </div>
      {error && <p className="text-xs text-rose-700">{error}</p>}
      <p className="text-[11px] text-slate-500">
        Belgilangan joy: {selected.latitude.toFixed(6)}, {selected.longitude.toFixed(6)}
      </p>
      <p className="text-[10px] text-slate-400">Xaritada bosing yoki belgini suring. © OpenStreetMap contributors</p>
    </div>
  );
}
