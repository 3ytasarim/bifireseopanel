import type { IntegrationKind, IntegrationStatus } from "@prisma/client";

/**
 * Entegrasyon kataloğu (saf modül). Her kaynağın ne işe yaradığı, hangi fazda devreye girdiği ve
 * panelden girilecek gizli alanları burada tanımlıdır. Sırlar Secret tablosunda `${kind}.${field}` anahtarıyla şifreli tutulur.
 */
export type SecretField = { name: string; label: string; type: "text" | "password"; help?: string };

export type IntegrationDef = {
  kind: IntegrationKind;
  label: string;
  provider: string;
  description: string;
  /** Proje planındaki faz (docs/PROJECT_PLAN.md §11). */
  phase: "1a" | "1b" | "2" | "3" | "4";
  /** Ücretli mi (bakiye modeli). */
  paid: boolean;
  /** Bağlantı yöntemi. "google": hizmet hesabı anahtarı + mülk; "secret": panelden anahtar; "env": sunucu ortam değişkeni. */
  method: "google" | "secret" | "env";
  fields: SecretField[];
  /** Panelden "Bağlantıyı test et" desteklenir mi (bu fazda). */
  testable: boolean;
  /** Müşterinin kendi hesabını açıp anahtarı girmesi için adım adım kurulum (varsa kartta gösterilir). */
  setup?: { links: { label: string; href: string }[]; steps: string[] };
  /** Kaydedilince bağlantı hemen doğrulanır (ayrı "test et" tıklaması gerekmez). */
  verifyOnSave?: boolean;
};

