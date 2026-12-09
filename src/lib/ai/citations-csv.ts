import { parseCsv } from "@/lib/site/plan-csv";

/**
 * Bing Webmaster Tools › AI Performance dışa aktarımı okuyucu (saf modül).
 * Bing'in dışa aktarım sütun adları belgelenmediği için başlıklar esnek eşlenir; bulunamazsa kullanıcı sütun adını yazar.
 * Üç görünüm:
 *   DAILY   — grafik ("Download"): tarih + alıntı sayısı (isteğe bağlı sayfa/sorgu)
 *   QUERIES — "Download all", Grounding Queries listesi: sorgu + alıntı (seçilen dönemin toplamı)
 *   PAGES   — "Download all", Pages listesi: sayfa + alıntı (seçilen dönemin toplamı)
 * Rapor Bing'in örneklemidir; toplamlar birbirini tutmayabilir.
 */

export type CitationView = "DAILY" | "QUERIES" | "PAGES";
export type CitationField = "date" | "query" | "url" | "citations" | "citedPages";
export type Mapping = Partial<Record<CitationField, string>>;

export type CitationRow = {
  line: number;
  key: string;
  date: Date | null;
  query: string | null;
  url: string | null;
  citations: number | null;
  citedPages: number | null;
  extra: Record<string, string>;
};

export type CitationParse =
  | { ok: true; view: CitationView; columns: string[]; mapping: Mapping; rows: CitationRow[]; invalid: { line: number; message: string }[]; duplicatesInFile: number }
  | { ok: false; columns: string[]; message: string };

export const MAX_ROWS = 20_000;

export const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Katlanmış başlık → alan. Sıra önemlidir: ilk eşleşen alır. */
const ALIASES: Record<CitationField, string[]> = {
  date: ["date", "day", "tarih", "gun"],
  query: ["grounding query", "grounding queries", "query", "queries", "sorgu", "sorgular", "topraklama sorgusu"],
  url: ["page", "pages", "page url", "url", "cited page", "cited url", "sourcepageurl", "source page url", "sayfa", "sayfalar", "adres"],
  citations: ["citations", "total citations", "citation count", "citation", "last citations", "alintilar", "alinti", "alinti sayisi"],
  citedPages: ["cited pages", "alinti yapilan sayfalar", "alintilanan sayfalar"],
};

export function detectMapping(columns: string[], overrides: Mapping = {}): { mapping: Mapping; missing: string[] } {
  const folded = columns.map(fold);
  const mapping: Mapping = {};
  const missing: string[] = [];
  const used = new Set<number>();
  for (const field of Object.keys(ALIASES) as CitationField[]) {
    const want = overrides[field]?.trim();
    if (want) {
      const i = folded.indexOf(fold(want));
      if (i < 0) missing.push(want);
      else {
        mapping[field] = columns[i];
        used.add(i);
      }
      continue;
    }
    for (const a of ALIASES[field]) {
      const i = folded.findIndex((f, idx) => f === a && !used.has(idx));
      if (i >= 0) {
        mapping[field] = columns[i];
        used.add(i);
        break;
      }
    }
  }
  return { mapping, missing };
}

/** "1,234" / "1.234" / "1 234" / "12" / "%5" → sayı; boş → null; geçersiz → NaN. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "").replace(/%/g, "");
  if (!s || s === "-" || s === "—") return null;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
}

/** 2026-11-30, 2026-11-30T00:00:00, 11/30/2026 (ABD), 30.11.2026 → UTC gün. Geçersizse null. */
export function parseDay(raw: string): Date | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/.exec(s))) {
    const a = Number(r[1]);
    const b = Number(r[2]);
    // Bing ABD biçimi (ay/gün); ilk sayı 12'den büyükse gün/ay.
    [m, d] = a > 12 ? [b, a] : [a, b];
    y = Number(r[3]);
  } else if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s.*)?$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function viewFor(mapping: Mapping): CitationView | null {
  if (mapping.date) return "DAILY";
  if (mapping.query) return "QUERIES";
  if (mapping.url) return "PAGES";
  return null;
}

export const VIEW_LABEL: Record<CitationView, string> = { DAILY: "Günlük grafik", QUERIES: "Sorgu listesi (grounding queries)", PAGES: "Sayfa listesi" };

