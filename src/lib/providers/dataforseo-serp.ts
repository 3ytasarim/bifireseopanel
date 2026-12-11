import { isFreePath } from "@/lib/dataforseo/catalog";
import { z } from "@/lib/zod";
import { DATAFORSEO_BASE, DataForSeoError, explainCode } from "./dataforseo";

/**
 * DataForSEO SERP istemcisi (Google Organik + Google Maps). Saf modül: kimlik bilgisi ve fetch parametre olarak gelir.
 *
 * Standart kuyruk: task_post (ücret burada alınır) → tasks_ready (ücretsiz) → task_get/advanced (ücretsiz).
 * Canlı: live/advanced (tek çağrı, daha pahalı). Her yanıttaki `cost` gerçek harcamadır; tahmin değildir.
 * Durum kodları: 20000 tamam, 20100 görev oluşturuldu, 40601/40602 görev henüz hazır değil.
 */

export type SerpKind = "organic" | "maps";
export type SerpDeviceName = "desktop" | "mobile";
export type Creds = { login: string; password: string };
/** `guard`: ücretli çağrı kapısı (pasif uçta fırlatır); ağ isteğinden önce çalışır. */
export type ClientOpts = { baseUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number; guard?: (path: string) => void };

export type SerpTaskInput = {
  /** Bizim görev kimliğimiz; yanıtta `tag` olarak geri gelir. */
  tag: string;
  keyword: string;
  device: SerpDeviceName;
  depth: number;
  languageCode: string;
  /** Organik: ülke kodu (Türkiye 2792). */
  locationCode?: number;
  /** Maps: "enlem,boylam,yakınlaştırma z" (ör. "41.0082,28.9784,11z"). */
  locationCoordinate?: string;
};

/** Görev hazır değil (task_get) kodları. */
const NOT_READY = new Set([40601, 40602]);

