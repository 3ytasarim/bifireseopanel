import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { ContentTabs } from "./tabs";

export default async function ContentLayout({ children }: { children: ReactNode }) {
  await requireActor();
  return (
    <>
      <PageHeader
        eyebrow="İçerik yönetimi"
        title="İçerik & Bağlantılar"
        description="Rehber arşivi, yayın takvimi, ürün grupları, yerel sayfalar, dış blog yayınları ve güncelleme fırsatları. Aşamalar siteden ve Google verisinden türetilir; takvimde olmak yayında sayılmaz."
      />
      <ContentTabs />
      {children}
    </>
  );
}
