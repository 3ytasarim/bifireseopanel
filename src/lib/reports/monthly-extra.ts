import type { Severity } from "@prisma/client";
import type { Cell, DocSection } from "./doc";
import { change, fmtDay, fmtInt, fmtPct, SEVERITY_TEXT, signed, unavailableText } from "./format";
import type { TypeGroup } from "./weekly";

/**
 * Aylık rapor v5 ekleri (Faz 5 Adım 6): kategori/ürün performansı, rehber katkısı, teknik sorun çözülme oranı.
 * Saf modül: hesaplar ve bölüm tarifleri. Veri `services/report-monthly.ts` içinde toplanır.
 */

const DAY = 86_400_000;
const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export type Sum = { clicks: number; impressions: number };
export type PagePerf = { path: string; title: string | null; clicks: number; prevClicks: number; impressions: number };

export type PageGroups =
  | { state: "ok"; categories: PagePerf[]; products: PagePerf[]; categoryTotal: number; productTotal: number }
  | { state: "not_connected" | "no_data" | "error"; note?: string };

export type GuideBlock =
  | {
      state: "ok";
      clicks: number;
      prevClicks: number;
      impressions: number;
      /** Toplam organik tıklama içindeki pay (toplam 0 ise null). */
      share: number | null;
      live: number;
      withClicks: number;
      top: PagePerf[];
      newGuides: { path: string; title: string | null; publishedAt: string; clicks: number }[];
      /** GA4 bağlıysa rehberlerden başlayan organik oturum ve dönüşüm; değilse null. */
      ga4: { sessions: number; keyEvents: number } | null;
    }
  | { state: "not_connected" | "no_data" | "error"; note?: string };

export type IssueResolution = {
  openAtStart: number;
  opened: number;
  resolved: number;
  openAtEnd: number;
  /** Çözülen / (ay başında açık + ay içinde açılan); paydası 0 ise null. */
  rate: number | null;
  avgDays: number | null;
  bySeverity: { severity: Severity; openAtStart: number; opened: number; resolved: number; openAtEnd: number }[];
};

type PageMeta = { url: string; path: string; title: string | null; group: TypeGroup };

/** Ayın tıklamalarına göre bir gruptaki en iyi `n` sayfa. Önceki ayda tıklanıp bu ay sıfıra düşen sayfa da yer alabilir. */
export function topPages(cur: Map<string, Sum>, prev: Map<string, Sum>, pages: PageMeta[], group: TypeGroup, n = 10): { rows: PagePerf[]; total: number } {
  const rows = pages
    .filter((p) => p.group === group)
    .map((p) => ({ path: p.path, title: p.title, clicks: cur.get(p.url)?.clicks ?? 0, prevClicks: prev.get(p.url)?.clicks ?? 0, impressions: cur.get(p.url)?.impressions ?? 0 }))
    .filter((r) => r.clicks || r.prevClicks || r.impressions);
  rows.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.path.localeCompare(b.path));
  return { rows: rows.slice(0, n), total: rows.length };
}

/** Teknik sorun çözülme oranı. `from`/`to` ay sınırları [from, to). Yeniden açılan sorun tek kayıttır; son durumuna göre sayılır. */
export function issueResolution(issues: { severity: Severity; firstSeenAt: Date; resolvedAt: Date | null }[], from: Date, to: Date): IssueResolution {
  const zero = () => ({ openAtStart: 0, opened: 0, resolved: 0, openAtEnd: 0 });
  const by = new Map(SEVERITIES.map((s) => [s, zero()]));
  let days = 0;
  for (const i of issues) {
    if (i.firstSeenAt >= to) continue;
    const b = by.get(i.severity)!;
    const openAtStart = i.firstSeenAt < from && (!i.resolvedAt || i.resolvedAt >= from);
    const opened = i.firstSeenAt >= from;
    const resolved = Boolean(i.resolvedAt && i.resolvedAt >= from && i.resolvedAt < to);
    if (!openAtStart && !opened) continue;
    if (openAtStart) b.openAtStart++;
    if (opened) b.opened++;
    if (resolved) {
      b.resolved++;
      days += (i.resolvedAt!.getTime() - i.firstSeenAt.getTime()) / DAY;
    }
    if (!i.resolvedAt || i.resolvedAt >= to) b.openAtEnd++;
  }
  const rows = SEVERITIES.map((severity) => ({ severity, ...by.get(severity)! }));
  const sum = (k: keyof ReturnType<typeof zero>) => rows.reduce((a, r) => a + r[k], 0);
  const base = sum("openAtStart") + sum("opened");
  const resolved = sum("resolved");
  return {
    openAtStart: sum("openAtStart"),
    opened: sum("opened"),
    resolved,
    openAtEnd: sum("openAtEnd"),
    rate: base ? resolved / base : null,
    avgDays: resolved ? Math.round((days / resolved) * 10) / 10 : null,
    bySeverity: rows.filter((r) => r.openAtStart || r.opened || r.resolved || r.openAtEnd),
  };
}

