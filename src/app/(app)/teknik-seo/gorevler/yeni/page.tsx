import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, Notice, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { readReport, reportActions } from "@/lib/services/reports";
import { activeUsers } from "@/lib/services/tasks";
import { createTaskAction } from "../actions";
import { TaskForm, type TaskFormValue } from "../forms";

export const metadata: Metadata = { title: "Yeni görev" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f-]{36}$/i;

/** Rapor önerisindeki maddelerden yolları çıkarır ("Title eksik: /x", "/y · 120 gösterim"). */
function pathsIn(items: string[]) {
  const out: string[] = [];
  for (const i of items) for (const m of i.matchAll(/(?:^|\s)(\/[^\s·,]*)/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out.slice(0, 20);
}

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const project = await getProject();
  const sp = await searchParams;
  const users = await activeUsers();

  let value: TaskFormValue = { title: "", description: "", priority: "MEDIUM", assigneeId: "", dueDate: "", urls: "" };
  let hidden: Record<string, string> = { source: "MANUAL" };
  let context: string | null = null;
  let back = { href: "/teknik-seo/gorevler", label: "Görevler" };

  const kwId = one(sp.kelime);
  const reportId = one(sp.rapor);
  const pageId = one(sp.sayfa);
  const gapId = one(sp.firsat);
  if (UUID.test(kwId)) {
    const kw = await prisma.keyword.findFirst({ where: { id: kwId, projectId: project.id }, include: { targetPage: { select: { url: true } } } });
    if (kw) {
      value = { ...value, title: `“${kw.text}” sıralamasını iyileştir`, urls: kw.targetPage?.url ?? "" };
      hidden = { source: "KEYWORD", keywordId: kw.id };
      context = `Kelime: “${kw.text}”. Uygulandı işaretlendikten sonraki 4 haftada sıra değişimi görevde gösterilir; sonucu görünce Doğrulandı olarak işaretlersiniz.`;
      back = { href: `/anahtar-kelimeler/${kw.id}`, label: kw.text };
    }
  } else if (UUID.test(reportId)) {
    const report = await prisma.report.findFirst({ where: { id: reportId, projectId: project.id } });
    const idx = Number.parseInt(one(sp.is), 10);
    const stored = report ? readReport(report.kind, report.data) : null;
    const action = stored ? reportActions(stored)[idx] : undefined;
    if (report && stored && action) {
      const period = stored.data.period;
      const source = stored.kind === "MONTHLY" ? `${period.start.slice(0, 7)} aylık raporu` : stored.kind === "GENERAL" ? `${period.start} genel analizi` : `${period.start} – ${period.end} haftalık raporu`;
      value = { ...value, title: action.title, description: [action.why, "", ...action.items.map((i) => `• ${i}`), "", `Kaynak: ${source}`].join("\n"), urls: pathsIn(action.items).join("\n") };
      hidden = { source: "REPORT" };
      context = "Rapordaki önerilen işten açılıyor. Otomatik doğrulama yok; sonucu görünce Doğrulandı olarak işaretlersiniz.";
      back = { href: `/raporlar/${report.id}`, label: "Rapor" };
    }
  } else if (UUID.test(gapId)) {
    const gap = await prisma.backlinkGap.findFirst({ where: { id: gapId, run: { projectId: project.id } } });
    if (gap) {
      const comps = await prisma.competitor.findMany({ where: { id: { in: gap.competitorIds } }, select: { name: true, domain: true } });
      value = {
        ...value,
        title: `Bağlantı fırsatı: ${gap.domain}`,
        description: [`${gap.domain} (rank ${gap.rank ?? "?"}) şu rakiplere bağlantı veriyor, Bifire'a vermiyor:`, ...comps.map((c) => `• ${c.name} (${c.domain})`), "", "Sitenin içerik türüne bakın (rehber, dizin, haber, tedarikçi listesi…) ve Bifire için uygun bir yol belirleyin."].join("\n"),
        priority: "LOW",
      };
      context = "Bağlantı fırsatından açılıyor. Otomatik doğrulama yok; bağlantı alınınca haftalık backlink çekiminde yeni alan adı olarak görünür, sonra Doğrulandı olarak işaretlersiniz.";
      back = { href: "/rakipler/firsatlar", label: "Bağlantı fırsatları" };
    }
  } else if (UUID.test(pageId)) {
    const page = await prisma.page.findFirst({ where: { id: pageId, projectId: project.id }, select: { id: true, url: true, title: true, path: true } });
    if (page) {
      value = { ...value, urls: page.url };
      back = { href: `/sayfalar/${page.id}`, label: page.title ?? page.path };
    }
  }

  return (
    <>
      <Link href={back.href} className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4" /> {back.label}
      </Link>
      <PageHeader eyebrow="Görevler" title="Yeni görev" description="Tarama sorunları ve uyarılar için ilgili satırdaki “Görev aç” düğmesini kullanın; onlar kendiliğinden doğrulanır." />
      <Card className="max-w-3xl">
        {context ? (
          <div className="mb-4">
            <Notice tone="info">{context}</Notice>
          </div>
        ) : null}
        <TaskForm action={createTaskAction} value={value} users={users} hidden={hidden} submitLabel="Görevi aç" />
      </Card>
    </>
  );
}
