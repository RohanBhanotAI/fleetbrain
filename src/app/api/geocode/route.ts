import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
  address?: {
    house_number?: string;
    road?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    postcode?: string;
  };
}

function formatShortAddress(item: NominatimItem): string {
  const a = item.address;
  if (!a) return item.display_name.split(",").slice(0, 3).join(", ").trim();
  const street = [a.house_number, a.road].filter(Boolean).join(" ");
  const city = a.city || a.town || a.village || "";
  const parts = [street || item.name, city, a.state].filter(Boolean);
  return parts.length > 0
    ? parts.join(", ")
    : item.display_name.split(",").slice(0, 3).join(", ").trim();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const lat = searchParams.get("lat");
  const lng = searchParams.get("lng");

  try {
    if (lat && lng) {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}`;
      const resp = await fetch(url, {
        headers: {
          "User-Agent": "FleetBrain-Logistics/1.0 (https://builder.aws.com)",
          Accept: "application/json",
        },
        cache: "no-store",
      });
      if (!resp.ok) {
        return NextResponse.json({
          address: `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`,
        });
      }
      const item: NominatimItem = await resp.json();
      return NextResponse.json({
        address: formatShortAddress(item),
        displayName: item.display_name,
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon),
      });
    }

    if (!q || q.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(
      q
    )}`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "FleetBrain-Logistics/1.0 (https://builder.aws.com)",
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!resp.ok) {
      return NextResponse.json({ results: [], error: `Geocoder HTTP ${resp.status}` });
    }

    const items: NominatimItem[] = await resp.json();
    const results = items.map((item) => ({
      id: String(item.place_id),
      label: formatShortAddress(item),
      displayName: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    }));

    return NextResponse.json({ results });
  } catch (err) {
    return NextResponse.json(
      { results: [], error: err instanceof Error ? err.message : "Geocoding failed" },
      { status: 500 }
    );
  }
}
