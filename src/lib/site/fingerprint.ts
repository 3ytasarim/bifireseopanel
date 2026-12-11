import { createHash } from "node:crypto";

/**
 * Kopya / benzer içerik için metin özetleri (saf modül).
 *  - textHash: normalleştirilmiş ana metnin sha1'inin ilk 16 hanesi (tam eşleşme).
 *  - simhash: 3 kelimelik parçalar üzerinden 64 bit simhash (16 hex). Hamming farkı küçükse metinler çok benzer.
 */

export const SIMILAR_MAX_DISTANCE = 3;
export const SIMILAR_MIN_WORDS = 150;
export const DUPLICATE_MIN_WORDS = 50;

const MASK = (1n << 64n) - 1n;
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

function fnv64(s: string) {
  let h = FNV_OFFSET;
  for (const b of Buffer.from(s, "utf8")) {
    h ^= BigInt(b);
    h = (h * FNV_PRIME) & MASK;
  }
  return h;
}

export function normalizeText(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function fingerprint(text: string): { textHash: string | null; simhash: string | null } {
  const norm = normalizeText(text);
  if (!norm) return { textHash: null, simhash: null };
  const textHash = createHash("sha1").update(norm).digest("hex").slice(0, 16);
  const words = norm.split(" ");
  if (words.length < 3) return { textHash, simhash: null };
  const v = new Array<number>(64).fill(0);
  for (let i = 0; i + 2 < words.length; i++) {
    const h = fnv64(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    for (let b = 0; b < 64; b++) v[b] += (h >> BigInt(b)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let b = 0; b < 64; b++) if (v[b] > 0) out |= 1n << BigInt(b);
  return { textHash, simhash: out.toString(16).padStart(16, "0") };
}

export function hamming(a: string, b: string) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
}

/**
 * Benzer çiftler: Hamming ≤ maxDistance. 64 bit 4 banda bölünür; fark ≤ 3 ise en az bir bant birebir aynıdır
 * (güvercin yuvası), yalnız aynı bantta buluşanlar karşılaştırılır.
 */
export function similarPairs(items: { key: string; simhash: string }[], maxDistance = SIMILAR_MAX_DISTANCE): Map<string, { key: string; distance: number }[]> {
  const out = new Map<string, { key: string; distance: number }[]>();
  const compared = new Set<string>();
  for (let band = 0; band < 4; band++) {
    const buckets = new Map<string, string[]>();
    items.forEach((it, i) => {
      const part = it.simhash.slice(band * 4, band * 4 + 4);
      buckets.set(part, [...(buckets.get(part) ?? []), String(i)]);
    });
    for (const idx of buckets.values()) {
      for (let x = 0; x < idx.length; x++) {
        for (let y = x + 1; y < idx.length; y++) {
          const a = items[Number(idx[x])];
          const b = items[Number(idx[y])];
          const pair = a.key < b.key ? `${a.key}\n${b.key}` : `${b.key}\n${a.key}`;
          if (compared.has(pair)) continue;
          compared.add(pair);
          const d = hamming(a.simhash, b.simhash);
          if (d > maxDistance) continue;
          out.set(a.key, [...(out.get(a.key) ?? []), { key: b.key, distance: d }]);
          out.set(b.key, [...(out.get(b.key) ?? []), { key: a.key, distance: d }]);
        }
      }
    }
  }
  return out;
}
