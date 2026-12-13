# 🐉 DRAGON REALMS — EXLORD GAMES
### Tarayıcı prototipi (Three.js)

GPT ile hazırlanan Unity başlangıç paketindeki oyun fikrinin
**tarayıcıda oynanabilen ilk sürümü**. Kurulum gerektirmez, internet olmadan da çalışır.

🌐 **Hemen oyna:** https://bilaxos.github.io/dragon-realms/

---

## ▶ Nasıl çalıştırılır?

**En kolayı (Mac):** `Oyna.command` dosyasına çift tıkla. Yerel sunucu açılır ve oyun tarayıcıda başlar.
> İlk seferde macOS "bilinmeyen geliştirici" uyarısı verirse: dosyaya sağ tıkla → **Aç**.

**Terminalden:**
```bash
cd dragon-realms
npm start            # ya da: node tools/serve.mjs 8080
```
Sonra tarayıcıda **http://127.0.0.1:8080** adresini aç.

> ⚠️ `index.html` dosyasına çift tıklayarak (`file://`) açılmaz. Tarayıcılar modülleri ve JSON'u sadece bir sunucudan yükler.
> Node yoksa `python3 -m http.server 8080` da çalışır.

Önerilen: **Chrome, Safari veya Edge**, klavye + fare. Dokunmatik ekranlarda sanal joystick çıkar.

---

## 🎮 Kontroller

| Tuş | Ne yapar |
|---|---|
| **Fare** | Yön ver (oyun ekranına tıklayınca fare kilitlenir) |
| **W / S** veya **↑ / ↓** | Burnu yukarı / aşağı |
| **A / D** veya **← / →** | Sola / sağa dön (ejderha yatarak döner) |
| **Shift** | Hızlan (mavi enerji çubuğunu harcar) |
| **Space / C** | Yüksel / alçal |
| **Sol tık / F** | Ateş topu |
| **Sağ tık / Q** | Ejderhanın özel yeteneği |
| **E** | Kükre (yakındaki avcıları iter) |
| **V** | Kamera: ejderha gözü ↔ takip kamerası |
| **Esc / P** | Duraklat |

> Unity paketindeki "Ctrl = alçal" tarayıcıda **C** oldu, çünkü Ctrl+W sekmeyi kapatıyor.

## 🎯 Oyun nasıl oynanır?

1. **Uç!** → 5 diyardan birini seç: Kış Ormanı, Okyanus, Gökyüzü Adaları, Volkan, Uzay.
2. 🍉 **Ejder meyvelerini topla.** Altın çantana girer, canın da biraz dolar. ✨ Altın meyveler 5 kat değerlidir.
3. 🏹 **Avcılardan kaç ya da onları düşür.** Pervaneli avcılar ok atar. Zıpkın zeplinleri uzaktan nişan alır (namlu kırmızı parlarsa hemen yön değiştir!).
4. 🌀 8 meyve topladığında (ya da 75 saniye sonra) **kaçış kapısı** açılır. Mavi ışık sütununu takip edip halkanın içinden geç.
5. 💰 Kaçarsan çantadaki her şey + kaçış bonusu kasaya girer. Yakalanırsan çantanın yarısı kalır.
6. 🏰 **Hangar**'dan altınla yeni ejderhalar al. 486 ejderhanın her birinin rengi, kanadı, boynuzu, hızı, gücü ve yeteneği farklı.

İpuçları: Ejderhanı kendi diyarında uçurursan **+%25 altın** kazanırsın. Zor diyarlar daha çok altın verir (Uzay ×2).

---

## 🧱 Unity paketinden neler alındı, neler değişti?

