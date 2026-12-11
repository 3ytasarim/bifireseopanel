import { localProfilesSection, type LocalProfiles } from "./faz4-sections";
import { leadPagesSection, type LeadsBlock } from "./crm-sections";
import type { Severity } from "@prisma/client";
import { fmtUsd } from "@/lib/format";
import type { Cell, DocSection } from "./doc";
import { change, fmtDay, fmtInt, fmtPct, fmtPos, SEVERITY_TEXT } from "./format";
import { present } from "./sections";
import type { DayRange, ReportAction, Totals, Unavailable } from "./weekly";

/**
 * Genel analiz raporu (saf modül): veri tipi, ölçüm tazeliği, kural tabanlı değerlendirme ve bölüm tarifi.
 * Rapor üretildiği anda dondurulur. Yorum metinleri sabit kurallardan üretilir; yapay zekâ yazmaz.
 */
export const GENERAL_REPORT_VERSION = 3;

// ───────────────────────────── Tazelik ve maliyet ─────────────────────────────

export type CollectKey = "backlinks" | "labs" | "ai";
export const COLLECT_LABEL: Record<CollectKey, string> = { backlinks: "Taze backlink verisi", labs: "Kelime fırsatları (Labs)", ai: "AI görünürlüğü testi" };
/** Bu kadar günden yeni ölçüm yeniden kullanılır (yeniden ücret ödenmez). */
export const FRESH_DAYS: Record<CollectKey, number> = { backlinks: 7, labs: 30, ai: 7 };
const DAY = 86_400_000;

export type PlanItem = {
  key: CollectKey;
  label: string;
  /** Yeniden ölçülebilir mi (kimlik, rakip, soru var mı). */
  available: boolean;
  /** Varsayılan seçim: son ölçüm eskiyse ya da hiç yoksa. */
  refresh: boolean;
  estimatedUsd: number;
  lastAt: string | null;
  reason: string;
};

export type PlanInput = {
  now: Date;
  configured: boolean;
  backlinks: { lastAt: Date | null; estimatedUsd: number; tracked: number };
  labs: { lastAt: Date | null; estimatedUsd: number; tracked: number };
  ai: { lastAt: Date | null; estimatedUsd: number; prompts: number; remainingUsd: number };
};

const ageDays = (at: Date | null, now: Date) => (at ? Math.floor((now.getTime() - at.getTime()) / DAY) : null);

export function planCollection(i: PlanInput): PlanItem[] {
  const item = (key: CollectKey, lastAt: Date | null, estimatedUsd: number, blocker: string | null): PlanItem => {
    const age = ageDays(lastAt, i.now);
    const stale = age === null || age >= FRESH_DAYS[key];
    const available = i.configured && !blocker;
    const reason = !i.configured
      ? "DataForSEO bağlı değil; varsa mevcut veri kullanılır."
      : blocker
        ? blocker
        : age === null
          ? "Hiç ölçülmedi."
          : stale
            ? `Son ölçüm ${age} gün önce (${FRESH_DAYS[key]} günden eski).`
            : `Son ölçüm ${age} gün önce; güncel sayılır, yeniden ölçmek isteğe bağlı.`;
    return { key, label: COLLECT_LABEL[key], available, refresh: available && stale, estimatedUsd: available ? estimatedUsd : 0, lastAt: lastAt?.toISOString() ?? null, reason };
  };
  return [
    item("backlinks", i.backlinks.lastAt, i.backlinks.estimatedUsd, null),
    item("labs", i.labs.lastAt, i.labs.estimatedUsd, i.labs.tracked < 1 ? "Aktif rakip yok." : null),
    item(
      "ai",
      i.ai.lastAt,
      i.ai.estimatedUsd,
      i.ai.prompts < 1 ? "Aktif soru yok." : i.ai.estimatedUsd > i.ai.remainingUsd ? `Bu ayın kalan AI tavanı (${i.ai.remainingUsd.toFixed(2)} USD) yetmiyor.` : null,
    ),
  ];
}

export const planTotal = (items: { refresh: boolean; estimatedUsd: number }[]) => Math.round(items.filter((x) => x.refresh).reduce((a, x) => a + x.estimatedUsd, 0) * 1e6) / 1e6;

// ───────────────────────────── Veri tipi ─────────────────────────────

