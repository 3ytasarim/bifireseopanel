import type { VerifiedConversions } from "./conversion";
import type { LocalProfiles } from "./faz4-sections";
import type { SourceStatus } from "./data-status";
import type { AiWeek, BacklinkWeek } from "./faz3-sections";
import type { PageType, Severity, TaskPriority } from "@prisma/client";
import type { Overtake, RankMove } from "./rankings";

/**
 * Haftalık rapor: veri tipi, dönem hesabı ve kurala dayalı öneriler (saf modül; DB yok, worker/sunucu/test ortak).
 * Rapor üretildiği anda bu yapıyla JSON olarak dondurulur. Yapı değişirse `version` artırılır; eski raporlar
 * eski sürümle okunmaya devam eder (alanlar yalnız eklenir, anlamı değiştirilmez).
 */
export const WEEKLY_REPORT_VERSION = 5;
const DAY = 86_400_000;
const TZ_OFFSET_MS = 3 * 3_600_000; // İstanbul sabit UTC+3 (yaz saati yok)

export type Totals = { clicks: number; impressions: number; ctr: number | null; position: number | null };
export type Mover = { key: string; clicks: number; prevClicks: number; delta: number; impressions: number };
export type TypeRow = { group: TypeGroup; clicks: number; prevClicks: number; impressions: number; share: number | null };
/** Bağlı değil / bağlı ama veri yok / bağlı, veri yok ve son istek hata verdi (v5+; eski raporlarda yok). */
export type Unavailable = { state: "not_connected" | "no_data" | "error"; note?: string };
export type DayRange = { start: string; end: string };

export type WeeklyReport = {
  version: number;
  project: { name: string; siteUrl: string };
  /** Rapor haftası (pazartesi–pazar, İstanbul). */
  period: DayRange;
  generatedAt: string;
  gsc:
    | {
        state: "ok";
        /** Search Console verisi 2–3 gün gecikmeli: son kesinleşmiş 7 gün. */
        range: DayRange;
        prevRange: DayRange;
        cur: Totals;
        prev: Totals;
        /** Önceki 4 haftanın haftalık ortalaması. */
        avg4: Totals;
        pageWinners: Mover[];
        pageLosers: Mover[];
        queries: { range: DayRange; winners: Mover[]; losers: Mover[] } | null;
        byType: TypeRow[];
      }
    | Unavailable;
  ga4:
    | { state: "ok"; range: DayRange; sessions: number; prevSessions: number; engaged: number; keyEvents: number; prevKeyEvents: number; events: { name: string; count: number }[]; verified?: VerifiedConversions }
    | Unavailable;
  index: { inspected: number; indexed: number; notIndexed: number; published: number } | null;
  content: {
    published: { path: string; title: string | null; type: PageType; guideNo: number | null }[];
    publishedTotal: number;
    overdue: { no: number; title: string; plannedDate: string | null; stage: string }[];
    overdueTotal: number;
  };
  issues: {
    opened: { type: string; label: string; severity: Severity; count: number }[];
    resolved: { type: string; label: string; severity: Severity; count: number }[];
    open: Record<Severity, number>;
    lastCrawl: string | null;
  };
  alerts: { title: string; severity: Severity; openedAt: string }[];
  psi:
    | { state: "ok"; rows: { path: string; strategy: string; performance: number | null; fieldCategory: string | null; fieldLcpMs: number | null; fieldInpMs: number | null; fieldCls: number | null; measuredAt: string }[] }
    | Unavailable;
  actions: ReportAction[];
  /** v2+: takip edilen kelimelerin sıralaması (DataForSEO). */
  rankings?: RankingsBlock;
  /** v2+: görev döngüsü. */
  tasks?: TaskSummary;
  /** v2+: DataForSEO bakiyesi (hiç kullanım yoksa null). */
  balance?: BalanceLine | null;
  /** v3+: backlink kazanımı/kaybı (Faz 3). */
  backlinks?: BacklinkWeek;
  /** v3+: AI testlerinde önemli değişim (Faz 3). */
  ai?: AiWeek;
  /** v4+: işletme profilleri ve yeni yorumlar (Faz 4). */
  local?: LocalProfiles;
  /** v5+: veri kaynaklarının durumu (bağlı değil / veri yok / API hatası / sıfır / veri var). */
  sources?: SourceStatus[];
  /** Henüz bağlanmamış bölümler (uydurma rakam yerine açıkça belirtilir). */
  pending: { title: string; phase: string }[];
};

export type ReportAction = { title: string; why: string; items: string[] };

export type RankingsBlock =
  | { state: "ok"; lastAt: string; measured: number; top3: number; top10: number; prevTop3: number; prevTop10: number; compared: number; moves: RankMove[]; overtakes: Overtake[] }
  | { state: "not_measured"; note: string };

export type TaskSummary = {
  opened: number;
  applied: number;
  verified: number;
  dismissed: number;
  open: number;
  awaiting: number;
  overdue: { title: string; dueDate: string; priority: TaskPriority }[];
  overdueTotal: number;
};

export type BalanceLine = { balance: number | null; takenAt: string | null; spent: number; runwayDays: number | null };

