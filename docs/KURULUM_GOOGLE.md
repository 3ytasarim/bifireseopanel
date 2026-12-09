# Google bağlantı kurulumu (Search Console, GA4, PageSpeed)

Panel Google'a tek bir **hizmet hesabı** ile bağlanır. Kullanıcı girişi (OAuth) yoktur, token süresi dolmaz ve kimsenin Google şifresi panele girmez. PageSpeed için ayrıca ücretsiz bir **API anahtarı** gerekir.

Toplam süre: yaklaşık 15 dakika. Ücret: yok (Google Cloud'da faturalandırma açmak gerekmez).

---

## 1. Google Cloud projesi

1. https://console.cloud.google.com adresine şirketin Google hesabıyla girin.
2. Üstteki proje seçiciden **Yeni proje** oluşturun. Ad önerisi: `bifire-seo-geo`.
3. Proje seçili olsun; sonraki adımlar bu projede yapılır.

## 2. API'leri açın

**API ve Hizmetler › Kitaplık** bölümünde aşağıdaki dört API'yi aratıp **Etkinleştir**'e basın:

| API | Ne için |
|---|---|
| Google Search Console API | Tıklama, gösterim, sorgular, URL Denetimi (indeks durumu) |
| Google Analytics Data API | GA4 organik oturum ve dönüşümler |
| Google Analytics Admin API | GA4 temel etkinlik (dönüşüm) listesi, bağlantı testi |
| PageSpeed Insights API | Haftalık mobil/masaüstü ölçüm |

## 3. Hizmet hesabı ve JSON anahtarı

1. **IAM ve Yönetici › Hizmet hesapları › Hizmet hesabı oluştur**.
2. Ad: `seo-panel`. Rol atamanız **gerekmez** (Google Cloud rolü yok; yetki Search Console ve GA4'te verilir). **Bitti**.
3. Oluşan hesaba tıklayın › **Anahtarlar › Anahtar ekle › Yeni anahtar oluştur › JSON**. Bir `.json` dosyası iner.
4. Bu dosya bir şifre gibidir: e-postayla göndermeyin, ortak klasöre koymayın. Panele yükledikten sonra bilgisayardan silin.

> Kuruluş politikası "hizmet hesabı anahtarı oluşturma"yı engelliyorsa (`iam.disableServiceAccountKeyCreation`), Google Workspace yöneticisinin bu proje için istisna tanıması gerekir.

Hizmet hesabının e-postası şu biçimdedir: `seo-panel@<proje-kimliği>.iam.gserviceaccount.com`. Sonraki iki adımda bu e-posta kullanılır.

## 4. Search Console'a ekleyin

1. https://search.google.com/search-console › `bifiresomine.com` mülkü.
2. **Ayarlar › Kullanıcılar ve izinler › Kullanıcı ekle**.
3. E-posta: hizmet hesabının e-postası. İzin: **Tam**. (URL Denetimi API'si için "Sınırlı" yetmez.)
4. Mülk adını not edin:
   - Alan adı mülkü ise: `sc-domain:bifiresomine.com`
   - URL ön eki mülkü ise: `https://www.bifiresomine.com/` (sonunda `/` ile)

## 5. GA4'e ekleyin

1. https://analytics.google.com › **Yönetici** (sol altta dişli) › doğru mülk seçili.
2. **Mülk erişim yönetimi › + › Kullanıcı ekle**. E-posta: hizmet hesabı. Rol: **Görüntüleyici**. "Yeni kullanıcılara e-posta ile bildir" kutusunu kaldırın.
3. **Mülk ayrıntıları**'ndaki **Mülk kimliği**'ni not edin: yalnız rakamlardan oluşur (ör. `412345678`). `G-` ile başlayan ölçüm kimliği **değildir**.
4. Dönüşüm sayımı için WhatsApp tıklaması, telefon tıklaması ve form gönderimi GA4'te **Temel etkinlik** olarak işaretli olmalıdır (**Yönetici › Etkinlikler**). İşaretli değilse panelde "Dönüşüm" 0 görünür.

## 6. PageSpeed API anahtarı

1. Google Cloud › **API ve Hizmetler › Kimlik bilgileri › Kimlik bilgisi oluştur › API anahtarı**.
2. Oluşan anahtarı **Düzenle**: **API kısıtlamaları › Anahtarı kısıtla › PageSpeed Insights API**. Uygulama kısıtlaması: Yok (istekler panel sunucusundan gider). Kaydedin.
3. Anahtarsız çalıştırma denenmez: Google'ın anahtarsız ortak kotası sürekli dolu olduğu için panel anahtar olmadan PageSpeed ölçümü yapmaz.

## 7. Panelde

**Ayarlar › Entegrasyonlar** (yalnız yönetici):

1. **Google Search Console** kartı
   - **Hizmet hesabı anahtarı**: JSON dosyasını seçin (ya da içeriğini kutuya yapıştırın) › Kaydet. Anahtar sunucuda şifreli saklanır, bir daha gösterilmez; kartta yalnız hizmet hesabının e-postası görünür.
   - **Mülk**: 4. adımdaki değer › Kaydet.
   - **Bağlantıyı test et**: hizmet hesabının gördüğü mülkler listelenir; mülk listede yoksa 4. adımı kontrol edin.
   - **Şimdi senkronla**: ilk senkronda son **16 ay** çekilir (birkaç dakika sürer), ardından URL Denetimi başlar.
2. **Google Analytics 4** kartı: mülk kimliği › Kaydet › Bağlantıyı test et › Şimdi senkronla (ilk seferde 16 ay).
3. **PageSpeed Insights** kartı: API anahtarı › Kaydet › Deneme ölçümü (ana sayfa mobil ölçülür, ~30 sn).

## Zamanlama (otomatik)

| İş | Ne zaman | Ne yapar |
|---|---|---|
| Search Console | Her gün 07:00 | Son 10 günü yeniden yazar (Google verisi 2–3 gün gecikmeli ve kesinleşmiş veri kullanılır), sorgu×sayfa haftalık |
| GA4 | Her gün 07:10 | Son 7 gün, organik arama kanalı, açılış sayfasına göre |
| URL Denetimi | Her gün 07:30 | ~120 sayfa; önce hiç denetlenmemiş ve yeni yayınlananlar, sonra 6 günden eski denetimler |
| PageSpeed | Pazar 05:00 | Önemli sayfalar × mobil + masaüstü |

Saatler **Ayarlar › Zamanlayıcılar**'dan değiştirilebilir. Kota aşımı ya da yetki hatasında iş durur, entegrasyon kartında hata görünür; ertesi gün kendiliğinden devam eder.

## Sorun giderme

| Belirti | Neden / çözüm |
|---|---|
| "Yetki yok" (403) | Hizmet hesabı Search Console'a **Tam** ya da GA4'e **Görüntüleyici** olarak eklenmemiş, veya mülk adı yanlış (`sc-domain:` / sondaki `/`). |
| "API etkin değil" | 2. adımdaki API'lerden biri bu Cloud projesinde açılmamış. |
| GA4 "Dönüşüm" 0 | Etkinlikler GA4'te temel etkinlik olarak işaretli değil (5.4). |
| GA4 sayıları GSC'den düşük | Normal: çerez onayı vermeyen ziyaretçiler GA4'e düşmez. Trafikte ana kaynak Search Console'dur. |
| PageSpeed "kota" | Anahtar kısıtlaması yanlış API'ye bağlı ya da günlük 25.000 istek aşıldı (pratikte olmaz). |
| Anahtarı değiştirmek | Google Cloud'da yeni JSON anahtarı oluşturun, panele yükleyin, eskisini Cloud'da silin. |
