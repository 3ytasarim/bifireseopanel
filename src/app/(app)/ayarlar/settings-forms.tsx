"use client";

import { useActionState, useId } from "react";
import { initialState } from "@/lib/action";
import type { AlertSettings, BalanceSettings, MeasurementSettings } from "@/lib/settings-schema";
import { cn } from "@/components/ui/primitives";
import { RevealBox } from "@/components/ui/action-form";
import { Field, FormMessage, inputClass, SelectField, SubmitButton } from "@/components/ui/form";
import { addLocation, inviteUser, saveAlertSettings, saveBalanceSettings, saveMeasurement } from "./actions";

export function MeasurementForm({ value }: { value: MeasurementSettings }) {
  const [state, action] = useActionState(saveMeasurement, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  const devices = v ? (v.devices ?? "").split(",") : value.devices;
  return (
    <form action={action} className="flex flex-col gap-6">
      <FormMessage state={state} />
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-3 text-[15px] font-semibold">Organik arama</legend>
        <Field label="Ülke (görünen ad)" name="countryName" defaultValue={v?.countryName ?? value.countryName} error={e.countryName} />
        <Field label="DataForSEO konum kodu" name="locationCode" inputMode="numeric" defaultValue={v?.locationCode ?? value.locationCode} error={e.locationCode} help="Türkiye = 2792" />
        <Field label="Dil kodu" name="languageCode" defaultValue={v?.languageCode ?? value.languageCode} error={e.languageCode} help="Türkçe = tr" />
      </fieldset>
      <fieldset>
        <legend className="mb-3 text-[15px] font-semibold">Cihazlar</legend>
        <div className="flex flex-wrap gap-6">
          {(["mobile", "desktop"] as const).map((d) => (
            <label key={d} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="devices" value={d} defaultChecked={devices.includes(d)} className="size-5 accent-[var(--accent)]" />
              {d === "mobile" ? "Mobil" : "Masaüstü"}
            </label>
          ))}
        </div>
        {e.devices ? <p className="mt-1 text-xs font-semibold text-danger">{e.devices}</p> : null}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-4">
        <legend className="mb-3 text-[15px] font-semibold">Harita aramaları merkez noktası</legend>
        <Field label="Görünen ad" name="mapsLabel" defaultValue={v?.mapsLabel ?? value.mapsLabel} error={e.mapsLabel} />
        <Field label="Enlem" name="mapsLat" inputMode="decimal" defaultValue={v?.mapsLat ?? value.mapsLat} error={e.mapsLat} />
        <Field label="Boylam" name="mapsLng" inputMode="decimal" defaultValue={v?.mapsLng ?? value.mapsLng} error={e.mapsLng} />
        <Field label="Yakınlık (zoom)" name="mapsZoom" inputMode="numeric" defaultValue={v?.mapsZoom ?? value.mapsZoom} error={e.mapsZoom} help="3–21; 11 ≈ il geneli" />
      </fieldset>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

export function BalanceForm({ value }: { value: BalanceSettings }) {
  const [state, action] = useActionState(saveBalanceSettings, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Uyarı eşiği (USD)" name="warnBelowUsd" inputMode="decimal" defaultValue={v?.warnBelowUsd ?? value.warnBelowUsd} error={e.warnBelowUsd} help="Bakiye bunun altına inince e-posta uyarısı." />
        <Field label="Duraklatma eşiği (USD)" name="pausePaidBelowUsd" inputMode="decimal" defaultValue={v?.pausePaidBelowUsd ?? value.pausePaidBelowUsd} error={e.pausePaidBelowUsd} help="Altında ücretli zamanlanmış işler çalışmaz." />
        <Field label="Tek çalıştırma üst sınırı (USD)" name="maxCostPerRunUsd" inputMode="decimal" defaultValue={v?.maxCostPerRunUsd ?? value.maxCostPerRunUsd} error={e.maxCostPerRunUsd} help="Tek bir işin harcayabileceği en yüksek tutar." />
      </div>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

export function InviteForm() {
  const [state, action] = useActionState(inviteUser, initialState);
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ad soyad" name="name" autoComplete="off" defaultValue={state.values?.name} error={e.name} />
        <Field label="E-posta" name="email" type="email" autoComplete="off" defaultValue={state.values?.email} error={e.email} />
        <SelectField label="Rol" name="role" defaultValue={state.values?.role ?? "VIEWER"} error={e.role}>
          <option value="VIEWER">Salt okur</option>
          <option value="ADMIN">Yönetici</option>
        </SelectField>
      </div>
      <div>
        <SubmitButton pendingText="Davet ediliyor…">Davet et</SubmitButton>
      </div>
      {state.reveal ? <RevealBox value={state.reveal} /> : null}
    </form>
  );
}

export function AlertSettingsForm({ value }: { value: AlertSettings }) {
  const [state, action] = useActionState(saveAlertSettings, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <TextAreaField
        label="Rapor ve uyarı alıcıları"
        name="recipients"
        rows={3}
        defaultValue={v?.recipients ?? value.recipients.join("\n")}
        error={e.recipients}
        help="Haftalık rapor ve kritik uyarılar bu adreslere gider. Her satıra bir e-posta; boş bırakılırsa etkin yöneticilere gider."
      />
      <TextAreaField
        label="Her gün kontrol edilen önemli sayfalar"
        name="importantPaths"
        rows={6}
        defaultValue={v?.importantPaths ?? value.importantPaths.join("\n")}
        error={e.importantPaths}
        help="Her satıra bir yol (ör. /iletisim). Açılmazsa, noindex olursa veya canonical başka adresi gösterirse uyarı gelir."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Site haritası düşüş eşiği (%)" name="sitemapDropPercent" inputMode="numeric" defaultValue={v?.sitemapDropPercent ?? value.sitemapDropPercent} error={e.sitemapDropPercent} help="URL sayısı bu oranda azalırsa uyarı." />
        <Field label="SSL uyarısı (gün kala)" name="sslWarnDays" inputMode="numeric" defaultValue={v?.sslWarnDays ?? value.sslWarnDays} error={e.sslWarnDays} help="Sertifika bitimine bu kadar gün kala uyarı." />
      </div>
      <div>
        <SubmitButton pendingText="Kaydediliyor…">Kaydet</SubmitButton>
      </div>
    </form>
  );
}

function TextAreaField({ label, name, error, help, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; error?: string; help?: string }) {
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

export function LocationForm() {
  const [state, action] = useActionState(addLocation, initialState);
  const e = state.errors ?? {};
  const v = state.values;
  return (
    <form action={action} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Ad" name="label" placeholder="ör. Ataşehir" defaultValue={v?.label} error={e.label} />
        <Field label="Enlem" name="lat" inputMode="decimal" placeholder="40.9923" defaultValue={v?.lat} error={e.lat} />
        <Field label="Boylam" name="lng" inputMode="decimal" placeholder="29.1244" defaultValue={v?.lng} error={e.lng} />
        <Field label="Harita yakınlığı (zoom)" name="zoom" inputMode="numeric" defaultValue={v?.zoom ?? "13"} error={e.zoom} help="13 ≈ ilçe" />
      </div>
      <div className="flex flex-wrap gap-6">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="organic" defaultChecked={v ? v.organic === "on" : true} className="size-5 accent-[var(--accent)]" />
          Organik arama (mobil + masaüstü)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="maps" defaultChecked={v ? v.maps === "on" : true} className="size-5 accent-[var(--accent)]" />
          Harita araması
        </label>
      </div>
      <div>
        <SubmitButton pendingText="Ekleniyor…">Konum ekle</SubmitButton>
      </div>
    </form>
  );
}
