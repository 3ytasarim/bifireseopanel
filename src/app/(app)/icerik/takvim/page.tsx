import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Download } from "lucide-react";
import type { PlanStage, Prisma } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { STAGE_LABEL, STAGE_ORDER } from "@/lib/services/content-plan";
import { importContentPlan } from "../../ayarlar/actions";
import { STAGE_TONE } from "../../sayfalar/labels";
import { APPROACH_SHORT } from "@/lib/content/core";
import { planFlags } from "@/lib/services/content-view";

export const metadata: Metadata = { title: "İçerik · Takvim" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ContentCalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const stage = (STAGE_ORDER as string[]).includes(one(sp.asama)) ? (one(sp.asama) as PlanStage) : null;
  const overdueOnly = one(sp.filtre) === "geciken";
  const today = new Date(new Date().toISOString().slice(0, 10));

  const where: Prisma.ContentPlanItemWhereInput = {
    projectId: project.id,
    ...(stage ? { stage } : {}),
    ...(overdueOnly ? { stage: { in: ["PLANNED", "WRITTEN"] }, plannedDate: { lt: today } } : {}),
  };
  const [byStage, overdue, items] = await Promise.all([
    prisma.contentPlanItem.groupBy({ by: ["stage"], where: { projectId: project.id }, _count: true }),
    prisma.contentPlanItem.count({ where: { projectId: project.id, stage: { in: ["PLANNED", "WRITTEN"] }, plannedDate: { lt: today } } }),
    prisma.contentPlanItem.findMany({ where, orderBy: [{ plannedDate: { sort: "asc", nulls: "last" } }, { no: "asc" }], include: { plannedLinks: true, page: { select: { id: true, path: true, publishedAt: true, siteUpdatedAt: true, firstSeenAt: true } } }, take: 500 }),
  ]);
  const count = new Map(byStage.map((r) => [r.stage, r._count]));
  const total = byStage.reduce((a, r) => a + r._count, 0);
  const isAdmin = actor.role === "ADMIN";
  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ asama: stage, filtre: overdueOnly ? "geciken" : null, ...patch })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/icerik/takvim?${s}` : "/icerik/takvim";
  };

  return (
    <>
      <p className="mb-4 max-w-3xl text-[13px] text-muted">
        Takvimde olmak yayında sayılmaz: her yazının aşaması siteden izlenir (sitede taslak → Yazıldı, yayına girince → Yayında; İndekslendi ve Trafik alıyor Search Console ile). &quot;Güncellendi&quot; ve &quot;Bağlantılar tamam&quot; ayrı işaretlerdir; ikisi de veriden türetilir.
      </p>

      {isAdmin ? (
        <Card
          title="Takvimi içe aktar"
          description="Excel'de hazırlanan takvimi CSV olarak yükleyin. Aynı numaralı yazılar güncellenir, dosyada olmayanlara dokunulmaz. Hatalı satır varsa hiçbir şey yazılmaz."
          className="mb-4"
          actions={
            <Link href="/icerik/takvim/sablon" prefetch={false} className={cn(btn.base, btn.ghost)}>
              <Download aria-hidden className="size-4" /> Şablon
            </Link>
          }
        >
          <ActionForm action={importContentPlan} label="Yükle ve içe aktar" pendingText="İçe aktarılıyor…" variant="primary">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
              CSV dosyası
              <input type="file" name="file" accept=".csv,text/csv" required className={cn(inputClass, "py-2")} />
            </label>
            <p className="text-xs text-muted">
              Sütunlar: No, Başlık (zorunlu) · Hedef kelime · Hedef URL · Kategori · Plan tarihi (15.01.2027) · İç bağlantılar (&quot;|&quot; ile; yol ya da rehber no) · Yaklaşım (1–5 ya da Fiyat, Güvenlik…) · Not
            </p>
          </ActionForm>
        </Card>
      ) : null}

      {!total ? (
        <EmptyState icon={<CalendarDays aria-hidden className="size-6" />} title="Takvim henüz yüklenmedi">
          {isAdmin ? "Şablonu indirip doldurun, sonra yukarıdan yükleyin." : "Yönetici takvimi yüklediğinde burada görünür."}
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
            {STAGE_ORDER.map((s) => (
              <Link key={s} href={href({ asama: stage === s ? null : s, filtre: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
                <Metric label={STAGE_LABEL[s]} value={(count.get(s) ?? 0).toLocaleString("tr-TR")} hint={s === "INDEXED" || s === "TRAFFIC" ? "Search Console ile" : undefined} />
              </Link>
            ))}
            <Link href={href({ filtre: overdueOnly ? null : "geciken", asama: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
              <Metric label="Tarihi geçmiş" value={overdue.toLocaleString("tr-TR")} hint="Plan tarihi geçti, yayında değil" />
            </Link>
          </div>

          <Card>
            {stage || overdueOnly ? (
              <div className="mb-3 flex flex-wrap gap-2">
                <Link href="/icerik/takvim" className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 text-[13px] font-semibold text-accent-ink">
                  {stage ? STAGE_LABEL[stage] : "Tarihi geçmiş"} ✕
                </Link>
              </div>
            ) : null}
            <DataTable
              label="İçerik takvimi"
              head={["No", "Başlık", "Yaklaşım", "Hedef kelime", "Plan tarihi", "Aşama", "Planlanan bağlantılar"]}
              empty="Bu filtreyle yazı yok."
              rows={items.map((it) => {
                const late = it.plannedDate && it.plannedDate < today && (it.stage === "PLANNED" || it.stage === "WRITTEN");
                const applied = it.plannedLinks.filter((l) => l.appliedAt).length;
                const flags = planFlags(it);
                return [
                  <span key="n" className="tabular font-semibold">{it.no}</span>,
                  <span key="t" className="flex max-w-sm flex-col gap-0.5">
                    {it.page ? (
                      <Link href={`/sayfalar/${it.page.id}`} className="font-semibold text-accent-ink underline-offset-4 hover:underline">
                        {it.title}
                      </Link>
                    ) : (
                      <span className="font-semibold">{it.title}</span>
                    )}
                    {it.category ? <span className="text-xs text-muted">{it.category}</span> : null}
                  </span>,
                  it.approach ? <Badge key="a" tone="info">{APPROACH_SHORT[it.approach]}</Badge> : <span key="a" className="text-muted">—</span>,
                  <span key="k" className="text-muted">{it.targetKeyword ?? "—"}</span>,
                  <span key="d" className={cn("whitespace-nowrap", late ? "font-semibold text-danger" : "text-muted")}>
                    {fmtDate(it.plannedDate)}
                    {late ? <span className="block text-xs">gecikti</span> : null}
                  </span>,
                  <span key="s" className="inline-flex flex-col items-start gap-1">
                    <Badge tone={STAGE_TONE[it.stage]}>{STAGE_LABEL[it.stage]}</Badge>
                    {flags.updated ? <span className="text-xs text-muted">Güncellendi {fmtDate(flags.updated)}</span> : null}
                  </span>,
                  <span key="l" className="tabular whitespace-nowrap text-muted">
                    {it.plannedLinks.length ? (
                      <span title={it.plannedLinks.map((l) => `${l.appliedAt ? "✓" : "·"} ${l.toPath.startsWith("no:") ? `Rehber ${l.toPath.slice(3)}` : l.toPath}`).join("\n")}>
                        {flags.linksDone ? <Badge tone="success">Bağlantılar tamam</Badge> : `${applied} / ${it.plannedLinks.length} uygulandı`}
                      </span>
                    ) : (
                      "—"
                    )}
                  </span>,
                ];
              })}
            />
            {items.length === 500 ? <p className="mt-3 text-xs text-muted">İlk 500 yazı gösteriliyor.</p> : null}
          </Card>
        </>
      )}
    </>
  );
}
