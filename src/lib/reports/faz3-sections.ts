import type { Cell, DocSection } from "./doc";
import { fmtDay, fmtInt, fmtPct, signed } from "./format";

/**
 * Haftalık (v3) ve aylık (v2) rapora eklenen Faz 3 bölümleri: backlink ve AI görünürlüğü (saf modül).
 * Alanlar raporda isteğe bağlıdır; eski sürümlerde yoktur ve bölüm hiç çizilmez.
 */

type None = { state: "none"; note: string };
type Domain = { domain: string; rank: number | null };

/** Haftalık: son backlink çekimi ve önceki çekime göre fark; yeni ve kaybedilen referans alan adları. */
export type BacklinkWeek =
  | {
      state: "ok";
      at: string;
      prevAt: string | null;
      referringDomains: number | null;
      delta: number | null;
      rank: number | null;
      fresh: Domain[];
      freshTotal: number;
      lost: Domain[];
      lostTotal: number;
    }
  | None;

/** İki AI testi arasındaki önemli değişim (soru × model hücresinde anılma kazanıldı/kaybedildi). */
export type AiChange = { prompt: string; platform: string };
export type AiWeek =
  | {
      state: "ok";
      at: string;
      prevAt: string | null;
      platforms: { platform: string; answered: number; mentioned: number; prevMentioned: number | null }[];
      gained: AiChange[];
      lost: AiChange[];
    }
  | None;

/** Aylık: son 3 ayın referans alan adı kazanım/kaybı ve rakip karşılaştırması. */
export type BacklinkMonths =
  | {
      state: "ok";
      at: string;
      months: { month: string; newDomains: number; lostDomains: number }[];
      rows: { name: string; self: boolean; referringDomains: number | null; rank: number | null; net12: number }[];
    }
  | None;

/** Aylık: ay içindeki son AI testi, model başına pay ve rakiplerle anılma karşılaştırması. */
export type AiMonth =
  | {
      state: "ok";
      at: string;
      runs: number;
      platforms: { platform: string; answered: number; mentioned: number; cited: number }[];
      share: { name: string; self: boolean; total: number; cited: number }[];
    }
  | None;

const box = (title: string, text: string): DocSection => ({ title, blocks: [{ kind: "box", text }] });
const domainRows = (xs: Domain[]) => xs.map((d): Cell[] => [d.domain, d.rank == null ? "—" : fmtInt(d.rank)]);
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const monthText = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(0, 4)}`;

export function backlinkWeekSection(b: BacklinkWeek | undefined): DocSection | null {
  if (!b) return null;
  const title = "Backlink kazanımı ve kaybı";
  if (b.state !== "ok") return box(title, b.note);
  return {
    title,
    note: `Çekim ${fmtDay(b.at.slice(0, 10))}${b.prevAt ? ` · önceki çekim ${fmtDay(b.prevAt.slice(0, 10))}` : ""} · DataForSEO tarayıcısına göre; son 7 günde ilk/son görülen alan adları.`,
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Referans alan adı", value: b.referringDomains == null ? "—" : fmtInt(b.referringDomains), ...(b.delta != null ? { delta: { text: signed(b.delta), dir: b.delta > 0 ? ("up" as const) : b.delta < 0 ? ("down" as const) : ("flat" as const) }, sub: "önceki çekim" } : {}) },
          { label: "Yeni", value: fmtInt(b.freshTotal), sub: "son 7 gün" },
          { label: "Kaybedilen", value: fmtInt(b.lostTotal), sub: "son 7 gün" },
        ],
      },
      { kind: "table", title: "Yeni referans alan adları", head: ["Alan adı", "Rank"], widths: [75, 25], align: ["left", "right"], rows: domainRows(b.fresh), empty: "Son 7 günde yeni alan adı yok." },
      { kind: "table", title: "Kaybedilen referans alan adları", head: ["Alan adı", "Rank"], widths: [75, 25], align: ["left", "right"], rows: domainRows(b.lost), empty: "Son 7 günde kayıp yok." },
    ],
  };
}

export function aiWeekSection(a: AiWeek | undefined): DocSection | null {
  if (!a) return null;
  const title = "Yapay zekâ yanıtlarında görünürlük";
  if (a.state !== "ok") return box(title, a.note);
  const changes = [...a.lost.map((c): Cell[] => [{ text: "Anılmadı", dir: "down" }, c.platform, c.prompt]), ...a.gained.map((c): Cell[] => [{ text: "Anıldı", dir: "up" }, c.platform, c.prompt])];
  return {
    title,
    note: `Test ${fmtDay(a.at.slice(0, 10))}${a.prevAt ? ` · önceki test ${fmtDay(a.prevAt.slice(0, 10))}` : " · karşılaştırılacak önceki test yok"} · sabit soru setinde Bifire'nin anılması.`,
    blocks: [
      {
        kind: "table",
        head: ["Model", "Yanıt", "Anıldı", "Önceki test"],
        widths: [34, 18, 24, 24],
        align: ["left", "right", "right", "right"],
        rows: a.platforms.map((p): Cell[] => [p.platform, fmtInt(p.answered), `${fmtInt(p.mentioned)} (${p.answered ? fmtPct(p.mentioned / p.answered, 0) : "—"})`, p.prevMentioned == null ? "—" : fmtInt(p.prevMentioned)]),
      },
      ...(a.prevAt ? [{ kind: "table" as const, title: "Önemli değişimler", head: ["Durum", "Model", "Soru"], widths: [18, 18, 64], align: ["left" as const, "left" as const, "left" as const], rows: changes.slice(0, 12), empty: "Anılma durumu değişen soru yok." }] : []),
    ],
  };
}

