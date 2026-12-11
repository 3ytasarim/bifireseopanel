import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, EmptyState, Metric, Notice, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { APPROACH_SHORT, PLATFORM_LABEL } from "@/lib/content/core";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { externalView } from "@/lib/services/content-view";
import { checkPublicationAction, deletePublicationAction } from "../actions";
import { PublicationForm } from "./publication-form";

export const metadata: Metadata = { title: "İçerik · Dış yayınlar" };

const int = (v: number) => v.toLocaleString("tr-TR");
const STATUS: Record<string, [string, Tone]> = { UNCHECKED: ["Kontrol edilmedi", "neutral"], FOUND: ["Var", "success"], MISSING: ["Yok", "danger"] };
const REL: Record<string, string> = { nofollow: "nofollow", ugc: "ugc", sponsored: "sponsored" };

export default async function ExternalPublicationsPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const { pubs, stats } = await externalView(project.id);

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-[13px] text-muted">
        Blogger, WordPress, Medium, Tumblr ve Substack yazılarının Bifire&apos;a verdiği bağlantılar. Her pazartesi 06:30&apos;da ücretsiz kontrol edilir (yayın başına tek istek): sayfa açılıyor mu, bağlantı duruyor mu, nofollow/noindex var mı. Sayfa açılmazsa bağlantılar &quot;yok&quot; sayılmaz; yayın &quot;erişilemedi&quot; olur.
      </p>

      <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <Metric label="Yayın" value={int(stats.publications)} />
        <Metric label="Duran bağlantı" value={int(stats.found)} />
        <Metric label="Görülmeyen bağlantı" value={int(stats.missing)} hint="Kayıtta var, sayfada yok" />
        <Metric label="nofollow / ugc" value={int(stats.nofollow)} />
        <Metric label="noindex yayın" value={int(stats.noindex)} />
        <Metric label="Erişilemedi" value={int(stats.unreachable)} />
      </div>

      {isAdmin ? (
        <Card title="Yayın ekle">
          <details>
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-accent-ink">Formu aç</summary>
            <div className="mt-3">
              <PublicationForm submitLabel="Yayını kaydet" />
            </div>
          </details>
        </Card>
      ) : null}

      {!pubs.length ? (
        <EmptyState title="Henüz dış yayın yok">{isAdmin ? "Yukarıdaki formdan ilk yayını ekleyin." : "Yönetici eklediğinde burada görünür."}</EmptyState>
      ) : (
        pubs.map((p) => {
          const host = new URL(p.url).hostname;
          const state = p.reachable === null ? <Badge tone="neutral">Kontrol edilmedi</Badge> : p.reachable ? <Badge tone="success">Açılıyor</Badge> : <Badge tone="danger">Erişilemedi</Badge>;
          return (
            <Card
              key={p.id}
              title={p.title ?? host}
              description={`${PLATFORM_LABEL[p.platform]}${p.publishedOn ? ` · ${fmtDate(p.publishedOn)}` : ""}${p.approach ? ` · ${APPROACH_SHORT[p.approach]}` : ""}`}
              actions={
                isAdmin ? (
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={checkPublicationAction.bind(null, p.id)} label="Şimdi kontrol et" pendingText="Kontrol ediliyor…" inline />
                    <ActionForm action={deletePublicationAction.bind(null, p.id)} label="Sil" variant="danger" confirm={`${host} yayını ve bağlantı kayıtları silinsin mi?`} inline />
                  </div>
                ) : undefined
              }
            >
              <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="max-w-full truncate font-semibold text-accent-ink underline-offset-4 hover:underline">
                  {p.url}
                  <span className="sr-only"> (yeni sekmede açılır)</span>
                </a>
                {state}
                {p.noindex ? <Badge tone="warning">noindex</Badge> : null}
                <span className="text-muted">Son kontrol: {p.lastCheckedAt ? fmtDateTime(p.lastCheckedAt) : "henüz yok"}</span>
                {p.reachable === false && p.checkError ? <span className="basis-full text-xs text-danger">{p.checkError}</span> : null}
                {p.note ? <span className="basis-full text-xs text-muted">{p.note}</span> : null}
              </div>
              {p.reachable && p.canonical && p.canonical.replace(/\/$/, "") !== p.url.replace(/\/$/, "") ? (
                <div className="mb-3">
                  <Notice tone="info">Canonical başka adres gösteriyor: {p.canonical}</Notice>
                </div>
              ) : null}
              <DataTable
                label={`${host} bağlantıları`}
                empty="Kayıtlı hedef yok; kontrolde sayfada görülen Bifire bağlantıları eklenir."
                head={["Bifire hedefi", "Durum", "Bağlantı metni", "rel", "İlk görülme", "Görülmüyor (tarihinden beri)"]}
                rows={p.links.map((l) => {
                  const path = new URL(l.targetUrl).pathname || "/";
                  const [label, tone] = STATUS[l.status];
                  return [
                    <span key="t" className="flex max-w-72 flex-col gap-0.5">
                      {l.page ? (
                        <Link href={`/sayfalar/${l.page.id}`} className="truncate font-semibold text-accent-ink underline-offset-4 hover:underline" title={l.targetUrl}>
                          {path}
                        </Link>
                      ) : (
                        <span className="truncate font-semibold" title={l.targetUrl}>
                          {path}
                        </span>
                      )}
                      {!l.expected ? <span className="text-xs text-muted">Keşfedilen (kayıtta yok)</span> : !l.page ? <span className="text-xs text-muted">Envanterde yok</span> : null}
                    </span>,
                    <Badge key="s" tone={tone}>{label}</Badge>,
                    <span key="a" className="text-xs text-muted">
                      {l.foundAnchor ?? "—"}
                      {l.anchor && l.foundAnchor && l.anchor.toLocaleLowerCase("tr") !== l.foundAnchor.toLocaleLowerCase("tr") ? <span className="block">Beklenen: {l.anchor}</span> : null}
                      {l.anchor && !l.foundAnchor ? <span className="block">Beklenen: {l.anchor}</span> : null}
                    </span>,
                    l.rel ? <Badge key="r" tone="warning">{l.rel.split(" ").map((w) => REL[w] ?? w).join(", ")}</Badge> : <span key="r" className="text-xs text-muted">{l.status === "FOUND" ? "takip edilir" : "—"}</span>,
                    <span key="f" className="text-xs whitespace-nowrap text-muted">{l.firstFoundAt ? fmtDate(l.firstFoundAt) : "—"}</span>,
                    <span key="m" className="text-xs whitespace-nowrap text-danger">{l.missingSince ? fmtDate(l.missingSince) : ""}</span>,
                  ];
                })}
              />
              {isAdmin ? (
                <details className="mt-3">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-accent-ink">Düzenle</summary>
                  <div className="mt-3">
                    <PublicationForm
                      submitLabel="Değişiklikleri kaydet"
                      defaults={{
                        id: p.id,
                        url: p.url,
                        platform: p.platform,
                        title: p.title,
                        publishedOn: p.publishedOn ? p.publishedOn.toISOString().slice(0, 10) : null,
                        approach: p.approach,
                        note: p.note,
                        links: p.links.filter((l) => l.expected).map((l) => (l.anchor ? `${l.targetUrl} | ${l.anchor}` : l.targetUrl)).join("\n"),
                      }}
                    />
                  </div>
                </details>
              ) : null}
            </Card>
          );
        })
      )}
    </div>
  );
}