/**
 * Dosyayı okur. `period` sorgu/sayfa listelerinde zorunludur (liste o dönemin toplamıdır; tekil anahtarın parçası).
 * Tekil anahtar: günlük → tarih (+sayfa +sorgu); sorgu → dönem + sorgu; sayfa → dönem + adres.
 */
export function parseCitationCsv(text: string, opts: { overrides?: Mapping; period?: { start: Date; end: Date } | null } = {}): CitationParse {
  const table = parseCsv(text);
  if (table.length === 0) return { ok: false, columns: [], message: "Dosya boş." };
  const columns = table[0].map((c) => c.trim());
  const { mapping, missing } = detectMapping(columns, opts.overrides);
  if (missing.length) return { ok: false, columns, message: `Dosyada şu sütun yok: ${missing.join(", ")}.` };
  const view = viewFor(mapping);
  if (!view) return { ok: false, columns, message: "Tarih, sorgu ya da sayfa sütunu bulunamadı. Aşağıdan sütun adlarını elle yazın." };
  if (!mapping.citations) return { ok: false, columns, message: "Alıntı (citations) sütunu bulunamadı. Aşağıdan sütun adını elle yazın." };
  if (view !== "DAILY" && !opts.period) return { ok: false, columns, message: "Sorgu ve sayfa listeleri seçilen dönemin toplamıdır: Bing'de seçtiğiniz başlangıç ve bitiş tarihini girin." };
  if (table.length - 1 > MAX_ROWS) return { ok: false, columns, message: `Dosyada ${table.length - 1} satır var; en fazla ${MAX_ROWS}.` };

  const idx = (f: CitationField) => (mapping[f] ? columns.indexOf(mapping[f] as string) : -1);
  const [iDate, iQuery, iUrl, iCit, iPages] = (["date", "query", "url", "citations", "citedPages"] as CitationField[]).map(idx);
  const mapped = new Set([iDate, iQuery, iUrl, iCit, iPages].filter((i) => i >= 0));
  const periodKey = opts.period ? `${ymd(opts.period.start)}~${ymd(opts.period.end)}` : "";

  const rows: CitationRow[] = [];
  const invalid: { line: number; message: string }[] = [];
  const seen = new Set<string>();
  let duplicatesInFile = 0;
  for (let n = 1; n < table.length; n++) {
    const cells = table[n];
    const line = n + 1;
    const cell = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const date = iDate >= 0 ? parseDay(cell(iDate)) : null;
    const query = cell(iQuery) || null;
    const url = cell(iUrl) || null;
    const citations = parseNumber(cell(iCit));
    const citedPages = iPages >= 0 ? parseNumber(cell(iPages)) : null;
    if (view === "DAILY" && !date) {
      invalid.push({ line, message: `Tarih okunamadı: "${cell(iDate).slice(0, 40)}"` });
      continue;
    }
    if (view === "QUERIES" && !query) {
      invalid.push({ line, message: "Sorgu boş." });
      continue;
    }
    if (view === "PAGES" && !url) {
      invalid.push({ line, message: "Sayfa adresi boş." });
      continue;
    }
    if (citations === null || Number.isNaN(citations) || citations < 0 || (citedPages !== null && (Number.isNaN(citedPages) || citedPages < 0))) {
      invalid.push({ line, message: `Alıntı sayısı okunamadı: "${cell(iCit).slice(0, 40)}"` });
      continue;
    }
    const key =
      view === "DAILY" ? [ymd(date as Date), url ?? "", query ?? ""].join("|") : view === "QUERIES" ? `${periodKey}|${fold(query as string)}` : `${periodKey}|${(url as string).replace(/\/+$/, "").toLowerCase()}`;
    if (seen.has(key)) {
      duplicatesInFile++;
      continue;
    }
    seen.add(key);
    const extra: Record<string, string> = {};
    columns.forEach((c, i) => {
      if (!mapped.has(i) && c && (cells[i] ?? "").trim()) extra[c] = (cells[i] ?? "").trim().slice(0, 500);
    });
    rows.push({ line, key, date, query: query?.slice(0, 500) ?? null, url: url?.slice(0, 1000) ?? null, citations: Math.round(citations), citedPages: citedPages === null ? null : Math.round(citedPages), extra });
  }
  return { ok: true, view, columns, mapping, rows, invalid, duplicatesInFile };
}
