"use client";

import { useState } from "react";
import { fmtUsd } from "@/lib/format";
import type { PlanItem } from "@/lib/reports/general";

/** Onay ekranındaki kalemler: işaretlendikçe toplam güncellenir. Kullanılamayan kalem seçilemez. */
export function CostPicker({ items, balanceUsd }: { items: PlanItem[]; balanceUsd: number | null }) {
  const [on, setOn] = useState(() => new Set(items.filter((i) => i.refresh).map((i) => i.key)));
  const total = items.filter((i) => on.has(i.key)).reduce((s, i) => s + i.estimatedUsd, 0);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
        {items.map((i) => (
          <li key={i.key}>
            <label className={`flex min-h-12 items-start gap-3 px-3 py-2.5 ${i.available ? "cursor-pointer" : "opacity-60"}`}>
              <input
                type="checkbox"
                name="collect"
                value={i.key}
                disabled={!i.available}
                checked={on.has(i.key)}
                onChange={(e) => {
                  const next = new Set(on);
                  if (e.target.checked) next.add(i.key);
                  else next.delete(i.key);
                  setOn(next);
                }}
                className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">{i.label}</span>
                <span className="block text-xs text-muted">{i.reason}</span>
              </span>
              <span className="tabular text-[13px] font-semibold whitespace-nowrap">{i.available ? fmtUsd(i.estimatedUsd, 4) : "—"}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px]">
        <span>
          <span className="text-muted">Tahmini toplam </span>
          <span className="tabular text-base font-bold">{fmtUsd(total, 4)}</span>
        </span>
        <span className="text-muted">
          Bakiye <span className="tabular font-semibold text-fg">{balanceUsd === null ? "okunmadı" : fmtUsd(balanceUsd)}</span>
        </span>
      </div>
      <p className="text-xs text-muted">İşaretsiz kalemde son ölçüm olduğu gibi kullanılır (ücret yok). Tahmin üst sınırdır; gerçek maliyet rapora ve aşağıdaki listeye yazılır.</p>
    </div>
  );
}
