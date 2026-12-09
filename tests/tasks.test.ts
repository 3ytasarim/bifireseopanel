import { describe, expect, it } from "vitest";
import { evaluateIssues, type MeasuredPage } from "@/lib/site/issues";
import { allowedActions, isLocalIssue, isOverdue, issueStillPresent, parseUrlList, priorityForSeverity, rankChangeSince, verifyMode } from "@/lib/tasks/core";

const d = (s: string) => new Date(`${s}T03:00:00.000Z`);

function page(url: string, over: Partial<MeasuredPage> = {}): MeasuredPage {
  return { url, statusCode: 200, error: null, redirects: [], finalUrl: null, responseMs: 300, title: "Başlık", metaDescription: "Açıklama", canonical: url, robots: null, h1Count: 1, imagesMissingAlt: 0, links: [], isHtml: true, ...over };
}

describe("görev doğrulama yolu", () => {
  it("tek sayfada ölçülebilen tür → yeniden ölçüm; sayfalar arası tür → tam tarama", () => {
    expect(verifyMode({ issueId: "x", issueType: "title_missing", alertId: null })).toBe("recrawl");
    expect(verifyMode({ issueId: "x", issueType: "broken_links", alertId: null })).toBe("recrawl");
    expect(verifyMode({ issueId: "x", issueType: "orphan", alertId: null })).toBe("full_crawl");
    expect(verifyMode({ issueId: "x", issueType: "title_duplicate", alertId: null })).toBe("full_crawl");
    expect(verifyMode({ issueId: null, alertId: "a" })).toBe("daily_check");
    expect(verifyMode({ issueId: null, alertId: null })).toBe("manual");
    expect(isLocalIssue("meta_duplicate")).toBe(false);
  });

  it("izin verilen işlemler duruma ve yola göre", () => {
    expect(allowedActions("OPEN", "recrawl")).toEqual(["apply", "dismiss"]);
    expect(allowedActions("APPLIED", "recrawl")).toEqual(["recheck", "unapply", "dismiss"]);
    expect(allowedActions("APPLIED", "manual")).toEqual(["verify", "unapply", "dismiss"]);
    // Kanıtla kapanan görev elle doğrulanamaz.
    expect(allowedActions("APPLIED", "full_crawl")).toEqual(["unapply", "dismiss"]);
    expect(allowedActions("APPLIED", "daily_check")).not.toContain("verify");
    expect(allowedActions("VERIFIED", "manual")).toEqual(["reopen"]);
    expect(allowedActions("DISMISSED", "recrawl")).toEqual(["reopen"]);
  });

  it("önem → öncelik", () => {
    expect(priorityForSeverity("CRITICAL")).toBe("HIGH");
    expect(priorityForSeverity("HIGH")).toBe("HIGH");
    expect(priorityForSeverity("MEDIUM")).toBe("MEDIUM");
    expect(priorityForSeverity("LOW")).toBe("LOW");
  });
});

describe("tek sayfa yeniden ölçümü", () => {
  const url = "https://www.bifiresomine.com/urun/a";
  const listed = new Map([[url, "PRODUCT" as const]]);

  it("düzelen title → sorun yok", () => {
    const before = evaluateIssues(new Map([[url, page(url, { title: null })]]), listed);
    expect(issueStillPresent(before, "title_missing", url)).not.toBeNull();
    const after = evaluateIssues(new Map([[url, page(url)]]), listed);
    expect(issueStillPresent(after, "title_missing", url)).toBeNull();
  });

  it("kırık bağlantı: hedef artık 200 dönüyorsa kalkar", () => {
    const target = "https://www.bifiresomine.com/eski";
    const broken = new Map([
      [url, page(url, { links: [target] })],
      [target, page(target, { statusCode: 404, isHtml: false })],
    ]);
    expect(issueStillPresent(evaluateIssues(broken, listed), "broken_links", url)).not.toBeNull();
    const fixed = new Map([
      [url, page(url, { links: [target] })],
      [target, page(target)],
    ]);
    expect(issueStillPresent(evaluateIssues(fixed, listed), "broken_links", url)).toBeNull();
  });

  it("tek sayfa ölçümünde yetim/kopya türleri yerel sayılmaz (yanlış kapanmasın)", () => {
    const found = evaluateIssues(new Map([[url, page(url)]]), listed).filter((f) => isLocalIssue(f.type));
    expect(found.map((f) => f.type)).not.toContain("orphan");
  });
});

describe("kelime görevi: 4 haftalık sıra değişimi", () => {
  const applied = d("2026-11-01");
  const points = [
    { measuredAt: d("2026-10-25"), position: 18 },
    { measuredAt: d("2026-11-08"), position: 15 },
    { measuredAt: d("2026-11-22"), position: 9 },
    { measuredAt: d("2026-12-20"), position: 4 },
  ];

  it("önce = uygulamadan önceki son ölçüm, sonra = 28 gün içindeki son ölçüm", () => {
    const r = rankChangeSince(points, applied, d("2026-12-30"));
    expect(r.before?.position).toBe(18);
    expect(r.after?.position).toBe(9);
    expect(r.change).toBe(9);
    expect(r.windowDone).toBe(true);
  });

  it("pencere dolmadan: o güne kadarki son ölçüm", () => {
    const r = rankChangeSince(points, applied, d("2026-11-10"));
    expect(r.after?.position).toBe(15);
    expect(r.windowDone).toBe(false);
  });

  it("sonuçta yoksa değişim hesaplanmaz", () => {
    const r = rankChangeSince([{ measuredAt: d("2026-10-30"), position: null }, { measuredAt: d("2026-11-05"), position: 30 }], applied, d("2026-11-06"));
    expect(r.change).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("adres listesi: tekrar ve boşluk atılır, sınır", () => {
    expect(parseUrlList("/a\n/a, /b ;\n\n/c").urls).toEqual(["/a", "/b", "/c"]);
    expect(parseUrlList(Array.from({ length: 25 }, (_, i) => `/p${i}`).join("\n")).tooMany).toBe(true);
  });

  it("gecikme yalnız açık görevde", () => {
    const today = d("2026-12-06");
    expect(isOverdue({ status: "OPEN", dueDate: d("2026-12-05") }, today)).toBe(true);
    expect(isOverdue({ status: "OPEN", dueDate: d("2026-12-06") }, today)).toBe(false);
    expect(isOverdue({ status: "APPLIED", dueDate: d("2026-12-01") }, today)).toBe(false);
  });
});
