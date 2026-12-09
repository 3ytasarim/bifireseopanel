"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { saveGoogleProperty } from "../actions";

/** Search Console mülkü veya GA4 mülk kimliği. */
export function GooglePropertyForm({ kind, value }: { kind: "GSC" | "GA4"; value: string }) {
  const [state, action] = useActionState(saveGoogleProperty.bind(null, kind), initialState);
  const name = kind === "GSC" ? "property" : "propertyId";
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field
        label={kind === "GSC" ? "Search Console mülkü" : "GA4 mülk kimliği (property ID)"}
        name={name}
        autoComplete="off"
        spellCheck={false}
        inputMode={kind === "GA4" ? "numeric" : undefined}
        placeholder={kind === "GSC" ? "sc-domain:bifiresomine.com" : "412345678"}
        defaultValue={state.values?.[name] ?? value}
        error={state.errors?.[name]}
        help={
          kind === "GSC"
            ? "Alan adı mülkü için sc-domain:bifiresomine.com; URL öneki mülkü için https://www.bifiresomine.com/ (sonda /)."
            : "GA4 › Yönetici › Mülk ayarları › Mülk kimliği. G- ile başlayan ölçüm kimliği değil."
        }
      />
      <div>
        <SubmitButton variant="secondary" pendingText="Kaydediliyor…">
          Kaydet
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
