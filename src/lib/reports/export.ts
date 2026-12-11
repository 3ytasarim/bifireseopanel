import { conversionKpi } from "./conversion";
import { cellText, type Cell, type DocSection } from "./doc";
import { change, FIELD_TEXT, fmtDay, fmtInt, fmtPct, fmtPos, fmtRange, fmtStamp, SEVERITY_TEXT, STRATEGY_TEXT, unavailableText } from "./format";
import type { Mover, WeeklyReport } from "./weekly";
import { weeklyExtraSections } from "./weekly-sections";
import { csvLine } from "@/lib/export/csv";
import type { XlsxSheet, XlsxValue } from "@/lib/export/xlsx";

/**
 * Raporların Excel/CSV dışa aktarımı (saf). Kaynak, raporun çizildiği bölüm tarifidir (DocSection): göstergeler
 * "Özet" sayfasına, öneriler "Öneriler" sayfasına, her tablo kendi sayfasına yazılır. Biçimli Türkçe sayılar
 * Excel'de sayı olur ("1.234" → 1234, "%12,5" → 0,125).
 */

// ───────────────────────────── Haftalık gövde ─────────────────────────────

const moverRows = (xs: Mover[]): Cell[][] => xs.map((m) => [m.key, fmtInt(m.clicks), fmtInt(m.prevClicks), fmtInt(m.delta), fmtInt(m.impressions)]);
const moverTable = (title: string, xs: Mover[], what: string): DocSection["blocks"][number] => ({
  kind: "table",
  title,
  head: [what, "Tıklama", "Önceki", "Fark", "Gösterim"],
  widths: [52, 12, 12, 12, 12],
  rows: moverRows(xs),
  empty: "Yok.",
});

