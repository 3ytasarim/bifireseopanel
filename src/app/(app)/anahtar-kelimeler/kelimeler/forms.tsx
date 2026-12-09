"use client";

import { useActionState, useId } from "react";
import { initialState, type ActionState } from "@/lib/action";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/ui/form";
import { cn } from "@/components/ui/primitives";
import { addKeyword, bulkAddKeywords, updateKeyword } from "../actions";

/** Grup ve hedef URL için tarayıcının öneri listeleri (sayfada bir kez basılır). */
export const GROUP_LIST_ID = "kw-groups";
export const PATH_LIST_ID = "kw-paths";

export function AddKeywordForm() {
  const [state, action] = useActionState(addKeyword, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <Field label="Kelime" name="text" required maxLength={120} defaultValue={v?.text} error={e.text} placeholder="ör. bioetanol şömine" autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Grup" name="group" list={GROUP_LIST_ID} maxLength={40} defaultValue={v?.group} error={e.group} help="Yoksa oluşturulur." autoComplete="off" />
        <Field label="Hedef URL" name="target" list={PATH_LIST_ID} maxLength={500} defaultValue={v?.target} error={e.target} placeholder="/somine-modelleri" help="İsteğe bağlı. Bu kelimede çıkması gereken sayfa." autoComplete="off" />
      </div>
      <div>
        <SubmitButton pendingText="Ekleniyor…">Ekle</SubmitButton>
      </div>
    </form>
  );
}

export function BulkKeywordForm() {
  const [state, action] = useActionState(bulkAddKeywords, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <TextArea label="Kelimeler" name="lines" rows={7} defaultValue={v?.lines} error={e.lines} help="Her satıra bir kelime (en fazla 500). Excel'den sütun kopyalanabilir. Tekrarlar ve listede olanlar atlanır." />
      <Field label="Grup (hepsine)" name="group" list={GROUP_LIST_ID} maxLength={40} defaultValue={v?.group} error={e.group} autoComplete="off" />
      <div>
        <SubmitButton pendingText="Ekleniyor…">Toplu ekle</SubmitButton>
      </div>
    </form>
  );
}

export function EditKeywordForm({ id, value }: { id: string; value: { group: string; target: string; note: string } }) {
  const [state, action] = useActionState(updateKeyword.bind(null, id) as (s: ActionState, fd: FormData) => Promise<ActionState>, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Grup" name="group" list={GROUP_LIST_ID} maxLength={40} defaultValue={v?.group ?? value.group} error={e.group} autoComplete="off" />
        <Field label="Hedef URL" name="target" list={PATH_LIST_ID} maxLength={500} defaultValue={v?.target ?? value.target} error={e.target} help="Boş bırakılırsa hedef kaldırılır." autoComplete="off" />
      </div>
      <Field label="Not" name="note" maxLength={300} defaultValue={v?.note ?? value.note} error={e.note} />
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

function TextArea({ label, name, error, help, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; error?: string; help?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <textarea id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${error ? ` ${id}-err` : ""}`} className={cn(inputClass, "min-h-0 py-2.5 leading-relaxed")} {...rest} />
      {help ? (
        <p id={`${id}-help`} className="text-xs text-muted">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-err`} className="text-xs font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
