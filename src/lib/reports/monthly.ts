import { conversionKpi, type VerifiedConversions } from "./conversion";
import type { DocSection, Cell } from "./doc";
import { localProfilesSection, type LocalProfiles } from "./faz4-sections";
import { leadsSection, type LeadsBlock } from "./crm-sections";
import { dataStatusSection, type SourceStatus } from "./data-status";
import { guideSection, issueResolutionSection, pageGroupsSection, type GuideBlock, type IssueResolution, type PageGroups } from "./monthly-extra";
import { aiMonthSection, backlinkMonthsSection, type AiMonth, type BacklinkMonths } from "./faz3-sections";
import { change, ctrChange, fmtDay, fmtInt, fmtPct, fmtPos, positionChange, signed, unavailableText } from "./format";
import { posText, type Overtake } from "./rankings";
import { balanceSection, overtakesTable, present, tasksSection } from "./sections";
import type { BalanceLine, DayRange, ReportAction, Totals, TaskSummary, TypeRow, Unavailable } from "./weekly";

/**
 * Aylık rapor: veri tipi, dönem ve bölüm tarifi (saf modül). Rapor üretildiği anda JSON olarak dondurulur;
 * yapı değişirse `version` artırılır, eski raporlar eski düzenle açılır (alanlar yalnız eklenir).
 */
export const MONTHLY_REPORT_VERSION = 5;
const TZ_OFFSET_MS = 3 * 3_600_000; // İstanbul sabit UTC+3

export type MonthRow = { month: string; range: DayRange; totals: Totals; days: number; daysInMonth: number };
export type Mover = { keyword: string; prev: number | null; cur: number | null; delta: number };

export type MonthlyRankings =
  | { state: "not_measured"; note: string }
  | {
      state: "ok";
      lastAt: string;
      /** Önceki ay sonundaki son ölçüm anı (karşılaştırma tabanı); yoksa null. */
      prevAt: string | null;
      measured: number;
      compared: number;
      top3: number;
      top10: number;
      prevTop3: number;
      prevTop10: number;
      /** v5+: ilk 50 bandı. */
      top50?: number;
      prevTop50?: number;
      up: Mover[];
      down: Mover[];
      competitors: { name: string; top3: number; top10: number; ahead: number }[];
      groups: { group: string; keywords: number; self: number; bestCompetitor: { name: string; top10: number } | null }[];
      overtakes: Overtake[];
    };

export type MonthlyReport = {
  kind: "monthly";
  version: number;
  project: { name: string; siteUrl: string };
  /** Rapor ayı (ayın ilk ve son günü, İstanbul). */
  period: DayRange;
  generatedAt: string;
  /** Son üç ay, eskiden yeniye; sonuncusu rapor ayı. */
  gsc: { state: "ok"; months: MonthRow[]; byType: TypeRow[] } | Unavailable;
  ga4: { state: "ok"; range: DayRange; sessions: number; prevSessions: number; keyEvents: number; prevKeyEvents: number; verified?: VerifiedConversions } | Unavailable;
  content: {
    /** Planlanan tarihi bu ayda olan takvim yazıları ve bugünkü aşamaları. */
    planned: number;
    published: number;
    indexed: number;
    traffic: number;
    overdue: { no: number; title: string; plannedDate: string | null; stage: string }[];
    overdueTotal: number;
  };
  rankings: MonthlyRankings;
  tasks: TaskSummary;
  balance: BalanceLine | null;
  priorities: ReportAction[];
  /** v2+: 3 aylık backlink eğilimi (Faz 3). */
  backlinks?: BacklinkMonths;
  /** v2+: model başına AI payı ve rakip karşılaştırması (Faz 3). */
  ai?: AiMonth;
  /** v3+: işletme profilleri: puan eğilimi, rakip karşılaştırması, ay içindeki yorumlar (Faz 4). */
  local?: LocalProfiles;
  /** v4+: CRM talepleri ve sayfa türüne göre dönüşüm (Faz 4; yalnız sayılar). */
  leads?: LeadsBlock;
  /** v5+: en çok tıklanan kategori ve ürün sayfaları (Faz 5). */
  pageGroups?: PageGroups;
  /** v5+: rehber katkısı (Faz 5). */
  guides?: GuideBlock;
  /** v5+: teknik sorun çözülme oranı (Faz 5). */
  issues?: IssueResolution;
  /** v5+: veri kaynaklarının durumu (Faz 5). */
  sources?: SourceStatus[];
  pending: { title: string; phase: string }[];
};

