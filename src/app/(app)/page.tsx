import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import { Badge, Card, Metric, Notice, PageHeader, SourceChip, TextLink, cn } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { listIntegrations } from "@/lib/integrations/status";
import { getProject } from "@/lib/project";
import { balanceSummary } from "@/lib/services/balance-summary";
import { bandCounts, rankMatrix } from "@/lib/services/rankings";
import { conversionKpi } from "@/lib/reports/conversion";
import { verifiedConversions } from "@/lib/services/conversions";
import { change, fmtChange, fmtPct, fmtPos, organicSummary, siteSummary } from "@/lib/services/google-stats";
import { trend } from "@/lib/services/ai-view";
import { aiTotals, importantRankChanges, PRIORITY_TASKS_MAX, RANK_MOVE_MIN, sortPriorityTasks } from "@/lib/overview/core";
import { TASK_PRIORITY_VIEW } from "@/lib/tasks/core";

export const metadata: Metadata = { title: "Genel Bakış" };

const DEVICE: Record<string, string> = { MOBILE: "mobil", DESKTOP: "masaüstü", TABLET: "tablet" };

type Step = { label: string; done: boolean; hint: string; href: string; phase: string };

export default async function OverviewPage() {
  const actor = await requireActor();
  const project = await getProject();
  const [integrations, balance, admins, gsc7, gsc28, ga4, criticalIssues, criticalAlerts, lastCrawl, ranks] = await Promise.all([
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
  ]);
  const [aiRuns, openTasks] = await Promise.all([
    trend(project.id, 2),
    prisma.task.findMany({ where: { projectId: project.id, status: "OPEN" }, select: { id: true, title: true, priority: true, dueDate: true, createdAt: true, source: true }, take: 200 }),
  ]);
  const rankChanges = importantRankChanges(ranks.rows);
  const aiCur = aiRuns.length ? aiTotals(aiRuns[aiRuns.length - 1].stats) : null;
  const aiPrev = aiRuns.length > 1 ? aiTotals(aiRuns[0].stats) : null;
  const aiLastAt = aiRuns.length ? aiRuns[aiRuns.length - 1].startedAt : null;
  const priorityTasks = sortPriorityTasks(openTasks).slice(0, PRIORITY_TASKS_MAX);
  const today = new Date(new Date().toISOString().slice(0, 10));
  const pct = (v: number | null) => (v == null ? "—" : `%${Math.round(v * 100)}`);
  const pp = (cur: number | null, prev: number | null) => (cur == null || prev == null ? null : `${cur >= prev ? "+" : "−"}${Math.abs(Math.round((cur - prev) * 100))} puan, önceki çalıştırmaya göre`);
  const measuredKw = ranks.rows.filter((r) => r.lastMeasuredAt);
  const bands = bandCounts(ranks.rows);
  const lastRankAt = measuredKw.reduce<Date | null>((a, r) => (!a || r.lastMeasuredAt! > a ? r.lastMeasuredAt : a), null);
  const anyData = Boolean(gsc7 || ga4 || lastCrawl);
  const conv = ga4 ? conversionKpi({ ...ga4, verified: await verifiedConversions(project.id, ga4.range.cur, ga4.range.prev) }) : null;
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
        <Metric
          label="AI yanıtlarında kaynak gösterimi"
          value={aiCur && aiCur.answered ? pct(aiCur.citeRate) : null}
          hint={aiCur && aiCur.answered ? `${aiCur.cited}/${aiCur.answered} yanıtta ${project.siteUrl.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")} kaynak` : undefined}
          source={<SourceChip source="LLM Responses" kind="Örneklem" at={aiLastAt ? fmtDate(aiLastAt) : null} />}
        />
      </div>

      {gsc28 || ga4 ? (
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
                <Kpi k={conv!.label} v={Math.round(conv!.value).toLocaleString("tr-TR")} d={fmtChange(change(conv!.value, conv!.prev))} />
              </dl>
              <p className="mt-4 text-xs text-muted">
                {ga4.events.length ? ga4.events.map((e) => `${e.name}: ${Math.round(e.count)}`).join(" · ") : "Organik kanalda temel etkinlik (dönüşüm) kaydı yok."}
              </p>
            </Card>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card title="Önemli sıralama değişimleri" description={`Ana konum, organik · son iki ölçüm · en az ${RANK_MOVE_MIN} sıra ya da ilk 3/10 sınırı`}>
          {rankChanges.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {rankChanges.map((c) => (
                <li key={c.id} className="flex items-start gap-3 py-2.5">
                  {c.up ? <ArrowUp aria-label="Yükseldi" className="mt-0.5 size-4 shrink-0 text-success" /> : <ArrowDown aria-label="Düştü" className="mt-0.5 size-4 shrink-0 text-danger" />}
                  <div className="min-w-0 flex-1">
                    <Link href={`/anahtar-kelimeler/${c.id}`} className="text-[13.5px] font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
                      {c.text}
                    </Link>
                    <p className="text-xs text-muted">
                      {c.device} · {c.reason}
                    </p>
                  </div>
                  <span className="tabular shrink-0 text-[13px] whitespace-nowrap">
                    <span className="text-muted">{c.prev ?? "100+"}</span> → <span className="font-semibold">{c.cur ?? "100+"}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">{measuredKw.length ? "Son ölçümde önemli bir değişim yok." : "Henüz iki ölçüm yok."}</p>
          )}
        </Card>

        <Card title="AI görünürlüğü özeti" description="Son AI testi · tüm platformlar toplamı">
          {aiCur && aiCur.answered ? (
            <>
              <dl className="grid grid-cols-2 gap-4">
                <Kpi k="Bifire anıldı" v={pct(aiCur.mentionRate)} d={pp(aiCur.mentionRate, aiPrev?.mentionRate ?? null)} />
                <Kpi k="Kaynak gösterildi" v={pct(aiCur.citeRate)} d={pp(aiCur.citeRate, aiPrev?.citeRate ?? null)} />
              </dl>
              <p className="mt-3 text-xs text-muted">
                {aiCur.answered} yanıt · {aiLastAt ? fmtDate(aiLastAt) : ""} · <TextLink href="/ai-gorunurlugu">AI görünürlüğü →</TextLink>
              </p>
            </>
          ) : (
            <p className="text-[13px] text-muted">Henüz AI testi yapılmadı.</p>
          )}
        </Card>

        <Card title="Haftanın öncelikli görevleri" description={`${openTasks.length} açık görev · öncelik ve son tarihe göre`}>
          {priorityTasks.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {priorityTasks.map((t) => (
                <li key={t.id} className="flex items-start gap-3 py-2.5">
                  <Badge tone={TASK_PRIORITY_VIEW[t.priority][1]}>{TASK_PRIORITY_VIEW[t.priority][0]}</Badge>
                  <div className="min-w-0 flex-1">
                    <Link href={`/teknik-seo/gorevler/${t.id}`} className="text-[13.5px] font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
                      {t.title}
                    </Link>
                    {t.dueDate ? <p className={cn("text-xs", t.dueDate < today ? "font-semibold text-danger" : "text-muted")}>Son tarih {fmtDate(t.dueDate)}{t.dueDate < today ? " · gecikti" : ""}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">Açık görev yok.</p>
          )}
          <p className="mt-3 text-xs">
            <TextLink href="/teknik-seo/gorevler">Tüm görevler →</TextLink>
          </p>
        </Card>
      </div>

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
              <TextLink href="/api-control-center/butce">Bütçe ve maliyet →</TextLink>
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