/** Haftalık raporun e-posta/PDF'te özel çizilen gövdesinin bölüm tarifi (yalnız dışa aktarım için). */
export function weeklyCoreSections(r: WeeklyReport): DocSection[] {
  const out: DocSection[] = [{ title: "Önerilen işler", blocks: [{ kind: "actions", items: r.actions, empty: "Öne çıkan bir iş yok." }] }];
  const gTitle = "Google arama performansı";
  if (r.gsc.state === "ok") {
    const g = r.gsc;
    out.push({
      title: gTitle,
      note: `${fmtRange(g.range)} · karşılaştırma ${fmtRange(g.prevRange)}`,
      blocks: [
        {
          kind: "kpis",
          items: [
            { label: "Tıklama", value: fmtInt(g.cur.clicks), delta: change(g.cur.clicks, g.prev.clicks), sub: `4 hafta ort. ${fmtInt(g.avg4.clicks)}` },
            { label: "Gösterim", value: fmtInt(g.cur.impressions), delta: change(g.cur.impressions, g.prev.impressions), sub: `4 hafta ort. ${fmtInt(g.avg4.impressions)}` },
            { label: "CTR", value: fmtPct(g.cur.ctr), sub: `önceki ${fmtPct(g.prev.ctr)}` },
            { label: "Ortalama konum", value: fmtPos(g.cur.position), sub: `önceki ${fmtPos(g.prev.position)}` },
          ],
        },
        moverTable("Yükselen sayfalar", g.pageWinners, "Sayfa"),
        moverTable("Düşen sayfalar", g.pageLosers, "Sayfa"),
        ...(g.queries ? [moverTable("Yükselen sorgular", g.queries.winners, "Sorgu"), moverTable("Düşen sorgular", g.queries.losers, "Sorgu")] : []),
        {
          kind: "table",
          title: "Sayfa türü katkısı",
          head: ["Tür", "Tıklama", "Önceki", "Pay"],
          widths: [40, 20, 20, 20],
          rows: g.byType.map((t) => [t.group, fmtInt(t.clicks), fmtInt(t.prevClicks), fmtPct(t.share, 0)]),
        },
      ],
    });
  } else out.push({ title: gTitle, blocks: [{ kind: "box", text: unavailableText(r.gsc, "Search Console") }] });

  const aTitle = "Organik ziyaret ve dönüşüm (GA4)";
  if (r.ga4.state === "ok") {
    const a = r.ga4;
    const conv = conversionKpi(a);
    out.push({
      title: aTitle,
      note: fmtRange(a.range),
      blocks: [
        {
          kind: "kpis",
          items: [
            { label: "Organik oturum", value: fmtInt(a.sessions), delta: change(a.sessions, a.prevSessions), sub: `etkileşimli ${fmtInt(a.engaged)}` },
            { label: conv.label, value: fmtInt(conv.value), delta: change(conv.value, conv.prev) },
          ],
        },
        { kind: "table", title: "Dönüşüm olayları", head: ["Olay", "Sayı"], widths: [70, 30], rows: a.events.map((e) => [e.name, fmtInt(e.count)]), empty: "Temel etkinlik olarak işaretli olay yok." },
      ],
    });
  } else out.push({ title: aTitle, blocks: [{ kind: "box", text: unavailableText(r.ga4, "GA4") }] });

  if (r.index)
    out.push({
      title: "İndeks durumu",
      blocks: [{ kind: "kpis", items: [{ label: "Denetlenen", value: fmtInt(r.index.inspected), sub: `${fmtInt(r.index.published)} yayındaki sayfadan` }, { label: "İndekste", value: fmtInt(r.index.indexed) }, { label: "İndekste değil", value: fmtInt(r.index.notIndexed) }] }],
    });

  const c = r.content;
  out.push({
    title: "İçerik",
    blocks: [
      { kind: "table", title: "Bu hafta yayına girenler", head: ["Sayfa", "Başlık"], widths: [50, 50], rows: c.published.map((p) => [p.path, p.title ?? "—"]), empty: "Yok." },
      { kind: "table", title: "Takvimde gecikenler", head: ["No", "Başlık", "Plan", "Durum"], widths: [10, 50, 20, 20], rows: c.overdue.map((o) => [String(o.no), o.title, o.plannedDate ? fmtDay(o.plannedDate) : "—", o.stage]), empty: "Yok." },
    ],
  });

  const iss = r.issues;
  const issueRows = (xs: typeof iss.opened): Cell[][] => xs.map((x) => [x.label, SEVERITY_TEXT[x.severity], fmtInt(x.count)]);
  out.push({
    title: "Teknik sağlık",
    note: iss.lastCrawl ? `Son tam tarama: ${fmtStamp(iss.lastCrawl)}` : "Henüz tam tarama yapılmadı.",
    blocks: [
      { kind: "kpis", items: (["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((s) => ({ label: `Açık ${SEVERITY_TEXT[s].toLocaleLowerCase("tr")}`, value: fmtInt(iss.open[s]) })) },
      { kind: "table", title: "Yeni çıkan sorunlar", head: ["Sorun", "Önem", "Sayfa"], widths: [60, 20, 20], rows: issueRows(iss.opened), empty: "Yok." },
      { kind: "table", title: "Düzelen sorunlar", head: ["Sorun", "Önem", "Sayfa"], widths: [60, 20, 20], rows: issueRows(iss.resolved), empty: "Yok." },
      { kind: "table", title: "Açık kritik uyarılar", head: ["Uyarı", "Önem", "Açıldı"], widths: [60, 20, 20], rows: r.alerts.map((a) => [a.title, SEVERITY_TEXT[a.severity], fmtStamp(a.openedAt)]), empty: "Açık uyarı yok." },
    ],
  });

  const pTitle = "Sayfa hızı (PageSpeed)";
  if (r.psi.state === "ok")
    out.push({
      title: pTitle,
      blocks: [
        {
          kind: "table",
          head: ["Sayfa", "Cihaz", "Skor", "Gerçek kullanıcı", "Ölçüm"],
          widths: [40, 15, 10, 15, 20],
          rows: r.psi.rows.map((p) => [p.path, STRATEGY_TEXT[p.strategy] ?? p.strategy, p.performance === null ? "—" : String(p.performance), p.fieldCategory ? (FIELD_TEXT[p.fieldCategory] ?? p.fieldCategory) : "veri yok", fmtStamp(p.measuredAt)]),
        },
      ],
    });
  else out.push({ title: pTitle, blocks: [{ kind: "box", text: unavailableText(r.psi, "PageSpeed", "PageSpeed API anahtarı henüz girilmedi.", "Ölçüm yok.") }] });

  return [...out, ...weeklyExtraSections(r)];
}

// ───────────────────────────── Bölüm → tablo ─────────────────────────────

const NUM = /^[+−-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
const PCT = /^[+−-]?%(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;

/** Biçimli metni Excel değerine çevirir; sayıya benzemeyen her şey metin kalır. */
export function excelValue(text: string): XlsxValue {
  const t = text.trim();
  const sign = t.startsWith("−") || t.startsWith("-") ? -1 : 1;
  const plain = (s: string) => Number(s.replace(/^[+−-]/, "").replace(/\./g, "").replace(",", "."));
  if (NUM.test(t)) return sign * plain(t);
  if (PCT.test(t)) return { pct: (sign * plain(t.replace("%", ""))) / 100 };
  return text;
}

/** name: tam ad (CSV'de tablo başlığı); sheet: Excel sayfa adı (31 karakter sınırı yüzünden kısa olan tablo başlığı). */
export type ExportTable = { name: string; sheet: string; head: string[]; rows: string[][] };

/** Bölüm tariflerinden tablolar: Özet (göstergeler + durum kutuları), Öneriler ve her tablo ayrı. */
export function sectionsToTables(sections: DocSection[]): ExportTable[] {
  const summary: string[][] = [];
  const actions: string[][] = [];
  const tables: ExportTable[] = [];
  for (const s of sections)
    for (const b of s.blocks) {
      if (b.kind === "kpis") for (const k of b.items) summary.push([s.title, k.label, k.value, k.delta?.text ?? "", k.sub ?? ""]);
      else if (b.kind === "box" || b.kind === "text") summary.push([s.title, "Not", b.text, "", ""]);
      else if (b.kind === "actions") for (const a of b.items) actions.push([a.title, a.why, a.items.join(" · ")]);
      else if (b.kind === "table") tables.push({ name: b.title ? `${s.title} – ${b.title}` : s.title, sheet: b.title ?? s.title, head: b.head, rows: b.rows.map((r) => r.map(cellText)) });
    }
  return [
    ...(summary.length ? [{ name: "Özet", sheet: "Özet", head: ["Bölüm", "Gösterge", "Değer", "Değişim", "Not"], rows: summary }] : []),
    ...(actions.length ? [{ name: "Öneriler", sheet: "Öneriler", head: ["İş", "Neden", "Ayrıntı"], rows: actions }] : []),
    ...tables,
  ];
}

export function tablesToSheets(tables: ExportTable[]): XlsxSheet[] {
  return tables.map((t) => ({ name: t.sheet, head: t.head, rows: t.rows.map((r) => r.map(excelValue)) }));
}

/** Tüm tablolar tek CSV'de art arda: tablo adı satırı, başlık, satırlar, boş satır. */
export function tablesToCsv(tables: ExportTable[]) {
  const lines: string[] = [];
  for (const t of tables) lines.push(csvLine([t.name]), csvLine(t.head), ...t.rows.map(csvLine), "");
  return "﻿" + lines.join("\r\n");
}
