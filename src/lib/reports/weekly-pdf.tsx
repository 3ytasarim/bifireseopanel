import { conversionKpi } from "./conversion";
import path from "node:path";
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { change, ctrChange, FIELD_TEXT, fmtDay, fmtInt, fmtPct, fmtPos, fmtRange, fmtStamp, positionChange, SEVERITY_TEXT, signed, STRATEGY_TEXT, unavailableText } from "./format";
import type { Mover, WeeklyReport } from "./weekly";
import { SectionsPdf } from "./doc-pdf";
import { weeklyExtraSections } from "./weekly-sections";

/**
 * Haftalık raporun PDF eki (A4). Türkçe karakterler için Inter gömülür (assets/fonts, SIL OFL).
 * Yalnız dondurulmuş rapor verisinden üretilir; aynı rapordan her zaman aynı içerik çıkar.
 */

let fontsReady = false;
export function registerFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), "assets", "fonts");
  Font.register({ family: "Inter", fonts: [{ src: path.join(dir, "Inter-Regular.ttf") }, { src: path.join(dir, "Inter-Bold.ttf"), fontWeight: 700 }] });
  // Uzun yolları/sorguları kelime ortasında bölmesin diye heceleme kapalı.
  Font.registerHyphenationCallback((w) => [w]);
  fontsReady = true;
}

export const C = { fg: "#22272a", muted: "#5d615c", line: "#e4ded5", soft: "#f6f3ee", accent: "#7f5634", up: "#24705a", down: "#a8443b", warn: "#87601f" };
export const dirColor = (d: "up" | "down" | "flat") => (d === "up" ? C.up : d === "down" ? C.down : C.muted);

export const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 9, color: C.fg, paddingTop: 36, paddingBottom: 44, paddingHorizontal: 36, lineHeight: 1.4 },
  eyebrow: { fontSize: 8, color: C.accent, fontWeight: 700, letterSpacing: 1 },
  h1: { fontSize: 18, fontWeight: 700, marginTop: 4, lineHeight: 1.3 },
  meta: { fontSize: 8, color: C.muted, marginTop: 2 },
  h2: { fontSize: 12, fontWeight: 700, marginTop: 16, marginBottom: 2, lineHeight: 1.3 },
  note: { fontSize: 8, color: C.muted, marginBottom: 6 },
  h3: { fontSize: 9, fontWeight: 700, marginTop: 8, marginBottom: 3 },
  box: { backgroundColor: C.soft, borderRadius: 4, padding: 8, color: C.muted },
  action: { borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 8, marginBottom: 6 },
  kpis: { flexDirection: "row", gap: 6 },
  kpi: { flex: 1, backgroundColor: C.soft, borderRadius: 4, padding: 7 },
  kpiLabel: { fontSize: 7.5, color: C.muted },
  kpiValue: { fontSize: 14, fontWeight: 700, marginTop: 1, lineHeight: 1.3 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.line, paddingVertical: 3 },
  th: { fontSize: 7.5, color: C.muted, fontWeight: 700 },
  footer: { position: "absolute", bottom: 20, left: 36, right: 36, fontSize: 7, color: C.muted, flexDirection: "row", justifyContent: "space-between" },
});

export type Col = { w: number; align?: "left" | "right" };

export function Table({ cols, head, rows, title }: { cols: Col[]; head: string[]; rows: { text: string; color?: string; bold?: boolean }[][]; title?: string }) {
  if (!rows.length) return <Text style={s.box}>Kayıt yok.</Text>;
  // İç içe wrap={false} kullanılmaz: @react-pdf 4.9'da bölünmez blok sayfa altından taşıyor ya da sıkışıyor.
  const row = (r: (typeof rows)[number], ri: number, unbreakable = true) => (
    <View key={ri} style={s.row} wrap={unbreakable ? false : undefined}>
      {r.map((c, i) => (
        <Text key={i} style={{ width: `${cols[i].w}%`, textAlign: cols[i].align ?? "left", paddingRight: 4, color: c.color ?? C.fg, fontWeight: c.bold ? 700 : 400 }}>
          {c.text}
        </Text>
      ))}
    </View>
  );
  // Kök sarmalayıcı yok: bölünmez grup ne kadar derindeyse @react-pdf o kadar sık sıkıştırıyor.
  return (
    <>
      {/* Başlık, tablo başı ve ilk satır birlikte: sayfa sonunda yalnız kalmaz. */}
      <View wrap={false}>
        {title ? <Text style={s.h3}>{title}</Text> : null}
        <View style={s.row}>
          {head.map((h, i) => (
            <Text key={i} style={[s.th, { width: `${cols[i].w}%`, textAlign: cols[i].align ?? "left", paddingRight: 4 }]}>
              {h}
            </Text>
          ))}
        </View>
        {row(rows[0], 0, false)}
      </View>
      {rows.slice(1).map((r, ri) => row(r, ri + 1))}
    </>
  );
}

