import type { Cell, DocSection } from "./doc";
import { fmtDay, fmtInt } from "./format";

/**
 * Aylık rapor (v4) ve genel analize (v3) eklenen Faz 4 bölümü: CRM'e düşen talepler (saf modül).
 * Yalnız sayılar; teklif, aşama ya da tutar yoktur. Alan isteğe bağlıdır; eski sürümlerde bölüm çizilmez.
 */
export type LeadsBlock =
  | {
      state: "ok";
      syncedAt: string;
      /** Tüm kanallardan talep (site formları + WhatsApp + Instagram + telefon…). */
      all: number;
      /** Yalnız sitedeki formlardan gelenler. */
      website: number;
      sources: { label: string; website: boolean; count: number }[];
      /** Sayfa türüne göre siteden gelen talep; `clicks` aynı dönemde o türün organik tıklaması (Search Console). */
      byType: { type: string; leads: number; clicks: number | null }[];
      topPages: { path: string; title: string | null; type: string | null; leads: number }[];
    }
  | { state: "none"; note: string };

const pct = (v: number | null) => (v == null ? "—" : v.toLocaleString("tr-TR", { maximumFractionDigits: 1 }));

/** Aylık rapor: talepler ve sayfa türüne göre dönüşüm. */
export function leadsSection(l: LeadsBlock | undefined, period = "Bu ay"): DocSection | null {
  if (!l) return null;
  const title = "Talepler (CRM)";
  if (l.state !== "ok") return { title, blocks: [{ kind: "box", text: l.note }] };
  const totalClicks = l.byType.reduce((a, t) => a + (t.clicks ?? 0), 0);
  return {
    title,
    note: `Kaynak: Bifire CRM (yalnız sayılar; mükerrer ve elenen talepler hariç) · son çekim ${fmtDay(l.syncedAt.slice(0, 10))}. "100 tıklama başına" yaklaşıktır: talep yalnız organikten değil, tüm trafik kanallarından gelir.`,
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: `${period} siteden talep`, value: fmtInt(l.website), sub: "site formları" },
          { label: "Tüm kanallar", value: fmtInt(l.all), sub: l.all ? `%${Math.round((l.website / l.all) * 100)} siteden` : undefined },
          { label: "100 organik tıklama başına", value: pct(totalClicks ? (l.website / totalClicks) * 100 : null), sub: totalClicks ? `${fmtInt(totalClicks)} tıklama` : "Search Console verisi yok" },
        ],
      },
      {
        kind: "table",
        head: ["Sayfa türü", "Talep", "Organik tıklama", "100 tıklama başına"],
        widths: [40, 20, 20, 20],
        align: ["left", "right", "right", "right"],
        rows: l.byType.map((t): Cell[] => [t.type, fmtInt(t.leads), t.clicks == null ? "—" : fmtInt(t.clicks), t.clicks ? pct((t.leads / t.clicks) * 100) : "—"]),
        empty: "Bu dönemde siteden talep yok.",
      },
      ...(l.sources.length
        ? [{ kind: "text" as const, text: `Kanallar: ${l.sources.map((s) => `${s.label} ${fmtInt(s.count)}`).join(" · ")}`, muted: true }]
        : []),
    ],
  };
}

/** Genel analiz: talep getiren sayfalar. */
export function leadPagesSection(l: LeadsBlock | undefined): DocSection | null {
  if (!l) return null;
  const title = "Talep getiren sayfalar";
  if (l.state !== "ok") return { title, blocks: [{ kind: "box", text: l.note }] };
  return {
    title,
    note: `Son 30 gün · Bifire CRM'e sitedeki formlardan düşen talepler, formun gönderildiği sayfaya göre. Tüm kanallarda ${fmtInt(l.all)}, siteden ${fmtInt(l.website)} talep.`,
    blocks: [
      {
        kind: "table",
        head: ["Sayfa", "Tür", "Talep"],
        widths: [60, 25, 15],
        align: ["left", "left", "right"],
        rows: l.topPages.map((p): Cell[] => [p.title ? `${p.title} (${p.path})` : p.path, p.type ?? "envanterde yok", fmtInt(p.leads)]),
        empty: "Son 30 günde sayfası bilinen site talebi yok.",
      },
    ],
  };
}
