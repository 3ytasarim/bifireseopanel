"use client";

import { useActionState, useId, useRef } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { inputClass } from "@/components/ui/input-class";
import { cn } from "@/components/ui/primitives";
import { APPROACHES, guessPlatform, PLATFORM_LABEL } from "@/lib/content/core";
import { savePublicationAction } from "../actions";

export type PublicationDefaults = {
  id?: string;
  url?: string;
  platform?: string;
  title?: string | null;
  publishedOn?: string | null;
  approach?: string | null;
  note?: string | null;
  links?: string;
};

function Select({ label, name, defaultValue, error, options, selectRef }: { label: string; name: string; defaultValue: string; error?: string; options: [string, string][]; selectRef?: React.Ref<HTMLSelectElement> }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <select ref={selectRef} id={id} name={name} defaultValue={defaultValue} aria-invalid={error ? true : undefined} className={inputClass}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {error ? <p className="text-xs font-semibold text-danger">{error}</p> : null}
    </div>
  );
}

export function PublicationForm({ defaults = {}, submitLabel }: { defaults?: PublicationDefaults; submitLabel: string }) {
  const [state, action] = useActionState(savePublicationAction, initialState);
  const platformRef = useRef<HTMLSelectElement>(null);
  const linksId = useId();
  const v = (k: keyof PublicationDefaults) => state.values?.[k] ?? (defaults[k] as string | null | undefined) ?? "";
  return (
    // React 19 eylemden sonra formu sıfırlar; select'ler ilk değere döner. Hata dönüşünde form, dönen değerlerle yeniden kurulur.
    <form key={state.values ? JSON.stringify(state.values) : "ilk"} action={action} className="flex flex-col gap-4">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <FormMessage state={state} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Yayın adresi"
          name="url"
          type="url"
          required
          defaultValue={v("url")}
          error={state.errors?.url}
          placeholder="https://ornek.blogspot.com/2026/12/yazi.html"
          onBlur={(e) => {
            // Platform hâlâ "Diğer" ise adresten tahmin edilir.
            const sel = platformRef.current;
            if (sel && sel.value === "OTHER" && e.currentTarget.value) sel.value = guessPlatform(e.currentTarget.value);
          }}
        />
        <Select label="Platform" name="platform" defaultValue={v("platform") || "OTHER"} error={state.errors?.platform} options={Object.entries(PLATFORM_LABEL)} selectRef={platformRef} />
        <Field label="Başlık" name="title" defaultValue={v("title")} error={state.errors?.title} />
        <Field label="Yayın tarihi" name="publishedOn" type="date" defaultValue={v("publishedOn")} error={state.errors?.publishedOn} />
        <Select label="Tüketici yaklaşımı" name="approach" defaultValue={v("approach")} error={state.errors?.approach} options={[["", "Etiket yok"], ...APPROACHES.map((a, i): [string, string] => [a.id, `${i + 1}. ${a.label}`])]} />
        <Field label="Not" name="note" defaultValue={v("note")} error={state.errors?.note} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={linksId} className="text-[13px] font-semibold">
          Bifire&apos;a verilen bağlantılar
        </label>
        <textarea
          id={linksId}
          name="links"
          rows={4}
          defaultValue={v("links")}
          aria-invalid={state.errors?.links ? true : undefined}
          aria-describedby={`${linksId}-help`}
          placeholder={"/somine-modelleri/odunlu-somineler | odunlu şömine modelleri\nhttps://www.bifiresomine.com/somine-rehberi/baca-cekisi"}
          className={cn(inputClass, "min-h-28 py-2 font-mono text-[13px]")}
        />
        <p id={`${linksId}-help`} className="text-xs text-muted">
          Satır başına bir hedef: yol ya da tam adres, isterseniz &quot;|&quot; sonrası beklenen bağlantı metni. Sayfada görülen ama burada olmayan Bifire bağlantıları kontrolde &quot;keşfedilen&quot; olarak eklenir.
        </p>
        {state.errors?.links ? <p className="text-xs font-semibold text-danger">{state.errors.links}</p> : null}
      </div>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
