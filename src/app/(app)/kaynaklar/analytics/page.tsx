import type { Metadata } from "next";
import { Badge, Card, DataTable, Metric, Notice, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDate } from "@/lib/format";
import { getProject } from "@/lib/project";
import { change, fmtChange } from "@/lib/services/google-stats";
import { ga4SourceView } from "@/lib/services/source-views";
import { SourceStatus } from "../source-status";
import { ConversionForm } from "./conversion-form";

export const metadata: Metadata = { title: "Veri Kaynakları · Analytics" };

const int = (v: number) => Math.round(v).toLocaleString("tr-TR");

export default async function Ga4SourcePage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const v = await ga4SourceView(project.id);
  const cfg = (v.integration?.config ?? {}) as Record<string, unknown>;
  const s = v.summary;
  const chip = s ? <SourceChip source="GA4 (organik)" kind="Birinci taraf" at={fmtDate(s.last)} /> : null;
  const selected = new Set(v.selected);

  return (
    <div className="flex flex-col gap-4">
      <SourceStatus
        integration={v.integration}
        name="Google Analytics 4"
        setup="Hizmet hesabına GA4 mülkünde Görüntüleyici yetkisi verilip mülk kimliği girilince her gün 07:10'da organik veri çekilir (ücretsiz)."
        isAdmin={isAdmin}
        extra={typeof cfg.propertyId === "string" ? (
          <span>
            <span className="text-muted">Mülk </span>
            <span className="font-semibold">{cfg.propertyId}</span>
          </span>
        ) : null}
      />

      {s && v.conversion ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Metric label="Organik oturum (28 gün)" value={int(s.sessions)} hint={fmtChange(change(s.sessions, s.prevSessions)) ?? undefined} source={chip} />
          <Metric label="Etkileşimli oturum" value={int(s.engaged)} hint={s.sessions ? `%${Math.round((s.engaged / s.sessions) * 100)} etkileşim` : undefined} source={chip} />
          <Metric label={v.conversion.label} value={int(v.conversion.value)} hint={v.conversion.note ?? fmtChange(change(v.conversion.value, v.conversion.prev)) ?? undefined} source={chip} />
        </div>
      ) : null}

      <Notice tone="info">Çerez onayı vermeyen ziyaretçiler GA4&apos;e düşmez; sayılar eksiktir. Trafikte ana kaynak Search Console&apos;dur, GA4 dönüşüm ve davranış için kullanılır.</Notice>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title="Dönüşüm olayları"
          description="Raporlarda yalnız burada seçilen olaylar “doğrulanmış dönüşüm” sayılır (organik oturumlardaki olay sayısı). Seçim yoksa GA4'teki temel etkinlik toplamı “doğrulanmamış” etiketiyle gösterilir."
        >
          {isAdmin ? (
            <ConversionForm events={v.events} selected={v.selected} />
          ) : v.selected.length ? (
            <ul className="flex flex-wrap gap-2">
              {v.selected.map((e) => (
                <li key={e}>
                  <Badge tone="success">{e}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">Henüz seçilmedi (yönetici seçer).</p>
          )}
        </Card>
        <Card title="Olaylar (son 90 gün, organik)" description="Olay sayısı ve GA4'te temel etkinlik olarak sayılanlar.">
          <DataTable
            label="GA4 olayları"
            empty="Olay verisi yok."
            head={["Olay", "Sayı", "Temel etkinlik", ""]}
            rows={v.events.map((e) => [
              <span key="n" className="font-semibold">{e.name}</span>,
              <span key="c" className="tabular">{int(e.eventCount)}</span>,
              <span key="k" className="tabular">{e.keyEvents ? int(e.keyEvents) : "—"}</span>,
              selected.has(e.name) ? <Badge key="b" tone="success">Dönüşüm</Badge> : <span key="b" />,
            ])}
          />
        </Card>
      </div>

      <Card title="Açılış sayfaları (28 gün, organik)" description="Oturuma göre ilk 25.">
        <DataTable
          label="GA4 açılış sayfaları"
          empty="Açılış sayfası verisi yok."
          head={["Sayfa", "Oturum", "Etkileşimli", "Temel etkinlik"]}
          rows={v.landing.map((l) => [
            <span key="p" className="block max-w-96 truncate" title={l.path}>{l.path}</span>,
            <span key="s" className="tabular">{int(l.sessions)}</span>,
            <span key="e" className="tabular">{int(l.engaged)}</span>,
            <span key="k" className="tabular">{int(l.keyEvents)}</span>,
          ])}
        />
      </Card>
    </div>
  );
}