/** v2: Faz 3 bölümleri rapora girdi; bekleyen bölüm yok. Eski raporlar kendi listelerini taşır. */
export const MONTHLY_PENDING: MonthlyReport["pending"] = [];

// ───────────────────────────── Dönem ─────────────────────────────

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** `now` anına göre son tamamlanmış takvim ayı (İstanbul). start/end: @db.Date; from/to: [from, to) zaman sınırları. */
export function lastCompletedMonth(now: Date) {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  const thisFirst = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1));
  return monthBounds(new Date(Date.UTC(thisFirst.getUTCFullYear(), thisFirst.getUTCMonth() - 1, 1)));
}

/** Ayın ilk gününden (UTC gece yarısı) ay sınırları. */
export function monthBounds(first: Date) {
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const end = new Date(next.getTime() - 86_400_000);
  return { start: first, end, next, daysInMonth: end.getUTCDate(), from: new Date(first.getTime() - TZ_OFFSET_MS), to: new Date(next.getTime() - TZ_OFFSET_MS) };
}

export const shiftMonth = (first: Date, n: number) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1));

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
/** "2026-11" → "Kasım 2026" */
export function monthName(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
export const monthOf = (r: DayRange) => r.start.slice(0, 7);
export const monthKey = (d: Date) => ymd(d).slice(0, 7);

// ───────────────────────────── Bölümler ─────────────────────────────

const cnt = (cur: number, prev: number) => {
  const d = cur - prev;
  return { text: d === 0 ? "değişmedi" : `${d > 0 ? "+" : "−"}${Math.abs(d)}`, dir: (d > 0 ? "up" : d < 0 ? "down" : "flat") as "up" | "down" | "flat" };
};

function gscSection(r: MonthlyReport): DocSection[] {
  const title = "Google arama performansı";
  if (r.gsc.state !== "ok")
    return [{ title, blocks: [{ kind: "box", text: unavailableText(r.gsc, "Search Console") }] }];
  const ms = r.gsc.months;
  const cur = ms[ms.length - 1];
  const prev = ms[ms.length - 2];
  const partial = ms.filter((m) => m.days < m.daysInMonth);
  const note = [
    "Search Console verisi 2–3 gün gecikmeli gelir.",
    partial.length ? `Eksik günlü aylar: ${partial.map((m) => `${monthName(m.month)} (${m.days}/${m.daysInMonth} gün)`).join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const sections: DocSection[] = [
    {
      title,
      note,
      blocks: [
        {
          kind: "kpis",
          items: [
            { label: "Tıklama", value: fmtInt(cur.totals.clicks), delta: prev ? change(cur.totals.clicks, prev.totals.clicks) : undefined, sub: "önceki ay" },
            { label: "Gösterim", value: fmtInt(cur.totals.impressions), delta: prev ? change(cur.totals.impressions, prev.totals.impressions) : undefined, sub: "önceki ay" },
            { label: "CTR", value: fmtPct(cur.totals.ctr), delta: prev ? ctrChange(cur.totals, prev.totals) : undefined, sub: prev ? `önceki ${fmtPct(prev.totals.ctr)}` : "" },
            { label: "Ortalama konum", value: fmtPos(cur.totals.position), delta: prev ? positionChange(cur.totals.position, prev.totals.position) : undefined, sub: prev ? `önceki ${fmtPos(prev.totals.position)}` : "" },
          ],
        },
        {
          kind: "table",
          title: "Üç aylık eğilim",
          head: ["Ay", "Tıklama", "Gösterim", "CTR", "Konum"],
          widths: [32, 17, 19, 16, 16],
          align: ["left", "right", "right", "right", "right"],
          rows: ms.map((m): Cell[] => [
            { text: monthName(m.month) + (m.days < m.daysInMonth ? ` (${m.days} gün)` : ""), bold: m === cur },
            fmtInt(m.totals.clicks),
            fmtInt(m.totals.impressions),
            fmtPct(m.totals.ctr),
            fmtPos(m.totals.position),
          ]),
        },
      ],
    },
  ];
  if (r.gsc.byType.length)
    sections.push({
      title: "Sayfa türü katkısı",
      note: "Tıklamaların sayfa türüne göre dağılımı ve önceki aya göre değişimi.",
      blocks: [
        {
          kind: "table",
          head: ["Tür", "Tıklama", "Önceki ay", "Fark", "Pay"],
          widths: [30, 17, 17, 18, 18],
          align: ["left", "right", "right", "right", "right"],
          rows: r.gsc.byType.map((t): Cell[] => [
            t.group,
            fmtInt(t.clicks),
            fmtInt(t.prevClicks),
            { text: signed(t.clicks - t.prevClicks), dir: t.clicks > t.prevClicks ? "up" : t.clicks < t.prevClicks ? "down" : "flat", bold: true },
            fmtPct(t.share, 0),
          ]),
        },
      ],
    });
  return sections;
}

function contentSection(r: MonthlyReport): DocSection {
  const c = r.content;
  return {
    title: "İçerik takvimi gerçekleşmesi",
    note: "Planlanan tarihi bu ay olan yazıların bugünkü durumu. Bir yazı trafik aldıysa yayında ve indekste de sayılır.",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Planlanan", value: fmtInt(c.planned) },
          { label: "Yayında", value: fmtInt(c.published), sub: c.planned ? `planın ${fmtPct(c.published / c.planned, 0)}` : "" },
          { label: "İndekste", value: fmtInt(c.indexed) },
          { label: "Trafik alan", value: fmtInt(c.traffic) },
        ],
      },
      {
        kind: "table",
        title: c.overdueTotal > c.overdue.length ? `Geciken yazılar (ilk ${c.overdue.length} / ${c.overdueTotal})` : "Geciken yazılar",
        head: ["No", "Başlık", "Plan", "Aşama"],
        widths: [8, 56, 18, 18],
        rows: c.overdue.map((o): Cell[] => [String(o.no), o.title, o.plannedDate ? fmtDay(o.plannedDate) : "—", o.stage]),
        empty: "Planlanan tarihi geçmiş, yayında olmayan yazı yok.",
      },
    ],
  };
}

function moversTable(title: string, xs: Mover[], dir: "up" | "down"): DocSection["blocks"][number] {
  return {
    kind: "table",
    title,
    head: ["Kelime", "Önceki ay", "Şimdi", "Fark"],
    widths: [52, 16, 16, 16],
    align: ["left", "right", "right", "right"],
    rows: xs.map((m): Cell[] => [m.keyword, posText(m.prev), { text: posText(m.cur), bold: true }, { text: `${dir === "up" ? "▲" : "▼"} ${Math.abs(m.delta)}`, dir }]),
    empty: dir === "up" ? "Yükselen kelime yok." : "Düşen kelime yok.",
  };
}

function rankingSections(r: MonthlyReport): DocSection[] {
  const k = r.rankings;
  if (k.state !== "ok") return [{ title: "Anahtar kelime sıralamaları", blocks: [{ kind: "box", text: k.note }] }];
  return [
    {
      title: "Anahtar kelime sıralamaları",
      note: `Ay sonu ölçümü ${fmtDay(k.lastAt.slice(0, 10))}${k.prevAt ? `, karşılaştırma ${fmtDay(k.prevAt.slice(0, 10))} ölçümüyle` : ""} · mobil ve masaüstünün iyisi · 100+ = ilk 100'de yok.`,
      blocks: [
        {
          kind: "kpis",
          items: [
            { label: "İlk 3", value: fmtInt(k.top3), delta: k.compared ? cnt(k.top3, k.prevTop3) : undefined, sub: `${fmtInt(k.measured)} kelime ölçüldü` },
            { label: "İlk 10", value: fmtInt(k.top10), delta: k.compared ? cnt(k.top10, k.prevTop10) : undefined, sub: k.compared ? "önceki ay sonuna göre" : "önceki ay ölçümü yok" },
            ...(k.top50 === undefined ? [] : [{ label: "İlk 50", value: fmtInt(k.top50), delta: k.compared ? cnt(k.top50, k.prevTop50 ?? 0) : undefined, sub: "ilk 10'un dışındaki fırsat bandı dahil" }]),
          ],
        },
        moversTable("En çok yükselen 5 kelime", k.up, "up"),
        moversTable("En çok düşen 5 kelime", k.down, "down"),
      ],
    },
    {
      title: "Rakip karşılaştırması",
      note: "Ay sonu ölçümünde ilk 3 / ilk 10'daki kelime sayısı ve rakibin Bifire'nin önünde olduğu kelimeler.",
      blocks: [
        {
          kind: "table",
          head: ["Site", "İlk 3", "İlk 10", "Bifire'nin önünde"],
          widths: [46, 16, 16, 22],
          align: ["left", "right", "right", "right"],
          rows: k.competitors.map((c, i): Cell[] => [{ text: c.name, bold: i === 0 }, fmtInt(c.top3), fmtInt(c.top10), i === 0 ? "—" : fmtInt(c.ahead)]),
        },
        {
          kind: "table",
          title: "Gruplara göre ilk 10",
          head: ["Grup", "En güçlü rakip (ilk 10)", "Kelime", "Bifire ilk 10"],
          widths: [30, 38, 14, 18],
          align: ["left", "left", "right", "right"],
          rows: k.groups.map((g): Cell[] => [g.group, g.bestCompetitor ? `${g.bestCompetitor.name} (${g.bestCompetitor.top10})` : { text: "—", muted: true }, fmtInt(g.keywords), { text: fmtInt(g.self), bold: true }]),
        },
        overtakesTable(k.overtakes),
      ],
    },
  ];
}

