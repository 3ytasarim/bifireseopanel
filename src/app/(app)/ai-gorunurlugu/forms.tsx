"use client";

import { useActionState, useId } from "react";
import { initialState, type ActionState } from "@/lib/action";
import { Field, FormMessage, inputClass, SelectField, SubmitButton } from "@/components/ui/form";
import { cn } from "@/components/ui/primitives";
import type { AiSettings } from "@/lib/settings-schema";
import { INTENT_LABEL, PLATFORM_LABEL, PLATFORMS, PROMPT_MAX_CHARS } from "@/lib/ai/core";
import { APPROACHES } from "@/lib/content/core";
import { addPrompt, bulkAddPrompts, generateDrafts, saveAiSettings, updatePrompt } from "./actions";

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

function IntentSelect({ value, error }: { value?: string; error?: string }) {
  return (
    <SelectField label="Niyet" name="intent" defaultValue={value ?? "CATEGORY"} error={error}>
      {Object.entries(INTENT_LABEL).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </SelectField>
  );
}

function ApproachField({ value, error }: { value?: string | null; error?: string }) {
  return (
    <SelectField label="Tüketici yaklaşımı" name="approach" defaultValue={value ?? ""} error={error}>
      <option value="">Etiket yok</option>
      {APPROACHES.map((a, i) => (
        <option key={a.id} value={a.id}>
          {i + 1}. {a.short}
        </option>
      ))}
    </SelectField>
  );
}

export function AddPromptForm() {
  const [state, action] = useActionState(addPrompt, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_14rem]">
        <Field label="Soru" name="text" required maxLength={PROMPT_MAX_CHARS} defaultValue={v?.text} error={e.text} placeholder="İstanbul'da şömine yaptırmak için hangi firmalar önerilir?" autoComplete="off" help="Bir müşterinin yapay zekâ asistanına soracağı gibi yazın." />
        <IntentSelect value={v?.intent} error={e.intent} />
        <ApproachField value={v?.approach} error={e.approach} />
      </div>
      <div>
        <SubmitButton pendingText="Ekleniyor…">Soru ekle</SubmitButton>
      </div>
    </form>
  );
}

