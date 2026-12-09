import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { RankValue } from "@/components/rank";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, Notice, PageHeader, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { activeUsers, keywordTaskProgress, modeOf } from "@/lib/services/tasks";
import { ISSUE_RULES } from "@/lib/site/issues";
import { pathOf } from "@/lib/site/url";
import { allowedActions, isOverdue, TASK_PRIORITY_VIEW, TASK_SOURCE_LABEL, TASK_STATUS_VIEW, VERIFY_MODE_TEXT } from "@/lib/tasks/core";
import { taskAction, updateTask } from "../actions";
import { DismissForm, TaskForm } from "../forms";

export const metadata: Metadata = { title: "Görev" };

const ACTION_LABEL = {
  apply: "Uygulandı",
  verify: "Doğrulandı olarak işaretle",
  recheck: "Şimdi yeniden ölç",
  unapply: "Geri al (uygulanmadı)",
  reopen: "Yeniden aç",
  dismiss: "Vazgeç",
} as const;

export default async function TaskDetail({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getProject();
  const task = await prisma.task.findFirst({
    where: { id, projectId: project.id },
    include: {
      issue: true,
      alert: true,
      keyword: { select: { id: true, text: true } },
      page: { select: { id: true, path: true, title: true } },
      events: { orderBy: { createdAt: "desc" }, take: 100 },
    },
  });
  if (!task) notFound();

  const mode = modeOf(task);
  const actions = isAdmin ? allowedActions(task.status, mode) : [];
  const [users, progress] = await Promise.all([activeUsers(), keywordTaskProgress(task)]);
  const actorIds = [...new Set([task.createdById, ...task.events.map((e) => e.actorId)].filter((x): x is string => Boolean(x)))];
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...actorIds, task.assigneeId ?? ""].filter(Boolean) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const late = isOverdue(task, today);
  const linkedPages = task.urls.length ? await prisma.page.findMany({ where: { projectId: project.id, url: { in: task.urls } }, select: { id: true, url: true } }) : [];
  const pageIdByUrl = new Map(linkedPages.map((p) => [p.url, p.id]));

  return (
    <>
      <Link href="/teknik-seo/gorevler" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4" /> Görevler
      </Link>
      <PageHeader
        eyebrow={TASK_SOURCE_LABEL[task.source]}
        title={task.title}
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone={TASK_STATUS_VIEW[task.status][1]}>{TASK_STATUS_VIEW[task.status][0]}</Badge>
            <Badge tone={TASK_PRIORITY_VIEW[task.priority][1]}>Öncelik: {TASK_PRIORITY_VIEW[task.priority][0]}</Badge>
            {late ? <Badge tone="danger">Gecikmiş</Badge> : null}
          </div>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          {task.description ? (
            <Card title="Açıklama">
              <p className="text-[13px] break-words whitespace-pre-line">{task.description}</p>
            </Card>
          ) : null}

          <Card title="Doğrulama" description={VERIFY_MODE_TEXT[mode]}>
            <div className="flex flex-col gap-3 text-[13px]">
              {task.lastCheckNote ? (
                <Notice tone={task.status === "VERIFIED" ? "success" : "info"} title={`Son kontrol: ${fmtDateTime(task.lastCheckAt)}`}>
                  {task.lastCheckNote}
                </Notice>
              ) : null}
              {task.issue ? (
                <p>
                  Bağlı sorun: <strong>{ISSUE_RULES[task.issue.type]?.label ?? task.issue.type}</strong> ·{" "}
                  {task.issue.resolvedAt ? <Badge tone="success">Kapandı {fmtDate(task.issue.resolvedAt)}</Badge> : <Badge tone="warning">Açık · son görülme {fmtDate(task.issue.lastSeenAt)}</Badge>}
                </p>
              ) : null}
              {task.alert ? (
                <p>
                  Bağlı uyarı: <strong>{task.alert.title}</strong> · {task.alert.resolvedAt ? <Badge tone="success">Kapandı {fmtDateTime(task.alert.resolvedAt)}</Badge> : <Badge tone="warning">Açık</Badge>}
                </p>
              ) : null}
              {task.source === "CRAWL_ISSUE" && !task.issue ? <p className="text-muted">Bağlı tarama sorunu artık kayıtlı değil; görevi elle kapatın.</p> : null}

              {task.keyword ? (
                <div>
                  <p>
                    Kelime: <TextLink href={`/anahtar-kelimeler/${task.keyword.id}`}>{task.keyword.text}</TextLink>
                  </p>
                  {progress ? (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-96 text-left text-[13px]">
                        <caption className="mb-2 text-left text-xs text-muted">
                          Organik sıra · uygulanma {fmtDate(task.appliedAt)} · {progress.MOBILE.windowDone || progress.DESKTOP.windowDone ? "4 haftalık pencere doldu" : `${Math.max(progress.MOBILE.daysSince, 0)}. gün (pencere 28 gün)`}
                        </caption>
                        <thead className="text-xs text-muted">
                          <tr>
                            <th className="py-1.5 pr-3 font-semibold">Cihaz</th>
                            <th className="py-1.5 pr-3 font-semibold">Önce</th>
                            <th className="py-1.5 pr-3 font-semibold">Sonra</th>
                            <th className="py-1.5 font-semibold">Değişim</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {(["MOBILE", "DESKTOP"] as const).map((d) => {
                            const p = progress[d];
                            return (
                              <tr key={d}>
                                <td className="py-2 pr-3">{d === "MOBILE" ? "Mobil" : "Masaüstü"}</td>
                                <td className="py-2 pr-3">{p.before ? <RankValue position={p.before.position} delta={null} hasPrev={false} notFound="100+" /> : <span className="text-muted">ölçüm yok</span>}</td>
                                <td className="py-2 pr-3">{p.after ? <RankValue position={p.after.position} delta={null} hasPrev={false} notFound="100+" /> : <span className="text-muted">sonraki ölçüm bekleniyor</span>}</td>
                                <td className="tabular py-2 font-semibold">{p.change === null ? "—" : p.change > 0 ? <span className="text-success">▲ {p.change}</span> : p.change < 0 ? <span className="text-danger">▼ {-p.change}</span> : "Aynı"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : task.status === "OPEN" ? (
                    <p className="mt-1 text-xs text-muted">Uygulandı işaretlenince sonraki 4 haftanın sıra değişimi burada görünür.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Card>

          {isAdmin && actions.length ? (
            <Card title="İşlem">
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start gap-3">
                  {actions
                    .filter((a) => a !== "dismiss")
                    .map((a) => (
                      <ActionForm
                        key={a}
                        inline
                        action={taskAction.bind(null, task.id, a)}
                        label={ACTION_LABEL[a]}
                        variant={a === "apply" || a === "verify" ? "accent" : "secondary"}
                        pendingText={a === "apply" && mode === "recrawl" ? "Yeniden ölçülüyor…" : a === "recheck" ? "Ölçülüyor…" : "Kaydediliyor…"}
                      />
                    ))}
                </div>
                {actions.includes("dismiss") ? (
                  <details className="rounded-xl border border-line p-3">
                    <summary className="min-h-9 cursor-pointer text-[13px] font-semibold">Bu görevden vazgeç…</summary>
                    <div className="mt-3">
                      <DismissForm action={taskAction.bind(null, task.id, "dismiss")} />
                    </div>
                  </details>
                ) : null}
              </div>
            </Card>
          ) : null}

          {isAdmin ? (
            <Card title="Düzenle">
              <TaskForm
                action={updateTask.bind(null, task.id)}
                value={{
                  title: task.title,
                  description: task.description ?? "",
                  priority: task.priority,
                  assigneeId: task.assigneeId ?? "",
                  dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : "",
                  urls: task.urls.join("\n"),
                }}
                users={users}
                urlsLocked={Boolean(task.issueId || task.alertId)}
                submitLabel="Kaydet"
              />
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          <Card title="Bilgiler">
            <dl className="flex flex-col gap-3 text-[13px]">
              <Item k="Sorumlu" v={task.assigneeId ? (names.get(task.assigneeId) ?? "Pasif kullanıcı") : "Atanmadı"} />
              <Item k="Bitiş tarihi" v={fmtDate(task.dueDate)} />
              <Item k="Açan" v={task.createdById ? (names.get(task.createdById) ?? "—") : "Sistem"} />
              <Item k="Açıldı" v={fmtDateTime(task.createdAt)} />
              {task.appliedAt ? <Item k="Uygulandı" v={fmtDateTime(task.appliedAt)} /> : null}
              {task.verifiedAt ? <Item k="Doğrulandı" v={fmtDateTime(task.verifiedAt)} /> : null}
              {task.dismissedAt ? <Item k="Vazgeçildi" v={`${fmtDateTime(task.dismissedAt)} · ${task.dismissReason ?? ""}`} /> : null}
            </dl>
          </Card>

          <Card title={`Bağlı adresler (${task.urls.length})`}>
            {task.urls.length ? (
              <ul className="flex flex-col gap-1.5 text-[13px]">
                {task.urls.map((u) => (
                  <li key={u} className="break-all">
                    {pageIdByUrl.get(u) ? <TextLink href={`/sayfalar/${pageIdByUrl.get(u)}`}>{pathOf(u)}</TextLink> : pathOf(u)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">Bağlı adres yok.</p>
            )}
          </Card>

          <Card title="Geçmiş">
            <ol className="flex flex-col divide-y divide-line text-[13px]">
              {task.events.map((e) => (
                <li key={e.id} className="py-2.5">
                  <p className="font-semibold">
                    {e.fromStatus && e.toStatus && e.fromStatus !== e.toStatus ? `${TASK_STATUS_VIEW[e.fromStatus][0]} → ${TASK_STATUS_VIEW[e.toStatus][0]}` : e.toStatus && !e.fromStatus ? "Açıldı" : "Kontrol"}
                  </p>
                  {e.note ? <p className="break-words text-muted">{e.note}</p> : null}
                  <p className="text-xs text-muted">
                    {fmtDateTime(e.createdAt)} · {e.actorId ? (names.get(e.actorId) ?? "Kullanıcı") : "Sistem"}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="mt-0.5 break-words">{v}</dd>
    </div>
  );
}
