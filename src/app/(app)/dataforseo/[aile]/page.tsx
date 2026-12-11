import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Notice, PageHeader, TextLink, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { FAMILIES, FAMILY_KEY, type FamilyId } from "@/lib/dataforseo/catalog";
import { dataForSeoCatalogView, familyStatus, type EndpointView } from "@/lib/services/dataforseo-view";
import { setDataForSeoState } from "../actions";

type Props = { params: Promise<{ aile: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { aile } = await params;
  return { title: `${FAMILIES.find((f) => f.id === aile)?.label ?? "DataForSEO"} · DataForSEO` };
}

function endpointStatus(e: EndpointView, familyOn: boolean): [string, Tone] {
  if (!e.wired) return ["Panelde yok", "neutral"];
  if (!familyOn) return ["Aile pasif", "warning"];
  return e.enabled ? ["Aktif", "success"] : ["Pasif", "warning"];
}

export default async function DataForSeoFamilyPage({ params }: Props) {
  const { aile } = await params;
  if (!FAMILIES.some((f) => f.id === aile)) notFound();
  const actor = await requireActor();
  const project = await getProject();
  const view = await dataForSeoCatalogView(project.id);
  const f = view.families.find((x) => x.id === (aile as FamilyId))!;
  const [label, tone] = familyStatus(f);
  const admin = actor.role === "ADMIN";

  return (
    <>
      <PageHeader
        eyebrow={`DataForSEO · ${f.priority}`}
        title={f.label}
        description={f.description}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={tone}>{label}</Badge>
            {admin ? (
              <ActionForm
                action={setDataForSeoState.bind(null, FAMILY_KEY(f.id), !f.enabled)}
                label={f.enabled ? "Aileyi pasif yap" : "Aileyi etkinleştir"}
                variant={f.enabled ? "secondary" : "primary"}
                pendingText="Kaydediliyor…"
                confirm={
                  f.enabled
                    ? `${f.label} pasif yapılsın mı? Bu ailenin uçlarına ücretli çağrı yapılmaz; ilgili zamanlanmış işler "atlandı" olarak kaydedilir.`
                    : f.passiveByDefault
                      ? `${f.label} müşteri kararıyla pasif başladı. Etkinleştirilsin mi? (Panelde bu ailenin kullanılan ucu yoksa çağrı yine yapılmaz.)`
                      : undefined
                }
                inline
              />
            ) : null}
          </span>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="Bu ay" description={`${fmtDate(view.monthStart)} itibarıyla`}>
          <p className="tabular text-2xl font-semibold">{fmtUsd(f.month.costUsd, 2)}</p>
          <p className="mt-1 text-xs text-muted">
            {f.month.calls.toLocaleString("tr-TR")} çağrı{f.month.failed ? ` · ${f.month.failed} hatalı` : ""}
          </p>
        </Card>
        <Card title="Önerilen sıklık">
          <p className="text-[15px] font-semibold">{f.cadence}</p>
          <p className="mt-1 text-xs text-muted">Zamanlamalar Ayarlar › Zamanlayıcılar sayfasından yönetilir.</p>
        </Card>
        <Card title="Hesap doğrulaması">
          <p className="text-[15px] font-semibold">{f.seenInAccount ? "Hesap bilgisinde görüldü" : view.verification ? "Hesap bilgisinde ayrıca listelenmiyor" : "Henüz doğrulanmadı"}</p>
          <p className="mt-1 text-xs text-muted">{view.verification ? `Son kontrol ${fmtDateTime(new Date(view.verification.checkedAt))}. Görünmemesi erişim olmadığı anlamına gelmez; ilk çağrının yanıtı kesin sonucu verir.` : "DataForSEO sayfasındaki \"Hesabı doğrula\" ile (ücretsiz)."}</p>
        </Card>
      </div>

      {f.id === "reviews" ? (
        <div className="mt-4">
          <Notice tone="info">DataForSEO&apos;da yorum uçları Business Data API altındadır; burada müşteri kapsamındaki ayrımla ayrı aile olarak gösterilir. Hesap doğrulaması Business Data üzerinden yapılır.</Notice>
        </div>
      ) : null}
      {f.id === "on_page" ? (
        <div className="mt-4">
          <Notice tone="info">Teknik SEO taraması panelin kendi tarayıcısıyla ücretsiz yapılıyor (indekslenebilirlik, canonical, yönlendirme, kırık bağlantı, başlık/meta). On-Page API yalnız tarayıcının kapsamadığı kontroller için, ihtiyaç halinde eklenecek.</Notice>
        </div>
      ) : null}

      <Card className="mt-4" title="Uçlar" description="Yalnız panelde kullanılan uçlar etkin/pasif yapılabilir. Diğerleri katalogdadır: ilgili modül yazılmadan hiçbir yol onlara çağrı yapamaz.">
        <DataTable
          label={`${f.label} uçları`}
          head={["Uç", "Yol", "Panelde", "Durum", "Bu ay", "Son çağrı", ...(admin ? ["İşlem"] : [])]}
          rows={f.endpoints.map((e) => {
            const [sl, st] = endpointStatus(e, f.enabled);
            const failedLast = e.total.lastFailAt && (!e.total.lastOkAt || e.total.lastFailAt > e.total.lastOkAt);
            return [
              <div key="n" className="min-w-48">
                <p className="font-semibold">{e.label}</p>
                <p className="text-xs text-muted">{e.description}</p>
              </div>,
              <div key="p" className="flex min-w-60 flex-col gap-0.5">
                {e.paths.map((p) => (
                  <code key={p} className="text-xs break-all">
                    {p}
                  </code>
                ))}
              </div>,
              e.wired ? (
                <TextLink key="w" href={e.wired.href}>
                  {e.wired.module}
                </TextLink>
              ) : (
                <span key="w" className="text-muted">
                  —
                </span>
              ),
              <span key="s" className="flex flex-col items-start gap-1">
                <Badge tone={st}>{sl}</Badge>
                {failedLast ? <Badge tone="danger">Son çağrı hatalı</Badge> : null}
              </span>,
              <span key="m" className="tabular whitespace-nowrap">
                {e.month.calls ? `${e.month.calls} · ${fmtUsd(e.month.costUsd, 4)}` : "—"}
              </span>,
              <span key="l" className="whitespace-nowrap text-muted">
                {e.total.lastAt ? fmtDateTime(e.total.lastAt) : "—"}
              </span>,
              ...(admin
                ? [
                    e.wired ? (
                      <ActionForm
                        key="a"
                        action={setDataForSeoState.bind(null, e.id, !e.enabled)}
                        label={e.enabled ? "Pasif yap" : "Etkinleştir"}
                        pendingText="…"
                        confirm={e.enabled ? `${e.label} pasif yapılsın mı? Bu uca ücretli çağrı yapılmaz.` : undefined}
                        inline
                      />
                    ) : (
                      <span key="a" className="text-xs text-muted">
                        Modül yok
                      </span>
                    ),
                  ]
                : []),
            ];
          })}
        />
      </Card>
      <p className="mt-4 text-[13px]">
        <TextLink href="/dataforseo">← Tüm API aileleri</TextLink>
      </p>
    </>
  );
}
