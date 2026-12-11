import type { Metadata } from "next";
import { Link2 } from "lucide-react";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { IMPORTANT_RANK } from "@/lib/backlinks/core";
import { weeklyOverview } from "@/lib/services/backlinks-view";
import { BacklinkStatus } from "../backlink-status";
import { CompetitorTabs } from "../tabs";

export const metadata: Metadata = { title: "Backlink" };

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("tr-TR"));
const signed = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toLocaleString("tr-TR")}`);
const pct = (v: number | null) => (v == null ? "—" : `%${Math.round(v * 100)}`);

type DomainRow = { domain: string; rank: number | null; backlinks: number | null; spamScore: number | null; nofollowOnly: boolean | null; firstSeen: Date | null; lostDate: Date | null };

function DomainTable({ rows, date, empty }: { rows: DomainRow[]; date: "firstSeen" | "lostDate" | null; empty: string }) {
  return (
    <DataTable
      head={["Alan adı", "Rank", "Bağlantı", "Spam", ...(date ? [date === "firstSeen" ? "İlk görülme" : "Kaybedilme"] : [])]}
      empty={empty}
      rows={rows.map((r) => [
        <span key="d" className="break-all">
          <span className="font-semibold">{r.domain}</span>
          {r.nofollowOnly ? (
            <span className="ml-2 inline-block align-middle">
              <Badge>nofollow</Badge>
            </span>
          ) : null}
        </span>,
        <span key="r" className={cn("tabular", (r.rank ?? 0) >= IMPORTANT_RANK && "font-semibold")}>
          {n(r.rank)}
        </span>,
        <span key="b" className="tabular">
          {n(r.backlinks)}
        </span>,
        <span key="s" className={cn("tabular", (r.spamScore ?? 0) > 30 && "text-danger")}>
          {n(r.spamScore)}
        </span>,
        ...(date ? [<span key="t" className="whitespace-nowrap">{fmtDate(r[date])}</span>] : []),
      ])}
    />
  );
}

export default async function BacklinkPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const o = await weeklyOverview(project.id);

  return (
    <>
      <PageHeader
        eyebrow="Rakipler & Bağlantılar"
        title="Backlink"
        description="Bifire'a bağlantı veren siteler ve rakiplerle karşılaştırma. Sayılar DataForSEO'nun tarayıcısına göredir; Search Console ya da başka araçlarla birebir aynı olmaz."
        actions={
          o ? (
            <a href={"/rakipler/backlink/disa-aktar"} className={cn(btn.base, btn.secondary)}>
              CSV indir
            </a>
          ) : null
        }
      />
      <CompetitorTabs active="backlink" />
      <div className="mb-4">
        <BacklinkStatus projectId={project.id} isAdmin={isAdmin} kind="WEEKLY" />
      </div>

      {!o || !o.self ? (
        <EmptyState icon={<Link2 aria-hidden className="size-6" />} title="Henüz backlink verisi yok">
          Her pazar 05:00&apos;te Bifire ve aktif rakiplerin ilk 5&apos;i için çekilir (haftalık tahmini ≈ 0,40 USD). Yönetici &quot;Şimdi çek&quot; ile hemen başlatabilir.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Referans alan adı" value={n(o.self.referringDomains)} hint={o.self.deltaDomains != null ? `Önceki çekime göre ${signed(o.self.deltaDomains)}` : "Karşılaştırma için ikinci çekim bekleniyor"} />
            <Metric label="Backlink" value={n(o.self.backlinks)} hint={`Dofollow alan adı payı ${pct(o.self.dofollowShare)}`} />
            <Metric label="Son hafta" value={`+${o.fresh.length} / −${o.lost.length}`} hint="Yeni / kaybedilen referans alan adı (son 7 gün)" />
            <Metric label="Domain rank" value={n(o.self.rank)} hint={`0–1000 ölçeği · spam skoru ${n(o.self.spamScore)}`} />
          </div>

          <Card className="mb-4" title="Rakiplerle karşılaştırma" description={`Çekim ${fmtDate(o.run.startedAt)}. 12 haftalık net = yeni − kaybedilen referans alan adı.`}>
            <DataTable
              head={["Site", "Rank", "Referans alan adı", "Backlink", "Dofollow payı", "Son hafta (alan adı)", "12 hafta net"]}
              rows={o.rows.map((r) => [
                <span key="n" className={cn("font-semibold", r.competitorId === null && "text-accent-ink")}>
                  {r.competitorId === null ? project.name : r.name}
                  <span className="block text-xs font-normal text-muted">{r.domain}</span>
                </span>,
                <span key="r" className="tabular">
                  {n(r.rank)}
                </span>,
                <span key="d" className="tabular font-semibold">
                  {n(r.referringDomains)}
                </span>,
                <span key="b" className="tabular">
                  {n(r.backlinks)}
                </span>,
                <span key="f" className="tabular">
                  {pct(r.dofollowShare)}
                </span>,
                <span key="w" className="tabular whitespace-nowrap">
                  {r.lastWeek ? `+${r.lastWeek.newDomains} / −${r.lastWeek.lostDomains}` : "—"}
                </span>,
                <span key="t" className={cn("tabular", r.net12 < 0 && "text-danger")}>
                  {signed(r.net12)}
                </span>,
              ])}
            />
            <div className="mt-3">
              <SourceChip source="DataForSEO Backlinks" kind="Sağlayıcı ölçümü" at={fmtDate(o.run.startedAt)} />
            </div>
          </Card>

          <Card className="mb-4" title="Bifire · haftalık yeni ve kaybedilen" description="Son 12 hafta; hafta, bitiş gününe göre yazılır.">
            <DataTable
              head={["Hafta", "Yeni alan adı", "Kaybedilen alan adı", "Yeni backlink", "Kaybedilen backlink"]}
              empty="Seri alınamadı."
              rows={[...o.self.weekly].reverse().map((w) => [
                <span key="d" className="whitespace-nowrap">
                  {fmtDate(new Date(`${w.date}T00:00:00Z`))}
                </span>,
                <span key="a" className="tabular">
                  {n(w.newDomains)}
                </span>,
                <span key="b" className="tabular">
                  {n(w.lostDomains)}
                </span>,
                <span key="c" className="tabular">
                  {n(w.newBacklinks)}
                </span>,
                <span key="e" className="tabular">
                  {n(w.lostBacklinks)}
                </span>,
              ])}
            />
          </Card>

          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Card title="Son 7 günde yeni" description="İlk kez görülen referans alan adları.">
              <DomainTable rows={o.fresh} date="firstSeen" empty="Bu hafta yeni alan adı yok." />
            </Card>
            <Card title="Son 7 günde kaybedilen" description={`Rank ${IMPORTANT_RANK} ve üstü, spam skoru düşük kayıplar uyarı açar.`}>
              <DomainTable rows={o.lost} date="lostDate" empty="Bu hafta kayıp yok." />
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
            <Card title="En güçlü referans alan adları" description="Rank sırasıyla ilk 100.">
              <DomainTable rows={o.top} date="firstSeen" empty="Liste alınamadı." />
            </Card>
            <Card title="Anchor dağılımı" description="En çok alan adının kullandığı ilk 20 bağlantı metni.">
              {o.anchors.length === 0 ? (
                <Notice tone="info">Anchor verisi yok.</Notice>
              ) : (
                <DataTable
                  head={["Anchor", "Alan adı", "Bağlantı"]}
                  rows={o.anchors.map((a) => [
                    <span key="a" className="break-words">
                      {a.anchor}
                    </span>,
                    <span key="d" className="tabular">
                      {n(a.referringDomains)}
                    </span>,
                    <span key="b" className="tabular">
                      {n(a.backlinks)}
                    </span>,
                  ])}
                />
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
