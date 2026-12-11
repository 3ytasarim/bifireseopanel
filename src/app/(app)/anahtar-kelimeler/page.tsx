import type { Metadata } from "next";
import Link from "next/link";
import { Download, Search } from "lucide-react";
import { RankValue } from "@/components/rank";
import { SerpStatus } from "@/components/serp-status";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/input-class";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { MAIN_LOCATION } from "@/lib/serp/locations";
import type { RankBand } from "@/lib/serp/core";
import { liveCostPerKeyword } from "@/lib/services/keywords";
import { bandCounts, rankMatrix, SLOTS } from "@/lib/services/rankings";
import { LIVE_MAX_KEYWORDS } from "@/lib/services/serp";
import { latestVolumes } from "@/lib/services/volume";
import { pathOf } from "@/lib/site/url";
import { measureNow } from "./actions";
import { KeywordTabs } from "./tabs";

const mod = MODULES["anahtar-kelimeler"];
export const metadata: Metadata = { title: mod.title };

const BANDS: { key: RankBand; label: string }[] = [
  { key: "top3", label: "İlk 3" },
  { key: "top10", label: "4–10" },
  { key: "top20", label: "11–20" },
  { key: "top100", label: "21–100" },
  { key: "none", label: "İlk 100'de yok" },
];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;

