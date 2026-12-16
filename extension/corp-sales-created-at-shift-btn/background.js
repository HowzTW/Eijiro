/**
 * OA 創建時間 ±80日 批次變更：background service worker
 *
 * 批次處理結束時已不在使用者點擊的當下，頁面直接 window.open 可能被當成彈出視窗封鎖，
 * 因此由 content script 傳訊息過來，在這裡用 chrome.tabs.create 於原分頁右側開啟同網址的新分頁（背景開啟）。
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'oa-shift-open-tab' || !message.url) return;

  // 只開啟與原分頁同網站的網址
  let url;
  try {
    url = new URL(message.url);
  } catch (e) {
    sendResponse({ ok: false });
    return;
  }
  if (url.origin !== 'https://corp.orangeapple.co') {
    sendResponse({ ok: false });
    return;
  }

  const props = { url: url.href, active: false };
  if (sender.tab) {
    props.index = sender.tab.index + 1;
    props.openerTabId = sender.tab.id;
    props.windowId = sender.tab.windowId;
  }

  chrome.tabs.create(props)
    .then(() => sendResponse({ ok: true }))
    .catch(() => sendResponse({ ok: false }));
  return true; // 非同步回應
});
