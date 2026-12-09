import type { IntegrationKind } from "@prisma/client";

/**
 * Henüz veri bağlanmamış modüllerin tanımı (saf). Her ekran, hangi fazda dolacağını, neleri göstereceğini ve
 * hangi kaynaklara bağlı olduğunu dürüstçe gösterir. Kaynak durumu canlı olarak Integration tablosundan okunur.
 */
export type ModuleDef = {
  slug: string;
  title: string;
  eyebrow: string;
  description: string;
  phase: string;
  sources: IntegrationKind[];
  sections: { title: string; items: string[] }[];
};

export const MODULES: Record<string, ModuleDef> = {
  raporlar: {
    slug: "raporlar",
    title: "Raporlar",
    eyebrow: "Raporlama",
    description: "Haftalık operasyon raporu, aylık strateji raporu, istendiğinde genel analiz ve kritik uyarılar. Her rapor oluşturulduğu anda dondurulur.",
    phase: "Faz 1b (haftalık) · Faz 2 (aylık) · Faz 3 (genel analiz)",
    sources: ["GSC", "GA4", "PAGESPEED", "DATAFORSEO", "SMTP"],
    sections: [
      { title: "Haftalık rapor — her pazartesi 08:00", items: ["GSC tıklama/gösterim değişimi", "Önemli sıralama hareketleri", "Yeni ve kapanan teknik sorunlar", "Yeni/kaybedilen backlink", "AI testlerinde önemli değişim", "Bakiye durumu ve önerilen 3 iş"] },
      { title: "Aylık rapor — her ayın 1'i", items: ["Aylık ve 3 aylık eğilim", "Sayfa türü katkısı (kategori / ürün / rehber / bölge)", "İçerik takviminin gerçekleşme oranı", "Rakip karşılaştırması", "GA4 dönüşümleri ve gelecek ayın öncelikleri"] },
      { title: "Genel analiz — panelden istenince", items: ["Teknik sağlık ve içerik envanteri", "Sıralama dağılımı ve kelime boşlukları", "Backlink ve AI görünürlüğü rakiplerle karşılaştırmalı", "Güçlü/zayıf yönler ve eylem listesi", "Üretmeden önce tahmini maliyet ve onay"] },
    ],
  },
  sayfalar: {
    slug: "sayfalar",
    title: "Sayfalar",
    eyebrow: "URL envanteri",
    description: "Sitedeki her URL'nin türü, yayın durumu, indeks durumu, Google performansı ve iç bağlantıları tek yerde. Planlanan içerik ile canlıda uygulanan ayrı tutulur.",
    phase: "Faz 1b",
    sources: ["SITE", "GSC", "GA4", "PAGESPEED"],
    sections: [
      { title: "Envanter", items: ["Rehber (001–131), kategori, ürün, model, hizmet bölgesi ve hizmet sayfaları", "Filtre: tür, durum, rehber no, indeks durumu", "Durum zinciri: Planlandı → Yazıldı → Yayında → İndekslendi → Trafik alıyor"] },
      { title: "İçerik takvimi", items: ["132–167 yayın planı (CSV/Excel içe aktarım)", "Hedef kelime, hedef URL, planlanan tarih", "Planlanan iç bağlantılar — canlı taramada görülünce \"uygulandı\""] },
      { title: "URL detay", items: ["GSC: tıklama, gösterim, CTR, ortalama konum, sorgular", "Teknik tarama bulguları ve Core Web Vitals", "Gelen/giden iç bağlantılar, backlink'ler", "AI yanıtlarında kaynak gösterimi ve bağlı görevler"] },
    ],
  },
  "anahtar-kelimeler": {
    slug: "anahtar-kelimeler",
    title: "Anahtar Kelimeler",
    eyebrow: "Sıralama",
    description: "Kelimeleri panelden siz girersiniz; her hafta Türkiye geneli (mobil + masaüstü) sıralaması ölçülür. GSC ortalama konumu ile SERP sırası ayrı metriklerdir.",
    phase: "Faz 1b (GSC sorguları) · Faz 2 (SERP sıralaması)",
    sources: ["GSC", "DATAFORSEO"],
    sections: [
      { title: "Kelime yönetimi", items: ["Tekli ekleme ve toplu yapıştırma", "Grup ve hedef URL atama", "Aktif / pasif", "\"Şimdi ölç\" (tahmini maliyet + onay)"] },
      { title: "Sıralama matrisi", items: ["Şimdiki / önceki sıra ve değişim", "Sıralanan Bifire URL'si (hedef URL ile eşleşiyor mu?)", "Aynı sonuçta rakiplerin sırası", "İlk 3 / 10 / 20 / 50 dağılımı"] },
      { title: "Kelime detay", items: ["SERP geçmişi", "GSC tıklama/gösterim", "Arama hacmi ve trend", "Sonuç sayfası özellikleri (harita, AI özeti, video…)"] },
    ],
  },
  "teknik-seo": {
    slug: "teknik-seo",
    title: "Teknik SEO & Görevler",
    eyebrow: "Site sağlığı",
    description: "Kendi tarayıcımızla haftalık tam tarama ve günlük kritik kontroller. Her bulgu göreve dönüşür; görev ancak yeniden ölçümle doğrulanınca kapanır.",
    phase: "Faz 1b (tarama + uyarılar) · Faz 2 (görev döngüsü)",
    sources: ["SITE", "GSC", "PAGESPEED"],
    sections: [
      { title: "Günlük kritik kontroller", items: ["Önemli URL'lerde 5xx/4xx", "Beklenmeyen noindex / canonical değişimi", "robots.txt engeli, sitemap erişimi", "SSL bitişine 14 gün kala uyarı"] },
      { title: "Haftalık tarama", items: ["Başlık, açıklama, H1, canonical", "Kırık iç bağlantılar, yönlendirme zincirleri", "Yetim sayfalar, yapılandırılmış veri", "Core Web Vitals (lab ve saha ayrı)"] },
      { title: "Görevler", items: ["Açık → Uygulandı → Doğrulandı", "Doğrulama yeniden tarama veya ilgili kaynaktan kanıtla", "Bağlı URL ve kaynak bulgu"] },
    ],
  },
  rakipler: {
    slug: "rakipler",
    title: "Rakipler & Bağlantılar",
    eyebrow: "Rekabet",
    description: "Rakip alan adlarını panelden siz girersiniz. Sıralamalar, kelime kesişimi ve backlink profilleri Bifire ile yan yana karşılaştırılır.",
    phase: "Faz 2 (sıralama karşılaştırması) · Faz 3 (backlink)",
    sources: ["DATAFORSEO"],
    sections: [
      { title: "Rakip yönetimi", items: ["Alan adı, görünen ad, aktif/pasif", "Takip edilen kelimelerde otomatik karşılaştırma"] },
      { title: "Fırsatlar", items: ["Rakiplerin sıralandığı, Bifire'ın olmadığı kelimeler", "Arama niyeti ve içerik önerisi"] },
      { title: "Backlink", items: ["Referans alan adları, yeni/kaybedilen bağlantılar", "Dofollow / nofollow, anchor dağılımı", "Rakiplerde olup Bifire'da olmayan kaynaklar"] },
    ],
  },
  "ai-gorunurlugu": {
    slug: "ai-gorunurlugu",
    title: "AI Görünürlüğü",
    eyebrow: "GEO",
    description: "Haftalık soru setiyle ChatGPT, Gemini, Claude ve Perplexity yanıtlarında Bifire'ın anılması ve kaynak gösterilmesi. Sonuçlar \"N soruluk test setinde\" olarak sunulur; tüm kullanıcılar için görünürlük oranı değildir.",
    phase: "Faz 3",
    sources: ["DATAFORSEO", "BING", "GSC"],
    sections: [
      { title: "Soru seti", items: ["Önerilen 20–30 soru + panelden kendi sorularınız", "Her sorunun kaynağı görünür (öneri / kullanıcı)", "Aktif / pasif"] },
      { title: "Sonuçlar", items: ["Model bazlı: marka anıldı mı, URL kaynak gösterildi mi", "Rakip markaların anılması", "Tam yanıt metni, model, tarih ve maliyet saklanır", "Eğilim en az 4 haftalık veriyle yorumlanır"] },
      { title: "İçe aktarımlar", items: ["Bing AI Performance (CSV)", "Search Console yapay zekâ raporu (CSV)"] },
    ],
  },
  yerel: {
    slug: "yerel",
    title: "Yerel & İtibar",
    eyebrow: "Harita ve yorumlar",
    description: "Harita aramalarında görünürlük (varsayılan merkez İstanbul, Ayarlar › Ölçüm'den değişir), rakiplerin ve Bifire'nin Google işletme profilleri ve yorumlar.",
    phase: "Faz 2 (harita sıralaması) · Faz 4 (işletme profili ve yorumlar)",
    sources: ["DATAFORSEO"],
    sections: [
      { title: "Harita sıralaması", items: ["Takip edilen yerel kelimelerde Bifire'ın harita sırası", "Aynı sonuçtaki rakip işletmeler"] },
      { title: "İşletme profili ve yorumlar", items: ["Bifire + en fazla 5 rakip: puan, yorum sayısı, kategori, fotoğraf, sahiplenme", "Bifire yorumları: yıldız süzgeci, yanıtlanmamış işareti, 1–2 yıldızda uyarı", "Sahiplenme/doğrulama API ile yapılamaz; Bifire profili açılınca bağlanır"] },
    ],
  },
};
