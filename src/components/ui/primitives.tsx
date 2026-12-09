import Link from "next/link";
import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export const btn = {
  base: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-60",
  primary: "bg-fg text-bg hover:opacity-90",
  accent: "bg-accent-ink text-on-accent hover:opacity-90", // açık temada --accent üstünde beyaz yazı 3,8:1 kalıyordu; accent-ink 4,5:1+
  secondary: "border border-line-strong bg-surface text-fg hover:border-accent",
  ghost: "text-muted hover:bg-surface-2 hover:text-fg",
  danger: "border border-danger/40 bg-surface text-danger hover:bg-danger-soft",
};

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="text-xs font-bold tracking-[0.14em] text-accent-ink uppercase">{eyebrow}</p> : null}
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-balance sm:text-[28px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-3xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function Card({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-card", className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-semibold">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

const toneClass: Record<Tone, string> = {
  neutral: "border-line-strong bg-surface-2 text-muted",
  success: "border-success/30 bg-success-soft text-success",
  warning: "border-warning/30 bg-warning-soft text-warning",
  danger: "border-danger/30 bg-danger-soft text-danger",
  info: "border-info/30 bg-info-soft text-info",
  accent: "border-accent/30 bg-accent-soft text-accent-ink",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", toneClass[tone])}>{children}</span>;
}

/** Her rakamın yanında: kaynak + veri türü + ölçüm tarihi. */
export function SourceChip({ source, kind, at }: { source: string; kind?: "Birinci taraf" | "Sağlayıcı ölçümü" | "Örneklem" | "Sistem"; at?: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-xs text-muted">
      <span className="font-semibold text-fg/80">{source}</span>
      {kind ? <span>· {kind}</span> : null}
      <span>· {at ?? "ölçüm yok"}</span>
    </span>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: Exclude<Tone, "neutral" | "accent">; title?: string; children: ReactNode }) {
  const Icon = tone === "success" ? CircleCheck : tone === "warning" ? TriangleAlert : tone === "danger" ? CircleAlert : Info;
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-xl border px-4 py-3 text-[13px]", toneClass[tone])}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 text-fg">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className="text-fg/85">{children}</div>
      </div>
    </div>
  );
}

/** Veri yokken: sıfır değil, "veri yok" açıkça gösterilir. */
export function Metric({ label, value, hint, source }: { label: string; value: ReactNode | null; hint?: string; source?: ReactNode }) {
  return (
    <div className="flex min-h-32 flex-col rounded-2xl border border-line bg-surface p-5 shadow-card">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="tabular mt-2 text-[28px] leading-tight font-bold tracking-tight">{value ?? <span className="text-lg font-semibold text-muted">Veri yok</span>}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {source ? <div className="mt-auto pt-3">{source}</div> : null}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface-2/60 px-6 py-10 text-center">
      {icon ? <div className="mb-3 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent-ink">{icon}</div> : null}
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-1 max-w-xl text-[13px] text-muted">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-semibold text-accent-ink underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

export function DataTable({ head, rows, empty, label }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string; label?: string }) {
  if (rows.length === 0) return <p className="rounded-xl bg-surface-2 px-4 py-6 text-center text-[13px] text-muted">{empty ?? "Kayıt yok."}</p>;
  // relative: hücrelerdeki mutlak konumlu öğeler (sr-only vb.) kaydırma alanından taşıp sayfayı genişletmesin.
  // tabIndex + region: dar ekranda yatay kaydırma klavyeyle de yapılabilsin (WCAG 2.1.1).
  return (
    <div className="relative -mx-5 overflow-x-auto px-5" tabIndex={0} role="region" aria-label={label ?? "Tablo (yana kaydırılabilir)"}>
      <table className="w-full min-w-[560px] border-collapse text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="border-b border-line bg-surface-2 px-3 py-2.5 text-left text-xs font-semibold text-muted first:rounded-l-lg last:rounded-r-lg">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="align-top">
              {r.map((c, j) => (
                <td key={j} className="border-b border-line px-3 py-3">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
