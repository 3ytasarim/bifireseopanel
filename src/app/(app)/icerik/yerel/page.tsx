import type { Metadata } from "next";
import Link from "next/link";
import type { PageType } from "@prisma/client";
import { Card, DataTable, Metric, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { LOCAL_LABEL, localView } from "@/lib/services/content-view";
import { FilterChips } from "../filter-chips";

export const metadata: Metadata = { title: "İçerik · Yerel sayfalar" };

type Search = Record<string, string | string[] | undefined>;
const int = (v: number) => v.toLocaleString("tr-TR");
const SLUG: Record<string, PageType> = { il: "PROVINCE", ilce: "DISTRICT", hizmet: "SERVICE" };

export default async function LocalPagesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const slug = typeof sp.tur === "string" ? sp.tur : "";
  const type = SLUG[slug] ?? null;
  const v = await localView(project.id, type);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {v.summary.map((s) => (
          <Metric
            key={s.type}
            label={`${LOCAL_LABEL[s.type]} sayfaları`}
            value={int(s.pages)}
            hint={v.hasGsc ? `${int(s.clicks)} tıklama · ${int(s.impressions)} gösterim · ${int(s.noImpressions ?? 0)} sayfa hiç gösterim almadı` : "Search Console bağlanınca tıklama/gösterim"}
          />
        ))}
      </div>
      <Card
        title="En çok tıklanan yerel sayfalar"
        description={v.hasGsc ? `Search Console, son 28 gün (son veri günü ${fmtDate(v.gscLast)}). İlk 50.` : "Search Console bağlı değil; sayfalar adrese göre sıralı."}
        actions={!v.hasGsc ? <TextLink href="/kaynaklar">Veri Kaynakları →</TextLink> : undefined}
      >
        <div className="mb-3">
          <FilterChips
            label="Sayfa türü"
            items={Object.entries(SLUG).map(([s, t]) => ({ href: slug === s ? "/icerik/yerel" : `/icerik/yerel?tur=${s}`, label: LOCAL_LABEL[t]!, active: slug === s }))}
          />
        </div>
        <DataTable
          label="Yerel sayfalar"
          empty="Bu türde sayfa yok."
          head={["Sayfa", "Tür", "Tıklama", "Gösterim"]}
          rows={v.list.map((p) => [
            <Link key="u" href={`/sayfalar/${p.id}`} className="block max-w-96 truncate font-semibold text-accent-ink underline-offset-4 hover:underline" title={p.path}>
              {p.title ?? p.path}
            </Link>,
            LOCAL_LABEL[p.type] ?? p.type,
            <span key="c" className="tabular">{p.gsc ? int(p.gsc.clicks) : "—"}</span>,
            <span key="i" className="tabular">{p.gsc ? int(p.gsc.impressions) : "—"}</span>,
          ])}
        />
      </Card>
    </div>
  );
}
