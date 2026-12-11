"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SelectField, SubmitButton } from "@/components/ui/form";
import { LISTING_PLATFORM_LABEL, LISTING_PLATFORMS, LISTING_STATUS_VIEW, LISTING_STATUSES } from "@/lib/local/listings";
import { saveListing } from "../actions";

export type ListingDefaults = { id?: string; platform?: string; name?: string; url?: string | null; status?: string; napMatch?: boolean | null; checkedOn?: string | null; note?: string | null };

export function ListingForm({ d = {} }: { d?: ListingDefaults }) {
  const [state, action] = useActionState(saveListing.bind(null, d.id ?? null), initialState);
  const e = state.errors ?? {};
  const v = state.values;
  const nap = d.napMatch == null ? "" : d.napMatch ? "yes" : "no";
  return (
    // React 19 eylemden sonra formu sıfırlar; select'ler ilk değere döner. Hata dönüşünde form, dönen değerlerle yeniden kurulur.
    <form key={state.values ? JSON.stringify(state.values) : "ilk"} action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label="Platform" name="platform" defaultValue={v?.platform ?? d.platform ?? "APPLE_MAPS"} error={e.platform}>
          {LISTING_PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {LISTING_PLATFORM_LABEL[p]}
            </option>
          ))}
        </SelectField>
        <Field label="Kayıttaki işletme adı" name="name" defaultValue={v?.name ?? d.name ?? "Bifire Şömine"} error={e.name} />
        <Field label="Kayıt bağlantısı" name="url" type="url" placeholder="https://" defaultValue={v?.url ?? d.url ?? ""} error={e.url} />
        <SelectField label="Durum" name="status" defaultValue={v?.status ?? d.status ?? "NOT_CHECKED"} error={e.status}>
          {LISTING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LISTING_STATUS_VIEW[s].label}
            </option>
          ))}
        </SelectField>
        <SelectField label="Ad, adres, telefon Google ile aynı mı?" name="napMatch" defaultValue={v?.napMatch ?? nap} error={e.napMatch}>
          <option value="">Bakılmadı</option>
          <option value="yes">Evet, aynı</option>
          <option value="no">Hayır, farklı</option>
        </SelectField>
        <Field label="Son kontrol tarihi" name="checkedOn" type="date" defaultValue={v?.checkedOn ?? d.checkedOn ?? ""} error={e.checkedOn} />
      </div>
      <Field label="Not" name="note" placeholder="ör. telefon eski numara, düzeltme talebi 12 Aralık'ta gönderildi" defaultValue={v?.note ?? d.note ?? ""} error={e.note} />
      <div>
        <SubmitButton pendingText="Kaydediliyor…">{d.id ? "Kaydet" : "Kayıt ekle"}</SubmitButton>
      </div>
    </form>
  );
}
