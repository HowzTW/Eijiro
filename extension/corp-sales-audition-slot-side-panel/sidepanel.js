const BASE_URL = 'https://corp.orangeapple.co/sales/audition_status';
const NEEDS = [1, 2, 3, 4];
const DEFAULT_NEED = 1;

const { WEEKDAYS, parseCourseOptions, parseSlots, pad2 } = AuditionParser;

const $ = (id) => document.getElementById(id);
const els = {
  rangeLabel: $('rangeLabel'),
  courseType: $('courseType'),
  weekdays: $('weekdays'),
  weekdayAll: $('weekdayAll'),
  weekdayNone: $('weekdayNone'),
  needs: $('needs'),
  queryBtn: $('queryBtn'),
  resetBtn: $('resetBtn'),
  resultCount: $('resultCount'),
  resultStatus: $('resultStatus'),
  resultHead: $('resultHead'),
  resultList: $('resultList'),
};

const state = {
  weekdays: new Set(WEEKDAYS),
  need: DEFAULT_NEED,
  // 所選課程類型各星期的時段：
  //   null      → 尚未選類型（不顯示時段，七天皆可點）
  //   'loading' → 正在抓取資料
  //   Map       → 星期 → 排序後的時段陣列（沒有場次的星期不在 Map 中）
  schedule: null,
};

// 每次查詢遞增，只採用最後一次查詢的結果
let querySeq = 0;

