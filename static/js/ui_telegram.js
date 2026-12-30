/* ═══════════ ui_telegram.js — Telegram Sync & Auth UI Manager ═══════════ */

let telegramCurrentStep = 1;
let telegramStatusCache = null;

function showTelegramToast(msg, type = 'info') {
  showToast(String(msg || ''), type, 4500);
}

function setTelegramStep(stepNumber) {
  telegramCurrentStep = stepNumber;
  [0, 1, 2, 3].forEach(n => {
    const el = document.getElementById(`tg-step-${n}`);
    if (el) el.hidden = n !== stepNumber;
  });
  showTelegramError('');
}

function showTelegramError(msg) {
  const errEl = document.getElementById('tg-modal-error');
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.hidden = !msg;
}

function _populateTelegramAuthorizedUI(status) {
  showTelegramAccount(status);
  const activeChatInput = document.getElementById('tg-active-chat-input');
  if (activeChatInput) activeChatInput.value = status.chat_id || 'me';

  const syncBtn = document.getElementById('tg-btn-sync-action');
  if (syncBtn) {
    syncBtn.disabled = Boolean(status.is_syncing);
    syncBtn.textContent = status.is_syncing ? 'Kitaplar alınıyor…' : 'Yeni kitapları al';
  }
  setTelegramStep(3);
}

function showTelegramAccount(account) {
  document.getElementById('tg-connected-name').textContent = account.first_name || account.username || 'adı yok';
  document.getElementById('tg-connected-phone').textContent = account.phone ? `+${account.phone.replace(/^\+/, '')}` : '';
  document.getElementById('tg-connected-last-sync').textContent = account.last_sync ? `Son bakış: ${account.last_sync}` : 'Henüz kitap alınmadı.';
}

function _populateTelegramStep1Defaults(status) {
  if (status.api_id) {
    const idInput = document.getElementById('tg-input-api-id');
    if (idInput && !idInput.value) idInput.value = status.api_id;
  }
  if (status.chat_id) {
    const chatInput = document.getElementById('tg-input-chat-id');
    if (chatInput && !chatInput.value) chatInput.value = status.chat_id;
  }
  setTelegramStep(1);
}

async function openTelegramModal() {
  const modal = document.getElementById('telegram-modal');
  if (!modal) return;

  // Hesap zaten bağlıysa bağlanma adımları bir an bile görünmez
  setTelegramStep(telegramStatusCache?.authorized ? 3 : 0);
  openWindow('telegram-modal');

  // Check connection status
  try {
    const status = await apiTelegramStatus();
    telegramStatusCache = status;

    if (status.authorized) {
      _populateTelegramAuthorizedUI(status);
    } else {
      _populateTelegramStep1Defaults(status);
    }
  } catch (e) {
    console.warn("Telegram status check error:", e);
    setTelegramStep(1);
  }
}

