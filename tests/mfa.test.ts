import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

// Sahte kullanıcı tablosu: consumeTotp'nin koşullu güncellemesini gerçekten sınar.
type Row = { mfaSecretEnc: string | null; mfaPendingSecretEnc: string | null; mfaLastStep: number | null };
const users = new Map<string, Row>();
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
      updateMany: async ({ where, data }: { where: { id: string; OR: [unknown, { mfaLastStep: { lt: number } }] }; data: Partial<Row> }) => {
        const u = users.get(where.id);
        const lt = where.OR[1].mfaLastStep.lt;
        if (!u || !(u.mfaLastStep === null || u.mfaLastStep < lt)) return { count: 0 };
        Object.assign(u, data);
        return { count: 1 };
      },
    },
  },
}));
vi.mock("@/lib/env", () => ({ env: () => ({ DATA_ENCRYPTION_KEY: "k" }), adminMfaRequired: () => mfaRequired }));
vi.mock("@/lib/crypto", () => ({ decrypt: (s: string) => s.replace(/^enc:/, ""), encrypt: (s: string) => `enc:${s}` }));

let mfaRequired = true;
let currentUser: { id: string; role: "ADMIN" | "EDITOR"; mfaEnabled: boolean } | null = null;
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => currentUser }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(f: T) => f }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;`, url });
  },
}));

const { generateTotpSecret, hotp, matchTotp, totpStep, verifyTotp } = await import("@/lib/auth/totp");
const { consumeTotp } = await import("@/lib/auth/mfa");
const { requireActor, assertAdmin } = await import("@/lib/auth/guard");
const { failure } = await import("@/lib/action");

const NOW = 1_765_000_000_000;

describe("TOTP adımı ve tekrar koruması", () => {
  const secret = generateTotpSecret();
  const step = totpStep(NOW);

  it("±1 adım kabul, daha uzağı ret", () => {
    expect(matchTotp(secret, hotp(secret, step), null, NOW)).toBe(step);
    expect(matchTotp(secret, hotp(secret, step - 1), null, NOW)).toBe(step - 1);
    expect(matchTotp(secret, hotp(secret, step + 1), null, NOW)).toBe(step + 1);
    expect(matchTotp(secret, hotp(secret, step - 2), null, NOW)).toBeNull();
    expect(matchTotp(secret, "12345", null, NOW)).toBeNull();
    expect(verifyTotp(secret, hotp(secret, step), NOW)).toBe(true);
  });

  it("kullanılmış adım ve öncesi reddedilir", () => {
    expect(matchTotp(secret, hotp(secret, step), step, NOW)).toBeNull();
    expect(matchTotp(secret, hotp(secret, step - 1), step, NOW)).toBeNull();
    expect(matchTotp(secret, hotp(secret, step + 1), step, NOW)).toBe(step + 1);
  });
});

describe("consumeTotp", () => {
  beforeEach(() => {
    users.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it("aynı kod ikinci kez kabul edilmez", async () => {
    const s = generateTotpSecret();
    users.set("u", { mfaSecretEnc: `enc:${s}`, mfaPendingSecretEnc: null, mfaLastStep: null });
    const code = hotp(s, totpStep(NOW));
    expect(await consumeTotp("u", code)).toBe(true);
    expect(users.get("u")!.mfaLastStep).toBe(totpStep(NOW));
    expect(await consumeTotp("u", code)).toBe(false);
    // Eşzamanlı iki istek: ikisi de doğrulamayı geçse bile koşullu güncelleme yalnız birini kabul eder.
    const next = hotp(s, totpStep(NOW) + 1);
    const both = await Promise.all([consumeTotp("u", next), consumeTotp("u", next)]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it("anahtar yenilendikten sonra eski anahtarın kodu geçersiz", async () => {
    const oldS = generateTotpSecret();
    const newS = generateTotpSecret();
    // Yenileme onayı: kayıtlı anahtar yenisiyle değişir (confirmMfa'nın yaptığı gibi).
    users.set("u", { mfaSecretEnc: `enc:${newS}`, mfaPendingSecretEnc: null, mfaLastStep: null });
    expect(await consumeTotp("u", hotp(oldS, totpStep(NOW)))).toBe(false);
    expect(await consumeTotp("u", hotp(newS, totpStep(NOW)))).toBe(true);
  });

  it("2FA'sı olmayan kullanıcı için her kod reddedilir", async () => {
    users.set("u", { mfaSecretEnc: null, mfaPendingSecretEnc: null, mfaLastStep: null });
    expect(await consumeTotp("u", "123456")).toBe(false);
  });
});

describe("yöneticiye 2FA zorunluluğu", () => {
  const redirectOf = async (p: Promise<unknown>) => p.then(() => null, (e: { url?: string }) => e.url ?? null);

  it("2FA'sız yönetici Hesabım'a yönlenir; Hesabım sayfası açılır", async () => {
    mfaRequired = true;
    currentUser = { id: "a", role: "ADMIN", mfaEnabled: false };
    expect(await redirectOf(requireActor())).toBe("/ayarlar/hesabim?2fa=zorunlu");
    expect(await redirectOf(requireActor({ allowMissingMfa: true }))).toBeNull();
    await expect(assertAdmin()).rejects.toThrow(/iki adımlı doğrulamayı açın/);
  });

  it("2FA'lı yönetici ve 2FA'sız editör geçer; bayrak kapalıysa zorunluluk yok", async () => {
    mfaRequired = true;
    currentUser = { id: "a", role: "ADMIN", mfaEnabled: true };
    expect(await redirectOf(requireActor())).toBeNull();
    currentUser = { id: "e", role: "EDITOR", mfaEnabled: false };
    expect(await redirectOf(requireActor())).toBeNull();
    mfaRequired = false;
    currentUser = { id: "a", role: "ADMIN", mfaEnabled: false };
    expect(await redirectOf(requireActor())).toBeNull();
  });

  it("oturum yoksa girişe yönlenir", async () => {
    currentUser = null;
    expect(await redirectOf(requireActor())).toBe("/giris");
  });

  it("failure() yönlendirmeyi yutmaz, sıradan hatayı mesaja çevirir", async () => {
    const { redirect } = await import("next/navigation");
    let thrown: unknown;
    try {
      redirect("/ayarlar/hesabim");
    } catch (e) {
      thrown = e;
    }
    expect(() => failure(thrown)).toThrow("NEXT_REDIRECT");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(failure(new Error("x"))).toEqual({ ok: false, message: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin." });
  });
});

describe("matchPendingTotp", () => {
  beforeEach(() => {
    users.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it("yeni anahtarın kodu, yenilemeyi başlatan kodla aynı pencerede de kabul edilir; son adım geriye gitmez", async () => {
    const { matchPendingTotp } = await import("@/lib/auth/mfa");
    const s = generateTotpSecret();
    const step = totpStep(NOW);
    users.set("u", { mfaSecretEnc: "enc:x", mfaPendingSecretEnc: `enc:${s}`, mfaLastStep: step + 1 });
    expect(await matchPendingTotp("u", hotp(s, step))).toEqual({ lastStep: step + 1, secretEnc: `enc:${s}` });
    users.get("u")!.mfaLastStep = null;
    expect((await matchPendingTotp("u", hotp(s, step)))?.lastStep).toBe(step);
    expect(await matchPendingTotp("u", "000000")).toBeNull();
  });
});