export function backlinkMonthsSection(b: BacklinkMonths | undefined): DocSection | null {
  if (!b) return null;
  const title = "Backlink eğilimi (3 ay)";
  if (b.state !== "ok") return box(title, b.note);
  return {
    title,
    note: `Son çekim ${fmtDay(b.at.slice(0, 10))} · DataForSEO haftalık serisinden aya toplanır · 12 hafta net = yeni − kaybedilen referans alan adı.`,
    blocks: [
      {
        kind: "table",
        head: ["Ay", "Yeni alan adı", "Kaybedilen", "Net"],
        widths: [34, 22, 22, 22],
        align: ["left", "right", "right", "right"],
        rows: b.months.map((m): Cell[] => {
          const net = m.newDomains - m.lostDomains;
          return [monthText(m.month), fmtInt(m.newDomains), fmtInt(m.lostDomains), { text: signed(net), dir: net > 0 ? "up" : net < 0 ? "down" : "flat" }];
        }),
        empty: "Seri verisi yok.",
      },
      {
        kind: "table",
        title: "Rakiplerle karşılaştırma",
        head: ["Site", "Ref. alan adı", "Rank", "12 hf net"],
        widths: [40, 22, 16, 22],
        align: ["left", "right", "right", "right"],
        rows: b.rows.map((r): Cell[] => [{ text: r.name, bold: r.self }, r.referringDomains == null ? "—" : fmtInt(r.referringDomains), r.rank == null ? "—" : fmtInt(r.rank), signed(r.net12)]),
      },
    ],
  };
}

export function aiMonthSection(a: AiMonth | undefined): DocSection | null {
  if (!a) return null;
  const title = "Yapay zekâ görünürlüğü";
  if (a.state !== "ok") return box(title, a.note);
  return {
    title,
    note: `Ayın son testi ${fmtDay(a.at.slice(0, 10))} · bu ay ${fmtInt(a.runs)} test · sabit soru setinde; tüm kullanıcılar için görünürlük oranı değildir.`,
    blocks: [
      {
        kind: "table",
        title: "Model bazında Bifire",
        head: ["Model", "Yanıt", "Anıldı", "Kaynak gösterildi"],
        widths: [34, 20, 24, 22],
        align: ["left", "right", "right", "right"],
        rows: a.platforms.map((p): Cell[] => [p.platform, fmtInt(p.answered), `${fmtInt(p.mentioned)} (${p.answered ? fmtPct(p.mentioned / p.answered, 0) : "—"})`, fmtInt(p.cited)]),
      },
      {
        kind: "table",
        title: "Rakiplerle anılma",
        head: ["Site", "Anıldığı yanıt", "Kaynak gösterildi"],
        widths: [50, 25, 25],
        align: ["left", "right", "right"],
        rows: a.share.map((s): Cell[] => [{ text: s.name, bold: s.self }, fmtInt(s.total), fmtInt(s.cited)]),
        empty: "Hiçbir site anılmadı.",
      },
    ],
  };
}

/** Haftalık seriyi (pazartesi tarihli satırlar) son `n` takvim ayına toplar, eskiden yeniye. */
export function monthTotals(series: { date: string; newDomains: number; lostDomains: number }[], lastMonth: string, n = 3) {
  const keys: string[] = [];
  let y = Number(lastMonth.slice(0, 4));
  let m = Number(lastMonth.slice(5, 7));
  for (let i = 0; i < n; i++) {
    keys.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m--;
    if (m === 0) {
      m = 12;
      y--;
    }
  }
  return keys.map((month) => {
    const rows = series.filter((s) => s.date.slice(0, 7) === month);
    return { month, newDomains: rows.reduce((a, r) => a + r.newDomains, 0), lostDomains: rows.reduce((a, r) => a + r.lostDomains, 0) };
  });
}

/** İki testteki soru × model hücrelerini karşılaştırır: yalnız iki testte de yanıtlanmış hücreler. */
export function aiChanges(cur: { key: string; prompt: string; platform: string; mentioned: boolean }[], prev: { key: string; mentioned: boolean }[]) {
  const before = new Map(prev.map((p) => [p.key, p.mentioned]));
  const gained: AiChange[] = [];
  const lost: AiChange[] = [];
  for (const c of cur) {
    const was = before.get(c.key);
    if (was === undefined || was === c.mentioned) continue;
    (c.mentioned ? gained : lost).push({ prompt: c.prompt, platform: c.platform });
  }
  return { gained, lost };
}
