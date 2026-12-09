export default function Loading() {
  return (
    <div role="status" aria-label="Yükleniyor" className="animate-pulse">
      <div className="h-4 w-32 rounded bg-line" />
      <div className="mt-3 h-8 w-72 max-w-full rounded bg-line" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-32 rounded-2xl border border-line bg-surface" />
        ))}
      </div>
      <div className="mt-4 h-64 rounded-2xl border border-line bg-surface" />
      <span className="sr-only">Yükleniyor…</span>
    </div>
  );
}
