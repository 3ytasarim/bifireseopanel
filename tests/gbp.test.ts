import { describe, expect, it } from "vitest";
import { change, estimateWeekly, initials, lowReviewAlerts, mapsUrl, parseProfileQuery, parseTimestamp, reviewRows } from "@/lib/gbp/core";
import { businessInfoLive, getReviewTask, postReviewTask, readBusinessItem } from "@/lib/providers/dataforseo-business";
import { localProfilesSection } from "@/lib/reports/faz4-sections";

describe("parseProfileQuery", () => {
  it("cid / place_id / çıplak sayı", () => {
    expect(parseProfileQuery("cid:194604053573767737")).toEqual({ kind: "cid", keyword: "cid:194604053573767737" });
    expect(parseProfileQuery("place_id:ChIJabcdefghijklmn")).toEqual({ kind: "place_id", keyword: "place_id:ChIJabcdefghijklmn" });
    expect(parseProfileQuery("194604053573767737")?.keyword).toBe("cid:194604053573767737");
    expect(parseProfileQuery("ChIJN1t_tDeuEmsRUsoyG83frY4")?.keyword).toBe("place_id:ChIJN1t_tDeuEmsRUsoyG83frY4");
  });

  it("Haritalar bağlantıları", () => {
    expect(parseProfileQuery("https://www.google.com/maps?cid=12345678901")?.keyword).toBe("cid:12345678901");
    // !1s0x…:0xHEX → HEX ondalık cid
    const long = "https://www.google.com/maps/place/Ornek+Somine/@41.0,29.0,17z/data=!4m6!3m5!1s0x14cab9:0x2b1a!8m2";
    expect(parseProfileQuery(long)?.keyword).toBe(`cid:${0x2b1a}`);
    expect(parseProfileQuery("https://www.google.com/maps/place/Ornek+%C5%9E%C3%B6mine/@41,29,17z")).toEqual({ kind: "text", keyword: "Ornek Şömine" });
    expect(parseProfileQuery("https://www.google.com/maps/search/?api=1&query=x&query_place_id=ChIJabcdefghij")?.keyword).toBe("place_id:ChIJabcdefghij");
    expect(parseProfileQuery("https://maps.app.goo.gl/abc")).toBeNull();
  });

  it("serbest metin ve geçersiz", () => {
    expect(parseProfileQuery("  Örnek   Şömine İstanbul ")).toEqual({ kind: "text", keyword: "Örnek Şömine İstanbul" });
    expect(parseProfileQuery("ab")).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("maliyet tahmini", () => {
    expect(estimateWeekly(6, null)).toBe(0.0324);
    expect(estimateWeekly(1, 200)).toBe(0.0204);
    expect(estimateWeekly(1, 30)).toBe(0.00765);
  });
  it("baş harf ve zaman", () => {
    expect(initials("ayşe yılmaz kaya")).toBe("A. Y.");
    expect(initials("  ")).toBeNull();
    expect(parseTimestamp("2026-11-30 10:11:12 +00:00")?.toISOString()).toBe("2026-11-30T10:11:12.000Z");
    expect(parseTimestamp("bozuk")).toBeNull();
  });
  it("Haritalar adresi", () => {
    expect(mapsUrl({ cid: "1", placeId: null })).toBe("https://www.google.com/maps?cid=1");
    expect(mapsUrl({ cid: null, placeId: null })).toBeNull();
  });
});

describe("yorumlar", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const items = [
    { review_id: "a", rating: { value: 1 }, review_text: " Kötü ", timestamp: "2026-12-01 09:00:00 +00:00", profile_name: "Ali Veli", owner_answer: null },
    { review_id: "a", rating: { value: 1 } },
    { review_id: "b", rating: { value: 2 }, timestamp: "2026-10-01 09:00:00 +00:00", owner_answer: null },
    { review_id: "c", rating: { value: 2 }, timestamp: "2026-12-02 09:00:00 +00:00", owner_answer: "Teşekkürler" },
    { review_id: "d", rating: { value: 5 }, timestamp: "2026-12-03 09:00:00 +00:00" },
    { rating: { value: 1 } },
  ];
  it("ayıklar, tekrarı ve kimliksizi atar", () => {
    const rows = reviewRows(items);
    expect(rows.map((r) => r.reviewId)).toEqual(["a", "b", "c", "d"]);
    expect(rows[0]).toMatchObject({ rating: 1, text: "Kötü", authorInitials: "A. V.", hasOwnerAnswer: false });
    expect(rows[2].hasOwnerAnswer).toBe(true);
  });
  it("uyarı: yalnız son 30 gün, yanıtsız, 1–2 yıldız", () => {
    expect(lowReviewAlerts(reviewRows(items), now).map((r) => r.reviewId)).toEqual(["a"]);
  });
  it("puan/yorum değişimi", () => {
    const snaps = [
      { takenAt: new Date("2026-10-20T00:00:00Z"), rating: 4.5, votes: 100 },
      { takenAt: new Date("2026-11-01T00:00:00Z"), rating: 4.6, votes: 110 },
      { takenAt: new Date("2026-12-05T00:00:00Z"), rating: 4.4, votes: 130 },
    ];
    expect(change(snaps, 30, now)).toEqual({ rating: 4.4, votes: 130, ratingDelta: -0.2, votesDelta: 20 });
    expect(change([snaps[0]], 30, now)?.votesDelta).toBeNull();
    expect(change([], 30, now)).toBeNull();
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const creds = { login: "l", password: "p" };
const loc = { locationCode: 2792, languageCode: "tr" };

describe("DataForSEO Business istemcisi", () => {
  it("işletme bilgisini okur", async () => {
    let path = "";
    let body = "";
    const f = (async (u: string, init: RequestInit) => {
      path = u;
      body = String(init.body);
      return json({ status_code: 20000, cost: 0.0054, tasks: [{ status_code: 20000, cost: 0.0054, result: [{ items: [{ type: "google_business_info", title: "Örnek", cid: 123, place_id: "ChIJx", rating: { value: 4.6, votes_count: 87 }, rating_distribution: { "1": 2, "5": 70 }, additional_categories: ["Mağaza"], total_photos: 40, is_claimed: true, work_time: { work_hours: { current_status: "open" } } }] }] }] });
    }) as unknown as typeof fetch;
    const r = await businessInfoLive(creds, "cid:123", loc, { fetchImpl: f, baseUrl: "http://x" });
    expect(path).toBe("http://x/v3/business_data/google/my_business_info/live");
    expect(JSON.parse(body)[0]).toEqual({ keyword: "cid:123", location_code: 2792, language_code: "tr" });
    expect(r.costUsd).toBe(0.0054);
    expect(r.info).toMatchObject({ title: "Örnek", cid: "123", placeId: "ChIJx", rating: 4.6, votes: 87, totalPhotos: 40, isClaimed: true, workStatus: "open", additionalCategories: ["Mağaza"] });
  });

  it("sonuç yok (40102) → info null", async () => {
    const f = (async () => json({ status_code: 20000, tasks: [{ status_code: 40102, status_message: "No Search Results.", cost: 0.0054 }] })) as unknown as typeof fetch;
    expect(await businessInfoLive(creds, "x y z", loc, { fetchImpl: f })).toEqual({ info: null, costUsd: 0.0054 });
  });

  it("yorum görevi cid ile gönderilir; hazır değil / hazır", async () => {
    let sent: unknown;
    const post = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body))[0];
      return json({ status_code: 20000, tasks: [{ id: "t1", status_code: 20100, cost: 0.015 }] });
    }) as unknown as typeof fetch;
    expect(await postReviewTask(creds, { tag: "g", keyword: "cid:99", depth: 200, ...loc }, { fetchImpl: post })).toEqual({ providerTaskId: "t1", costUsd: 0.015 });
    expect(sent).toMatchObject({ cid: "99", depth: 200, sort_by: "newest", tag: "g" });
    const pending = (async () => json({ status_code: 20000, tasks: [{ status_code: 40602 }] })) as unknown as typeof fetch;
    expect(await getReviewTask(creds, "t1", { fetchImpl: pending })).toEqual({ state: "pending" });
    const ready = (async () => json({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ reviews_count: 12, items: [{ review_id: "a" }] }] }] })) as unknown as typeof fetch;
    expect(await getReviewTask(creds, "t1", { fetchImpl: ready })).toEqual({ state: "ready", items: [{ review_id: "a" }], reviewsCount: 12 });
  });

  it("eksik alanlarda çökmez", () => {
    expect(readBusinessItem(null)).toBeNull();
    expect(readBusinessItem({})).toMatchObject({ title: null, rating: null, cid: null, additionalCategories: [] });
  });
});

describe("rapor bölümü", () => {
  it("profil yokken not, varken tablo", () => {
    expect(localProfilesSection({ state: "none", note: "yok" })?.blocks[0]).toEqual({ kind: "box", text: "yok" });
    const s = localProfilesSection({
      state: "ok",
      at: "2026-12-06T06:00:00Z",
      ownTracked: false,
      rows: [{ name: "Rakip A", own: false, rating: 4.7, votes: 120, ratingDelta: 0.1, votesDelta: 5 }],
      newReviews: 0,
      newLow: 0,
      newUnanswered: 0,
    });
    expect(s?.blocks[0]).toMatchObject({ kind: "text" });
    expect(s?.blocks[1]).toMatchObject({ kind: "table", rows: [["Rakip A", "4,7", "+0,1", "120", "+5"]] });
    expect(localProfilesSection(undefined)).toBeNull();
  });
});
