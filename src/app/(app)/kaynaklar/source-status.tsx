import type { Integration } from "@prisma/client";
import { Badge, Notice, TextLink } from "@/components/ui/primitives";
import { fmtDateTime } from "@/lib/format";

/** Kaynak başlığı: bağlantı durumu + son senkron; bağlı değilse ne yapılacağı. */
export function SourceStatus({ integration, name, setup, isAdmin, extra }: { integration: Integration | null; name: string; setup: string; isAdmin: boolean; extra?: React.ReactNode }) {
  const status = integration?.status ?? "NOT_CONFIGURED";
  if (status === "NOT_CONFIGURED") {
    return (
      <div className="mb-4">
        <Notice tone="warning" title={`${name} bağlı değil`}>
          {setup} {isAdmin ? <TextLink href="/ayarlar/entegrasyonlar">Ayarlar › Entegrasyonlar</TextLink> : "Yönetici Ayarlar › Entegrasyonlar'dan bağlar."}
        </Notice>
      </div>
    );
  }
  const [label, tone] = status === "OK" ? (["Bağlı", "success"] as const) : status === "ERROR" ? (["Hata", "danger"] as const) : status === "PAUSED" ? (["Duraklatıldı", "neutral"] as const) : (["Yapılandırıldı", "info"] as const);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <span className="inline-flex items-center gap-2">
        <span className="text-muted">Durum</span>
        <Badge tone={tone}>{label}</Badge>
      </span>
      <span>
        <span className="text-muted">Son senkron </span>
        <span className="font-semibold">{integration?.lastSyncAt ? fmtDateTime(integration.lastSyncAt) : "henüz yok"}</span>
      </span>
      {extra}
      {status === "ERROR" && integration?.lastError ? <span className="basis-full text-xs text-danger">{integration.lastError}</span> : null}
    </div>
  );
}
