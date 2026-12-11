import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, DataTable, Notice, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { APPROACH_SHORT, OPP, OPPORTUNITY_LABEL, type OpportunityReason } from "@/lib/content/core";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { opportunitiesView } from "@/lib/services/content-view";
import { fmtPos } from "@/lib/services/google-stats";
import { FilterChips } from "../filter-chips";

export const metadata: Metadata = { title: "İçerik · Fırsatlar" };

type Search = Record<string, string | string[] | undefined>;
const int = (v: number) => v.toLocaleString("tr-TR");
const SLUG: Record<string, OpportunityReason> = { dusus: "DROP", "ilk-sayfa": "NEAR_FIRST_PAGE", eski: "STALE" };
const TONE: Record<OpportunityReason, "danger" | "warning" | "neutral"> = { DROP: "danger", NEAR_FIRST_PAGE: "warning", STALE: "neutral" };

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const slug = typeof sp.neden === "string" ? sp.neden : "";
  const reason = SLUG[slug] ?? null;
  const v = await opportunitiesView(project.id, reason);
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-[13px] text-muted">
        Kurallar: gösterimi son 28 günde önceki 28 güne göre en az %{OPP.dropPercent * 100} düşen (önceki dönem ≥ {OPP.dropMinPrev} gösterim); Search Console ortalama konumu 11–20 arası (≥ {OPP.nearMinImpressions} gösterim); son güncellemesi 12 aydan eski rehberler.
      </p>
      {!v.hasGsc ? (
        <Notice tone="info" title="Search Console bağlı değil">
          Gösterim düşüşü ve ilk sayfaya yakınlık Search Console verisiyle hesaplanır; şimdilik yalnız eski rehberler listelenebilir. <TextLink href="/kaynaklar">Veri Kaynakları</TextLink>
        </Notice>
      ) : null}
      <Card title={`Fırsatlar (${int(v.rows.length)})`} description={v.hasGsc ? `Search Console son veri günü ${fmtDate(v.gscLast)}.` : undefined}>
        <div className="mb-3">
          <FilterChips
            label="Neden filtresi"
            items={Object.entries(SLUG).map(([s, r]) => ({ href: slug === s ? "/icerik/firsatlar" : `/icerik/firsatlar?neden=${s}`, label: `${OPPORTUNITY_LABEL[r]} · ${int(v.counts[r])}`, active: slug === s }))}
          />
        </div>
        <DataTable
          label="İçerik fırsatları"
          empty="Bu kurallara uyan sayfa yok."
          head={["Sayfa", "Neden", "Gösterim (28 g)", "Önceki 28 g", "Konum", "Yaklaşım", ""]}
          rows={v.rows.map((p) => [
            <span key="u" className="flex max-w-80 flex-col gap-0.5">
              <Link href={`/sayfalar/${p.id}`} className="truncate font-semibold text-accent-ink underline-offset-4 hover:underline" title={p.path}>
                {p.guideNo ? `${p.guideNo}. ` : ""}
                {p.title ?? p.path}
              </Link>
              <span className="truncate text-xs text-muted">{p.path}</span>
            </span>,
            <span key="r" className="inline-flex flex-wrap gap-1">
              {p.reasons.map((r) => (
                <Badge key={r} tone={TONE[r]}>{OPPORTUNITY_LABEL[r]}</Badge>
              ))}
            </span>,
            <span key="i" className="tabular">{p.gsc ? int(p.gsc.impressions) : "—"}</span>,
            <span key="pi" className="tabular">{p.gsc ? int(p.gsc.prevImpressions) : "—"}</span>,
            <span key="p" className="tabular">{fmtPos(p.gsc?.position ?? null)}</span>,
            p.approach ? <Badge key="a" tone="info">{APPROACH_SHORT[p.approach]}</Badge> : <span key="a" className="text-muted">—</span>,
            actor.role === "ADMIN" ? (
              <TextLink key="t" href={`/teknik-seo/gorevler/yeni?sayfa=${p.id}`}>Görev aç</TextLink>
            ) : (
              <span key="t" />
            ),
          ])}
        />
      </Card>
    </div>
  );
}