export type CostLine = { key: CollectKey; label: string; mode: "fresh" | "reused" | "none"; estimatedUsd: number; actualUsd: number; at: string | null; status?: string };
type None = { state: "none"; note: string };

export type GeneralReport = {
  kind: "general";
  version: number;
  project: { name: string; siteUrl: string };
  /** Analiz günü (İstanbul). */
  period: DayRange;
  generatedAt: string;
  cost: { estimatedUsd: number; actualUsd: number; items: CostLine[] };
  health: {
    pages: { published: number; drafts: number; byType: { group: string; count: number }[] };
    issues: { open: Record<Severity, number>; top: { label: string; severity: Severity; count: number }[]; lastCrawl: string | null };
    alerts: number;
    index: { inspected: number; indexed: number } | null;
    psi: { measured: number; avgMobile: number | null; slow: number } | null;
    bingIssues: number | null;
  };
  search: {
    gsc: { state: "ok"; range: DayRange; cur: Totals; prev: Totals } | Unavailable;
    bing: { state: "ok"; range: DayRange; clicks: number; impressions: number; prevClicks: number; prevImpressions: number } | Unavailable;
  };
  rankings:
    | {
        state: "ok";
        lastAt: string;
        measured: number;
        buckets: { label: string; count: number }[];
        competitors: { name: string; top3: number; top10: number; ahead: number }[];
        groups: { group: string; keywords: number; self: number; bestCompetitor: { name: string; top10: number } | null }[];
      }
    | { state: "not_measured"; note: string };
  opportunities: { state: "ok"; at: string; total: number; rows: { keyword: string; volume: number | null; difficulty: number | null; competitors: number; bestRank: number }[] } | None;
  backlinks:
    | {
        state: "ok";
        at: string;
        rows: { name: string; self: boolean; rank: number | null; referringDomains: number | null; backlinks: number | null; dofollowShare: number | null; net12: number }[];
        gaps: { domain: string; rank: number | null; competitors: number }[];
        gapTotal: number;
        gapAt: string | null;
      }
    | None;
  ai:
    | {
        state: "ok";
        at: string;
        prompts: number;
        platforms: { platform: string; answered: number; mentioned: number; cited: number }[];
        share: { name: string; self: boolean; total: number; cited: number }[];
      }
    | None;
  /** Bing AI Performance içe aktarımı (örneklem): son 4 ve önceki 4 hafta alıntı. */
  aiCitations: { citations: number; prev: number; lastDay: string } | null;
  /** v2+: Google işletme profilleri ve son 30 günün yorumları (Faz 4). */
  local?: LocalProfiles;
  /** v3+: son 30 günde talep getiren sayfalar (Bifire CRM; yalnız sayılar). */
  leads?: LeadsBlock;
  assessment: { strengths: string[]; weaknesses: string[] };
  actions: ReportAction[];
};

// ───────────────────────────── Kurallar ─────────────────────────────

export const RANK_BUCKETS: [string, number, number][] = [
  ["1–3", 1, 3],
  ["4–10", 4, 10],
  ["11–20", 11, 20],
  ["21–50", 21, 50],
  ["51–100", 51, 100],
];

export function rankBuckets(positions: (number | null)[]) {
  const out = RANK_BUCKETS.map(([label, lo, hi]) => ({ label, count: positions.filter((p) => p !== null && p >= lo && p <= hi).length }));
  out.push({ label: "100+ (yok)", count: positions.filter((p) => p === null).length });
  return out;
}

const pctText = (v: number) => `%${Math.round(v * 100)}`;

