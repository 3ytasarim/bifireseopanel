"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import type { OpenAiSettings } from "@/lib/settings-schema";
import { saveOpenAiSettings } from "../actions";

/** Soru üretiminde kullanılan model ve tahmin için birim fiyatlar (1M token başına USD). */
export function OpenAiSettingsForm({ value }: { value: OpenAiSettings }) {
  const [state, action] = useActionState(saveOpenAiSettings, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Model" name="model" autoComplete="off" spellCheck={false} defaultValue={v?.model ?? value.model} error={e.model} help="ör. gpt-5-mini" />
        <Field label="Girdi fiyatı" name="inputUsdPer1M" inputMode="decimal" defaultValue={v?.inputUsdPer1M ?? String(value.inputUsdPer1M)} error={e.inputUsdPer1M} help="USD / 1M token" />
        <Field label="Çıktı fiyatı" name="outputUsdPer1M" inputMode="decimal" defaultValue={v?.outputUsdPer1M ?? String(value.outputUsdPer1M)} error={e.outputUsdPer1M} help="USD / 1M token" />
      </div>
      <p className="text-xs text-muted">Fiyatlar yalnız paneldeki maliyet tahmini içindir; modeli değiştirirseniz OpenAI fiyat sayfasındaki değerleri girin.</p>
      <div>
        <SubmitButton variant="secondary" pendingText="Kaydediliyor…">
          Model ayarını kaydet
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
