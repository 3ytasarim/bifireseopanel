import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Metric, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { LISTING_PLATFORM_LABEL, LISTING_STALE_DAYS, LISTING_STATUS_VIEW, listingStale } from "@/lib/local/listings";
import { deleteListing } from "../actions";
import { LocalTabs } from "../tabs";
import { ListingForm } from "./listing-form";

export const metadata: Metadata = { title: "Diğer işletme kayıtları" };

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export default async function ListingsPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const list = await prisma.localListing.findMany({ where: { projectId: project.id }, orderBy: [{ platform: "asc" }, { name: "asc" }] });
  const live = list.filter((l) => l.status === "LIVE").length;
  const fix = list.filter((l) => l.status === "NEEDS_FIX" || l.napMatch === false).length;
  const stale = list.filter((l) => listingStale(l.checkedOn)).length;

  return (
    <>
      <PageHeader
        eyebrow="Yerel & itibar"
        title="Diğer işletme kayıtları"
        description="Apple Haritalar, Bing Places, Yandex ve diğer kayıtlar. Bu platformlar için kullanılabilir bir API yok: durum elle girilir ve son kontrol tarihiyle tutulur. Google işletme profili İşletme profili sekmesinde otomatik izlenir."
      />
      <LocalTabs active="kayitlar" />
      <div className="mb-4">
        <Notice tone="info" title="Elle tutulur · API yok">
          Panel bu kayıtları kontrol etmez. Ayda bir platformlarda bakıp durumu ve tarihi güncelleyin; {LISTING_STALE_DAYS} günden eski kontrol &quot;yeniden bakılmalı&quot; görünür.
        </Notice>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Kayıt" value={list.length} />
        <Metric label="Yayında" value={live} />
        <Metric label="Düzeltilmeli / NAP farklı" value={fix} />
        <Metric label="Yeniden bakılmalı" value={stale} hint={`${LISTING_STALE_DAYS} günden eski ya da hiç bakılmamış`} />
      </div>

      <Card className="mb-4" title="Kayıtlar">
        <DataTable
          label="Google dışı işletme kayıtları"
          head={["Platform", "İşletme adı", "Durum", "NAP", "Son kontrol", "Not", ""]}
          empty="Henüz kayıt yok."
          rows={list.map((l) => [
            <span key="p" className="font-semibold">
              {LISTING_PLATFORM_LABEL[l.platform]}
            </span>,
            l.url ? (
              <a key="n" href={l.url} target="_blank" rel="noopener noreferrer" className="break-words text-accent-ink underline-offset-4 hover:underline">
                {l.name}
                <span className="sr-only"> (yeni sekmede açılır)</span>
              </a>
            ) : (
              <span key="n">{l.name}</span>
            ),
            <Badge key="s" tone={LISTING_STATUS_VIEW[l.status].tone}>
              {LISTING_STATUS_VIEW[l.status].label}
            </Badge>,
            l.napMatch == null ? (
              <span key="nap" className="text-muted">
                Bakılmadı
              </span>
            ) : l.napMatch ? (
              <Badge key="nap" tone="success">
                Aynı
              </Badge>
            ) : (
              <Badge key="nap" tone="warning">
                Farklı
              </Badge>
            ),
            <span key="c" className="whitespace-nowrap">
              {l.checkedOn ? fmtDate(l.checkedOn) : <span className="text-muted">—</span>}
              {listingStale(l.checkedOn) ? (
                <span className="mt-1 block">
                  <Badge tone="warning">Yeniden bakılmalı</Badge>
                </span>
              ) : null}
            </span>,
            <span key="no" className="text-muted break-words">
              {l.note ?? "—"}
            </span>,
            isAdmin ? (
              <div key="a" className="flex flex-col gap-2">
                <details>
                  <summary className="min-h-11 cursor-pointer py-3 text-[13px] font-semibold text-accent-ink">Düzenle</summary>
                  <div className="mt-2 min-w-[min(80vw,640px)]">
                    <ListingForm d={{ id: l.id, platform: l.platform, name: l.name, url: l.url, status: l.status, napMatch: l.napMatch, checkedOn: iso(l.checkedOn), note: l.note }} />
                  </div>
                </details>
                <ActionForm inline action={deleteListing.bind(null, l.id)} label="Sil" variant="danger" confirm={`${LISTING_PLATFORM_LABEL[l.platform]} kaydı silinsin mi?`} />
              </div>
            ) : (
              <span key="a" />
            ),
          ])}
        />
      </Card>

      {isAdmin ? (
        <Card title="Kayıt ekle">
          <ListingForm />
        </Card>
      ) : null}
    </>
  );
}
