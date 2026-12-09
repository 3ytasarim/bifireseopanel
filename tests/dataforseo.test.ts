import { describe, expect, it } from "vitest";
import { DataForSeoError, fetchAccount } from "@/lib/providers/dataforseo";

const creds = { login: "user@example.com", password: "api-pass" };

function fakeFetch(status: number, body: unknown, seen?: { url?: string; auth?: string }) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    if (seen) {
      seen.url = String(url);
      seen.auth = new Headers(init?.headers).get("authorization") ?? undefined;
    }
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

describe("DataForSEO hesap bilgisi", () => {
  it("bakiyeyi okur ve Basic Auth gönderir", async () => {
    const seen: { url?: string; auth?: string } = {};
    const acc = await fetchAccount(creds, {
      baseUrl: "http://fake",
      fetchImpl: fakeFetch(200, { status_code: 20000, cost: 0, tasks: [{ status_code: 20000, result: [{ login: "user@example.com", money: { balance: 48.73, total: 50 } }] }] }, seen),
    });
    expect(acc.balanceUsd).toBe(48.73);
    expect(seen.url).toBe("http://fake/v3/appendix/user_data");
    expect(seen.auth).toBe(`Basic ${Buffer.from("user@example.com:api-pass").toString("base64")}`);
  });

  it("40100: kimlik hatası açık mesajla", async () => {
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(200, { status_code: 40100, status_message: "You are not authorized" }) })).rejects.toMatchObject({
      code: 40100,
      message: expect.stringContaining("API parolasını"),
    });
  });

  it("HTTP 401 de kimlik hatası sayılır", async () => {
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(401, {}) })).rejects.toBeInstanceOf(DataForSeoError);
  });

  it("40202 hız sınırı, 402xx bakiye", async () => {
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(200, { status_code: 40202 }) })).rejects.toThrow(/hız sınırı/);
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(200, { status_code: 40210 }) })).rejects.toThrow(/bakiyesi/);
  });

  it("beklenmeyen yanıt yapısı sessizce kabul edilmez", async () => {
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(200, { hello: "world" }) })).rejects.toThrow(/beklenmeyen yanıt/);
    await expect(fetchAccount(creds, { fetchImpl: fakeFetch(200, { status_code: 20000, tasks: [{ status_code: 20000, result: [] }] }) })).rejects.toThrow(/boş/);
  });

  it("ağ hatası", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(fetchAccount(creds, { fetchImpl: failing })).rejects.toThrow(/ulaşılamadı/);
  });
});
