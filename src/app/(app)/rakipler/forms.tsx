"use client";

import { useActionState } from "react";
import { initialState, type ActionState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { addCompetitor, updateCompetitor } from "./actions";

export function AddCompetitorForm() {
  const [state, action] = useActionState(addCompetitor, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Alan adı" name="domain" required maxLength={200} defaultValue={v?.domain} error={e.domain} placeholder="ornek.com" autoComplete="off" />
        <Field label="Görünen ad" name="name" maxLength={60} defaultValue={v?.name} error={e.name} help="Boşsa alan adı." autoComplete="off" />
        <Field label="Haritadaki işletme adı" name="mapsName" maxLength={80} defaultValue={v?.mapsName} error={e.mapsName} help="İsteğe bağlı. Harita sonucunda web sitesi yoksa adla eşleşir." autoComplete="off" />
      </div>
      <div>
        <SubmitButton pendingText="Ekleniyor…">Rakip ekle</SubmitButton>
      </div>
    </form>
  );
}

export function EditCompetitorForm({ id, value }: { id: string; value: { name: string; mapsName: string } }) {
  const [state, action] = useActionState(updateCompetitor.bind(null, id) as (s: ActionState, fd: FormData) => Promise<ActionState>, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Görünen ad" name="name" required maxLength={60} defaultValue={v?.name ?? value.name} error={e.name} autoComplete="off" />
        <Field label="Haritadaki işletme adı" name="mapsName" maxLength={80} defaultValue={v?.mapsName ?? value.mapsName} error={e.mapsName} autoComplete="off" />
      </div>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}
