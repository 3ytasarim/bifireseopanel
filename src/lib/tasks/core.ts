import type { TaskPriority, TaskSource, TaskStatus } from "@prisma/client";
import type { Tone } from "@/components/ui/primitives";
import type { FoundIssue } from "@/lib/site/issues";

/**
 * Görev döngüsü kuralları (saf modül): durum geçişleri, doğrulama yolu, etiketler.
 * Açık → Uygulandı → Doğrulandı; Vazgeçildi (gerekçe zorunlu). Doğrulama kanıtla olur:
 * tarama sorunu → yeniden ölçüm, uyarı → günlük kontrol, kelime/elle → kullanıcı onayı.
 */

export const TASK_STATUS_VIEW: Record<TaskStatus, [string, Tone]> = {
  OPEN: ["Açık", "warning"],
  APPLIED: ["Uygulandı", "info"],
  VERIFIED: ["Doğrulandı", "success"],
  DISMISSED: ["Vazgeçildi", "neutral"],
};

export const TASK_STATUS_ORDER: TaskStatus[] = ["OPEN", "APPLIED", "VERIFIED", "DISMISSED"];

export const TASK_SOURCE_LABEL: Record<TaskSource, string> = {
  CRAWL_ISSUE: "Tarama sorunu",
  ALERT: "Günlük uyarı",
  REPORT: "Rapor önerisi",
  KEYWORD: "Anahtar kelime",
  MANUAL: "Elle",
};

export const TASK_PRIORITY_VIEW: Record<TaskPriority, [string, Tone]> = {
  HIGH: ["Yüksek", "danger"],
  MEDIUM: ["Orta", "warning"],
  LOW: ["Düşük", "neutral"],
};

export const TASK_PRIORITY_ORDER: TaskPriority[] = ["HIGH", "MEDIUM", "LOW"];

/** Tek sayfayı yeniden ölçerek doğrulanabilen sorun türleri. */
export const LOCAL_ISSUE_TYPES = new Set([
  "http_5xx",
  "http_4xx",
  "redirected",
  "redirect_chain",
  "canonical_other",
  "noindex_listed",
  "title_missing",
  "title_long",
  "meta_missing",
  "h1_missing",
  "h1_multiple",
  "img_alt_missing",
  "slow_response",
  "broken_links",
]);

/** Diğer sayfalara bağlı türler (yetim, kopya başlık/açıklama) yalnız tam taramada doğrulanır. */
export const isLocalIssue = (type: string) => LOCAL_ISSUE_TYPES.has(type);

/** Doğrulama yolu: görev neyle kapanır? */
export type VerifyMode = "recrawl" | "full_crawl" | "daily_check" | "manual";

export function verifyMode(t: { issueId: string | null; issueType?: string | null; alertId: string | null }): VerifyMode {
  if (t.issueId) return t.issueType && isLocalIssue(t.issueType) ? "recrawl" : "full_crawl";
  if (t.alertId) return "daily_check";
  return "manual";
}

export const VERIFY_MODE_TEXT: Record<VerifyMode, string> = {
  recrawl: "Uygulandı işaretlenince bağlı adres hemen yeniden ölçülür; sorun kalktıysa görev kendiliğinden doğrulanır. Haftalık tam tarama da aynı kontrolü yapar.",
  full_crawl: "Bu sorun türü diğer sayfalara bağlıdır (iç bağlantılar, kopya başlık/açıklama); yalnız haftalık tam taramada (pazar 02:00) doğrulanır.",
  daily_check: "Günlük kritik kontrolde uyarı kapanınca görev kendiliğinden doğrulanır.",
  manual: "Otomatik doğrulama yok. Sonucu görünce Doğrulandı olarak işaretleyin.",
};

export type TaskAction = "apply" | "verify" | "recheck" | "dismiss" | "reopen" | "unapply";

/** Durum ve doğrulama yoluna göre kullanıcının yapabileceği işlemler. */
export function allowedActions(status: TaskStatus, mode: VerifyMode): TaskAction[] {
  switch (status) {
    case "OPEN":
      return ["apply", "dismiss"];
    case "APPLIED":
      return [...(mode === "manual" ? (["verify"] as const) : mode === "recrawl" ? (["recheck"] as const) : []), "unapply", "dismiss"];
    case "VERIFIED":
    case "DISMISSED":
      return ["reopen"];
  }
}

export const ACTION_TARGET: Record<TaskAction, TaskStatus | null> = {
  apply: "APPLIED",
  verify: "VERIFIED",
  recheck: null,
  dismiss: "DISMISSED",
  reopen: "OPEN",
  unapply: "OPEN",
};

/** Sorun önemi → görev önceliği. */
export function priorityForSeverity(sev: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW"): TaskPriority {
  return sev === "CRITICAL" || sev === "HIGH" ? "HIGH" : sev === "MEDIUM" ? "MEDIUM" : "LOW";
}

/**
 * Yeniden ölçüm sonucu: bulunan sorunlar içinde (tür, URL) hâlâ var mı?
 * Yalnız tek sayfada değerlendirilebilen türler için anlamlıdır.
 */
export function issueStillPresent(found: FoundIssue[], type: string, url: string) {
  return found.find((f) => f.type === type && f.url === url) ?? null;
}

/** Gecikmiş mi? (bitiş tarihi bugünden önce ve görev hâlâ açık/uygulandı değil) */
export function isOverdue(t: { status: TaskStatus; dueDate: Date | null }, today: Date) {
  if (!t.dueDate || t.status !== "OPEN") return false;
  return t.dueDate.toISOString().slice(0, 10) < today.toISOString().slice(0, 10);
}

/** Görevde girilen adres listesi: satır/virgül ayrımlı, tekrar ve boşluk atılır, en fazla 20. */
export function parseUrlList(text: string, max = 20) {
  const out: string[] = [];
  for (const raw of text.split(/[\n,;\s]+/)) {
    const s = raw.trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return { urls: out.slice(0, max), tooMany: out.length > max };
}

export type RankPoint = { measuredAt: Date; position: number | null };

/**
 * Kelime görevi: uygulandıktan sonraki 4 haftada sıra değişimi.
 * Önce = uygulanma anından önceki son ölçüm; sonra = uygulanmadan sonraki 28 gün içindeki son ölçüm.
 */
export function rankChangeSince(points: RankPoint[], appliedAt: Date, now: Date, windowDays = 28) {
  const end = new Date(Math.min(now.getTime(), appliedAt.getTime() + windowDays * 86_400_000));
  const sorted = [...points].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
  const before = [...sorted].reverse().find((p) => p.measuredAt <= appliedAt) ?? null;
  const after = [...sorted].reverse().find((p) => p.measuredAt > appliedAt && p.measuredAt <= end) ?? null;
  const daysSince = Math.floor((now.getTime() - appliedAt.getTime()) / 86_400_000);
  let change: number | null = null;
  if (before && after && before.position != null && after.position != null) change = before.position - after.position;
  return { before, after, change, windowDone: daysSince >= windowDays, daysSince };
}
