import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, Metric, Notice, PageHeader, SourceChip, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { dataForSeoCatalogView, familyStatus } from "@/lib/services/dataforseo-view";
import { listIntegrations } from "@/lib/integrations/status";
import { testIntegration } from "../ayarlar/actions";

export const metadata: Metadata = { title: "DataForSEO · 12 API" };

const PRIORITY_TONE: Record<string, Tone> = { P1: "accent", P2: "info", P3: "neutral" };

export default async function DataForSeoPage() {
  const actor = await requireActor();
  const project = await getProject();
  const [view, integrations] = await Promise.all([dataForSeoCatalogView(project.id), listIntegrations(project.id)]);
  const dfs = integrations.find((i) => i.kind === "DATAFORSEO");
  const connected = dfs?.status === "OK";
  const wired = view.families.reduce((a, f) => a + f.wiredCount, 0);
  const active = view.families.reduce((a, f) => a + f.activeCount, 0);
  const total = view.families.reduce((a, f) => a + f.endpoints.length, 0);

  return (
    <>
      <PageHeader
        eyebrow="Veri sağlayıcısı"
        title="DataForSEO · 12 API"
        description="API aileleri ve uçları. Yalnız etkin uçlara ücretli çağrı yapılır; pasif uçta iş hiç başlamaz ve kararı sunucu uygular. Merchant ve App Data başlangıçta pasif."
        actions={
          <Badge tone={connected ? "success" : dfs?.status === "ERROR" ? "danger" : "neutral"}>{connected ? "Hesap bağlı" : dfs?.status === "ERROR" ? "Bağlantı hatası" : "Hesap bağlanmadı"}</Badge>
        }
      />

      {!connected ? (
        <div className="mb-4">
          <Notice tone="info" title="Henüz DataForSEO hesabı bağlı değil">
            Katalog ve etkin/pasif kararları şimdiden yönetilebilir; çağrılar hesap bilgileri girilince başlar (Ayarlar › Entegrasyonlar).
          </Notice>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="API ailesi" value="12" hint={`${total} uç katalogda · ${wired} uç panelde kullanılıyor`} />
        <Metric label="Etkin uç" value={String(active)} hint={`${wired - active} kullanılan uç pasif`} />
        <Metric label="Bu ay DataForSEO maliyeti" value={fmtUsd(view.monthCost, 2)} hint={`${fmtDate(view.monthStart)} itibarıyla, sağlayıcı yanıtındaki gerçek tutar`} source={<SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" />} />
        <Metric
          label="Hesap doğrulaması"
          value={view.verification ? fmtDate(new Date(view.verification.checkedAt)) : null}
          hint={view.verification ? `${view.verification.apiKeys.length} API anahtarı görüldü${view.verification.sandbox ? " · test ortamı" : ""}` : "Ücretsiz hesap bilgisi ucuyla yapılır."}
        />
      </div>

      {actor.role === "ADMIN" && dfs && dfs.status !== "NOT_CONFIGURED" ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ActionForm action={testIntegration.bind(null, "DATAFORSEO")} label="Hesabı doğrula (ücretsiz)" pendingText="Doğrulanıyor…" />
          <p className="text-xs text-muted">Bakiyeyi ve hesabın gördüğü API ailelerini okur; ücret alınmaz.</p>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {view.families.map((f) => {
          const [label, tone] = familyStatus(f);
          return (
            <Link key={f.id} href={`/dataforseo/${f.id}`} className="group rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Card
                className="h-full transition-colors group-hover:border-accent/50"
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {f.label} <Badge tone={PRIORITY_TONE[f.priority]}>{f.priority}</Badge>
                  </span>
                }
                actions={<Badge tone={tone}>{label}</Badge>}
                description={f.description}
              >
                <dl className="grid grid-cols-3 gap-3 text-[13px]">
                  <div>
                    <dt className="text-xs text-muted">Uçlar</dt>
                    <dd className="tabular font-semibold">
                      {f.activeCount}/{f.endpoints.length} etkin
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Bu ay</dt>
                    <dd className="tabular font-semibold">{f.month.calls ? fmtUsd(f.month.costUsd, 2) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Son çağrı</dt>
                    <dd className="font-semibold">{f.month.lastAt ? fmtDate(f.month.lastAt) : "—"}</dd>
                  </div>
                </dl>
                <p className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
                  <span>
                    {f.cadence}
                    {f.seenInAccount ? " · hesapta görüldü" : ""}
                    {f.month.lastFailAt && (!f.month.lastOkAt || f.month.lastFailAt > f.month.lastOkAt) ? <span className="font-semibold text-danger"> · son çağrı hatalı ({fmtDateTime(f.month.lastFailAt)})</span> : null}
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
                </p>
              </Card>
            </Link>
          );
        })}
      </div>

      <p className="mt-6 text-xs text-muted">
        Fiyatlar sağlayıcıda değiştiği için panelde sabit yazılmaz; her ücretli çağrının gerçek tutarı yanıttan kaydedilir. Hesap bilgisi, bakiye ve sonuç alma (task_get, tasks_ready) uçları ücretsizdir ve her zaman açıktır.
      </p>
    </>
  );
}
