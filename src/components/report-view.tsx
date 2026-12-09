/**
 * Raporun e-posta görünümünü panelde gösterir. İçerik `renderWeeklyEmail(...).embed` çıktısıdır:
 * siteden/Google'dan gelen her metin orada kaçışlanır, betik içermez. E-postayla birebir aynı görünsün diye
 * kendi açık renk zemini vardır (koyu temada da kâğıt gibi durur).
 */
export function ReportView({ html }: { html: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-[#f4f1eb] px-2 py-4 sm:px-4">
      <div className="mx-auto max-w-[640px]" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
