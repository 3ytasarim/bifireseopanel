import { CircleDashed } from "lucide-react";
import type { ModuleDef } from "@/lib/modules";
import { STATUS_LABEL } from "@/lib/integrations/catalog";
import { statusTone, type IntegrationView } from "@/lib/integrations/status";
import { Badge, Card, EmptyState, PageHeader, TextLink } from "@/components/ui/primitives";

/** Verisi henüz bağlanmamış modül ekranı: ne geleceğini, hangi fazda geleceğini ve kaynakların canlı durumunu gösterir. */
export function ModulePlaceholder({ mod, integrations, isAdmin }: { mod: ModuleDef; integrations: IntegrationView[]; isAdmin: boolean }) {
  const sources = integrations.filter((i) => mod.sources.includes(i.kind));
  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description={mod.description} actions={<Badge tone="accent">{mod.phase}</Badge>} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <EmptyState icon={<CircleDashed aria-hidden className="size-6" />} title="Bu ekranda henüz veri yok">
            Veri kaynakları bağlandığında ve ilk ölçüm tamamlandığında dolacak. Aşağıda bu ekranda neler olacağını görebilirsiniz.
          </EmptyState>
          <div className="grid gap-4 md:grid-cols-2">
            {mod.sections.map((s) => (
              <Card key={s.title} title={s.title}>
                <ul className="flex flex-col gap-2 text-[13px]">
                  {s.items.map((it) => (
                    <li key={it} className="flex gap-2">
                      <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </div>

        <Card title="Veri kaynakları" description="Bu ekranı besleyen bağlantıların güncel durumu.">
          <ul className="flex flex-col divide-y divide-line">
            {sources.map((s) => (
              <li key={s.kind} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold">{s.label}</p>
                  <p className="text-xs text-muted">Faz {s.phase}</p>
                </div>
                <Badge tone={statusTone(s.status)}>{STATUS_LABEL[s.status]}</Badge>
              </li>
            ))}
          </ul>
          {isAdmin ? (
            <p className="mt-3 text-[13px]">
              <TextLink href="/ayarlar/entegrasyonlar">Entegrasyonları yönet →</TextLink>
            </p>
          ) : null}
        </Card>
      </div>
    </>
  );
}
