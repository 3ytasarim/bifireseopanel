/**
 * Arka plan işçisi (PM2: bifire-seo-geo-worker). Web sürecinden AYRI çalışır.
 *   npm run worker            → sürekli döngü
 *   npm run worker -- --once  → tek tur (zamanlayıcı taraması + kuyruk), test/cron için
 * Her 30 sn zamanı gelen zamanlayıcıları kuyruğa alır; kuyruğu işler (tekrar deneme, dead-letter, ücretli iş bakiye kontrolü).
 */
import "dotenv/config";
import { hostname } from "node:os";
import { prisma } from "@/lib/db";
import { processBatch, tickSchedules } from "@/lib/jobs/runner";

const WORKER_ID = `${hostname()}:${process.pid}`;
let stopping = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(`[worker] başladı ${WORKER_ID}`);
  if (process.argv.includes("--once")) {
    const queued = await tickSchedules();
    let n = 0;
    while (true) {
      const c = await processBatch(WORKER_ID, 5);
      n += c;
      if (c === 0) break;
    }
    console.log(`[worker] tek tur: kuyruğa alınan=${queued} işlenen=${n}`);
    await prisma.$disconnect();
    return;
  }
  let lastTick = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastTick > 30_000) {
        lastTick = Date.now();
        const q = await tickSchedules();
        if (q) console.log(`[worker] zamanlayıcı: ${q} iş kuyruğa alındı`);
      }
      const n = await processBatch(WORKER_ID, 3);
      if (n === 0) await sleep(5_000);
    } catch (e) {
      console.error("[worker] döngü hatası:", e instanceof Error ? e.message : e);
      await sleep(15_000);
    }
  }
  await prisma.$disconnect();
  console.log("[worker] durdu");
}

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => (stopping = true));
main();