function ga4Section(r: MonthlyReport): DocSection {
  const title = "Organik ziyaret ve dönüşüm (GA4)";
  if (r.ga4.state !== "ok") return { title, blocks: [{ kind: "box", text: unavailableText(r.ga4, "GA4") }] };
  const g = r.ga4;
  const conv = conversionKpi(g);
  return {
    title,
    note: `${fmtDay(g.range.start)} – ${fmtDay(g.range.end)} · organik arama trafiği, önceki ayla karşılaştırma.`,
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Oturum", value: fmtInt(g.sessions), delta: change(g.sessions, g.prevSessions), sub: "önceki ay" },
          { label: conv.label, value: fmtInt(conv.value), delta: change(conv.value, conv.prev), sub: conv.note ? `önceki ay · ${conv.note}` : "önceki ay" },
        ],
      },
    ],
  };
}

/** Aylık raporun tüm bölümleri, okuma sırasıyla. */
export function monthlySections(r: MonthlyReport): DocSection[] {
  return present([
    { title: "Gelecek ay öncelikleri", note: "Kurallardan ve açık görevlerden türetilir (yapay zekâ yazmaz).", blocks: [{ kind: "actions", items: r.priorities, empty: "Öne çıkan bir iş yok." }] },
    ...gscSection(r),
    contentSection(r),
    ...rankingSections(r),
    pageGroupsSection(r.pageGroups),
    guideSection(r.guides),
    issueResolutionSection(r.issues),
    backlinkMonthsSection(r.backlinks),
    aiMonthSection(r.ai),
    localProfilesSection(r.local, "Bu ay"),
    leadsSection(r.leads, "Bu ay"),
    ga4Section(r),
    tasksSection(r.tasks, "Bu ay"),
    balanceSection(r.balance, "Bu ay"),
    dataStatusSection(r.sources),
    r.pending.length ? { title: "Sonraki fazlarda eklenecek", blocks: r.pending.map((p) => ({ kind: "text" as const, text: `${p.title} — ${p.phase}`, muted: true })) } : null,
  ]);
}

export function monthlySubject(r: MonthlyReport) {
  const cur = r.gsc.state === "ok" ? r.gsc.months[r.gsc.months.length - 1] : null;
  const prev = r.gsc.state === "ok" ? r.gsc.months[r.gsc.months.length - 2] : null;
  const g = cur ? ` · ${fmtInt(cur.totals.clicks)} organik tıklama${prev ? ` (${change(cur.totals.clicks, prev.totals.clicks).text})` : ""}` : "";
  return `${r.project.name} aylık SEO raporu · ${monthName(monthOf(r.period))}${g}`;
}