/** Güçlü ve zayıf yönler: rakamlara bağlı sabit kurallar. Veri yoksa o konu hiç yazılmaz. */
export function assess(r: Omit<GeneralReport, "assessment" | "actions">): GeneralReport["assessment"] {
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  const g = r.search.gsc;
  if (g.state === "ok" && g.prev.clicks > 0) {
    const d = (g.cur.clicks - g.prev.clicks) / g.prev.clicks;
    if (d >= 0.1) strengths.push(`Google tıklamaları son 28 günde önceki 28 güne göre ${pctText(d)} arttı (${fmtInt(g.cur.clicks)}).`);
    else if (d <= -0.1) weaknesses.push(`Google tıklamaları son 28 günde önceki 28 güne göre ${pctText(-d)} azaldı (${fmtInt(g.cur.clicks)}).`);
  }

  const k = r.rankings;
  if (k.state === "ok" && k.competitors.length) {
    const [self, ...comps] = k.competitors;
    const best = comps[0];
    if (!best || self.top10 >= best.top10) strengths.push(`Takip edilen ${fmtInt(k.measured)} kelimenin ${fmtInt(self.top10)} tanesinde ilk 10'da; ölçülen rakiplerin hiçbiri daha fazla kelimede ilk 10'da değil.`);
    else weaknesses.push(`${best.name} ilk 10'da ${fmtInt(best.top10)} kelimeyle önde (Bifire ${fmtInt(self.top10)}); ${fmtInt(best.ahead)} kelimede Bifire'nin önünde.`);
  }

  const b = r.backlinks;
  if (b.state === "ok") {
    const self = b.rows.find((x) => x.self);
    const comps = b.rows.filter((x) => !x.self && x.referringDomains !== null).map((x) => x.referringDomains as number);
    if (self?.referringDomains != null && comps.length) {
      const sorted = [...comps].sort((a, z) => a - z);
      const median = sorted[Math.floor(sorted.length / 2)];
      const max = sorted[sorted.length - 1];
      if (self.referringDomains >= max) strengths.push(`Referans alan adı sayısında (${fmtInt(self.referringDomains)}) takip edilen rakiplerin hepsinden güçlü.`);
      else if (self.referringDomains < median) weaknesses.push(`Referans alan adı sayısı (${fmtInt(self.referringDomains)}) rakiplerin ortancasının (${fmtInt(median)}) altında.`);
    }
    if (self && self.net12 < 0) weaknesses.push(`Son 12 haftada net ${fmtInt(-self.net12)} referans alan adı kaybedildi.`);
  }

  const a = r.ai;
  if (a.state === "ok") {
    const answered = a.platforms.reduce((s, p) => s + p.answered, 0);
    const mentioned = a.platforms.reduce((s, p) => s + p.mentioned, 0);
    const self = a.share.find((x) => x.self);
    const best = a.share.filter((x) => !x.self).sort((x, y) => y.total - x.total)[0];
    const silent = a.platforms.filter((p) => p.answered > 0 && p.mentioned === 0).map((p) => p.platform);
    if (answered && mentioned === 0) weaknesses.push(`${fmtInt(a.prompts)} soruluk AI testinde Bifire hiçbir modelin yanıtında anılmadı.`);
    else if (silent.length) weaknesses.push(`AI testinde ${silent.join(", ")} yanıtlarında Bifire anılmadı.`);
    if (best && self && self.total >= best.total && self.total > 0) strengths.push(`AI testinde Bifire en çok anılan site (${fmtInt(self.total)} yanıt; en yakın rakip ${best.name} ${fmtInt(best.total)}).`);
    else if (best && best.total > (self?.total ?? 0)) weaknesses.push(`AI testinde ${best.name} ${fmtInt(best.total)} yanıtta anıldı, Bifire ${fmtInt(self?.total ?? 0)}.`);
  }

  const h = r.health;
  const serious = h.issues.open.CRITICAL + h.issues.open.HIGH;
  if (h.issues.lastCrawl) {
    if (serious === 0) strengths.push("Son taramada kritik ya da yüksek önemli açık teknik sorun yok.");
    else weaknesses.push(`${fmtInt(serious)} kritik/yüksek önemli teknik sorun açık.`);
  }
  if (h.index && h.index.inspected >= 10) {
    const ratio = h.index.indexed / h.index.inspected;
    if (ratio >= 0.9) strengths.push(`Denetlenen yayındaki sayfaların ${pctText(ratio)} kadarı Google dizininde.`);
    else if (ratio < 0.8) weaknesses.push(`Denetlenen yayındaki sayfaların yalnız ${pctText(ratio)} kadarı Google dizininde.`);
  }
  if (h.psi && h.psi.slow > 0) weaknesses.push(`Mobilde yavaş ${fmtInt(h.psi.slow)} sayfa var (PageSpeed).`);

  if (r.opportunities.state === "ok" && r.opportunities.total >= 20) weaknesses.push(`Rakiplerin ilk 20'de olduğu ${fmtInt(r.opportunities.total)} kelimede Bifire ilk 100'de görünmüyor (Labs tahmini).`);

  const l = r.local;
  if (l?.state === "ok") {
    const own = l.rows.find((x) => x.own);
    const comps = l.rows.filter((x) => !x.own && x.rating != null);
    if (own?.rating != null && comps.length) {
      const avg = comps.reduce((a, x) => a + (x.rating ?? 0), 0) / comps.length;
      const d = own.rating - avg;
      const txt = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
      if (d >= 0.2) strengths.push(`Google puanı (${txt(own.rating)}) izlenen rakiplerin ortalamasının (${txt(avg)}) üstünde.`);
      else if (d <= -0.2) weaknesses.push(`Google puanı (${txt(own.rating)}) izlenen rakiplerin ortalamasının (${txt(avg)}) altında.`);
    }
    if (l.ownTracked && l.newLow > 0 && l.newUnanswered > 0) weaknesses.push(`Son 30 günde ${l.newLow} düşük puanlı (1–2 yıldız) Google yorumu var; ${l.newUnanswered} yorum yanıtsız.`);
  }

  const leads = r.leads;
  if (leads?.state === "ok" && leads.website > 0) {
    const top = leads.byType.find((t) => t.clicks !== null);
    strengths.push(`Son 30 günde sitedeki formlardan ${fmtInt(leads.website)} talep geldi${top ? `; en çok ${top.type.toLocaleLowerCase("tr")} sayfalarından (${fmtInt(top.leads)})` : ""}.`);
  } else if (leads?.state === "ok" && leads.all > 0) weaknesses.push(`Son 30 günde CRM'e ${fmtInt(leads.all)} talep düştü ama hiçbiri sitedeki formlardan gelmedi.`);

  return { strengths, weaknesses };
}

