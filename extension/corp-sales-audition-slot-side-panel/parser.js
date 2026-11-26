// 解析 Corp「線上試聽邀約統計列表」(/sales/audition_status) 頁面的 HTML
// 規則：
// - 課程類型選項來自 select#select_courses（排除 value="all"）
// - 主表每一列 <tr class="course course_<類型>">，以 class 判斷類型，不用班級名稱猜
// - 星期分區由「週X」表頭列開頭，表頭其後每格對應一個日期（可能為空白）
// - 每個日期在資料列中佔 2 格：[狀態/負責業務, 人數 td.num]
// - td.num.disabled ＝ 已停班；td.num.num-max ＝ 額滿（不能只看紅色）
// - 容量取自班級名稱結尾括號內數字，例如「…Ｂ教室(8)」

const AuditionParser = (() => {
  const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

  function toHalfWidth(str) {
    return str.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** 從頁面取出課程類型選項：[{ value, text }] */
  function parseCourseOptions(doc) {
    const select = doc.querySelector('#select_courses');
    if (!select) return null;
    return [...select.options]
      .filter((o) => o.value && o.value !== 'all')
      .map((o) => ({ value: o.value, text: o.textContent.trim() }));
  }

  /** 從班級名稱取出教室代號，例如「線上麥思數學體驗課＿Ｂ教室(8)」→「B」 */
  function parseRoom(className) {
    const m = toHalfWidth(className).match(/([A-Za-z])\s*教室/);
    return m ? m[1].toUpperCase() : '';
  }

  /**
   * 解析單月頁面的所有場次
   * @param {Document} doc
   * @param {number} year 該頁面的年份（表頭只有月日）
   * @returns {Array<{date:string, month:number, day:number, weekday:string, time:string,
   *   className:string, room:string, type:string, count:number, capacity:number,
   *   remaining:number, stopped:boolean, full:boolean, staff:string}>}
   */
  function parseSlots(doc, year) {
    const table = doc.querySelector('table');
    if (!table) return null;

    const slots = [];
    let headerDates = [];
    let weekday = '';

    for (const row of table.querySelectorAll('tr')) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      const first = cells[0].textContent.trim();

      // 星期分區表頭：「週二 | (空白) | 12月01日 | 12月08日 …」
      if (!row.classList.contains('course') && /^週[一二三四五六日]/.test(first)) {
        weekday = first.charAt(1);
        headerDates = cells.slice(1).map((c) => {
          const m = c.textContent.match(/(\d{1,2})月(\d{1,2})日/);
          return m ? { month: +m[1], day: +m[2] } : null;
        });
        continue;
      }

      if (!row.classList.contains('course')) continue;
      const typeClass = [...row.classList].find((c) => c.startsWith('course_'));
      if (!typeClass) continue;

      const type = typeClass.slice('course_'.length);
      const time = first;
      const className = cells[1].textContent.trim().replace(/\s+/g, ' ');
      const capMatch = className.match(/\((\d+)\)\s*$/);
      const capacity = capMatch ? +capMatch[1] : NaN;
      const room = parseRoom(className);

      for (let k = 0; k < headerDates.length; k++) {
        const hd = headerDates[k];
        const staffCell = cells[2 + 2 * k];
        const numCell = cells[3 + 2 * k];
        if (!hd || !numCell || !numCell.classList.contains('num')) continue;

        const count = parseInt(numCell.textContent.trim(), 10);
        if (Number.isNaN(count)) continue;

        slots.push({
          date: `${year}-${pad2(hd.month)}-${pad2(hd.day)}`,
          month: hd.month,
          day: hd.day,
          weekday,
          time,
          className,
          room,
          type,
          count,
          capacity,
          remaining: capacity - count,
          stopped: numCell.classList.contains('disabled'),
          full: numCell.classList.contains('num-max'),
          staff: staffCell ? staffCell.textContent.trim() : '',
        });
      }
    }
    return slots;
  }

  return { WEEKDAYS, parseCourseOptions, parseSlots, parseRoom, pad2 };
})();