export default async function RankingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const band = BANDS.find((b) => b.key === one(sp.band))?.key ?? null;
  const [locs, measurement] = await Promise.all([getSetting(project.id, "locations"), getSetting(project.id, "measurement")]);
  const reqLoc = one(sp.konum);
  const location = reqLoc && locs.list.some((l) => l.key === reqLoc) ? reqLoc : MAIN_LOCATION;
  const locName = locs.list.find((l) => l.key === location)?.label ?? null;
  const filter = { group: one(sp.group)?.slice(0, 40) ?? null, band, q: one(sp.q)?.slice(0, 100) ?? null };

  const [{ rows, total }, groups, liveCost, keywordCount] = await Promise.all([
    rankMatrix(project.id, { ...filter, location }),
    prisma.keywordGroup.findMany({ where: { projectId: project.id }, orderBy: { name: "asc" }, select: { name: true } }),
    liveCostPerKeyword(project.id),
    prisma.keyword.count({ where: { projectId: project.id, active: true } }),
  ]);
  const volumes = await latestVolumes(rows.map((r) => r.id));
  const allRows = filter.group || filter.band || filter.q ? (await rankMatrix(project.id, { location })).rows : rows;
  const counts = bandCounts(allRows);
  const measuredAt = (r: (typeof allRows)[number]) => Object.values(r.cells).reduce<Date | null>((m, c) => (c && (!m || c.measuredAt > m) ? c.measuredAt : m), null);
  const measured = allRows.filter((r) => measuredAt(r)).length;
  const lastAt = allRows.reduce<Date | null>((m, r) => {
    const at = measuredAt(r);
    return at && (!m || at > m) ? at : m;
  }, null);
  const liveCostText = liveCost.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const qs = new URLSearchParams(Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])));
  const fullQs = new URLSearchParams(qs);
  if (location) fullQs.set("konum", location);

  const table = (
    <DataTable
      head={[isAdmin ? <span key="s" className="sr-only">Seç</span> : null, "Kelime", "Aylık hacim", ...SLOTS.map((s) => s.label), "En iyi rakip", "Sıralanan URL"].filter((h) => h !== null)}
      empty={total ? "Bu filtreyle kelime yok." : "Henüz kelime yok."}
      rows={rows.map((r) => {
        const organic = r.cells["ORGANIC:MOBILE"] ?? r.cells["ORGANIC:DESKTOP"];
        const best = [r.cells["ORGANIC:MOBILE"]?.bestCompetitor, r.cells["ORGANIC:DESKTOP"]?.bestCompetitor].filter(Boolean).sort((a, b) => a!.position - b!.position)[0];
        const cells = [
          <div key="k" className="min-w-40">
            <Link href={`/anahtar-kelimeler/${r.id}`} className="font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
              {r.text}
            </Link>
            <div className="mt-1 flex flex-wrap gap-1">
              {r.group ? <Badge>{r.group}</Badge> : null}
              {r.mismatch ? (
                <span title={`Hedef: ${r.targetUrl ? pathOf(r.targetUrl) : ""}`}>
                  <Badge tone="warning">Hedef URL değil</Badge>
                </span>
              ) : null}
              {!Object.keys(r.cells).length ? <Badge tone="info">Ölçülmedi</Badge> : null}
            </div>
          </div>,
          <span key="v" className="tabular whitespace-nowrap" title={volumes.get(r.id)?.avg12 != null ? `12 ay ortalaması ${volumes.get(r.id)!.avg12!.toLocaleString("tr-TR")}` : undefined}>
            {volumes.get(r.id)?.volume != null ? volumes.get(r.id)!.volume!.toLocaleString("tr-TR") : <span className="text-muted">—</span>}
          </span>,
          ...SLOTS.map((s) => {
            const c = r.cells[s.key];
            return c ? <RankValue key={s.key} position={c.position} delta={c.delta} hasPrev={c.hasPrev} notFound={s.type === "MAPS" ? "Yok" : "100+"} /> : <span key={s.key} className="text-muted">—</span>;
          }),
          best ? (
            <span key="b" className="whitespace-nowrap">
              {best.name} <span className="tabular font-semibold">#{best.position}</span>
            </span>
          ) : (
            <span key="b" className="text-muted">—</span>
          ),
          organic?.url ? (
            <span key="u" className="break-all text-muted">
              {pathOf(organic.url)}
            </span>
          ) : (
            <span key="u" className="text-muted">—</span>
          ),
        ];
        return isAdmin
          ? [<input key="c" type="checkbox" name="ids" value={r.id} aria-label={`${r.text} seç`} className="size-5 accent-[var(--accent)]" />, ...cells]
          : cells;
      })}
    />
  );

  return (
    <>
      <PageHeader
        eyebrow={mod.eyebrow}
        title={mod.title}
        description={`Takip edilen kelimelerde Bifire'nin Google sırası: ana konumda ${measurement.countryName} geneli organik (mobil + masaüstü, ilk 100) ve ${measurement.mapsLabel} merkezli harita; ek konumlar Ayarlar › Ölçüm'den eklenir. Sıra, ölçüm anındaki tek bir arama sonucudur; Search Console'daki ortalama konumdan farklı olabilir.`}
        actions={
          total ? (
            // Route handler (CSV): <Link> onu RSC olarak önceden yüklemeye çalışıp askıda kalıyordu; düz bağlantı.
            <a href={`/anahtar-kelimeler/disa-aktar?${fullQs}`} className={cn(btn.base, btn.secondary)}>
              <Download aria-hidden className="size-4" /> CSV
            </a>
          ) : null
        }
      />
      <KeywordTabs active="siralama" />
      <div className="mb-4">
        <SerpStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      {keywordCount === 0 ? (
        <EmptyState
          icon={<Search aria-hidden className="size-6" />}
          title="Takip edilen kelime yok"
          action={
            isAdmin ? (
              <Link href="/anahtar-kelimeler/kelimeler" className={cn(btn.base, btn.accent)}>
                Kelime ekle
              </Link>
            ) : null
          }
        >
          {"Kelimeleri tek tek, toplu yapıştırarak ya da Search Console sorgularından seçerek ekleyin. Her pazar 03:00'te ölçülür."}
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="İlk 3'te" value={measured ? counts.top3 : null} hint="Organik, mobil/masaüstünün iyisi" source={<SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={lastAt ? fmtDate(lastAt) : null} />} />
            <Metric label="İlk 10'da" value={measured ? counts.top3 + counts.top10 : null} hint="İlk 3 dahil" />
            <Metric label="11–100 arası" value={measured ? counts.top20 + counts.top100 : null} />
            <Metric label="İlk 100'de yok" value={measured ? counts.none : null} hint={`${measured}/${allRows.length} kelime ölçüldü`} />
          </div>

          <Card title={locName ? `Sıralama matrisi · ${locName}` : "Sıralama matrisi"} description={`${keywordCount} aktif kelime · değişim aynı konumdaki bir önceki ölçüme göre`}>
            <form method="get" className={cn("mb-4 grid gap-3 sm:items-end", locs.list.length ? "sm:grid-cols-[1fr_auto_auto_auto_auto]" : "sm:grid-cols-[1fr_auto_auto_auto]")}>
              <label className="flex min-w-0 flex-col gap-1.5 text-[13px] font-semibold">
                Kelime ara
                <input name="q" defaultValue={filter.q ?? ""} placeholder="ör. bioetanol" className={inputClass} />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Grup
                <select name="group" defaultValue={filter.group ?? ""} className={inputClass}>
                  <option value="">Tümü</option>
                  {groups.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              {locs.list.length ? (
                <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                  Konum
                  <select name="konum" defaultValue={location} className={inputClass}>
                    <option value="">Ana konum ({measurement.countryName} / {measurement.mapsLabel})</option>
                    {locs.list.map((l) => (
                      <option key={l.key} value={l.key}>
                        {l.label}
                        {l.active ? "" : " (pasif)"}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                Sıra
                <select name="band" defaultValue={filter.band ?? ""} className={inputClass}>
                  <option value="">Tümü</option>
                  {BANDS.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <button type="submit" className={cn(btn.base, btn.secondary)}>
                  Uygula
                </button>
                {fullQs.size ? (
                  <Link href="/anahtar-kelimeler" className={cn(btn.base, btn.ghost)}>
                    Temizle
                  </Link>
                ) : null}
              </div>
            </form>

            {isAdmin ? (
              <ActionForm
                action={measureNow}
                label="Seçilenleri şimdi ölç"
                pendingText="Başlatılıyor…"
                confirm={`Seçili kelimeler canlı kuyrukta hemen ölçülür. Tahmini maliyet kelime başına ${liveCostText} USD (zamanlı ölçümün ~3 katı). En fazla ${LIVE_MAX_KEYWORDS} kelime. Devam edilsin mi?`}
              >
                {table}
                <p className="text-xs text-muted">
                  Şimdi ölç: kelime başına ≈ {liveCostText} USD (canlı kuyruk), yalnız ana konum. Zamanlı haftalık ölçüm aynı işi yaklaşık üçte bir fiyatına yapar ve aktif ek konumları da ölçer.{" "}
                  <TextLink href="/api-control-center/butce">Bütçe ve maliyet</TextLink>
                </p>
              </ActionForm>
            ) : (
              table
            )}
          </Card>
        </>
      )}
    </>
  );
}