export const INTEGRATIONS: IntegrationDef[] = [
  {
    kind: "SITE",
    label: "Bifire web sitesi",
    provider: "bifiresomine.com",
    description: "Sayfa envanteri (URL, tür, rehber no, yayın durumu) sitenin salt okunur, imzalı dışa aktarım ucundan okunur. Uç kurulana kadar envanter site haritasından çıkarılır (tür yoldan tahmin edilir, rehber no olmadan).",
    phase: "1b",
    paid: false,
    method: "secret",
    fields: [
      {
        name: "hmacSecret",
        label: "Paylaşılan sır",
        type: "password",
        help: "Sitedeki SEO_EXPORT_HMAC_SECRET ile aynı değer (en az 32 karakter). Aşağıdaki \"Yeni sır üret\" ile oluşturabilirsiniz.",
      },
    ],
    testable: true,
  },
  {
    kind: "CRM",
    label: "Bifire CRM",
    provider: "Bifire CRM",
    description: "Hangi sayfadan kaç talep geldiğini CRM'in imzalı, salt okunur özet ucundan okur. Yalnız sayılar gelir: gün × kaynak (site formu, WhatsApp, Instagram, telefon…) × form türü × sayfa. Ad, telefon, e-posta, mesaj, teklif ve tutar panele hiç gelmez. Her gün 07:50'de son 35 gün yenilenir.",
    phase: "4",
    paid: false,
    method: "secret",
    fields: [
      { name: "baseUrl", label: "CRM adresi", type: "text", help: "CRM'in kök adresi, ör. https://crm.bifiresomine.com (https zorunlu)." },
      { name: "hmacSecret", label: "Paylaşılan sır", type: "password", help: "CRM'deki SEO_SUMMARY_SECRET ile aynı değer (en az 32 karakter). Aşağıdaki \"Yeni sır üret\" ile oluşturabilirsiniz." },
    ],
    testable: true,
    verifyOnSave: true,
    setup: {
      links: [],
      steps: [
        "Aşağıdaki \"Yeni sır üret\" düğmesiyle bir sır oluşturun (bir kez gösterilir, kopyalayın).",
        "CRM sunucusundaki .env dosyasına SEO_SUMMARY_SECRET=<sır> ve SEO_SUMMARY_ENABLED=true yazın, CRM'i yeniden başlatın (pm2 restart --update-env). CRM'in bu özelliği içeren sürümü canlıda olmalı.",
        "CRM adresini yukarıdaki alana yazıp Kaydet'e basın. Panel bağlantıyı hemen dener; başarılıysa ilk veri çekimi sıraya alınır.",
        "Talepler Genel Bakış, Sayfalar ve aylık raporda görünür. Uç kapalıyken ya da CRM'e ulaşılamazken hiçbir şey bozulmaz; yalnız talep sütunları boş kalır.",
      ],
    },
  },
  {
    kind: "GSC",
    label: "Google Search Console",
    provider: "Google",
    description: "Tıklama, gösterim, CTR, ortalama konum, sorgular ve indeks durumu (URL Denetimi). Google hizmet hesabıyla bağlanır.",
    phase: "1b",
    paid: false,
    method: "google",
    fields: [],
    testable: false,
  },
  {
    kind: "GA4",
    label: "Google Analytics 4",
    provider: "Google",
    description: "Organik arama kanalından gelen oturumlar ve temel etkinlikler (dönüşümler), açılış sayfasına göre. Search Console ile aynı hizmet hesabını kullanır.",
    phase: "1b",
    paid: false,
    method: "google",
    fields: [],
    testable: false,
  },
  {
    kind: "PAGESPEED",
    label: "PageSpeed Insights / CrUX",
    provider: "Google",
    description: "Mobil ve masaüstü Lighthouse ölçümleri; gerçek kullanıcı (CrUX) verisi varsa Core Web Vitals.",
    phase: "1b",
    paid: false,
    method: "secret",
    fields: [{ name: "apiKey", label: "API anahtarı", type: "password", help: "Google Cloud Console › API ve Hizmetler › Kimlik bilgileri (ücretsiz). Anahtarsız çağrıların ortak kotası her zaman dolu olduğundan gereklidir." }],
    testable: false,
  },
  {
    kind: "DATAFORSEO",
    label: "DataForSEO",
    provider: "DataForSEO",
    description: "Sıralama (organik + harita), rakipler, backlink ve yapay zekâ yanıtları. Kullandıkça öde; bakiye panelde izlenir.",
    phase: "2",
    paid: true,
    method: "secret",
    fields: [
      { name: "login", label: "API kullanıcı adı (login)", type: "text", help: "DataForSEO › API Access sayfasındaki login (genelde e-posta)." },
      { name: "password", label: "API parolası", type: "password", help: "Hesap parolası değil; API Access sayfasındaki API parolası." },
    ],
    testable: true,
    verifyOnSave: true,
    setup: {
      links: [
        { label: "Hesap aç", href: "https://app.dataforseo.com/register" },
        { label: "API Access sayfası", href: "https://app.dataforseo.com/api-access" },
        { label: "Fiyatlar", href: "https://dataforseo.com/pricing" },
      ],
      steps: [
        "DataForSEO'da şirket e-postanızla hesap açın ve e-postanızı doğrulayın.",
        "Bakiye yükleyin (Payments › Add funds). Kullandıkça öde modelidir; aylık abonelik yoktur. Önerilen başlangıç 50 USD.",
        "API Access sayfasındaki API login (genelde e-posta) ve API password değerlerini kopyalayın. API parolası hesap parolanızdan farklıdır.",
        "İki değeri aşağıya yapıştırıp Kaydet'e basın. Panel bağlantıyı hemen doğrular ve bakiyeyi okur.",
        "Doğrulama başarılıysa sıralama, AI görünürlüğü, backlink ve kelime fırsatı işleri kendi takvimlerinde otomatik çalışmaya başlar. Bakiye eşiğin altına düşerse ücretli işler kendiliğinden durur.",
      ],
    },
  },
  {
    kind: "BING",
    label: "Bing Webmaster Tools",
    provider: "Microsoft",
    description: "Bing organik verisi ve site durumu. AI Performance raporu API'de olmadığından CSV ile içe aktarılır.",
    phase: "3",
    paid: false,
    method: "secret",
    fields: [{ name: "apiKey", label: "API anahtarı", type: "password", help: "Bing Webmaster Tools › Ayarlar › API Erişimi." }],
    testable: true,
  },
  {
    kind: "OPENAI",
    label: "OpenAI",
    provider: "OpenAI",
    description: "AI görünürlüğü test sorularını sitenin kategorileri, takip edilen kelimeler, Search Console sorguları ve rakiplere bakarak önerir. Öneriler siz onaylamadan test setine girmez. Ölçümün kendisi DataForSEO ile yapılır.",
    phase: "4",
    paid: true,
    method: "secret",
    fields: [{ name: "apiKey", label: "API anahtarı", type: "password", help: "platform.openai.com › API keys (sk-… ile başlar). Yalnız bu panel için ayrı bir anahtar açmanız önerilir." }],
    testable: true,
    verifyOnSave: true,
    setup: {
      links: [
        { label: "API anahtarı oluştur", href: "https://platform.openai.com/api-keys" },
        { label: "Kredi / fatura", href: "https://platform.openai.com/settings/organization/billing/overview" },
        { label: "Model fiyatları", href: "https://platform.openai.com/docs/pricing" },
      ],
      steps: [
        "platform.openai.com'da oturum açın; Billing sayfasından az miktarda kredi yükleyin (bir soru üretimi birkaç sent tutar).",
        "API keys › Create new secret key ile bu panel için ayrı bir anahtar oluşturun ve kopyalayın.",
        "Anahtarı aşağıya yapıştırıp Kaydet'e basın; panel anahtarı ve seçili modeli hemen doğrular.",
        "AI Görünürlüğü › Sorular sayfasındaki \"AI ile soru öner\" kartından aday üretin, beğendiklerinizi listeye ekleyin.",
      ],
    },
  },
  {
    kind: "SMTP",
    label: "E-posta (SMTP)",
    provider: "Sunucu",
    description: "Haftalık/aylık raporlar, kritik uyarılar, davet ve şifre sıfırlama e-postaları.",
    phase: "1b",
    paid: false,
    method: "env",
    fields: [],
    testable: false,
  },
];

export const integrationDef = (kind: IntegrationKind) => INTEGRATIONS.find((i) => i.kind === kind)!;

export const secretKey = (kind: IntegrationKind, field: string) => `${kind.toLowerCase()}.${field}`;

export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  NOT_CONFIGURED: "Bağlanmadı",
  CONFIGURED: "Yapılandırıldı",
  OK: "Çalışıyor",
  ERROR: "Hata",
  PAUSED: "Duraklatıldı",
};
