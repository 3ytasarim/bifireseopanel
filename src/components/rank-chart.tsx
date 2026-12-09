"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type RankSeries = { key: string; label: string; color: string; dashed?: boolean; notFound?: string; points: { t: number; p: number | null }[] };

const H = 260;
const PAD = { top: 14, right: 16, bottom: 30, left: 40 };
const DAY = 86_400_000;
const fmtDay = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short" });

/**
 * Sıra eğrisi: y ekseni ters (1 üstte). Ölçülmeyen / ilk 100'de olmayan noktalar çizgide boşluk bırakır;
 * değer üzerine gelince ipucunda "100+" olarak yazılır. Tek y ekseni, ince çizgiler, sade ızgara.
 */
export function RankChart({ series, notFound = "100+" }: { series: RankSeries[]; notFound?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { days, maxP, x, y } = useMemo(() => {
    const daySet = new Set<number>();
    let maxP = 10;
    for (const s of series)
      for (const pt of s.points) {
        daySet.add(Math.floor(pt.t / DAY));
        if (pt.p != null) maxP = Math.max(maxP, pt.p);
      }
    const days = [...daySet].sort((a, b) => a - b);
    maxP = maxP <= 10 ? 10 : maxP <= 20 ? 20 : maxP <= 50 ? 50 : 100;
    const lo = days[0] ?? 0;
    const hi = days[days.length - 1] ?? 1;
    const span = Math.max(1, hi - lo);
    const iw = w - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (d: number) => PAD.left + (days.length === 1 ? iw / 2 : ((d - lo) / span) * iw);
    const y = (p: number) => PAD.top + ((p - 1) / (maxP - 1)) * ih;
    return { days, maxP, x, y };
  }, [series, w]);

  const ticks = maxP === 10 ? [1, 3, 5, 10] : maxP === 20 ? [1, 5, 10, 20] : maxP === 50 ? [1, 10, 20, 50] : [1, 10, 20, 50, 100];
  const xTicks = days.length <= 6 ? days : [0, 1, 2, 3, 4].map((i) => days[Math.round((i * (days.length - 1)) / 4)]);
  const valueAt = (s: RankSeries, day: number) => s.points.find((pt) => Math.floor(pt.t / DAY) === day);

  const paths = series.map((s) => {
    const segs: string[] = [];
    let cur = "";
    for (const pt of [...s.points].sort((a, b) => a.t - b.t)) {
      if (pt.p == null) {
        if (cur) segs.push(cur);
        cur = "";
        continue;
      }
      const cmd = `${x(Math.floor(pt.t / DAY)).toFixed(1)},${y(pt.p).toFixed(1)}`;
      cur = cur ? `${cur} L${cmd}` : `M${cmd}`;
    }
    if (cur) segs.push(cur);
    return segs;
  });

  const onMove = (clientX: number) => {
    const el = wrap.current;
    if (!el || !days.length) return;
    const px = clientX - el.getBoundingClientRect().left;
    let best = days[0];
    for (const d of days) if (Math.abs(x(d) - px) < Math.abs(x(best) - px)) best = d;
    setHover(best);
  };

  const tipLeft = hover !== null ? Math.min(Math.max(x(hover) + 12, 0), w - 200) : 0;

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]" aria-label="Seriler">
        {series.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-2">
            <svg width="22" height="10" aria-hidden>
              <line x1="1" y1="5" x2="21" y2="5" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "4 3" : undefined} strokeLinecap="round" />
            </svg>
            {s.label}
          </li>
        ))}
      </ul>
      <div ref={wrap} className="relative" onMouseLeave={() => setHover(null)} onMouseMove={(e) => onMove(e.clientX)} onTouchStart={(e) => onMove(e.touches[0].clientX)}>
        <svg width={w} height={H} role="img" aria-label={`Sıra eğrisi, ${days.length} ölçüm. Ayrıntılar aşağıdaki tabloda.`} className="block overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--muted)] text-[11px] tabular-nums">
                {t}
              </text>
            </g>
          ))}
          {xTicks.map((d) => (
            <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="fill-[var(--muted)] text-[11px]">
              {fmtDay.format(new Date(d * DAY))}
            </text>
          ))}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--line-strong)" strokeWidth="1" /> : null}
          {series.map((s, i) => (
            <g key={s.key}>
              {paths[i].map((d, j) => (
                <path key={j} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "5 4" : undefined} />
              ))}
              {s.points.map((pt) =>
                pt.p == null ? null : (
                  <circle key={pt.t} cx={x(Math.floor(pt.t / DAY))} cy={y(pt.p)} r={hover === Math.floor(pt.t / DAY) ? 5 : 3} fill={s.color} stroke="var(--surface)" strokeWidth="2" />
                ),
              )}
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <div className="pointer-events-none absolute top-2 z-10 w-48 rounded-lg border border-line bg-surface p-2.5 text-xs shadow-lg" style={{ left: tipLeft }}>
            <p className="mb-1.5 font-semibold">{fmtDay.format(new Date(hover * DAY))}</p>
            <ul className="flex flex-col gap-1">
              {series.map((s) => {
                const v = valueAt(s, hover);
                return (
                  <li key={s.key} className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="truncate">{s.label}</span>
                    </span>
                    <span className="tabular-nums font-semibold">{v ? (v.p ?? s.notFound ?? notFound) : "—"}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="min-h-9 cursor-pointer font-semibold text-muted">Tablo olarak göster</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-96 text-left">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1.5 pr-3 font-semibold">Tarih</th>
                {series.map((s) => (
                  <th key={s.key} className="py-1.5 pr-3 font-semibold">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...days].reverse().map((d) => (
                <tr key={d}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDay.format(new Date(d * DAY))}</td>
                  {series.map((s) => {
                    const v = valueAt(s, d);
                    return (
                      <td key={s.key} className="tabular-nums py-1.5 pr-3">
                        {v ? (v.p ?? s.notFound ?? notFound) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
