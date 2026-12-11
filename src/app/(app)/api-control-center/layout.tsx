import type { ReactNode } from "react";
import { Badge, Notice, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { dfsSandbox } from "@/lib/services/control-center";
import { ControlTabs } from "./tabs";

export default async function ControlCenterLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  const sandbox = dfsSandbox();
  return (
    <>
      <PageHeader
        eyebrow="Sistem"
        title="API Control Center"
        description="Bütün veri kaynaklarının bağlantı durumu, aylık bütçe ve maliyet, zamanlanmış işler ve hata/denetim kayıtları tek yerde."
        actions={<Badge tone={sandbox ? "warning" : "success"}>{sandbox ? "DataForSEO: test ortamı (sandbox)" : "DataForSEO: gerçek ortam"}</Badge>}
      />
      {sandbox ? (
        <div className="mb-5">
          <Notice tone="warning" title="Test verisi">
            DataForSEO istekleri sandbox adresine gidiyor: dönen sonuçlar örnek veridir, gerçek sıralama değildir. Sandbox yalnız ayrı (test) veritabanıyla kullanılmalıdır; canlı veritabanına bağlıyken sandbox açmayın.
          </Notice>
        </div>
      ) : null}
      <ControlTabs />
      {children}
    </>
  );
}
