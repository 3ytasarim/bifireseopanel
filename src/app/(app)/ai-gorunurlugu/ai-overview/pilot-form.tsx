"use client";

import { useActionState, useMemo, useState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/ui/form";
import { cn } from "@/components/ui/primitives";
import { startMentionsPilot } from "../actions";

type Props = {
  keywords: { text: string; volume: number | null }[];
  preselected: string[];
  brand: string;
  domain: string;
  max: number;
  taskUsd: number;
  rowUsd: number;
  rowLimit: number;
  capUsd: number;
};

const usd = (v: number) => v.toLocaleString("tr-TR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Pilot seçimi: kelimeler (en fazla 10) + marka + alan adı; tahmin canlı hesaplanır, onay kutusu zorunludur. */
export function PilotForm(p: Props) {
  const [state, action] = useActionState(startMentionsPilot, initialState);
  const [picked, setPicked] = useState<Set<string>>(new Set(p.preselected));
  const [extra, setExtra] = useState("");
  const [brand, setBrand] = useState(p.brand);
  const [withDomain, setWithDomain] = useState(true);
  const extraList = useMemo(() => extra.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 2), [extra]);
  const kwCount = picked.size + extraList.length;
  const queries = kwCount + (brand.trim().length >= 2 ? 1 : 0) + (withDomain ? 1 : 0);
  const estimate = queries * (p.taskUsd + p.rowLimit * p.rowUsd);
  const over = kwCount > p.max;
  const e = state.errors ?? {};

  const toggle = (k: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <form action={action} className="flex flex-col gap-5">
      <FormMessage state={state} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-semibold">Hedef kelimeler (en fazla {p.max})</legend>
        {p.keywords.length ? (
          <div className="grid max-h-72 gap-1 overflow-y-auto rounded-xl border border-line p-2 sm:grid-cols-2">
            {p.keywords.map((k) => (
              <label key={k.text} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] hover:bg-surface-2">
                <input type="checkbox" name="keywords" value={k.text} checked={picked.has(k.text)} onChange={() => toggle(k.text)} className="size-5 accent-[var(--accent)]" />
                <span className="min-w-0 flex-1 break-words">{k.text}</span>
                <span className="tabular text-xs text-muted">{k.volume == null ? "—" : k.volume.toLocaleString("tr-TR")}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted">Takip edilen kelime yok; aşağıya yazabilirsiniz.</p>
        )}
        <label className="mt-2 flex flex-col gap-1.5 text-[13px] font-semibold">
          Ek kelimeler (her satıra bir tane)
          <textarea name="extra" rows={3} value={extra} onChange={(ev) => setExtra(ev.target.value)} className={cn(inputClass, "min-h-0 py-2 font-normal")} spellCheck={false} />
        </label>
        {e.keywords ? <p className="text-xs font-semibold text-danger">{e.keywords}</p> : null}
        {over ? <p className="text-xs font-semibold text-danger">En fazla {p.max} kelime seçilebilir ({kwCount} seçili).</p> : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Marka adı (yanıtta geçenler)" name="brand" value={brand} onChange={(ev) => setBrand(ev.target.value)} error={e.brand} help="AI Overview yanıtında bu adın geçtiği sorular listelenir." autoComplete="off" />
        <label className="flex min-h-11 cursor-pointer items-start gap-2 text-[13px] sm:pt-7">
          <input type="checkbox" name="includeDomain" checked={withDomain} onChange={(ev) => setWithDomain(ev.target.checked)} className="mt-0.5 size-5 accent-[var(--accent)]" />
          <span>
            <strong>{p.domain}</strong> kaynak gösterilen yanıtlar da aransın
          </span>
        </label>
      </div>

      <div className="rounded-xl border border-line bg-surface-2/40 p-4 text-[13px]">
        <p>
          <strong>{queries}</strong> sorgu × ({usd(p.taskUsd)} + en fazla {p.rowLimit} satır × {p.rowUsd.toLocaleString("tr-TR")} USD) = tahmini en fazla <strong>{usd(estimate)}</strong>
        </p>
        <p className="mt-1 text-xs text-muted">
          Gerçek ücret dönen satır sayısına göredir; sonuç azsa daha düşük olur. Tek çalıştırma üst sınırı {usd(p.capUsd)}. Çalıştırmadan önce Türkiye/Türkçe kapsamı ücretsiz olarak yeniden kontrol edilir; veri yoksa ücretli istek atılmaz.
        </p>
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
          <input type="checkbox" name="confirm" required className="size-5 accent-[var(--accent)]" />
          Tahmini en fazla {usd(estimate)} harcanacağını onaylıyorum
        </label>
        {e.confirm ? <p className="text-xs font-semibold text-danger">{e.confirm}</p> : null}
      </div>

      <div>
        <SubmitButton pendingText="Sıraya alınıyor…" disabled={over || kwCount === 0 || estimate > p.capUsd}>
          Pilotu çalıştır
        </SubmitButton>
      </div>
    </form>
  );
}
