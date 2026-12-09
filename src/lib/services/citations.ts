import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseCitationCsv, type CitationRow, type CitationView, type Mapping } from "@/lib/ai/citations-csv";

/**
 * Bing AI Performance içe aktarımı. Aynı dosya tekrar yüklenirse satırlar çoğalmaz:
 * tekil anahtar aynıysa ve değerler aynıysa "tekrar", değerler değiştiyse "güncellendi" sayılır.
 */
export const CITATION_SOURCE = "BING_AI";
/** Sunucu eylemi gövde sınırı 1 MB (Next varsayılanı); dosya bunun altında kalmalı. */
export const MAX_FILE_BYTES = 950_000;

const same = (a: { citations: number | null; citedPages: number | null; extra: Prisma.JsonValue }, b: CitationRow) =>
  a.citations === b.citations && a.citedPages === b.citedPages && JSON.stringify(a.extra ?? {}) === JSON.stringify(b.extra);

export type ImportResult =
  | { ok: true; importId: string; view: CitationView; added: number; updated: number; duplicates: number; invalid: number; invalidSample: { line: number; message: string }[]; mapping: Mapping }
  | { ok: false; message: string; columns: string[] };

export async function importCitations(
  projectId: string,
  input: { fileName: string; text: string; overrides?: Mapping; period?: { start: Date; end: Date } | null; actorId: string | null },
): Promise<ImportResult> {
  const parsed = parseCitationCsv(input.text, { overrides: input.overrides, period: input.period });
  if (!parsed.ok) return { ok: false, message: parsed.message, columns: parsed.columns };
  const { view, rows } = parsed;

  const existing = new Map<string, { id: string; citations: number | null; citedPages: number | null; extra: Prisma.JsonValue }>();
  for (let i = 0; i < rows.length; i += 1000) {
    const keys = rows.slice(i, i + 1000).map((r) => r.key);
    const found = await prisma.aiCitationRow.findMany({ where: { projectId, source: CITATION_SOURCE, view, key: { in: keys } }, select: { id: true, key: true, citations: true, citedPages: true, extra: true } });
    for (const f of found) existing.set(f.key, f);
  }
  const fresh = rows.filter((r) => !existing.has(r.key));
  const changed = rows.filter((r) => existing.has(r.key) && !same(existing.get(r.key)!, r));
  const duplicates = rows.length - fresh.length - changed.length + parsed.duplicatesInFile;
  const period = view === "DAILY" ? null : (input.period ?? null);
  const dates = rows.map((r) => r.date).filter((d): d is Date => d !== null);
  const periodStart = period?.start ?? (dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null);
  const periodEnd = period?.end ?? (dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null);

  const imp = await prisma.aiCitationImport.create({
    data: {
      projectId,
      source: CITATION_SOURCE,
      view,
      fileName: input.fileName.slice(0, 200),
      columns: parsed.columns.slice(0, 50),
      mapping: parsed.mapping as Prisma.InputJsonValue,
      periodStart,
      periodEnd,
      rowCount: rows.length + parsed.invalid.length + parsed.duplicatesInFile,
      added: fresh.length,
      updated: changed.length,
      duplicates,
      invalid: parsed.invalid.length,
      createdById: input.actorId,
    },
  });
  const data = (r: CitationRow) => ({
    date: r.date,
    periodStart: period?.start ?? null,
    periodEnd: period?.end ?? null,
    query: r.query,
    url: r.url,
    citations: r.citations,
    citedPages: r.citedPages,
    extra: r.extra as Prisma.InputJsonValue,
    importId: imp.id,
  });
  for (let i = 0; i < fresh.length; i += 2000) {
    await prisma.aiCitationRow.createMany({ data: fresh.slice(i, i + 2000).map((r) => ({ projectId, source: CITATION_SOURCE, view, key: r.key, ...data(r) })), skipDuplicates: true });
  }
  for (let i = 0; i < changed.length; i += 200) {
    await prisma.$transaction(changed.slice(i, i + 200).map((r) => prisma.aiCitationRow.update({ where: { id: existing.get(r.key)!.id }, data: data(r) })));
  }
  return { ok: true, importId: imp.id, view, added: fresh.length, updated: changed.length, duplicates, invalid: parsed.invalid.length, invalidSample: parsed.invalid.slice(0, 10), mapping: parsed.mapping };
}

/** İçe aktarımı ve yalnız onun eklediği/son güncellediği satırları siler. */
export async function deleteImport(projectId: string, importId: string) {
  const imp = await prisma.aiCitationImport.findFirst({ where: { id: importId, projectId }, select: { id: true } });
  if (!imp) return false;
  await prisma.aiCitationImport.delete({ where: { id: imp.id } });
  return true;
}

const DAY = 86_400_000;

/** Ekran için: son içe aktarımlar, günlük seri (son 6 ay), en güncel dönemin sorgu ve sayfa listeleri. */
export async function citationOverview(projectId: string, now = new Date()) {
  const base = { projectId, source: CITATION_SOURCE };
  const [imports, daily, lastQ, lastP] = await Promise.all([
    prisma.aiCitationImport.findMany({ where: base, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.aiCitationRow.findMany({ where: { ...base, view: "DAILY", date: { gte: new Date(now.getTime() - 183 * DAY) } }, select: { date: true, citations: true, url: true, query: true } }),
    prisma.aiCitationRow.findFirst({ where: { ...base, view: "QUERIES" }, orderBy: [{ periodEnd: "desc" }, { periodStart: "asc" }], select: { periodStart: true, periodEnd: true } }),
    prisma.aiCitationRow.findFirst({ where: { ...base, view: "PAGES" }, orderBy: [{ periodEnd: "desc" }, { periodStart: "asc" }], select: { periodStart: true, periodEnd: true } }),
  ]);
  const list = (view: "QUERIES" | "PAGES", p: typeof lastQ) =>
    p ? prisma.aiCitationRow.findMany({ where: { ...base, view, periodStart: p.periodStart, periodEnd: p.periodEnd }, orderBy: [{ citations: "desc" }], take: 100 }) : Promise.resolve([]);
  const [queries, pages] = await Promise.all([list("QUERIES", lastQ), list("PAGES", lastP)]);

  // Günlük: yalnız site toplamı satırları (sayfa/sorgu süzgeçsiz) seriye girer; süzgeçli dışa aktarımlar ayrı sayılır.
  const byDay = new Map<string, number>();
  for (const r of daily) if (r.date && !r.url && !r.query) byDay.set(r.date.toISOString().slice(0, 10), (byDay.get(r.date.toISOString().slice(0, 10)) ?? 0) + (r.citations ?? 0));
  const series = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, citations]) => ({ date, citations }));
  const weeks = weeklyTotals(series);
  return { imports, series, weeks, queries, queriesPeriod: lastQ, pages, pagesPeriod: lastP, filteredDaily: daily.filter((r) => r.url || r.query).length };
}

/** Günlük seriyi pazartesi başlangıçlı haftalara toplar (en yeni önce). */
export function weeklyTotals(series: { date: string; citations: number }[]) {
  const m = new Map<string, { weekStart: string; citations: number; days: number }>();
  for (const s of series) {
    const d = new Date(`${s.date}T00:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
    const w = m.get(monday) ?? { weekStart: monday, citations: 0, days: 0 };
    w.citations += s.citations;
    w.days++;
    m.set(monday, w);
  }
  return [...m.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart));
}
