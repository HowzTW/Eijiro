(function() {
  if (!document.querySelector('link[href*="Material+Icons"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/icon?family=Material+Icons';
    document.head.appendChild(link);
  }

  async function runQuickFill() {
    const textarea = document.querySelector('textarea#dt_admission_comment');
    if (!textarea) return;

    try {
      const clipboardText = await navigator.clipboard.readText();
      textarea.value = clipboardText;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (err) {
      console.warn('[OA] 無法讀取剪貼簿:', err);
    }

    const lines = textarea.value.split('\n');
    const keptLines = [];
    const processedLog = [];
    const errorLog = [];

    lines.forEach(line => {
      if (!line.trim().startsWith('dt_admission_')) {
        keptLines.push(line);
        return;
      }

      const delimiterIndex = line.indexOf(':');
      if (delimiterIndex === -1) {
        errorLog.push(`✗ [格式錯誤] 此行缺少冒號：${line}`);
        return;
      }

      const elementId = line.substring(0, delimiterIndex).trim();
      const valueToFill = line.substring(delimiterIndex + 1).trim();
      const targetElement = document.getElementById(elementId);

      if (!targetElement) {
        errorLog.push(`✗ [找不到元件] ${elementId}`);
        return;
      }

      try {
        const tagName = targetElement.tagName.toUpperCase();

        if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
          if (elementId.endsWith('-selectized')) {
            const baseId = elementId.replace('-selectized', '');
            const baseSelect = document.getElementById(baseId);
            if (baseSelect && baseSelect.selectize) {
              baseSelect.selectize.setValue(valueToFill);
              setTimeout(() => {
                const foundText = baseSelect.selectize.options[valueToFill]?.text;
                if (foundText) targetElement.value = foundText;
              }, 10);
              processedLog.push(`✓ [Selectize 自動選取] ${baseId} -> ${valueToFill}`);
              return;
            }
          }
          targetElement.value = valueToFill;
          targetElement.dispatchEvent(new Event('input', { bubbles: true }));
          targetElement.dispatchEvent(new Event('change', { bubbles: true }));
          processedLog.push(`✓ [已填寫] ${elementId} -> ${valueToFill}`);
        } else if (tagName === 'SELECT') {
          let matchedValue = null;
          for (const opt of targetElement.options) {
            if (opt.value === valueToFill) { matchedValue = opt.value; break; }
          }
          if (matchedValue === null) {
            for (const opt of targetElement.options) {
              if (opt.text.trim() === valueToFill) { matchedValue = opt.value; break; }
            }
          }
          if (matchedValue !== null) {
            targetElement.value = matchedValue;
            targetElement.dispatchEvent(new Event('change', { bubbles: true }));
            processedLog.push(`✓ [已選擇選單] ${elementId}`);
          }
        }
      } catch (err) {
        errorLog.push(`✗ [錯誤] ${elementId}: ${err.message}`);
      }
    });

    textarea.value = keptLines.join('\n');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));

    let alertMessage = '';
    if (processedLog.length > 0) alertMessage += '✅ 【成功執行】\n' + processedLog.join('\n') + '\n\n';
    if (errorLog.length > 0) alertMessage += '⚠️ 【異常】\n' + errorLog.join('\n') + '\n\n';
    alert(alertMessage.trim() || '沒有找到符合的指令。');

  }

  function waitForModalAndFill() {
    const frame = document.querySelector('turbo-frame#remote_modal');
    if (!frame) return;

    const observer = new MutationObserver(() => {
      if (document.querySelector('textarea#dt_admission_comment')) {
        observer.disconnect();
        setTimeout(runQuickFill, 100);
      }
    });
    observer.observe(frame, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 8000);
  }

  function findDtLink(row) {
    return Array.from(row.querySelectorAll('.dropdown-menu a')).find(
      a => a.textContent.trim() === '轉為雙師班學生'
    ) || null;
  }

  // 選單已載入就直接回傳連結；否則點開 ▾ 觸發載入，等連結出現（逾時回傳 null）
  function openMenuAndFindDtLink(row, timeout = 5000) {
    const existing = findDtLink(row);
    if (existing) return Promise.resolve(existing);

    const toggle = row.querySelector('.dropdown .dropdown-toggle');
    if (!toggle) return Promise.resolve(null);

    return new Promise(resolve => {
      let done = false;
      const finish = link => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(link);
      };
      const observer = new MutationObserver(() => {
        const link = findDtLink(row);
        if (link) finish(link);
      });
      observer.observe(row, { childList: true, subtree: true });
      const timer = setTimeout(() => finish(findDtLink(row)), timeout);
      toggle.click();
    });
  }

  function injectButtonForFrame(frame) {
    // 紅色按鈕（corp-sales-noanswer-btn）現在注入在 frame 所在的 <td>，不在 frame 內部，
    // 「已注入」判斷與「等紅色按鈕就緒」判斷都要比照掃 td，不能再掃 frame。
    const td = frame.closest('td');
    if (!td) return;
    if (td.querySelector('.oa-dt-quick-btn')) return;
    if (!td.querySelector('.oa-noanswer-btn')) return;

    const row = frame.closest('tr.potential-student');
    if (!row) return;

    // 每列的動作選單改由 Stimulus controller（potential-students--actions-menu）
    // 在點開 ▾ 時才載入，頁面載入時選單是空的，找不到「轉為雙師班學生」連結。
    // 所以只要確認有這個選單就注入按鈕，連結等點擊時再去打開選單取得。
    if (!row.querySelector('.dropdown .dropdown-toggle')) return;

    const sep = document.createElement('span');
    sep.className = 'material-icons oa-notracing-sep';
    sep.textContent = 'drag_indicator';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'oa-dt-quick-btn';
    btn.innerHTML = '<span class="material-icons">how_to_reg</span><span>轉雙師班</span>';

    btn.addEventListener('click', async () => {
      // 點擊當下再找 row：Turbo 可能已經把整列換掉
      const currentRow = btn.closest('tr.potential-student');
      if (!currentRow || btn.disabled) return;

      btn.disabled = true;
      try {
        const dtLink = await openMenuAndFindDtLink(currentRow);
        if (!dtLink) {
          alert('找不到「轉為雙師班學生」選項，動作選單可能載入失敗，請手動點開 ▾ 再試一次。');
          return;
        }
        waitForModalAndFill();
        dtLink.click();
      } finally {
        btn.disabled = false;
      }
    });

    // append 到 td 尾端：紅色按鈕已經在 td 裡（上面的 guard 已確認），
    // 所以這裡一定會排在紅色按鈕之後，維持原本的視覺順序。
    td.appendChild(sep);
    td.appendChild(btn);
  }

  function injectAllButtons() {
    document.querySelectorAll('turbo-frame[id^="potential_student_"][id$="_log"]').forEach(injectButtonForFrame);
  }

  const observer = new MutationObserver(() => injectAllButtons());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  injectAllButtons();

  console.log('[OA 轉雙師班快速按鈕] 擴充功能載入成功 (MAIN World)');
})();
