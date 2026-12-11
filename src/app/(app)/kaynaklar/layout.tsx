import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { SourceTabs } from "./tabs";

export default async function SourcesLayout({ children }: { children: ReactNode }) {
  await requireActor();
  return (
    <>
      <PageHeader
        eyebrow="Ölçüm"
        title="Veri Kaynakları"
        description="Google Search Console, Google Analytics 4, Bing Webmaster Tools ve PageSpeed'den çekilen veri, kaynak kaynak. Her kaynağın son senkronu ve kapsamı başlıkta yazılıdır."
      />
      <SourceTabs />
      {children}
    </>
  );
}
