import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getSecret } from "@/lib/secrets";
import { secretKey } from "@/lib/integrations/catalog";
import { FAMILY_KEY, decide, defaultEnabled, endpointById, familyById } from "@/lib/dataforseo/catalog";
import type { ClientOpts, Creds } from "@/lib/providers/dataforseo-serp";

/**
 * DataForSEO'ya giden bütün ücretli çağrıların ortak istemcisi: kimlik + ortam + uç kapısı.
 * Kapı `call()` içinde her istekten önce çalışır; pasif aile/uç ya da katalogda olmayan ücretli yol için
 * ağ isteği yapılmadan `EndpointDisabled` fırlatır. İş işleyicileri bunu "atlandı" olarak kaydeder.
 */
export class DataForSeoNotConfigured extends Error {
  constructor(message = "DataForSEO kimlik bilgileri girilmedi (Ayarlar › Entegrasyonlar).") {
    super(message);
    this.name = "DataForSeoNotConfigured";
  }
}

/** Pasif uç: ücretli çağrı yapılmadı. `DataForSeoNotConfigured` alt sınıfı olduğundan işler "atlandı" olur. */
export class EndpointDisabled extends DataForSeoNotConfigured {
  constructor(
    message: string,
    public readonly endpointId: string | null,
  ) {
    super(message);
    this.name = "EndpointDisabled";
  }
}

/** Çalıştırma reddedildi (bakiye, bütçe, üst sınır, süren iş, tazelik). İşlerde "atlandı", elle başlatmada mesaj. */
export class RunRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunRefused";
  }
}

export async function endpointStates(projectId: string): Promise<Map<string, boolean>> {
  const rows = await prisma.dfsEndpointState.findMany({ where: { projectId }, select: { key: true, enabled: true } });
  return new Map(rows.map((r) => [r.key, r.enabled]));
}

/** Uç (ve ailesi) etkin mi; kayıt yoksa katalog varsayılanı. */
export function endpointOn(id: string, state: ReadonlyMap<string, boolean>): boolean {
  const ep = endpointById(id);
  if (!ep?.wired) return false;
  const on = (k: string) => state.get(k) ?? defaultEnabled(k);
  return on(FAMILY_KEY(ep.family)) && on(ep.id);
}

/**
 * Kimlik bilgileri, test/gerçek adres ve uç kapısıyla istemci. Durumlar çağrı anında değil, istemci kurulurken okunur.
 * `needs`: servisin kullandığı uçlar; hiçbiri etkin değilse iş/çalıştırma hiç açılmadan `EndpointDisabled` fırlatılır.
 */
export async function dataForSeoClient(projectId: string, o: { needs?: string[]; timeoutMs?: number } = {}): Promise<{ creds: Creds; opts: ClientOpts }> {
  const [login, password, state] = await Promise.all([
    getSecret(projectId, secretKey("DATAFORSEO", "login")),
    getSecret(projectId, secretKey("DATAFORSEO", "password")),
    endpointStates(projectId),
  ]);
  if (!login || !password) throw new DataForSeoNotConfigured();
  if (o.needs?.length && !o.needs.some((id) => endpointOn(id, state))) {
    const ep = endpointById(o.needs[0]);
    const what = ep ? `${familyById(ep.family).label} › ${o.needs.map((id) => endpointById(id)?.label ?? id).join(", ")}` : o.needs.join(", ");
    throw new EndpointDisabled(`${what} pasif (DataForSEO menüsü). Ücretli çağrı yapılmadı.`, o.needs[0]);
  }
  const e = env();
  return {
    creds: { login, password },
    opts: {
      ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
      baseUrl: e.APP_ENV !== "production" ? e.DATAFORSEO_API_URL : undefined,
      guard: (path) => {
        const d = decide(path, state);
        if (!d.ok) throw new EndpointDisabled(d.reason, d.endpoint?.id ?? null);
      },
    },
  };
}
