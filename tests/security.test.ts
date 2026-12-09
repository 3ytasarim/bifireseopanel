import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "@/lib/crypto";
import { hotp, verifyTotp, generateTotpSecret } from "@/lib/auth/totp";
import { integrationDef, INTEGRATIONS, secretKey } from "@/lib/integrations/catalog";
import { normalizeEmail } from "@/lib/normalize";

const KEY = "x".repeat(40);

describe("şifreleme", () => {
  it("AES-GCM gidiş-dönüş, her seferinde farklı çıktı", () => {
    const a = encrypt("gizli-anahtar", KEY);
    const b = encrypt("gizli-anahtar", KEY);
    expect(a).not.toBe(b);
    expect(decrypt(a, KEY)).toBe("gizli-anahtar");
  });

  it("yanlış anahtar veya kurcalanmış veri reddedilir", () => {
    const a = encrypt("deger", KEY);
    expect(() => decrypt(a, "y".repeat(40))).toThrow();
    const parts = a.split(".");
    parts[2] = Buffer.from("bozuk").toString("base64url");
    expect(() => decrypt(parts.join("."), KEY)).toThrow();
  });
});

describe("TOTP", () => {
  it("RFC 6238 test vektörü (SHA-1, 59 sn)", () => {
    // "12345678901234567890" base32 = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ; T=1 → 94287082 (8 hane) → 6 hane 287082
    expect(hotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1)).toBe("287082");
  });

  it("±30 sn tolerans, daha fazlası reddedilir", () => {
    const s = generateTotpSecret();
    const now = 1_765_000_000_000;
    const code = hotp(s, Math.floor(now / 30_000));
    expect(verifyTotp(s, code, now + 30_000)).toBe(true);
    expect(verifyTotp(s, code, now + 95_000)).toBe(false);
    expect(verifyTotp(s, "12345", now)).toBe(false);
  });
});

describe("entegrasyon kataloğu", () => {
  it("her tür bir kez ve sır anahtarları tutarlı", () => {
    const kinds = INTEGRATIONS.map((i) => i.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(secretKey("DATAFORSEO", "login")).toBe("dataforseo.login");
    expect(integrationDef("DATAFORSEO").paid).toBe(true);
    expect(integrationDef("GSC").paid).toBe(false);
  });
});

describe("e-posta normalleştirme", () => {
  it("Türkçe ı/İ ve büyük harf", () => {
    expect(normalizeEmail("  Bİlgi@BifireSomine.com ")).toBe("bilgi@bifiresomine.com");
    expect(normalizeEmail("gecersiz")).toBeNull();
  });
});
