import { requireActor } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

/** İçerik takvimi için boş şablon (Excel uyumlu: UTF-8 BOM + noktalı virgül). */
export async function GET() {
  await requireActor();
  const lines = [
    "No;Başlık;Hedef kelime;Hedef URL;Kategori;Plan tarihi;İç bağlantılar;Not",
    "132;Örnek: Bioetanol şömine güvenli mi?;bioetanol şömine güvenli mi;/somine-rehberi/bioetanol-somine-guvenli-mi;Bioetanol;15.01.2027;056|/somine-modelleri;Örnek satır, silin",
  ];
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bifire-icerik-takvimi-sablon.csv"',
      "Cache-Control": "no-store",
    },
  });
}
