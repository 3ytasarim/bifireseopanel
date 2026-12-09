import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { MeasurementForm } from "../settings-forms";

export const metadata: Metadata = { title: "Ölçüm varsayılanları" };

export default async function MeasurementPage() {
  await requireAdmin();
  const project = await getProject();
  const value = await getSetting(project.id, "measurement");
  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Ölçüm varsayılanları" description="Sıralama ölçümlerinde kullanılacak ülke, dil, cihaz ve harita merkez noktası. Değişiklik geçmiş ölçümleri etkilemez; her ölçüm kendi parametreleriyle saklanır." />
      <Card>
        <MeasurementForm value={value} />
      </Card>
    </>
  );
}
