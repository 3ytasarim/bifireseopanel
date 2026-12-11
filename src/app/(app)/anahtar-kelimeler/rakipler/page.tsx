import type { Metadata } from "next";
import Link from "next/link";
import { RankValue } from "@/components/rank";
import { Badge, btn, Card, cn, DataTable, EmptyState, PageHeader, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { MAIN_LOCATION } from "@/lib/serp/locations";
import { competitorRankFilter, RANK_SLOT_PARAM } from "@/lib/services/list-filters";
import { competitorRankTable, SLOTS } from "@/lib/services/rankings";
import { KeywordTabs } from "../tabs";

const mod = MODULES["anahtar-kelimeler"];
export const metadata: Metadata = { title: `${mod.title} · Rakip sıraları` };


function Segments({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <li key={i.href}>
          <Link
            href={i.href}
            aria-current={i.active ? "true" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full border px-3 text-[13px] font-semibold transition-colors",
              i.active ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-muted hover:border-accent hover:text-fg",
            )}
          >
            {i.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function CompetitorRanksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireActor();
  const project = await getProject();
  const sp = await searchParams;
  const [locs, measurement] = await Promise.all([getSetting(project.id, "locations"), getSetting(project.id, "measurement")]);
  const filter = competitorRankFilter(sp, locs.list.map((l) => l.key));
  const { slotParam, location } = filter;
  const { slot, competitors, rows } = await competitorRankTable(project.id, filter.slot, location);
  const href = (p: { sonuc?: string; konum?: string }) => {
    const q = new URLSearchParams();
    const s = p.sonuc ?? slotParam;
    const k = p.konum ?? location;
    if (s !== "mobil") q.set("sonuc", s);
    if (k) q.set("konum", k);
    return `/anahtar-kelimeler/rakipler${q.size ? `?${q}` : ""}`;
  };
  const lastAt = rows.reduce<Date | null>((m, r) => (!m || r.measuredAt > m ? r.measuredAt : m), null);
  const notFound = slot.type === "MAPS" ? "Yok" : "100+";
  // Her rakip için: kaç kelimede Bifire'ın önünde.
  const ahead = Object.fromEntries(
    competitors.map((c) => [c.id, rows.filter((r) => r.comps[c.id].position != null && (r.self.position == null || r.comps[c.id].position! < r.self.position)).length]),
  );

  return (
    <>
      <PageHeader
        eyebrow={mod.eyebrow}
        title={mod.title}
        description="Takip edilen her rakibin, takip edilen her kelimedeki son sırası. Değişim aynı konum ve cihazdaki bir önceki ölçüme göredir."
        actions={
          rows.length && competitors.length ? (
            <a href={href({}).replace("/anahtar-kelimeler/rakipler", "/anahtar-kelimeler/rakipler/disa-aktar")} className={cn(btn.base, btn.secondary)}>
              CSV indir
            </a>
          ) : null
        }
      />
      <KeywordTabs active="rakipler" />

      <div className="mb-4 flex flex-col gap-3">
        <Segments label="Sonuç türü" items={Object.entries(RANK_SLOT_PARAM).map(([k, v]) => ({ href: href({ sonuc: k }), label: SLOTS.find((s) => s.key === v)!.label, active: k === slotParam }))} />
        {locs.list.length ? (
          <Segments
            label="Konum"
            items={[{ href: href({ konum: "" }), label: `Ana konum (${slot.type === "MAPS" ? measurement.mapsLabel : measurement.countryName})`, active: location === MAIN_LOCATION }, ...locs.list.map((l) => ({ href: href({ konum: l.key }), label: l.label, active: l.key === location }))]}
          />
        ) : null}
      </div>

      {!competitors.length ? (
        <EmptyState title="Takip edilen rakip yok">
          Rakipleri <TextLink href="/rakipler">Rakipler</TextLink> sayfasından ekleyin; sonraki ölçümden itibaren burada görünürler.
        </EmptyState>
      ) : (
        <Card
          title={`Kelime × rakip · ${slot.label}`}
          description={rows.length ? `${rows.length} kelime · son ölçüm ${lastAt ? fmtDate(lastAt) : "—"} · her satırda en iyi sıra vurgulu` : undefined}
        >
          <DataTable
            label="Kelime başına rakip sıraları"
            head={["Kelime", "Bifire", ...competitors.map((c) => <span key={c.id} title={c.domain}>{c.name}</span>)]}
            empty="Bu konum ve sonuç türünde henüz ölçüm yok."
            rows={rows.map((r) => {
              const mark = (p: number | null) => (p != null && p === r.best ? "rounded-md bg-accent-soft px-1.5 py-0.5" : "");
              return [
                <div key="k" className="min-w-40">
                  <Link href={`/anahtar-kelimeler/${r.id}`} className="font-semibold break-words text-accent-ink underline-offset-4 hover:underline">
                    {r.text}
                  </Link>
                  {r.group ? (
                    <div className="mt-1">
                      <Badge>{r.group}</Badge>
                    </div>
                  ) : null}
                </div>,
                <span key="s" className={mark(r.self.position)}>
                  <RankValue position={r.self.position} delta={r.self.delta} notFound={notFound} />
                </span>,
                ...competitors.map((c) => (
                  <span key={c.id} className={mark(r.comps[c.id].position)}>
                    <RankValue position={r.comps[c.id].position} delta={r.comps[c.id].delta} notFound="—" />
                  </span>
                )),
              ];
            })}
          />
          {rows.length ? (
            <p className="mt-3 text-xs text-muted">
              Bifire&apos;ın önünde olduğu kelime sayısı:{" "}
              {competitors.map((c, i) => (
                <span key={c.id}>
                  {i ? " · " : ""}
                  {c.name} <span className="tabular font-semibold text-fg">{ahead[c.id]}</span>
                </span>
              ))}
              . Rakip satırında &quot;—&quot; = sonuçta görülmedi (ilk 100 dışında).
            </p>
          ) : null}
        </Card>
      )}
    </>
  );
}
