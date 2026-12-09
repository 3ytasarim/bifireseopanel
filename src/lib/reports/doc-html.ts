import type { Block, Cell, DocSection } from "./doc";
import { C, dirColor, esc, kpi, section, table, unavailable } from "./weekly-email";

/** Belge bölümlerini e-posta uyumlu HTML'e çizer (tablo tabanlı, satır içi stil). Saf modül. */

function cellHtml(c: Cell) {
  if (typeof c === "string") return esc(c);
  const color = c.dir ? dirColor(c.dir) : c.muted ? C.muted : C.fg;
  return `<span style="color:${color};${c.bold ? "font-weight:700;" : ""}">${esc(c.text)}</span>`;
}

function blockHtml(b: Block): string {
  switch (b.kind) {
    case "kpis": {
      const cells = b.items.map((i) => kpi(i.label, i.value, i.delta ?? { text: "", dir: "flat" }, i.sub ?? ""));
      const rows: string[] = [];
      for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>${cells[i]}${cells[i + 1] ?? `<td width="50%"></td>`}</tr>`);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px">${rows.join("")}</table>`;
    }
    case "table": {
      const title = b.title ? `<p style="margin:12px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">${esc(b.title)}</p>` : "";
      return title + (b.rows.length ? table(b.head, b.rows.map((r) => r.map(cellHtml)), b.align) : unavailable(b.empty ?? "Kayıt yok."));
    }
    case "text":
      return `<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:${b.muted ? C.muted : C.fg}">${esc(b.text)}</p>`;
    case "box":
      return unavailable(b.text);
    case "actions":
      return b.items.length
        ? b.items
            .map(
              (a, i) => `<div style="margin:0 0 10px;padding:12px 14px;border:1px solid ${C.line};border-radius:10px;background:${C.surface}">
<div style="font-size:14px;font-weight:700;color:${C.fg}">${i + 1}. ${esc(a.title)}</div>
<div style="font-size:13px;line-height:1.5;color:${C.muted};margin-top:4px">${esc(a.why)}</div>
${a.items.length ? `<ul style="margin:6px 0 0;padding-left:18px;list-style:disc;font-size:13px;line-height:1.5;color:${C.fg}">${a.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
</div>`,
            )
            .join("")
        : unavailable(b.empty);
  }
}

export function sectionsHtml(sections: DocSection[]) {
  return sections.map((s) => section(s.title, s.blocks.map(blockHtml).join("\n"), s.note ? esc(s.note) : undefined)).join("\n");
}

/** Düz metin karşılığı (e-postanın text/plain bölümü). */
export function sectionsText(sections: DocSection[]) {
  const L: string[] = [];
  for (const s of sections) {
    L.push(s.title.toLocaleUpperCase("tr-TR"));
    for (const b of s.blocks) {
      if (b.kind === "kpis") L.push(`  ${b.items.map((i) => `${i.label} ${i.value}${i.delta?.text ? ` (${i.delta.text})` : ""}`).join(" · ")}`);
      else if (b.kind === "text" || b.kind === "box") L.push(`  ${b.text}`);
      else if (b.kind === "actions") b.items.forEach((a, i) => L.push(`  ${i + 1}. ${a.title}`, ...a.items.map((x) => `     - ${x}`)));
      else if (b.kind === "table" && b.rows.length) {
        if (b.title) L.push(`  ${b.title}:`);
        for (const r of b.rows.slice(0, 10)) L.push(`   - ${r.map((c) => (typeof c === "string" ? c : c.text)).join(" · ")}`);
      }
    }
    L.push("");
  }
  return L.join("\n");
}
