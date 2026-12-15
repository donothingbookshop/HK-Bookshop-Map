/* Reads free-text opening hours to tell visitors whether a Hong Kong bookshop is open today. */
(function (root) {
  const FLEX = /預約|不定|浮動|彈性|隨緣|偶爾|調整|會早或會遲|instagram|\big\b|ig開放|ig公布|專頁|社交|dm|致電確認|先致電|查閱|公布|先查看|確認當天|appointment|by appt/i;
  const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const EN = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
  const RANGE = /^(?:至|到|-|–|—|~|～|to)$/i;
  const MER = /^(上午|中午|下午|晚上|夜晚|朝早|早上|am|pm|a\.m\.|p\.m\.)$/i;

  function expand(list) {
    const out = new Set();
    for (let i = 0; i < list.length; i++) {
      const cur = list[i];
      if (cur.range && i > 0) { let d = list[i - 1].d; while (d !== cur.d) { d = d % 7 + 1; out.add(d % 7); } }
      out.add(cur.d % 7);
    }
    return out;
  }

  function daySpecs(t) {
    const specs = [];
    const cn = /(?:星期|週|周|禮拜)[一二三四五六日天](?:\s*(?:至|到|-|–|—|~|～|、|，|,|及|和|\/)?\s*(?:星期|週|周)?[一二三四五六日天])*/g;
    let m;
    while ((m = cn.exec(t))) {
      const parts = []; let range = false;
      for (const ch of m[0].replace(/星期|週|周|禮拜/g, '')) {
        if (CN[ch]) { parts.push({ d: CN[ch], range }); range = false; }
        else if (/[至到\-–—~～]/.test(ch)) range = true;
      }
      specs.push({ at: m.index, end: m.index + m[0].length, days: expand(parts) });
    }
    const en = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?(?:\s*(?:-|–|—|to|~|&|,|\/|and)\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?)*/gi;
    while ((m = en.exec(t))) {
      const parts = [];
      const re = /(-|–|—|to|~)|(mon|tue|wed|thu|fri|sat|sun)[a-z]*/gi; let x, range = false;
      while ((x = re.exec(m[0]))) { if (x[1]) range = true; else { parts.push({ d: EN[x[2].toLowerCase()], range }); range = false; } }
      specs.push({ at: m.index, end: m.index + m[0].length, days: expand(parts) });
    }
    const words = [[/平日|weekdays?/gi, [1, 2, 3, 4, 5]], [/週末|周末|weekends?/gi, [6, 0]], [/每日|每天|日日|daily|every ?day|無休/gi, [0, 1, 2, 3, 4, 5, 6]]];
    for (const [re, days] of words) while ((m = re.exec(t))) specs.push({ at: m.index, end: m.index + m[0].length, days: new Set(days) });
    return specs.sort((a, b) => a.at - b.at);
  }

  function toHour(h, min, mer, fallbackPm) {
    let v = Number(h) + (Number(min) || 0) / 60;
    const m = (mer || '').toLowerCase();
    if (/pm|p\.m\.|下午|晚上|夜晚/.test(m) && v < 12) v += 12;
    else if ((m === '中午' || m === 'nn') && v < 11) v += 12;
    else if (/am|a\.m\./.test(m) && v >= 12) v -= 12;
    else if (!m && fallbackPm) v += 12;
    return v;
  }

  function times(t) {
    const out = [];
    const mer = '(上午|中午|下午|晚上|夜晚|朝早|早上|am|pm|nn|a\\.m\\.|p\\.m\\.)?';
    const re = new RegExp(mer + '\\s*(\\d{1,2})(?:[:：.](\\d{2}))?\\s*' + mer + '\\s*(?:點)?\\s*(?:-|–|—|~|～|至|到|to)\\s*' + mer + '\\s*(\\d{1,2})(?:[:：.](\\d{2}))?\\s*' + mer + '\\s*(?:點)?', 'gi');
    let m;
    while ((m = re.exec(t))) {
      const sMer = m[1] || m[4], eMer = m[5] || m[8];
      const end = toHour(m[6], m[7], eMer, false);
      let start = toHour(m[2], m[3], sMer, false);
      if (!sMer && /pm|p\.m\.|下午|晚上|夜晚/i.test(eMer || '') && start + 12 < end) start += 12;
      let e = end; if (!eMer && e <= start && e + 12 <= 24) e += 12;
      if (start >= 0 && e <= 24 && e > start) out.push({ at: m.index, start, end: e });
    }
    return out;
  }

  function parse(text) {
    let t = String(text || '').normalize('NFKC').replace(/(^|[^\d:])(\d{2})(\d{2})(?=\s*[-–~至])/g, '$1$2:$3').replace(/(-|–|~|至)\s*(\d{2})(\d{2})(?!\d)/g, '$1$2:$3');
    t = t.split(/地下咖啡|咖啡店營業/)[0];
    const ranges = times(t); const specs = daySpecs(t);
    if (!ranges.length) return null;
    const closed = new Set();
    for (const s of specs) {
      const after = t.slice(s.end, s.end + 8), before = t.slice(Math.max(0, s.at - 8), s.at);
      if (/^\s*(?:及公眾假期)?\s*[:：]?\s*(休息|休|公休|close|closed|off)/i.test(after) || /(close|closed|休息)\s*[:：]?\s*$/i.test(before) || /逢\s*$/.test(before) && /^\s*(休|公休)/.test(after)) { s.closed = true; s.days.forEach(d => closed.add(d)); }
    }
    const open = specs.filter(s => !s.closed);
    const week = Array.from({ length: 7 }, () => []);
    const used = new Set();
    ranges.forEach((r, i) => {
      const prev = i ? ranges[i - 1].at : -1, next = ranges[i + 1] ? ranges[i + 1].at : Infinity;
      let ds = open.filter(s => s.at > prev && s.at < r.at && !used.has(s));
      if (!ds.length) ds = open.filter(s => s.at > r.at && s.at < next && !used.has(s));
      ds.forEach(s => used.add(s));
      const days = ds.length ? new Set(ds.flatMap(s => [...s.days])) : new Set([0, 1, 2, 3, 4, 5, 6]);
      days.forEach(d => { if (!closed.has(d)) week[d].push([r.start, r.end]); });
    });
    return week;
  }

  function hkNow(now) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Hong_Kong', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now || new Date());
    const g = k => p.find(x => x.type === k).value;
    return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')), hour: Number(g('hour')) + Number(g('minute')) / 60 };
  }
  const fmt = h => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

  /* kind: open | later | ended | closed | flex | unknown */
  function status(shop, now) {
    const text = String(shop && shop.opening_hours || '').trim();
    if (!text) return { kind: 'unknown', label: '未提供營業時間' };
    if (FLEX.test(text)) return { kind: 'flex', label: '不定時／預約制' };
    const week = parse(text);
    if (!week) return { kind: 'unknown', label: '營業時間待核對' };
    const { day, hour } = hkNow(now);
    const today = week[day];
    if (!today.length) return { kind: 'closed', label: '今日休息' };
    const cur = today.find(([s, e]) => hour >= s && hour < e);
    if (cur) return { kind: 'open', label: `營業中・至 ${fmt(cur[1])}` };
    const nxt = today.filter(([s]) => s > hour).sort((a, b) => a[0] - b[0])[0];
    if (nxt) return { kind: 'later', label: `今日 ${fmt(nxt[0])} 開門` };
    return { kind: 'ended', label: '今日已關門' };
  }

  const api = { status, parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShopHours = api;
})(typeof window !== 'undefined' ? window : globalThis);
