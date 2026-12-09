import { ArrowDown, ArrowUp } from "lucide-react";
import type { rankDelta } from "@/lib/serp/core";
import { cn } from "@/components/ui/primitives";

type Delta = ReturnType<typeof rankDelta>;

/** Sıra hücresi: sayı + önceki ölçüme göre değişim. "Yok" = ilk 100'de değil. */
export function RankValue({ position, delta, hasPrev = true, notFound = "Yok" }: { position: number | null; delta?: Delta | null; hasPrev?: boolean; notFound?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={cn("tabular font-semibold", position == null && "font-normal text-muted")}>{position ?? notFound}</span>
      {delta && hasPrev ? <RankDelta delta={delta} /> : null}
    </span>
  );
}

export function RankDelta({ delta }: { delta: Delta }) {
  switch (delta.kind) {
    case "up":
      return (
        <span className="inline-flex items-center text-xs font-semibold text-success" title={`${delta.by} sıra yükseldi`}>
          <ArrowUp aria-hidden className="size-3" />
          {delta.by}
          <span className="sr-only"> sıra yükseldi</span>
        </span>
      );
    case "down":
      return (
        <span className="inline-flex items-center text-xs font-semibold text-danger" title={`${delta.by} sıra düştü`}>
          <ArrowDown aria-hidden className="size-3" />
          {delta.by}
          <span className="sr-only"> sıra düştü</span>
        </span>
      );
    case "new":
      return <span className="text-xs font-semibold text-success">yeni</span>;
    case "lost":
      return <span className="text-xs font-semibold text-danger">çıktı</span>;
    default:
      return null;
  }
}
