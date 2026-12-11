"use client";

import { useActionState, useRef, type ReactNode } from "react";
import { initialState } from "@/lib/action";
import { FormMessage, SubmitButton } from "@/components/ui/form";
import { btn, cn } from "@/components/ui/primitives";
import { setPageApproach } from "./actions";

/** Toplu yaklaşım etiketi: seçim üstte, işaret kutuları tablonun satırlarında (name="pageId"). */
export function BulkApproachForm({ select, children }: { select: ReactNode; children: ReactNode }) {
  const [state, action] = useActionState(setPageApproach, initialState);
  const ref = useRef<HTMLFormElement>(null);
  const toggleAll = (on: boolean) => ref.current?.querySelectorAll<HTMLInputElement>('input[name="pageId"]').forEach((c) => (c.checked = on));
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-2 p-3">
        {select}
        <SubmitButton pendingText="Kaydediliyor…">İşaretlilere uygula</SubmitButton>
        <button type="button" className={cn(btn.base, btn.ghost)} onClick={() => toggleAll(true)}>
          Görünenlerin tümünü işaretle
        </button>
        <button type="button" className={cn(btn.base, btn.ghost)} onClick={() => toggleAll(false)}>
          İşaretleri kaldır
        </button>
      </div>
      <FormMessage state={state} />
      {children}
    </form>
  );
}
