import type { Metadata } from "next";
import Link from "next/link";
import type { ConsumerApproach } from "@prisma/client";
import { Badge, Card, DataTable, Notice, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { APPROACHES, APPROACH_IDS, APPROACH_SHORT } from "@/lib/content/core";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { guidesView } from "@/lib/services/content-view";
import { ApproachSelect } from "./approach-select";
import { BulkApproachForm } from "./bulk-approach-form";
import { FilterChips } from "./filter-chips";

export const metadata: Metadata = { title: "İçerik · Rehberler" };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const int = (v: number) => v.toLocaleString("tr-TR");

export default async function GuidesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const yv = one(sp.yaklasim);
  const approach = yv === "yok" ? "NONE" : (APPROACH_IDS as string[]).includes(yv) ? (yv as ConsumerApproach) : null;
  const category = one(sp.kategori) || null;
  const v = await guidesView(project.id, { approach, category });
  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ yaklasim: yv || null, kategori: category, ...patch })) if (val) p.set(k, val);
    const s = p.toString();
    return s ? `/icerik?${s}` : "/icerik";
  };
  const tagged = v.total - (v.byApproach.get("NONE") ?? 0);

  const table = (
    <DataTable
      label="Rehber yazıları"
      empty="Bu filtreyle rehber yok."
      head={[...(isAdmin ? [<span key="s" className="sr-only">Seç</span>] : []), "No", "Başlık", "Yaklaşım", "İndeks", "Güncellendi", "Tıklama (28 g)", "Gösterim", "Dış bağlantı"]}
      rows={v.rows.map((r) => [
        ...(isAdmin
          ? [
              <input key="c" type="checkbox" name="pageId" value={r.id} aria-label={`Rehber ${r.guideNo ?? ""} seç`} className="size-5 accent-[var(--accent)]" />,
            ]
          : []),
        <span key="n" className="tabular font-semibold">{r.guideNo ?? "—"}</span>,
        <span key="t" className="flex max-w-md flex-col gap-0.5">
          <Link href={`/sayfalar/${r.id}`} className="font-semibold text-accent-ink underline-offset-4 hover:underline">
            {r.title ?? r.path}
          </Link>
          {r.category ? <span className="text-xs text-muted">{r.category}</span> : null}
        </span>,
        r.approach ? <Badge key="a" tone="info">{APPROACH_SHORT[r.approach]}</Badge> : <span key="a" className="text-muted">—</span>,
        r.verdict === "PASS" ? <Badge key="i" tone="success">İndekste</Badge> : r.verdict ? <Badge key="i" tone="warning">İndekste değil</Badge> : <span key="i" className="text-xs text-muted">Denetlenmedi</span>,
        <span key="u" className="text-xs whitespace-nowrap text-muted">{r.updated ? fmtDate(r.updated) : "—"}</span>,
        <span key="c" className="tabular">{r.gsc ? int(r.gsc.clicks) : "—"}</span>,
        <span key="m" className="tabular">{r.gsc ? int(r.gsc.impressions) : "—"}</span>,
        <span key="e" className="tabular">{r.extLinks ? int(r.extLinks) : "—"}</span>,
      ])}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {!v.total ? (
        <Notice tone="info" title="Rehber yazısı yok">
          Rehberler site envanterinden gelir. Envanter senkronu çalıştığında 1–131 numaralı yazılar burada listelenir.
        </Notice>
      ) : null}

      <Card title="Yaklaşıma göre" description={`${int(v.total)} rehberin ${int(tagged)} tanesi etiketli. Etiket elle verilir; site ya da yapay zekâ tahmini yok.`}>
        <FilterChips
          label="Yaklaşım filtresi"
          items={[
            ...APPROACHES.map((a) => ({ href: href({ yaklasim: yv === a.id ? null : a.id }), label: `${a.short} · ${int(v.byApproach.get(a.id) ?? 0)}`, active: yv === a.id })),
            { href: href({ yaklasim: yv === "yok" ? null : "yok" }), label: `Etiketsiz · ${int(v.byApproach.get("NONE") ?? 0)}`, active: yv === "yok" },
          ]}
        />
        {v.categories.length ? (
          <div className="mt-3">
            <FilterChips
              label="Kategori filtresi"
              items={v.categories.map((c) => ({ href: href({ kategori: category === c ? null : c }), label: c, active: category === c }))}
            />
          </div>
        ) : null}
      </Card>

      {!v.gscLast ? (
        <p className="text-[13px] text-muted">
          Tıklama ve gösterim Search Console bağlanınca dolar: <TextLink href="/kaynaklar">Veri Kaynakları</TextLink>.
        </p>
      ) : (
        <p className="text-[13px] text-muted">Search Console son veri günü: {fmtDate(v.gscLast)}. &quot;Güncellendi&quot;: site, yazıyı panelin ilk görmesinden sonra güncelledi.</p>
      )}

      <Card title={`Rehberler (${int(v.rows.length)})`}>
        {isAdmin && v.rows.length ? <BulkApproachForm select={<ApproachSelect label="İşaretlilere yaklaşım" emptyLabel="Etiketi kaldır" />}>{table}</BulkApproachForm> : table}
      </Card>
    </div>
  );
}
