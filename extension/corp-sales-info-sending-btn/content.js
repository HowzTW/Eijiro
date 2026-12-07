/**
 * OA Sales Info Sending Button
 *
 * 適用 URL: https://corp.orangeapple.co/marketing/sales*
 */

(function () {
  const WRAPPER_CLASS = 'oa-info-btn-wrapper';

  if (!document.querySelector('link[href*="Material+Icons"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/icon?family=Material+Icons';
    document.head.appendChild(link);
  }

  const BUTTONS = [
    { label: '財商',   keyword: '橘蘋財商素養課程（線上）' },
    { label: '麥思',   keyword: '橘蘋麥思數學（線上）' },
    { label: '艾伯特', keyword: '頑皮艾伯特不在家基礎程式班（線上）' },
    { label: 'MC',     keyword: 'Minecraft 麥塊程式班（線上）' },
    { label: 'MC-PY',  keyword: '麥塊 Python（線上）' },
    { label: 'RX',     keyword: 'Roblox AI 遊戲設計班（線上）' },
    { label: 'SC',     keyword: 'Scratch菁英課程（線上）' },
    { label: 'PY',     keyword: 'Python 程式開發班（線上）' },
    { label: 'Steam',  keyword: 'STEAM 創意機械積木班（實體）' },
  ];

  function findMenuItem(dropdownEl, keyword) {
    const menu = dropdownEl.querySelector('.dropdown-menu');
    if (!menu) return null;
    return Array.from(menu.children).find(el => el.textContent.includes(keyword)) || null;
  }

  // 動作選單改由 Stimulus controller（potential-students--actions-menu）在點開 ▾ 時才載入。
  // 選單已載入就直接回傳項目；否則點開 ▾ 觸發載入，等項目出現（逾時回傳 null）。
  function openMenuAndFindItem(dropdownEl, keyword, timeout = 5000) {
    const existing = findMenuItem(dropdownEl, keyword);
    if (existing) return Promise.resolve(existing);

    const toggle = dropdownEl.querySelector('.dropdown-toggle');
    const menu = dropdownEl.querySelector('.dropdown-menu');
    if (!toggle || !menu) return Promise.resolve(null);

    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(findMenuItem(dropdownEl, keyword));
      };
      const observer = new MutationObserver(() => {
        // 選單一旦有內容就結束等待；若此列沒有這個項目，就回傳 null
        if (menu.children.length > 0) finish();
      });
      observer.observe(menu, { childList: true, subtree: true });
      const timer = setTimeout(finish, timeout);
      toggle.click();
    });
  }

  function closeMenu(dropdownEl) {
    const menu = dropdownEl.querySelector('.dropdown-menu');
    const toggle = dropdownEl.querySelector('.dropdown-toggle');
    if (menu && toggle && menu.classList.contains('show')) toggle.click();
  }

  function flashButton(btn, className, html) {
    const originalText = btn.textContent;
    btn.classList.add(className);
    btn.innerHTML = html;
    setTimeout(() => {
      btn.classList.remove(className);
      btn.textContent = originalText;
    }, 2000);
  }

  function injectButtons() {
    document.querySelectorAll('td > .dropdown').forEach(dropdownEl => {
      const firstRow = dropdownEl.closest('tr');
      if (!firstRow) return;

      const secondRow = firstRow.nextElementSibling;
      if (!secondRow) return;

      const secondTds = secondRow.querySelectorAll('td');
      if (secondTds.length !== 5) return;

      const secondTd = secondTds[1];
      if (secondTd.querySelector('.' + WRAPPER_CLASS)) return;

      // 選單內容要點開才載入，這裡只確認選單存在，按鈕一律依 BUTTONS 全數產生，
      // 點擊時才去選單裡找對應項目。
      if (!dropdownEl.querySelector('.dropdown-toggle')) return;

      const wrapper = document.createElement('span');
      wrapper.className = WRAPPER_CLASS;

      BUTTONS.forEach(({ label, keyword }) => {
        const btn = document.createElement('button');
        btn.className = 'oa-info-btn';
        btn.textContent = label;
        btn.type = 'button';
        btn.title = keyword;

        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (btn.disabled || btn.classList.contains('is-success') || btn.classList.contains('is-error')) return;

          // 點擊當下再找選單：Turbo 可能已經把整列換掉
          const currentFirstRow = wrapper.closest('tr')?.previousElementSibling;
          const currentDropdown = currentFirstRow?.querySelector('td > .dropdown');
          if (!currentDropdown) return;

          btn.disabled = true;
          try {
            const item = await openMenuAndFindItem(currentDropdown, keyword);
            if (!item) {
              closeMenu(currentDropdown);
              console.warn('[OA Info Sending] 選單中找不到項目：', keyword);
              flashButton(btn, 'is-error', '<span class="material-icons" style="font-size:14px;vertical-align:middle;margin-right:2px;">error</span>找不到');
              return;
            }

            item.click();
            closeMenu(currentDropdown);
            flashButton(btn, 'is-success', '<span class="material-icons" style="font-size:14px;vertical-align:middle;margin-right:2px;">check</span>已寄送！');
          } finally {
            btn.disabled = false;
          }
        });

        btn.addEventListener('dblclick', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });

        wrapper.appendChild(btn);
      });

      secondTd.appendChild(wrapper);
    });
  }

  injectButtons();

  const observer = new MutationObserver((mutations) => {
    if (mutations.some(m => m.addedNodes.length > 0)) {
      injectButtons();
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener('turbo:load', injectButtons);
  document.addEventListener('turbo:render', injectButtons);
  document.addEventListener('turbo:frame-load', injectButtons);

  [500, 1000, 3000].forEach(delay => setTimeout(injectButtons, delay));
})();
