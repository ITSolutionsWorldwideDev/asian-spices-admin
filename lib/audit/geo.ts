import type { NextRequest } from "next/server";

export type GeoInfo = {
  ip: string | null;
  city: string | null;
  country: string | null;
};

const cache = new Map<string, { city: string | null; country: string | null }>();

function isPrivateIp(ip: string): boolean {
  return (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "0.0.0.0" ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80:")
  );
}

/** Best-effort client IP from proxy / platform headers. */
export function getClientIp(
  req: NextRequest | { headers: Headers },
): string | null {
  const headers = req.headers;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    headers.get("x-real-ip") ||
    headers.get("cf-connecting-ip") ||
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    null
  );
}

/** Prefer Vercel/CF edge geo headers when present (no external call). */
export function getEdgeGeo(
  req: NextRequest | { headers: Headers },
): Pick<GeoInfo, "city" | "country"> {
  const headers = req.headers;
  const city =
    headers.get("x-vercel-ip-city") ||
    headers.get("cf-ipcity") ||
    null;
  const country =
    headers.get("x-vercel-ip-country") ||
    headers.get("cf-ipcountry") ||
    null;

  return {
    city: city ? decodeURIComponent(city) : null,
    country: country || null,
  };
}

async function lookupGeoByIp(
  ip: string,
): Promise<{ city: string | null; country: string | null }> {
  if (cache.has(ip)) return cache.get(ip)!;

  if (isPrivateIp(ip)) {
    const local = { city: null, country: null };
    cache.set(ip, local);
    return local;
  }

  try {
    const res = await fetch(
      `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,country`,
      { signal: AbortSignal.timeout(2500) },
    );
    if (!res.ok) {
      const empty = { city: null, country: null };
      cache.set(ip, empty);
      return empty;
    }
    const data = await res.json();
    const result = {
      city: data?.success && data.city ? String(data.city) : null,
      country: data?.success && data.country ? String(data.country) : null,
    };
    cache.set(ip, result);
    return result;
  } catch {
    const empty = { city: null, country: null };
    cache.set(ip, empty);
    return empty;
  }
}

/**
 * Resolve IP + rough city/country for audit metadata.
 * Uses edge headers first, then a free IP geo lookup with in-memory cache.
 */
export async function resolveRequestGeo(
  req: NextRequest | { headers: Headers },
  overrides?: Partial<GeoInfo>,
): Promise<GeoInfo> {
  const ip = overrides?.ip ?? getClientIp(req);
  const edge = getEdgeGeo(req);

  let city = overrides?.city ?? edge.city;
  let country = overrides?.country ?? edge.country;

  if (ip && (!city || !country)) {
    const lookedUp = await lookupGeoByIp(ip);
    city = city || lookedUp.city;
    country = country || lookedUp.country;
  }

  return { ip, city, country };
}

export function formatGeoLabel(geo: {
  city?: string | null;
  country?: string | null;
}): string | null {
  const parts = [geo.city, geo.country].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
