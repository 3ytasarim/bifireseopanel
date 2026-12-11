import { conversionKpi } from "./conversion";
import { change, ctrChange, FIELD_TEXT, fmtDay, fmtInt, fmtPct, fmtPos, fmtRange, fmtStamp, positionChange, SEVERITY_TEXT, signed, STRATEGY_TEXT, unavailableText } from "./format";
import { sectionsHtml, sectionsText } from "./doc-html";
import { weeklyExtraSections } from "./weekly-sections";
import type { Mover, Totals, WeeklyReport } from "./weekly";

/**
 * Haftalık raporun e-posta çıktısı: tablo tabanlı, satır içi stilli HTML (e-posta istemcileri harici CSS okumaz)
 * ve düz metin karşılığı. Siteden ve Google'dan gelen her metin kaçışlanır. Saf modül.
 */

export const C = { bg: "#f4f1eb", surface: "#fffefa", line: "#e4ded5", fg: "#22272a", muted: "#5d615c", accent: "#7f5634", up: "#24705a", down: "#a8443b", soft: "#f6f3ee", warnSoft: "#faf0db", warn: "#87601f" };
export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function esc(s: string | number | null | undefined) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export const dirColor = (d: "up" | "down" | "flat") => (d === "up" ? C.up : d === "down" ? C.down : C.muted);

export function section(title: string, body: string, note?: string) {
  return `<tr><td style="padding:24px 24px 0">
<h2 style="margin:0 0 4px;font-size:17px;font-weight:700;line-height:1.3;color:${C.fg}">${esc(title)}</h2>
${note ? `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:${C.muted}">${note}</p>` : `<div style="height:8px"></div>`}
${body}
</td></tr>`;
}

export function unavailable(text: string) {
  return `<p style="margin:0;padding:12px 14px;background:${C.soft};border-radius:8px;font-size:14px;color:${C.muted}">${esc(text)}</p>`;
}

export function table(head: string[], rows: string[][], align: ("left" | "right")[] = []) {
  if (!rows.length) return unavailable("Kayıt yok.");
  const th = head.map((h, i) => `<th style="text-align:${align[i] ?? "left"};padding:6px 8px;font-size:12px;font-weight:600;color:${C.muted};border-bottom:1px solid ${C.line}">${esc(h)}</th>`).join("");
  const tr = rows
    .map((r) => `<tr>${r.map((c, i) => `<td style="text-align:${align[i] ?? "left"};padding:7px 8px;font-size:13px;line-height:1.4;color:${C.fg};border-bottom:1px solid ${C.line};word-break:break-word">${c}</td>`).join("")}</tr>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${`<tr>${th}</tr>`}${tr}</table>`;
}

export function kpi(label: string, value: string, delta: { text: string; dir: "up" | "down" | "flat" }, sub: string) {
  return `<td width="50%" valign="top" style="padding:6px">
<div style="background:${C.soft};border-radius:10px;padding:12px 14px">
<div style="font-size:12px;color:${C.muted}">${esc(label)}</div>
<div style="font-size:22px;font-weight:700;color:${C.fg};margin-top:2px">${esc(value)}</div>
<div style="font-size:12px;margin-top:2px"><span style="color:${dirColor(delta.dir)};font-weight:600">${esc(delta.text)}</span> <span style="color:${C.muted}">${esc(sub)}</span></div>
</div></td>`;
}

function kpiGrid(cur: Totals, prev: Totals, avg4: Totals) {
  const a = kpi("Tıklama", fmtInt(cur.clicks), change(cur.clicks, prev.clicks), `önceki hafta · 4 hf ort. ${fmtInt(avg4.clicks)}`);
  const b = kpi("Gösterim", fmtInt(cur.impressions), change(cur.impressions, prev.impressions), `önceki hafta · 4 hf ort. ${fmtInt(avg4.impressions)}`);
  const c = kpi("CTR", fmtPct(cur.ctr), ctrChange(cur, prev), `önceki ${fmtPct(prev.ctr)}`);
  const d = kpi("Ortalama konum", fmtPos(cur.position), positionChange(cur.position, prev.position), `önceki ${fmtPos(prev.position)}`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px"><tr>${a}${b}</tr><tr>${c}${d}</tr></table>`;
}

const moverRows = (xs: Mover[]) => xs.map((m) => [esc(m.key), fmtInt(m.clicks), `<span style="color:${dirColor(m.delta > 0 ? "up" : "down")};font-weight:600">${signed(m.delta)}</span>`]);

