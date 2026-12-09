import type { Metadata } from "next";
import Link from "next/link";
import { Target } from "lucide-react";
import { btn, Card, cn, DataTable, EmptyState, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { gapOverview } from "@/lib/services/backlinks-view";
import { BacklinkStatus } from "../backlink-status";
import { CompetitorTabs } from "../tabs";

export const metadata: Metadata = { title: "Bağlantı fırsatları" };

export default async function GapPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const o = await gapOverview(project.id);

  return (
    <>
      <PageHeader
        eyebrow="Rakipler & Bağlantılar"
        title="Bağlantı fırsatları"
        description="En az 2 rakibe bağlantı veren ama Bifire'a vermeyen siteler. Her sitenin en güçlü 1000 referans alan adı karşılaştırılır; liste bağlantı çalışması için başlangıç noktasıdır, her site uygun olmayabilir."
      />
      <CompetitorTabs active="firsatlar" />
      <div className="mb-4">
        <BacklinkStatus projectId={project.id} isAdmin={isAdmin} kind="GAP" />
      </div>

      {!o ? (
        <EmptyState icon={<Target aria-hidden className="size-6" />} title="Henüz hesaplanmadı">
          Her ayın 3&apos;ünde hesaplanır (tahmini ≈ 0,36 USD, 5 rakiple). En az 2 aktif rakip gerekir.
        </EmptyState>
      ) : (
        <Card title={`${o.gaps.length} fırsat`} description={`Hesaplama ${fmtDate(o.run.startedAt)}. Önce daha çok rakibe bağlanan, sonra rank'ı yüksek olanlar.`}>
          <DataTable
            head={["Alan adı", "Rank", "Bağlandığı rakipler", ...(isAdmin ? ["İşlem"] : [])]}
            empty="Bu hesaplamada fırsat çıkmadı."
            rows={o.gaps.map((g) => {
              const per = (g.perCompetitor ?? {}) as Record<string, number>;
              return [
                <a key="d" href={`https://${g.domain}`} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold break-all text-accent-ink underline-offset-4 hover:underline">
                  {g.domain}
                </a>,
                <span key="r" className="tabular">
                  {g.rank ?? "—"}
                </span>,
                <span key="c" className="text-[13px]">
                  <span className="font-semibold">{g.competitorIds.length}</span> · {g.competitorIds.map((id) => `${o.names.get(id) ?? "?"} (${per[id] ?? 0})`).join(", ")}
                </span>,
                ...(isAdmin
                  ? [
                      <Link key="a" href={`/teknik-seo/gorevler/yeni?firsat=${g.id}`} className={cn(btn.base, btn.secondary)}>
                        Görev aç
                      </Link>,
                    ]
                  : []),
              ];
            })}
          />
          <p className="mt-3 text-xs text-muted">Parantez içi: o siteden rakibe gelen bağlantı sayısı.</p>
          <div className="mt-3">
            <SourceChip source="DataForSEO Backlinks" kind="Sağlayıcı ölçümü" at={fmtDate(o.run.startedAt)} />
          </div>
        </Card>
      )}
    </>
  );
}
