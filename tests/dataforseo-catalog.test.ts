import { describe, expect, it, vi } from "vitest";
import { ENDPOINTS, FAMILIES, FAMILY_KEY, decide, defaultEnabled, endpointForPath, familyForPath, isFreePath, normalizePath } from "@/lib/dataforseo/catalog";
import { accountApiKeys } from "@/lib/providers/dataforseo";
import { call } from "@/lib/providers/dataforseo-serp";
import { blEndpoint } from "@/lib/providers/dataforseo-backlinks";
import { llmEndpoint } from "@/lib/providers/dataforseo-llm";
import { LABS_ENDPOINT } from "@/lib/providers/dataforseo-labs";
import { MENTIONS_ENDPOINT, MENTIONS_LOCATIONS } from "@/lib/providers/dataforseo-mentions";

const none = new Map<string, boolean>();

/** Panel kodunun bugün çağırdığı ücretli yollar (providers/*). Biri katalogdan düşerse kapı onu reddeder. */
const PAID_IN_USE = [
  "serp/google/organic/task_post",
  "serp/google/maps/task_post",
  "serp/google/organic/live/advanced",
  "serp/google/maps/live/advanced",
  "keywords_data/google_ads/search_volume/live",
  blEndpoint("summary"),
  blEndpoint("referring_domains"),
  blEndpoint("anchors"),
  blEndpoint("timeseries_new_lost_summary"),
  LABS_ENDPOINT,
  llmEndpoint("CHATGPT"),
  llmEndpoint("CLAUDE"),
  llmEndpoint("GEMINI"),
  llmEndpoint("PERPLEXITY"),
  MENTIONS_ENDPOINT,
  "business_data/google/my_business_info/live",
  "business_data/google/reviews/task_post",
];

describe("DataForSEO kataloğu", () => {
  it("12 aile, benzersiz uç kimlikleri, her ailede en az bir uç", () => {
    expect(FAMILIES).toHaveLength(12);
    expect(new Set(ENDPOINTS.map((e) => e.id)).size).toBe(ENDPOINTS.length);
    for (const f of FAMILIES) expect(ENDPOINTS.some((e) => e.family === f.id)).toBe(true);
  });

  it("panelin kullandığı her ücretli yol, kullanılan (wired) bir uca eşlenir ve varsayılan olarak geçer", () => {
    for (const p of PAID_IN_USE) {
      const ep = endpointForPath(`/v3/${p}`);
      expect(ep?.wired, p).toBeTruthy();
      expect(isFreePath(p), p).toBe(false);
      expect(decide(`/v3/${p}`, none).ok, p).toBe(true);
    }
  });

  it("sonuç alma, hazır liste, konum ve hesap uçları ücretsizdir ve aile pasifken bile geçer", () => {
    const off = new Map([[FAMILY_KEY("serp"), false], [FAMILY_KEY("reviews"), false], [FAMILY_KEY("ai_optimization"), false]]);
    for (const p of ["/v3/serp/google/organic/tasks_ready", "/v3/serp/google/maps/task_get/advanced/abc-123", "/v3/business_data/google/reviews/task_get/xyz", `/v3/${MENTIONS_LOCATIONS}`, "/v3/appendix/user_data"]) {
      expect(isFreePath(p), p).toBe(true);
      expect(decide(p, off).ok, p).toBe(true);
    }
    // "summary/live" ücretlidir (On-Page sonuç desenine takılmamalı).
    expect(isFreePath("backlinks/summary/live")).toBe(false);
  });

  it("pasif uç, pasif aile, panelde olmayan ve katalogda olmayan yol reddedilir", () => {
    expect(decide("/v3/serp/google/maps/task_post", new Map([["serp.google_maps", false]]))).toMatchObject({ ok: false });
    expect(decide("/v3/serp/google/organic/task_post", new Map([["serp.google_maps", false]])).ok).toBe(true);
    expect(decide("/v3/backlinks/summary/live", new Map([[FAMILY_KEY("backlinks"), false]]))).toMatchObject({ ok: false });
    expect(decide("/v3/merchant/google/products/task_post", none)).toMatchObject({ ok: false });
    expect(decide("/v3/content_analysis/search/live", none)).toMatchObject({ ok: false });
    expect(decide("/v3/serp/google/organic/something_new/live", none)).toMatchObject({ ok: false });
  });

  it("varsayılanlar: Merchant ve App Data pasif; yalnız kullanılan uçlar açık", () => {
    expect(defaultEnabled(FAMILY_KEY("merchant"))).toBe(false);
    expect(defaultEnabled(FAMILY_KEY("app_data"))).toBe(false);
    expect(defaultEnabled(FAMILY_KEY("serp"))).toBe(true);
    expect(defaultEnabled("serp.google_organic")).toBe(true);
    expect(defaultEnabled("serp.bing_organic")).toBe(false);
  });

  it("ApiUsage kayıtları aileye eşlenir", () => {
    expect(normalizePath("/v3/serp/google/organic/task_get/advanced/1?x=1")).toBe("serp/google/organic/task_get/advanced/1");
    expect(familyForPath("serp/google/organic/task_post")).toBe("serp");
    expect(familyForPath("business_data/google/reviews/task_post")).toBe("reviews");
    expect(familyForPath("business_data/google/my_business_info/live")).toBe("business_data");
    expect(familyForPath("appendix/user_data")).toBeNull();
  });
});

describe("kapı call() içinde ağdan önce çalışır", () => {
  it("guard fırlatırsa istek gitmez", async () => {
    const fetchImpl = vi.fn();
    await expect(
      call({ login: "a", password: "b" }, "POST", "/v3/serp/google/maps/task_post", [], {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        guard: () => {
          throw new Error("pasif");
        },
      }),
    ).rejects.toThrow("pasif");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("hesap bilgisinden aile anahtarları", () => {
  it("rates/money/price anahtarlarını toplar, total_* atar, biçim bozuksa boş döner", () => {
    const keys = accountApiKeys({
      rates: { limits: { minute: { serp: {}, total_serp: 1, backlinks: {} }, day: { on_page: {} } } },
      money: { balance: 1, limits: { day: { business_data: 0 } } },
      price: { keywords_data: {}, ai_optimization: {} },
    });
    expect(keys).toEqual(["ai_optimization", "backlinks", "business_data", "keywords_data", "on_page", "serp"]);
    expect(accountApiKeys({ rates: "x", price: [1] })).toEqual([]);
  });
});