function moverBlock(title: string, winners: Mover[], losers: Mover[], keyHead: string) {
  const h = (t: string) => `<p style="margin:12px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">${esc(t)}</p>`;
  return `${h(`${title}: en çok kazananlar`)}${table([keyHead, "Tıklama", "Fark"], moverRows(winners), ["left", "right", "right"])}${h(`${title}: en çok kaybedenler`)}${table([keyHead, "Tıklama", "Fark"], moverRows(losers), ["left", "right", "right"])}`;
}

export function weeklySubject(r: WeeklyReport) {
  const g = r.gsc.state === "ok" ? ` · ${fmtInt(r.gsc.cur.clicks)} organik tıklama (${change(r.gsc.cur.clicks, r.gsc.prev.clicks).text})` : "";
  return `${r.project.name} haftalık SEO raporu · ${fmtRange(r.period)}${g}`;
}

export function renderWeeklyEmail(r: WeeklyReport, opts: { panelUrl?: string | null; reportUrl?: string | null; inPanel?: boolean } = {}) {
  const parts: string[] = [];

  // Önerilen işler en üstte: raporu açan kişi önce ne yapacağını görür.
  parts.push(
    section(
      "Bu hafta önerilen işler",
      r.actions.length
        ? r.actions
            .map(
              (a, i) => `<div style="margin:0 0 10px;padding:12px 14px;border:1px solid ${C.line};border-radius:10px;background:${C.surface}">
<div style="font-size:14px;font-weight:700;color:${C.fg}">${i + 1}. ${esc(a.title)}</div>
<div style="font-size:13px;line-height:1.5;color:${C.muted};margin-top:4px">${esc(a.why)}</div>
${a.items.length ? `<ul style="margin:6px 0 0;padding-left:18px;list-style:disc;font-size:13px;line-height:1.5;color:${C.fg}">${a.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
</div>`,
            )
            .join("")
        : unavailable("Kurallara göre bu hafta öne çıkan bir iş yok."),
      "Kurallardan türetilir (yapay zekâ yazmaz): açık uyarı, teknik sorun, düşük CTR, ilk sayfanın eşiği, takvim, indeks, hız.",
    ),
  );

  // Search Console.
  if (r.gsc.state === "ok") {
    const g = r.gsc;
    const typeRows = g.byType.map((t) => [esc(t.group), fmtInt(t.clicks), fmtPct(t.share, 0), `<span style="color:${dirColor(change(t.clicks, t.prevClicks).dir)}">${esc(change(t.clicks, t.prevClicks).text)}</span>`]);
    parts.push(
      section(
        "Google arama performansı",
        `${kpiGrid(g.cur, g.prev, g.avg4)}
${moverBlock("Sayfalar", g.pageWinners, g.pageLosers, "Sayfa")}
${g.queries ? `<p style="margin:16px 0 0;font-size:12px;color:${C.muted}">Sorgular: ${esc(fmtRange(g.queries.range))} haftası, önceki haftaya göre</p>${moverBlock("Sorgular", g.queries.winners, g.queries.losers, "Sorgu")}` : ""}
<p style="margin:16px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Sayfa türü katkısı</p>
${table(["Tür", "Tıklama", "Pay", "Değişim"], typeRows, ["left", "right", "right", "right"])}`,
        `Search Console · ${esc(fmtRange(g.range))} (veri 2–3 gün gecikmeli; son kesinleşmiş 7 gün) · karşılaştırma: ${esc(fmtRange(g.prevRange))}`,
      ),
    );
  } else {
    parts.push(section("Google arama performansı", unavailable(unavailableText(r.gsc, "Search Console"))));
  }

  // GA4.
  if (r.ga4.state === "ok") {
    const a = r.ga4;
    const conv = conversionKpi(a);
    const ev = a.events.length ? `<p style="margin:8px 0 0;font-size:13px;color:${C.fg}">${a.events.map((e) => `${esc(e.name)}: <b>${fmtInt(e.count)}</b>`).join(" · ")}</p>` : `<p style="margin:8px 0 0;font-size:13px;color:${C.muted}">GA4'te temel etkinlik (dönüşüm) olarak işaretli olay yok.</p>`;
    parts.push(
      section(
        "Organik ziyaret ve dönüşüm (GA4)",
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px"><tr>${kpi("Organik oturum", fmtInt(a.sessions), change(a.sessions, a.prevSessions), `etkileşimli ${fmtInt(a.engaged)}`)}${kpi(conv.label, fmtInt(conv.value), change(conv.value, conv.prev), "önceki 7 güne göre")}</tr></table>${conv.note ? `<p style="margin:8px 0 0;font-size:12px;color:${C.muted}">${esc(conv.note)}</p>` : ""}${ev}`,
        `${esc(fmtRange(a.range))} · Çerez onayı vermeyen ziyaretçiler GA4'e düşmez; trafikte ana kaynak Search Console'dur.`,
      ),
    );
  } else {
    parts.push(section("Organik ziyaret ve dönüşüm (GA4)", unavailable(unavailableText(r.ga4, "GA4"))));
  }

  // İndeks.
  if (r.index)
    parts.push(
      section(
        "İndeks durumu",
        `<p style="margin:0;font-size:14px;color:${C.fg}">Denetlenen ${fmtInt(r.index.inspected)} / ${fmtInt(r.index.published)} yayındaki sayfadan <b>${fmtInt(r.index.indexed)}</b> indekste, <b style="color:${r.index.notIndexed ? C.down : C.fg}">${fmtInt(r.index.notIndexed)}</b> indekste değil.</p>`,
        "Google URL Denetimi; her gün yaklaşık 120 sayfa denetlenir.",
      ),
    );

  // İçerik.
  const c = r.content;
  parts.push(
    section(
      "İçerik",
      `<p style="margin:0 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Bu hafta yayına girenler (${fmtInt(c.publishedTotal)})</p>
${table(["Sayfa", "Başlık"], c.published.map((p) => [esc(p.path), esc(p.title ?? "—")]))}
<p style="margin:14px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Takvimde gecikenler (${fmtInt(c.overdueTotal)})</p>
${table(["No", "Başlık", "Plan", "Durum"], c.overdue.map((o) => [String(o.no), esc(o.title), o.plannedDate ? fmtDay(o.plannedDate) : "—", esc(o.stage)]))}`,
    ),
  );

  // Teknik.
  const iss = r.issues;
  const issueTable = (xs: typeof iss.opened) => table(["Sorun", "Önem", "Sayfa"], xs.map((x) => [esc(x.label), SEVERITY_TEXT[x.severity], fmtInt(x.count)]), ["left", "left", "right"]);
  parts.push(
    section(
      "Teknik sağlık",
      `<p style="margin:0 0 8px;font-size:14px;color:${C.fg}">Açık sorunlar: kritik <b>${iss.open.CRITICAL}</b> · yüksek <b>${iss.open.HIGH}</b> · orta <b>${iss.open.MEDIUM}</b> · düşük <b>${iss.open.LOW}</b></p>
<p style="margin:8px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Bu hafta yeni çıkanlar</p>${issueTable(iss.opened)}
<p style="margin:14px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Bu hafta düzelenler</p>${issueTable(iss.resolved)}
<p style="margin:14px 0 4px;font-size:13px;font-weight:600;color:${C.fg}">Açık kritik uyarılar (${r.alerts.length})</p>
${r.alerts.length ? table(["Uyarı", "Önem", "Açıldı"], r.alerts.map((a) => [esc(a.title), SEVERITY_TEXT[a.severity], esc(fmtStamp(a.openedAt))])) : unavailable("Açık uyarı yok.")}`,
      iss.lastCrawl ? `Son tam tarama: ${esc(fmtStamp(iss.lastCrawl))}` : "Henüz tam tarama yapılmadı.",
    ),
  );

  // PageSpeed.
  if (r.psi.state === "ok") {
    parts.push(
      section(
        "Sayfa hızı (PageSpeed)",
        table(
          ["Sayfa", "Cihaz", "Skor", "Gerçek kullanıcı"],
          r.psi.rows.map((p) => [esc(p.path), STRATEGY_TEXT[p.strategy] ?? esc(p.strategy), `<b style="color:${p.performance === null ? C.muted : p.performance >= 90 ? C.up : p.performance >= 50 ? C.warn : C.down}">${p.performance ?? "—"}</b>`, p.fieldCategory ? esc(FIELD_TEXT[p.fieldCategory] ?? p.fieldCategory) : "veri yok"]),
          ["left", "left", "right", "left"],
        ),
        "Lab skoru tek ölçümdür ve dalgalanır; gerçek kullanıcı verisi (CrUX) son 28 gündür.",
      ),
    );
  } else {
    parts.push(section("Sayfa hızı (PageSpeed)", unavailable(unavailableText(r.psi, "PageSpeed", "PageSpeed API anahtarı henüz girilmedi.", "Ölçüm yok."))));
  }

  const extra = weeklyExtraSections(r);
  if (extra.length) parts.push(sectionsHtml(extra));

  if (r.pending.length) parts.push(section("Sonraki fazlarda eklenecek", `<p style="margin:0;font-size:13px;line-height:1.6;color:${C.muted}">${r.pending.map((p) => `${esc(p.title)} — ${esc(p.phase)}`).join("<br>")}</p>`));

  const link = opts.reportUrl ?? opts.panelUrl;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:${C.surface};border:1px solid ${C.line};border-radius:14px">
<tr><td style="padding:24px 24px 0">
<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${C.accent};font-weight:700">Haftalık SEO raporu</div>
<h1 style="margin:6px 0 4px;font-size:22px;font-weight:700;line-height:1.25;color:${C.fg}">${esc(r.project.name)} · ${esc(fmtRange(r.period))}</h1>
<p style="margin:0;font-size:13px;color:${C.muted}">${esc(r.project.siteUrl.replace(/^https?:\/\//, ""))} · üretildi ${esc(fmtStamp(r.generatedAt))} · rapor üretildiği anda dondurulur</p>
</td></tr>
${parts.join("\n")}
${
    opts.inPanel
      ? `<tr><td style="padding:12px"></td></tr>`
      : `<tr><td style="padding:24px">
${link ? `<a href="${esc(link)}" style="display:inline-block;background:${C.accent};color:#fffaf3;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:9px">Panelde aç</a>` : ""}
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${C.muted}">Bu e-posta Bifire SEO–GEO Control tarafından her pazartesi 08:00'de gönderilir. PDF sürümü ektedir. Alıcıları panelde Ayarlar › Kritik kontroller ve uyarılar sayfasından değiştirebilirsiniz.</p>
</td></tr>`
  }
</table>`;
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(weeklySubject(r))}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT};-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:16px 8px">${card}</td></tr></table></body></html>`;

  /** Panelde gömülü gösterim için yalnız kart (belge sarmalayıcısı yok). */
  const embed = `<div style="font-family:${FONT};color:${C.fg}">${card}</div>`;
  return { subject: weeklySubject(r), html, embed, text: renderWeeklyText(r, link ?? null) };
}

export function renderWeeklyText(r: WeeklyReport, link: string | null) {
  const L: string[] = [`${r.project.name} haftalık SEO raporu · ${fmtRange(r.period)}`, ""];
  L.push("ÖNERİLEN İŞLER");
  if (!r.actions.length) L.push("  Bu hafta öne çıkan bir iş yok.");
  r.actions.forEach((a, i) => L.push(`  ${i + 1}. ${a.title}`, ...a.items.map((x) => `     - ${x}`)));
  L.push("");
  if (r.gsc.state === "ok") {
    const g = r.gsc;
    L.push(`GOOGLE ARAMA (${fmtRange(g.range)})`);
    L.push(`  Tıklama ${fmtInt(g.cur.clicks)} (${change(g.cur.clicks, g.prev.clicks).text}) · Gösterim ${fmtInt(g.cur.impressions)} (${change(g.cur.impressions, g.prev.impressions).text}) · CTR ${fmtPct(g.cur.ctr)} · Konum ${fmtPos(g.cur.position)}`);
  } else L.push(`GOOGLE ARAMA: ${r.gsc.state === "not_connected" ? "bağlı değil" : r.gsc.state === "error" ? "API hatası" : "veri yok"}`);
  if (r.ga4.state === "ok") {
    const conv = conversionKpi(r.ga4);
    L.push(`GA4 ORGANİK (${fmtRange(r.ga4.range)}): ${fmtInt(r.ga4.sessions)} oturum · ${conv.label.toLocaleLowerCase("tr-TR")} ${fmtInt(conv.value)}`);
  }
  L.push(`İÇERİK: bu hafta ${r.content.publishedTotal} yayın · ${r.content.overdueTotal} geciken`);
  L.push(`TEKNİK: açık kritik ${r.issues.open.CRITICAL}, yüksek ${r.issues.open.HIGH}, orta ${r.issues.open.MEDIUM}, düşük ${r.issues.open.LOW} · açık uyarı ${r.alerts.length}`);
  const extra = weeklyExtraSections(r);
  if (extra.length) L.push("", sectionsText(extra).trimEnd());
  L.push("", "Ayrıntılar HTML sürümde ve ekteki PDF'te.");
  if (link) L.push(link);
  return L.join("\n");
}
