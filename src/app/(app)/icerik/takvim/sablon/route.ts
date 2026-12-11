import { requireActor } from "@/lib/auth/guard";
import { PLAN_CSV_TEMPLATE } from "@/lib/site/plan-csv";

export const dynamic = "force-dynamic";

/** İçerik takvimi için boş şablon. Eski adres `/sayfalar/takvim/sablon` buraya yönlenir. */
export async function GET() {
  await requireActor();
  return new Response(PLAN_CSV_TEMPLATE, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bifire-icerik-takvimi-sablon.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