// ───────────────────────────── Dönem ─────────────────────────────

export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

/**
 * `now` anına göre son tamamlanmış pazartesi–pazar haftası (İstanbul takvimi).
 * start/end: @db.Date karşılığı (UTC gece yarısı). from/to: zaman damgası sınırları [from, to).
 */
export function lastCompletedWeek(now: Date) {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  const today = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const dow = (today.getUTCDay() + 6) % 7; // pazartesi = 0
  const thisMonday = addDays(today, -dow);
  const start = addDays(thisMonday, -7);
  const end = addDays(thisMonday, -1);
  return { start, end, from: new Date(start.getTime() - TZ_OFFSET_MS), to: new Date(thisMonday.getTime() - TZ_OFFSET_MS) };
}

// ───────────────────────────── Sayfa türü grupları ─────────────────────────────

export type TypeGroup = "Rehber" | "Kategori" | "Ürün" | "Bölge" | "Ana sayfa" | "Diğer";
export const TYPE_GROUPS: TypeGroup[] = ["Rehber", "Kategori", "Ürün", "Bölge", "Ana sayfa", "Diğer"];

export function typeGroup(t: PageType | null | undefined): TypeGroup {
  switch (t) {
    case "GUIDE":
    case "GUIDE_HUB":
    case "TAG":
      return "Rehber";
    case "CATEGORY":
      return "Kategori";
    case "PRODUCT":
    case "MODEL":
      return "Ürün";
    case "PROVINCE":
    case "DISTRICT":
      return "Bölge";
    case "HOME":
      return "Ana sayfa";
    default:
      return "Diğer";
  }
}

// ───────────────────────────── Hesaplar ─────────────────────────────

export function totals(rows: { clicks: number; impressions: number; position: number }[]): Totals {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const impressions = rows.reduce((a, r) => a + r.impressions, 0);
  const w = rows.reduce((a, r) => a + r.position * r.impressions, 0);
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null, position: impressions ? w / impressions : null };
}

/** Toplamı n haftaya böler (ortalama hafta). Konum ve CTR oran olduğu için bölünmez. */
export function perWeek(t: Totals, weeks: number): Totals {
  return { clicks: t.clicks / weeks, impressions: t.impressions / weeks, ctr: t.ctr, position: t.position };
}

/**
 * İki dönemin anahtar bazında tıklama farkı: en çok kazanan ve kaybeden `n` kayıt.
 * Eşitlikte gösterimi yüksek olan önce gelir.
 */
export function movers(cur: Map<string, { clicks: number; impressions: number }>, prev: Map<string, { clicks: number; impressions: number }>, n = 5) {
  const keys = new Set([...cur.keys(), ...prev.keys()]);
  const rows: Mover[] = [...keys].map((key) => {
    const c = cur.get(key) ?? { clicks: 0, impressions: 0 };
    const p = prev.get(key) ?? { clicks: 0, impressions: 0 };
    return { key, clicks: c.clicks, prevClicks: p.clicks, delta: c.clicks - p.clicks, impressions: c.impressions };
  });
  const winners = rows.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta || b.impressions - a.impressions).slice(0, n);
  const losers = rows.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta || b.impressions - a.impressions).slice(0, n);
  return { winners, losers };
}

// ───────────────────────────── Önerilen işler ─────────────────────────────

/** Öneri kurallarının girdisi (rapor üretilirken toplanır). */
export type ActionSignals = {
  openAlerts: { title: string; severity: Severity }[];
  /** Açık yüksek/kritik tarama sorunları: tür etiketi → URL yolları. */
  seriousIssues: { label: string; paths: string[] }[];
  /** Son 28 gün: gösterim yüksek, ilk 10'da, CTR düşük. */
  lowCtr: { path: string; impressions: number; ctr: number; position: number }[];
  /** Son 28 gün: 8–20. sıra, yeterli gösterim. */
  striking: { path: string; impressions: number; position: number }[];
  overdue: { no: number; title: string }[];
  notIndexed: string[];
  slowMobile: { path: string; performance: number | null; fieldCategory: string | null }[];
  orphans: string[];
  /** v2: bitiş tarihi geçmiş açık görevler. */
  overdueTasks?: { title: string }[];
  /** v2: bu ölçümde ilk 10'dan çıkan kelimeler. */
  lostTop10?: { keyword: string; cur: number | null }[];
};