/** Faz 3 kaynaklı öneriler (kelime boşluğu, bağlantı fırsatı, AI görünürlüğü). */
export function faz3Actions(r: Omit<GeneralReport, "assessment" | "actions">): ReportAction[] {
  const out: ReportAction[] = [];
  const o = r.opportunities;
  if (o.state === "ok" && o.rows.length) {
    const easy = o.rows.filter((x) => (x.difficulty ?? 0) < 50);
    const xs = (easy.length >= 3 ? easy : o.rows).slice(0, 5);
    out.push({
      title: `Rakiplerin sıralandığı ${fmtInt(o.total)} kelimeden en uygunları için içerik planlayın`,
      why: "Bu kelimelerde en az bir rakip Google'da ilk 20'de, Bifire ilk 100'de değil. Önce birden çok rakibin sıralandığı ve zorluğu düşük olanlar.",
      items: xs.map((x) => `${x.keyword} · hacim ${x.volume == null ? "?" : fmtInt(x.volume)} · zorluk ${x.difficulty ?? "?"} · ${x.competitors} rakip, en iyi #${x.bestRank}`),
    });
  }
  const b = r.backlinks;
  if (b.state === "ok" && b.gaps.length) {
    out.push({
      title: `${fmtInt(b.gapTotal)} bağlantı fırsatını değerlendirin`,
      why: "Bu siteler en az iki rakibe bağlantı veriyor, Bifire'a vermiyor. Rehber, dizin, haber ve tedarikçi listeleri ilk bakılacak yer.",
      items: b.gaps.slice(0, 5).map((x) => `${x.domain} · rank ${x.rank ?? "?"} · ${x.competitors} rakibe bağlı`),
    });
  }
  const a = r.ai;
  if (a.state === "ok") {
    const silent = a.platforms.filter((p) => p.answered > 0 && p.mentioned === 0);
    const best = a.share.filter((x) => !x.self).sort((x, y) => y.total - x.total)[0];
    if (silent.length || (best && best.total > (a.share.find((x) => x.self)?.total ?? 0))) {
      out.push({
        title: "Yapay zekâ yanıtlarında görünürlüğü artırın",
        why: "Modeller yanıt verirken web aramasıyla kaynak seçer. Sık sorulan sorulara net cevap veren rehberler, güncel marka/iletişim bilgisi ve başka sitelerde anılma bu seçimi etkiler.",
        items: [
          ...silent.map((p) => `${p.platform}: ${fmtInt(p.answered)} yanıtın hiçbirinde anılmadı`),
          ...(best ? [`En çok anılan rakip: ${best.name} (${fmtInt(best.total)} yanıt)`] : []),
        ].slice(0, 5),
      });
    }
  }
  return out;
}