// ---------- 日期工具 ----------

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 當月、下月、下下月的 [{ year, month }] */
function targetMonths() {
  const now = new Date();
  return [0, 1, 2].map((offset) => {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
}

function monthUrl({ year, month }) {
  return `${BASE_URL}?date=${year}-${pad2(month)}-01`;
}

// ---------- 抓取與解析 ----------

class LoginRequiredError extends Error {}

async function fetchMonthDoc(ym) {
  const res = await fetch(monthUrl(ym), { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error(`讀取 ${ym.year}/${pad2(ym.month)} 失敗（HTTP ${res.status}）`);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // 被導向登入頁或其他頁面時，不會有課程類型選單
  if (!doc.querySelector('#select_courses')) throw new LoginRequiredError();
  return doc;
}

async function loadCourseOptions() {
  const select = els.courseType;
  try {
    const doc = await fetchMonthDoc(targetMonths()[0]);
    const options = parseCourseOptions(doc) || [];
    select.innerHTML = '';
    select.append(new Option('請選擇課程類型', ''));
    options.forEach((o) => select.append(new Option(o.text, o.value)));
    select.value = '';
    clearResults();
  } catch (err) {
    select.innerHTML = '';
    select.append(new Option('無法載入課程類型', ''));
    showMessage(errorText(err), true);
  }
}

function errorText(err) {
  if (err instanceof LoginRequiredError) {
    return '無法讀取 Corp 頁面，請先在 Chrome 登入 corp.orangeapple.co 後再試一次。';
  }
  if (err instanceof TypeError) {
    return '無法連線到 corp.orangeapple.co，請確認網路連線後再按「查詢」。';
  }
  return err && err.message ? err.message : '查詢失敗，請稍後再試。';
}

/** 抓取三個月並解析出所選類型、今天（含）以後的所有場次（含停班、額滿） */
async function fetchTypeSlots(type, today) {
  const months = targetMonths();
  const docs = await Promise.all(months.map(fetchMonthDoc));
  return docs
    .flatMap((doc, i) => parseSlots(doc, months[i].year) || [])
    .filter((s) => s.type === type && s.date >= today);
}

/** 各星期的時段：只要該時段有任何一天不是停班就列出 */
function buildSchedule(slots) {
  const map = new Map();
  slots
    .filter((s) => !s.stopped)
    .forEach((s) => {
      if (!map.has(s.weekday)) map.set(s.weekday, new Set());
      map.get(s.weekday).add(s.time);
    });
  const schedule = new Map();
  map.forEach((times, wd) => schedule.set(wd, [...times].sort()));
  return schedule;
}

/** 目前可選的星期（有場次者）；尚未有時段資料時七天皆可選 */
function enabledWeekdays() {
  if (state.schedule instanceof Map) return WEEKDAYS.filter((w) => state.schedule.has(w));
  return [...WEEKDAYS];
}

// ---------- 畫面：查詢條件 ----------

function renderChips() {
  const schedule = state.schedule;
  els.weekdays.innerHTML = '';
  WEEKDAYS.forEach((w) => {
    const col = document.createElement('div');
    col.className = 'wd-col';

    const disabled = schedule instanceof Map && !schedule.has(w);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (!disabled && state.weekdays.has(w) ? ' on' : '');
    btn.textContent = w;
    btn.dataset.weekday = w;
    btn.disabled = disabled;
    col.append(btn);

    if (schedule !== null) {
      const times = document.createElement('div');
      times.className = 'times';
      if (schedule === 'loading') {
        times.textContent = '…';
      } else {
        (schedule.get(w) || []).forEach((t) => {
          const line = document.createElement('div');
          line.textContent = t;
          times.append(line);
        });
      }
      col.append(times);
    }

    els.weekdays.append(col);
  });

  els.needs.innerHTML = '';
  NEEDS.forEach((n) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (state.need === n ? ' on' : '');
    btn.textContent = `${n} 人`;
    btn.dataset.need = String(n);
    els.needs.append(btn);
  });
}

function renderRangeLabel() {
  const months = targetMonths();
  const fmt = ({ year, month }) => `${year}/${pad2(month)}`;
  els.rangeLabel.textContent = `${fmt(months[0])} – ${fmt(months[2])}`;
}

// ---------- 畫面：查詢結果 ----------

function clearResults() {
  els.resultList.innerHTML = '';
  els.resultList.classList.remove('loading');
  els.resultHead.classList.add('hidden');
  els.resultCount.textContent = '';
  els.resultStatus.textContent = '';
}

function showMessage(text, isError = false) {
  els.resultHead.classList.add('hidden');
  els.resultList.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'message' + (isError ? ' error' : '');
  div.textContent = text;
  els.resultList.append(div);
}

function updatedStamp() {
  const now = new Date();
  return `更新於 ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
}

/**
 * @param {Array} slots 已篩選、排序的場次
 * @param {string} today 查詢當下的日期 YYYY-MM-DD
 * @param {number} need 需求人數；剩餘 ＝ 需求人數（報完即額滿）時以警示色顯示
 */
function renderResults(slots, today, need) {
  els.resultCount.textContent = `· ${slots.length} 場`;
  els.resultStatus.textContent = updatedStamp();

  if (!slots.length) {
    showMessage('沒有符合條件的場次');
    return;
  }

  els.resultHead.classList.remove('hidden');
  els.resultList.innerHTML = '';
  const frag = document.createDocumentFragment();
  slots.forEach((s) => {
    const row = document.createElement('div');
    const isToday = s.date === today;
    // today：當日場次（淺紅底）；last-seats：剩餘 ＝ 需求人數，報完即額滿（整列橘字）
    row.className =
      'row' + (isToday ? ' today' : '') + (s.remaining === need ? ' last-seats' : '');
    row.title = s.className;

    const date = document.createElement('span');
    date.className = 'date';
    date.textContent = `${pad2(s.month)}/${pad2(s.day)} `;
    const wd = document.createElement('span');
    wd.className = 'wd';
    wd.textContent = `(${s.weekday})`;
    date.append(wd);
    if (isToday) {
      const tag = document.createElement('span');
      tag.className = 'today-tag';
      tag.textContent = '今日';
      date.append(tag);
    }

    const time = document.createElement('span');
    time.textContent = s.time;

    const room = document.createElement('span');
    room.textContent = s.room ? `${s.room} 教室` : s.className;

    const usage = document.createElement('span');
    usage.className = 'right';
    usage.textContent = `${s.count}/${s.capacity}`;

    const remaining = document.createElement('span');
    remaining.className = 'remaining';
    remaining.textContent = String(s.remaining);

    row.append(date, time, room, usage, remaining);
    frag.append(row);
  });
  els.resultList.append(frag);
}

// ---------- 查詢 ----------

/**
 * 抓取三個月資料，更新各星期時段與按鈕狀態，再篩出結果
 * @param {{ typeChanged?: boolean }} opts typeChanged 為 true 時，星期重設為「有場次的星期全選」
 */
async function runQuery({ typeChanged = false } = {}) {
  const type = els.courseType.value;

  if (!type) {
    querySeq++; // 讓進行中的查詢結果作廢
    state.schedule = null;
    renderChips();
    clearResults();
    showMessage('請先選擇體驗課程類型', true);
    return;
  }

  // 已知有時段資料、且沒有勾任何星期時，不必抓取
  if (!typeChanged && state.schedule instanceof Map && !state.weekdays.size) {
    querySeq++;
    clearResults();
    showMessage(state.schedule.size ? '至少選擇一個星期' : '此課程類型在查詢期間沒有場次', true);
    return;
  }

  const seq = ++querySeq;
  // 換類型後的第一次查詢尚未完成就再次觸發時，仍視為換類型（星期要重設）
  if (state.schedule === 'loading') typeChanged = true;
  if (typeChanged) {
    state.schedule = 'loading';
    renderChips();
  }
  els.resultStatus.textContent = '查詢中…';
  els.resultList.classList.add('loading');

  try {
    // 「今天」以查詢當下的日期為準（篩選起點與當日標示共用）
    const today = todayStr();
    const typeSlots = await fetchTypeSlots(type, today);
    if (seq !== querySeq) return;

    // 更新各星期時段；沒有場次的星期一律不勾
    state.schedule = buildSchedule(typeSlots);
    const enabled = enabledWeekdays();
    if (typeChanged) {
      state.weekdays = new Set(enabled);
    } else {
      state.weekdays = new Set(enabled.filter((w) => state.weekdays.has(w)));
    }
    renderChips();
    els.resultList.classList.remove('loading');

    if (!enabled.length) {
      els.resultCount.textContent = '';
      els.resultStatus.textContent = updatedStamp();
      showMessage('此課程類型在查詢期間沒有場次');
      return;
    }
    if (!state.weekdays.size) {
      els.resultCount.textContent = '';
      els.resultStatus.textContent = '';
      showMessage('至少選擇一個星期', true);
      return;
    }

    const weekdays = state.weekdays;
    const need = state.need;
    const slots = typeSlots
      .filter((s) => weekdays.has(s.weekday) && !s.stopped && !s.full && s.remaining >= need)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time) ||
          a.room.localeCompare(b.room)
      );
    renderResults(slots, today, need);
  } catch (err) {
    if (seq !== querySeq) return;
    if (state.schedule === 'loading') {
      state.schedule = null;
      renderChips();
    }
    els.resultList.classList.remove('loading');
    els.resultCount.textContent = '';
    els.resultStatus.textContent = '';
    showMessage(errorText(err), true);
  }
}

function resetAll() {
  querySeq++;
  els.courseType.value = '';
  state.weekdays = new Set(WEEKDAYS);
  state.need = DEFAULT_NEED;
  state.schedule = null;
  renderChips();
  clearResults();
}

// 條件變動 → 自動查詢
function onConditionChanged() {
  renderChips();
  runQuery();
}

// ---------- 事件 ----------

els.courseType.addEventListener('change', () => runQuery({ typeChanged: true }));

els.weekdays.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-weekday]');
  if (!btn || btn.disabled) return;
  const w = btn.dataset.weekday;
  if (state.weekdays.has(w)) state.weekdays.delete(w);
  else state.weekdays.add(w);
  onConditionChanged();
});

els.weekdayAll.addEventListener('click', () => {
  state.weekdays = new Set(enabledWeekdays());
  onConditionChanged();
});

els.weekdayNone.addEventListener('click', () => {
  state.weekdays = new Set();
  onConditionChanged();
});

els.needs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-need]');
  if (!btn) return;
  state.need = Number(btn.dataset.need);
  onConditionChanged();
});

// 條件沒變也重新抓取，確保拿到後台最新資料；
// 若課程類型選單先前載入失敗，順便重新載入
els.queryBtn.addEventListener('click', async () => {
  if (els.courseType.options.length <= 1) {
    await loadCourseOptions();
  }
  runQuery();
});
els.resetBtn.addEventListener('click', resetAll);

// ---------- 初始化 ----------

renderRangeLabel();
renderChips();
loadCourseOptions();
