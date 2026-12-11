/**
 * İçerik takvimi CSV okuyucu (saf modül). Excel'de "CSV UTF-8 (virgülle ayrılmış)" olarak kaydedilen dosya beklenir;
 * Türkçe Excel noktalı virgül (;) kullanır, ikisi de otomatik tanınır.
 *
 * Sütunlar (başlık satırı zorunlu, sıra ve büyük/küçük harf önemsiz, Türkçe karakterli/karaktersiz yazılabilir):
 *   no*            — takvim / rehber numarası (ör. 132)
 *   başlık*        — yazının çalışma başlığı
 *   hedef kelime   — ana anahtar kelime
 *   hedef url      — yayınlanacak adres (yol veya tam URL)
 *   kategori       — rehber kategorisi
 *   plan tarihi    — 15.01.2027 / 2027-01-15
 *   iç bağlantılar — verilecek bağlantılar, "|" ile ayrılmış: yol (/somine-modelleri/x) veya rehber no (056)
 *   not            — serbest not
 *   yaklaşım       — tüketici yaklaşımı: 1–5, kod (TRUST…) ya da adın başı (Fiyat, Güvenlik…)
 */
import type { ConsumerApproach } from "@prisma/client";
import { parseApproach } from "@/lib/content/core";

export type PlanRow = {
  no: number;
  title: string;
  targetKeyword: string | null;
  targetPath: string | null;
  category: string | null;
  plannedDate: Date | null;
  notes: string | null;
  approach: ConsumerApproach | null;
  links: string[];
};

export type PlanParseResult = { rows: PlanRow[]; errors: { line: number; message: string }[] };

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const HEADERS: Record<string, keyof Omit<PlanRow, "links"> | "links"> = {
  no: "no",
  "rehber no": "no",
  numara: "no",
  baslik: "title",
  "calisma basligi": "title",
  "hedef kelime": "targetKeyword",
  "anahtar kelime": "targetKeyword",
  "ana anahtar kelime": "targetKeyword",
  "hedef url": "targetPath",
  url: "targetPath",
  adres: "targetPath",
  "hedef adres": "targetPath",
  kategori: "category",
  "plan tarihi": "plannedDate",
  "yayin tarihi": "plannedDate",
  tarih: "plannedDate",
  "ic baglantilar": "links",
  "ic baglanti": "links",
  baglantilar: "links",
  not: "notes",
  notlar: "notes",
  yaklasim: "approach",
  "tuketici yaklasimi": "approach",
};

/** RFC 4180 tarzı ayrıştırma: tırnaklı alanlar, alan içinde satır sonu ve "" kaçışı. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export function parsePlanDate(s: string): Date | null | "invalid" {
  const v = s.trim();
  if (!v) return null;
  let y: number, m: number, d: number;
  const tr = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (tr) [d, m, y] = [Number(tr[1]), Number(tr[2]), Number(tr[3])];
  else if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else return "invalid";
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "invalid";
  return date;
}

/** Yol veya aynı sitenin tam URL'si → yol. Rehber numarası "056" → "no:56". */
export function normalizeLinkTarget(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^#?\d{1,4}$/.test(v)) return `no:${Number(v.replace("#", ""))}`;
  try {
    const u = new URL(v, "https://site.invalid");
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
    return path + u.search;
  } catch {
    return null;
  }
}

export function parsePlanCsv(text: string, maxRows = 1000): PlanParseResult {
  const table = parseCsv(text);
  const errors: PlanParseResult["errors"] = [];
  if (!table.length) return { rows: [], errors: [{ line: 1, message: "Dosya boş." }] };
  const header = table[0].map((h) => HEADERS[fold(h)] ?? null);
  if (!header.includes("no") || !header.includes("title")) {
    return { rows: [], errors: [{ line: 1, message: "Başlık satırında en az \"no\" ve \"başlık\" sütunları olmalı." }] };
  }
  const rows: PlanRow[] = [];
  const seen = new Set<number>();
  for (let i = 1; i < table.length && rows.length < maxRows; i++) {
    const line = i + 1;
    const cell = (k: string) => {
      const idx = header.indexOf(k as never);
      return idx >= 0 ? (table[i][idx] ?? "").trim() : "";
    };
    const no = Number(cell("no").replace(/^#/, ""));
    if (!Number.isInteger(no) || no < 1 || no > 9999) {
      errors.push({ line, message: `Geçersiz numara: "${cell("no")}".` });
      continue;
    }
    if (seen.has(no)) {
      errors.push({ line, message: `${no} numarası dosyada birden fazla kez geçiyor.` });
      continue;
    }
    const title = cell("title");
    if (!title) {
      errors.push({ line, message: `${no}: başlık boş.` });
      continue;
    }
    const date = parsePlanDate(cell("plannedDate"));
    if (date === "invalid") {
      errors.push({ line, message: `${no}: tarih anlaşılamadı ("${cell("plannedDate")}"). GG.AA.YYYY yazın.` });
      continue;
    }
    const approach = parseApproach(cell("approach"));
    if (approach === undefined) {
      errors.push({ line, message: `${no}: yaklaşım anlaşılamadı ("${cell("approach")}"). 1–5 ya da Fiyat, Güvenlik… yazın.` });
      continue;
    }
    const target = cell("targetPath");
    seen.add(no);
    rows.push({
      no,
      title: title.slice(0, 300),
      targetKeyword: cell("targetKeyword").slice(0, 200) || null,
      targetPath: target ? normalizeLinkTarget(target) : null,
      category: cell("category").slice(0, 120) || null,
      plannedDate: date,
      notes: cell("notes").slice(0, 2000) || null,
      approach,
      links: [...new Set(cell("links").split(/[|\n]/).map(normalizeLinkTarget).filter((x): x is string => Boolean(x)))].slice(0, 50),
    });
  }
  if (table.length - 1 > maxRows) errors.push({ line: maxRows + 2, message: `En fazla ${maxRows} satır okunur; fazlası atlandı.` });
  return { rows, errors };
}

/** İçerik takvimi için boş şablon (Excel uyumlu: UTF-8 BOM + noktalı virgül, CRLF). Başlıklar `HEADERS` ile okunur. */
export const PLAN_CSV_TEMPLATE =
  "﻿" +
  [
    "No;Başlık;Hedef kelime;Hedef URL;Kategori;Plan tarihi;İç bağlantılar;Yaklaşım;Not",
    "132;Örnek: Bioetanol şömine güvenli mi?;bioetanol şömine güvenli mi;/somine-rehberi/bioetanol-somine-guvenli-mi;Bioetanol;15.01.2027;056|/somine-modelleri;4;Örnek satır, silin",
  ].join("\r\n") +
  "\r\n";
