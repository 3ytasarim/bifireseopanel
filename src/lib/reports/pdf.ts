import { spawn } from "node:child_process";
import path from "node:path";
import type { GeneralReport } from "./general";
import type { MonthlyReport } from "./monthly";
import type { WeeklyReport } from "./weekly";

/**
 * Rapor PDF'ini (haftalık/aylık/genel) ayrı bir Node sürecinde üretir (scripts/render-pdf.tsx).
 * Worker ve Next sunucusu "react-server" koşuluyla çalıştığı için @react-pdf aynı süreçte çalışamaz.
 * 60 sn zaman aşımı; hata olursa çağıran taraf raporu PDF'siz gönderebilir.
 */
export function renderReportPdfIsolated(report: WeeklyReport | MonthlyReport | GeneralReport, timeoutMs = 60_000): Promise<Buffer> {
  const root = process.cwd();
  const cli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const script = path.join(root, "scripts", "render-pdf.tsx");
  return new Promise((resolve, reject) => {
    // NODE_OPTIONS içindeki --conditions=react-server alt sürece geçmesin.
    const env = { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS ?? "").replace(/--conditions[= ]\S+/g, "").trim() };
    const child = spawn(process.execPath, [cli, script], { cwd: root, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("PDF üretimi zaman aşımına uğradı."));
    }, timeoutMs);
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const pdf = Buffer.concat(out);
      if (code === 0 && pdf.subarray(0, 5).toString() === "%PDF-") resolve(pdf);
      else reject(new Error(`PDF üretilemedi: ${Buffer.concat(err).toString("utf8").slice(0, 300) || `çıkış kodu ${code}`}`));
    });
    child.stdin.end(JSON.stringify(report));
  });
}
