import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Kabul: yetki. Panelin her sunucu eylemi (`"use server"` dosyalarındaki dışa açık async fonksiyonlar) ya yönetici
 * kapısıyla (`assertAdmin()` / dosyadaki `guard()`) başlar ya da aşağıdaki listede gerekçesiyle durur.
 * Yeni eklenen bir eylem korumasızsa bu test düşer. Çalışma anındaki karşılığı: SECURITY_AUDIT.md (76/76 eylem
 * salt okur kullanıcıya HTTP ile reddedildi).
 */

const GUARD = /\bassertAdmin\(|\bguard\(/;

/** Yönetici olmayan kullanıcının da kendisi için çalıştırabilmesi gereken eylemler. */
const PERSONAL: Record<string, string> = {
  startMfaSetup: "kendi 2FA kurulumu (oturum şart: currentOrThrow)",
  confirmMfa: "kendi 2FA onayı (oturum şart)",
  startMfaRotation: "kendi 2FA anahtarını yenileme (oturum + güncel kod şart)",
  cancelMfaSetup: "kendi bekleyen kurulumunu bırakma (oturum şart)",
  disableMfa: "kendi 2FA'sını kapatma (oturum + kod; yönetici için zorunluysa reddedilir)",
  revokeOtherSessions: "kendi diğer oturumlarını kapatma (oturum şart)",
  setTheme: "yalnız tarayıcı çerezi; veri değiştirmez",
};
const PERSONAL_NEEDS = /\bcurrentOrThrow\(/;

/** Oturum açmamış kullanıcının çağırdığı giriş akışı (oran sınırlı, SECURITY_AUDIT.md). */
const PUBLIC_FILES = ["src/app/(auth)/actions.ts"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** Dosyadaki üst düzey fonksiyonların gövdeleri (bir sonraki üst düzey tanıma kadar). */
function functionBodies(src: string): Map<string, { exported: boolean; body: string }> {
  const re = /^(export )?(?:async )?function (\w+)\s*[(<]/gm;
  const marks = [...src.matchAll(re)].map((m) => ({ name: m[2], exported: Boolean(m[1]), at: m.index! }));
  const map = new Map<string, { exported: boolean; body: string }>();
  marks.forEach((m, i) => map.set(m.name, { exported: m.exported, body: src.slice(m.at, marks[i + 1]?.at ?? src.length) }));
  return map;
}

/** Gövde kapıyı doğrudan çağırıyor ya da kapıyı çağıran yerel bir fonksiyona devrediyor mu (bir düzey). */
function guarded(name: string, fns: Map<string, { body: string }>, depth = 0): boolean {
  const body = fns.get(name)?.body ?? "";
  if (GUARD.test(body)) return true;
  if (depth > 1) return false;
  for (const [other] of fns) {
    if (other !== name && new RegExp(`\\b${other}\\(`).test(body.replace(/^[^{]*\{/, "")) && guarded(other, fns, depth + 1)) return true;
  }
  return false;
}

const root = join(process.cwd(), "src");
const actionFiles = walk(root)
  .filter((f) => /^["']use server["'];?/m.test(readFileSync(f, "utf8").trimStart().split("\n")[0]))
  .map((f) => f.slice(process.cwd().length + 1).replace(/\\/g, "/"));

describe("kabul: yetki (sunucu eylemleri)", () => {
  it("sunucu eylemi dosyaları bulundu", () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(10);
  });

  const all: { file: string; name: string }[] = [];
  for (const file of actionFiles) {
    const fns = functionBodies(readFileSync(join(process.cwd(), file), "utf8"));
    for (const [name, f] of fns) if (f.exported) all.push({ file, name });
  }

  it("her yönetici eylemi assertAdmin/guard ile korunuyor; istisnalar gerekçeli", () => {
    const unguarded: string[] = [];
    for (const file of actionFiles) {
      if (PUBLIC_FILES.includes(file)) continue;
      const fns = functionBodies(readFileSync(join(process.cwd(), file), "utf8"));
      for (const [name, f] of fns) {
        if (!f.exported) continue;
        if (name in PERSONAL) continue;
        if (!guarded(name, fns)) unguarded.push(`${file} › ${name}`);
      }
    }
    expect(unguarded).toEqual([]);
    expect(all.length).toBeGreaterThan(60);
  });

  it("kişisel eylemler oturum ister (2FA ve oturum yönetimi)", () => {
    const src = readFileSync(join(process.cwd(), "src/app/(app)/ayarlar/actions.ts"), "utf8");
    const fns = functionBodies(src);
    for (const name of Object.keys(PERSONAL)) {
      expect(fns.has(name), name).toBe(true);
      if (name !== "setTheme") expect(PERSONAL_NEEDS.test(fns.get(name)!.body), name).toBe(true);
    }
  });

  it("route handler'ları (dışa aktarım, PDF/Excel) oturum ister", () => {
    const routes = walk(join(root, "app")).filter((f) => /route\.ts$/.test(f));
    const open = routes
      .map((f) => f.slice(process.cwd().length + 1).replace(/\\/g, "/"))
      .filter((f) => !/requireActor\(|requireAdmin\(|assertAdmin\(/.test(readFileSync(join(process.cwd(), f), "utf8")));
    // Herkese açık: sağlık kontrolü; takvim CSV şablonları yalnız boş başlık satırı döner (veri yok).
    // Herkese açık: sağlık kontrolü; eski şablon adresi yalnız yeni adrese yönlendirir (o da oturum ister).
    expect(open.sort()).toEqual(["src/app/(app)/sayfalar/takvim/sablon/route.ts", "src/app/api/health/route.ts"]);
  });

  it("yönetici düzeni altındaki her sayfa kendi requireAdmin'ini çağırıyor (düzen ve sayfa paralel çizilir)", () => {
    const files = walk(join(root, "app")).map((f) => f.slice(process.cwd().length + 1).replace(/\\/g, "/"));
    const adminDirs = files.filter((f) => /\/layout\.tsx$/.test(f) && /\brequireAdmin\(/.test(readFileSync(join(process.cwd(), f), "utf8"))).map((f) => f.replace(/layout\.tsx$/, ""));
    expect(adminDirs.length).toBeGreaterThan(0);
    const missing = files.filter((f) => /\/page\.tsx$/.test(f) && adminDirs.some((d) => f.startsWith(d))).filter((f) => !/\brequireAdmin\(/.test(readFileSync(join(process.cwd(), f), "utf8")));
    expect(missing).toEqual([]);
  });

  it("hiçbir rota kendine yönlenmiyor", () => {
    const loops = walk(join(root, "app"))
      .filter((f) => /route\.ts$/.test(f))
      .map((f) => f.slice(process.cwd().length + 1).replace(/\\/g, "/"))
      .filter((f) => {
        const own = "/" + f.replace(/^src\/app\//, "").replace(/\([^)]+\)\//g, "").replace(/\/route\.ts$/, "");
        return [...readFileSync(join(process.cwd(), f), "utf8").matchAll(/redirect\("([^"?]+)/g)].some((m) => m[1] === own);
      });
    expect(loops).toEqual([]);
  });
});

describe("kabul: içerik takvimi şablonu", () => {
  it("şablon içe aktarıcıyla hatasız okunur, yaklaşım sütunu dahil", async () => {
    const { PLAN_CSV_TEMPLATE, parsePlanCsv } = await import("@/lib/site/plan-csv");
    const r = parsePlanCsv(PLAN_CSV_TEMPLATE);
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ no: 132, approach: "SAFETY" });
    expect(r.rows[0].links).toHaveLength(2);
  });
});
