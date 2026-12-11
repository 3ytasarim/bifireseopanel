"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { saveConversions } from "../actions";

type Ev = { name: string; eventCount: number; keyEvents: number };

export function ConversionForm({ events, selected }: { events: Ev[]; selected: string[] }) {
  const [state, action] = useActionState(saveConversions, initialState);
  const known = new Set(events.map((e) => e.name));
  const extra = selected.filter((s) => !known.has(s));
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      {events.length ? (
        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold">Son 90 günde organik trafikte görülen olaylar</legend>
          <ul className="grid gap-1 sm:grid-cols-2">
            {events.map((e) => (
              <li key={e.name}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm hover:bg-surface-2">
                  <input type="checkbox" name="events" value={e.name} defaultChecked={selected.includes(e.name)} className="size-5 accent-[var(--accent)]" />
                  <span className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
                  <span className="tabular text-xs text-muted">{Math.round(e.eventCount).toLocaleString("tr-TR")}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : (
        <p className="text-[13px] text-muted">Henüz olay verisi yok. Olay adını bildiğiniz dönüşümleri aşağıya yazabilirsiniz.</p>
      )}
      <Field
        label="Listede olmayan olay adları"
        name="extra"
        defaultValue={state.values?.extra ?? extra.join(", ")}
        error={state.errors?.events}
        help="Virgülle ayırın; GA4'teki adla birebir (ör. whatsapp_click, phone_click, form_submit)."
      />
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Dönüşüm olaylarını kaydet</SubmitButton>
      </div>
    </form>
  );
}
