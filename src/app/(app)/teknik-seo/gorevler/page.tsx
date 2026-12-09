import type { Metadata } from "next";
import Link from "next/link";
import { ListChecks, Plus } from "lucide-react";
import type { Prisma, TaskSource, TaskStatus } from "@prisma/client";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { activeUsers } from "@/lib/services/tasks";
import { pathOf } from "@/lib/site/url";
import { isOverdue, TASK_PRIORITY_VIEW, TASK_SOURCE_LABEL, TASK_STATUS_VIEW } from "@/lib/tasks/core";
import { TechTabs } from "../tabs";

export const metadata: Metadata = { title: "Görevler" };

const PAGE_SIZE = 50;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const STATUS_KEYS: Record<string, TaskStatus[] | null> = {
  aktif: ["OPEN", "APPLIED"],
  acik: ["OPEN"],
  uygulandi: ["APPLIED"],
  dogrulandi: ["VERIFIED"],
  vazgecildi: ["DISMISSED"],
  tumu: null,
};
const STATUS_TABS: [string, string][] = [
  ["aktif", "Yapılacak"],
  ["acik", "Açık"],
  ["uygulandi", "Uygulandı"],
  ["dogrulandi", "Doğrulandı"],
  ["vazgecildi", "Vazgeçildi"],
  ["tumu", "Tümü"],
];

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function TasksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const statusKey = one(sp.durum) in STATUS_KEYS ? one(sp.durum) : "aktif";
  const source = (Object.keys(TASK_SOURCE_LABEL) as TaskSource[]).includes(one(sp.kaynak) as TaskSource) ? (one(sp.kaynak) as TaskSource) : null;
  const assignee = /^[0-9a-f-]{36}$/i.test(one(sp.sorumlu)) ? one(sp.sorumlu) : null;
  const overdueOnly = one(sp.gecikmis) === "1";
  const pageNo = Math.max(1, Number.parseInt(one(sp.s), 10) || 1);
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

  const statuses = STATUS_KEYS[statusKey];
  const where: Prisma.TaskWhereInput = {
    projectId: project.id,
    ...(statuses ? { status: { in: statuses } } : {}),
    ...(source ? { source } : {}),
    ...(assignee ? { assigneeId: assignee } : {}),
    ...(overdueOnly ? { status: "OPEN", dueDate: { lt: today } } : {}),
  };
  const [counts, overdue, verified30, total, tasks, users] = await Promise.all([
    prisma.task.groupBy({ by: ["status"], where: { projectId: project.id }, _count: true }),
    prisma.task.count({ where: { projectId: project.id, status: "OPEN", dueDate: { lt: today } } }),
    prisma.task.count({ where: { projectId: project.id, status: "VERIFIED", verifiedAt: { gte: daysAgo(30) } } }),
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      orderBy: [{ status: "asc" }, { priority: "asc" }, { dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (pageNo - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { keyword: { select: { text: true } } },
    }),
    activeUsers(),
  ]);
  const byStatus = new Map(counts.map((c) => [c.status, c._count]));
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const q = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur = { durum: statusKey === "aktif" ? null : statusKey, kaynak: source, sorumlu: assignee, gecikmis: overdueOnly ? "1" : null, s: null as string | null, ...patch };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/teknik-seo/gorevler?${s}` : "/teknik-seo/gorevler";
  };
  const anyTask = counts.length > 0;

  return (
    <>
      <PageHeader
        eyebrow="Site sağlığı"
        title="Teknik SEO & Görevler"
        description="Bulgular göreve dönüşür: Açık → Uygulandı → Doğrulandı. Tarama sorunları yeniden ölçümle, uyarılar günlük kontrolle kendiliğinden doğrulanır; kelime ve elle açılan görevleri siz doğrularsınız."
        actions={
          isAdmin ? (
            <Link href="/teknik-seo/gorevler/yeni" className={cn(btn.base, btn.accent)}>
              <Plus aria-hidden className="size-4" /> Yeni görev
            </Link>
          ) : null
        }
      />
      <TechTabs active="gorevler" counts={{ tasks: (byStatus.get("OPEN") ?? 0) + (byStatus.get("APPLIED") ?? 0) }} />

      {!anyTask ? (
        <EmptyState icon={<ListChecks aria-hidden className="size-6" />} title="Henüz görev yok">
          Tarama sorunlarının ve günlük uyarıların yanındaki &quot;Görev aç&quot; düğmesiyle, kelime ayrıntısından, rapordaki önerilerden ya da &quot;Yeni görev&quot; ile elle görev açılır.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link href={q({ durum: "acik", gecikmis: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
              <Metric label="Açık" value={byStatus.get("OPEN") ?? 0} />
            </Link>
            <Link href={q({ durum: "uygulandi", gecikmis: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
              <Metric label="Uygulandı, doğrulama bekliyor" value={byStatus.get("APPLIED") ?? 0} />
            </Link>
            <Link href={q({ gecikmis: overdueOnly ? null : "1", durum: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
              <Metric label="Gecikmiş" value={overdue} hint="Bitiş tarihi geçmiş açık görev" />
            </Link>
            <Metric label="Son 30 günde doğrulanan" value={verified30} />
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap gap-2" aria-label="Duruma göre">
              {STATUS_TABS.map(([k, label]) => (
                <Link key={k} href={q({ durum: k === "aktif" ? null : k, gecikmis: null })} className={chip(statusKey === k && !overdueOnly)} aria-current={statusKey === k && !overdueOnly ? "true" : undefined}>
                  {label}
                </Link>
              ))}
              {overdueOnly ? (
                <Link href={q({ gecikmis: null })} className={chip(true)}>
                  Gecikmiş ✕
                </Link>
              ) : null}
            </div>
            <form method="get" className="mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              {statusKey !== "aktif" ? <input type="hidden" name="durum" value={statusKey} /> : null}
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Kaynak
                <select name="kaynak" defaultValue={source ?? ""} className={selectClass}>
                  <option value="">Tümü</option>
                  {Object.entries(TASK_SOURCE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Sorumlu
                <select name="sorumlu" defaultValue={assignee ?? ""} className={selectClass}>
                  <option value="">Tümü</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className={cn(btn.base, btn.secondary)}>
                Uygula
              </button>
            </form>

            <p className="mb-2 text-xs text-muted" aria-live="polite">
              {total.toLocaleString("tr-TR")} görev{total > PAGE_SIZE ? ` · ${pageNo}/${pages}. sayfa` : ""}
            </p>
            <DataTable
              head={["Görev", "Durum", "Öncelik", "Sorumlu", "Bitiş", "Adres"]}
              empty="Bu filtreyle görev yok."
              rows={tasks.map((t) => {
                const late = isOverdue(t, today);
                return [
                  <div key="t" className="min-w-56">
                    <Link href={`/teknik-seo/gorevler/${t.id}`} className="font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
                      {t.title}
                    </Link>
                    <span className="mt-0.5 block text-xs text-muted">
                      {TASK_SOURCE_LABEL[t.source]}
                      {t.keyword ? ` · “${t.keyword.text}”` : ""}
                    </span>
                  </div>,
                  <div key="s" className="flex flex-col items-start gap-1">
                    <Badge tone={TASK_STATUS_VIEW[t.status][1]}>{TASK_STATUS_VIEW[t.status][0]}</Badge>
                    {t.status === "APPLIED" && t.lastCheckNote ? <span className="max-w-56 text-xs text-muted">{t.lastCheckNote}</span> : null}
                  </div>,
                  <Badge key="p" tone={TASK_PRIORITY_VIEW[t.priority][1]}>
                    {TASK_PRIORITY_VIEW[t.priority][0]}
                  </Badge>,
                  <span key="a" className={t.assigneeId ? "" : "text-muted"}>
                    {t.assigneeId ? (userName.get(t.assigneeId) ?? "Pasif kullanıcı") : "—"}
                  </span>,
                  <span key="d" className={cn("whitespace-nowrap", late ? "font-semibold text-danger" : "text-muted")}>
                    {fmtDate(t.dueDate)}
                    {late ? <span className="block text-xs">Gecikmiş</span> : null}
                  </span>,
                  <span key="u" className="break-all text-muted">
                    {t.urls.length ? `${pathOf(t.urls[0])}${t.urls.length > 1 ? ` +${t.urls.length - 1}` : ""}` : "—"}
                  </span>,
                ];
              })}
            />
            {pages > 1 ? (
              <nav aria-label="Sayfalama" className="mt-4 flex items-center justify-between gap-3">
                {pageNo > 1 ? (
                  <Link href={q({ s: String(pageNo - 1) })} className={cn(btn.base, btn.secondary)}>
                    Önceki
                  </Link>
                ) : (
                  <span />
                )}
                {pageNo < pages ? (
                  <Link href={q({ s: String(pageNo + 1) })} className={cn(btn.base, btn.secondary)}>
                    Sonraki
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </Card>
        </>
      )}
    </>
  );
}

const selectClass =
  "min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-fg focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

function chip(active: boolean) {
  return cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
    active ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong bg-surface hover:border-accent",
  );
}
