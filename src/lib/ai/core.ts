import type { AiSettings } from "@/lib/settings-schema";
import type { LlmPlatform } from "@/lib/providers/dataforseo-llm";
import { normalizeKeyword } from "@/lib/serp/core";

/** AI görünürlüğünün saf çekirdeği: soru normalleştirme, toplu ekleme, maliyet tahmini, özet hesapları. */

export type AiIntentName = "BRAND" | "CATEGORY" | "INFO" | "LOCAL";

export const PLATFORMS: LlmPlatform[] = ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"];
export const PLATFORM_LABEL: Record<LlmPlatform, string> = { CHATGPT: "ChatGPT", CLAUDE: "Claude", GEMINI: "Gemini", PERPLEXITY: "Perplexity" };
export const INTENT_LABEL: Record<AiIntentName, string> = { BRAND: "Marka", CATEGORY: "Kategori", INFO: "Bilgi", LOCAL: "Yerel" };

/** DataForSEO sınırı. */
export const PROMPT_MAX_CHARS = 500;
export const PROMPT_MIN_CHARS = 8;
/** Aktif soru üst sınırı (maliyet kontrolü). */
export const PROMPT_ACTIVE_MAX = 60;
/** Elle "şimdi çalıştır"da en fazla soru × platform. */
export const MANUAL_MAX_CALLS = 40;
/**
 * Ölçülmüş ücret yokken çağrı başı tahmin (USD). DataForSEO canlı görev ücreti 0,0006 + LLM ücreti; LLM ücreti
 * modele ve yanıt uzunluğuna göre değişir. İlk çağrılardan sonra platform başına gerçek ortalama kullanılır.
 */
export const DEFAULT_CALL_USD = 0.02;

export const normalizePrompt = (raw: string) => normalizeKeyword(raw);

export function modelFor(s: AiSettings, p: LlmPlatform) {
  return { CHATGPT: s.chatgptModel, CLAUDE: s.claudeModel, GEMINI: s.geminiModel, PERPLEXITY: s.perplexityModel }[p];
}

/** Toplu yapıştırma: her satır bir soru. Boş satır atlanır, tekrarlar elenir, sınır dışı satır geçersiz sayılır. */
export function parsePromptLines(raw: string) {
  const valid: { text: string; normalized: string }[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const line of raw.split(/\r?\n/)) {
    const text = line.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (text.length < PROMPT_MIN_CHARS || text.length > PROMPT_MAX_CHARS) {
      invalid.push(text);
      continue;
    }
    const normalized = normalizePrompt(text);
    if (seen.has(normalized)) {
      duplicates++;
      continue;
    }
    seen.add(normalized);
    valid.push({ text, normalized });
  }
  return { valid, invalid, duplicates };
}

/** Çağrı başı tahmin: platformun ölçülmüş ortalaması, yoksa varsayılan. */
export function callEstimate(avgByPlatform: Partial<Record<LlmPlatform, number>>, p: LlmPlatform) {
  const v = avgByPlatform[p];
  return v !== undefined && Number.isFinite(v) && v > 0 ? v : DEFAULT_CALL_USD;
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function estimateRun(prompts: number, platforms: LlmPlatform[], avgByPlatform: Partial<Record<LlmPlatform, number>>) {
  return round6(platforms.reduce((a, p) => a + prompts * callEstimate(avgByPlatform, p), 0));
}

/** Aylık tavan kontrolü: bu ay harcanan + tahmin tavanı aşıyor mu? */
export function capRemaining(spentThisMonthUsd: number, capUsd: number) {
  return round6(Math.max(0, capUsd - spentThisMonthUsd));
}

// ───────────────────────────── Özet hesapları ─────────────────────────────

export type AnswerLite = {
  promptId: string;
  platform: LlmPlatform;
  status: "PENDING" | "DONE" | "FAILED" | "TIMEOUT";
  mentions: { competitorId: string | null; domain: string; mentioned: boolean; cited: boolean; position: number | null }[];
};

export type PlatformStat = { platform: LlmPlatform; answered: number; mentioned: number; cited: number };

/** Platform başına Bifire'nin anılma/kaynak sayısı (yalnız tamamlanan yanıtlar). */
export function platformStats(answers: AnswerLite[], platforms: LlmPlatform[]): PlatformStat[] {
  return platforms.map((platform) => {
    const done = answers.filter((a) => a.platform === platform && a.status === "DONE");
    const self = done.map((a) => a.mentions.find((m) => m.competitorId === null));
    return { platform, answered: done.length, mentioned: self.filter((m) => m?.mentioned).length, cited: self.filter((m) => m?.cited).length };
  });
}

export type ShareRow = { competitorId: string | null; domain: string; total: number; cited: number; byPlatform: Partial<Record<LlmPlatform, number>> };

/** Site başına anılma sayısı (platform kırılımlı). Bifire her zaman listede; rakipler yalnız en az bir kez anıldıysa. */
export function shareTable(answers: AnswerLite[]): ShareRow[] {
  const rows = new Map<string, ShareRow>();
  for (const a of answers) {
    if (a.status !== "DONE") continue;
    for (const m of a.mentions) {
      const r = rows.get(m.domain) ?? { competitorId: m.competitorId, domain: m.domain, total: 0, cited: 0, byPlatform: {} };
      if (m.mentioned) {
        r.total++;
        r.byPlatform[a.platform] = (r.byPlatform[a.platform] ?? 0) + 1;
      }
      if (m.cited) r.cited++;
      rows.set(m.domain, r);
    }
  }
  return [...rows.values()].filter((r) => r.competitorId === null || r.total > 0 || r.cited > 0).sort((a, b) => b.total - a.total || b.cited - a.cited || a.domain.localeCompare(b.domain));
}

export type Cell = "cited" | "mentioned" | "none" | "failed" | null;

/** Soru × platform hücresi: kaynak gösterildi > anıldı > yok. */
export function cellFor(a: AnswerLite | undefined): Cell {
  if (!a) return null;
  if (a.status !== "DONE") return a.status === "PENDING" ? null : "failed";
  const self = a.mentions.find((m) => m.competitorId === null);
  if (self?.cited) return "cited";
  if (self?.mentioned) return "mentioned";
  return "none";
}

/**
 * Anılma kaybı: önceki çalıştırmada en az 2 platformda anılan soru, bu çalıştırmada (en az 2 platform yanıtladıysa)
 * hiçbir platformda anılmıyor. Tek platformdaki dalgalanma uyarı açmaz.
 */
export function lostPrompts(prev: AnswerLite[], cur: AnswerLite[]): string[] {
  const count = (xs: AnswerLite[], id: string) => {
    const done = xs.filter((a) => a.promptId === id && a.status === "DONE");
    return { done: done.length, mentioned: done.filter((a) => a.mentions.some((m) => m.competitorId === null && (m.mentioned || m.cited))).length };
  };
  const ids = [...new Set(cur.map((a) => a.promptId))];
  return ids.filter((id) => {
    const p = count(prev, id);
    const c = count(cur, id);
    return p.mentioned >= 2 && c.done >= 2 && c.mentioned === 0;
  });
}

/** Önceki kayıptan sonra yeniden en az bir platformda anılan sorular (uyarı kapanır). */
export function recoveredPrompts(cur: AnswerLite[], promptIds: string[]): string[] {
  return promptIds.filter((id) => cur.some((a) => a.promptId === id && a.status === "DONE" && a.mentions.some((m) => m.competitorId === null && (m.mentioned || m.cited))));
}
