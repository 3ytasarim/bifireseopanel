import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { AiSettingsForm } from "../forms";
import { AiTabs } from "../tabs";

export const metadata: Metadata = { title: "AI test ayarları" };

export default async function AiSettingsPage() {
  await requireAdmin();
  const project = await getProject();
  const value = await getSetting(project.id, "ai");
  return (
    <>
      <PageHeader eyebrow="GEO" title="AI Görünürlüğü" description="Hangi platformlarda, hangi modelle ve hangi konumdan sorulacağı; markanın yanıtta nasıl aranacağı; aylık harcama tavanı." />
      <AiTabs active="ayarlar" isAdmin />
      <Card>
        <AiSettingsForm value={value} />
      </Card>
    </>
  );
}
