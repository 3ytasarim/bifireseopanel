"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { saveSiteAddress } from "../actions";

/** Dışa aktarım ucunun kök adresi. Boş = projenin site adresi (canlı site). */
export function SiteAddressForm({ value, placeholder }: { value: string; placeholder: string }) {
  const [state, action] = useActionState(saveSiteAddress, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field
        label="Uç adresi (isteğe bağlı)"
        name="baseUrl"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        defaultValue={state.values?.baseUrl ?? value}
        error={state.errors?.baseUrl}
        help="Boş bırakın: canlı site kullanılır. Yalnız deneme için farklı bir sunucu adresi yazılır."
      />
      <div>
        <SubmitButton variant="secondary" pendingText="Kaydediliyor…">
          Adresi kaydet
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