// ───────────────────────────── Bölümler ─────────────────────────────

const MODE_TEXT: Record<CostLine["mode"], string> = { fresh: "Yeniden ölçüldü", reused: "Mevcut veri", none: "Veri yok" };
const box = (title: string, text: string): DocSection => ({ title, blocks: [{ kind: "box", text }] });

function costSection(r: GeneralReport): DocSection {
  return {
    title: "Maliyet",
    note: "Tahmin onay anındaki değerdir; gerçek maliyet DataForSEO'nun bildirdiği tutarların toplamıdır.",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Tahmini", value: fmtUsd(r.cost.estimatedUsd, 4) },
          { label: "Gerçek", value: fmtUsd(r.cost.actualUsd, 4), sub: r.cost.estimatedUsd ? `tahminin ${fmtPct(r.cost.actualUsd / r.cost.estimatedUsd, 0)}` : undefined },
        ],
      },
      {
        kind: "table",
        head: ["Kalem", "Durum", "Ölçüm", "Tahmini", "Gerçek"],
        widths: [32, 20, 18, 15, 15],
        align: ["left", "left", "left", "right", "right"],
        rows: r.cost.items.map((c): Cell[] => [c.label, c.status ? `${MODE_TEXT[c.mode]} · ${c.status}` : MODE_TEXT[c.mode], c.at ? fmtDay(c.at.slice(0, 10)) : "—", fmtUsd(c.estimatedUsd, 4), fmtUsd(c.actualUsd, 4)]),
      },
    ],
  };
}

function healthSection(r: GeneralReport): DocSection {
  const h = r.health;
  return {
    title: "Teknik sağlık ve içerik envanteri",
    note: h.issues.lastCrawl ? `Son tam tarama ${fmtDay(h.issues.lastCrawl.slice(0, 10))}.` : "Henüz tam tarama yapılmadı.",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Yayındaki sayfa", value: fmtInt(h.pages.published), sub: h.pages.drafts ? `${fmtInt(h.pages.drafts)} taslak` : undefined },
          { label: "Dizinde", value: h.index ? `${fmtInt(h.index.indexed)} / ${fmtInt(h.index.inspected)}` : "—", sub: h.index ? "denetlenen yayındaki sayfa" : "URL Denetimi verisi yok" },
          { label: "Açık sorun", value: fmtInt(Object.values(h.issues.open).reduce((a, x) => a + x, 0)), sub: `${fmtInt(h.issues.open.CRITICAL + h.issues.open.HIGH)} kritik/yüksek` },
          { label: "Mobil hız", value: h.psi?.avgMobile != null ? fmtInt(h.psi.avgMobile) : "—", sub: h.psi ? `${fmtInt(h.psi.measured)} sayfa ortalaması · ${fmtInt(h.psi.slow)} yavaş` : "PageSpeed verisi yok" },
        ],
      },
      {
        kind: "table",
        title: "Sayfa türleri",
        head: ["Tür", "Yayında"],
        widths: [70, 30],
        align: ["left", "right"],
        rows: h.pages.byType.map((t): Cell[] => [t.group, fmtInt(t.count)]),
        empty: "Envanter boş.",
      },
      {
        kind: "table",
        title: "En sık açık teknik sorunlar",
        head: ["Sorun", "Önem", "Sayfa"],
        widths: [60, 20, 20],
        align: ["left", "left", "right"],
        rows: h.issues.top.map((i): Cell[] => [i.label, SEVERITY_TEXT[i.severity], fmtInt(i.count)]),
        empty: "Açık teknik sorun yok.",
      },
      ...(h.alerts || h.bingIssues ? [{ kind: "text" as const, text: [h.alerts ? `${fmtInt(h.alerts)} açık uyarı.` : "", h.bingIssues ? `Bing ${fmtInt(h.bingIssues)} adreste tarama sorunu bildiriyor.` : ""].filter(Boolean).join(" "), muted: true }] : []),
    ],
  };
}

