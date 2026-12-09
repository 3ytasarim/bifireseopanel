"use client";

import { Field } from "@/components/ui/form";
import type { SecretField } from "@/lib/integrations/catalog";

/** Kayıtlı sır asla forma geri yazılmaz; alan boş bırakılırsa mevcut değer korunur. */
export function SecretFields({ fields }: { fields: (SecretField & { saved: boolean; hint: string | null })[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => (
        <Field
          key={f.name}
          label={f.label}
          name={f.name}
          type={f.type}
          autoComplete="off"
          spellCheck={false}
          placeholder={f.saved ? `Kayıtlı ${f.hint ?? ""} — değiştirmek için yazın` : ""}
          help={f.help}
        />
      ))}
    </div>
  );
}