export function BulkPromptForm() {
  const [state, action] = useActionState(bulkAddPrompts, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  return (
    <form action={action} className="flex flex-col gap-4" key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <TextArea label="Sorular" name="lines" rows={6} defaultValue={v?.lines} error={e.lines} help="Her satıra bir soru, en fazla 100 satır. Tekrarlar ve listede olanlar atlanır." />
      <div className="grid gap-4 sm:w-48">
        <IntentSelect value={v?.intent} error={e.intent} />
      </div>
      <div>
        <SubmitButton pendingText="Ekleniyor…">Toplu ekle</SubmitButton>
      </div>
    </form>
  );
}

export function EditPromptForm({ id, value }: { id: string; value: { text: string; intent: string; note: string; approach: string | null } }) {
  const [state, action] = useActionState(updatePrompt.bind(null, id) as (s: ActionState, fd: FormData) => Promise<ActionState>, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <TextArea label="Soru" name="text" rows={3} required maxLength={PROMPT_MAX_CHARS} defaultValue={v?.text ?? value.text} error={e.text} />
      <div className="grid gap-4 sm:grid-cols-[12rem_14rem_1fr]">
        <IntentSelect value={v?.intent ?? value.intent} error={e.intent} />
        <ApproachField value={v?.approach ?? value.approach} error={e.approach} />
        <Field label="Not" name="note" maxLength={200} defaultValue={v?.note ?? value.note} error={e.note} autoComplete="off" />
      </div>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

export function AiSettingsForm({ value }: { value: AiSettings }) {
  const [state, action] = useActionState(saveAiSettings, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  const platforms = v?.platforms !== undefined ? v.platforms.split(",") : value.platforms;
  const MODEL_FIELD = { CHATGPT: "chatgptModel", CLAUDE: "claudeModel", GEMINI: "geminiModel", PERPLEXITY: "perplexityModel" } as const;
  return (
    <form action={action} className="flex flex-col gap-5">
      <FormMessage state={state} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[13px] font-semibold">Platformlar ve modeller</legend>
        {PLATFORMS.map((p) => (
          <div key={p} className="grid items-end gap-3 sm:grid-cols-[10rem_1fr]">
            <label className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="platforms" value={p} defaultChecked={platforms.includes(p)} className="size-5 accent-[var(--accent)]" />
              {PLATFORM_LABEL[p]}
            </label>
            <Field label={`${PLATFORM_LABEL[p]} modeli`} name={MODEL_FIELD[p]} defaultValue={v?.[MODEL_FIELD[p]] ?? value[MODEL_FIELD[p]]} error={e[MODEL_FIELD[p]]} autoComplete="off" />
          </div>
        ))}
        {e.platforms ? <p className="text-xs font-semibold text-danger">{e.platforms}</p> : null}
        <p className="text-xs text-muted">Model adı DataForSEO&apos;nun kabul ettiği addır; sağlayıcı en güncel sürüme çözer. Yanıt kaydında tam sürüm saklanır. Model değiştirmek eğilimi bozar: karşılaştırmayı aynı modelle yapın.</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ülke kodu" name="countryIso" maxLength={2} defaultValue={v?.countryIso ?? value.countryIso} error={e.countryIso} help="Web aramasının yapıldığı ülke (Gemini hariç)." />
        <Field label="Şehir" name="city" maxLength={60} defaultValue={v?.city ?? value.city} error={e.city} help="ChatGPT ve Claude web aramasında. Boş bırakılabilir." />
        <Field label="Aylık AI tavanı (USD)" name="monthlyCapUsd" inputMode="decimal" defaultValue={v?.monthlyCapUsd ?? value.monthlyCapUsd} error={e.monthlyCapUsd} help="Aşılacaksa test durur, kalan sorular sorulmaz." />
      </div>
      <TextArea
        label="Marka yazımları"
        name="brandTerms"
        rows={3}
        defaultValue={v?.brandTerms ?? value.brandTerms.join("\n")}
        error={e.brandTerms}
        help="Her satıra bir yazım. Yanıtta bunlardan biri kelime başında geçerse Bifire anılmış sayılır; alan adı ayrıca aranır. İlk satır önerilen sorulardaki marka adıdır."
      />
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

/** OpenAI ile soru adayı üretimi. Adaylar onaylanmadan listeye girmez. */
export function GenerateDraftsForm({ defaultCount, maxCount }: { defaultCount: number; maxCount: number }) {
  const [state, action] = useActionState(generateDrafts, initialState);
  const e = state.errors ?? {};
  const v = state.ok ? undefined : state.values;
  const intents = v?.intents !== undefined ? v.intents.split(",") : ["CATEGORY", "LOCAL", "INFO"];
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold">Niyet türleri</legend>
        <div className="flex flex-wrap gap-x-5">
          {Object.entries(INTENT_LABEL).map(([k, label]) => (
            <label key={k} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="intents" value={k} defaultChecked={intents.includes(k)} className="size-5 accent-[var(--accent)]" />
              {label}
            </label>
          ))}
        </div>
        {e.intents ? <p className="text-xs font-semibold text-danger">{e.intents}</p> : null}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Kaç aday" name="count" type="number" min={5} max={maxCount} defaultValue={v?.count ?? String(defaultCount)} error={e.count} />
        <Field label="Ek odak (isteğe bağlı)" name="focus" maxLength={300} defaultValue={v?.focus} error={e.focus} placeholder="ör. kış öncesi elektrikli şömine, Kadıköy ve Ataşehir" autoComplete="off" />
      </div>
      <div>
        <SubmitButton pendingText="Üretiliyor (~30 sn)…">AI ile soru öner</SubmitButton>
      </div>
    </form>
  );
}
