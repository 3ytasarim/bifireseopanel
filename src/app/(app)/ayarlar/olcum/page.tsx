import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, Notice, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { perKeywordCost } from "@/lib/serp/core";
import { LOCATION_PRESETS, MAX_EXTRA_LOCATIONS } from "@/lib/serp/locations";
import { endpointOn, endpointStates } from "@/lib/services/dataforseo-client";
import { estimateFor } from "@/lib/services/serp";
import { addPresetLocation, updateLocation } from "../actions";
import { LocationForm, MeasurementForm } from "../settings-forms";

export const metadata: Metadata = { title: "Ölçüm varsayılanları" };

const usd = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} USD`;

export default async function MeasurementPage() {
  await requireAdmin();
  const project = await getProject();
  const [value, locs, keywords, state, weekly] = await Promise.all([
    getSetting(project.id, "measurement"),
    getSetting(project.id, "locations"),
    prisma.keyword.count({ where: { projectId: project.id, active: true } }),
    endpointStates(project.id),
    estimateFor(project.id, null, false),
  ]);
  const on = { organic: endpointOn("serp.google_organic", state), maps: endpointOn("serp.google_maps", state) };
  const devices = on.organic ? value.devices.length : 0;
  const mainCost = keywords * perKeywordCost(devices, on.maps);
  const costOf = (l: { organic: boolean; maps: boolean }) => keywords * perKeywordCost(l.organic ? devices : 0, l.maps && on.maps);
  const presets = LOCATION_PRESETS.filter((p) => !locs.list.some((l) => l.label === p.label));
  const full = locs.list.length >= MAX_EXTRA_LOCATIONS;

  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Ölçüm varsayılanları" description="Sıralama ölçümlerinde kullanılacak ülke, dil, cihaz ve harita merkez noktası. Değişiklik geçmiş ölçümleri etkilemez; her ölçüm kendi parametreleriyle saklanır." />
      <Card className="mb-4" title="Ana konum" description="Raporlar, Genel Bakış, uyarılar ve görev takibi yalnız ana konumu kullanır.">
        <MeasurementForm value={value} />
      </Card>

      <Card
        title={`Ek konumlar (${locs.list.length}/${MAX_EXTRA_LOCATIONS})`}
        description="İlçe ya da şehir bazında ayrı sıralama. Her ek konum haftalık ölçümde ana konuma eklenir; maliyet konum sayısıyla çarpılır. “Şimdi ölç” yalnız ana konumu ölçer."
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Notice tone="info">
            {keywords} aktif kelime · ana konum haftalık ≈ <span className="tabular font-semibold">{usd(mainCost)}</span>
          </Notice>
          <Notice tone={weekly.locations > 1 ? "warning" : "info"}>
            Haftalık toplam ({weekly.locations} konum) ≈ <span className="tabular font-semibold">{usd(weekly.estimatedUsd)}</span> · aylık ≈ {usd(weekly.estimatedUsd * 4.35)}
          </Notice>
        </div>

        <DataTable
          label="Ek konumlar"
          head={["Konum", "Koordinat", "Organik", "Harita", "Haftalık maliyet", "Durum", ""]}
          empty="Ek konum yok. Aşağıdaki hazır konumlardan seçin ya da kendiniz ekleyin."
          rows={locs.list.map((l) => [
            <span key="n" className="font-semibold">
              {l.label}
            </span>,
            <span key="c" className="tabular text-muted whitespace-nowrap">
              {l.lat}, {l.lng} · {l.zoom}z
            </span>,
            <ActionForm key="o" inline action={updateLocation.bind(null, l.key, "organic")} label={l.organic ? "Açık" : "Kapalı"} variant={l.organic ? "secondary" : "ghost"} />,
            <ActionForm key="m" inline action={updateLocation.bind(null, l.key, "maps")} label={l.maps ? "Açık" : "Kapalı"} variant={l.maps ? "secondary" : "ghost"} />,
            <span key="$" className="tabular whitespace-nowrap">
              {l.active ? usd(costOf(l)) : <span className="text-muted">—</span>}
            </span>,
            l.active ? <Badge key="s" tone="success">Ölçülüyor</Badge> : <Badge key="s">Pasif</Badge>,
            <div key="a" className="flex flex-wrap gap-2">
              <ActionForm inline action={updateLocation.bind(null, l.key, "toggle")} label={l.active ? "Pasife al" : "Etkinleştir"} variant="ghost" />
              <ActionForm inline action={updateLocation.bind(null, l.key, "delete")} label="Sil" variant="danger" confirm={`${l.label} silinsin mi? Geçmiş ölçümleri kelime ayrıntısında kalır.`} />
            </div>,
          ])}
        />

        {presets.length && !full ? (
          <div className="mt-5">
            <p className="mb-2 text-[13px] font-semibold">Hazır konumlar (organik + harita, ilçe merkezi)</p>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <ActionForm key={p.label} inline action={addPresetLocation.bind(null, p.label)} label={`+ ${p.label}`} variant="secondary" />
              ))}
            </div>
          </div>
        ) : null}

        {full ? null : (
          <div className="mt-6 border-t border-line pt-5">
            <p className="mb-3 text-[15px] font-semibold">Başka bir konum ekle</p>
            <LocationForm />
          </div>
        )}
      </Card>
    </>
  );
}
