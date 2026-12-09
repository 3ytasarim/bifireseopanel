import type { Metadata } from "next";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { RankValue } from "@/components/rank";
import { SerpStatus } from "@/components/serp-status";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { mapsRanking } from "@/lib/services/rankings";
import { LocalTabs } from "./tabs";

const mod = MODULES["yerel"];
export const metadata: Metadata = { title: mod.title };

export default async function LocalPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const [rows, m] = await Promise.all([mapsRanking(project.id), getSetting(project.id, "measurement")]);
  const found = rows.filter((r) => r.position != null).length;
  const lastAt = rows.reduce<Date | null>((a, r) => (!a || r.measuredAt > a ? r.measuredAt : a), null);

  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description={`Takip edilen kelimelerin Google Haritalar sonuçları. Merkez: ${m.mapsLabel} (${m.mapsLat}, ${m.mapsLng}, yakınlık ${m.mapsZoom}), masaüstü, ilk 100 işletme.`} />
      <LocalTabs active="harita" />
      <div className="mb-4">
        <SerpStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      {rows.length > 0 && found === 0 ? (
        <div className="mb-4">
          <Notice tone="info" title="Bifire haritada görünmüyor">
            {"Ölçülen kelimelerin hiçbirinde Bifire'nin işletme kaydı çıkmadı. Google İşletme Profili açılınca kendiliğinden dolar; profili İşletme profili sekmesinden bağlayın. Rakiplerin harita sırası yine ölçülür."}
          </Notice>
        </div>
      ) : null}

      <Card title="Harita sıralaması" description={rows.length ? `${rows.length} kelime · Bifire ${found} kelimede listede` : undefined}>
        {rows.length === 0 ? (
          <EmptyState
            icon={<MapPin aria-hidden className="size-6" />}
            title="Henüz harita ölçümü yok"
            action={
              isAdmin ? (
                <Link href="/anahtar-kelimeler/kelimeler" className={cn(btn.base, btn.secondary)}>
                  Kelime ekle
                </Link>
              ) : null
            }
          >
            Her aktif kelime organik aramayla birlikte haritada da ölçülür. Merkez noktası <TextLink href="/ayarlar/olcum">Ayarlar › Ölçüm</TextLink>{"'den değişir."}
          </EmptyState>
        ) : (
          <>
            <DataTable
              head={["Kelime", "Bifire", "İlk 5 işletme"]}
              rows={rows.map((r) => [
                <span key="k" className="font-semibold break-words">
                  {r.text}
                </span>,
                <RankValue key="p" position={r.position} delta={r.delta} hasPrev={r.delta !== null} notFound="Yok" />,
                <ol key="t" className="flex min-w-64 flex-col gap-1">
                  {r.top.map((t, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                      <span className="tabular w-5 shrink-0 text-muted">{t.position ?? "—"}.</span>
                      <span className={cn("break-words", t.competitor && "font-semibold")}>{t.title ?? "—"}</span>
                      {t.competitor ? <Badge tone="accent">Rakip: {t.competitor}</Badge> : null}
                    </li>
                  ))}
                </ol>,
              ])}
            />
            <div className="mt-3">
              <SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={lastAt ? fmtDate(lastAt) : null} />
            </div>
          </>
        )}
      </Card>

    </>
  );
}