| Unity (C#) | Tarayıcı sürümü |
|---|---|
| `DragonFlightController` | Aynı sabitlerle (pitch 65°/sn, yaw 55°/sn, yatış 55°, boost ×1.7, dikey kaldırma 10, göz kamerası sallanması) yeniden yazıldı. Ek olarak quaternion ile yön, fare ile yönlendirme ve takip kamerası (V) eklendi. |
| `HunterDirector` | Formüller korundu: doğma aralığı `clamp(24/√güç, 5, 24)`, en fazla `4 + güç/30` avcı. Diyar zorluğu ve zamanla artan baskı eklendi. |
| `HunterChaser` | Hız formülü korundu (`15 + √güç × 1.8`). Unity'de avcı yaklaşınca sadece uyarı sesi çalıyordu. Artık **hasar veriyor**, ok/zıpkın atıyor ve vurulunca düşüyor. 2 avcı sınıfı var. |
| `FoodPickup` / `EscapeZone` | Ödüller 15 / 50 altın taban değeriyle ejder meyvesi ve portal kapısı oldu. Ödüller ejderhanın gücüyle ölçekleniyor, yoksa 33.894 altınlık ejderhalara ulaşmak imkânsızdı. |
| `DragonProgression` | **Hata düzeltildi:** Unity'de güç, ejderhanın `power` değeri yerine **id numarasından** alınıyordu. Kayıt sistemi `PlayerPrefs` yerine `localStorage` kullanıyor. |
| `DragonShop` | **Hata düzeltildi:** Unity sadece "ileri" numaralı ejderhayı almaya izin veriyordu. Artık sahip olunanlar listesi var, istediğin ejderhaya geri dönebilirsin. |
| `DragonCatalog` + `Dragons486.json` | 486 kaydın tamamı kullanılıyor. Her ejderha **prosedürel olarak** üretiliyor: kemikli gövde, 5 kanat tipi, 9 boynuz tipi, 18 renk, pul dokusu, nadirlik efektleri (parlayan rünler, aura). Katalogdaki 9 `ability` değeri Unity'de kullanılmıyordu, burada **9 yeteneğin hepsi** oynanabilir. |
| `BiomeProfile` | 5 diyarın her biri ayrı tasarlandı: gökyüzü shader'ı (kuzey ışıkları, bulutsu, yıldızlar), arazi, su/lav/buz, bitki örtüsü, hava efektleri. |
| `AudioManager` | Ses dosyası yok: kanat, rüzgâr, kükreme, ateş, patlama, ödül sesleri ve diyara göre değişen müzik **WebAudio ile sentezleniyor**. |

## 📁 Dosya yapısı

```
index.html            oyun
css/style.css         arayüz
js/main.js            uygulama, ekran geçişleri, oyun döngüsü
js/config.js          denge ayarları (Unity sabitleri işaretli)
js/models/            ejderha + avcı modelleri, prosedürel dokular
js/world/             diyarlar, gökyüzü, arazi, dekorlar, parçacıklar
js/game/              oyuncu, avcılar, mermiler, meyve/kapı, yetenekler, efektler
js/ui/                menüler, hangar, HUD, radar, 3D vitrin
js/core/              renderer, giriş, ses, kayıt
data/Dragons486.json  orijinal katalog
vendor/three/         Three.js r187 (yerel kopya)
tools/serve.mjs       bağımlılıksız yerel sunucu
```

## 🛠 Geliştirici araçları

- `gallery.html`: ejderha model galerisi. Parametreler: `?ids=1,5,401`, `&view=3q|side|front|top|back`, `&phase=1.2`, `&hunters=1`
- `worldtest.html?biome=Volcano`: diyarı tek başına görüntüler
- `index.html?dev&coins=5000`: test için altın verir
- `index.html?dev&autostart&biome=Ocean&dragon=120&cam=tp`: menüyü atlayıp doğrudan uçar. Verilen ejderha bu kayıtta sahiplenilmiş sayılır.

Kayıt tarayıcıda tutulur. Sıfırlamak için: Ayarlar → "Tüm ilerlemeyi sıfırla".

## ✅ Test durumu

- Chromium (Chrome) ve WebKit (Safari motoru) ile otomatik test edildi: menüler, hangar/satın alma, 5 diyar, duraklat/devam, yakalanma, kaçış, tekrar uçuş. Konsolda hata yok.
- Yeni bir oyuncunun ilk uçuşu klavye otopilotuyla simüle edildi: ejderha #1 ile Kış Ormanı ~65 sn'de kaçış ve ~300 altın (ilk uçuştan sonra 2 yeni ejderha alınabiliyor).
- Retina (2× çözünürlük) ekranda ~60 FPS. FPS düşerse çözünürlük kendiliğinden azalır. Ayarlar'da kalite seçilebilir.
- 5 ardışık uçuşta bellek sızıntısı yok.
- Dokunmatik (telefon yatay) yerleşim ve joystick emülasyonla test edildi. Gerçek cihazda denenmedi.

## 🔜 Sonraki adımlar için fikirler

- Boss avcılar (Avcı Kaptanı), farklı görevler
- Ejderha koleksiyonu için "ejderha kartları", başarımlar
- Gerçek telefon/tablet testi ve dokunmatik ince ayarı
- Yeteneklere görsel yükseltmeler, ejderhalar için özel sesler
