/**
 * OA 銷售名單 創建時間 ±N日 批次變更
 *
 * 適用 URL: https://corp.orangeapple.co/marketing/sales*
 *
 * 右上角（「📣 提醒間隔」下方；不存在時取代其位置）注入 −／+ 切換、天數輸入框（預設 80，限 1～365 的半形數字）與「變更」按鈕。
 * 按下「變更」後，針對「潛在客戶名單」中目前開啟的狀態分頁、畫面上可見且已勾選（第二列編號前的勾選框）的名單，由上而下逐筆：
 *   1. 背景讀取 /potential_students/{id}/edit 的表單，將創建時間 ±N 日（時分秒與時區不變）後送出
 *      （+N日 若會成為未來時間則不送出，直接標示失敗）
 *   2. 成功後以 PUT /potential_students/{id}.json 設定狀態：−N日 → 已報名(done-deal)、+N日 → 聯絡中(tracking)，
 *      並依是否為重複名單將兩列底色改為對應顏色
 *   3. 於該筆時間下方標示處理結果
 * 全部處理完後，先彈出可複製的純文字總結，10 秒後於右側背景開啟與原分頁相同網址的新分頁供核對。
 * 原分頁全程不重新整理。
 */

(function () {
  const DEFAULT_DAYS = 80;
  const MAX_DAYS = 365;
  const DELAY_BETWEEN_ROWS_MS = 500;
  const VERIFY_TAB_DELAY_SEC = 10; // 處理完延後開啟核對用新分頁的秒數
  const MINUS = '−'; // −

  const MODES = {
    minus: {
      sign: -1,
      symbol: MINUS,
      status: 'done-deal',
      statusName: '已報名',
      colors: { normal: '#C8F2C8', repeat: '#51F765' },
    },
    plus: {
      sign: 1,
      symbol: '+',
      status: 'tracking',
      statusName: '聯絡中',
      colors: { normal: '#F7E5CA', repeat: '#EA953E' },
    },
  };

  // 預設 −、80 日；兩者都不記憶上次設定
  let isPlus = false;
  let daysValue = DEFAULT_DAYS;
  let busy = false;

  /**
   * 天數輸入檢查：只接受半形數字組成、1～MAX_DAYS 的整數（開頭的 0 會被整理掉，例如 030 → 30），
   * 其他一律回到預設的 80。
   */
  function normalizeDays(text) {
    const s = String(text).trim();
    if (!/^[0-9]+$/.test(s)) return DEFAULT_DAYS;
    const n = parseInt(s, 10);
    return n >= 1 && n <= MAX_DAYS ? n : DEFAULT_DAYS;
  }

  // 依方向與當次天數組出本次處理設定，例如 { days: -30, label: '−30日', ... }
  function buildMode(plus, days) {
    const base = plus ? MODES.plus : MODES.minus;
    return { ...base, days: base.sign * days, label: `${base.symbol}${days}日` };
  }

  // ───────────────────────── 日期處理 ─────────────────────────

  const pad = (n, len = 2) => String(n).padStart(len, '0');

  /**
   * 解析創建時間原始值，例如 "2026-01-04 13:18:00 +0800"。
   * 保留原本是否有時間、秒數與時區，格式化時照原樣輸出。
   */
  function parseCreatedAt(raw) {
    const m = String(raw || '').trim().match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/
    );
    if (!m) return null;
    const offsetRaw = m[7] || '';
    let offsetMinutes = null;
    if (offsetRaw === 'Z') {
      offsetMinutes = 0;
    } else if (offsetRaw) {
      const o = offsetRaw.match(/^([+-])(\d{2}):?(\d{2})$/);
      offsetMinutes = (o[1] === '-' ? -1 : 1) * (parseInt(o[2], 10) * 60 + parseInt(o[3], 10));
    }
    return {
      y: +m[1], mo: +m[2], d: +m[3],
      h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, s: m[6] ? +m[6] : 0,
      hasTime: m[4] !== undefined,
      hasSec: m[6] !== undefined,
      offsetRaw,
      offsetMinutes,
    };
  }

  // 以日曆日加減天數，時分秒不變
  function shiftDays(p, days) {
    const t = new Date(Date.UTC(p.y, p.mo - 1, p.d + days, p.h, p.mi, p.s));
    return {
      ...p,
      y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(),
      h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(),
    };
  }

  // 轉為絕對時間（毫秒），有時區依時區計算，否則視為本機時間
  function toEpoch(p) {
    if (p.offsetMinutes !== null) {
      return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - p.offsetMinutes * 60000;
    }
    return new Date(p.y, p.mo - 1, p.d, p.h, p.mi, p.s).getTime();
  }

  function formatCreatedAt(p) {
    let out = `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
    if (p.hasTime) {
      out += ` ${pad(p.h)}:${pad(p.mi)}`;
      if (p.hasSec) out += `:${pad(p.s)}`;
    }
    if (p.offsetRaw) out += ` ${p.offsetRaw}`;
    return out;
  }

  // 本機時間，格式 YYYY-MM-DD hh:mi:ss；withSeconds 為 false 時為 YYYY-MM-DD hh:mi
  function formatNow(withSeconds = true) {
    const n = new Date();
    return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())} ` +
      `${pad(n.getHours())}:${pad(n.getMinutes())}` + (withSeconds ? `:${pad(n.getSeconds())}` : '');
  }

  // ───────────────────────── 名單收集 ─────────────────────────

  // 「潛在客戶名單」中目前開啟的狀態分頁；不在潛在客戶名單時回傳 null
  function getActiveStatusPane() {
    const allStudents = document.getElementById('all_students');
    if (!allStudents || !allStudents.classList.contains('active')) return null;
    return allStudents.querySelector('.tab-pane-s.active');
  }

  function isVisible(el) {
    if (!el || el.getClientRects().length === 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  // 網站本身的勾選框，位於每筆第二列第一格的編號前面
  // （第一列的 .next-list-checkbox 是 corp-sales-next-list-btn 注入的，不列入判斷）
  const STUDENT_CHECKBOX_SELECTOR = 'input.js-student-checkbox';

  function findStudentCheckbox(rows) {
    for (const tr of rows) {
      const cb = tr.querySelector(STUDENT_CHECKBOX_SELECTOR);
      if (cb) return cb;
    }
    return null;
  }

  // 每筆名單佔兩列 tr.potential-student（同 data-id），依畫面順序取「有勾選且可見」的名單
  function collectRecords(pane) {
    const seen = new Set();
    const records = [];
    pane.querySelectorAll('tr.potential-student[data-id]').forEach(tr => {
      const id = tr.dataset.id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      if (!isVisible(tr)) return;
      const rows = pane.querySelectorAll(`tr.potential-student[data-id="${CSS.escape(id)}"]`);
      const checkbox = findStudentCheckbox(rows);
      if (!checkbox || !checkbox.checked) return;
      records.push({ id, pane, phone: readPhone(tr) });
    });
    return records;
  }

  // 處理過的名單取消勾選，避免再按一次「變更」時重複處理
  function uncheckRecord(record) {
    const checkbox = findStudentCheckbox(getRows(record));
    if (!checkbox || !checkbox.checked) return;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // 電話可能是連結或純文字，旁邊還有其他外掛注入的撥打按鈕，因此直接從儲存格文字取第一段號碼
  function readPhone(tr) {
    const cell = tr.querySelector('td.phone_number');
    const m = cell && cell.textContent.match(/\+?\d[\d-]{6,}\d/);
    return m ? m[0] : '-';
  }

  // 處理途中 DOM 可能被刷新，每次都重新以 data-id 取得該筆的兩列
  function getRows(record) {
    const selector = `tr.potential-student[data-id="${CSS.escape(record.id)}"]`;
    let rows = record.pane.isConnected ? record.pane.querySelectorAll(selector) : [];
    if (rows.length === 0) rows = document.querySelectorAll(selector);
    return Array.from(rows).slice(0, 2);
  }

  // ───────────────────────── 標記與變色 ─────────────────────────

  function clearMarks(record) {
    const [first] = getRows(record);
    if (!first || !first.cells[0]) return;
    first.cells[0].querySelectorAll('.oa-shift-mark').forEach(el => el.remove());
  }

  function addMark(record, text, ok) {
    const [first] = getRows(record);
    if (!first || !first.cells[0]) return;
    const mark = document.createElement('span');
    mark.className = `oa-shift-mark ${ok ? 'is-ok' : 'is-fail'}`;
    mark.textContent = text;
    first.cells[0].appendChild(mark);
  }

  // 比照頁面 change_potential_student_status 成功後的行為更新 class，並以 inline 樣式變色
  function applyStatusToRows(record, status, colors) {
    getRows(record).forEach(tr => {
      tr.classList.remove('untracked', 'done-deal', 'not-track');
      tr.classList.add(status);
      const color = tr.classList.contains('has_repeat') ? colors.repeat : colors.normal;
      tr.querySelectorAll('td').forEach(td => {
        td.style.setProperty('background-color', color, 'important');
      });
    });
  }

  // ───────────────────────── 伺服器請求 ─────────────────────────

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.content : '';
  }

  /** 讀取編輯頁表單，回傳 { form, actionUrl, rawCreatedAt } */
  async function loadEditForm(id) {
    const res = await fetch(`/potential_students/${encodeURIComponent(id)}/edit`, {
      credentials: 'same-origin',
      headers: { Accept: 'text/html' },
    });
    if (!res.ok) throw new Error(`無法讀取編輯頁（HTTP ${res.status}）`);

    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const targetPath = `/potential_students/${id}`;
    const form = Array.from(doc.forms).find(f => {
      try {
        return new URL(f.getAttribute('action') || '', location.origin).pathname === targetPath;
      } catch (e) {
        return false;
      }
    });
    if (!form) throw new Error('找不到編輯表單');

    const input = form.querySelector('[name="potential_student[created_at]"]');
    if (!input) throw new Error('找不到創建時間欄位');

    return {
      form,
      actionUrl: new URL(form.getAttribute('action'), location.origin).href,
      rawCreatedAt: input.value,
    };
  }

  /** 以表單原有欄位送出，只替換創建時間；成功時伺服器會導向 /potential_students/{id} */
  async function submitEditForm(id, form, actionUrl, newCreatedAt) {
    const fd = new FormData(form);
    fd.set('potential_student[created_at]', newCreatedAt);
    // 比照按下「更新Potential student」時一併送出的 commit 欄位
    const submit = form.querySelector('input[type="submit"][name], button[type="submit"][name]');
    if (submit && !fd.has(submit.name)) fd.append(submit.name, submit.value);

    const res = await fetch(actionUrl, {
      method: 'POST',
      body: new URLSearchParams(fd),
      credentials: 'same-origin',
      redirect: 'follow',
      headers: { Accept: 'text/html' },
    });
    const finalPath = new URL(res.url).pathname;
    if (!res.ok || finalPath !== `/potential_students/${id}`) {
      throw new Error(`伺服器未完成更新（HTTP ${res.status}）`);
    }
  }

  /** 與頁面「設為 已報名／聯絡中」選單相同的請求 */
  async function changeStatus(id, status) {
    const res = await fetch(`/potential_students/${encodeURIComponent(id)}.json`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': getCsrfToken(),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      // 沒有 JSON 內容時以 HTTP 狀態為準
    }
    if (data && data.status && data.status !== status) {
      throw new Error(`狀態為 ${data.status}`);
    }
  }

  // ───────────────────────── 單筆處理 ─────────────────────────

  async function processRecord(record, mode) {
    const result = {
      record,
      shiftOk: false,
      shiftText: '',
      statusText: `設為${mode.statusName}未處理`,
      originalAt: '---', // 總結第五欄：原本的創建時間
      newAt: '---',      // 總結第六欄：變更後的創建時間（日期變更失敗則為 ---）
      ok: false,
    };
    // 總結第三欄：成功為「成功」，失敗為「失敗，原因」（方向已在摘要行）
    const shiftFail = reason => {
      result.shiftText = `失敗，${reason}`;
      addMark(record, `✗ ${mode.label}失敗`, false);
      return result;
    };

    clearMarks(record);

    // 1. 讀取表單並計算新的創建時間
    let formInfo;
    let newCreatedAt;
    try {
      formInfo = await loadEditForm(record.id);
      result.originalAt = formInfo.rawCreatedAt || '---';
      const parsed = parseCreatedAt(formInfo.rawCreatedAt);
      if (!parsed) return shiftFail(`無法解析創建時間「${formInfo.rawCreatedAt}」`);

      const shifted = shiftDays(parsed, mode.days);
      if (mode.days > 0 && toEpoch(shifted) > Date.now()) {
        return shiftFail('會變成未來時間');
      }
      newCreatedAt = formatCreatedAt(shifted);
    } catch (e) {
      return shiftFail(e.message || '無法讀取表單');
    }

    // 2. 送出表單
    try {
      await submitEditForm(record.id, formInfo.form, formInfo.actionUrl, newCreatedAt);
    } catch (e) {
      return shiftFail(e.message || '無法送出表單');
    }
    result.shiftOk = true;
    result.shiftText = '成功';
    result.newAt = newCreatedAt;
    addMark(record, `✓ 已 ${mode.label}`, true);

    // 3. 變更狀態
    try {
      await changeStatus(record.id, mode.status);
      applyStatusToRows(record, mode.status, mode.colors);
      result.statusText = `設為${mode.statusName}成功`;
      result.ok = true;
    } catch (e) {
      result.statusText = `設為${mode.statusName}失敗`;
      addMark(record, `✗ 設為${mode.statusName}失敗`, false);
    }
    return result;
  }

  // ───────────────────────── 批次處理 ─────────────────────────

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function runBatch() {
    if (busy) return;
    commitDaysInput(); // 按下變更前再檢查一次天數輸入
    const mode = buildMode(isPlus, daysValue);

    const pane = getActiveStatusPane();
    if (!pane) {
      alert('請先切換到「潛在客戶名單」底下的狀態分頁（例如：已播未接）。');
      return;
    }
    const records = collectRecords(pane);
    if (records.length === 0) {
      alert('請先勾選要處理的名單。');
      return;
    }

    const ok = confirm(
      `確定要將 ${records.length} 筆名單創建時間 ${mode.label} 並設為${mode.statusName}？\n\n` +
      '處理期間請勿重新整理或離開本頁。'
    );
    if (!ok) return;

    const startedAt = formatNow(false); // 摘要行不含秒數
    const pageUrl = location.href;
    busy = true;
    setBusyUI(true, 0, records.length);

    const results = [];
    for (let i = 0; i < records.length; i++) {
      setBusyUI(true, i + 1, records.length);
      let result;
      try {
        result = await processRecord(records[i], mode);
      } catch (e) {
        // 理論上不會發生；保險起見仍記錄為失敗並繼續下一筆
        result = {
          record: records[i],
          ok: false,
          shiftText: `失敗，${e.message || '未知錯誤'}`,
          statusText: `設為${mode.statusName}未處理`,
          originalAt: '---',
          newAt: '---',
        };
      }
      // 總結第一欄：該筆處理完成（不論成功或失敗）的時間，在每筆之間的等待之前記錄
      result.finishedAt = formatNow();
      results.push(result);
      uncheckRecord(records[i]);
      if (i < records.length - 1) await sleep(DELAY_BETWEEN_ROWS_MS);
    }

    busy = false;
    setBusyUI(false);

    // 先彈出總結，新分頁延後開啟（後端各分頁筆數不會立即更新）
    const titleEl = showSummary(buildSummary(startedAt, mode, results));
    scheduleVerifyTab(pageUrl, titleEl);
  }

  // 倒數 VERIFY_TAB_DELAY_SEC 秒後開啟核對用新分頁，並同步更新總結對話框標題。
  // 對話框被關閉不影響開啟；原分頁重新整理或離開則計時中斷。
  function scheduleVerifyTab(url, titleEl) {
    let remaining = VERIFY_TAB_DELAY_SEC;
    const render = () => {
      titleEl.textContent = `處理完成（${remaining} 秒後在右側開啟新分頁供核對）`;
    };
    render();
    const timer = setInterval(async () => {
      remaining -= 1;
      if (remaining > 0) {
        render();
        return;
      }
      clearInterval(timer);
      const opened = await openVerifyTab(url);
      titleEl.textContent = opened
        ? '處理完成（已在右側開啟新分頁供核對）'
        : '處理完成（新分頁開啟失敗，請手動重新開啟本頁核對）';
    }, 1000);
  }

  function buildSummary(startedAt, mode, results) {
    const success = results.filter(r => r.ok).length;
    const lines = [
      `${startedAt}　${mode.label}　共 ${results.length} 筆（成功 ${success}、失敗 ${results.length - success}）`,
    ];
    results.forEach(r => {
      lines.push([r.finishedAt, r.record.phone, r.record.id, r.shiftText, r.statusText, r.originalAt, r.newAt].join('\t'));
    });
    return lines.join('\n');
  }

  // 由 background 開啟與原分頁相同網址的新分頁（背景開啟，焦點留在原分頁）
  async function openVerifyTab(url) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'oa-shift-open-tab', url });
      return !!(res && res.ok);
    } catch (e) {
      console.error('[OA CreatedAtShift] 開啟新分頁失敗', e);
      return false;
    }
  }

  // ───────────────────────── 總結對話框 ─────────────────────────

  // 顯示總結對話框，回傳標題元素供倒數更新
  function showSummary(text) {
    document.querySelector('.oa-shift-modal-backdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.className = 'oa-shift-modal-backdrop';

    const modal = document.createElement('div');
    modal.className = 'oa-shift-modal';

    const title = document.createElement('div');
    title.className = 'oa-shift-modal-title';
    title.textContent = '處理完成';

    const textarea = document.createElement('textarea');
    textarea.className = 'oa-shift-modal-text';
    textarea.readOnly = true;
    textarea.value = text;

    const actions = document.createElement('div');
    actions.className = 'oa-shift-modal-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'oa-shift-copy';
    copyBtn.textContent = '複製';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) {
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
      }
      copyBtn.textContent = '已複製 ✓';
      setTimeout(() => { copyBtn.textContent = '複製'; }, 1500);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '關閉';
    closeBtn.addEventListener('click', () => backdrop.remove());

    actions.append(copyBtn, closeBtn);
    modal.append(title, textarea, actions);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    textarea.focus();
    textarea.select();
    return title;
  }

  // ───────────────────────── 右上角 UI ─────────────────────────

  let ui = null;

  function syncToggleUI() {
    if (!ui) return;
    ui.checkbox.checked = isPlus;
    ui.minusLabel.classList.toggle('is-active', !isPlus);
    ui.plusLabel.classList.toggle('is-active', isPlus);
  }

  function setBusyUI(isBusy, current = 0, total = 0) {
    if (!ui) return;
    ui.button.disabled = isBusy;
    ui.checkbox.disabled = isBusy;
    ui.daysInput.disabled = isBusy;
    ui.button.textContent = isBusy ? `處理中 ${current}/${total}` : '變更';
  }

  // 離開輸入框、按 Enter 或按下變更時檢查天數，不合法則回到 80
  function commitDaysInput() {
    if (!ui) return;
    daysValue = normalizeDays(ui.daysInput.value);
    ui.daysInput.value = String(daysValue);
  }

  function injectWidget() {
    if (document.querySelector('.oa-shift-wrapper')) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'oa-shift-wrapper';

    const minusLabel = document.createElement('span');
    minusLabel.className = 'oa-shift-label';
    minusLabel.textContent = MODES.minus.symbol;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'oa-shift-checkbox';
    checkbox.id = 'oa-shift-toggle';

    const track = document.createElement('label');
    track.className = 'oa-shift-track';
    track.htmlFor = 'oa-shift-toggle';

    const plusLabel = document.createElement('span');
    plusLabel.className = 'oa-shift-label';
    plusLabel.textContent = MODES.plus.symbol;

    // 天數輸入框（type=text 以便自行檢查，只接受半形數字）
    const daysInput = document.createElement('input');
    daysInput.type = 'text';
    daysInput.inputMode = 'numeric';
    daysInput.className = 'oa-shift-days';
    daysInput.value = String(daysValue);
    daysInput.maxLength = 4;

    const daysUnit = document.createElement('span');
    daysUnit.className = 'oa-shift-unit';
    daysUnit.textContent = '日';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'oa-shift-btn';
    button.textContent = '變更';

    checkbox.addEventListener('change', () => {
      isPlus = checkbox.checked;
      syncToggleUI();
    });
    minusLabel.addEventListener('click', () => {
      if (busy) return;
      isPlus = false;
      syncToggleUI();
    });
    plusLabel.addEventListener('click', () => {
      if (busy) return;
      isPlus = true;
      syncToggleUI();
    });
    daysInput.addEventListener('blur', commitDaysInput);
    daysInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitDaysInput();
        daysInput.blur();
      }
    });
    button.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      runBatch();
    });

    wrapper.append(minusLabel, checkbox, track, plusLabel, daysInput, daysUnit, button);
    document.body.appendChild(wrapper);

    ui = { wrapper, checkbox, minusLabel, plusLabel, daysInput, button };
    syncToggleUI();
    if (busy) setBusyUI(true);
    positionWidget();
  }

  // 有「提醒間隔」時放在其正下方，否則放在其原本位置（top: 12px）
  function positionWidget() {
    if (!ui || !ui.wrapper.isConnected) return;
    let top = 12;
    const ref = document.querySelector('.alert-40sec-wrapper');
    if (ref) {
      const rect = ref.getBoundingClientRect();
      if (rect.height > 0) top = Math.round(rect.bottom + 8);
    }
    ui.wrapper.style.top = `${top}px`;
  }

  let rafPending = false;
  function scheduleRefresh() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      injectWidget();
      positionWidget();
    });
  }

  injectWidget();

  // 「提醒間隔」可能較晚注入、Turbo 也可能替換 body，持續偵測
  new MutationObserver(scheduleRefresh).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', scheduleRefresh);
  document.addEventListener('turbo:load', scheduleRefresh);

  console.log('[OA CreatedAtShift Extension] 載入成功');
})();
