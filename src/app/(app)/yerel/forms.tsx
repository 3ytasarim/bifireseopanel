"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SelectField, SubmitButton } from "@/components/ui/form";
import { lookupGbpProfile } from "./actions";

/** Profil arama: kimin profili + arama metni. Bulunan işletme onaya düşer. */
export function LookupProfileForm({ targets, costText }: { targets: { value: string; label: string }[]; costText: string }) {
  const [state, action] = useActionState(lookupGbpProfile, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <SelectField label="Kimin profili" name="target" defaultValue={v?.target ?? targets[0]?.value} error={e.target}>
          {targets.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </SelectField>
        <Field
          label="Google Haritalar bağlantısı ya da ad + şehir"
          name="query"
          maxLength={700}
          defaultValue={v?.query}
          error={e.query}
          autoComplete="off"
          spellCheck={false}
          placeholder="https://maps.app.goo.gl/… · https://www.google.com/maps/place/… · Örnek Şömine İstanbul"
          help="En güvenilir yol: Haritalar'da işletmeyi açıp Paylaş › Bağlantıyı kopyala (uzun bağlantı). cid:… ya da place_id:… de olur."
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Aranıyor…">Profili bul</SubmitButton>
        <span className="text-xs text-muted">{costText}</span>
      </div>
    </form>
  );
}
