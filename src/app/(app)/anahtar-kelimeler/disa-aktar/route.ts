import { requireActor } from "@/lib/auth/guard";
import { getProject } from "@/lib/project";
import type { RankBand } from "@/lib/serp/core";
import { rankMatrix, SLOTS } from "@/lib/services/rankings";

export const dynamic = "force-dynamic";

const BANDS: RankBand[] = ["top3", "top10", "top20", "top100", "none"];

/** Formül enjeksiyonuna karşı (=, +, -, @ ile başlayan hücreler) ve ayırıcıya karşı güvenli CSV hücresi. */
function cell(v: unknown) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Sıralama matrisi, ekrandaki filtreyle aynı (Excel için UTF-8 BOM + noktalı virgül). */
export async function GET(req: Request) {
  await requireActor();
  const project = await getProject();
  const sp = new URL(req.url).searchParams;
  const band = BANDS.find((b) => b === sp.get("band")) ?? null;
  const { rows } = await rankMatrix(project.id, { group: sp.get("group")?.slice(0, 40) || null, band, q: sp.get("q")?.slice(0, 100) || null });
  const head = ["Kelime", "Grup", ...SLOTS.flatMap((s) => [`${s.label} sıra`, `${s.label} önceki`]), "Mobil URL", "Masaüstü URL", "Hedef URL", "Hedef değil", "Son ölçüm"];
  const lines = [
    head.join(";"),
    ...rows.map((r) =>
      [
        r.text,
        r.group,
        ...SLOTS.flatMap((s) => {
          const c = r.cells[s.key];
          return c ? [c.position ?? "yok", c.hasPrev ? (c.prev ?? "yok") : ""] : ["", ""];
        }),
        r.cells["ORGANIC:MOBILE"]?.url,
        r.cells["ORGANIC:DESKTOP"]?.url,
        r.targetUrl,
        r.mismatch ? "evet" : "",
        r.lastMeasuredAt?.toISOString().slice(0, 10),
      ]
        .map(cell)
        .join(";"),
    ),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bifire-siralama-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