const pct = (v: number) => `%${(v * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
const pos = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const list = <T,>(xs: T[], f: (x: T) => string, n = 5) => xs.slice(0, n).map(f);

/**
 * Önceliğe göre ilk 3 iş. Kurallar sabittir ve açıklanabilir; yapay zekâ metin yazmaz.
 * Sıra: açık uyarı → ciddi teknik sorun → düşük CTR → 8–20. sıra → geciken takvim → indeks dışı → mobil hız → yetim sayfa.
 */
export function buildActions(s: ActionSignals, limit = 3): ReportAction[] {
  const out: ReportAction[] = [];
  const push = (a: ReportAction) => out.length < limit && out.push(a);

  const urgent = s.openAlerts.filter((a) => a.severity === "CRITICAL" || a.severity === "HIGH");
  if (urgent.length)
    push({ title: `${urgent.length} açık kritik uyarıyı giderin`, why: "Önemli sayfalardan biri açılmıyor, indeks dışı kalıyor ya da site haritası/robots.txt bozuk. Diğer işlerden önce gelir.", items: list(urgent, (a) => a.title) });

  const seriousCount = s.seriousIssues.reduce((a, i) => a + i.paths.length, 0);
  if (seriousCount)
    push({
      title: `${seriousCount} sayfadaki yüksek önemli teknik sorunu düzeltin`,
      why: "Hata veren adresler, yanlış canonical ve kırık bağlantılar hem ziyaretçiyi hem taramayı doğrudan etkiler.",
      items: s.seriousIssues.flatMap((i) => i.paths.slice(0, 3).map((p) => `${i.label}: ${p}`)).slice(0, 5),
    });

  if (s.overdueTasks?.length)
    push({ title: `Bitiş tarihi geçen ${s.overdueTasks.length} görevi tamamlayın`, why: "Bu işler daha önce görev olarak açıldı ve tarihi geçti. Yeni işten önce kapatılmalı ya da gerekçesiyle vazgeçilmeli.", items: list(s.overdueTasks, (t) => t.title) });

  if (s.lostTop10?.length)
    push({
      title: `İlk 10'dan düşen ${s.lostTop10.length} kelimeyi inceleyin`,
      why: "Bu kelimeler son ölçümde ilk sayfadan çıktı. Sıralanan sayfanın içeriği, iç bağlantıları ve rakiplerin yeni sayfaları kontrol edilmeli.",
      items: list(s.lostTop10, (k) => `${k.keyword} · şimdi ${k.cur ?? "100+"}`),
    });

  if (s.lowCtr.length)
    push({
      title: `Gösterimi yüksek, tıklaması düşük ${s.lowCtr.length} sayfanın başlık ve açıklamasını gözden geçirin`,
      why: "Bu sayfalar Google'da ilk 10'da görünüyor ama arayanların çok azı tıklıyor. Başlık ve meta açıklama aramadaki niyete daha net cevap vermeli.",
      items: list(s.lowCtr, (p) => `${p.path} · ${p.impressions.toLocaleString("tr-TR")} gösterim · CTR ${pct(p.ctr)} · konum ${pos(p.position)}`),
    });

  if (s.striking.length)
    push({
      title: `İlk sayfanın eşiğindeki ${s.striking.length} sayfayı güçlendirin`,
      why: "Ortalama 8–20. sırada ve gösterim alıyorlar. İlgili rehberlerden iç bağlantı ve eksik alt başlıklar bu sayfaları ilk 10'a taşıyabilir.",
      items: list(s.striking, (p) => `${p.path} · konum ${pos(p.position)} · ${p.impressions.toLocaleString("tr-TR")} gösterim`),
    });

  if (s.overdue.length)
    push({ title: `Takvimde geciken ${s.overdue.length} yazıyı yayına alın`, why: "Planlanan tarih geçti, yazı sitede yayında değil.", items: list(s.overdue, (o) => `${o.no} · ${o.title}`) });

  if (s.notIndexed.length)
    push({ title: `İndekste olmayan ${s.notIndexed.length} sayfayı inceleyin`, why: "Google bu sayfaları dizine almamış. Search Console'da URL Denetimi nedenini gösterir; içerik zayıfsa güçlendirin, önemliyse dizine eklenmesini isteyin.", items: list(s.notIndexed, (p) => p) });

  if (s.slowMobile.length)
    push({
      title: `Mobilde yavaş ${s.slowMobile.length} sayfayı hızlandırın`,
      why: "PageSpeed mobil skoru 50'nin altında ya da gerçek kullanıcı verisi yavaş. Görsel boyutu ve ilk yüklenen komut dosyaları ilk bakılacak yer.",
      items: list(s.slowMobile, (p) => `${p.path} · skor ${p.performance ?? "—"}${p.fieldCategory === "SLOW" ? " · gerçek kullanıcı: yavaş" : ""}`),
    });

  if (s.orphans.length)
    push({ title: `Hiç iç bağlantı almayan ${s.orphans.length} sayfaya bağlantı verin`, why: "Bu sayfalara sitede hiçbir sayfa bağlantı vermiyor; Google ve ziyaretçi yalnız site haritasından bulabiliyor.", items: list(s.orphans, (p) => p) });

  return out;
}

/** Düşük CTR eşiği: ilk 10'da, son 28 günde en az 100 gösterim, CTR %2'nin altında. */
export const LOW_CTR = { minImpressions: 100, maxPosition: 10, maxCtr: 0.02 };
/** "Eşikte" sayfa: ortalama 8–20. sıra, son 28 günde en az 50 gösterim. */
export const STRIKING = { minImpressions: 50, minPosition: 8, maxPosition: 20 };

/** v3: Faz 3 bölümleri rapora girdi; bekleyen bölüm yok. Eski raporlar kendi listelerini taşır. */
export const PENDING_SECTIONS: WeeklyReport["pending"] = [];
