/**
 * Kabul testleri, katman A (anahtarsız, ücretsiz, ağsız). Çalıştırma: `npm run kabul`
 *
 * Gerçek veritabanında geçici bir "QA Kabul" projesi açar (panel yalnız ana projeyi okuduğu için ekranlara
 * karışmaz), testleri gerçek servis koduyla çalıştırır ve sonunda projeyi kimlikle siler (bağlı satırlar
 * projeyle birlikte silinir). Ağ isteği yapılamaz: `fetch` en başta engellenir; çağrılırsa test kalır.
 * Ana projenin ayarlarına, anahtarlarına ve verisine dokunulmaz.
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { putSetting } from "@/lib/settings";
import { setSecret } from "@/lib/secrets";
import { secretKey } from "@/lib/integrations/catalog";
import { PRIMARY_PROJECT_SLUG } from "@/lib/project";
import { closeReservation, reserveBudget } from "@/lib/services/budget";
import { dataForSeoClient, EndpointDisabled, RunRefused } from "@/lib/services/dataforseo-client";
import { call } from "@/lib/providers/dataforseo-serp";
import { DataForSeoError } from "@/lib/providers/dataforseo";
import { handlers, type JobHandler } from "@/lib/jobs/handlers";
import { processJob } from "@/lib/jobs/runner";
import type { ClaimedJob } from "@/lib/jobs/queue";
import { dataStatus } from "@/lib/services/report-data-status";
import { SOURCE_STATE_TEXT } from "@/lib/reports/data-status";
import { latestBalance } from "@/lib/services/dataforseo-account";

const results: { id: string; name: string; ok: boolean; note: string }[] = [];
let networkCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  networkCalls++;
  throw new Error("Kabul testinde ağ isteği yasak.");
}) as typeof fetch;

async function check(id: string, name: string, fn: () => Promise<string>) {
  const before = networkCalls;
  try {
    const note = await fn();
    if (networkCalls !== before) throw new Error(`ağ isteği yapıldı (${networkCalls - before})`);
    results.push({ id, name, ok: true, note });
  } catch (e) {
    results.push({ id, name, ok: false, note: e instanceof Error ? e.message : String(e) });
  }
}

function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function refused(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof RunRefused) return e.message;
    throw e;
  }
}

async function makeJob(projectId: string, type: string, paid: boolean): Promise<ClaimedJob> {
  const j = await prisma.job.create({ data: { projectId, type, paid, status: "PROCESSING", attempts: 1, maxAttempts: 3, lockedAt: new Date(), lockedBy: "kabul" } });
  return { id: j.id, projectId, scheduleId: null, type, payload: {}, paid, attempts: 1, maxAttempts: 3 };
}

async function main() {
  const slug = `qa-kabul-${Date.now()}`;
  expect(slug !== PRIMARY_PROJECT_SLUG, "geçici proje ana projeyle aynı olamaz");
  const project = await prisma.project.create({ data: { slug, name: "QA Kabul (geçici)", siteUrl: "https://qa-kabul.example.test" } });
  const pid = project.id;
  const fakeHandlers: string[] = [];
  try {
    // ── Bütçe ──
    await check("K1", "Bütçe: düşük tavanla tahmin aşımı reddedilir", async () => {
      await putSetting(pid, "budget", { monthlyUsd: 1, families: { serp: 0.5 } }, null);
      const famMsg = await refused(reserveBudget(pid, { family: "serp", label: "QA aile aşımı", estimatedUsd: 0.6, trigger: "MANUAL" }));
      expect(famMsg, "aile tavanını (0,5 USD) aşan 0,6 USD'lik iş kabul edildi");
      const allMsg = await refused(reserveBudget(pid, { family: "labs", label: "QA genel aşım", estimatedUsd: 1.2, trigger: "MANUAL" }));
      expect(allMsg, "aylık tavanı (1 USD) aşan 1,2 USD'lik iş kabul edildi");
      return `aile: "${famMsg}" · genel: "${allMsg}"`;
    });

    await check("K2", "Bütçe: ayrılmış tutar sonraki işi reddettirir", async () => {
      const first = await reserveBudget(pid, { family: "serp", label: "QA rezervasyon 1", estimatedUsd: 0.4, trigger: "SCHEDULED" });
      expect(first, "ilk 0,4 USD rezervasyon açılmadı");
      const msg = await refused(reserveBudget(pid, { family: "serp", label: "QA rezervasyon 2", estimatedUsd: 0.4, trigger: "SCHEDULED" }));
      expect(msg, "0,4 USD ayrılmışken ikinci 0,4 USD (toplam 0,8 > 0,5) kabul edildi");
      await closeReservation(first, 0, "FAILED");
      return `ikinci iş reddedildi: "${msg}"`;
    });

    // ── Tekrar ödeme (tazelik) ──
    await check("K3", "Tekrar ödeme: tazelik süresinde aynı sorgu zamanlanmış işte ödenmez", async () => {
      await putSetting(pid, "budget", { monthlyUsd: 0, families: {} }, null);
      const query = { kind: "organic", inputs: { keywords: ["qa kabul"], device: "desktop" } };
      const r = await reserveBudget(pid, { family: "serp", label: "QA tazelik", estimatedUsd: 0.01, trigger: "SCHEDULED", query });
      await closeReservation(r, 0.01, "OK");
      const msg = await refused(reserveBudget(pid, { family: "serp", label: "QA tazelik tekrar", estimatedUsd: 0.01, trigger: "SCHEDULED", query }));
      expect(msg, "aynı sorgu tazelik süresinde yeniden ayrıldı");
      const manual = await refused(reserveBudget(pid, { family: "serp", label: "QA elle", estimatedUsd: 0.01, trigger: "MANUAL", query }));
      expect(manual === null, `elle başlatma reddedildi: ${manual}`);
      const other = await refused(reserveBudget(pid, { family: "serp", label: "QA farklı girdi", estimatedUsd: 0.01, trigger: "SCHEDULED", query: { ...query, inputs: { ...query.inputs, device: "mobile" } } }));
      expect(other === null, `farklı girdili sorgu reddedildi: ${other}`);
      return `zamanlanmış tekrar reddedildi; elle ve farklı girdi geçti`;
    });

    // ── Pasif uç ──
    await check("K4", "Pasif uç: ücretli çağrı ağdan önce reddedilir, ücretsiz uç geçer", async () => {
      await setSecret(pid, secretKey("DATAFORSEO", "login"), "qa-kabul-login", null);
      await setSecret(pid, secretKey("DATAFORSEO", "password"), "qa-kabul-password", null);
      await prisma.dfsEndpointState.create({ data: { projectId: pid, key: "serp.google_maps", enabled: false } });
      const net = { sent: 0 };
      const sent = () => net.sent; // asserts daraltmasından etkilenmesin
      const recorder = (async () => {
        net.sent++;
        throw new Error("kayıt");
      }) as unknown as typeof fetch;
      const { creds, opts } = await dataForSeoClient(pid);
      const o = { ...opts, fetchImpl: recorder };
      let disabled = false;
      try {
        await call(creds, "POST", "/v3/serp/google/maps/task_post", [{}], o);
      } catch (e) {
        disabled = e instanceof EndpointDisabled;
      }
      expect(disabled && sent() === 0, `pasif uç reddedilmedi ya da istek gitti (gönderilen ${net.sent})`);
      // Ücretsiz uç (ödenmiş görevin sonucu) pasif uçta da kapıdan geçer; istek denenir (sahte fetch reddeder).
      await call(creds, "GET", "/v3/serp/google/maps/task_get/advanced/qa-1", undefined, o).catch(() => undefined);
      expect(sent() === 1, "ücretsiz sonuç alma ucu kapıda takıldı");
      // Aile pasifken organik de reddedilir.
      await prisma.dfsEndpointState.create({ data: { projectId: pid, key: "family:serp", enabled: false } });
      const c2 = await dataForSeoClient(pid);
      const famBlocked = await call(c2.creds, "POST", "/v3/serp/google/organic/task_post", [{}], { ...c2.opts, fetchImpl: recorder }).then(
        () => false,
        (e) => e instanceof EndpointDisabled,
      );
      expect(famBlocked && sent() === 1, "aile pasifken organik görev reddedilmedi");
      const needs = await dataForSeoClient(pid, { needs: ["serp.google_organic"] }).then(
        () => false,
        (e) => e instanceof EndpointDisabled,
      );
      expect(needs, "iş, ihtiyaç duyduğu uçların hepsi pasifken açılabildi");
      await prisma.dfsEndpointState.deleteMany({ where: { projectId: pid } });
      return "harita pasif → ret, 0 istek; sonuç alma geçti; aile pasif → organik ret; iş açılmadan ret";
    });

    // ── Zaman aşımı → doğrulama bekliyor ──
    await check("K5", "Zaman aşımı: yanıtsız ücretli istek tekrar ödenmez (VERIFY_PENDING)", async () => {
      const type = "qa.kabul.timeout";
      fakeHandlers.push(type);
      handlers[type] = {
        label: "QA kabul zaman aşımı",
        paid: false,
        run: async (job) => {
          const { creds, opts } = await dataForSeoClient(job.projectId!);
          const timeout = (async () => {
            throw Object.assign(new Error("zaman aşımı"), { name: "TimeoutError" });
          }) as unknown as typeof fetch;
          await call(creds, "POST", "/v3/serp/google/organic/task_post", [{}], { ...opts, fetchImpl: timeout });
          return {};
        },
      } satisfies JobHandler;
      const job = await makeJob(pid, type, false);
      const status = await processJob(job);
      const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
      expect(status === "VERIFY_PENDING" && row.status === "VERIFY_PENDING", `iş durumu ${status}/${row.status}`);
      const requeued = await prisma.job.count({ where: { projectId: pid, type, status: { in: ["PENDING", "RETRY"] } } });
      expect(requeued === 0, "iş yeniden kuyruğa girdi");
      // Karşılaştırma: ücretsiz GET zaman aşımı belirsiz sayılmaz.
      const free = await call({ login: "a", password: "b" }, "GET", "/v3/appendix/user_data", undefined, {
        fetchImpl: (async () => {
          throw new Error("x");
        }) as unknown as typeof fetch,
      }).then(
        () => null,
        (e: DataForSeoError) => e.uncertain,
      );
      expect(free === false, "ücretsiz GET hatası belirsiz sayıldı");
      return `iş VERIFY_PENDING, yeniden deneme yok; hata: "${(row.lastError ?? "").slice(0, 90)}…"`;
    });

    // ── Bakiye kapısı ──
    await check("K6", "Bakiye kapısı: bakiye bilinmiyor ya da eşik altındaysa ücretli iş atlanır", async () => {
      const type = "qa.kabul.paid";
      fakeHandlers.push(type);
      let ran = false;
      handlers[type] = {
        label: "QA kabul ücretli",
        paid: true,
        run: async () => {
          ran = true;
          return {};
        },
      } satisfies JobHandler;
      const bal = await latestBalance();
      await putSetting(pid, "balance", { warnBelowUsd: 10, pausePaidBelowUsd: bal ? Number(bal.balanceUsd) + 1000 : 2, maxCostPerRunUsd: 3 }, null);
      const job = await makeJob(pid, type, true);
      const status = await processJob(job);
      const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
      expect(status === "SKIPPED" && !ran, `iş durumu ${status}, işleyici çalıştı mı: ${ran}`);
      return `atlandı: "${row.lastError}"`;
    });

    // ── Kaynak etiketi ──
    await check("K7", "Kaynak etiketi: bağlantısız projede her kaynak \"Bağlı değil\"", async () => {
      const now = new Date();
      const start = new Date(now.getTime() - 7 * 86_400_000);
      const rows = await dataStatus(pid, { start, end: now, from: start, to: now });
      expect(rows.length >= 8, `kaynak sayısı ${rows.length}`);
      const wrong = rows.filter((r) => r.state !== "not_connected");
      expect(wrong.length === 0, `bağlı değil olmayan: ${wrong.map((r) => `${r.source}=${r.state}`).join(", ")}`);
      return `${rows.length} kaynak, hepsi "${SOURCE_STATE_TEXT.not_connected}"`;
    });

    await check("K8", "Ağ: kabul testleri boyunca dışarı istek yok", async () => {
      expect(networkCalls === 0, `${networkCalls} istek denendi`);
      return "0 istek";
    });
  } finally {
    for (const t of fakeHandlers) delete handlers[t];
    await prisma.project.delete({ where: { id: pid } });
    const left = await prisma.project.count({ where: { slug } });
    results.push({ id: "T", name: "Temizlik: geçici proje silindi", ok: left === 0, note: `kalan ${left}` });
    globalThis.fetch = realFetch;
  }

  for (const r of results) console.log(`${r.ok ? "GEÇTİ" : "KALDI"}  ${r.id}  ${r.name}\n        ${r.note}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} geçti`);
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
