/**
 * İşletme profili ve yorumların saf çekirdeği (Faz 4 Adım 1): Maps bağlantısı ayrıştırma, maliyet tahmini,
 * yorum ayıklama, puan değişimi. Sağlayıcı: DataForSEO Business Data (Google).
 */

/** Profil bilgisi canlı uçla (tek çağrı, anında): profil başı. */
export const INFO_LIVE_USD = 0.0054;
/** Yorumlar yalnız standart kuyrukta: her 10 yorum. */
export const REVIEWS_PER10_USD = 0.00075;
/** İlk yorum çekimi derinliği (en yeni sıralı); sonraki haftalarda yalnız son yorumlar. */
export const REVIEWS_FIRST_DEPTH = 200;
export const REVIEWS_WEEKLY_DEPTH = 30;
/** Kendi profilimiz + en fazla 5 rakip. */
export const MAX_COMPETITOR_PROFILES = 5;
/** Düşük puanlı yorum eşiği (dahil): uyarı açılır. */
export const LOW_RATING_MAX = 2;

export type ProfileQuery = { keyword: string; kind: "cid" | "place_id" | "text" };

/**
 * Kullanıcının girdiğinden DataForSEO arama anahtarını çıkarır:
 *  - "cid:123" / "place_id:ChIJ…" olduğu gibi,
 *  - Maps bağlantısında `?cid=123` → cid; `!1s0x…:0xHEX` → HEX'in ondalığı cid; `place_id=` / `query_place_id=` → place_id;
 *    yalnız `/place/Ad+Soyad/` varsa ad metni,
 *  - aksi halde serbest metin (ad + şehir).
 */
export function parseProfileQuery(raw: string): ProfileQuery | null {
  const v = raw.trim();
  if (v.length < 3 || v.length > 700) return null;
  const direct = /^(cid|place_id):\s*([A-Za-z0-9_-]+)$/i.exec(v);
  if (direct) return { kind: direct[1].toLowerCase() as "cid" | "place_id", keyword: `${direct[1].toLowerCase()}:${direct[2]}` };
  if (/^\d{6,25}$/.test(v)) return { kind: "cid", keyword: `cid:${v}` };
  if (/^ChIJ[A-Za-z0-9_-]{10,}$/.test(v)) return { kind: "place_id", keyword: `place_id:${v}` };
  if (/^https?:\/\//i.test(v)) {
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      return null;
    }
    const cid = u.searchParams.get("cid");
    if (cid && /^\d+$/.test(cid)) return { kind: "cid", keyword: `cid:${cid}` };
    const pid = u.searchParams.get("query_place_id") ?? u.searchParams.get("place_id");
    if (pid && /^[A-Za-z0-9_-]{10,}$/.test(pid)) return { kind: "place_id", keyword: `place_id:${pid}` };
    const hex = /!1s0x[0-9a-f]+:0x([0-9a-f]+)/i.exec(decodeURIComponent(u.pathname + u.search + u.hash));
    if (hex) return { kind: "cid", keyword: `cid:${BigInt(`0x${hex[1]}`).toString()}` };
    const place = /\/place\/([^/@]+)/.exec(u.pathname);
    if (place) {
      const name = decodeURIComponent(place[1].replace(/\+/g, " ")).trim();
      if (name.length >= 3) return { kind: "text", keyword: name };
    }
    return null;
  }
  return { kind: "text", keyword: v.replace(/\s+/g, " ") };
}

/** Haftalık tahmin: her onaylı profil için canlı bilgi + kendi profil yorumları. */
export function estimateWeekly(profiles: number, ownReviewDepth: number | null) {
  const reviews = ownReviewDepth ? Math.ceil(ownReviewDepth / 10) * REVIEWS_PER10_USD : 0;
  return round6(profiles * INFO_LIVE_USD + reviews);
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function initials(name: string | null | undefined) {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (!parts.length) return null;
  return parts.map((p) => `${p[0].toLocaleUpperCase("tr-TR")}.`).join(" ");
}

/** DataForSEO zaman damgası "2024-05-01 10:11:12 +00:00" → Date. */
export function parseTimestamp(v: unknown): Date | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const iso = v.trim().replace(" ", "T").replace(/ ([+-]\d{2}:\d{2})$/, "$1");
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type ReviewRow = { reviewId: string; rating: number | null; text: string | null; publishedAt: Date | null; hasOwnerAnswer: boolean; authorInitials: string | null };

/** Yorum öğelerini ayıklar (kimliği olmayan atlanır, metin 4000 karakterle sınırlanır). */
export function reviewRows(items: unknown[] | null | undefined): ReviewRow[] {
  const out: ReviewRow[] = [];
  const seen = new Set<string>();
  for (const raw of items ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw as Record<string, unknown>;
    const id = typeof it.review_id === "string" ? it.review_id : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const rating = (it.rating as { value?: unknown } | null)?.value;
    const text = typeof it.review_text === "string" && it.review_text.trim() ? it.review_text.trim().slice(0, 4000) : null;
    out.push({
      reviewId: id,
      rating: typeof rating === "number" ? Math.round(rating) : null,
      text,
      publishedAt: parseTimestamp(it.timestamp),
      hasOwnerAnswer: typeof it.owner_answer === "string" && it.owner_answer.trim().length > 0,
      authorInitials: initials(typeof it.profile_name === "string" ? it.profile_name : null),
    });
  }
  return out;
}

/** Uyarı açılacak yorumlar: düşük puanlı, yanıtsız ve son 30 gün içinde yayımlanmış (eski yorumlar ilk çekimde uyarı yağdırmasın). */
export function lowReviewAlerts(rows: ReviewRow[], now: Date) {
  const since = now.getTime() - 30 * 86_400_000;
  return rows.filter((r) => r.rating !== null && r.rating <= LOW_RATING_MAX && !r.hasOwnerAnswer && (r.publishedAt ? r.publishedAt.getTime() >= since : false));
}

export type SnapshotLike = { takenAt: Date; rating: number | null; votes: number | null };

/** Son anlık görüntü ile `days` gün önceki (ya da en eski) arasındaki fark. */
export function change(snaps: SnapshotLike[], days: number, now: Date) {
  const sorted = [...snaps].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  const last = sorted.at(-1);
  if (!last) return null;
  const cutoff = now.getTime() - days * 86_400_000;
  const base = [...sorted].reverse().find((s) => s.takenAt.getTime() <= cutoff) ?? sorted[0];
  if (base === last) return { rating: last.rating, votes: last.votes, ratingDelta: null, votesDelta: null };
  return {
    rating: last.rating,
    votes: last.votes,
    ratingDelta: last.rating !== null && base.rating !== null ? Math.round((last.rating - base.rating) * 100) / 100 : null,
    votesDelta: last.votes !== null && base.votes !== null ? last.votes - base.votes : null,
  };
}

export const mapsUrl = (p: { cid: string | null; placeId: string | null }) =>
  p.cid ? `https://www.google.com/maps?cid=${p.cid}` : p.placeId ? `https://www.google.com/maps/place/?q=place_id:${p.placeId}` : null;
