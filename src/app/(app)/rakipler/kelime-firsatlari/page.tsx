import type { Metadata } from "next";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import type { LabsRun } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, SourceChip, TextLink, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { getProject } from "@/lib/project";
import { opportunityFilter } from "@/lib/services/list-filters";
import { latestBalance } from "@/lib/services/dataforseo-account";
import { labsEstimate, labsOverview } from "@/lib/services/labs";
import { dataForSeoConfigured } from "@/lib/services/serp";
import { addOpportunityToKeywords, addOpportunityToPlan, labsNow } from "../actions";
import { CompetitorTabs } from "../tabs";

export const metadata: Metadata = { title: "Kelime fırsatları" };

const STATUS: Record<LabsRun["status"], { label: string; tone: Tone }> = {
  RUNNING: { label: "Sürüyor", tone: "info" },
  DONE: { label: "Tamamlandı", tone: "success" },
  PARTIAL: { label: "Kısmen", tone: "warning" },
  FAILED: { label: "Başarısız", tone: "danger" },
};


async function LabsStatus({ projectId, isAdmin }: { projectId: string; isAdmin: boolean }) {
  const [configured, last, schedule, balance, est] = await Promise.all([
    dataForSeoConfigured(projectId),
    prisma.labsRun.findFirst({ where: { projectId }, orderBy: { startedAt: "desc" } }),
    prisma.schedule.findFirst({ where: { projectId, jobType: "labs.opportunities" } }),
    latestBalance(),
    labsEstimate(projectId),
  ]);
  if (!configured) {
    return (
      <Notice tone="warning" title="DataForSEO bağlı değil">
        Kelime fırsatları DataForSEO Labs ile hesaplanır. {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar."}
      </Notice>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2">
        <span className="text-muted">Son hesaplama</span>
        {last ? (
          <>
            <span className="font-semibold">{fmtDateTime(last.finishedAt ?? last.startedAt)}</span>
            <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>
            <span className="tabular text-muted">{fmtUsd(Number(last.actualUsd), 4)}</span>
          </>
        ) : (
          <span className="font-semibold">Henüz yok</span>
        )}
      </span>
      {schedule ? (
        <span>
          <span className="text-muted">Zamanlı </span>
          <span className="font-semibold">{schedule.enabled ? `${describeSchedule(schedule)} · sonraki ${fmtDateTime(schedule.nextRunAt)}` : "kapalı"}</span>
        </span>
      ) : null}
      <span>
        <span className="text-muted">Rakipler </span>
        <span className="font-semibold">{est.tracked.map((t) => t.domain).join(", ") || "rakip yok"}</span>
      </span>
      <span>
        <span className="text-muted">Bakiye </span>
        <span className="tabular font-semibold">{balance ? fmtUsd(Number(balance.balanceUsd)) : "okunmadı"}</span>
      </span>
      {isAdmin ? (
        <span className="ml-auto">
          <ActionForm inline action={labsNow} label="Şimdi hesapla" pendingText="Başlatılıyor…" variant="secondary" confirm={`Kelime fırsatları şimdi hesaplanır. Tahmini en fazla ${est.estimatedUsd.toFixed(3)} USD. Devam edilsin mi?`} />
        </span>
      ) : null}
      {last?.error ? <span className="basis-full text-danger">{last.error}</span> : null}
    </div>
  );
}

export default async function KeywordGapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const { minVolume, maxDifficulty } = opportunityFilter(sp);
  const o = await labsOverview(project.id, { minVolume, maxDifficulty });
  const filtered = minVolume != null || maxDifficulty != null;
  const exportQs = new URLSearchParams(Object.entries({ hacim: minVolume, zorluk: maxDifficulty }).filter((e): e is [string, number] => e[1] != null).map(([k, v]) => [k, String(v)]));

  return (
    <>
      <PageHeader
        eyebrow="Rakipler & Bağlantılar"
        title="Kelime fırsatları"
        description="Takip edilen rakiplerin Google'da ilk 20'de olduğu, Bifire'ın ilk 100'de görünmediği kelimeler. Sıra ve hacim DataForSEO Labs veritabanının tahminidir (canlı ölçüm değil); takibe aldığınız kelime haftalık ölçümle doğrulanır."
        actions={
          o ? (
            <a href={`/rakipler/kelime-firsatlari/disa-aktar${exportQs.size ? `?${exportQs}` : ""}`} className={cn(btn.base, btn.secondary)}>
              CSV indir
            </a>
          ) : null
        }
      />
      <CompetitorTabs active="kelime" />
      <div className="mb-4">
        <LabsStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      {!o ? (
        <EmptyState icon={<Lightbulb aria-hidden className="size-6" />} title="Henüz hesaplanmadı">
          Her ayın 4&apos;ünde hesaplanır (5 rakiple en fazla ≈ 0,49 USD). En az 1 aktif rakip gerekir.
        </EmptyState>
      ) : (
        <Card
          title={`${o.opps.length}${filtered ? ` / ${o.total}` : ""} fırsat`}
          description={`Hesaplama ${fmtDate(o.run.startedAt)} · Bifire ${o.run.selfRanked ?? "?"} kelimede ilk 100'de · önce daha çok rakibin sıralandığı, sonra hacmi yüksek kelimeler. Rakip marka adları elenir.`}
        >
          <form method="get" className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              En az aylık hacim
              <input name="hacim" type="number" min={0} defaultValue={minVolume} placeholder="ör. 50" className={cn(inputClass, "sm:w-40")} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              En fazla zorluk (0–100)
              <input name="zorluk" type="number" min={0} max={100} defaultValue={maxDifficulty} placeholder="ör. 40" className={cn(inputClass, "sm:w-40")} />
            </label>
            <button type="submit" className={cn(btn.base, btn.secondary)}>
              Süz
            </button>
            {filtered ? (
              <Link href="/rakipler/kelime-firsatlari" className={cn(btn.base, btn.ghost)}>
                Temizle
              </Link>
            ) : null}
          </form>
          <DataTable
            head={["Kelime", "Hacim", "Zorluk", "Rakip sıraları", ...(isAdmin ? ["İşlem"] : [])]}
            empty="Bu süzgeçle fırsat yok."
            rows={o.opps.map((op) => {
              const ranks = (op.ranks ?? {}) as Record<string, { rank: number; url: string | null }>;
              const tracked = o.tracked.has(op.normalized);
              return [
                <span key="k" className="break-words">
                  <span className="font-semibold">{op.keyword}</span>
                  {tracked ? (
                    <span className="ml-2 inline-block align-middle">
                      <Badge tone="success">takipte</Badge>
                    </span>
                  ) : null}
                  {op.addedPlanAt ? (
                    <span className="ml-2 inline-block align-middle">
                      <Badge tone="info">takvimde</Badge>
                    </span>
                  ) : null}
                </span>,
                <span key="v" className="tabular">{op.searchVolume?.toLocaleString("tr-TR") ?? "—"}</span>,
                <span key="d" className={cn("tabular", (op.difficulty ?? 0) >= 60 && "text-danger")}>{op.difficulty ?? "—"}</span>,
                <span key="r" className="text-[13px]">
                  {op.competitorIds.map((id) => `${o.names.get(id) ?? "?"} #${ranks[id]?.rank ?? "?"}`).join(", ")}
                </span>,
                ...(isAdmin
                  ? [
                      <span key="a" className="flex flex-wrap gap-2">
                        {!tracked ? <ActionForm inline action={addOpportunityToKeywords.bind(null, op.id)} label="Takibe al" pendingText="Ekleniyor…" variant="secondary" /> : null}
                        {!op.addedPlanAt ? <ActionForm inline action={addOpportunityToPlan.bind(null, op.id)} label="Takvime ekle" pendingText="Ekleniyor…" variant="ghost" /> : null}
                      </span>,
                    ]
                  : []),
              ];
            })}
          />
          <p className="mt-3 text-xs text-muted">Zorluk: Labs&apos;ın 0–100 ölçeği (60 ve üstü kırmızı). “Takibe al” kelimeyi haftalık sıralama ölçümüne ekler (ölçüm maliyeti artar).</p>
          <div className="mt-3">
            <SourceChip source="DataForSEO Labs" kind="Sağlayıcı ölçümü" at={fmtDate(o.run.startedAt)} />
          </div>
        </Card>
      )}
    </>
  );
}
