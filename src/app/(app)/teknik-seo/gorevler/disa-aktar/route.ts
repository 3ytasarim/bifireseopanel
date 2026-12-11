import { requireActor } from "@/lib/auth/guard";
import { csvResponse, csvText } from "@/lib/export/csv";
import { getProject } from "@/lib/project";
import { prisma } from "@/lib/db";
import { fromParams, taskFilter, taskWhere } from "@/lib/services/list-filters";
import { activeUsers } from "@/lib/services/tasks";
import { TASK_PRIORITY_VIEW, TASK_SOURCE_LABEL, TASK_STATUS_VIEW } from "@/lib/tasks/core";

export const dynamic = "force-dynamic";

/** Görevler, ekrandaki durum/kaynak/sorumlu filtresiyle aynı (sayfalama olmadan, en fazla 20.000). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const f = taskFilter(fromParams(new URL(req.url).searchParams));
  const [tasks, users] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere(project.id, f, today),
      orderBy: [{ status: "asc" }, { priority: "asc" }, { dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 20_000,
      include: { keyword: { select: { text: true } } },
    }),
    activeUsers(),
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const body = csvText(
    ["Başlık", "Durum", "Öncelik", "Kaynak", "Sorumlu", "Son tarih", "Kelime", "Adresler", "Açıldı", "Uygulandı", "Doğrulandı", "Vazgeçildi", "Vazgeçme nedeni"],
    tasks.map((t) => [
      t.title,
      TASK_STATUS_VIEW[t.status][0],
      TASK_PRIORITY_VIEW[t.priority][0],
      TASK_SOURCE_LABEL[t.source],
      t.assigneeId ? (name.get(t.assigneeId) ?? "") : "",
      t.dueDate,
      t.keyword?.text,
      t.urls.join(" "),
      t.createdAt,
      t.appliedAt,
      t.verifiedAt,
      t.dismissedAt,
      t.dismissReason,
    ]),
  );
  return csvResponse("bifire-gorevler", body);
}
