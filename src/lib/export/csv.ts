/**
 * Excel'de doğrudan açılan CSV: UTF-8 BOM, noktalı virgül ayırıcı, CRLF. Saf modül.
 * Formül enjeksiyonuna karşı =, +, -, @, sekme ve satır başıyla başlayan hücrelerin önüne ' eklenir.
 */

export type CsvValue = string | number | null | undefined | Date;

export function csvCell(v: CsvValue) {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvLine = (cells: CsvValue[]) => cells.map(csvCell).join(";");

export function csvText(head: string[], rows: CsvValue[][]) {
  return "﻿" + [csvLine(head), ...rows.map(csvLine)].join("\r\n");
}

/** İndirme yanıtı. `name` uzantısız dosya adı; tarih eklenir. */
export function csvResponse(name: string, body: string) {
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
