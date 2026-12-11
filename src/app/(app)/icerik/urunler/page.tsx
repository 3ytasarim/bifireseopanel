import type { Metadata } from "next";
import Link from "next/link";
import { Card, DataTable, Metric, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { PRODUCT_GROUP_LABEL } from "@/lib/content/core";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { productGroupsView } from "@/lib/services/content-view";

export const metadata: Metadata = { title: "İçerik · Ürün grupları" };

const int = (v: number) => v.toLocaleString("tr-TR");
const TYPE_LABEL: Record<string, string> = { CATEGORY: "Kategori", PRODUCT: "Ürün", MODEL: "Model" };

export default async function ProductGroupsPage() {
  await requireActor();
  const project = await getProject();
  const v = await productGroupsView(project.id);
  const g = (n: number) => (v.hasGsc ? int(n) : "—");
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-[13px] text-muted">
        Gruplar sitedeki adres ve kategoriden türetilir: adında &quot;odunlu&quot; geçenler Odunlu, elektrikli şömine bölümü Elektrikli, kalanı (bioetanol, barbekü, bahçe, aksesuar) Diğer.{" "}
        {v.hasGsc ? `Tıklama ve gösterim: Search Console, son 28 gün (son veri günü ${fmtDate(v.gscLast)}).` : <>Tıklama ve gösterim Search Console bağlanınca dolar (<TextLink href="/kaynaklar">Veri Kaynakları</TextLink>).</>}
      </p>
      {!v.groups.length ? <p className="text-[13px] text-muted">Envanterde kategori, ürün ya da model sayfası yok.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {v.groups.map((x) => (
          <Metric key={x.group} label={PRODUCT_GROUP_LABEL[x.group]} value={`${int(x.pages)} sayfa`} hint={v.hasGsc ? `${int(x.clicks)} tıklama · ${int(x.impressions)} gösterim` : undefined} />
        ))}
      </div>
      {v.groups.map((x) => (
        <Card key={x.group} title={PRODUCT_GROUP_LABEL[x.group]} description={`${int(x.pages)} yayında sayfa`}>
          <div className="grid gap-4 xl:grid-cols-2">
            <DataTable
              label={`${PRODUCT_GROUP_LABEL[x.group]} alt kategorileri`}
              head={["Alt kategori (site)", "Sayfa", "Tıklama", "Gösterim"]}
              rows={x.subs.map((s) => [<span key="n" className="font-semibold">{s.name}</span>, <span key="p" className="tabular">{int(s.pages)}</span>, <span key="c" className="tabular">{g(s.clicks)}</span>, <span key="i" className="tabular">{g(s.impressions)}</span>])}
            />
            <DataTable
              label={`${PRODUCT_GROUP_LABEL[x.group]} en çok tıklanan sayfalar`}
              head={["Sayfa", "Tür", "Tıklama", "Gösterim"]}
              rows={x.top.map((p) => [
                <Link key="u" href={`/sayfalar/${p.id}`} className="block max-w-72 truncate font-semibold text-accent-ink underline-offset-4 hover:underline" title={p.path}>
                  {p.title ?? p.path}
                </Link>,
                TYPE_LABEL[p.type] ?? p.type,
                <span key="c" className="tabular">{p.gsc ? int(p.gsc.clicks) : "—"}</span>,
                <span key="i" className="tabular">{p.gsc ? int(p.gsc.impressions) : "—"}</span>,
              ])}
            />
          </div>
        </Card>
      ))}
    </div>
  );
}
