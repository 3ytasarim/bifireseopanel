import "server-only";
import type { PageStatus, PageType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PAGE_TYPE_LABEL } from "@/lib/site/url";

/** Sayfalar ekranı ve CSV dışa aktarımının ortak filtresi (URL sorgu parametrelerinden). */
export type PageFilter = { type: PageType | null; status: PageStatus | "ALL"; q: string; page: number };

const TYPES = Object.keys(PAGE_TYPE_LABEL) as PageType[];
export const PAGE_SIZE = 50;

export function parsePageFilter(sp: Record<string, string | string[] | undefined>): PageFilter {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const type = one("tur").toUpperCase();
  const status = one("durum").toUpperCase();
  const page = Math.max(1, Math.min(1000, Number(one("s")) || 1));
  return {
    type: TYPES.includes(type as PageType) ? (type as PageType) : null,
    status: status === "ALL" || status === "DRAFT" || status === "REMOVED" ? (status as PageFilter["status"]) : "PUBLISHED",
    q: one("q").trim().slice(0, 120),
    page,
  };
}

export function pageWhere(projectId: string, f: PageFilter): Prisma.PageWhereInput {
  const no = /^#?\d{1,4}$/.test(f.q) ? Number(f.q.replace("#", "")) : null;
  return {
    projectId,
    ...(f.type ? { type: f.type } : {}),
    ...(f.status === "ALL" ? {} : { status: f.status }),
    ...(f.q
      ? { OR: [{ path: { contains: f.q, mode: "insensitive" } }, { title: { contains: f.q, mode: "insensitive" } }, ...(no !== null ? [{ guideNo: no }] : [])] }
      : {}),
  };
}

/** Sayfa başına gelen iç bağlantı sayısı (son taramada etkin olanlar). */
export async function inboundCounts(projectId: string, urls: string[]) {
  if (!urls.length) return new Map<string, number>();
  const rows = await prisma.internalLink.groupBy({ by: ["toUrl"], where: { projectId, active: true, toUrl: { in: urls } }, _count: true });
  return new Map(rows.map((r) => [r.toUrl, r._count]));
}

export function filterQuery(f: Partial<PageFilter>, over: Partial<Record<"tur" | "durum" | "q" | "s", string | null>> = {}) {
  const p = new URLSearchParams();
  const set = (k: string, v: string | null | undefined) => {
    if (v) p.set(k, v);
  };
  set("tur", over.tur !== undefined ? over.tur : (f.type ?? null));
  set("durum", over.durum !== undefined ? over.durum : f.status && f.status !== "PUBLISHED" ? f.status : null);
  set("q", over.q !== undefined ? over.q : f.q || null);
  set("s", over.s !== undefined ? over.s : f.page && f.page > 1 ? String(f.page) : null);
  const s = p.toString();
  return s ? `?${s}` : "";
}
