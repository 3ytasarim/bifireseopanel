import type { Metadata } from "next";
import Link from "next/link";
import { Radar } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { issueFilter, issueOrder, issueWhere } from "@/lib/services/list-filters";
import { ISSUE_RULES, SEVERITY_ORDER, SEVERITY_VIEW } from "@/lib/site/issues";
import { pathOf } from "@/lib/site/url";
import { crawlNow } from "../ayarlar/actions";
import { openTaskFromAlert, openTaskFromIssue } from "./gorevler/actions";
import { TechTabs } from "./tabs";
import { inspectionLabel, recentPsi } from "@/lib/services/google-stats";

export const metadata: Metadata = { title: "Teknik SEO" };

const PAGE_SIZE = 50;
const RUN_STATUS: Record<string, [string, "success" | "danger" | "info"]> = { DONE: ["Bitti", "success"], FAILED: ["Hata", "danger"], RUNNING: ["Çalışıyor", "info"] };

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const ACTIVE_TASK = { in: ["OPEN", "APPLIED"] } as Prisma.EnumTaskStatusFilter;

export default async function TechnicalSeoPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const filter = issueFilter(sp);
  const { severity, type, resolved } = filter;
  const pageNo = Math.max(1, Number.parseInt(one(sp.s), 10) || 1);

  const where = issueWhere(project.id, filter);
  const exportQs = new URLSearchParams(Object.entries({ onem: severity, tur: type, durum: resolved ? "cozuldu" : null }).filter((e): e is [string, string] => Boolean(e[1])));
  const [alerts, runs, bySeverity, byType, total, issues] = await Promise.all([
    prisma.alert.findMany({ where: { projectId: project.id, resolvedAt: null }, orderBy: [{ severity: "asc" }, { openedAt: "asc" }], select: { id: true, title: true, severity: true, openedAt: true } }),
    prisma.crawlRun.findMany({ where: { projectId: project.id }, orderBy: { startedAt: "desc" }, take: 8 }),
    prisma.crawlIssue.groupBy({ by: ["severity"], where: { projectId: project.id, resolvedAt: null }, _count: true }),
    prisma.crawlIssue.groupBy({ by: ["type"], where: { projectId: project.id, resolvedAt: null, ...(severity ? { severity } : {}) }, _count: true }),
    prisma.crawlIssue.count({ where }),
    prisma.crawlIssue.findMany({
      where,
      orderBy: issueOrder(filter),
      skip: (pageNo - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const isAdmin = actor.role === "ADMIN";
  const [activeTasks, taskCount] = await Promise.all([
    prisma.task.findMany({ where: { projectId: project.id, status: ACTIVE_TASK, OR: [{ issueId: { in: issues.map((i) => i.id) } }, { alertId: { in: alerts.map((a) => a.id) } }] }, select: { id: true, issueId: true, alertId: true } }),
    prisma.task.count({ where: { projectId: project.id, status: ACTIVE_TASK } }),
  ]);
  const taskByIssue = new Map(activeTasks.filter((t) => t.issueId).map((t) => [t.issueId!, t.id]));
  const taskByAlert = new Map(activeTasks.filter((t) => t.alertId).map((t) => [t.alertId!, t.id]));
  const [inspections, published, psi] = await Promise.all([
    prisma.urlInspection.findMany({ where: { projectId: project.id }, select: { url: true, verdict: true, coverageState: true, error: true, inspectedAt: true } }),
    prisma.page.findMany({ where: { projectId: project.id, status: "PUBLISHED" }, select: { id: true, url: true } }),
    recentPsi(project.id),
  ]);
  const publishedIds = new Map(published.map((p) => [p.url, p.id]));
  const liveInspections = inspections.filter((i) => publishedIds.has(i.url));
  const indexed = liveInspections.filter((i) => i.verdict === "PASS").length;
  const lastInspected = inspections.reduce<Date | null>((a, i) => (!a || i.inspectedAt > a ? i.inspectedAt : a), null);
  const notIndexed = liveInspections.filter((i) => i.verdict && i.verdict !== "PASS");
  const byCoverage = new Map<string, number>();
  for (const i of notIndexed) byCoverage.set(i.coverageState ?? "Bilinmiyor", (byCoverage.get(i.coverageState ?? "Bilinmiyor") ?? 0) + 1);
  // URL × strateji başına en son ölçüm.
  const latestPsi = new Map<string, (typeof psi)[number]>();
  for (const r of psi) if (!latestPsi.has(`${r.url}|${r.strategy}`)) latestPsi.set(`${r.url}|${r.strategy}`, r);
  const psiUrls = [...new Set([...latestPsi.values()].map((r) => r.url))];
  const pageIds = new Map(
    (await prisma.page.findMany({ where: { projectId: project.id, url: { in: issues.map((i) => i.url) } }, select: { id: true, url: true } })).map((p) => [p.url, p.id]),
  );
  const sevCount = new Map(bySeverity.map((r) => [r.severity, r._count]));
  const lastDone = runs.find((r) => r.status === "DONE");
  const running = runs.find((r) => r.status === "RUNNING");
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const q = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur = { onem: severity, tur: type, durum: resolved ? "cozuldu" : null, s: null as string | null, ...patch };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/teknik-seo?${s}` : "/teknik-seo";
  };

  return (
    <>
      <PageHeader
        eyebrow="Tarama"
        title="Teknik SEO"
        description="Sitenin yayındaki sayfaları her pazar 02:00'da taranır (saniyede bir istek, robots.txt kurallarına uyarak). Sorunlar düzelince bir sonraki taramada kendiliğinden kapanır."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/teknik-seo/disa-aktar${exportQs.size ? `?${exportQs}` : ""}`} className={cn(btn.base, btn.secondary)}>
              CSV indir
            </a>
            {actor.role === "ADMIN" ? <ActionForm action={crawlNow} label="Şimdi tara" pendingText="Kuyruğa alınıyor…" inline /> : null}
          </div>
        }
      />
      <TechTabs active="tarama" counts={{ tasks: taskCount }} />

      {alerts.length ? (
        <div className="mb-4">
          <Notice tone={alerts.some((a) => a.severity === "CRITICAL") ? "danger" : "warning"} title={`Günlük kontrollerde ${alerts.length} açık uyarı`}>
            <ul className="mt-1 flex flex-col gap-0.5">
              {alerts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    {a.title} <span className="text-xs">· {fmtDateTime(a.openedAt)}</span>
                  </span>
                  {taskByAlert.get(a.id) ? (
                    <Link href={`/teknik-seo/gorevler/${taskByAlert.get(a.id)}`} className="text-xs font-semibold underline underline-offset-4">
                      Görevi gör
                    </Link>
                  ) : isAdmin ? (
                    <ActionForm inline action={openTaskFromAlert.bind(null, a.id)} label="Görev aç" variant="ghost" pendingText="Açılıyor…" />
                  ) : null}
                </li>
              ))}
            </ul>
            {actor.role === "ADMIN" ? (
              <Link href="/ayarlar/uyarilar" className="mt-2 inline-block font-semibold underline underline-offset-4">
                Uyarı ayarları
              </Link>
            ) : null}
          </Notice>
        </div>
      ) : null}

      {running ? (
        <div className="mb-4">
          <Notice tone="info" title="Tarama sürüyor">
            {fmtDateTime(running.startedAt)} başladı · şu ana kadar {running.pagesCrawled} sayfa. Bitince sonuçlar burada görünür.
          </Notice>
        </div>
      ) : null}

      {!lastDone ? (
        <EmptyState icon={<Radar aria-hidden className="size-6" />} title="Henüz tarama yapılmadı">
          İlk tarama pazar 02:00&apos;da otomatik çalışır. Hemen görmek için &quot;Şimdi tara&quot; düğmesini kullanın.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {SEVERITY_ORDER.map((s) => (
              <Link key={s} href={q({ onem: severity === s ? null : s, tur: null, durum: null })} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
                <Metric
                  label={`${SEVERITY_VIEW[s][0]} önemde açık sorun`}
                  value={(sevCount.get(s) ?? 0).toLocaleString("tr-TR")}
                  source={s === "CRITICAL" ? <SourceChip source="Site taraması" kind="Birinci taraf" at={fmtDateTime(lastDone.finishedAt)} /> : undefined}
                />
              </Link>
            ))}
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap gap-2" aria-label="Duruma göre">
              <Link href={q({ durum: null })} className={chip(!resolved)}>
                Açık
              </Link>
              <Link href={q({ durum: "cozuldu" })} className={chip(resolved)}>
                Çözülen
              </Link>
              {severity ? (
                <Link href={q({ onem: null, tur: null })} className={chip(true)}>
                  Önem: {SEVERITY_VIEW[severity][0]} ✕
                </Link>
              ) : null}
            </div>
            {!resolved ? (
              <div className="mb-4 flex flex-wrap gap-2" aria-label="Sorun türüne göre">
                {byType
                  .sort((a, b) => SEVERITY_ORDER.indexOf(ISSUE_RULES[a.type]?.severity ?? "LOW") - SEVERITY_ORDER.indexOf(ISSUE_RULES[b.type]?.severity ?? "LOW") || b._count - a._count)
                  .map((t) => (
                    <Link key={t.type} href={q({ tur: type === t.type ? null : t.type })} className={chip(type === t.type)}>
                      {ISSUE_RULES[t.type]?.label ?? t.type} <span className="tabular text-muted">{t._count}</span>
                    </Link>
                  ))}
              </div>
            ) : null}
            {type ? <p className="mb-3 text-[13px] text-muted">{ISSUE_RULES[type].help}</p> : null}

            <p className="mb-2 text-xs text-muted" aria-live="polite">
              {total.toLocaleString("tr-TR")} kayıt{total > PAGE_SIZE ? ` · ${pageNo}/${pages}. sayfa` : ""}
            </p>
            <DataTable
              head={["Adres", "Sorun", "Önem", "Ayrıntı", resolved ? "Çözüldü" : "İlk görülme", ...(resolved ? [] : ["Görev"])]}
              empty={resolved ? "Henüz çözülen sorun yok." : "Bu filtreyle açık sorun yok."}
              rows={issues.map((i) => {
                const pid = pageIds.get(i.url);
                return [
                  pid ? (
                    <Link key="u" href={`/sayfalar/${pid}`} className="font-semibold break-all text-accent-ink underline-offset-4 hover:underline">
                      {pathOf(i.url)}
                    </Link>
                  ) : (
                    <span key="u" className="font-semibold break-all">{pathOf(i.url)}</span>
                  ),
                  <span key="t">{ISSUE_RULES[i.type]?.label ?? i.type}</span>,
                  <Badge key="s" tone={SEVERITY_VIEW[i.severity][1]}>{SEVERITY_VIEW[i.severity][0]}</Badge>,
                  <span key="d" className="line-clamp-3 max-w-sm break-words text-[13px] text-muted">{describe(i.type, i.detail)}</span>,
                  <span key="f" className="whitespace-nowrap text-muted">
                    {fmtDate(resolved ? i.resolvedAt : i.firstSeenAt)}
                    {!resolved && i.reopenCount ? <span className="block text-xs">{i.reopenCount}× yeniden açıldı</span> : null}
                  </span>,
                  ...(resolved
                    ? []
                    : [
                        taskByIssue.get(i.id) ? (
                          <Link key="g" href={`/teknik-seo/gorevler/${taskByIssue.get(i.id)}`} className="text-[13px] font-semibold whitespace-nowrap text-accent-ink underline-offset-4 hover:underline">
                            Görevi gör
                          </Link>
                        ) : isAdmin ? (
                          <ActionForm key="g" inline action={openTaskFromIssue.bind(null, i.id)} label="Görev aç" variant="ghost" pendingText="Açılıyor…" />
                        ) : (
                          <span key="g" className="text-muted">—</span>
                        ),
                      ]),
                ];
              })}
            />
            {pages > 1 ? (
              <nav aria-label="Sayfalama" className="mt-4 flex items-center justify-between gap-3">
                {pageNo > 1 ? (
                  <Link href={q({ s: String(pageNo - 1) })} className={cn(btn.base, btn.secondary)}>
                    Önceki
                  </Link>
                ) : (
                  <span />
                )}
                {pageNo < pages ? (
                  <Link href={q({ s: String(pageNo + 1) })} className={cn(btn.base, btn.secondary)}>
                    Sonraki
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </Card>
        </>
      )}

      {inspections.length ? (
        <Card
          title="İndeks durumu (Google URL Denetimi)"
          description={`Her gün yaklaşık 120 sayfa denetlenir; tüm sayfalar haftada en az bir kez. ${liveInspections.length} / ${published.length} yayındaki sayfa denetlendi.`}
          className="mt-4"
        >
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <Metric label="İndekste" value={indexed.toLocaleString("tr-TR")} source={<SourceChip source="URL Denetimi" kind="Birinci taraf" at={lastInspected ? fmtDateTime(lastInspected) : null} />} />
            <Metric label="İndekste değil" value={notIndexed.length.toLocaleString("tr-TR")} hint="Google'ın verdiği nedene göre aşağıda" />
            <Metric label="Henüz denetlenmedi" value={Math.max(0, published.length - liveInspections.length).toLocaleString("tr-TR")} />
          </div>
          {notIndexed.length ? (
            <DataTable
              head={["Adres", "Durum", "Google'ın açıklaması", "Denetlendi"]}
              rows={notIndexed
                .sort((a, b) => (a.coverageState ?? "").localeCompare(b.coverageState ?? "", "tr"))
                .slice(0, 100)
                .map((i) => {
                  const [label, tone] = inspectionLabel(i);
                  return [
                    <Link key="u" href={`/sayfalar/${publishedIds.get(i.url)}`} className="font-semibold break-all text-accent-ink underline-offset-4 hover:underline">
                      {pathOf(i.url)}
                    </Link>,
                    <Badge key="s" tone={tone}>{label}</Badge>,
                    <span key="c" className="text-[13px] text-muted">{i.coverageState ?? "—"}</span>,
                    <span key="d" className="whitespace-nowrap text-muted">{fmtDate(i.inspectedAt)}</span>,
                  ];
                })}
            />
          ) : (
            <p className="text-[13px] text-muted">Denetlenen tüm sayfalar indekste.</p>
          )}
          {byCoverage.size > 1 ? (
            <p className="mt-3 text-xs text-muted">
              {[...byCoverage.entries()].map(([k, v]) => `${k}: ${v}`).join(" · ")}
            </p>
          ) : null}
        </Card>
      ) : null}

      {psiUrls.length ? (
        <Card title="PageSpeed (önemli sayfalar)" description="Her pazar 05:00 ölçülür. Lab skoru tek ölçümdür ve dalgalanır; saha verisi (CrUX) gerçek kullanıcıların son 28 günüdür." className="mt-4">
          <DataTable
            head={["Adres", "Mobil", "Masaüstü", "Saha LCP", "Saha INP", "Saha CLS", "Ölçüm"]}
            rows={psiUrls.map((u) => {
              const m = latestPsi.get(`${u}|mobile`);
              const d = latestPsi.get(`${u}|desktop`);
              const field = m?.fieldLcpMs !== null && m?.fieldLcpMs !== undefined ? m : d;
              return [
                <span key="u" className="font-semibold break-all">{pathOf(u)}</span>,
                <Score key="m" r={m} />,
                <Score key="d" r={d} />,
                <span key="l" className="tabular whitespace-nowrap">{field?.fieldLcpMs ? `${(field.fieldLcpMs / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sn` : "—"}</span>,
                <span key="i" className="tabular whitespace-nowrap">{field?.fieldInpMs ? `${field.fieldInpMs} ms` : "—"}</span>,
                <span key="c" className="tabular">{field?.fieldCls !== null && field?.fieldCls !== undefined ? field.fieldCls.toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : "—"}</span>,
                <span key="t" className="whitespace-nowrap text-muted">
                  {fmtDate((m ?? d)?.measuredAt ?? null)}
                  {field?.fieldScope === "origin" ? <span className="block text-xs">saha: site geneli</span> : null}
                </span>,
              ];
            })}
          />
        </Card>
      ) : null}

      {runs.length ? (
        <Card title="Tarama geçmişi" className="mt-4">
          <DataTable
            head={["Başladı", "Durum", "Sayfa", "İç bağlantı", "Açılan", "Kapanan", "Süre"]}
            rows={runs.map((r) => [
              <span key="a" className="whitespace-nowrap">{fmtDateTime(r.startedAt)}</span>,
              <span key="s" className="flex flex-col gap-1">
                <Badge tone={RUN_STATUS[r.status][1]}>{RUN_STATUS[r.status][0]}</Badge>
                {r.error ? <span className="text-xs text-muted">{r.error}</span> : null}
              </span>,
              <span key="p" className="tabular">{r.pagesCrawled.toLocaleString("tr-TR")}</span>,
              <span key="l" className="tabular">{r.linksFound.toLocaleString("tr-TR")}</span>,
              <span key="o" className="tabular">{r.issuesOpened}</span>,
              <span key="c" className="tabular">{r.issuesResolved}</span>,
              <span key="d" className="tabular whitespace-nowrap text-muted">{r.finishedAt ? duration(r.finishedAt.getTime() - r.startedAt.getTime()) : "—"}</span>,
            ])}
          />
        </Card>
      ) : null}
    </>
  );
}

function Score({ r }: { r?: { performance: number | null; error: string | null } }) {
  if (!r) return <span className="text-muted">—</span>;
  if (r.performance === null) return <span className="text-xs text-muted" title={r.error ?? undefined}>Ölçülemedi</span>;
  const tone = r.performance >= 90 ? "success" : r.performance >= 50 ? "warning" : "danger";
  return <Badge tone={tone}>{r.performance}</Badge>;
}

function duration(ms: number) {
  const m = Math.round(ms / 60_000);
  return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} sn` : `${m} dk`;
}

/** Sorun ayrıntısını tek satır Türkçe açıklamaya çevirir. */
function describe(type: string, detail: Prisma.JsonValue): string {
  const d = (detail && typeof detail === "object" && !Array.isArray(detail) ? detail : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => pathOf(String(x))).join(", ") : "");
  switch (type) {
    case "http_5xx":
      return d.error ? String(d.error) : `HTTP ${d.status}`;
    case "http_4xx":
      return `HTTP ${d.status}`;
    case "redirected":
      return `→ ${d.to ? pathOf(String(d.to)) : "?"} (${d.hops} adım)`;
    case "redirect_chain":
      return `${list(d.chain)} → ${d.to ? pathOf(String(d.to)) : "?"}`;
    case "canonical_other":
      return `Canonical: ${d.canonical}`;
    case "noindex_listed":
      return `robots: ${d.robots}`;
    case "title_long":
      return `${d.length} karakter`;
    case "title_duplicate":
      return `“${d.title}” · ${d.count} sayfada: ${list(d.others)}`;
    case "meta_duplicate":
      return `${d.count} sayfada aynı: ${list(d.others)}`;
    case "content_duplicate":
      return `Aynı metin ${d.count} sayfada: ${list(d.others)}`;
    case "content_similar":
      return `${Number(d.count) - 1} benzer sayfa (fark ${d.distance}/64): ${list(d.others)}`;
    case "h1_multiple":
      return `${d.count} adet H1`;
    case "img_alt_missing":
      return `${d.count} görsel`;
    case "slow_response":
      return `${d.ms} ms`;
    case "broken_links":
      return `${d.count} kırık hedef: ${list(d.targets)}`;
    default:
      return "—";
  }
}

function chip(active: boolean) {
  return cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
    active ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong bg-surface hover:border-accent",
  );
}
