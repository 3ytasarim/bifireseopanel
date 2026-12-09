import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, Notice, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { secretKey, STATUS_LABEL } from "@/lib/integrations/catalog";
import { listIntegrations, statusTone } from "@/lib/integrations/status";
import { fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { listSecretMeta } from "@/lib/secrets";
import { prisma } from "@/lib/db";
import { clearGoogleServiceAccount, clearIntegration, generateCrmSecret, generateSiteSecret, saveGoogleServiceAccount, saveIntegrationSecrets, syncCrmNow, syncGoogleNow, syncInventoryNow, testGoogle, testIntegration } from "../actions";
import { SERVICE_ACCOUNT_KEY } from "@/lib/services/google";
import { inputClass } from "@/components/ui/input-class";
import { cn } from "@/components/ui/primitives";
import { GooglePropertyForm } from "./google-forms";
import { SecretFields } from "./secret-fields";
import { SiteAddressForm } from "./site-forms";
import { OpenAiSettingsForm } from "./openai-forms";
import { getSetting } from "@/lib/settings";
import { describeSchedule } from "@/lib/jobs/schedule-time";
import { dataForSeoActivation } from "@/lib/services/dataforseo-account";
import type { IntegrationDef } from "@/lib/integrations/catalog";
import Link from "next/link";

export const metadata: Metadata = { title: "Entegrasyonlar" };

const METHOD_NOTE: Record<string, string> = {
  env: "Sunucu ortam değişkenleriyle tanımlanır (SMTP_URL, SMTP_FROM). Canlıya kurulumda ayarlanacak.",
};

function GoogleActions({ kind, enabled, lastSync, lastDate }: { kind: "GSC" | "GA4" | "PAGESPEED"; enabled: boolean; lastSync: Date | null; lastDate?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        {lastSync ? `Son senkron: ${fmtDateTime(lastSync)}${lastDate ? ` · veri ${lastDate.split("-").reverse().join(".")} tarihine kadar` : ""}` : "Henüz senkron yapılmadı."}
      </p>
      <div className="flex flex-wrap gap-2">
        {enabled ? <ActionForm action={testGoogle.bind(null, kind)} label={kind === "PAGESPEED" ? "Deneme ölçümü" : "Bağlantıyı test et"} pendingText={kind === "PAGESPEED" ? "Ölçülüyor (~30 sn)…" : "Test ediliyor…"} inline /> : null}
        {enabled ? <ActionForm action={syncGoogleNow.bind(null, kind)} label={kind === "PAGESPEED" ? "Şimdi ölç" : "Şimdi senkronla"} pendingText="Kuyruğa alınıyor…" inline /> : null}
      </div>
    </div>
  );
}

/** Müşterinin kendi hesabını açıp anahtarı girmesi için adımlar. Bağlantı çalışıyorsa kapalı gelir. */
function SetupGuide({ setup, open }: { setup: NonNullable<IntegrationDef["setup"]>; open: boolean }) {
  return (
    <details open={open} className="mb-5 rounded-xl border border-line bg-surface-2/40 px-4 py-3">
      <summary className="cursor-pointer text-[13px] font-semibold">Kurulum adımları</summary>
      <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] text-muted">
        {setup.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {setup.links.map((l) => (
          <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-ink underline-offset-4 hover:underline">
            {l.label} ↗
          </a>
        ))}
      </div>
    </details>
  );
}

type Activation = Awaited<ReturnType<typeof dataForSeoActivation>>;

/** DataForSEO bağlanınca hangi işlerin ne zaman çalışacağı. */
function DataForSeoActivation({ a, connected }: { a: Activation; connected: boolean }) {
  const state = !connected ? "Anahtar doğrulanınca aşağıdaki işler kendi takvimlerinde başlar." : a.paidAllowed ? "Devrede: işler takvimlerinde çalışıyor." : `Beklemede: bakiye ${a.pausePaidBelowUsd} USD eşiğinin altında; yükleme sonrası günlük bakiye kontrolüyle kendiliğinden açılır.`;
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold">Bu bağlantıyla çalışan işler</h3>
        <p className="text-xs text-muted">
          {a.balanceUsd !== null ? `Son bakiye: ${a.balanceUsd.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD · ` : ""}
          <Link href="/ayarlar/zamanlayicilar" className="font-semibold text-accent-ink underline-offset-4 hover:underline">
            Zamanlayıcılar
          </Link>
        </p>
      </div>
      <p className="mb-3 text-[13px] text-muted">{state}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {a.schedules.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-3 rounded-lg border border-line px-3 py-2 text-[13px]">
            <span>
              <span className="block font-semibold">{s.label}</span>
              <span className="text-xs text-muted">
                {describeSchedule(s)} · {s.paid ? "ücretli" : "ücretsiz"}
              </span>
            </span>
            {s.enabled ? <span className="shrink-0 text-xs text-muted">{connected ? fmtDateTime(s.nextRunAt) : "bekliyor"}</span> : <Badge>Durduruldu</Badge>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function IntegrationsPage() {
  await requireAdmin();
  const project = await getProject();
  const [integrations, secrets, siteRow, pageCount, googleRows, dfs, openai] = await Promise.all([
    listIntegrations(project.id),
    listSecretMeta(project.id),
    prisma.integration.findUnique({ where: { projectId_kind: { projectId: project.id, kind: "SITE" } }, select: { config: true, lastSyncAt: true } }),
    prisma.page.count({ where: { projectId: project.id, status: { not: "REMOVED" } } }),
    prisma.integration.findMany({ where: { projectId: project.id, kind: { in: ["GSC", "GA4", "PAGESPEED", "CRM"] } }, select: { kind: true, config: true, lastSyncAt: true } }),
    dataForSeoActivation(project.id),
    getSetting(project.id, "openai"),
  ]);
  const gcfg = (k: string) => (googleRows.find((r) => r.kind === k)?.config ?? {}) as { property?: string; propertyId?: string; clientEmail?: string; lastDate?: string };
  const gsync = (k: string) => googleRows.find((r) => r.kind === k)?.lastSyncAt ?? null;
  const crmConfig = (googleRows.find((r) => r.kind === "CRM")?.config ?? {}) as { lastFrom?: string; lastTo?: string; lastTotal?: number };
  const saMeta = secrets.find((s) => s.key === SERVICE_ACCOUNT_KEY) ?? null;
  const siteConfig = (siteRow?.config ?? {}) as { baseUrl?: string; lastSource?: "EXPORT" | "SITEMAP"; lastCount?: number };
  const secretMap = new Map(secrets.map((s) => [s.key, s]));

  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Entegrasyonlar" description="Anahtarlar sunucuda AES-256-GCM ile şifreli saklanır; bu sayfada bile yeniden gösterilmez (yalnız son 4 karakter)." />
      <div className="flex flex-col gap-4">
        {integrations.map((i) => (
          <Card
            key={i.kind}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {i.label} <Badge tone={statusTone(i.status)}>{STATUS_LABEL[i.status]}</Badge>
                {i.paid ? <Badge tone="warning">Ücretli</Badge> : <Badge tone="success">Ücretsiz</Badge>}
              </span>
            }
            description={i.description}
          >
            {i.lastError ? (
              <div className="mb-4">
                <Notice tone="danger" title="Son hata">
                  {i.lastError}
                </Notice>
              </div>
            ) : null}
            {i.lastCheckedAt ? <p className="mb-4 text-xs text-muted">Son kontrol: {fmtDateTime(i.lastCheckedAt)}</p> : null}
            {i.setup ? <SetupGuide setup={i.setup} open={i.status !== "OK"} /> : null}

            {i.method === "secret" && i.fields.length > 0 ? (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                <ActionForm action={saveIntegrationSecrets.bind(null, i.kind)} label="Kaydet" variant="primary" pendingText="Kaydediliyor…">
                  <SecretFields
                    fields={i.fields.map((f) => {
                      const meta = secretMap.get(secretKey(i.kind, f.name));
                      return { ...f, saved: Boolean(meta), hint: meta?.hint ?? null };
                    })}
                  />
                </ActionForm>
                <div className="flex flex-wrap gap-2 lg:flex-col">
                  {i.testable && i.status !== "NOT_CONFIGURED" ? <ActionForm action={testIntegration.bind(null, i.kind)} label="Bağlantıyı test et" pendingText="Test ediliyor…" /> : null}
                  {i.status !== "NOT_CONFIGURED" ? (
                    <ActionForm action={clearIntegration.bind(null, i.kind)} label="Bilgileri sil" variant="danger" confirm={`${i.label} bağlantı bilgileri silinsin mi? Bu kaynaktan veri çekimi durur.`} />
                  ) : null}
                </div>
              </div>
            ) : i.method === "google" ? null : (
              <p className="text-[13px] text-muted">{METHOD_NOTE[i.method]}</p>
            )}

            {i.kind === "GSC" ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="flex flex-col gap-3">
                  <h3 className="text-[14px] font-semibold">Hizmet hesabı anahtarı</h3>
                  {saMeta ? (
                    <p className="text-[13px]">
                      Kayıtlı · {fmtDateTime(saMeta.updatedAt)}
                      {gcfg("GSC").clientEmail ? (
                        <span className="mt-1 block break-all text-muted">
                          Search Console ve GA4&apos;e eklenecek e-posta: <strong className="text-fg">{gcfg("GSC").clientEmail}</strong>
                        </span>
                      ) : null}
                    </p>
                  ) : (
                    <p className="text-[13px] text-muted">Google Cloud&apos;da oluşturulan hizmet hesabının JSON anahtarı. Adımlar: docs/KURULUM_GOOGLE.md.</p>
                  )}
                  <ActionForm action={saveGoogleServiceAccount} label={saMeta ? "Anahtarı değiştir" : "Anahtarı kaydet"} variant="primary" pendingText="Doğrulanıyor…">
                    <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                      JSON anahtar dosyası
                      <input type="file" name="file" accept=".json,application/json" className={cn(inputClass, "py-2")} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                      veya içeriği yapıştırın
                      <textarea name="json" rows={3} spellCheck={false} autoComplete="off" className={cn(inputClass, "min-h-0 py-2 font-mono text-xs")} />
                    </label>
                  </ActionForm>
                  {saMeta ? <ActionForm action={clearGoogleServiceAccount} label="Anahtarı sil" variant="danger" confirm="Google hizmet hesabı anahtarı silinsin mi? Search Console ve GA4 verisi çekimi durur." /> : null}
                </div>
                <div className="flex flex-col gap-4">
                  <GooglePropertyForm kind="GSC" value={gcfg("GSC").property ?? ""} />
                  <GoogleActions kind="GSC" enabled={Boolean(saMeta)} lastSync={gsync("GSC")} lastDate={gcfg("GSC").lastDate} />
                </div>
              </div>
            ) : null}
            {i.kind === "GA4" ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <GooglePropertyForm kind="GA4" value={gcfg("GA4").propertyId ?? ""} />
                <div className="flex flex-col gap-3">
                  <p className="text-[13px] text-muted">Search Console kartındaki hizmet hesabı anahtarını kullanır. Hesabı GA4 › Yönetici › Mülk erişim yönetimi&apos;nden <strong>Görüntüleyici</strong> olarak ekleyin.</p>
                  <GoogleActions kind="GA4" enabled={Boolean(saMeta)} lastSync={gsync("GA4")} lastDate={gcfg("GA4").lastDate} />
                </div>
              </div>
            ) : null}
            {i.kind === "PAGESPEED" ? (
              <div className="mt-6 border-t border-line pt-5">
                <GoogleActions kind="PAGESPEED" enabled={secretMap.has(secretKey("PAGESPEED", "apiKey"))} lastSync={gsync("PAGESPEED")} />
              </div>
            ) : null}

            {i.kind === "OPENAI" ? (
              <div className="mt-6 border-t border-line pt-5">
                <OpenAiSettingsForm value={openai} />
              </div>
            ) : null}
            {i.kind === "DATAFORSEO" ? <DataForSeoActivation a={dfs} connected={i.status === "OK"} /> : null}

            {i.kind === "CRM" ? (
              <div className="mt-6 grid gap-6 border-t border-line pt-5 lg:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-[14px] font-semibold">Sır üret</h3>
                  <p className="text-[13px] text-muted">Panel yeni bir sır üretir, şifreli saklar ve bir kez gösterir. Değeri CRM sunucusundaki .env dosyasına SEO_SUMMARY_SECRET olarak yapıştırın.</p>
                  <ActionForm action={generateCrmSecret} label="Yeni sır üret" pendingText="Üretiliyor…" confirm={secretMap.has(secretKey("CRM", "hmacSecret")) ? "Yeni sır üretilirse mevcut sır geçersiz olur; CRM'deki değeri de değiştirmeniz gerekir. Devam edilsin mi?" : undefined} />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-[14px] font-semibold">Talep özeti</h3>
                  <p className="text-[13px] text-muted">
                    {gsync("CRM")
                      ? `Son çekim: ${fmtDateTime(gsync("CRM")!)} · ${crmConfig.lastFrom ?? "?"} – ${crmConfig.lastTo ?? "?"} arası ${crmConfig.lastTotal ?? 0} talep`
                      : "Henüz çekilmedi. Bağlantı doğrulanınca her gün 07:50'de otomatik çalışır."}
                  </p>
                  <ActionForm action={syncCrmNow} label="Talepleri şimdi çek" pendingText="Kuyruğa alınıyor…" />
                </div>
              </div>
            ) : null}

            {i.kind === "SITE" ? (
              <div className="mt-6 grid gap-6 border-t border-line pt-5 lg:grid-cols-3">
                <div className="flex flex-col gap-2">
                  <h3 className="text-[14px] font-semibold">Sır üret</h3>
                  <p className="text-[13px] text-muted">Panel yeni bir sır üretir, şifreli saklar ve bir kez gösterir. Değeri sitenin sunucusundaki .env dosyasına yapıştırın.</p>
                  <ActionForm action={generateSiteSecret} label="Yeni sır üret" pendingText="Üretiliyor…" confirm={secretMap.has(secretKey("SITE", "hmacSecret")) ? "Yeni sır üretilirse mevcut sır geçersiz olur; sitedeki değeri de değiştirmeniz gerekir. Devam edilsin mi?" : undefined} />
                </div>
                <SiteAddressForm value={siteConfig.baseUrl ?? ""} placeholder={project.siteUrl} />
                <div className="flex flex-col gap-2">
                  <h3 className="text-[14px] font-semibold">Envanter</h3>
                  <p className="text-[13px] text-muted">
                    {siteRow?.lastSyncAt
                      ? `Son senkron: ${fmtDateTime(siteRow.lastSyncAt)} · kaynak: ${siteConfig.lastSource === "EXPORT" ? "dışa aktarım ucu" : "site haritası"} · ${pageCount} sayfa`
                      : "Henüz senkron yapılmadı. Her gün 06:00'da otomatik çalışır."}
                  </p>
                  <ActionForm action={syncInventoryNow} label="Envanteri şimdi senkronla" pendingText="Kuyruğa alınıyor…" />
                </div>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
    </>
  );
}
