import type { Metadata } from "next";
import { Card, DataTable, Metric, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { bingOverview } from "@/lib/services/bing-view";
import { change, fmtChange, fmtPct, fmtPos } from "@/lib/services/google-stats";
import { SourceStatus } from "../source-status";

export const metadata: Metadata = { title: "Veri Kaynakları · Bing" };

const int = (v: number) => v.toLocaleString("tr-TR");

export default async function BingSourcePage() {
  const actor = await requireActor();
  const project = await getProject();
  const o = await bingOverview(project.id);
  const chip = o.end ? <SourceChip source="Bing Webmaster" kind="Birinci taraf" at={fmtDate(o.end)} /> : null;
  return (
    <div className="flex flex-col gap-4">
      <SourceStatus
        integration={o.integration}
        name="Bing Webmaster Tools"
        setup="Bing Webmaster Tools › Ayarlar › API Erişimi'nden alınan anahtar girilince her gün 07:45'te veri çekilir (ücretsiz)."
        isAdmin={actor.role === "ADMIN"}
        extra={o.siteUrl ? (
          <span>
            <span className="text-muted">Site </span>
            <span className="font-semibold">{o.siteUrl}</span>
          </span>
        ) : null}
      />
      {o.totals ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Tıklama (28 gün)" value={int(o.totals.clicks)} hint={o.previous ? (fmtChange(change(o.totals.clicks, o.previous.clicks)) ?? undefined) : undefined} source={chip} />
          <Metric label="Gösterim (28 gün)" value={int(o.totals.impressions)} hint={o.previous ? (fmtChange(change(o.totals.impressions, o.previous.impressions)) ?? undefined) : undefined} source={chip} />
          <Metric label="Tıklama oranı" value={fmtPct(o.totals.impressions ? o.totals.clicks / o.totals.impressions : null)} source={chip} />
          <Metric label="Tarama sorunu" value={int(o.issues.length)} hint="Bing'in son bildirdiği liste" source={chip} />
        </div>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Sorgular (ilk 10)" description="Bing sorgu verisini haftalık günceller." actions={<TextLink href="/anahtar-kelimeler/bing">Ayrıntılı Bing ekranı →</TextLink>}>
          <DataTable
            label="Bing sorguları"
            empty="Sorgu verisi yok."
            head={["Sorgu", "Tıklama", "Gösterim", "Konum"]}
            rows={o.queries.slice(0, 10).map((q) => [<span key="q" className="font-semibold">{q.key}</span>, <span key="c" className="tabular">{int(q.clicks)}</span>, <span key="i" className="tabular">{int(q.impressions)}</span>, fmtPos(q.position)])}
          />
        </Card>
        <Card title="Sayfalar (ilk 10)">
          <DataTable
            label="Bing sayfaları"
            empty="Sayfa verisi yok."
            head={["Sayfa", "Tıklama", "Gösterim", "Konum"]}
            rows={o.pages.slice(0, 10).map((p) => [<span key="u" className="block max-w-72 truncate" title={p.key}>{p.key.replace(/^https?:\/\/[^/]+/, "") || "/"}</span>, <span key="c" className="tabular">{int(p.clicks)}</span>, <span key="i" className="tabular">{int(p.impressions)}</span>, fmtPos(p.position)])}
          />
        </Card>
      </div>
      <p className="text-[13px] text-muted">
        Bing AI (Copilot) performansı API&apos;de yok; CSV olarak içe aktarılır: <TextLink href="/ai-gorunurlugu/bing">AI Görünürlüğü › Bing AI raporu</TextLink>.
      </p>
    </div>
  );
}
