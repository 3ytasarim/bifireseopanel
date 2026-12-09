import { describe, expect, it, vi } from "vitest";
import { anchorRows, domainRow, estimateGap, estimateWeekly, gapDomains, importantLost, seriesRows, since, trackedCompetitors } from "@/lib/backlinks/core";
import { BacklinkTaskError, blDomains, blSummary, dfsDate } from "@/lib/providers/dataforseo-backlinks";

describe("backlink sağlayıcısı", () => {
  it("tarih biçimleri", () => {
    expect(dfsDate("2021-10-16 16:46:16 +00:00")?.toISOString()).toBe("2021-10-16T16:46:16.000Z");
    expect(dfsDate("2021-12-31 00-00-00 +00:00")?.toISOString()).toBe("2021-12-31T00:00:00.000Z");
    expect(dfsDate("2026-12-06")?.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(dfsDate(null)).toBeNull();
    expect(dfsDate("bozuk")).toBeNull();
  });

  it("istek gövdesi ve ücretli görev hatası", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.0276, result: [{ total_count: 1, items: [{ domain: "a.com", rank: 300 }] }] }] })));
    const r = await blDomains({ login: "a", password: "b" }, "bifiresomine.com", { status: "lost", orderBy: "lost_date,desc", limit: 100 }, { fetchImpl: ok as unknown as typeof fetch, baseUrl: "http://mock" });
    expect(r.costUsd).toBe(0.0276);
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://mock/v3/backlinks/referring_domains/live");
    expect(JSON.parse(String(init.body))[0]).toMatchObject({ target: "bifiresomine.com", backlinks_status_type: "lost", order_by: ["lost_date,desc"], limit: 100, include_subdomains: true });
    const bad = vi.fn(async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t", status_code: 40204, status_message: "Access denied", cost: 0, result: null }] })));
    await expect(blSummary({ login: "a", password: "b" }, "x.com", { fetchImpl: bad as unknown as typeof fetch })).rejects.toBeInstanceOf(BacklinkTaskError);
  });
});

describe("backlink çekirdeği", () => {
  it("maliyet tahmini", () => {
    expect(estimateWeekly(5)).toBeCloseTo(0.4, 1);
    expect(estimateWeekly(0)).toBeLessThan(0.17);
    expect(estimateGap(5)).toBeCloseTo(0.36, 2);
  });

  it("seri sıralanır ve haftaya çevrilir", () => {
    const rows = seriesRows([
      { date: "2026-12-06 00:00:00 +00:00", new_referring_domains: 3, lost_referring_domains: 1, new_backlinks: 10, lost_backlinks: 2 },
      { date: "2026-11-29 00:00:00 +00:00", new_referring_domains: 1 },
      { date: null },
    ]);
    expect(rows.map((r) => r.date)).toEqual(["2026-11-29", "2026-12-06"]);
    expect(rows[0]).toEqual({ date: "2026-11-29", newBacklinks: 0, lostBacklinks: 0, newDomains: 1, lostDomains: 0 });
  });

  it("alan adı satırı: www atılır, tamamen nofollow işaretlenir", () => {
    const r = domainRow({ domain: "WWW.Ornek.com", rank: 250, backlinks: 4, referring_links_attributes: { nofollow: 4 }, first_seen: "2026-12-01 10:00:00 +00:00" });
    expect(r).toMatchObject({ domain: "ornek.com", rank: 250, nofollowOnly: true });
    expect(domainRow({ domain: "a.com", backlinks: 4, referring_links_attributes: null }).nofollowOnly).toBeNull();
  });

  it("son 7 gün süzgeci tekrarları eler", () => {
    const from = new Date("2026-11-29T00:00:00Z");
    const xs = [
      { domain: "a.com", d: new Date("2026-12-01") },
      { domain: "a.com", d: new Date("2026-12-02") },
      { domain: "b.com", d: new Date("2026-11-01") },
      { domain: "c.com", d: null },
    ];
    expect(since(xs, (x) => x.d, from).map((x) => x.domain)).toEqual(["a.com"]);
  });

  it("anchor: boşluk sadeleşir, boş anchor adlandırılır, tekrar elenir", () => {
    expect(anchorRows([{ anchor: "  şömine   modelleri " }, { anchor: "" }, { anchor: null }]).map((a) => a.anchor)).toEqual(["şömine modelleri", "(boş anchor)"]);
  });

  it("fırsat: en az 2 rakip, Bifire'a bağlananlar ve kendi alan adları hariç", () => {
    const gaps = gapDomains({ domain: "bifiresomine.com", linking: new Set(["zaten.com"]) }, [
      { id: "c1", domain: "r1.com", items: [{ domain: "ortak.com", rank: 300, backlinks: 2 }, { domain: "zaten.com", rank: 500, backlinks: 1 }, { domain: "tek.com", rank: 900, backlinks: 1 }, { domain: "blog.r2.com", rank: 100, backlinks: 1 }] },
      { id: "c2", domain: "r2.com", items: [{ domain: "ortak.com", rank: 310, backlinks: 5 }, { domain: "uc.com", rank: 50, backlinks: 1 }, { domain: "shop.bifiresomine.com", rank: 10, backlinks: 1 }] },
      { id: "c3", domain: "r3.com", items: [{ domain: "uc.com", rank: 60, backlinks: 1 }, { domain: "ortak.com", rank: 290, backlinks: 1 }] },
    ]);
    expect(gaps.map((g) => g.domain)).toEqual(["ortak.com", "uc.com"]);
    expect(gaps[0]).toMatchObject({ rank: 310, competitorIds: ["c1", "c2", "c3"], perCompetitor: { c1: 2, c2: 5, c3: 1 } });
  });

  it("önemli kayıp ve takip edilen rakipler", () => {
    expect(importantLost([{ domain: "a", rank: 250, spamScore: 5 }, { domain: "b", rank: 150, spamScore: 0 }, { domain: "c", rank: 400, spamScore: 60 }]).map((r) => r.domain)).toEqual(["a"]);
    const t = (id: string, d: string, o: Partial<{ active: boolean; isMarketplace: boolean }> = {}) => ({ id, active: true, isMarketplace: false, createdAt: new Date(d), ...o });
    const xs = [t("6", "2026-06-01"), t("1", "2026-01-01"), t("m", "2025-01-01", { isMarketplace: true }), t("p", "2025-01-01", { active: false }), t("2", "2026-02-01"), t("3", "2026-03-01"), t("4", "2026-04-01"), t("5", "2026-05-01")];
    expect(trackedCompetitors(xs).map((c) => c.id)).toEqual(["1", "2", "3", "4", "5"]);
  });
});
