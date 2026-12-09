import { domainMatches, normalizeDomain } from "@/lib/serp/core";

/**
 * Yanıtta anılma ve kaynak gösterilme analizi (saf, yapay zekâ kullanılmaz).
 *
 * Anılma: yanıt metninde sitenin yazımlarından biri (marka adı, görünen ad, alan adı) kelime başında geçiyor mu.
 * Türkçe ekler serbesttir ("Bifire'nin", "Bifire'dan"); kelimenin ortası eşleşmez ("abifire" sayılmaz).
 * Kaynak: yanıtın kaynak gösterimlerinde ya da modelin baktığı arama sonuçlarında sitenin alan adı (alt alan adları dahil).
 * Sıra: anılan siteler arasında metinde ilk geçiş sırası (1 = ilk anılan).
 */

export type Subject = {
  /** null = Bifire'nin kendisi. */
  competitorId: string | null;
  domain: string;
  /** Metinde aranacak yazımlar (alan adı ayrıca otomatik eklenir). */
  terms: string[];
};

export type MentionResult = {
  competitorId: string | null;
  domain: string;
  mentioned: boolean;
  cited: boolean;
  position: number | null;
  citedUrls: string[];
};

// "ı" ve "i" eşitlenir: "BIFIRE" (tr küçük harf → "bıfıre") da "bifire" ile eşleşsin. İki taraf aynı katlandığı için güvenli.
const fold = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/[’`´]/g, "'");
const LETTER = /[\p{L}\p{N}]/u;

/** Terimin metindeki ilk kelime-başı geçişi (yoksa -1). */
export function firstIndex(text: string, term: string): number {
  const t = fold(term).trim();
  if (t.length < 2) return -1;
  let from = 0;
  for (;;) {
    const i = text.indexOf(t, from);
    if (i < 0) return -1;
    if (i === 0 || !LETTER.test(text[i - 1])) return i;
    from = i + 1;
  }
}

/** Alan adından aranabilir yazımlar: tam alan adı ve uzantısız hâli (ör. "bifiresomine.com", "bifiresomine"). */
export function domainTerms(domain: string): string[] {
  const label = domain.split(".")[0];
  return label.length >= 5 ? [domain, label] : [domain];
}

export function analyzeMentions(answer: { text: string; citations: { url: string }[]; searchResults: { url: string }[] }, subjects: Subject[]): MentionResult[] {
  const text = fold(answer.text);
  const urls = [...answer.citations, ...answer.searchResults].map((l) => l.url);
  const found = subjects.map((s) => {
    const terms = [...new Set([...s.terms, ...domainTerms(s.domain)])];
    const idx = terms.map((t) => firstIndex(text, t)).filter((i) => i >= 0);
    const citedUrls = [...new Set(urls.filter((u) => domainMatches(normalizeDomain(u), s.domain)))];
    return { s, first: idx.length ? Math.min(...idx) : -1, citedUrls };
  });
  const order = found
    .filter((f) => f.first >= 0)
    .sort((a, b) => a.first - b.first)
    .map((f) => f.s.domain);
  return found.map((f) => ({
    competitorId: f.s.competitorId,
    domain: f.s.domain,
    mentioned: f.first >= 0,
    cited: f.citedUrls.length > 0,
    position: f.first >= 0 ? order.indexOf(f.s.domain) + 1 : null,
    citedUrls: f.citedUrls,
  }));
}

/** Kaydedilecek satırlar: Bifire her zaman, rakipler yalnız anıldıysa ya da kaynak gösterildiyse. */
export function mentionRows(results: MentionResult[]) {
  return results.filter((r) => r.competitorId === null || r.mentioned || r.cited);
}
