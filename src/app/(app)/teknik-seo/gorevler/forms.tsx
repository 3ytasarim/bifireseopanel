"use client";

import { useActionState } from "react";
import { initialState, type ActionState } from "@/lib/action";
import { Field, FormMessage, inputClass, SelectField, SubmitButton } from "@/components/ui/form";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export type TaskFormValue = { title: string; description: string; priority: string; assigneeId: string; dueDate: string; urls: string };

export function TaskForm({
  action,
  value,
  users,
  hidden,
  urlsLocked,
  submitLabel,
}: {
  action: Action;
  value: TaskFormValue;
  users: { id: string; name: string }[];
  hidden?: Record<string, string>;
  urlsLocked?: boolean;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, initialState);
  const v = { ...value, ...state.values };
  const e = state.errors ?? {};
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {Object.entries(hidden ?? {}).map(([k, val]) => (
        <input key={k} type="hidden" name={k} value={val} />
      ))}
      <Field label="Başlık" name="title" defaultValue={v.title} error={e.title} required maxLength={200} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="task-desc" className="text-[13px] font-semibold">
          Açıklama
        </label>
        <textarea id="task-desc" name="description" defaultValue={v.description} rows={4} maxLength={4000} className={`${inputClass} py-2.5`} />
        {e.description ? <p className="text-xs font-semibold text-danger">{e.description}</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField label="Öncelik" name="priority" defaultValue={v.priority} error={e.priority}>
          <option value="HIGH">Yüksek</option>
          <option value="MEDIUM">Orta</option>
          <option value="LOW">Düşük</option>
        </SelectField>
        <SelectField label="Sorumlu" name="assigneeId" defaultValue={v.assigneeId} error={e.assigneeId}>
          <option value="">Atanmadı</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </SelectField>
        <Field label="Bitiş tarihi" name="dueDate" type="date" defaultValue={v.dueDate} error={e.dueDate} />
      </div>
      {urlsLocked ? (
        <input type="hidden" name="urls" value={v.urls} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="task-urls" className="text-[13px] font-semibold">
            Bağlı adresler
          </label>
          <textarea id="task-urls" name="urls" defaultValue={v.urls} rows={3} placeholder={"/urunler/bioetanol-somine\n/rehber/..."} aria-invalid={e.urls ? true : undefined} className={`${inputClass} py-2.5`} />
          <p className="text-xs text-muted">Her satıra bir adres ya da yol; en fazla 20. Envanterdeki ilk adres, sayfa ayrıntısında bu görevi gösterir.</p>
          {e.urls ? <p className="text-xs font-semibold text-danger">{e.urls}</p> : null}
        </div>
      )}
      <div>
        <SubmitButton pendingText="Kaydediliyor…">{submitLabel}</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Vazgeçme: gerekçe zorunlu. */
export function DismissForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Field label="Vazgeçme gerekçesi" name="reason" placeholder="ör. Sayfa kaldırılacak, gerek yok" error={state.errors?.reason} maxLength={500} required />
      <div>
        <SubmitButton variant="danger" pendingText="Kaydediliyor…">
          Vazgeç
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
