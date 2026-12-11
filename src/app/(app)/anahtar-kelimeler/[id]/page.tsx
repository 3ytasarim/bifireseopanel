import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { SerpDevice, SerpType } from "@prisma/client";
import { RankChart, type RankSeries } from "@/components/rank-chart";
import { RankValue } from "@/components/rank";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { domainMatches, FEATURE_LABELS, normalizeDomain, rankDelta, type SummaryItem } from "@/lib/serp/core";
import { fmtPos } from "@/lib/services/google-stats";
import { liveCostPerKeyword } from "@/lib/services/keywords";
import { latestVolumes } from "@/lib/services/volume";
import { keywordByLocation, keywordCompetitorRanks, sameUrl, SLOTS } from "@/lib/services/rankings";
import { getSetting } from "@/lib/settings";
import { MAIN_LOCATION } from "@/lib/serp/locations";
import { pathOf } from "@/lib/site/url";
import { TASK_STATUS_VIEW } from "@/lib/tasks/core";
import { measureNow } from "../actions";

export const metadata: Metadata = { title: "Kelime ayrıntısı" };

const DAY = 86_400_000;
const SELF_COLORS: Record<string, string> = { "ORGANIC:MOBILE": "var(--series-1)", "ORGANIC:DESKTOP": "var(--series-2)", "MAPS:DESKTOP": "var(--series-3)" };
const COMP_COLORS = ["var(--series-4)", "var(--series-5)", "var(--series-6)", "var(--series-7)"];
const MAX_COMPETITORS = 4;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const RESULT_VIEWS = { mobil: "ORGANIC:MOBILE", masaustu: "ORGANIC:DESKTOP", harita: "MAPS:DESKTOP" } as const;

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/** Aynı gün birden çok ölçüm varsa (canlı + zamanlı) günün son ölçümü kalır. */
function perDay(points: { measuredAt: Date; position: number | null }[]) {
  const byDay = new Map<number, { t: number; p: number | null }>();
  for (const o of points) byDay.set(Math.floor(o.measuredAt.getTime() / DAY), { t: o.measuredAt.getTime(), p: o.position });
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

export default async function KeywordDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getProject();
  const sp = await searchParams;
  const kw = await prisma.keyword.findFirst({ where: { id, projectId: project.id }, include: { group: true, targetPage: { select: { id: true, url: true, path: true } } } });
  if (!kw) notFound();

  const since = daysAgo(364);
  const [observations, competitors, tasks, liveCost, volumes] = await Promise.all([
    prisma.rankObservation.findMany({ where: { keywordId: kw.id, location: "", measuredAt: { gte: since } }, orderBy: { measuredAt: "asc" }, select: { competitorId: true, type: true, device: true, measuredAt: true, position: true, url: true } }),
    prisma.competitor.findMany({ where: { projectId: project.id }, select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } }),
    prisma.task.findMany({ where: { keywordId: kw.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, title: true, status: true, createdAt: true } }),
    liveCostPerKeyword(project.id),
    latestVolumes([kw.id]),
  ]);
  const volume = volumes.get(kw.id) ?? null;
  const [compRanks, byLocation, locs, measurement] = await Promise.all([keywordCompetitorRanks(project.id, kw.id), keywordByLocation(kw.id), getSetting(project.id, "locations"), getSetting(project.id, "measurement")]);
  // Ana konum + ayardaki ek konumlar + ayardan silinmiş ama verisi olan konumlar.
  const locationKeys = [...new Set([MAIN_LOCATION, ...locs.list.map((l) => l.key), ...byLocation.map((r) => r.location)])];
  const locationName = (k: string) => (k === MAIN_LOCATION ? `Ana konum (${measurement.countryName} / ${measurement.mapsLabel})` : (locs.list.find((l) => l.key === k)?.label ?? `${k} (ayardan silindi)`));
  const hasCompRanks = compRanks.some((c) => c.id !== null && Object.values(c.cells).some((x) => x?.position != null));
  const self = observations.filter((o) => o.competitorId === null);

  // Rakip seçimi: organik mobil sonuçta görülen rakipler; varsayılan en iyi sıradaki 2'si.
  const seenComps = new Map<string, number>();
  for (const o of observations) if (o.competitorId && o.type === "ORGANIC" && o.device === "MOBILE" && o.position != null) seenComps.set(o.competitorId, Math.min(seenComps.get(o.competitorId) ?? 1e9, o.position));
  const compChoices = competitors.filter((c) => seenComps.has(c.id));
  const requested = many(sp.rakip).filter((r) => seenComps.has(r));
  const selected = (sp.rakip !== undefined ? requested : [...seenComps.entries()].sort((a, b) => a[1] - b[1]).map(([cid]) => cid).slice(0, 2)).slice(0, MAX_COMPETITORS);
  // Seçim yok anlamına gelen işaret: ?rakip= (boş).
  const toggleHref = (cid: string) => {
    const next = selected.includes(cid) ? selected.filter((x) => x !== cid) : [...selected, cid].slice(-MAX_COMPETITORS);
    const p = new URLSearchParams();
    const view = one(sp.sonuc);
    if (view) p.set("sonuc", view);
    if (next.length) for (const n of next) p.append("rakip", n);
    else p.set("rakip", "");
    return `/anahtar-kelimeler/${kw.id}?${p}`;
  };

  const series: RankSeries[] = [
    ...SLOTS.map((s) => ({
      key: s.key,
      label: s.type === "MAPS" ? "Bifire · harita" : `Bifire · ${s.label.toLocaleLowerCase("tr-TR")}`,
      color: SELF_COLORS[s.key],
      dashed: s.type === "MAPS",
      notFound: s.type === "MAPS" ? "Yok" : "100+",
      points: perDay(self.filter((o) => o.type === s.type && o.device === s.device)),
    })),
    ...selected.map((cid, i) => ({
      key: cid,
      label: `${competitors.find((c) => c.id === cid)?.name ?? "Rakip"} · mobil`,
      color: COMP_COLORS[i],
      points: perDay(observations.filter((o) => o.competitorId === cid && o.type === "ORGANIC" && o.device === "MOBILE")),
    })),
  ].filter((s) => s.points.length > 0);

  // Son ölçümün ilk 20 sonucu.
  const viewKey = (Object.keys(RESULT_VIEWS) as (keyof typeof RESULT_VIEWS)[]).includes(one(sp.sonuc) as keyof typeof RESULT_VIEWS) ? (one(sp.sonuc) as keyof typeof RESULT_VIEWS) : "mobil";
  const [vType, vDevice] = RESULT_VIEWS[viewKey].split(":") as [SerpType, SerpDevice];
  const snapshot = await prisma.serpSnapshot.findFirst({ where: { keywordId: kw.id, type: vType, device: vDevice, location: "" }, orderBy: { measuredAt: "desc" } });
  const items = ((snapshot?.items as { items?: SummaryItem[] } | null)?.items ?? []).slice(0, 20);
  const siteDomain = normalizeDomain(project.siteUrl) ?? "";
  const compOf = (d: string | null) => (d ? competitors.find((c) => domainMatches(d, c.domain)) : undefined);
  const viewHref = (v: string) => {
    const p = new URLSearchParams();
    p.set("sonuc", v);
    if (sp.rakip !== undefined) {
      if (selected.length) for (const n of selected) p.append("rakip", n);
      else p.set("rakip", "");
    }
    return `/anahtar-kelimeler/${kw.id}?${p}`;
  };

  // Son ölçüm (her slot) ve hedef URL uyuşmazlık geçmişi.
  const latest = SLOTS.map((s) => {
    const list = self.filter((o) => o.type === s.type && o.device === s.device);
    return { slot: s, cur: list[list.length - 1] ?? null, prev: list[list.length - 2] ?? null };
  });
  const organicSelf = self.filter((o) => o.type === "ORGANIC" && o.url);
  const mismatches = kw.targetPage ? organicSelf.filter((o) => !sameUrl(o.url!, kw.targetPage!.url)).reverse().slice(0, 20) : [];
  const rankingUrls = [...new Set(organicSelf.slice(-6).map((o) => o.url!))];

  // Search Console: aynı sorgu, son 4 hafta (ağırlıklı ortalama konum).
  const lastWeek = await prisma.gscQueryWeek.findFirst({ where: { projectId: project.id }, orderBy: { weekStart: "desc" }, select: { weekStart: true } });
  const gscRows = lastWeek
    ? await prisma.gscQueryWeek.findMany({ where: { projectId: project.id, query: kw.normalized, weekStart: { gte: new Date(lastWeek.weekStart.getTime() - 3 * 7 * DAY) } }, select: { url: true, clicks: true, impressions: true, position: true } })
    : [];
  const gsc = gscRows.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions, w: a.w + r.position * r.impressions }), { clicks: 0, impressions: 0, w: 0 });
  const gscTop = [...gscRows].sort((a, b) => b.impressions - a.impressions)[0];
  const liveCostText = liveCost.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

  return (
    <>
      <Link href="/anahtar-kelimeler" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-fg">
        <ArrowLeft aria-hidden className="size-4" /> Anahtar Kelimeler
      </Link>
      <PageHeader
        eyebrow={kw.group?.name ?? "Anahtar kelime"}
        title={kw.text}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {kw.active ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>}
            <span>Hedef URL: {kw.targetPage ? <TextLink href={`/sayfalar/${kw.targetPage.id}`}>{kw.targetPage.path}</TextLink> : "atanmadı"}</span>
            <span className="text-muted">· Son ölçüm {fmtDateTime(kw.lastMeasuredAt)}</span>
            <span className="text-muted">
              · Aylık arama hacmi{" "}
              {volume?.volume != null ? (
                <strong className="text-fg">
                  {volume.volume.toLocaleString("tr-TR")}
                  {volume.avg12 != null ? ` (12 ay ort. ${volume.avg12.toLocaleString("tr-TR")})` : ""}
                </strong>
              ) : (
                "henüz çekilmedi"
              )}
            </span>
          </span>
        }
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-start gap-2">
              {kw.active ? (
                <ActionForm
                  inline
                  action={measureNow}
                  label="Şimdi ölç"
                  pendingText="Başlatılıyor…"
                  confirm={`"${kw.text}" canlı kuyrukta hemen ölçülür (organik mobil + masaüstü + harita). Tahmini maliyet ${liveCostText} USD. Devam edilsin mi?`}
                >
                  <input type="hidden" name="ids" value={kw.id} />
                </ActionForm>
              ) : null}
              <Link href={`/teknik-seo/gorevler/yeni?kelime=${kw.id}`} className={cn(btn.base, btn.secondary)}>
                Görev aç
              </Link>
              <Link href={`/anahtar-kelimeler/kelimeler?edit=${kw.id}`} className={cn(btn.base, btn.ghost)}>
                Düzenle
              </Link>
            </div>
          ) : null
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {latest.map(({ slot, cur, prev }) => (
          <div key={slot.key} className="rounded-xl border border-line bg-surface p-4">
            <p className="text-xs text-muted">{slot.type === "MAPS" ? "Harita (İstanbul)" : `Organik ${slot.label.toLocaleLowerCase("tr-TR")}`}</p>
            <p className="mt-1 text-2xl font-bold">
              {cur ? (
                <RankValue
                  position={cur.position}
                  delta={prev ? rankDelta(prev.position, cur.position) : null}
                  hasPrev={Boolean(prev)}
                  notFound={slot.type === "MAPS" ? "Yok" : "100+"}
                />
              ) : (
                <span className="text-base font-normal text-muted">Ölçülmedi</span>
              )}
            </p>
            {cur ? <p className="mt-1 text-xs text-muted">{fmtDate(cur.measuredAt)}</p> : null}
          </div>
        ))}
      </div>

      <Card
        className="mb-4"
        title="Sıra geçmişi"
        description="Son 52 hafta · çizgide boşluk: o ölçümde ilk 100'de (haritada listede) değil. Rakipler organik mobil sonuçtan."
      >
        {series.length ? (
          <>
            {compChoices.length ? (
              <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Grafikte gösterilecek rakipler">
                <span className="text-xs text-muted">Rakip (en fazla {MAX_COMPETITORS}):</span>
                {compChoices.map((c) => (
                  <Link key={c.id} href={toggleHref(c.id)} aria-current={selected.includes(c.id) ? "true" : undefined} className={chip(selected.includes(c.id))}>
                    {c.name}
                  </Link>
                ))}
              </div>
            ) : null}
            <RankChart series={series} />
            <div className="mt-3">
              <SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={kw.lastMeasuredAt ? fmtDate(kw.lastMeasuredAt) : null} />
            </div>
          </>
        ) : (
          <EmptyState title="Henüz ölçüm yok">{kw.active ? "Kelime bir sonraki pazar 03:00 ölçümünde ölçülür; beklemek istemezseniz “Şimdi ölç”." : "Kelime pasif; ölçülmüyor."}</EmptyState>
        )}
      </Card>

      {compRanks.length > 1 ? (
        <Card className="mb-4" title="Rakiplerin sırası" description="Ana konum · son ölçüm ve bir önceki ölçüme göre değişim. Rakip sonuçta yoksa —.">
          {hasCompRanks || compRanks[0].cells["ORGANIC:MOBILE"] ? (
            <DataTable
              label="Takip edilen rakiplerin bu kelimedeki sırası"
              head={["", ...SLOTS.map((s) => s.label), "Sıralanan URL (mobil)"]}
              rows={compRanks.map((c) => [
                <span key="n" className={cn("font-semibold whitespace-nowrap", c.id === null && "text-accent-ink")} title={c.domain ?? undefined}>
                  {c.name}
                </span>,
                ...SLOTS.map((s) => {
                  const x = c.cells[s.key];
                  return x ? <RankValue key={s.key} position={x.position} delta={x.delta} notFound={c.id === null ? (s.type === "MAPS" ? "Yok" : "100+") : "—"} /> : <span key={s.key} className="text-muted">—</span>;
                }),
                c.cells["ORGANIC:MOBILE"]?.url ? (
                  <span key="u" className="break-all text-muted">
                    {c.cells["ORGANIC:MOBILE"]!.url}
                  </span>
                ) : (
                  <span key="u" className="text-muted">—</span>
                ),
              ])}
            />
          ) : (
            <p className="text-sm text-muted">Bu kelime henüz ölçülmedi.</p>
          )}
        </Card>
      ) : null}

      {locationKeys.length > 1 ? (
        <Card className="mb-4" title="Konumlara göre" description="Her konumda Bifire'ın son ölçülen sırası. Ek konumlar haftalık ölçümde ölçülür.">
          <DataTable
            label="Konumlara göre sıra"
            head={["Konum", ...SLOTS.map((s) => s.label), "Son ölçüm"]}
            rows={locationKeys.map((k) => {
              const mine = byLocation.filter((r) => r.location === k);
              const at = mine.reduce<Date | null>((m, r) => (!m || r.collectedAt > m ? r.collectedAt : m), null);
              return [
                <span key="n" className="font-semibold">
                  {locationName(k)}
                </span>,
                ...SLOTS.map((s) => {
                  const r = mine.find((x) => x.type === s.type && x.device === s.device);
                  return r ? <RankValue key={s.key} position={r.position} notFound={s.type === "MAPS" ? "Yok" : "100+"} /> : <span key={s.key} className="text-muted">—</span>;
                }),
                <span key="t" className="whitespace-nowrap text-muted">
                  {at ? fmtDate(at) : "Ölçülmedi"}
                </span>,
              ];
            })}
          />
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card
          title="Son ölçümün ilk 20 sonucu"
          description={snapshot ? `${fmtDateTime(snapshot.measuredAt)} · Türkiye${vType === "MAPS" ? ", İstanbul merkezli harita" : ""}` : "Bu görünüm için ölçüm yok."}
          actions={
            <div className="flex gap-1" role="group" aria-label="Sonuç görünümü">
              {(Object.keys(RESULT_VIEWS) as (keyof typeof RESULT_VIEWS)[]).map((v) => (
                <Link key={v} href={viewHref(v)} aria-current={viewKey === v ? "page" : undefined} className={cn(btn.base, viewKey === v ? btn.primary : btn.secondary)}>
                  {v === "mobil" ? "Mobil" : v === "masaustu" ? "Masaüstü" : "Harita"}
                </Link>
              ))}
            </div>
          }
        >
          {snapshot?.features.length ? (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">Sonuç sayfasında:</span>
              {snapshot.features.map((f) => (
                <Badge key={f} tone="info">
                  {FEATURE_LABELS[f] ?? f}
                </Badge>
              ))}
            </div>
          ) : null}
          <DataTable
            head={["Sıra", "Sonuç", "Kim"]}
            empty={snapshot ? "Sonuç listesi boş." : "Henüz ölçüm yok."}
            rows={items.map((it, i) => {
              const isSelf = it.d ? domainMatches(it.d, siteDomain) : false;
              const comp = isSelf ? undefined : compOf(it.d);
              return [
                <span key="p" className="tabular font-semibold">
                  {it.p ?? "—"}
                </span>,
                <div key="r" className={cn("min-w-56", isSelf && "font-semibold")}>
                  <span className="break-words">{it.ti ?? it.d ?? "—"}</span>
                  {it.u ? <span className="block text-xs break-all text-muted">{vType === "MAPS" ? it.d : pathOf(it.u) === "/" ? it.d : `${it.d}${pathOf(it.u)}`}</span> : null}
                </div>,
                isSelf ? (
                  <Badge key={`k${i}`} tone="accent">
                    Bifire
                  </Badge>
                ) : comp ? (
                  <Badge key={`k${i}`} tone="warning">
                    Rakip: {comp.name}
                  </Badge>
                ) : (
                  <span key={`k${i}`} className="text-muted">
                    —
                  </span>
                ),
              ];
            })}
          />
          {snapshot?.checkUrl ? (
            <a href={snapshot.checkUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent-ink underline-offset-4 hover:underline">
              Ölçülen sonuç sayfasını aç <ExternalLink aria-hidden className="size-3" />
            </a>
          ) : null}
        </Card>

        <div className="flex flex-col gap-4">
          <Card title="Search Console (aynı sorgu)" description={lastWeek ? "Son 4 hafta · Google'ın gerçek gösterimleri" : "Search Console verisi yok."}>
            {gscRows.length ? (
              <dl className="grid grid-cols-3 gap-3 text-[13px]">
                <div>
                  <dt className="text-xs text-muted">Tıklama</dt>
                  <dd className="tabular text-xl font-bold">{gsc.clicks.toLocaleString("tr-TR")}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Gösterim</dt>
                  <dd className="tabular text-xl font-bold">{gsc.impressions.toLocaleString("tr-TR")}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Ort. konum</dt>
                  <dd className="tabular text-xl font-bold">{fmtPos(gsc.impressions ? gsc.w / gsc.impressions : null)}</dd>
                </div>
                {gscTop ? (
                  <div className="col-span-3">
                    <dt className="text-xs text-muted">En çok gösterim alan sayfa</dt>
                    <dd className="break-all">{pathOf(gscTop.url)}</dd>
                  </div>
                ) : null}
              </dl>
            ) : lastWeek ? (
              <p className="text-[13px] text-muted">Bu sorgu son 4 haftada Search Console&apos;da görünmüyor (gösterim yok ya da Google düşük hacimli sorguyu gizliyor).</p>
            ) : null}
            <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
              Neden farklı? Yukarıdaki sıra tek bir anda, tek konumdan yapılan ölçümdür. Search Console konumu ise 4 haftadaki tüm gerçek aramaların ortalamasıdır; kişiselleştirme, konum ve cihaz farkı içerir. İkisi birlikte okunur.
            </p>
          </Card>

          <Card title="Hedef URL ve sıralanan URL">
            <div className="flex flex-col gap-3 text-[13px]">
              <p>
                Hedef: {kw.targetPage ? <TextLink href={`/sayfalar/${kw.targetPage.id}`}>{kw.targetPage.path}</TextLink> : <span className="text-muted">atanmadı</span>}
              </p>
              <div>
                <p className="text-xs text-muted">Son ölçümlerde sıralanan Bifire adresleri</p>
                {rankingUrls.length ? (
                  <ul className="mt-1 flex flex-col gap-1">
                    {rankingUrls.map((u) => (
                      <li key={u} className="flex flex-wrap items-center gap-2 break-all">
                        {pathOf(u)} {kw.targetPage ? sameUrl(u, kw.targetPage.url) ? <Badge tone="success">Hedef</Badge> : <Badge tone="warning">Hedef değil</Badge> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-muted">Bifire ilk 100&apos;de görülmedi.</p>
                )}
              </div>
              {kw.targetPage ? (
                mismatches.length ? (
                  <details>
                    <summary className="min-h-9 cursor-pointer font-semibold">Uyuşmazlık geçmişi ({mismatches.length})</summary>
                    <ul className="mt-2 flex flex-col divide-y divide-line">
                      {mismatches.map((m, i) => (
                        <li key={i} className="py-1.5">
                          <span className="break-all">{pathOf(m.url!)}</span>
                          <span className="block text-xs text-muted">
                            {fmtDate(m.measuredAt)} · {m.device === "MOBILE" ? "mobil" : "masaüstü"} · sıra {m.position ?? "—"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : organicSelf.length ? (
                  <Notice tone="success">Ölçümlerde hep hedef URL sıralanıyor.</Notice>
                ) : null
              ) : null}
            </div>
          </Card>

          <Card title={`Görevler (${tasks.length})`}>
            {tasks.length ? (
              <ul className="flex flex-col divide-y divide-line text-[13px]">
                {tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <TextLink href={`/teknik-seo/gorevler/${t.id}`}>{t.title}</TextLink>
                    <Badge tone={TASK_STATUS_VIEW[t.status][1]}>{TASK_STATUS_VIEW[t.status][0]}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">Bu kelimeye bağlı görev yok.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function chip(active: boolean) {
  return cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
    active ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong bg-surface hover:border-accent",
  );
}