const envelope = z.object({
  status_code: z.number(),
  status_message: z.string().optional(),
  cost: z.number().optional(),
  tasks: z
    .array(
      z.object({
        id: z.string().optional(),
        status_code: z.number(),
        status_message: z.string().optional(),
        cost: z.number().optional(),
        data: z.record(z.string(), z.unknown()).nullable().optional(),
        result: z.array(z.unknown()).nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
});
type Envelope = z.infer<typeof envelope>;
type EnvTask = NonNullable<Envelope["tasks"]>[number];

const serpItem = z
  .object({
    type: z.string(),
    rank_group: z.number().nullable().optional(),
    rank_absolute: z.number().nullable().optional(),
    domain: z.string().nullable().optional(),
    url: z.string().nullable().optional(),
    title: z.string().nullable().optional(),
  })
  .passthrough();
export type SerpItem = z.infer<typeof serpItem>;

const serpResult = z
  .object({
    keyword: z.string().optional(),
    check_url: z.string().nullable().optional(),
    datetime: z.string().nullable().optional(),
    item_types: z.array(z.string()).nullable().optional(),
    items_count: z.number().nullable().optional(),
    items: z.array(serpItem).nullable().optional(),
  })
  .passthrough();
export type SerpResult = z.infer<typeof serpResult>;

const readyItem = z.object({ id: z.string(), tag: z.string().nullable().optional() }).passthrough();

export async function call(creds: Creds, method: "GET" | "POST", path: string, body: unknown, opts: ClientOpts): Promise<Envelope> {
  opts.guard?.(path);
  const f = opts.fetchImpl ?? fetch;
  const auth = Buffer.from(`${creds.login}:${creds.password}`).toString("base64");
  let res: Response;
  try {
    res = await f(`${opts.baseUrl ?? DATAFORSEO_BASE}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      cache: "no-store",
    });
  } catch (e) {
    const uncertain = method === "POST" && !isFreePath(path);
    throw new DataForSeoError(
      uncertain
        ? `DataForSEO yanıt vermedi (${e instanceof Error ? e.name : "ağ hatası"}). İstek ulaşmış ve ücret alınmış olabilir; iş tekrar denenmedi, doğrulama bekliyor.`
        : `DataForSEO'ya ulaşılamadı (${e instanceof Error ? e.name : "ağ hatası"}).`,
      null,
      uncertain,
    );
  }
  if (res.status === 401) throw new DataForSeoError(explainCode(401, ""), 40100);
  const json: unknown = await res.json().catch(() => null);
  const parsed = envelope.safeParse(json);
  if (!parsed.success) throw new DataForSeoError(`DataForSEO beklenmeyen yanıt döndü (HTTP ${res.status}).`, null);
  if (parsed.data.status_code !== 20000) {
    throw new DataForSeoError(explainCode(parsed.data.status_code, parsed.data.status_message ?? "DataForSEO hatası"), parsed.data.status_code);
  }
  return parsed.data;
}

function taskBody(kind: SerpKind, t: SerpTaskInput) {
  const base = { keyword: t.keyword, language_code: t.languageCode, device: t.device, depth: t.depth, tag: t.tag };
  // Organikte koordinat verilmişse (ek konum) ülke kodu yerine o kullanılır; harita her zaman koordinatla.
  return kind === "organic" && !t.locationCoordinate ? { ...base, location_code: t.locationCode } : { ...base, location_coordinate: t.locationCoordinate };
}

export type PostedTask = { tag: string; providerTaskId: string | null; costUsd: number; ok: boolean; error: string | null };

/**
 * Görevleri standart kuyruğa gönderir. DataForSEO tek istekte en fazla 100 görev alır; daha fazlası parçalanır.
 * Bir görevin reddi diğerlerini etkilemez: her görev için ayrı sonuç döner.
 */
export async function postSerpTasks(creds: Creds, kind: SerpKind, tasks: SerpTaskInput[], opts: ClientOpts = {}): Promise<PostedTask[]> {
  const out: PostedTask[] = [];
  for (let i = 0; i < tasks.length; i += 100) {
    const chunk = tasks.slice(i, i + 100);
    const env = await call(creds, "POST", `/v3/serp/google/${kind}/task_post`, chunk.map((t) => taskBody(kind, t)), opts);
    const byTag = new Map<string, EnvTask>();
    for (const t of env.tasks ?? []) {
      const tag = typeof t.data?.tag === "string" ? t.data.tag : null;
      if (tag) byTag.set(tag, t);
    }
    for (const t of chunk) {
      const r = byTag.get(t.tag);
      if (!r) {
        out.push({ tag: t.tag, providerTaskId: null, costUsd: 0, ok: false, error: "DataForSEO bu görev için yanıt döndürmedi." });
      } else if (r.status_code === 20100 || r.status_code === 20000) {
        out.push({ tag: t.tag, providerTaskId: r.id ?? null, costUsd: r.cost ?? 0, ok: Boolean(r.id), error: r.id ? null : "Görev kimliği gelmedi." });
      } else {
        out.push({ tag: t.tag, providerTaskId: r.id ?? null, costUsd: r.cost ?? 0, ok: false, error: explainCode(r.status_code, r.status_message ?? `Kod ${r.status_code}`) });
      }
    }
  }
  return out;
}

/** Hazır görevlerin kimlikleri (ücretsiz). DataForSEO tek çağrıda en fazla 1000 kimlik döndürür. */
export async function tasksReady(creds: Creds, kind: SerpKind, opts: ClientOpts = {}): Promise<{ id: string; tag: string | null }[]> {
  const env = await call(creds, "GET", `/v3/serp/google/${kind}/tasks_ready`, undefined, opts);
  const out: { id: string; tag: string | null }[] = [];
  for (const t of env.tasks ?? []) {
    if (t.status_code !== 20000) continue;
    for (const r of t.result ?? []) {
      const p = readyItem.safeParse(r);
      if (p.success) out.push({ id: p.data.id, tag: p.data.tag ?? null });
    }
  }
  return out;
}

export type TaskGet = { state: "ready"; result: SerpResult; costUsd: number } | { state: "pending" } | { state: "failed"; error: string; code: number };

/** Tek görevin sonucu (advanced). Ücretsizdir: ücret gönderimde alınmıştır. */
export async function getSerpTask(creds: Creds, kind: SerpKind, providerTaskId: string, opts: ClientOpts = {}): Promise<TaskGet> {
  const env = await call(creds, "GET", `/v3/serp/google/${kind}/task_get/advanced/${encodeURIComponent(providerTaskId)}`, undefined, opts);
  return readTask(env.tasks?.[0]);
}

function readTask(t: EnvTask | undefined): TaskGet {
  if (!t) return { state: "failed", error: "DataForSEO boş yanıt döndürdü.", code: 0 };
  if (NOT_READY.has(t.status_code)) return { state: "pending" };
  if (t.status_code !== 20000) return { state: "failed", error: explainCode(t.status_code, t.status_message ?? `Kod ${t.status_code}`), code: t.status_code };
  const parsed = serpResult.safeParse(t.result?.[0]);
  if (!parsed.success) return { state: "failed", error: "DataForSEO sonucu beklenen biçimde değil.", code: 0 };
  return { state: "ready", result: parsed.data, costUsd: t.cost ?? 0 };
}

/** Canlı ölçüm (anında). Ücret yanıttaki `cost`. */
export async function liveSerp(creds: Creds, kind: SerpKind, task: SerpTaskInput, opts: ClientOpts = {}): Promise<TaskGet & { costUsd?: number }> {
  const env = await call(creds, "POST", `/v3/serp/google/${kind}/live/advanced`, [taskBody(kind, task)], opts);
  const t = env.tasks?.[0];
  const r = readTask(t);
  if (r.state === "failed") return { ...r, costUsd: t?.cost ?? 0 };
  return r;
}

// ───────────── Google Ads arama hacmi ─────────────

const volumeRow = z
  .object({
    keyword: z.string(),
    search_volume: z.number().nullable().optional(),
    cpc: z.number().nullable().optional(),
    competition: z.string().nullable().optional(),
    monthly_searches: z.array(z.object({ year: z.number(), month: z.number(), search_volume: z.number().nullable().optional() })).nullable().optional(),
  })
  .passthrough();
export type VolumeRow = z.infer<typeof volumeRow>;

/**
 * Aylık arama hacmi (Google Ads, canlı; tek çağrıda en fazla 1000 kelime). Kelime en fazla 80 karakter / 10 kelime olmalı.
 * Ücret yanıttaki `cost` alanıdır.
 */
export async function searchVolumeLive(creds: Creds, keywords: string[], loc: { locationCode: number; languageCode: string }, opts: ClientOpts = {}): Promise<{ costUsd: number; rows: VolumeRow[] }> {
  const env = await call(creds, "POST", "/v3/keywords_data/google_ads/search_volume/live", [{ keywords, location_code: loc.locationCode, language_code: loc.languageCode }], opts);
  const t = env.tasks?.[0];
  if (!t) throw new DataForSeoError("DataForSEO arama hacmi için yanıt döndürmedi.", null);
  if (t.status_code !== 20000) throw new DataForSeoError(explainCode(t.status_code, t.status_message ?? `Kod ${t.status_code}`), t.status_code);
  const rows: VolumeRow[] = [];
  for (const r of t.result ?? []) {
    const p = volumeRow.safeParse(r);
    if (p.success) rows.push(p.data);
  }
  return { costUsd: t.cost ?? env.cost ?? 0, rows };
}