function searchSection(r: GeneralReport): DocSection {
  const g = r.search.gsc;
  const b = r.search.bing;
  const items: Extract<DocSection["blocks"][number], { kind: "kpis" }>["items"] = [];
  if (g.state === "ok") {
    items.push({ label: "Google tıklama", value: fmtInt(g.cur.clicks), delta: change(g.cur.clicks, g.prev.clicks), sub: "önceki 28 gün" });
    items.push({ label: "Google gösterim", value: fmtInt(g.cur.impressions), delta: change(g.cur.impressions, g.prev.impressions), sub: `ort. konum ${fmtPos(g.cur.position)}` });
  }
  if (b.state === "ok") items.push({ label: "Bing tıklama", value: fmtInt(b.clicks), delta: change(b.clicks, b.prevClicks), sub: `${fmtInt(b.impressions)} gösterim` });
  const notes = [g.state === "ok" ? `Google: ${fmtDay(g.range.start)} – ${fmtDay(g.range.end)}.` : g.state === "not_connected" ? "Search Console bağlı değil." : g.state === "error" ? "Search Console verisi alınamadı (API hatası)." : "Search Console verisi yok.", b.state === "ok" ? `Bing: ${fmtDay(b.range.start)} – ${fmtDay(b.range.end)}.` : b.state === "not_connected" ? "Bing bağlı değil." : "Bing verisi yok."];
  return { title: "Arama performansı (son 28 gün)", note: notes.join(" "), blocks: items.length ? [{ kind: "kpis", items }] : [{ kind: "box", text: "Arama motoru verisi yok." }] };
}

