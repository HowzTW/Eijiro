(function () {
  if (!document.querySelector('link[href*="Material+Icons"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/icon?family=Material+Icons';
    document.head.appendChild(link);
  }

  const audioCtx = new AudioContext();
  ['click', 'keydown', 'touchstart'].forEach(evt =>
    document.addEventListener(evt, () => {
      if (audioCtx.state === 'suspended') audioCtx.resume();
    }, { capture: true, passive: true })
  );
  let observer = null;
  let initialized = false;

  const VALID_GRADES = new Set(['一年級','二年級','三年級','四年級','五年級','六年級','七年級','八年級','九年級']);

  // ── Auto-dial switch state（每個 tab 獨立，初始為 off）──────────────────────
  let autoDialEnabled = false;

  // ── Timing log（主控台 + localStorage）──────────────────────────────────────
  // 查看方式：在銷售頁開 DevTools 主控台，執行
  //   console.table(JSON.parse(localStorage.getItem('oa-nsa-timing-log')))
  // 清除：localStorage.removeItem('oa-nsa-timing-log')
  const LOG_KEY = 'oa-nsa-timing-log';
  const LOG_MAX = 500;
  const detectedAt = new Map(); // phone → performance.now()
  let lastStreamAt = null;      // 最近一次 Turbo Stream 到達的 performance.now()

  function fmtTime(d = new Date()) {
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
  }

  function logTiming(event, data = {}) {
    const entry = {
      time: fmtTime(),
      event,
      visible: document.visibilityState,
      focused: document.hasFocus(),
      ...data
    };
    console.log(`[新名單計時] ${entry.time} ${event}`, data, `(分頁 ${entry.visible}${entry.focused ? '，有焦點' : '，無焦點'})`);
    try {
      const arr = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      arr.push(entry);
      while (arr.length > LOG_MAX) arr.shift();
      localStorage.setItem(LOG_KEY, JSON.stringify(arr));
    } catch (_) {}
  }

  function msSince(t) {
    return t == null ? null : Math.round(performance.now() - t);
  }

  // Turbo Stream 到達（還沒插進畫面前）。用來量「資料到了」→「表格出現新列」的落差。
  document.addEventListener('turbo:before-stream-render', (e) => {
    lastStreamAt = performance.now();
    const el = e.target;
    logTiming('Turbo Stream 到達', {
      action: el.getAttribute('action'),
      target: el.getAttribute('target') || el.getAttribute('targets')
    });
  });

  document.addEventListener('visibilitychange', () => {
    logTiming(document.visibilityState === 'visible' ? '分頁切到前景' : '分頁切到背景');
  });

  // ── Floating switch UI ──────────────────────────────────────────────────────
  function createSwitch() {
    if (document.querySelector('.oa-autodial-fab')) return;

    const fab = document.createElement('div');
    fab.className = 'oa-autodial-fab';

    const label = document.createElement('span');
    label.className = 'oa-autodial-label';
    label.textContent = '自動撥打';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'oa-autodial-checkbox';
    checkbox.checked = autoDialEnabled;

    const track = document.createElement('span');
    track.className = 'oa-autodial-track' + (autoDialEnabled ? ' is-on' : '');

    const thumb = document.createElement('span');
    thumb.className = 'oa-autodial-thumb';
    track.appendChild(thumb);

    track.addEventListener('click', () => {
      const val = !checkbox.checked;
      checkbox.checked = val;
      autoDialEnabled = val;
      track.classList.toggle('is-on', val);
    });

    fab.appendChild(label);
    fab.appendChild(checkbox);
    fab.appendChild(track);
    document.body.appendChild(fab);

    const style = document.createElement('style');
    style.textContent = '#all_students { margin-bottom: 270px !important; }';
    document.head.appendChild(style);
  }

  // ── Audio ───────────────────────────────────────────────────────────────────
  function beep() {
    if (audioCtx.state !== 'running') return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);
    osc.start(audioCtx.currentTime);
    osc.stop(audioCtx.currentTime + 0.8);
  }

  // ── Data extraction ─────────────────────────────────────────────────────────
  function cleanNumber(raw) {
    return raw.replace(/[^0-9+]/g, '');
  }

  function extractPhone(td) {
    const textNode = Array.from(td.childNodes).find(
      n => n.nodeType === Node.TEXT_NODE && n.textContent.trim()
    );
    if (textNode) {
      const cleaned = cleanNumber(textNode.textContent.trim());
      if (cleaned.length >= 8) return cleaned;
    }
    const anchor = td.querySelector('a:not(.evox-dial-btn)');
    if (anchor) {
      const cleaned = cleanNumber(anchor.textContent.trim());
      if (cleaned.length >= 8) return cleaned;
    }
    return '';
  }

  function isMainRow(tr) {
    return tr.classList.contains('border-black');
  }

  function extractRowInfo(tr) {
    const tds = tr.querySelectorAll('td');
    const phone = tds[2] ? extractPhone(tds[2]) : '';
    const grade = tds[6] ? tds[6].textContent.trim() : '';
    return { phone, grade };
  }

  // ── Toast ───────────────────────────────────────────────────────────────────
  function showToast(rows) {
    const existing = document.querySelector('.oa-new-student-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'oa-new-student-toast';
    toast.style.cssText = `
      position: fixed;
      bottom: 70px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 999999;
      background: white;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.25);
      padding: 16px;
      min-width: 280px;
      font-family: sans-serif;
      font-size: 14px;
    `;

    const header = document.createElement('div');
    header.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;';
    header.innerHTML = `
      <strong style="color:#e05c00; font-size:15px;">🔔 發現 Corp 新名單</strong>
      <span class="oa-toast-close" style="cursor:pointer; color:#999; font-size:18px; line-height:1;">✕</span>
    `;
    toast.appendChild(header);

    const dialBtns = [];

    rows.forEach(({ phone, grade }) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; align-items:center; gap:8px; padding:6px 0; border-top:1px solid #f0f0f0;';

      const info = document.createElement('span');
      info.style.flex = '1';
      info.textContent = phone + (grade ? ` (${grade})` : '');

      const btn = document.createElement('a');
      btn.className = 'oa-dial-btn';
      btn.dataset.phone = phone;
      btn.dataset.grade = grade;
      btn.title = `用 EVOX 撥打 ${phone}`;
      btn.tabIndex = 0;
      btn.innerHTML = '<span class="material-icons evox-icon">call</span><span class="evox-label">撥打</span>';
      btn.addEventListener('keydown', (e) => {
        if (e.code === 'Space') { e.preventDefault(); btn.click(); }
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.classList.contains('is-dialing')) return;

        btn.classList.add('is-dialing');
        const labelSpan = btn.querySelector('.evox-label');
        labelSpan.textContent = '撥號中';

        const dialAt = performance.now();
        const wasFocused = document.hasFocus();
        logTiming('按下撥打', {
          phone,
          grade,
          source: e.isTrusted ? '手動' : '自動',
          msSinceDetected: msSince(detectedAt.get(phone))
        });

        // 撥號後若頁面失去焦點，通常代表 Chrome 跳出「開啟 EVOX？」或 EVOX 搶到前景。
        // 5 秒內都沒失去焦點，可能是被 Chrome 擋下（主控台會有 "Not allowed to launch" 錯誤）。
        if (wasFocused) {
          let settled = false;
          const onBlur = () => {
            if (settled) return;
            settled = true;
            logTiming('撥號後頁面失去焦點（EVOX 或確認視窗出現）', { phone, msSinceDial: msSince(dialAt) });
          };
          window.addEventListener('blur', onBlur, { once: true });
          setTimeout(() => {
            window.removeEventListener('blur', onBlur);
            if (!settled) {
              settled = true;
              logTiming('撥號後 5 秒內頁面都沒失去焦點（可能被擋下，請看主控台錯誤）', { phone });
            }
          }, 5000);
        } else {
          logTiming('撥號時頁面本來就沒焦點，無法判斷 EVOX 是否啟動', { phone });
        }

        window.location.href = `evox://${phone}`;

        const searchInput = document.getElementById('q');
        if (searchInput) {
          searchInput.value = '';
          searchInput.value = phone;
          searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        }

        navigator.clipboard.writeText(phone).catch(() => {});

        setTimeout(() => {
          btn.classList.remove('is-dialing');
          labelSpan.textContent = '撥打';
        }, 3000);
      });

      dialBtns.push(btn);
      row.appendChild(info);
      row.appendChild(btn);
      toast.appendChild(row);
    });

    document.body.appendChild(toast);
    toast.querySelector('.oa-toast-close').addEventListener('click', () => toast.remove());

    const firstBtn = toast.querySelector('.oa-dial-btn');
    if (firstBtn) firstBtn.focus();
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 60000);

    return dialBtns;
  }

  // ── Alert ───────────────────────────────────────────────────────────────────
  function showAlert(rows) {
    beep();
    const dialBtns = showToast(rows);

    if (Notification.permission === 'granted') {
      const now = new Date();
      const ts = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
      const notif = new Notification('發現 Corp 新名單！', {
        body: `有 ${rows.length} 筆新名單加入。\n(${ts})`,
        icon: 'https://corp.orangeapple.co/favicon.ico'
      });
      notif.onclick = () => window.focus();
    }

    if (autoDialEnabled) {
      const targetBtn = dialBtns.find(btn =>
        VALID_GRADES.has(btn.dataset.grade) && !btn.dataset.phone.startsWith('+')
      );
      if (!targetBtn) {
        logTiming('自動撥打略過：沒有符合條件的名單', {
          rows: rows.map(r => `${r.phone} (${r.grade})`).join('、')
        });
      }
      if (targetBtn) {
        targetBtn.click();
        autoDialEnabled = false;
        const cb = document.querySelector('.oa-autodial-checkbox');
        if (cb) cb.checked = false;
        const track = document.querySelector('.oa-autodial-track');
        if (track) track.classList.remove('is-on');
      }
    } else {
      logTiming('自動撥打開關為關閉，未自動撥打');
    }
  }

  // ── Observer ────────────────────────────────────────────────────────────────
  function startObserving() {
    if (observer) { observer.disconnect(); observer = null; }
    initialized = false;

    const tbody = document.querySelector('#new_potential_students');
    if (!tbody) {
      logTiming('找不到 #new_potential_students，未開始監看');
      return;
    }

    initialized = true;
    logTiming('開始監看新名單表格');

    observer = new MutationObserver((mutations) => {
      if (!initialized) return;
      const newRows = [];
      mutations.forEach(m => {
        m.addedNodes.forEach(node => {
          if (node.nodeName === 'TR' && isMainRow(node)) {
            const info = extractRowInfo(node);
            newRows.push(info);
            detectedAt.set(info.phone, performance.now());
            logTiming('偵測到新名單列', {
              phone: info.phone,
              grade: info.grade,
              // 距離最近一次 Turbo Stream 到達的毫秒數；數字大代表資料到了但畫面晚更新
              msSinceStream: msSince(lastStreamAt),
              // 整列文字，方便對照系統裡的名單建立時間
              rowText: Array.from(node.querySelectorAll('td'))
                .map(td => td.textContent.replace(/\s+/g, ' ').trim())
                .join(' | ')
            });
          }
        });
      });
      if (newRows.length === 0) return;

      showAlert(newRows);
    });

    observer.observe(tbody, { childList: true });
  }

  function requestAndStart() {
    if (Notification.permission === 'default') {
      Notification.requestPermission().then(startObserving);
    } else {
      startObserving();
    }
    createSwitch();
  }

  requestAndStart();
  document.addEventListener('turbo:load', requestAndStart);
})();
