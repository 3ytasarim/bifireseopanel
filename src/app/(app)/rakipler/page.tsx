import type { Metadata } from "next";
import Link from "next/link";
import { Link2 } from "lucide-react";
import { SerpStatus } from "@/components/serp-status";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { isMarketplace, normalizeDomain } from "@/lib/serp/core";
import { competitorComparison, competitorSuggestions } from "@/lib/services/rankings";
import { addSuggestedCompetitor, deleteCompetitor, setCompetitorActive } from "./actions";
import { AddCompetitorForm, EditCompetitorForm } from "./forms";
import { CompetitorTabs } from "./tabs";

const mod = MODULES["rakipler"];
export const metadata: Metadata = { title: mod.title };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;
const DEVICES = { mobil: "MOBILE", masaustu: "DESKTOP" } as const;

export default async function CompetitorsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const deviceKey = one(sp.cihaz) === "masaustu" ? "masaustu" : "mobil";
  const editId = one(sp.edit);
  const siteDomain = normalizeDomain(project.siteUrl) ?? "";

  const [competitors, comparison, suggestions, lastSnap] = await Promise.all([
    prisma.competitor.findMany({ where: { projectId: project.id }, orderBy: [{ active: "desc" }, { name: "asc" }], include: { _count: { select: { observations: true } } } }),
    competitorComparison(project.id, "ORGANIC", DEVICES[deviceKey]),
    isAdmin ? competitorSuggestions(project.id, siteDomain) : [],
    prisma.serpSnapshot.findFirst({ where: { projectId: project.id, type: "ORGANIC", location: "" }, orderBy: { measuredAt: "desc" }, select: { measuredAt: true } }),
  ]);
  const editing = editId ? competitors.find((c) => c.id === editId) : null;

  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description="Rakipler, takip ettiğiniz kelimelerin arama sonuçlarında Bifire ile yan yana karşılaştırılır. Rakip eklemek ek sıralama ücreti doğurmaz. Backlink verisi aktif rakiplerin ilk 5'i için çekilir (pazar yerleri hariç)." />
      <CompetitorTabs active="siralama" />
      <div className="mb-4">
        <SerpStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      <Card
        className="mb-4"
        title="Sıralama karşılaştırması"
        description={comparison.measured ? `Son ölçüm, organik ${deviceKey === "mobil" ? "mobil" : "masaüstü"} · ${comparison.measured} kelime` : "Henüz ölçüm yok"}
        actions={
          <div className="flex gap-1" role="group" aria-label="Cihaz">
            {(["mobil", "masaustu"] as const).map((d) => (
              <Link key={d} href={`/rakipler?cihaz=${d}`} aria-current={deviceKey === d ? "page" : undefined} className={cn(btn.base, deviceKey === d ? btn.primary : btn.secondary)}>
                {d === "mobil" ? "Mobil" : "Masaüstü"}
              </Link>
            ))}
          </div>
        }
      >
        {!comparison.measured ? (
          <EmptyState icon={<Link2 aria-hidden className="size-6" />} title="Karşılaştırma için ölçüm bekleniyor">
            İlk sıralama ölçümünden sonra Bifire ve rakiplerin ilk 3 / ilk 10 sayıları burada görünür.
          </EmptyState>
        ) : (
          <>
            <DataTable
              head={["Site", "Sonuçta bulunduğu kelime", "İlk 3", "İlk 10", "Ort. sıra (bulunduğu kelimelerde)", "Bifire'nin önünde"]}
              rows={comparison.rows.map((r) => [
                <span key="n" className={cn("font-semibold", r.id === null && "text-accent-ink")}>
                  {r.name}
                  {r.domain ? <span className="block text-xs font-normal text-muted">{r.domain}</span> : null}
                </span>,
                <span key="f" className="tabular">
                  {r.found}/{comparison.measured}
                </span>,
                <span key="3" className="tabular font-semibold">
                  {r.top3}
                </span>,
                <span key="10" className="tabular font-semibold">
                  {r.top10}
                </span>,
                <span key="a" className="tabular">
                  {r.avg === null ? "—" : r.avg.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                </span>,
                <span key="b" className="tabular">
                  {r.beatsSelf === null ? "—" : `${r.beatsSelf} kelime`}
                </span>,
              ])}
            />
            <div className="mt-3">
              <SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={lastSnap ? fmtDate(lastSnap.measuredAt) : null} />
            </div>
          </>
        )}
      </Card>

      {isAdmin && editing ? (
        <Card
          className="mb-4"
          title={`Düzenle: ${editing.domain}`}
          actions={
            <Link href="/rakipler" className={cn(btn.base, btn.ghost)}>
              Kapat
            </Link>
          }
        >
          <EditCompetitorForm id={editing.id} value={{ name: editing.name, mapsName: editing.mapsName ?? "" }} />
        </Card>
      ) : null}

      <Card className="mb-4" title="Rakip listesi" description={`${competitors.filter((c) => c.active).length} aktif rakip`}>
        {isAdmin ? (
          <div className="mb-5">
            <AddCompetitorForm />
          </div>
        ) : null}
        <DataTable
          head={["Rakip", "Haritadaki ad", "Durum", ...(isAdmin ? ["İşlem"] : [])]}
          empty="Henüz rakip yok."
          rows={competitors.map((c) => [
            <div key="n">
              <span className="font-semibold">{c.name}</span>
              <span className="block text-xs text-muted">{c.domain}</span>
              {c.isMarketplace ? (
                <span className="mt-1 inline-block">
                  <Badge tone="info">Pazar yeri / platform</Badge>
                </span>
              ) : null}
            </div>,
            <span key="m" className={c.mapsName ? "" : "text-muted"}>
              {c.mapsName ?? "—"}
            </span>,
            c.active ? (
              <Badge key="s" tone="success">
                Aktif
              </Badge>
            ) : (
              <Badge key="s">Pasif</Badge>
            ),
            ...(isAdmin
              ? [
                  <div key="a" className="flex flex-wrap items-start gap-2">
                    <Link href={`/rakipler?edit=${c.id}`} className={cn(btn.base, btn.secondary)}>
                      Düzenle
                    </Link>
                    <ActionForm inline action={setCompetitorActive.bind(null, c.id, !c.active)} label={c.active ? "Pasife al" : "Aktif yap"} variant="ghost" />
                    {c._count.observations === 0 ? <ActionForm inline action={deleteCompetitor.bind(null, c.id)} label="Sil" variant="danger" confirm={`${c.domain} silinsin mi?`} /> : null}
                  </div>,
                ]
              : []),
          ])}
        />
      </Card>

      {isAdmin ? (
        <Card title="Arama sonuçlarından öneri" description="Son 3 haftanın ölçümlerinde ilk 10'da en sık görülen alan adları (Bifire ve mevcut rakipler hariç).">
          {suggestions.length === 0 ? (
            <Notice tone="info">İlk ölçümden sonra burada rakip önerileri çıkar.</Notice>
          ) : (
            <DataTable
              head={["Alan adı", "İlk 10'da göründüğü kelime", "İşlem"]}
              rows={suggestions.map((s) => [
                <span key="d" className="font-semibold">
                  {s.domain}
                  {isMarketplace(s.domain) ? (
                    <span className="ml-2 inline-block align-middle">
                      <Badge tone="info">Pazar yeri / platform</Badge>
                    </span>
                  ) : null}
                </span>,
                <span key="k" className="tabular">
                  {s.keywords}
                </span>,
                <ActionForm key="a" inline action={addSuggestedCompetitor.bind(null, s.domain)} label="Rakip olarak ekle" variant="secondary" />,
              ])}
            />
          )}
        </Card>
      ) : null}
    </>
  );
}
