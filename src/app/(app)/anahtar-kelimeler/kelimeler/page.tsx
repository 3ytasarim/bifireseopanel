import type { Metadata } from "next";
import Link from "next/link";
import type { KeywordSource } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, btn, Card, cn, DataTable, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { normalizeKeyword } from "@/lib/serp/core";
import { topQueries } from "@/lib/services/google-stats";
import { ACTIVE_KEYWORD_MAX, weeklyCostFor } from "@/lib/services/keywords";
import { pathOf } from "@/lib/site/url";
import { addFromGsc, deleteKeyword, setKeywordActive } from "../actions";
import { KeywordTabs } from "../tabs";
import { AddKeywordForm, BulkKeywordForm, EditKeywordForm, GROUP_LIST_ID, PATH_LIST_ID } from "./forms";

export const metadata: Metadata = { title: "Kelime yönetimi" };

const SOURCE_TEXT: Record<KeywordSource, string> = { MANUAL: "Elle", BULK: "Toplu", GSC: "Search Console", LABS: "Kelime fırsatı" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;

export default async function KeywordAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const editId = one(sp.edit);
  const showPassive = one(sp.durum) === "pasif";

  const [keywords, groups, paths, activeCount, gsc] = await Promise.all([
    prisma.keyword.findMany({
      where: { projectId: project.id, active: !showPassive },
      include: { group: { select: { name: true } }, targetPage: { select: { url: true } }, _count: { select: { serpTasks: true } } },
      orderBy: [{ group: { name: "asc" } }, { normalized: "asc" }],
    }),
    prisma.keywordGroup.findMany({ where: { projectId: project.id }, orderBy: { name: "asc" }, select: { name: true } }),
    isAdmin ? prisma.page.findMany({ where: { projectId: project.id, status: "PUBLISHED" }, orderBy: [{ type: "asc" }, { path: "asc" }], select: { path: true }, take: 2000 }) : [],
    prisma.keyword.count({ where: { projectId: project.id, active: true } }),
    isAdmin ? topQueries(project.id, { take: 300 }) : null,
  ]);
  const passiveCount = await prisma.keyword.count({ where: { projectId: project.id, active: false } });
  const weekly = await weeklyCostFor(project.id, activeCount);
  const editing = editId ? await prisma.keyword.findFirst({ where: { id: editId, projectId: project.id }, include: { group: true, targetPage: { select: { url: true } } } }) : null;

  // Search Console önerisi: gösterimi en yüksek, takipte olmayan 50 sorgu.
  const tracked = new Set((await prisma.keyword.findMany({ where: { projectId: project.id }, select: { normalized: true } })).map((k) => k.normalized));
  const suggestions = (gsc?.rows ?? [])
    .filter((r) => !tracked.has(normalizeKeyword(r.query)))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 50);

  return (
    <>
      <PageHeader eyebrow="Sıralama" title="Anahtar Kelimeler" description="Takip edilen kelimeleri buradan yönetirsiniz. Aktif kelimeler her pazar 03:00'te ölçülür; pasif kelimelerin geçmişi korunur." />
      <KeywordTabs active="kelimeler" />

      {isAdmin ? (
        <>
          <datalist id={GROUP_LIST_ID}>
            {groups.map((g) => (
              <option key={g.name} value={g.name} />
            ))}
          </datalist>
          <datalist id={PATH_LIST_ID}>
            {paths.map((p) => (
              <option key={p.path} value={p.path} />
            ))}
          </datalist>
        </>
      ) : null}

      {isAdmin && editing ? (
        <Card
          className="mb-4"
          title={`Düzenle: ${editing.text}`}
          actions={
            <Link href="/anahtar-kelimeler/kelimeler" className={cn(btn.base, btn.ghost)}>
              Kapat
            </Link>
          }
        >
          <EditKeywordForm id={editing.id} value={{ group: editing.group?.name ?? "", target: editing.targetPage ? pathOf(editing.targetPage.url) : "", note: editing.note ?? "" }} />
        </Card>
      ) : null}

      {isAdmin ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <Card title="Kelime ekle">
            <AddKeywordForm />
          </Card>
          <Card title="Toplu yapıştır">
            <BulkKeywordForm />
          </Card>
        </div>
      ) : null}

      <Card
        title={showPassive ? "Pasif kelimeler" : "Aktif kelimeler"}
        description={`${activeCount}/${ACTIVE_KEYWORD_MAX} aktif · haftalık ölçüm maliyeti ≈ ${weekly.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} USD`}
        actions={
          <Link href={showPassive ? "/anahtar-kelimeler/kelimeler" : "/anahtar-kelimeler/kelimeler?durum=pasif"} className={cn(btn.base, btn.secondary)}>
            {showPassive ? "Aktifleri göster" : `Pasifleri göster (${passiveCount})`}
          </Link>
        }
      >
        <DataTable
          head={["Kelime", "Grup", "Hedef URL", "Kaynak", "Eklenme", "Son ölçüm", ...(isAdmin ? ["İşlem"] : [])]}
          empty={showPassive ? "Pasif kelime yok." : "Henüz kelime yok. Yukarıdan ekleyin."}
          rows={keywords.map((k) => [
            <div key="k" className="min-w-36">
              <span className="font-semibold break-words">{k.text}</span>
              {k.note ? <p className="mt-0.5 text-xs text-muted">{k.note}</p> : null}
            </div>,
            k.group ? <Badge key="g">{k.group.name}</Badge> : <span key="g" className="text-muted">—</span>,
            k.targetPage ? (
              <span key="t" className="break-all">
                {pathOf(k.targetPage.url)}
              </span>
            ) : (
              <span key="t" className="text-muted">—</span>
            ),
            <span key="s" className="text-muted">
              {SOURCE_TEXT[k.source]}
            </span>,
            <span key="c" className="whitespace-nowrap">
              {fmtDate(k.createdAt)}
            </span>,
            <span key="m" className="whitespace-nowrap">
              {k.lastMeasuredAt ? fmtDate(k.lastMeasuredAt) : <Badge tone="info">Bekliyor</Badge>}
            </span>,
            ...(isAdmin
              ? [
                  <div key="a" className="flex flex-wrap items-start gap-2">
                    <Link href={`/anahtar-kelimeler/kelimeler?edit=${k.id}`} className={cn(btn.base, btn.secondary)}>
                      Düzenle
                    </Link>
                    <ActionForm inline action={setKeywordActive.bind(null, k.id, !k.active)} label={k.active ? "Pasife al" : "Aktif yap"} variant="ghost" />
                    {k._count.serpTasks === 0 ? <ActionForm inline action={deleteKeyword.bind(null, k.id)} label="Sil" variant="danger" confirm={`"${k.text}" silinsin mi?`} /> : null}
                  </div>,
                ]
              : []),
          ])}
        />
      </Card>

      {isAdmin ? (
        <Card className="mt-4" title="Search Console'dan öner" description="Sitenin gösterim aldığı, takipte olmayan sorgular (son 4 hafta, gösterime göre ilk 50).">
          {!gsc ? (
            <Notice tone="info">Search Console bağlanınca burada öneriler çıkar.</Notice>
          ) : suggestions.length === 0 ? (
            <Notice tone="success">Gösterim alan sorguların hepsi takipte.</Notice>
          ) : (
            <ActionForm action={addFromGsc} label="Seçilenleri takibe al" variant="secondary">
              <DataTable
                head={[<span key="s" className="sr-only">Seç</span>, "Sorgu", "Gösterim", "Tıklama", "Ort. konum"]}
                rows={suggestions.map((r) => [
                  <input key="c" type="checkbox" name="q" value={r.query} aria-label={`${r.query} seç`} className="size-5 accent-[var(--accent)]" />,
                  <span key="q" className="font-semibold break-words">
                    {r.query}
                  </span>,
                  <span key="i" className="tabular">
                    {r.impressions.toLocaleString("tr-TR")}
                  </span>,
                  <span key="t" className="tabular">
                    {r.clicks.toLocaleString("tr-TR")}
                  </span>,
                  <span key="p" className="tabular">
                    {r.position === null ? "—" : r.position.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                  </span>,
                ])}
              />
              <label className="flex max-w-sm flex-col gap-1.5 text-[13px] font-semibold">
                Grup (seçilenlere)
                <input name="group" list={GROUP_LIST_ID} maxLength={40} className={inputClass} autoComplete="off" />
              </label>
            </ActionForm>
          )}
        </Card>
      ) : null}
    </>
  );
}
