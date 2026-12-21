/* Works out consignment sales, settlement amounts, expiry and statements from read-only sale lines. */
(function (root) {
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const norm = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const itemsOf = c => (Array.isArray(c && c.items) ? c.items : []);
  const keyOf = (c, idx) => c.id + ':' + idx;

  function hkDate(d) {
    const t = d instanceof Date ? d : new Date(d);
    if (isNaN(t)) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  }

  // Linked stock IDs decide the match when both sides have one; otherwise the exact name does.
  function matches(item, sale) {
    const ip = Number(item.product_id) || 0, sp = Number(sale.product_id) || 0;
    if (ip && sp) return ip === sp;
    const n = norm(item.name);
    return n !== '' && n === norm(sale.item_name);
  }

  // Each sold unit goes to the earliest consignment that had started and still has stock left,
  // so one sale is never counted on two consignment sheets.
  function allocate(consignments, sales) {
    const slots = [];
    (consignments || []).forEach(c => itemsOf(c).forEach((it, idx) => slots.push({
      key: keyOf(c, idx), c, it, cap: Number(it.qty) || 0, sold: 0, amount: 0, lines: []
    })));
    slots.sort((a, b) => String(a.c.start_date || '').localeCompare(String(b.c.start_date || '')) || (a.c.id - b.c.id));
    const add = (slot, sale, date, q) => {
      const price = Number(sale.price) || 0;
      slot.sold += q; slot.amount += q * price;
      slot.lines.push({ date, sold_at: sale.sold_at, qty: q, price, source: sale.source || '', ref: sale.ref || '', branch: sale.branch || '' });
    };
    (sales || []).slice().sort((a, b) => new Date(a.sold_at) - new Date(b.sold_at)).forEach(sale => {
      let rem = Number(sale.qty) || 0;
      if (rem <= 0) return;
      const date = hkDate(sale.sold_at);
      const elig = slots.filter(s => matches(s.it, sale) && (!s.c.start_date || !date || s.c.start_date <= date));
      if (!elig.length) return;
      for (const s of elig) {
        const free = s.cap - s.sold;
        if (free <= 0) continue;
        const take = Math.min(free, rem);
        add(s, sale, date, take); rem -= take;
        if (rem <= 0) break;
      }
      if (rem > 0) add(elig[elig.length - 1], sale, date, rem);
    });
    const out = {};
    slots.forEach(s => { out[s.key] = { sold: s.sold, amount: r2(s.amount), lines: s.lines }; });
    return out;
  }

  function autoStatus(due, paid) {
    if (!(paid > 0)) return '未結算';
    return paid + 0.005 < due ? '部分結算' : '已結算';
  }

  function summarize(c, alloc, payments) {
    let full = 0, due = 0, soldAmount = 0, left = 0, consigned = 0, sold = 0;
    const items = itemsOf(c).map((it, idx) => {
      const a = (alloc && alloc[keyOf(c, idx)]) || { sold: 0, amount: 0, lines: [] };
      const qty = Number(it.qty) || 0, pct = Number(it.share_pct) || 0;
      const share = a.amount * pct / 100;
      full += (Number(it.price) || 0) * qty * pct / 100;
      due += share; soldAmount += a.amount; consigned += qty; sold += a.sold;
      left += Math.max(0, qty - a.sold);
      return { ...it, qty, sold: a.sold, left: Math.max(0, qty - a.sold), over: Math.max(0, a.sold - qty), soldAmount: r2(a.amount), share: r2(share), lines: a.lines };
    });
    const paid = r2((payments || []).filter(p => p.consignment_id === c.id).reduce((n, p) => n + (Number(p.amount) || 0), 0));
    due = r2(due);
    const auto = autoStatus(due, paid);
    return {
      items, consigned, sold, left, soldAmount: r2(soldAmount), fullPayable: r2(full), duePayable: due, paid,
      owing: r2(due - paid), autoStatus: auto, status: c.status_manual ? (c.settlement_status || auto) : auto
    };
  }

  function expiry(endDate, today) {
    if (!endDate) return null;
    if (endDate < today) return 'expired';
    const days = Math.round((Date.parse(endDate) - Date.parse(today)) / 86400000);
    return days <= 7 ? 'soon' : null;
  }

  function statement(consignments, alloc, payments, name, from, to) {
    const inRange = d => (!from || d >= from) && (!to || d <= to);
    const upTo = d => !to || d <= to;
    const cs = (consignments || []).filter(c => norm(c.consignor_name) === norm(name));
    const ids = new Set(cs.map(c => c.id));
    const rows = [];
    let sales = 0, share = 0, shareToDate = 0;
    cs.forEach(c => itemsOf(c).forEach((it, idx) => {
      const a = (alloc && alloc[keyOf(c, idx)]) || { lines: [] };
      const pct = Number(it.share_pct) || 0;
      const byPrice = new Map();
      a.lines.forEach(l => {
        if (upTo(l.date)) shareToDate += l.qty * l.price * pct / 100;
        if (!inRange(l.date)) return;
        byPrice.set(l.price, (byPrice.get(l.price) || 0) + l.qty);
      });
      byPrice.forEach((qty, price) => {
        const amount = qty * price, s = amount * pct / 100;
        sales += amount; share += s;
        rows.push({ consignment_no: c.consignment_no || ('#' + c.id), category: it.category === '文創' ? '文創' : '書籍', name: it.name, qty, price, share_pct: pct, amount: r2(amount), share: r2(s) });
      });
    }));
    const mine = (payments || []).filter(p => ids.has(p.consignment_id));
    const paidRows = mine.filter(p => inRange(p.paid_on)).sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)));
    const paid = paidRows.reduce((n, p) => n + (Number(p.amount) || 0), 0);
    const paidToDate = mine.filter(p => upTo(p.paid_on)).reduce((n, p) => n + (Number(p.amount) || 0), 0);
    return {
      rows, payments: paidRows, qty: rows.reduce((n, r) => n + r.qty, 0), sales: r2(sales), share: r2(share), paid: r2(paid),
      owing: r2(share - paid), totalOwing: r2(shareToDate - paidToDate)
    };
  }

  const api = { hkDate, matches, allocate, autoStatus, summarize, expiry, statement, r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ConsignCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
