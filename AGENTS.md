# Proje Agent Kuralları

Bu proje büyük ve olgun bir Python + JavaScript kod tabanıdır. Bağlamı verimli kullanmak için aşağıdaki MCP araçlarını öncelikli olarak kullan:

## 1. Kod Anlama ve Etki Analizi (`codebase-memory-mcp`)
- Büyük/çok dosyalı değişikliklerden önce tüm dosyaları tek tek okumak yerine `codebase-memory-mcp` (`search_graph`, `trace_path`, `get_code_snippet`, `detect_changes`) ile sembolleri, çağrı zincirlerini ve etkilenecek noktaları kontrol et.
- Proje indeksi eksik veya güncel değilse önce `index_repository` (`persistence: true`) çalıştır.

## 2. Kalıcı Proje Hafızası (`mcp-memory-service`)
- Yeni bir görev başlangıcında ilgili mimari kararları ve geçmiş bağlamı `mcp-memory-service` (`memory_search` / `memory_explore`) üzerinden kontrol et.
- Önemli bir mimari karar alındığında, kalıcı bir kural belirlendiğinde veya karmaşık bir hata çözüldüğünde özeti `mcp-memory-service` (`memory_store`) ile kaydet.

## 3. Veritabanı, Güncel Dokümantasyon, Güvenlik ve Hata Ayıklama
- **Veritabanı (`sqlite-kutuphane`):** `veriler/kutuphane.db` şema, tablo, FTS5 ve veri incelemelerinde `sqlite-kutuphane` MCP araçlarını kullan.
- **Kütüphane Dokümantasyonu (`context7`):** Harici kütüphanelerde (`fastapi`, `google-genai`, `aiosqlite`, `telethon`, `pdf.js` vb.) güncel sürüm API ve örnekleri için `context7` kullan.
- **Güvenlik Taraması (`semgrep-mcp`):** Güvenlik hassasiyeti taşıyan değişikliklerden sonra `semgrep-mcp` ile statik güvenlik taraması çalıştır.
- **Çalışma Zamanı Hata Ayıklama (`mcp-pdb`):** Karmaşık Python runtime hatalarında print eklemek yerine `mcp-pdb` ile adım adım incele.
- **Otomatik Kalite Kapısı (`.agents/hooks.json`):** Değiştirilen `.py` dosyaları tur sonunda otomatik olarak `ruff check` kontrolünden geçer.
