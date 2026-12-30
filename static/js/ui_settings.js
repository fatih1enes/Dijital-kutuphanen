/* ═══════════ ui_settings.js — Ayarlar penceresi: her değişiklik olduğu anda kaydedilir ═══════════ */

const DEFAULT_CASCADE_MODELS = [
  'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'
];
const AI_MODEL_KEYS = { gemini: 'gemini_model', ollama: 'ollama_model', lmstudio: 'lmstudio_model' };
const LOCAL_AI_URLS = { ollama: 'http://localhost:11434/v1', lmstudio: 'http://localhost:1234/v1' };

// Alan → sunucudaki ayar. Hepsi aynı yoldan yüklenir, denetlenir ve kaydedilir.
const SETTING_FIELDS = {
  'set-ai-max-chars': { key: 'ai_max_chars', type: 'number' },
  'set-pages': { key: 'max_pages', type: 'number' },
  'set-vision-pages': { key: 'vision_pages', type: 'number' },
  'set-vision-dim': { key: 'vision_max_image_dim', type: 'number' },
  'set-vision-quality': { key: 'vision_jpeg_quality', type: 'number' },
  'set-ocr-pages': { key: 'ocr_pages', type: 'number' },
  'set-tesseract-cmd': { key: 'tesseract_cmd', type: 'text' },
  'set-gemini-cascade-mode': { key: 'gemini_cascade_mode', type: 'switch' },
  'set-watchfolder-enabled': { key: 'watchfolder_enabled', type: 'switch' },
  'set-watchfolder-path': { key: 'watchfolder_path', type: 'text' }
};

const settingEl = (id) => document.getElementById(id);
const currentProvider = () => document.querySelector('input[name="ai-provider"]:checked')?.value || 'gemini';

// ─── KAYDETME ────────────────────────────────────────────────────────────────
let settingsSaveChain = Promise.resolve();
let settingsSavedTimer = null;

function showSaveState(text, isError = false) {
  const el = settingEl('settings-saved');
  if (!el) return;
  clearTimeout(settingsSavedTimer);
  el.textContent = text;
  el.classList.toggle('is-error', isError);
  el.classList.add('visible');
  if (!isError && text === 'Kaydedildi') settingsSavedTimer = setTimeout(() => el.classList.remove('visible'), 2200);
}

