"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { saveBudgetSettings } from "./actions";

type Fam = { id: string; label: string; limitUsd: number; spentUsd: number };

export function BudgetForm({ monthlyUsd, families }: { monthlyUsd: number; families: Fam[] }) {
  const [state, action] = useActionState(saveBudgetSettings, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-5">
      <FormMessage state={state} />
      <div className="max-w-xs">
        <Field label="Aylık genel bütçe (USD)" name="monthlyUsd" inputMode="decimal" defaultValue={v?.monthlyUsd ?? monthlyUsd} error={e.monthlyUsd} help="0 = sınır yok. Bütün DataForSEO aileleri toplamı." />
      </div>
      <fieldset>
        <legend className="mb-1 text-[15px] font-semibold">Aile bazında bütçe (USD)</legend>
        <p className="mb-3 text-[13px] text-muted">0 = aileye ayrı sınır yok (genel bütçe yine uygulanır).</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {families.map((f) => (
            <Field
              key={f.id}
              label={f.label}
              name={`family.${f.id}`}
              inputMode="decimal"
              defaultValue={v?.[`families.${f.id}`] ?? f.limitUsd}
              error={e[`families.${f.id}`]}
              help={`Bu ay ${f.spentUsd.toFixed(2)} USD`}
            />
          ))}
        </div>
      </fieldset>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Bütçeyi kaydet</SubmitButton>
      </div>
    </form>
  );
}
