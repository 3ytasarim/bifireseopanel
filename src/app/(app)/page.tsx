import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import { Card, Metric, Notice, PageHeader, SourceChip, TextLink, cn } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { listIntegrations } from "@/lib/integrations/status";
import { getProject } from "@/lib/project";
import { balanceSummary } from "@/lib/services/balance-summary";
import { bandCounts, rankMatrix } from "@/lib/services/rankings";
import { change, fmtChange, fmtPct, fmtPos, organicSummary, siteSummary } from "@/lib/services/google-stats";
import { crmOverview } from "@/lib/services/crm-view";

export const metadata: Metadata = { title: "Genel Bakış" };

const DEVICE: Record<string, string> = { MOBILE: "mobil", DESKTOP: "masaüstü", TABLET: "tablet" };

type Step = { label: string; done: boolean; hint: string; href: string; phase: string };

export default async function OverviewPage() {
  const actor = await requireActor();
  const project = await getProject();
  const [integrations, balance, admins, gsc7, gsc28, ga4, criticalIssues, criticalAlerts, lastCrawl, ranks, crm] = await Promise.all([
    listIntegrations(project.id),
    balanceSummary(project.id),
    prisma.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { mfaEnabled: true } }),
    siteSummary(project.id, 7),
    siteSummary(project.id, 28),
    organicSummary(project.id, 28),
    prisma.crawlIssue.count({ where: { projectId: project.id, resolvedAt: null, severity: "CRITICAL" } }),
    prisma.alert.count({ where: { projectId: project.id, resolvedAt: null, severity: "CRITICAL" } }),
    prisma.crawlRun.findFirst({ where: { projectId: project.id, status: "DONE" }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
    rankMatrix(project.id),
    crmOverview(project.id),
  ]);
  const measuredKw = ranks.rows.filter((r) => r.lastMeasuredAt);
  const bands = bandCounts(ranks.rows);
  const lastRankAt = measuredKw.reduce<Date | null>((a, r) => (!a || r.lastMeasuredAt! > a ? r.lastMeasuredAt : a), null);
  const anyData = Boolean(gsc7 || ga4 || lastCrawl || crm);
  const st = (k: string) => integrations.find((i) => i.kind === k)?.status ?? "NOT_CONFIGURED";
  const connected = (k: string) => ["OK", "CONFIGURED"].includes(st(k));

  const steps: Step[] = [
    { label: "Yöneticilerde iki adımlı doğrulama", done: admins.length > 0 && admins.every((a) => a.mfaEnabled), hint: "Tüm aktif yöneticiler 2FA kullanmalı.", href: "/ayarlar/hesabim", phase: "1a" },
    { label: "E-posta (SMTP)", done: connected("SMTP"), hint: "Raporlar ve uyarılar için. Sunucu ortam değişkeniyle tanımlanır.", href: "/ayarlar/entegrasyonlar", phase: "1b" },
    { label: "Bifire sitesi bağlantısı", done: connected("SITE"), hint: "Sayfa envanteri için siteye salt okunur uç eklenecek.", href: "/ayarlar/entegrasyonlar", phase: "1b" },
    { label: "Google Search Console", done: connected("GSC"), hint: "Hizmet hesabı anahtarı + mülk. Adımlar: docs/KURULUM_GOOGLE.md.", href: "/ayarlar/entegrasyonlar", phase: "1b" },
    { label: "Google Analytics 4", done: connected("GA4"), hint: "Aynı hizmet hesabı + GA4 mülk kimliği.", href: "/ayarlar/entegrasyonlar", phase: "1b" },
    { label: "PageSpeed Insights", done: connected("PAGESPEED"), hint: "Google Cloud'dan ücretsiz API anahtarı.", href: "/ayarlar/entegrasyonlar", phase: "1b" },
    { label: "DataForSEO", done: st("DATAFORSEO") === "OK", hint: "50 USD yükleme sonrası API bilgileri girilir; bakiye otomatik okunur.", href: "/ayarlar/entegrasyonlar", phase: "2" },
    { label: "Bing Webmaster Tools", done: connected("BING"), hint: "Site doğrulandı; API anahtarı girilecek.", href: "/ayarlar/entegrasyonlar", phase: "3" },
    { label: "Bifire CRM talep özeti", done: st("CRM") === "OK", hint: "Hangi sayfadan kaç talep geldiği (yalnız sayılar). CRM'in yeni sürümü canlıda olmalı.", href: "/ayarlar/entegrasyonlar", phase: "4" },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <>
      <PageHeader eyebrow="Dijital performans yönetimi" title="Genel Bakış" description={`${project.siteUrl.replace(/^https?:\/\//, "")} · Haftalık operasyonel takip, aylık stratejik değerlendirme.`} />

      {!anyData ? (
        <Notice tone="info" title="Kurulum aşaması">
          Panel çalışıyor; veri kaynakları henüz bağlanmadı. Aşağıdaki göstergeler ilk ölçümler tamamlandığında dolacak. Hiçbir rakam tahmin ya da örnek değildir; veri yoksa &quot;Veri yok&quot; yazar.
        </Notice>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Organik tıklama (son 7 gün)"
          value={gsc7 ? gsc7.cur.clicks.toLocaleString("tr-TR") : null}
          hint={gsc7 ? [fmtChange(change(gsc7.cur.clicks, gsc7.prev.clicks)), "önceki 7 güne göre"].filter(Boolean).join(" ") : undefined}
          source={<SourceChip source="Search Console" kind="Birinci taraf" at={gsc7 ? fmtDate(gsc7.last) : null} />}
        />
        <Metric
          label="İlk 10'daki kelime"
          value={measuredKw.length ? `${bands.top3 + bands.top10}/${measuredKw.length}` : null}
          hint={measuredKw.length ? `İlk 3: ${bands.top3} · organik, mobil/masaüstünün iyisi` : undefined}
          source={<SourceChip source="DataForSEO SERP" kind="Sağlayıcı ölçümü" at={lastRankAt ? fmtDate(lastRankAt) : null} />}
        />
        <Metric label="Açık kritik sorun" value={lastCrawl ? String(criticalIssues + criticalAlerts) : null} hint={lastCrawl ? "Tarama + günlük kontroller" : undefined} source={<SourceChip source="Site taraması" kind="Sistem" at={lastCrawl?.finishedAt ? fmtDateTime(lastCrawl.finishedAt) : null} />} />
        <Metric label="AI yanıtlarında kaynak gösterimi" value={null} source={<SourceChip source="LLM Responses" kind="Örneklem" />} />
      </div>

      {gsc28 || ga4 || crm ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {gsc28 ? (
            <Card title="Search Console · son 28 gün" description={`${fmtDate(gsc28.last)} tarihine kadar (veri 2–3 gün gecikmeli) · önceki 28 güne göre`}>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Kpi k="Tıklama" v={gsc28.cur.clicks.toLocaleString("tr-TR")} d={fmtChange(change(gsc28.cur.clicks, gsc28.prev.clicks))} />
                <Kpi k="Gösterim" v={gsc28.cur.impressions.toLocaleString("tr-TR")} d={fmtChange(change(gsc28.cur.impressions, gsc28.prev.impressions))} />
                <Kpi k="CTR" v={fmtPct(gsc28.cur.ctr)} d={gsc28.prev.ctr !== null ? `önce ${fmtPct(gsc28.prev.ctr)}` : null} />
                <Kpi k="Ortalama konum" v={fmtPos(gsc28.cur.position)} d={gsc28.prev.position !== null ? `önce ${fmtPos(gsc28.prev.position)}` : null} />
              </dl>
              {gsc28.byDevice.length ? (
                <p className="mt-4 text-xs text-muted">
                  Cihaz:{" "}
                  {gsc28.byDevice
                    .sort((a, b) => b.clicks - a.clicks)
                    .map((d) => `${DEVICE[d.device] ?? d.device} ${d.clicks.toLocaleString("tr-TR")}`)
                    .join(" · ")}{" "}
                  tıklama
                </p>
              ) : null}
            </Card>
          ) : null}
          {ga4 ? (
            <Card title="GA4 organik · son 28 gün" description="Çerez onayı nedeniyle GA4 eksik sayar; trafikte ana kaynak Search Console'dur.">
              <dl className="grid grid-cols-3 gap-4">
                <Kpi k="Oturum" v={ga4.sessions.toLocaleString("tr-TR")} d={fmtChange(change(ga4.sessions, ga4.prevSessions))} />
                <Kpi k="Etkileşimli" v={ga4.engaged.toLocaleString("tr-TR")} />
                <Kpi k="Dönüşüm" v={Math.round(ga4.keyEvents).toLocaleString("tr-TR")} d={fmtChange(change(ga4.keyEvents, ga4.prevKeyEvents))} />
              </dl>
              <p className="mt-4 text-xs text-muted">
                {ga4.events.length ? ga4.events.map((e) => `${e.name}: ${Math.round(e.count)}`).join(" · ") : "Organik kanalda temel etkinlik (dönüşüm) kaydı yok."}
              </p>
            </Card>
          ) : null}
          {crm ? (
            <Card title="Siteden gelen talep · son 28 gün" description={`Bifire CRM · ${fmtDate(crm.to)} tarihine kadar · önceki 28 güne göre · son çekim ${fmtDateTime(crm.lastSyncAt)}`}>
              <dl className="grid grid-cols-2 gap-4">
                <Kpi k="Siteden (formlar)" v={crm.website.toLocaleString("tr-TR")} d={fmtChange(change(crm.website, crm.websitePrev))} />
                <Kpi k="Tüm kanallar" v={crm.all.toLocaleString("tr-TR")} d={fmtChange(change(crm.all, crm.allPrev))} />
              </dl>
              <p className="mt-4 text-xs text-muted">
                {crm.sources.length ? crm.sources.map((s) => `${s.label}: ${s.count.toLocaleString("tr-TR")}`).join(" · ") : "Bu dönemde CRM'e talep düşmedi."}
              </p>
              {crm.status === "ERROR" ? <p className="mt-2 text-xs font-semibold text-warning">Son çekim başarısız; rakamlar bir önceki başarılı çekime aittir.</p> : null}
              <p className="mt-3 text-[13px]">
                <TextLink href="/sayfalar">Talep getiren sayfalar →</TextLink>
              </p>
            </Card>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card title="Kurulum adımları" description={`${doneCount} / ${steps.length} tamamlandı`}>
          <ol className="flex flex-col divide-y divide-line">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3 py-3">
                {s.done ? <CircleCheck aria-label="Tamamlandı" className="mt-0.5 size-5 shrink-0 text-success" /> : <CircleDashed aria-label="Bekliyor" className="mt-0.5 size-5 shrink-0 text-muted" />}
                <div className="min-w-0 flex-1">
                  <p className={cn("text-[13.5px] font-semibold", s.done && "text-muted")}>{s.label}</p>
                  <p className="text-xs text-muted">{s.hint}</p>
                </div>
                {actor.role === "ADMIN" && !s.done ? (
                  <Link href={s.href} className="hidden text-[13px] font-semibold text-accent-ink hover:underline sm:inline">
                    Aç
                  </Link>
                ) : null}
              </li>
            ))}
          </ol>
        </Card>

        <Card title="DataForSEO bakiyesi" description="Kullandıkça öde · aylık tavan yok">
          {balance.balance === null ? (
            <p className="text-[13px] text-muted">Bakiye henüz okunmadı. DataForSEO bağlandığında her gün 06:00&apos;da otomatik okunur.</p>
          ) : (
            <>
              <p className="tabular text-3xl font-bold">{fmtUsd(balance.balance)}</p>
              <p className="mt-1 text-xs text-muted">Son okuma: {fmtDateTime(balance.takenAt)}</p>
              {balance.state !== "ok" ? (
                <p className="mt-3 flex items-center gap-2 text-[13px] font-semibold text-warning">
                  <TriangleAlert aria-hidden className="size-4" />
                  {balance.state === "paused" ? "Ücretli işler duraklatıldı — bakiye yükleyin." : "Bakiye uyarı eşiğinin altında."}
                </p>
              ) : null}
            </>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-xs text-muted">Son 30 gün harcama</dt>
              <dd className="tabular font-semibold">{fmtUsd(balance.spent30)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Kalan tahmini süre</dt>
              <dd className="font-semibold">{balance.runway === null ? "Henüz hesaplanamıyor" : `~${balance.runway} gün`}</dd>
            </div>
          </dl>
          {actor.role === "ADMIN" ? (
            <p className="mt-4 text-[13px]">
              <TextLink href="/ayarlar/bakiye">Bakiye ve maliyet →</TextLink>
            </p>
          ) : null}
        </Card>
      </div>
    </>
  );
}

function Kpi({ k, v, d }: { k: string; v: string; d?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="tabular text-xl font-bold">{v}</dd>
      {d ? <dd className="text-xs text-muted">{d}</dd> : null}
    </div>
  );
}