export function Kpi({ label, value, delta, sub }: { label: string; value: string; delta: { text: string; dir: "up" | "down" | "flat" }; sub: string }) {
  return (
    <View style={s.kpi}>
      <Text style={s.kpiLabel}>{label}</Text>
      <Text style={s.kpiValue}>{value}</Text>
      <Text style={{ fontSize: 7.5 }}>
        <Text style={{ color: dirColor(delta.dir), fontWeight: 700 }}>{delta.text}</Text>
        <Text style={{ color: C.muted }}> {sub}</Text>
      </Text>
    </View>
  );
}

/** Dar sütunda tek satıra sığsın diye uzun yol/sorgu ortadan kısaltılır (react-pdf kırılımda tire ekliyor). */
export const short = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, Math.ceil((max - 1) / 2))}…${s.slice(-Math.floor((max - 1) / 2))}`);

const moverRows = (xs: Mover[]) => xs.map((m) => [{ text: short(m.key, 34) }, { text: fmtInt(m.clicks) }, { text: signed(m.delta), color: m.delta > 0 ? C.up : C.down, bold: true }]);
const moverCols: Col[] = [{ w: 70 }, { w: 15, align: "right" }, { w: 15, align: "right" }];

function Movers({ title, winners, losers, keyHead }: { title: string; winners: Mover[]; losers: Mover[]; keyHead: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={s.h3}>{title}: kazananlar</Text>
        <Table cols={moverCols} head={[keyHead, "Tık.", "Fark"]} rows={moverRows(winners)} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.h3}>{title}: kaybedenler</Text>
        <Table cols={moverCols} head={[keyHead, "Tık.", "Fark"]} rows={moverRows(losers)} />
      </View>
    </View>
  );
}

export function Unavailable({ text }: { text: string }) {
  return (
    <Text style={s.box} wrap={false}>
      {text}
    </Text>
  );
}

/**
 * Her sayfanın alt bilgisi. Sayfa numarası yok: @react-pdf 4.9'da `render` ile yazılan metin çizilmiyor
 * ve aynı kutudaki diğer metni de götürüyor (2026-12 denendi).
 */
export function Footer({ label }: { label: string }) {
  return (
    <View style={s.footer} fixed>
      <Text>Bifire SEO–GEO Control · {label}</Text>
      <Text>Rapor üretildiği anda dondurulur</Text>
    </View>
  );
}

export function WeeklyReportPdf({ r }: { r: WeeklyReport }) {
  const g = r.gsc;
  const a = r.ga4;
  const iss = r.issues;
  return (
    <Document title={`${r.project.name} haftalık SEO raporu ${fmtRange(r.period)}`} author="Bifire SEO–GEO Control" language="tr">
      <Page size="A4" style={s.page}>
        <Text style={s.eyebrow}>HAFTALIK SEO RAPORU</Text>
        <Text style={s.h1}>
          {r.project.name} · {fmtRange(r.period)}
        </Text>
        <Text style={s.meta}>
          {r.project.siteUrl.replace(/^https?:\/\//, "")} · üretildi {fmtStamp(r.generatedAt)} · rapor üretildiği anda dondurulur
        </Text>

        <Text style={s.h2}>Bu hafta önerilen işler</Text>
        <Text style={s.note}>Kurallardan türetilir (yapay zekâ yazmaz).</Text>
        {r.actions.length ? (
          r.actions.map((x, i) => (
            <View key={i} style={s.action} wrap={false}>
              <Text style={{ fontWeight: 700, fontSize: 10 }}>
                {i + 1}. {x.title}
              </Text>
              <Text style={{ color: C.muted, marginTop: 2 }}>{x.why}</Text>
              {x.items.map((it, j) => (
                <Text key={j} style={{ marginTop: 1 }}>
                  • {it}
                </Text>
              ))}
            </View>
          ))
        ) : (
          <Unavailable text="Kurallara göre bu hafta öne çıkan bir iş yok." />
        )}

        <Text style={s.h2}>Google arama performansı</Text>
        {g.state === "ok" ? (
          <View>
            <Text style={s.note}>
              Search Console · {fmtRange(g.range)} (veri 2–3 gün gecikmeli) · karşılaştırma: {fmtRange(g.prevRange)}
            </Text>
            <View style={s.kpis}>
              <Kpi label="Tıklama" value={fmtInt(g.cur.clicks)} delta={change(g.cur.clicks, g.prev.clicks)} sub={`4 hf ort. ${fmtInt(g.avg4.clicks)}`} />
              <Kpi label="Gösterim" value={fmtInt(g.cur.impressions)} delta={change(g.cur.impressions, g.prev.impressions)} sub={`4 hf ort. ${fmtInt(g.avg4.impressions)}`} />
              <Kpi label="CTR" value={fmtPct(g.cur.ctr)} delta={ctrChange(g.cur, g.prev)} sub={`önceki ${fmtPct(g.prev.ctr)}`} />
              <Kpi label="Ortalama konum" value={fmtPos(g.cur.position)} delta={positionChange(g.cur.position, g.prev.position)} sub={`önceki ${fmtPos(g.prev.position)}`} />
            </View>
            <Movers title="Sayfalar" winners={g.pageWinners} losers={g.pageLosers} keyHead="Sayfa" />
            {g.queries ? (
              <View>
                <Text style={[s.note, { marginTop: 8, marginBottom: 0 }]}>Sorgular: {fmtRange(g.queries.range)} haftası, önceki haftaya göre</Text>
                <Movers title="Sorgular" winners={g.queries.winners} losers={g.queries.losers} keyHead="Sorgu" />
              </View>
            ) : null}
            <Text style={s.h3}>Sayfa türü katkısı</Text>
            <Table
              cols={[{ w: 40 }, { w: 20, align: "right" }, { w: 20, align: "right" }, { w: 20, align: "right" }]}
              head={["Tür", "Tıklama", "Pay", "Değişim"]}
              rows={g.byType.map((t) => {
                const d = change(t.clicks, t.prevClicks);
                return [{ text: t.group }, { text: fmtInt(t.clicks) }, { text: fmtPct(t.share, 0) }, { text: d.text, color: dirColor(d.dir) }];
              })}
            />
          </View>
        ) : (
          <Unavailable text={unavailableText(g, "Search Console")} />
        )}

        <Text style={s.h2}>Organik ziyaret ve dönüşüm (GA4)</Text>
        {a.state === "ok" ? (
          <View>
            <Text style={s.note}>{fmtRange(a.range)} · Çerez onayı vermeyen ziyaretçiler GA4&apos;e düşmez; trafikte ana kaynak Search Console&apos;dur.</Text>
            <View style={s.kpis}>
              <Kpi label="Organik oturum" value={fmtInt(a.sessions)} delta={change(a.sessions, a.prevSessions)} sub={`etkileşimli ${fmtInt(a.engaged)}`} />
              <Kpi label={conversionKpi(a).label} value={fmtInt(conversionKpi(a).value)} delta={change(conversionKpi(a).value, conversionKpi(a).prev)} sub="önceki 7 güne göre" />
            </View>
            {conversionKpi(a).note ? <Text style={s.note}>{conversionKpi(a).note}</Text> : null}
            <Text style={{ marginTop: 4 }}>{a.events.length ? a.events.map((e) => `${e.name}: ${fmtInt(e.count)}`).join(" · ") : "GA4'te temel etkinlik (dönüşüm) olarak işaretli olay yok."}</Text>
          </View>
        ) : (
          <Unavailable text={unavailableText(a, "GA4")} />
        )}

        {r.index ? (
          <View wrap={false}>
            <Text style={s.h2}>İndeks durumu</Text>
            <Text>
              Denetlenen {fmtInt(r.index.inspected)} / {fmtInt(r.index.published)} yayındaki sayfadan {fmtInt(r.index.indexed)} indekste, {fmtInt(r.index.notIndexed)} indekste değil.
            </Text>
          </View>
        ) : null}

        <Text style={s.h2}>İçerik</Text>
        <Text style={s.h3}>Bu hafta yayına girenler ({fmtInt(r.content.publishedTotal)})</Text>
        <Table cols={[{ w: 45 }, { w: 55 }]} head={["Sayfa", "Başlık"]} rows={r.content.published.map((p) => [{ text: short(p.path, 52) }, { text: p.title ?? "—" }])} />
        <Text style={s.h3}>Takvimde gecikenler ({fmtInt(r.content.overdueTotal)})</Text>
        <Table
          cols={[{ w: 8 }, { w: 58 }, { w: 17 }, { w: 17 }]}
          head={["No", "Başlık", "Plan", "Durum"]}
          rows={r.content.overdue.map((o) => [{ text: String(o.no) }, { text: o.title }, { text: o.plannedDate ? fmtDay(o.plannedDate) : "—" }, { text: o.stage }])}
        />

        <Text style={s.h2}>Teknik sağlık</Text>
        <Text style={s.note}>{iss.lastCrawl ? `Son tam tarama: ${fmtStamp(iss.lastCrawl)}` : "Henüz tam tarama yapılmadı."}</Text>
        <Text>
          Açık sorunlar: kritik {iss.open.CRITICAL} · yüksek {iss.open.HIGH} · orta {iss.open.MEDIUM} · düşük {iss.open.LOW}
        </Text>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {[
            ["Bu hafta yeni çıkanlar", iss.opened],
            ["Bu hafta düzelenler", iss.resolved],
          ].map(([title, xs]) => (
            <View key={title as string} style={{ flex: 1 }}>
              <Text style={s.h3}>{title as string}</Text>
              <Table
                cols={[{ w: 62 }, { w: 22 }, { w: 16, align: "right" }]}
                head={["Sorun", "Önem", "Sayfa"]}
                rows={(xs as typeof iss.opened).map((x) => [{ text: x.label }, { text: SEVERITY_TEXT[x.severity] }, { text: fmtInt(x.count) }])}
              />
            </View>
          ))}
        </View>
        <Text style={s.h3}>Açık kritik uyarılar ({r.alerts.length})</Text>
        {r.alerts.length ? (
          <Table cols={[{ w: 60 }, { w: 15 }, { w: 25 }]} head={["Uyarı", "Önem", "Açıldı"]} rows={r.alerts.map((x) => [{ text: x.title }, { text: SEVERITY_TEXT[x.severity] }, { text: fmtStamp(x.openedAt) }])} />
        ) : (
          <Unavailable text="Açık uyarı yok." />
        )}

        <Text style={s.h2}>Sayfa hızı (PageSpeed)</Text>
        {r.psi.state === "ok" ? (
          <View>
            <Text style={s.note}>Lab skoru tek ölçümdür ve dalgalanır; gerçek kullanıcı verisi (CrUX) son 28 gündür.</Text>
            <Table
              cols={[{ w: 46 }, { w: 16 }, { w: 12, align: "right" }, { w: 26 }]}
              head={["Sayfa", "Cihaz", "Skor", "Gerçek kullanıcı"]}
              rows={r.psi.rows.map((p) => [
                { text: short(p.path, 56) },
                { text: STRATEGY_TEXT[p.strategy] ?? p.strategy },
                { text: p.performance === null ? "—" : String(p.performance), bold: true, color: p.performance === null ? C.muted : p.performance >= 90 ? C.up : p.performance >= 50 ? C.warn : C.down },
                { text: p.fieldCategory ? (FIELD_TEXT[p.fieldCategory] ?? p.fieldCategory) : "veri yok" },
              ])}
            />
          </View>
        ) : (
          <Unavailable text={unavailableText(r.psi, "PageSpeed", "PageSpeed API anahtarı henüz girilmedi.", "Ölçüm yok.")} />
        )}

        <SectionsPdf sections={weeklyExtraSections(r)} />

        {r.pending.length ? (
          <View wrap={false}>
            <Text style={s.h2}>Sonraki fazlarda eklenecek</Text>
            {r.pending.map((p, i) => (
              <Text key={i} style={{ color: C.muted }}>
                {p.title} — {p.phase}
              </Text>
            ))}
          </View>
        ) : null}

        <Footer label={fmtRange(r.period)} />
      </Page>
    </Document>
  );
}

export async function renderWeeklyPdf(r: WeeklyReport): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<WeeklyReportPdf r={r} />);
}
