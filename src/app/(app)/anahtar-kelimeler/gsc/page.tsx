import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { inputClass } from "@/components/ui/input-class";
import { btn, Card, cn, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { fmtPct, fmtPos, topQueries } from "@/lib/services/google-stats";
import { pathOf } from "@/lib/site/url";
import { KeywordTabs } from "../tabs";

const mod = MODULES["anahtar-kelimeler"];
export const metadata: Metadata = { title: "Search Console sorguları" };

export default async function GscQueriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim().slice(0, 100) ?? "";
  const data = await topQueries(project.id, { q: q || undefined, take: 200 });
  const pages = data ? new Map((await prisma.page.findMany({ where: { projectId: project.id, url: { in: data.rows.map((r) => r.topUrl).filter((u): u is string => Boolean(u)) } }, select: { id: true, url: true } })).map((p) => [p.url, p.id])) : new Map<string, string>();

  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description="Search Console'da sitenin göründüğü sorgular. Ortalama konum Google'ın bildirdiği gösterim ağırlıklı değerdir; takip edilen kelimelerin anlık sırası Sıralama sekmesindedir." />
      <KeywordTabs active="gsc" />
      <Card
        title="Search Console sorguları"
        description={data ? `Son 4 tamamlanmış hafta: ${fmtDate(data.from)} – ${fmtDate(data.to)} · tıklamaya göre ilk 200 · Google düşük hacimli sorguları gizler` : undefined}
      >
        <form method="get" className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px] font-semibold">
            Sorgu ara
            <input name="q" defaultValue={q} placeholder="ör. bioetanol" className={inputClass} />
          </label>
          <button type="submit" className={cn(btn.base, btn.secondary)}>
            Ara
          </button>
          {q ? (
            <Link href="/anahtar-kelimeler/gsc" className={cn(btn.base, btn.ghost)}>
              Temizle
            </Link>
          ) : null}
        </form>
        {!data ? (
          <EmptyState icon={<Search aria-hidden className="size-6" />} title="Sorgu verisi yok">
            Search Console bağlandığında ilk senkronda son 16 hafta çekilir.
          </EmptyState>
        ) : (
          <DataTable
            head={["Sorgu", "Tıklama", "Gösterim", "CTR", "Ort. konum", "En çok gösterim alan sayfa"]}
            empty="Bu aramayla sorgu yok."
            rows={data.rows.map((r) => [
              <span key="q" className="font-semibold break-words">{r.query}</span>,
              <span key="c" className="tabular">{r.clicks.toLocaleString("tr-TR")}</span>,
              <span key="i" className="tabular">{r.impressions.toLocaleString("tr-TR")}</span>,
              <span key="t" className="tabular">{fmtPct(r.ctr)}</span>,
              <span key="p" className="tabular">{fmtPos(r.position)}</span>,
              r.topUrl ? (
                pages.get(r.topUrl) ? (
                  <Link key="u" href={`/sayfalar/${pages.get(r.topUrl)}`} className="break-all text-accent-ink underline-offset-4 hover:underline">
                    {pathOf(r.topUrl)}
                  </Link>
                ) : (
                  <span key="u" className="break-all text-muted">{pathOf(r.topUrl)}</span>
                )
              ) : (
                <span key="u">—</span>
              ),
            ])}
          />
        )}
      </Card>
    </>
  );
}
