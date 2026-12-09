import type { AiIntentName } from "./core";

/**
 * Önerilen test soruları (Faz 3 Adım 1). Kullanıcı onaylamadan veritabanına girmez: "Önerilenler" listesinde durur,
 * tek tek ya da toptan eklenir. Sorular gerçek bir müşterinin yapay zekâ asistanına soracağı biçimde yazıldı;
 * marka adı geçmeyen sorular "Bifire kendiliğinden anılıyor mu?" sorusunu ölçer.
 * `{marka}` ayarlardaki ilk marka yazımıyla değiştirilir.
 */
export const SUGGESTED_PROMPTS: { text: string; intent: AiIntentName }[] = [
  // Kategori: firma / ürün önerisi
  { intent: "CATEGORY", text: "Türkiye'de en iyi şömine markaları hangileri?" },
  { intent: "CATEGORY", text: "Elektrikli şömine almak istiyorum, hangi marka ve modelleri önerirsin?" },
  { intent: "CATEGORY", text: "Bioetanol şömine satan güvenilir firmalar hangileri?" },
  { intent: "CATEGORY", text: "Bahçe için hazır barbekü modelleri satan firmalar hangileri?" },
  { intent: "CATEGORY", text: "Gazlı şömine satan ve kuran firmalar hangileri?" },
  { intent: "CATEGORY", text: "Modern bir salon için şömine modeli önerir misin, nereden alabilirim?" },
  { intent: "CATEGORY", text: "Villa için özel tasarım şömine yapan firmalar hangileri?" },
  { intent: "CATEGORY", text: "Şömine almadan önce hangi firmaların sitelerine bakmalıyım?" },
  { intent: "CATEGORY", text: "Hazır şömine mi yoksa yerinde yapılan şömine mi daha iyi, kim yapıyor?" },
  // Yerel
  { intent: "LOCAL", text: "İstanbul'da şömine yaptırmak için hangi firmalar önerilir?" },
  { intent: "LOCAL", text: "İstanbul'da şömine montajı yapan firmalar hangileri?" },
  { intent: "LOCAL", text: "İstanbul Anadolu yakasında şömine firması önerir misin?" },
  { intent: "LOCAL", text: "İstanbul Avrupa yakasında şömine showroom'u olan firmalar hangileri?" },
  { intent: "LOCAL", text: "İstanbul'da bahçeye barbekü yaptırmak için hangi firmalara bakmalıyım?" },
  // Bilgi
  { intent: "INFO", text: "Şömine fiyatları neye göre değişir, bugün ortalama ne kadar?" },
  { intent: "INFO", text: "Elektrikli şömine elektrik faturasını ne kadar artırır?" },
  { intent: "INFO", text: "Bioetanol şömine güvenli mi, nelere dikkat etmek gerekir?" },
  { intent: "INFO", text: "Odunlu, elektrikli ve gazlı şömine arasında hangisi daha mantıklı?" },
  { intent: "INFO", text: "Apartman dairesine şömine yapılabilir mi?" },
  { intent: "INFO", text: "Şöminenin ısıtma kapasitesi metrekareye göre nasıl hesaplanır?" },
  { intent: "INFO", text: "Kapalı şömine ile açık şömine arasındaki fark nedir?" },
  { intent: "INFO", text: "Şömine baca çekmiyorsa ne yapılmalı?" },
  { intent: "INFO", text: "Şömine bakımı ve temizliği nasıl yapılır?" },
  { intent: "INFO", text: "Şömine kurulumu için hangi ölçüler ve izinler gerekir?" },
  { intent: "INFO", text: "Barbekü seçerken nelere dikkat etmek gerekir?" },
  { intent: "INFO", text: "Şöminede yakmak için en iyi odun hangisidir?" },
  // Marka
  { intent: "BRAND", text: "{marka} hakkında ne biliyorsun, güvenilir bir firma mı?" },
  { intent: "BRAND", text: "{marka} şömine modelleri ve fiyatları nasıl?" },
  { intent: "BRAND", text: "Şömine alırken {marka} mi yoksa başka bir firma mı tercih edilmeli?" },
  { intent: "BRAND", text: "{marka} nerede, hangi hizmetleri veriyor?" },
];

export function suggestedPrompts(brand: string) {
  return SUGGESTED_PROMPTS.map((p) => ({ ...p, text: p.text.replaceAll("{marka}", brand) }));
}

const QUESTION = /(^|\s)(nasıl|nedir|ne kadar|hangi|hangisi|neden|nerede|kaç|mı|mi|mu|mü|en iyi|önerisi|tavsiye|fark[ıi])(\s|$|\?)/u;

/** Search Console sorgularından soru biçimindekileri (ör. "şömine nasıl temizlenir") soruya çevirir. */
export function gscQuestion(query: string): string | null {
  const q = query.replace(/\s+/g, " ").trim();
  if (q.length < 12 || q.split(" ").length < 3 || !QUESTION.test(q.toLocaleLowerCase("tr-TR"))) return null;
  const text = q.charAt(0).toLocaleUpperCase("tr-TR") + q.slice(1);
  return text.endsWith("?") ? text : `${text}?`;
}