// ───────────────────────────── Bölümler ─────────────────────────────

const diffCell = (cur: number, prev: number): Cell => ({ text: signed(cur - prev), dir: cur > prev ? "up" : cur < prev ? "down" : "flat", bold: true });

function perfTable(title: string, rows: PagePerf[], total: number, empty: string): DocSection["blocks"][number] {
  return {
    kind: "table",
    title: total > rows.length ? `${title} (ilk ${rows.length} / ${total})` : title,
    head: ["Sayfa", "Tıklama", "Önceki ay", "Fark", "Gösterim"],
    widths: [44, 13, 15, 13, 15],
    align: ["left", "right", "right", "right", "right"],
    rows: rows.map((r): Cell[] => [r.title ? `${r.title} · ${r.path}` : r.path, { text: fmtInt(r.clicks), bold: true }, fmtInt(r.prevClicks), diffCell(r.clicks, r.prevClicks), fmtInt(r.impressions)]),
    empty,
  };
}

export function pageGroupsSection(g: PageGroups | undefined): DocSection | null {
  if (!g) return null;
  const title = "Kategori ve ürün performansı";
  if (g.state !== "ok") return { title, blocks: [{ kind: "box", text: unavailableText(g, "Search Console") }] };
  return {
    title,
    note: "Search Console'a göre ayın en çok tıklanan kategori ve ürün sayfaları; önceki ay aynı sayfanın tıklaması.",
    blocks: [
      perfTable("Kategoriler", g.categories, g.categoryTotal, "Bu ay tıklama ya da gösterim alan kategori sayfası yok."),
      perfTable("Ürünler", g.products, g.productTotal, "Bu ay tıklama ya da gösterim alan ürün sayfası yok."),
    ],
  };
}

export function guideSection(g: GuideBlock | undefined): DocSection | null {
  if (!g) return null;
  const title = "Rehber katkısı";
  if (g.state !== "ok") return { title, blocks: [{ kind: "box", text: unavailableText(g, "Search Console") }] };
  return {
    title,
    note: "Rehber, rehber merkezi ve etiket sayfaları. Pay: tüm organik tıklamalar içinde.",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Rehber tıklaması", value: fmtInt(g.clicks), delta: change(g.clicks, g.prevClicks), sub: "önceki ay" },
          { label: "Tıklama payı", value: fmtPct(g.share, 0) },
          { label: "Tıklama alan rehber", value: fmtInt(g.withClicks), sub: `yayındaki ${fmtInt(g.live)} rehberden` },
          ...(g.ga4 ? [{ label: "Rehberden başlayan oturum", value: fmtInt(g.ga4.sessions), sub: `${fmtInt(g.ga4.keyEvents)} dönüşüm (GA4)` }] : []),
        ],
      },
      perfTable("En çok tıklanan rehberler", g.top, g.top.length, "Bu ay tıklama alan rehber yok."),
      {
        kind: "table",
        title: "Bu ay yayınlanan rehberler",
        head: ["Rehber", "Yayın", "Tıklama"],
        widths: [62, 20, 18],
        align: ["left", "left", "right"],
        rows: g.newGuides.map((n): Cell[] => [n.title ? `${n.title} · ${n.path}` : n.path, fmtDay(n.publishedAt), fmtInt(n.clicks)]),
        empty: "Bu ay yeni rehber yayınlanmadı.",
      },
    ],
  };
}

export function issueResolutionSection(r: IssueResolution | undefined): DocSection | null {
  if (!r) return null;
  return {
    title: "Teknik sorun çözülme oranı",
    note: "Site taramasının bulduğu sorunlar. Oran: ay içinde çözülen / (ay başında açık + ay içinde açılan). Yeniden açılan sorun tek kayıt sayılır.",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Çözülme oranı", value: fmtPct(r.rate, 0), sub: `${fmtInt(r.resolved)} / ${fmtInt(r.openAtStart + r.opened)} sorun` },
          { label: "Ay içinde açılan", value: fmtInt(r.opened) },
          { label: "Ay sonunda açık", value: fmtInt(r.openAtEnd), sub: `ay başında ${fmtInt(r.openAtStart)}` },
          { label: "Ortalama çözülme", value: r.avgDays === null ? "—" : `${r.avgDays.toLocaleString("tr-TR")} gün` },
        ],
      },
      {
        kind: "table",
        title: "Önem derecesine göre",
        head: ["Önem", "Ay başında açık", "Açılan", "Çözülen", "Ay sonunda açık"],
        widths: [24, 19, 19, 19, 19],
        align: ["left", "right", "right", "right", "right"],
        rows: r.bySeverity.map((s): Cell[] => [SEVERITY_TEXT[s.severity], fmtInt(s.openAtStart), fmtInt(s.opened), { text: fmtInt(s.resolved), bold: true }, fmtInt(s.openAtEnd)]),
        empty: "Bu ay izlenen teknik sorun yok.",
      },
    ],
  };
}
