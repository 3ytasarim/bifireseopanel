import { APPROACHES } from "@/lib/content/core";
import { inputClass } from "@/components/ui/input-class";
import { cn } from "@/components/ui/primitives";

/** Yaklaşım seçimi (sunucu bileşeni; form içinde kullanılır). */
export function ApproachSelect({ name = "approach", defaultValue, label = "Tüketici yaklaşımı", emptyLabel = "Etiket yok", className, id }: { name?: string; defaultValue?: string | null; label?: string; emptyLabel?: string; className?: string; id?: string }) {
  const sid = id ?? `sel-${name}`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={sid} className="text-[13px] font-semibold">
        {label}
      </label>
      <select id={sid} name={name} defaultValue={defaultValue ?? ""} className={inputClass}>
        <option value="">{emptyLabel}</option>
        {APPROACHES.map((a, i) => (
          <option key={a.id} value={a.id}>
            {i + 1}. {a.label}
          </option>
        ))}
      </select>
    </div>
  );
}
