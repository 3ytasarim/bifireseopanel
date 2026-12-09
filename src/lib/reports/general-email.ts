import { sectionsHtml, sectionsText } from "./doc-html";
import { fmtDay, fmtStamp } from "./format";
import { generalSections, generalSubject, type GeneralReport } from "./general";
import { C, esc, FONT } from "./weekly-email";

/** Genel analizin e-posta ve panel çıktısı (haftalık/aylıkla aynı görsel dil; saf modül). */
export function renderGeneralEmail(r: GeneralReport, opts: { reportUrl?: string | null; inPanel?: boolean } = {}) {
  const sections = generalSections(r);
  const subject = generalSubject(r);
  const day = fmtDay(r.period.start);
  const link = opts.reportUrl ?? null;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${C.surface};border:1px solid ${C.line};border-radius:14px">
<tr><td style="padding:24px 24px 0">
<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${C.accent};font-weight:700">Genel SEO analizi</div>
<h1 style="margin:6px 0 4px;font-size:22px;font-weight:700;line-height:1.25;color:${C.fg}">${esc(r.project.name)} · ${esc(day)}</h1>
<p style="margin:0;font-size:13px;color:${C.muted}">${esc(r.project.siteUrl.replace(/^https?:\/\//, ""))} · üretildi ${esc(fmtStamp(r.generatedAt))} · rapor üretildiği anda dondurulur</p>
</td></tr>
${sectionsHtml(sections)}
${
    opts.inPanel
      ? `<tr><td style="padding:12px"></td></tr>`
      : `<tr><td style="padding:24px">
${link ? `<a href="${esc(link)}" style="display:inline-block;background:${C.accent};color:#fffaf3;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:9px">Panelde aç</a>` : ""}
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${C.muted}">Bu analiz panelde Raporlar › Genel analiz'den istendi. PDF sürümü ektedir.</p>
</td></tr>`
  }
</table>`;
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT};-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:16px 8px">${card}</td></tr></table></body></html>`;
  const embed = `<div style="font-family:${FONT};color:${C.fg}">${card}</div>`;
  const text = [`${r.project.name} genel SEO analizi · ${day}`, "", sectionsText(sections).trimEnd(), "", "Ayrıntılar HTML sürümde ve ekteki PDF'te.", ...(link ? [link] : [])].join("\n");
  return { subject, html, embed, text };
}
