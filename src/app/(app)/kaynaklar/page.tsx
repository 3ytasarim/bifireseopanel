import type { Metadata } from "next";
import { Card, DataTable, Metric, Notice, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { change, fmtChange, fmtPct, fmtPos } from "@/lib/services/google-stats";
import { DEVICE_LABEL, countryName, gscSourceView } from "@/lib/services/source-views";
import { SourceStatus } from "./source-status";

export const metadata: Metadata = { title: "Veri Kaynakları · Search Console" };

const int = (v: number) => v.toLocaleString("tr-TR");
const share = (part: number, total: number) => (total ? `%${Math.round((part / total) * 100)}` : "—");

export default async function GscSourcePage() {
  const actor = await requireActor();
  const project = await getProject();
  const v = await gscSourceView(project.id);
  const cfg = (v.integration?.config ?? {}) as Record<string, unknown>;
  const s = v.site28;
  const seg = v.segments;
  const totalClicks = seg?.devices.reduce((a, d) => a + d.clicks, 0) ?? 0;
  const chip = s ? <SourceChip source="Search Console" kind="Birinci taraf" at={fmtDate(s.last)} /> : null;

  return (
    <div className="flex flex-col gap-4">
      <SourceStatus
        integration={v.integration}
        name="Search Console"
        setup="Google hizmet hesabı JSON anahtarı yüklenip mülk seçilince her gün 07:00'de veri çekilir (ücretsiz)."
        isAdmin={actor.role === "ADMIN"}
        extra={typeof cfg.property === "string" ? (
          <span>
            <span className="text-muted">Mülk </span>
            <span className="font-semibold">{cfg.property}</span>
          </span>
        ) : null}
      />

      {s ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Tıklama (28 gün)" value={int(s.cur.clicks)} hint={fmtChange(change(s.cur.clicks, s.prev.clicks)) ?? undefined} source={chip} />
          <Metric label="Gösterim (28 gün)" value={int(s.cur.impressions)} hint={fmtChange(change(s.cur.impressions, s.prev.impressions)) ?? undefined} source={chip} />
          <Metric label="Tıklama oranı" value={fmtPct(s.cur.ctr)} source={chip} />
          <Metric label="Ortalama konum" value={fmtPos(s.cur.position)} hint="Gösterim ağırlıklı" source={chip} />
        </div>
      ) : null}

      {!seg ? (
        <Notice tone="info" title="Cihaz ve ülke kırılımı henüz yok">
          Kırılım haftalık çekilir (sorgu × sayfa verisiyle aynı haftalar). Search Console bağlıysa ilk senkrondan sonra burada görünür.
        </Notice>
      ) : (
        <>
          <p className="text-[13px] text-muted">
            Kırılım: {fmtDate(seg.from)} – {fmtDate(seg.to)} ({seg.weeks} tamamlanmış hafta{seg.weeks < 4 ? "; en fazla son 4 hafta gösterilir" : ""}). Google gizlilik eşiği nedeniyle seyrek sorgular kırılımda yer almaz; toplamlar site toplamından az olabilir.
          </p>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Cihaza göre">
              <DataTable
                label="Cihaza göre"
                head={["Cihaz", "Tıklama", "Pay", "Gösterim", "Oran", "Konum"]}
                rows={seg.devices.map((d) => [DEVICE_LABEL[d.key] ?? d.key, <span key="c" className="tabular">{int(d.clicks)}</span>, share(d.clicks, totalClicks), <span key="i" className="tabular">{int(d.impressions)}</span>, fmtPct(d.ctr), fmtPos(d.position)])}
              />
            </Card>
            <Card title="Ülkeye göre" description="İlk 15 ülke">
              <DataTable
                label="Ülkeye göre"
                head={["Ülke", "Tıklama", "Pay", "Gösterim", "Konum"]}
                rows={seg.countries.map((c) => [countryName(c.key), <span key="c" className="tabular">{int(c.clicks)}</span>, share(c.clicks, totalClicks), <span key="i" className="tabular">{int(c.impressions)}</span>, fmtPos(c.position)])}
              />
            </Card>
          </div>
          <Card title="Sorgular: cihaz ve ülke" description="Tıklamaya göre ilk 30. “Yurt dışı”: Türkiye dışından tıklama gelen ülkeler." actions={<TextLink href="/anahtar-kelimeler">Bütün sorgular →</TextLink>}>
            <DataTable
              label="Sorgu kırılımı"
              head={["Sorgu", "Tıklama", "Mobil", "Masaüstü", "Gösterim", "Konum", "Yurt dışı"]}
              empty="Kırılım döneminde sorgu verisi yok."
              rows={seg.queries.map((q) => [
                <span key="q" className="font-semibold">{q.key}</span>,
                <span key="c" className="tabular">{int(q.clicks)}</span>,
                <span key="m" className="tabular">{int(q.mobile)}</span>,
                <span key="d" className="tabular">{int(q.desktop)}</span>,
                <span key="i" className="tabular">{int(q.impressions)}</span>,
                fmtPos(q.position),
                <span key="a" className="text-xs text-muted">{q.abroad.map(countryName).join(", ") || "—"}</span>,
              ])}
            />
          </Card>
          <Card title="Sayfalar: cihaz ve ülke" description="Tıklamaya göre ilk 30." actions={<TextLink href="/sayfalar">Bütün sayfalar →</TextLink>}>
            <DataTable
              label="Sayfa kırılımı"
              head={["Sayfa", "Tıklama", "Mobil", "Masaüstü", "Gösterim", "Konum", "Yurt dışı"]}
              empty="Kırılım döneminde sayfa verisi yok."
              rows={seg.pages.map((p) => [
                <span key="u" className="block max-w-80 truncate" title={p.key}>{p.key.replace(/^https?:\/\/[^/]+/, "") || "/"}</span>,
                <span key="c" className="tabular">{int(p.clicks)}</span>,
                <span key="m" className="tabular">{int(p.mobile)}</span>,
                <span key="d" className="tabular">{int(p.desktop)}</span>,
                <span key="i" className="tabular">{int(p.impressions)}</span>,
                fmtPos(p.position),
                <span key="a" className="text-xs text-muted">{p.abroad.map(countryName).join(", ") || "—"}</span>,
              ])}
            />
          </Card>
        </>
      )}
    </div>
  );
}
