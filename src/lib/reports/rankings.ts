/**
 * Raporlar için sıralama karşılaştırması (saf modül). Girdi: kelime başına iki ölçüm (şimdiki ve önceki);
 * her ölçümde Bifire'nin ve rakiplerin organik sırası (mobil/masaüstünün iyisi). "Yok" = ilk 100'de değil.
 */

export type Measurement = { at: string; self: number | null; comps: Record<string, number> };
export type KeywordPair = { keyword: string; group: string | null; cur: Measurement; prev: Measurement | null };

export type RankMove = { keyword: string; prev: number | null; cur: number | null; kind: "enter10" | "exit10" | "up" | "down" };
export type Overtake = { keyword: string; competitor: string; competitorPos: number; selfPos: number | null };

/** Önemli hareket eşiği: ilk 10'a giren/çıkan ya da en az 5 sıra. */
export const MOVE_MIN = 5;
const NOT_FOUND = 101;
const n = (p: number | null) => p ?? NOT_FOUND;

export function classifyMove(prev: number | null, cur: number | null): RankMove["kind"] | null {
  const p = n(prev);
  const c = n(cur);
  if (p > 10 && c <= 10) return "enter10";
  if (p <= 10 && c > 10) return "exit10";
  if (p - c >= MOVE_MIN) return "up";
  if (c - p >= MOVE_MIN) return "down";
  return null;
}

/** Önemli hareketler: önce ilk 10'a girenler/çıkanlar, sonra en büyük değişim. */
export function significantMoves(pairs: KeywordPair[], limit = 12): RankMove[] {
  const out: (RankMove & { size: number })[] = [];
  for (const k of pairs) {
    if (!k.prev) continue;
    const kind = classifyMove(k.prev.self, k.cur.self);
    if (kind) out.push({ keyword: k.keyword, prev: k.prev.self, cur: k.cur.self, kind, size: Math.abs(n(k.prev.self) - n(k.cur.self)) });
  }
  const rank = { enter10: 0, exit10: 1, up: 2, down: 3 } as const;
  return out
    .sort((a, b) => rank[a.kind] - rank[b.kind] || b.size - a.size || a.keyword.localeCompare(b.keyword, "tr"))
    .slice(0, limit)
    .map(({ size: _size, ...m }) => m);
}

/** En çok yükselen / düşen kelimeler (aylık). Değişmeyenler ve yalnız bir ölçümü olanlar atlanır. */
export function biggestMovers(pairs: KeywordPair[], limit = 5) {
  const rows = pairs
    .filter((k) => k.prev)
    .map((k) => ({ keyword: k.keyword, prev: k.prev!.self, cur: k.cur.self, delta: n(k.prev!.self) - n(k.cur.self) }))
    .filter((r) => r.delta !== 0);
  return {
    up: rows.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, limit),
    down: rows.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, limit),
  };
}

/** Bu ölçümde Bifire'nin önüne geçen rakipler (önceki ölçümde gerideydi ya da yoktu). */
export function overtakes(pairs: KeywordPair[], names: Record<string, string>, limit = 10): Overtake[] {
  const out: Overtake[] = [];
  for (const k of pairs) {
    if (!k.prev) continue;
    for (const [cid, pos] of Object.entries(k.cur.comps)) {
      if (pos >= n(k.cur.self)) continue;
      const before = k.prev.comps[cid];
      if (before !== undefined && before < n(k.prev.self)) continue;
      out.push({ keyword: k.keyword, competitor: names[cid] ?? "Rakip", competitorPos: pos, selfPos: k.cur.self });
    }
  }
  return out.sort((a, b) => a.competitorPos - b.competitorPos).slice(0, limit);
}

export function countTop(ms: (Measurement | null)[]) {
  let top3 = 0;
  let top10 = 0;
  let top50 = 0;
  let measured = 0;
  for (const m of ms) {
    if (!m) continue;
    measured++;
    if (m.self !== null && m.self <= 3) top3++;
    if (m.self !== null && m.self <= 10) top10++;
    if (m.self !== null && m.self <= 50) top50++;
  }
  return { top3, top10, top50, measured };
}

/** Rakip karşılaştırması: Bifire + rakipler için ilk 3 / ilk 10 ve Bifire'nin önünde olduğu kelime sayısı. */
export function competitorTable(pairs: KeywordPair[], names: Record<string, string>) {
  const rows = new Map<string, { name: string; top3: number; top10: number; ahead: number }>();
  rows.set("self", { name: "Bifire", top3: 0, top10: 0, ahead: 0 });
  for (const k of pairs) {
    const s = rows.get("self")!;
    if (k.cur.self !== null && k.cur.self <= 3) s.top3++;
    if (k.cur.self !== null && k.cur.self <= 10) s.top10++;
    for (const [cid, pos] of Object.entries(k.cur.comps)) {
      const r = rows.get(cid) ?? { name: names[cid] ?? "Rakip", top3: 0, top10: 0, ahead: 0 };
      if (pos <= 3) r.top3++;
      if (pos <= 10) r.top10++;
      if (pos < n(k.cur.self)) r.ahead++;
      rows.set(cid, r);
    }
  }
  const self = rows.get("self")!;
  rows.delete("self");
  return [self, ...[...rows.values()].filter((r) => r.top10 || r.ahead).sort((a, b) => b.top10 - a.top10 || b.ahead - a.ahead)];
}

/** Gruplara göre ilk 10: Bifire'nin sayısı ve o grupta en çok ilk 10'a giren rakip. */
export function groupTop10(pairs: KeywordPair[], names: Record<string, string>) {
  const groups = new Map<string, { keywords: number; self: number; comps: Map<string, number> }>();
  for (const k of pairs) {
    const key = k.group ?? "Grupsuz";
    const g = groups.get(key) ?? { keywords: 0, self: 0, comps: new Map() };
    g.keywords++;
    if (k.cur.self !== null && k.cur.self <= 10) g.self++;
    for (const [cid, pos] of Object.entries(k.cur.comps)) if (pos <= 10) g.comps.set(cid, (g.comps.get(cid) ?? 0) + 1);
    groups.set(key, g);
  }
  return [...groups]
    .map(([group, g]) => {
      const best = [...g.comps].sort((a, b) => b[1] - a[1])[0];
      return { group, keywords: g.keywords, self: g.self, bestCompetitor: best ? { name: names[best[0]] ?? "Rakip", top10: best[1] } : null };
    })
    .sort((a, b) => b.keywords - a.keywords || a.group.localeCompare(b.group, "tr"));
}

export const MOVE_TEXT: Record<RankMove["kind"], string> = { enter10: "İlk 10'a girdi", exit10: "İlk 10'dan çıktı", up: "Yükseldi", down: "Düştü" };
export const posText = (p: number | null) => (p === null ? "100+" : String(p));