function closeTelegramModal() {
  if (typeof window.closeModalWithAnimation === 'function') {
    window.closeModalWithAnimation('telegram-modal');
  } else {
    const modal = document.getElementById('telegram-modal');
    if (modal) modal.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
}

function closeTelegramModalBackdrop(e) {
  if (e.target?.id === 'telegram-modal') {
    closeTelegramModal();
  }
}

// ── Step 1: Send confirmation code ──────────────────────────
async function telegramSubmitCredentials() {
  const apiId = document.getElementById('tg-input-api-id')?.value.trim();
  const apiHash = document.getElementById('tg-input-api-hash')?.value.trim();
  const phone = document.getElementById('tg-input-phone')?.value.trim();
  const chatTarget = document.getElementById('tg-input-chat-id')?.value.trim();
  const btn = document.getElementById('tg-btn-send-code');

  if (!apiId || !apiHash || !phone) {
    showTelegramError('API ID, API Hash ve telefon numarası gerekli.');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Kod gönderiliyor…';
  }

  try {
    const res = await apiTelegramSendCode(apiId, apiHash, phone, chatTarget);
    if (res.success) {
      document.getElementById('tg-step-2-phone').textContent = phone;
      // Reset 2FA input state
      const passCont = document.getElementById('tg-2fa-container');
      if (passCont) passCont.hidden = true;
      const passInput = document.getElementById('tg-input-password');
      if (passInput) passInput.value = '';

      setTelegramStep(2);
      const codeInput = document.getElementById('tg-input-code');
      if (codeInput) {
        codeInput.value = '';
        setTimeout(() => codeInput.focus(), 150);
      }
    } else {
      showTelegramError(res.error || 'Kod gönderilemedi.');
    }
  } catch (err) {
    showTelegramError(err.message || 'Bir hata oluştu.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Kod gönder';
    }
  }
}

function _handleTelegramVerifySuccess(user) {
  showTelegramToast('Telegram hesabın bağlandı.', 'success');
  const userData = user || {};
  showTelegramAccount(userData);

  const activeChatInput = document.getElementById('tg-active-chat-input');
  const chatInput = document.getElementById('tg-input-chat-id');
  if (activeChatInput) {
    activeChatInput.value = chatInput?.value?.trim() || 'me';
  }
  setTelegramStep(3);
}

function _handleTelegram2FARequired(res) {
  const passCont = document.getElementById('tg-2fa-container');
  if (passCont) {
    passCont.hidden = false;
    const passInput = document.getElementById('tg-input-password');
    passInput?.focus();
  }
  showTelegramError(res.error || 'Hesabında iki adımlı doğrulama açık. Telegram şifreni de yaz.');
}

// ── Step 2: Verify code & 2FA ──────────────────────────────
async function telegramSubmitCode() {
  const code = document.getElementById('tg-input-code')?.value.trim();
  const password = document.getElementById('tg-input-password')?.value.trim();
  const btn = document.getElementById('tg-btn-verify-code');

  if (!code) {
    showTelegramError('Telegram’ın gönderdiği kodu yaz.');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Bağlanıyor…';
  }

  try {
    const res = await apiTelegramVerify(code, password || null);

    if (res.needs_password) {
      _handleTelegram2FARequired(res);
      return;
    }

    if (res.success) {
      _handleTelegramVerifySuccess(res.user);
    } else {
      showTelegramError(res.error || 'Kod kabul edilmedi.');
    }
  } catch (err) {
    showTelegramError(err.message || 'Bağlanılamadı.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Bağla';
    }
  }
}

// ── Step 3: Save Channel Target ─────────────────────────────
async function saveTelegramActiveChat() {
  const input = document.getElementById('tg-active-chat-input');
  const btn = document.getElementById('tg-btn-save-chat');
  if (!input) return;
  const newChat = input.value.trim() || 'me';

  if (btn) {
    btn.disabled = true;
  }

  try {
    await apiTelegramUpdateChannel(newChat);
    showTelegramToast('Kaydedildi.', 'success');
  } catch (err) {
    showTelegramToast(`Hata: ${err.message}`, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
    }
  }
}

// ── Step 3: Trigger Sync ────────────────────────────────────
async function telegramTriggerSync() {
  const btn = document.getElementById('tg-btn-sync-action');
  const activeChatInput = document.getElementById('tg-active-chat-input');
  const chatInput = document.getElementById('tg-input-chat-id');
  const chatTarget = activeChatInput?.value?.trim() || chatInput?.value?.trim() || 'me';
  const resetCursor = !!document.getElementById('tg-reset-cursor')?.checked;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Kitaplar alınıyor…';
  }

  try {
    await apiTelegramSync(chatTarget, resetCursor);
    showTelegramToast('Mesajlara bakılıyor. Bulunan kitaplar rafa eklenecek.', 'info');
    closeTelegramModal();

    // Ensure main screen grid is visible so user watches live cards appear
    if (typeof updateLibraryZoneVisibility === 'function') {
      updateLibraryZoneVisibility(true);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Pulse Activity Pill unobtrusively so user stays in library view
    const opsToggle = document.getElementById('ops-toggle');
    if (opsToggle) {
      opsToggle.classList.remove('ops-toggle-pulse');
      void opsToggle.offsetWidth;
      opsToggle.classList.add('ops-toggle-pulse');
    }
    if (typeof fetchTasksFromAPI === 'function') {
      fetchTasksFromAPI();
    }

  } catch (err) {
    showTelegramToast(`Hata: ${err.message}`, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Yeni kitapları al';
    }
  }
}

// ── Step 3: Disconnect Account ──────────────────────────────
async function telegramDisconnectAccount() {
  const ok = await (window.showAppConfirm ? window.showAppConfirm('Kitapların kalır. Yeniden kitap almak için baştan bağlanman gerekir.', 'Telegram hesabı ayrılsın mı?', 'Ayır', true) : Promise.resolve(confirm('Telegram hesabı ayrılsın mı?')));
  if (!ok) {
    return;
  }

  const btn = document.getElementById('tg-btn-disconnect');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Ayrılıyor…';
  }

  try {
    await apiTelegramDisconnect();
    showTelegramToast('Telegram hesabı ayrıldı.', 'success');
    setTelegramStep(1);
  } catch (err) {
    showTelegramError(err.message || 'Hesap ayrılamadı.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Hesabı ayır';
    }
  }
}

// Expose globally
window.openTelegramModal = openTelegramModal;
window.closeTelegramModal = closeTelegramModal;
window.closeTelegramModalBackdrop = closeTelegramModalBackdrop;
window.setTelegramStep = setTelegramStep;
window.telegramSubmitCredentials = telegramSubmitCredentials;
window.telegramSubmitCode = telegramSubmitCode;
window.saveTelegramActiveChat = saveTelegramActiveChat;
window.telegramTriggerSync = telegramTriggerSync;
window.telegramDisconnectAccount = telegramDisconnectAccount;
window.showTelegramToast = showTelegramToast;
