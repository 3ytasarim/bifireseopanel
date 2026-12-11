import type { Prisma, Severity, TaskSource, TaskStatus } from "@prisma/client";
import { ISSUE_RULES, SEVERITY_ORDER } from "@/lib/site/issues";
import { MAIN_LOCATION } from "@/lib/serp/locations";
import { TASK_SOURCE_LABEL } from "@/lib/tasks/core";
import type { SlotKey } from "./rankings";

/**
 * Ekran listelerinin adres filtreleri: ekran ve CSV dışa aktarımı aynı filtreyi okur, aynı satırları verir.
 */

export type Search = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined | null) => (Array.isArray(v) ? v[0] : v) ?? "";
/** URLSearchParams → ekranların kullandığı nesne. */
export const fromParams = (p: URLSearchParams): Search => Object.fromEntries(p.entries());

// ───────────────────────────── Teknik SEO sorunları ─────────────────────────────

export function issueFilter(sp: Search) {
  const severity = (SEVERITY_ORDER as string[]).includes(one(sp.onem)) ? (one(sp.onem) as Severity) : null;
  const type = ISSUE_RULES[one(sp.tur)] ? one(sp.tur) : null;
  const resolved = one(sp.durum) === "cozuldu";
  return { severity, type, resolved };
}

export function issueWhere(projectId: string, f: ReturnType<typeof issueFilter>): Prisma.CrawlIssueWhereInput {
  return { projectId, resolvedAt: f.resolved ? { not: null } : null, ...(f.severity ? { severity: f.severity } : {}), ...(f.type ? { type: f.type } : {}) };
}

/** Ekrandaki sıralamayla aynı: çözülenlerde en yeni çözülen, açıklarda önem, tür, en eski. */
export const issueOrder = (f: ReturnType<typeof issueFilter>): Prisma.CrawlIssueOrderByWithRelationInput[] =>
  f.resolved ? [{ resolvedAt: "desc" }] : [{ severity: "asc" }, { type: "asc" }, { firstSeenAt: "asc" }];

// ───────────────────────────── Görevler ─────────────────────────────

export const TASK_STATUS_KEYS: Record<string, TaskStatus[] | null> = {
  aktif: ["OPEN", "APPLIED"],
  acik: ["OPEN"],
  uygulandi: ["APPLIED"],
  dogrulandi: ["VERIFIED"],
  vazgecildi: ["DISMISSED"],
  tumu: null,
};

export function taskFilter(sp: Search) {
  const statusKey = one(sp.durum) in TASK_STATUS_KEYS ? one(sp.durum) : "aktif";
  const source = (Object.keys(TASK_SOURCE_LABEL) as TaskSource[]).includes(one(sp.kaynak) as TaskSource) ? (one(sp.kaynak) as TaskSource) : null;
  const assignee = /^[0-9a-f-]{36}$/i.test(one(sp.sorumlu)) ? one(sp.sorumlu) : null;
  const overdueOnly = one(sp.gecikmis) === "1";
  return { statusKey, source, assignee, overdueOnly };
}

export function taskWhere(projectId: string, f: ReturnType<typeof taskFilter>, today: Date): Prisma.TaskWhereInput {
  const statuses = TASK_STATUS_KEYS[f.statusKey];
  return {
    projectId,
    ...(statuses ? { status: { in: statuses } } : {}),
    ...(f.source ? { source: f.source } : {}),
    ...(f.assignee ? { assigneeId: f.assignee } : {}),
    ...(f.overdueOnly ? { status: "OPEN", dueDate: { lt: today } } : {}),
  };
}

// ───────────────────────────── Kelime fırsatları ─────────────────────────────

const num = (v: string) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
export const opportunityFilter = (sp: Search) => ({ minVolume: num(one(sp.hacim)), maxDifficulty: num(one(sp.zorluk)) });

// ───────────────────────────── Rakip sıraları ─────────────────────────────

export const RANK_SLOT_PARAM: Record<string, SlotKey> = { mobil: "ORGANIC:MOBILE", masaustu: "ORGANIC:DESKTOP", harita: "MAPS:DESKTOP" };

/** Sonuç türü (mobil/masaüstü/harita) ve konum; konum ayarda yoksa ana konum. */
export function competitorRankFilter(sp: Search, locationKeys: string[]) {
  const slotParam = one(sp.sonuc).trim() in RANK_SLOT_PARAM ? one(sp.sonuc).trim() : "mobil";
  const location = locationKeys.includes(one(sp.konum).trim()) ? one(sp.konum).trim() : MAIN_LOCATION;
  return { slotParam, slot: RANK_SLOT_PARAM[slotParam], location };
}