function showFieldNote(id, text, isError = false) {
  const el = settingEl(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('field-error', isError);
}

// Değişiklikler sırayla gider: hızlı iki tıklamada eskisi yenisini ezmez
function saveSetting(patch) {
  const run = async () => {
    const slow = setTimeout(() => showSaveState('Kaydediliyor…'), 250);
    try {
      const res = await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const data = await res?.json().catch(() => ({}));
      if (!res?.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Bu değer kabul edilmedi.');
      const kept = Object.entries(patch).filter(([key]) => key !== 'ai_api_key' && key !== 'access_password');
      window.appSettings = { ...window.appSettings, ...Object.fromEntries(kept) };
      clearTimeout(slow);
      showSaveState('Kaydedildi');
      return { ok: true, data };
    } catch (err) {
      clearTimeout(slow);
      console.warn('Ayar kaydedilemedi:', err);
      const message = err instanceof TypeError || err?.name === 'AbortError' ? 'Uygulamaya ulaşılamıyor.' : err.message;
      showSaveState('Kaydedilemedi', true);
      return { ok: false, message };
    }
  };
  settingsSaveChain = settingsSaveChain.then(run, run);
  return settingsSaveChain;
}

async function commitSetting(id) {
  const el = settingEl(id);
  const field = SETTING_FIELDS[id];
  if (!el || !field) return;
  const saved = window.appSettings?.[field.key];
  let value;
  if (field.type === 'switch') {
    value = el.checked;
  } else if (field.type === 'number') {
    const typed = Number.parseInt(el.value, 10);
    value = Number.isNaN(typed) ? saved : Math.min(Number(el.max), Math.max(Number(el.min), typed));
    el.value = value;
  } else {
    value = el.value.trim().replace(/^"(.*)"$/, '$1'); // Dosya Gezgini yolu tırnak içinde kopyalar
    el.value = value;
  }
  if (id === 'set-gemini-cascade-mode') syncAIFields();
  if (id === 'set-watchfolder-enabled') syncWatchfolder();
  if (value === saved) return;

  const result = await saveSetting({ [field.key]: value });
  if (!result.ok) {
    if (field.type === 'switch') {
      el.checked = Boolean(saved);
      syncAIFields();
    }
    const note = { 'set-watchfolder-path': 'set-watchfolder-path-hint', 'set-tesseract-cmd': 'set-tesseract-hint' }[id];
    if (note) showFieldNote(note, result.message, true);
    else showToast(`Ayar kaydedilemedi. ${result.message}`, 'error', 6000);
    return;
  }
  if ('watchfolder_exists' in result.data) window.appSettings.watchfolder_exists = result.data.watchfolder_exists;
  if ('tesseract_found' in result.data) window.appSettings.tesseract_found = result.data.tesseract_found;
  if (id.startsWith('set-watchfolder')) syncWatchfolder();
  if (id === 'set-tesseract-cmd') syncTesseract();
}

// ─── YAPAY ZEKÂ ──────────────────────────────────────────────────────────────
function syncAIFields() {
  const provider = currentProvider();
  const isGemini = provider === 'gemini';
  const cascade = isGemini && Boolean(settingEl('set-gemini-cascade-mode')?.checked);
  const show = {
    'ai-cloud-inputs': isGemini,
    'ai-url-container': !isGemini,
    'ai-model-container': !cascade,
    'ai-cascade-container': isGemini,
    'cascade-slots-list': cascade
  };
  for (const [id, visible] of Object.entries(show)) {
    const el = settingEl(id);
    if (el) el.hidden = !visible;
  }
}

function fillProviderFields() {
  const settings = window.appSettings || {};
  const provider = currentProvider();
  const model = settingEl('set-ai-model-name');
  model.value = settings[AI_MODEL_KEYS[provider]] || '';
  model.placeholder = provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'Yüklü modellerden biri';
  showFieldNote('set-ai-model-hint', provider === 'gemini' ? 'Boş bırakırsan gemini-3.5-flash-lite kullanılır.' : '');
  const url = settingEl('set-ai-base-url');
  url.value = provider === settings.ai_provider ? settings.ai_base_url || '' : '';
  url.placeholder = LOCAL_AI_URLS[provider] || '';
  settingEl('ai-model-list').innerHTML = '';
  showTestResult('Yukarıdakilerin çalışıp çalışmadığını dene.');
  syncAIFields();
}

function syncApiKey() {
  const settings = window.appSettings || {};
  const hasKey = Boolean(settings.has_gemini_key || settings.has_ai_api_key);
  const input = settingEl('set-api-key');
  input.value = '';
  input.placeholder = hasKey ? '••••••••••••••••' : 'Anahtarı buraya yapıştır';
  showFieldNote('set-api-key-hint', hasKey ? 'Anahtarın kayıtlı. Değiştirmek için yenisini yapıştır.' : 'Google AI Studio’dan (aistudio.google.com) ücretsiz alabilirsin.');
  settingEl('btn-remove-api-key').hidden = !hasKey;
}

async function commitApiKey() {
  const input = settingEl('set-api-key');
  const key = input.value.trim();
  if (!key || key.includes('•')) return;
  const result = await saveSetting({ ai_api_key: key });
  if (!result.ok) {
    showFieldNote('set-api-key-hint', result.message, true);
    return;
  }
  Object.assign(window.appSettings, { has_gemini_key: true, has_ai_api_key: true });
  syncApiKey();
  void testAIConnection();
}

async function removeApiKey() {
  const ok = await window.showAppConfirm('Yeni bir anahtar girene kadar özet çıkmaz ve sorularına yanıt gelmez.', 'Anahtar silinsin mi?', 'Sil', true);
  if (!ok) return;
  const result = await saveSetting({ ai_api_key: '__REMOVE__' });
  if (!result.ok) return;
  await refreshSettings();
  syncApiKey();
  showTestResult('Yukarıdakilerin çalışıp çalışmadığını dene.');
}
window.removeApiKey = removeApiKey;

async function chooseProvider() {
  const provider = currentProvider();
  fillProviderFields();
  // Kayıtlı adres önceki programındır; yenisi kendi adresiyle başlar
  const result = await saveSetting({ ai_provider: provider, ai_base_url: '' });
  if (result.ok && provider !== 'gemini') void testAIConnection();
}

async function commitModelName() {
  const provider = currentProvider();
  const value = settingEl('set-ai-model-name').value.trim();
  const key = AI_MODEL_KEYS[provider];
  if (value === (window.appSettings?.[key] || '')) return;
  await saveSetting({ [key]: value });
}

async function commitBaseUrl() {
  const value = settingEl('set-ai-base-url').value.trim();
  if (value === (window.appSettings?.ai_base_url || '')) return;
  if (value && !/^https?:\/\//.test(value)) {
    showTestResult('Adres http:// ile başlamalı.', false);
    return;
  }
  const result = await saveSetting({ ai_base_url: value });
  if (result.ok) void testAIConnection();
}

function showTestResult(text, ok = null) {
  const el = settingEl('ai-test-result');
  if (!el) return;
  el.textContent = text;
  el.className = ok === null ? '' : (ok ? 'is-ok' : 'field-error');
}

let aiTestToken = 0;
async function testAIConnection() {
  const token = ++aiTestToken;
  const btn = settingEl('btn-test-ai');
  btn.disabled = true;
  showTestResult('Deneniyor…');
  let data = null;
  try {
    await settingsSaveChain;
    const cascade = currentProvider() === 'gemini' && settingEl('set-gemini-cascade-mode').checked;
    const model = cascade ? cascadeModels()[0] : settingEl('set-ai-model-name').value.trim();
    const res = await apiFetch('/api/settings/test-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ai_provider: currentProvider(), ai_base_url: settingEl('set-ai-base-url').value.trim(), model })
    });
    if (res?.ok) data = await res.json();
  } catch (err) {
    console.warn('Bağlantı denenemedi:', err);
  }
  if (token !== aiTestToken) return;
  btn.disabled = false;
  if (!data) {
    showTestResult('Denenemedi. Uygulamanın bilgisayarda açık olduğundan emin ol.', false);
    return;
  }
  showTestResult(data.message, data.ok);
  const list = settingEl('ai-model-list');
  list.innerHTML = (data.models || []).map(m => `<option value="${esc(m)}"></option>`).join('');
  const model = settingEl('set-ai-model-name');
  // Model seçilmemişse yüklü olanlardan ilki yazılır
  if (data.ok && data.models?.length && !model.value.trim()) {
    model.value = data.models[0];
    await commitModelName();
    showTestResult(`${data.message} Model: ${data.models[0]}`, true);
  }
}
window.testAIConnection = testAIConnection;

function cascadeModels() {
  const typed = [...document.querySelectorAll('#cascade-models input')].map(el => el.value.trim()).filter(Boolean);
  return typed.length ? typed : [...DEFAULT_CASCADE_MODELS];
}

function fillCascadeModels(models) {
  const list = Array.isArray(models) && models.length ? models : DEFAULT_CASCADE_MODELS;
  settingEl('cascade-models').innerHTML = Array.from({ length: 5 }, (_, i) =>
    `<li><input type="text" id="cascade-model-${i}" value="${esc(list[i] || '')}" aria-label="${i + 1}. model" autocomplete="off" spellcheck="false"></li>`).join('');
}

function commitCascadeModels() {
  const models = cascadeModels();
  if (JSON.stringify(models) === JSON.stringify(window.appSettings?.gemini_cascade_models)) return;
  void saveSetting({ gemini_cascade_models: models });
}

function resetCascadeModelsToDefault() {
  fillCascadeModels(DEFAULT_CASCADE_MODELS);
  commitCascadeModels();
}
window.resetCascadeModelsToDefault = resetCascadeModelsToDefault;

function showMaxChars() {
  const range = settingEl('set-ai-max-chars');
  settingEl('ai-max-chars-val').textContent = Number(range.value).toLocaleString('tr-TR');
  range.style.setProperty('--dolu', `${((range.value - range.min) / (range.max - range.min)) * 100}%`);
}

// ─── KİTAP EKLEME ────────────────────────────────────────────────────────────
function syncWatchfolder() {
  const on = settingEl('set-watchfolder-enabled').checked;
  const path = settingEl('set-watchfolder-path').value.trim();
  const missing = path && window.appSettings?.watchfolder_exists === false;
  let note = 'Dosya Gezgini’nde klasörü aç, adres çubuğundaki yolu kopyalayıp buraya yapıştır.';
  if (missing) note = 'Bu bilgisayarda böyle bir klasör yok. Yolu kontrol et.';
  else if (on && !path) note = 'İzlemenin başlaması için klasörün yolunu yapıştır.';
  else if (on) note = 'Bu klasör izleniyor.';
  showFieldNote('set-watchfolder-path-hint', note, Boolean(missing || (on && !path)));
}

function syncTesseract() {
  const found = window.appSettings?.tesseract_found;
  const pill = settingEl('tesseract-pill');
  pill.hidden = false;
  pill.textContent = found ? 'Kurulu' : 'Kurulu değil';
  pill.classList.toggle('pill--ok', Boolean(found));
  showFieldNote('tesseract-status', found
    ? 'Sayfaları fotoğraf olan kitapların yazısını bu program okur.'
    : 'Sayfaları fotoğraf olan kitaplarda arama yapabilmek için bu ücretsiz programı kurman gerekir.');
  const typed = settingEl('set-tesseract-cmd').value.trim();
  let hint = found ? `Kullanılan: ${found}` : 'Boş bırakırsan kendisi arar.';
  if (typed && !found) hint = 'Bu yolda Tesseract bulunamadı. Yolu kontrol et ya da boş bırak.';
  showFieldNote('set-tesseract-hint', hint, Boolean(typed && !found));
}

async function syncLibrary() {
  const btn = settingEl('btn-sync');
  const say = (text, bad = false) => showFieldNote('sync-result', text, bad);
  if (btn) btn.disabled = true;
  say('Taranıyor…');
  try {
    await settingsSaveChain;
    const res = await apiFetch('/api/books/sync', { method: 'POST' });
    if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
    const count = (await res.json()).enqueued_count || 0;
    say(count ? `${count} yeni kitap bulundu, ekleniyor. İlerlemeyi Etkinlik’ten izleyebilirsin.` : 'Yeni kitap yok. Hepsi zaten kitaplığında.');
    if (count) void fetchTasksFromAPI?.();
    await loadBooksFromAPI();
  } catch (err) {
    console.error('Klasörler taranamadı:', err);
    say('Taranamadı. Nedeni “Yedek ve bakım” altındaki işlem kayıtlarında yazar.', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.syncLibrary = syncLibrary;

// ─── YEDEK ───────────────────────────────────────────────────────────────────
// Önce sunucuda hazırlanır, sonra iner; sorun çıkarsa sayfadan ayrılmadan söylenir
async function exportFullLibraryZip() {
  const btn = settingEl('btn-backup');
  const say = (text, bad = false) => showFieldNote('backup-result', text, bad);
  if (btn) btn.disabled = true;
  say('Hazırlanıyor… Kitaplığın büyükse birkaç dakika sürebilir, bu sırada okumaya devam edebilirsin.');
  try {
    const res = await apiFetch('/api/database/export-full-zip', { method: 'POST', timeout: 0 });
    if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
    const { id, filename, size } = await res.json();
    const link = document.createElement('a');
    link.href = `/api/database/export-full-zip?id=${encodeURIComponent(id)}`;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    const mb = size / 1048576;
    const text = `Yedek hazır, iniyor (${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} MB).`;
    say(text);
    showToast(text, 'success');
  } catch (err) {
    console.error('Yedek hazırlanamadı:', err);
    say('Yedek hazırlanamadı. Diskte yer kaldığından emin olup yeniden dene.', true);
    showToast('Yedek hazırlanamadı.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.exportFullLibraryZip = exportFullLibraryZip;

// ─── TELEFON VE ŞİFRE ────────────────────────────────────────────────────────
function showPasswordState(hasPassword) {
  showFieldNote('sec-pwd-status-badge', hasPassword
    ? 'Şifren kayıtlı. Telefondan girerken sorulur; değiştirmek için yenisini yaz.'
    : 'Henüz şifre yok. Telefondan girebilmek için önce bir şifre belirle.', !hasPassword);
  const input = settingEl('set-access-password');
  input.value = '';
  input.placeholder = hasPassword ? '••••••••' : 'Bir şifre yaz';
  settingEl('btn-remove-access-pwd').hidden = !hasPassword;
}

function toggleAccessPasswordVisibility() {
  const input = settingEl('set-access-password');
  const btn = settingEl('btn-toggle-pwd');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Gizle' : 'Göster';
  btn.setAttribute('aria-pressed', String(show));
}
window.toggleAccessPasswordVisibility = toggleAccessPasswordVisibility;

async function saveAccessPasswordDirect() {
  const input = settingEl('set-access-password');
  const pwd = input.value.trim();
  if (!pwd) {
    showFieldNote('sec-pwd-status-badge', 'Önce bir şifre yaz.', true);
    input.focus();
    return;
  }
  const btn = settingEl('btn-save-access-pwd');
  btn.disabled = true;
  const result = await saveSetting({ access_password: pwd });
  btn.disabled = false;
  if (result.ok) showPasswordState(true);
  else showFieldNote('sec-pwd-status-badge', `Şifre kaydedilemedi. ${result.message}`, true);
}
window.saveAccessPasswordDirect = saveAccessPasswordDirect;

async function removeAccessPassword() {
  const ok = await window.showAppConfirm('Şifre olmadan telefondan ve başka cihazlardan girilemez.', 'Şifre kaldırılsın mı?', 'Kaldır', true);
  if (!ok) return;
  const result = await saveSetting({ access_password: '__REMOVE__' });
  if (result.ok) showPasswordState(false);
}
window.removeAccessPassword = removeAccessPassword;

// Adres http ile açıldığında tarayıcı panoyu kapatır; o zaman eski yol kullanılır
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;';
    (document.querySelector('.modal-overlay.open') || document.body).append(area);
    const focused = document.activeElement;
    area.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch { /* tarayıcı izin vermedi */ }
    area.remove();
    focused?.focus?.({ preventScroll: true });
    return done;
  }
}
window.copyText = copyText;

async function copyAddress(id) {
  const url = settingEl(id)?.textContent.trim();
  if (!url) return;
  if (await copyText(url)) showToast('Adres kopyalandı.', 'success');
  else showToast(`Kopyalanamadı. Adres: ${url}`, 'info', 8000);
}
window.copyPhoneConnectionUrl = () => copyAddress('phone-connection-url-display');
window.copyOpdsConnectionUrl = () => copyAddress('opds-connection-url-display');

// ─── GÖRÜNÜM ─────────────────────────────────────────────────────────────────
function setCoverSize(size) {
  document.documentElement.dataset.kapak = size;
  try { localStorage.setItem('kapak_boyu', size); } catch { /* depolama kapalı */ }
  syncCoverSize();
}
window.setCoverSize = setCoverSize;

function syncCoverSize() {
  const size = document.documentElement.dataset.kapak || 'orta';
  document.querySelectorAll('[data-cover-size]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.coverSize === size)));
}

// ─── DOLDURMA ────────────────────────────────────────────────────────────────
async function refreshSettings() {
  const res = await apiFetch('/api/settings');
  if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
  window.appSettings = await res.json();
  // Kitap doğrudan bağlantıyla açıldıysa sohbet, ayarlar gelmeden çizilmiştir
  const messages = document.getElementById('workspace-chat-messages');
  if (messages?.querySelector('.ask-intro')) renderAskIntro(messages);
}

// Anahtar artık yalnız sunucuda durur; tarayıcıda kalmış eski kopyalar silinir
function dropOldLocalSettings() {
  try {
    ['ai_api_key', 'ai_provider', 'ai_base_url', 'gemini_model', 'ollama_model', 'lmstudio_model', 'gemini_cascade_mode',
      'gemini_cascade_models', 'vision_pages', 'vision_max_image_dim', 'vision_jpeg_quality'].forEach(key => localStorage.removeItem(key));
  } catch { /* depolama kapalı */ }
}

async function loadSettings() {
  try {
    await refreshSettings();
    // Eski sürüm anahtarı yalnız tarayıcıda bırakmış olabilir; silmeden önce sunucuya taşınır
    const oldKey = _safeLsGet('ai_api_key') || '';
    if (oldKey && !oldKey.includes('•') && !window.appSettings.has_ai_api_key) {
      if (!(await saveSetting({ ai_api_key: oldKey })).ok) return;
      await refreshSettings();
    }
    dropOldLocalSettings();
  } catch (err) {
    console.error('Ayarlar alınamadı:', err);
  }
}

function fillSettings() {
  const settings = window.appSettings || {};
  for (const [id, field] of Object.entries(SETTING_FIELDS)) {
    const el = settingEl(id);
    if (!el) continue;
    if (field.type === 'switch') el.checked = Boolean(settings[field.key]);
    else el.value = settings[field.key] ?? '';
  }
  document.querySelectorAll('input[name="ai-provider"]').forEach(el => { el.checked = el.value === (settings.ai_provider || 'gemini'); });
  fillCascadeModels(settings.gemini_cascade_models);
  syncApiKey();
  fillProviderFields();
  showMaxChars();
  syncWatchfolder();
  syncTesseract();
  syncCoverSize();
  const phoneUrl = settings.phone_url || `${location.protocol}//${location.host}`;
  settingEl('phone-connection-url-display').textContent = phoneUrl;
  settingEl('opds-connection-url-display').textContent = `${phoneUrl.replace(/\/$/, '')}/opds`;
  showPasswordState(Boolean(settings.has_access_password));
}

// ─── AÇ / KAPAT ──────────────────────────────────────────────────────────────
function bindSettings(modal) {
  modal._bound = true;
  modal.querySelectorAll('.stepper').forEach(box => {
    const input = box.querySelector('input');
    const name = modal.querySelector(`label[for="${input.id}"]`).textContent;
    const step = Number(box.dataset.step);
    const button = (sign, label, path) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', `${name}: ${label}`);
      btn.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
      btn.addEventListener('click', () => {
        const next = (Number.parseInt(input.value, 10) || 0) + sign * step;
        input.value = Math.min(Number(input.max), Math.max(Number(input.min), next));
        clearTimeout(box._timer);
        box._timer = setTimeout(() => commitSetting(input.id), 350);
      });
      return btn;
    };
    box.prepend(button(-1, 'azalt', 'M6 12h12'));
    box.append(button(1, 'artır', 'M12 6v12M6 12h12'));
  });

  modal.addEventListener('change', (e) => {
    const id = e.target.id;
    if (SETTING_FIELDS[id]) void commitSetting(id);
    else if (e.target.name === 'ai-provider') void chooseProvider();
    else if (id === 'set-api-key') void commitApiKey();
    else if (id === 'set-ai-model-name') void commitModelName();
    else if (id === 'set-ai-base-url') void commitBaseUrl();
    else if (id.startsWith('cascade-model-')) commitCascadeModels();
  });
  modal.addEventListener('input', (e) => { if (e.target.id === 'set-ai-max-chars') showMaxChars(); });
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input:not([type="checkbox"], [type="radio"], #set-access-password)')) e.target.blur();
  });
}

function openSettings(tab) {
  const modal = settingEl('settings-modal');
  if (!modal) return;
  if (!modal._bound) bindSettings(modal);
  switchSettingsTab(typeof tab === 'string' ? tab : 'system');
  window.syncThemeChoice?.();
  settingEl('settings-saved').classList.remove('visible');
  showFieldNote('sync-result', 'İzlenen klasöre ve arşive sonradan konan kitapları ekler.');
  fillSettings();
  openWindow('settings-modal');
  void refreshSettings().then(() => {
    // Pencere açılırken yazmaya başlanan alan ezilmesin
    if (!modal.contains(document.activeElement) || !document.activeElement.matches('input')) fillSettings();
  }).catch(err => {
    console.warn('Ayarlar alınamadı:', err);
    showSaveState('Uygulamaya ulaşılamıyor', true);
  });
}
window.openSettings = openSettings;

function switchSettingsTab(tabName) {
  const pane = settingEl(`tab-pane-${tabName}`) || settingEl('tab-pane-system');
  const name = pane.id.replace('tab-pane-', '');
  const wasOpen = pane.classList.contains('active');
  document.querySelectorAll('#settings-modal .settings-tab-btn').forEach(btn => {
    const on = btn.id === `tab-btn-${name}`;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    if (on) btn.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  document.querySelectorAll('#settings-modal .settings-tab-pane').forEach(el => el.classList.toggle('active', el === pane));
  settingEl('settings-pane-title').textContent = pane.dataset.title;
  document.querySelector('#settings-modal .settings-body').scrollTop = 0;
  if (!wasOpen && !isMotionReduced()) {
    pane.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }
}
window.switchSettingsTab = switchSettingsTab;

// Pencere kapandığında true döner; yazılmakta olan alan önce kaydedilir
function closeSettingsDirect() {
  const active = document.activeElement;
  if (active?.matches?.('#settings-modal input')) active.blur();
  return new Promise(resolve => closeModalWithAnimation('settings-modal', () => resolve(true)));
}
window.closeSettingsDirect = closeSettingsDirect;

async function closeSettingsThen(next) {
  if (await closeSettingsDirect()) next();
}
window.closeSettingsThen = closeSettingsThen;