function rankingSection(r: GeneralReport): DocSection[] {
  const k = r.rankings;
  if (k.state !== "ok") return [box("Sıralama dağılımı", k.note)];
  return [
    {
      title: "Sıralama dağılımı",
      note: `Son ölçüm ${fmtDay(k.lastAt.slice(0, 10))} · ${fmtInt(k.measured)} takip edilen kelime · mobil ve masaüstünün iyisi.`,
      blocks: [
        { kind: "table", head: ["Sıra", "Kelime"], widths: [60, 40], align: ["left", "right"], rows: k.buckets.map((x): Cell[] => [x.label, fmtInt(x.count)]) },
        {
          kind: "table",
          title: "Rakiplerle karşılaştırma",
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
      ],
    },
  ];
}

function opportunitySection(r: GeneralReport): DocSection {
  const o = r.opportunities;
  if (o.state !== "ok") return box("Kelime boşlukları", o.note);
  return {
    title: "Kelime boşlukları",
    note: `Labs hesaplaması ${fmtDay(o.at.slice(0, 10))} · rakiplerin ilk 20'de, Bifire'ın ilk 100'de olmadığı ${fmtInt(o.total)} kelimeden ilk ${o.rows.length}. Hacim ve sıra Labs tahminidir.`,
    blocks: [
      {
        kind: "table",
        head: ["Kelime", "Hacim", "Zorluk", "Rakip", "En iyi sıra"],
        widths: [44, 14, 14, 12, 16],
        align: ["left", "right", "right", "right", "right"],
        rows: o.rows.map((x): Cell[] => [x.keyword, x.volume == null ? "—" : fmtInt(x.volume), x.difficulty == null ? "—" : String(x.difficulty), String(x.competitors), `#${x.bestRank}`]),
      },
    ],
  };
}

function backlinkSection(r: GeneralReport): DocSection {
  const b = r.backlinks;
  if (b.state !== "ok") return box("Backlink profili", b.note);
  return {
    title: "Backlink profili",
    note: `Çekim ${fmtDay(b.at.slice(0, 10))} · DataForSEO tarayıcısına göre · 12 hafta net = yeni − kaybedilen referans alan adı.`,
    blocks: [
      {
        kind: "table",
        head: ["Site", "Rank", "Ref. alan adı", "Backlink", "Dofollow", "12 hf net"],
        widths: [30, 12, 16, 15, 13, 14],
        align: ["left", "right", "right", "right", "right", "right"],
        rows: b.rows.map((x): Cell[] => [
          { text: x.name, bold: x.self },
          x.rank == null ? "—" : fmtInt(x.rank),
          x.referringDomains == null ? "—" : fmtInt(x.referringDomains),
          x.backlinks == null ? "—" : fmtInt(x.backlinks),
          x.dofollowShare == null ? "—" : fmtPct(x.dofollowShare, 0),
          { text: `${x.net12 > 0 ? "+" : ""}${fmtInt(x.net12)}`, dir: x.net12 > 0 ? "up" : x.net12 < 0 ? "down" : "flat" },
        ]),
      },
      {
        kind: "table",
        title: b.gapAt ? `Bağlantı fırsatları (ilk ${b.gaps.length} / ${b.gapTotal}, ${fmtDay(b.gapAt.slice(0, 10))})` : "Bağlantı fırsatları",
        head: ["Alan adı", "Rank", "Bağlandığı rakip"],
        widths: [56, 20, 24],
        align: ["left", "right", "right"],
        rows: b.gaps.map((g): Cell[] => [g.domain, g.rank == null ? "—" : fmtInt(g.rank), String(g.competitors)]),
        empty: "Bağlantı fırsatı hesaplanmadı ya da çıkmadı.",
      },
    ],
  };
}

function aiSection(r: GeneralReport): DocSection {
  const a = r.ai;
  const cit = r.aiCitations;
  const citText = cit ? { kind: "text" as const, text: `Bing AI Performance (örneklem): son 4 haftada ${fmtInt(cit.citations)} alıntı (önceki 4 hafta ${fmtInt(cit.prev)}), son veri ${fmtDay(cit.lastDay)}.`, muted: true } : null;
  if (a.state !== "ok") return { title: "Yapay zekâ görünürlüğü", blocks: [{ kind: "box", text: a.note }, ...(citText ? [citText] : [])] };
  return {
    title: "Yapay zekâ görünürlüğü",
    note: `Test ${fmtDay(a.at.slice(0, 10))} · ${fmtInt(a.prompts)} soruluk test setinde; tüm kullanıcılar için görünürlük oranı değildir.`,
    blocks: [
      {
        kind: "table",
        title: "Model bazında Bifire",
        head: ["Model", "Yanıt", "Anıldı", "Kaynak gösterildi"],
        widths: [34, 20, 22, 24],
        align: ["left", "right", "right", "right"],
        rows: a.platforms.map((p): Cell[] => [p.platform, fmtInt(p.answered), `${fmtInt(p.mentioned)} (${p.answered ? fmtPct(p.mentioned / p.answered, 0) : "—"})`, fmtInt(p.cited)]),
      },
      {
        kind: "table",
        title: "Anılma payı (tüm modeller)",
        head: ["Site", "Anıldığı yanıt", "Kaynak gösterildi"],
        widths: [50, 25, 25],
        align: ["left", "right", "right"],
        rows: a.share.map((s): Cell[] => [{ text: s.name, bold: s.self }, fmtInt(s.total), fmtInt(s.cited)]),
        empty: "Hiçbir site anılmadı.",
      },
      ...(citText ? [citText] : []),
    ],
  };
}

export function generalSections(r: GeneralReport): DocSection[] {
  return present([
    costSection(r),
    {
      title: "Güçlü ve zayıf yönler",
      note: "Sabit kurallardan, ölçülen rakamlarla üretilir; verisi olmayan konu yazılmaz.",
      blocks: [
        { kind: "table", title: "Güçlü yönler", head: ["Bulgu"], widths: [100], rows: r.assessment.strengths.map((s): Cell[] => [{ text: s, dir: "up" }]), empty: "Kurallara göre öne çıkan güçlü yön yok." },
        { kind: "table", title: "Zayıf yönler", head: ["Bulgu"], widths: [100], rows: r.assessment.weaknesses.map((s): Cell[] => [{ text: s, dir: "down" }]), empty: "Kurallara göre öne çıkan zayıf yön yok." },
      ],
    },
    { title: "Öncelikli eylem listesi", note: "Kurallardan türetilir (yapay zekâ yazmaz). Her maddeden panelde görev açılabilir.", blocks: [{ kind: "actions", items: r.actions, empty: "Öne çıkan bir iş yok." }] },
    healthSection(r),
    searchSection(r),
    ...rankingSection(r),
    opportunitySection(r),
    backlinkSection(r),
    aiSection(r),
    r.local ? { ...localProfilesSection(r.local, "Son 30 gün")!, title: "Yerel görünürlük: işletme profilleri" } : null,
    leadPagesSection(r.leads),
  ]);
}

export function generalSubject(r: GeneralReport) {
  return `${r.project.name} genel SEO analizi · ${fmtDay(r.period.start)}`;
}
