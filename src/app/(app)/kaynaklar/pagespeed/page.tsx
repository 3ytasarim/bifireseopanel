import type { Metadata } from "next";
import { Badge, Card, DataTable, Notice, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { FIELD_TEXT, STRATEGY_TEXT } from "@/lib/reports/format";
import { psiSourceView } from "@/lib/services/source-views";
import { SourceStatus } from "../source-status";

export const metadata: Metadata = { title: "Veri Kaynakları · PageSpeed" };

const scoreTone = (v: number | null): Tone => (v === null ? "neutral" : v >= 90 ? "success" : v >= 50 ? "warning" : "danger");
const ms = (v: number | null) => (v === null ? "—" : `${(v / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn`);
const fieldTone: Record<string, Tone> = { FAST: "success", AVERAGE: "warning", SLOW: "danger" };

export default async function PsiSourcePage() {
  const actor = await requireActor();
  const project = await getProject();
  const v = await psiSourceView(project.id);
  return (
    <div className="flex flex-col gap-4">
      <SourceStatus
        integration={v.integration}
        name="PageSpeed Insights"
        setup="Google Cloud'dan ücretsiz API anahtarı girilince önemli sayfalar her pazar 05:00'te mobil ve masaüstünde ölçülür."
        isAdmin={actor.role === "ADMIN"}
        extra={v.lastAt ? (
          <span>
            <span className="text-muted">Son ölçüm </span>
            <span className="font-semibold">{fmtDateTime(v.lastAt)}</span>
          </span>
        ) : null}
      />
      <Notice tone="info">
        Laboratuvar değeri tek bir yapay ölçümdür; saha değeri (CrUX) gerçek Chrome kullanıcılarının son 28 günüdür. Sayfanın kendi saha verisi yoksa bütün sitenin (origin) verisi gösterilir ve “site geneli” yazar.
      </Notice>
      <Card title="Son ölçümler" description="Her sayfa ve cihaz için en son ölçüm (son 60 gün).">
        <DataTable
          label="PageSpeed ölçümleri"
          empty="Son 60 günde ölçüm yok."
          head={["Sayfa", "Cihaz", "Performans", "SEO", "Lab LCP", "Lab CLS", "Saha LCP", "Saha INP", "Saha", "Zaman"]}
          rows={v.latest.map((r) => [
            <span key="u" className="block max-w-64 truncate" title={r.url}>{r.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</span>,
            STRATEGY_TEXT[r.strategy] ?? r.strategy,
            r.error ? <Badge key="p" tone="danger">Ölçülemedi</Badge> : <Badge key="p" tone={scoreTone(r.performance)}>{r.performance ?? "—"}</Badge>,
            <span key="s" className="tabular">{r.seo ?? "—"}</span>,
            <span key="l" className="tabular">{ms(r.labLcpMs)}</span>,
            <span key="c" className="tabular">{r.labCls === null ? "—" : r.labCls.toFixed(2)}</span>,
            <span key="fl" className="tabular">{ms(r.fieldLcpMs)}</span>,
            <span key="fi" className="tabular">{r.fieldInpMs === null ? "—" : `${r.fieldInpMs} ms`}</span>,
            r.fieldCategory ? (
              <span key="f" className="inline-flex flex-col gap-0.5">
                <Badge tone={fieldTone[r.fieldCategory] ?? "neutral"}>{FIELD_TEXT[r.fieldCategory] ?? r.fieldCategory}</Badge>
                {r.fieldScope === "origin" ? <span className="text-xs text-muted">site geneli</span> : null}
              </span>
            ) : (
              <span key="f" className="text-xs text-muted">Saha verisi yok</span>
            ),
            <span key="t" className="text-xs whitespace-nowrap text-muted">{fmtDateTime(r.measuredAt)}</span>,
          ])}
        />
      </Card>
    </div>
  );
}
