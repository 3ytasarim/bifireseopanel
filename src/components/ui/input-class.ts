/** Giriş alanı sınıfı. "use client" olmayan modülde durur: sunucu bileşenleri istemci modülünden sabit içe aktarınca
 * değer yerine istemci referansı (fonksiyon metni) alıyordu ve alan stilsiz kalıyordu. */
export const inputClass =
  "min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-fg placeholder:text-muted/80 focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 aria-[invalid=true]:border-danger";
