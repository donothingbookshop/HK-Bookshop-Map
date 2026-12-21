/* 寄售管理：實際銷量、付款記錄、結算狀態、結算單同到期提醒。只讀取銷售紀錄，不改訂單或存貨。 */
const consignState = { list: [], payments: [], sales: [], alloc: {}, salesError: '', openPay: new Set(), statement: null };
const CONSIGN_PAY_METHODS = ['現金', '轉數快', '銀行轉帳', '其他'];
const CONSIGN_STATUSES = ['未結算', '部分結算', '已結算', '已退回貨品'];
function csMoney(n) { return 'HK$ ' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function consignSummary(c) { return ConsignCalc.summarize(c, consignState.alloc, consignState.payments); }

async function fetchConsignments() {
  const list = document.getElementById('consign-list');
  const [cRes, pRes, sRes] = await Promise.all([
    _supabase.from('consignments').select('*').order('created_at', { ascending: false }),
    _supabase.from('consignment_payments').select('*').order('paid_on', { ascending: false }).order('id', { ascending: false }),
    _supabase.rpc('consignment_sales')
  ]);
  if (cRes.error) { list.innerHTML = `<p class="text-red-600">載入失敗：${escHtml(cRes.error.message)}</p>`; return; }
  consignState.list = cRes.data || [];
  consignState.payments = pRes.error ? [] : (pRes.data || []);
  consignState.sales = sRes.error ? [] : (sRes.data || []);
  consignState.salesError = [pRes.error && '付款記錄', sRes.error && '銷售紀錄'].filter(Boolean).join('、');
  consignState.alloc = ConsignCalc.allocate(consignState.list, consignState.sales);
  consignCache = consignState.list;
  renderConsignments();
  fillStatementConsignors();
}

function renderConsignments() {
  const list = document.getElementById('consign-list');
  const today = ConsignCalc.hkDate(new Date());
  const warn = consignState.salesError ? `<p class="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2">未能讀取${escHtml(consignState.salesError)}，以下已售同已付數字可能唔準，請重新整理。</p>` : '';
  if (!consignState.list.length) { list.innerHTML = warn + '<p class="text-slate-400 italic">尚未開立任何寄售單。</p>'; return; }
  const cards = consignState.list.map(c => ({ c, s: consignSummary(c), ex: ConsignCalc.expiry(c.end_date, today) }));
  const recall = cards.filter(x => x.ex === 'expired' && x.s.left > 0 && x.s.status !== '已退回貨品');
  const banner = recall.length ? `<div id="consign-recall" role="alert" class="bg-red-50 border border-red-300 text-red-800 rounded-xl p-3">
      <p class="font-bold mb-1">⏰ ${recall.length} 張寄售單已過期但仲有剩貨，請通知寄售人取回：</p>
      <ul class="list-disc pl-4 space-y-0.5">${recall.map(x => `<li>${escHtml(x.c.consignor_name)}（${escHtml(x.c.consignment_no || '#' + x.c.id)}）· ${escHtml(x.c.end_date)} 到期 · 剩 ${x.s.left} 件${x.c.consignor_phone ? ' · ' + escHtml(x.c.consignor_phone) : ''}</li>`).join('')}</ul>
    </div>` : '';
  list.innerHTML = warn + banner + cards.map(({ c, s, ex }) => {
    const statusColor = s.status === '已結算' ? 'bg-emerald-100 text-emerald-800' : (s.status === '部分結算' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700');
    const exBadge = ex === 'expired' ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800">已過期</span>'
      : ex === 'soon' ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800">7 日內到期</span>' : '';
    const pays = consignState.payments.filter(p => p.consignment_id === c.id);
    const rows = s.items.map(i => `<tr class="border-b border-slate-100 align-top">
        <td class="py-1 pr-1">${escHtml(i.name)}${i.product_id ? '' : ' <span class="text-orange-600" title="未連結庫存，暫時按名稱對照銷售紀錄">（未連結）</span>'}${i.over ? ` <span class="text-red-600">（多賣 ${i.over}）</span>` : ''}</td>
        <td class="py-1 text-center">${i.qty}</td><td class="py-1 text-center font-semibold">${i.sold}</td><td class="py-1 text-center">${i.left}</td>
        <td class="py-1 text-right">${csMoney(i.soldAmount)}</td><td class="py-1 text-right">${csMoney(i.share)}</td></tr>`).join('');
    return `
    <div class="border rounded-xl p-3" data-consign="${c.id}">
      <div class="flex justify-between items-start gap-2">
        <div>
          <p class="font-bold text-slate-800">${escHtml(c.consignor_name)} <span class="text-[10px] text-slate-500">${escHtml(c.consignor_type || '')}</span></p>
          <p class="text-[11px] text-slate-500">${escHtml(c.consignment_no || ('#' + c.id))} · ${escHtml(c.branch || '—')}</p>
          <p class="text-[11px] text-slate-500">${escHtml(c.start_date || '—')} 至 ${escHtml(c.end_date || '—')}</p>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusColor}">${escHtml(s.status)}${c.status_manual ? '（人手）' : ''}</span>${exBadge}
        </div>
      </div>
      ${ex === 'expired' && s.left > 0 && s.status !== '已退回貨品' ? `<p class="mt-2 bg-red-50 border border-red-200 text-red-700 rounded-lg p-2 text-[11px]">寄售期已過，仲有 ${s.left} 件未賣出，請通知寄售人取回。</p>` : ''}
      <div class="overflow-x-auto mt-2"><table class="w-full" style="font-size:10px">
        <thead><tr class="text-left text-slate-500 border-b"><th class="pb-1">貨品</th><th class="pb-1 text-center">寄售</th><th class="pb-1 text-center">已售</th><th class="pb-1 text-center">剩餘</th><th class="pb-1 text-right">已售金額</th><th class="pb-1 text-right">應分寄售人</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="grid grid-cols-2 gap-1.5 mt-2 text-[11px]">
        <div class="bg-slate-50 border rounded-lg p-2">全數售出應付寄售人<br><span class="font-bold">${csMoney(s.fullPayable)}</span></div>
        <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-2 text-emerald-900">按實際銷量應付<br><span class="font-bold" data-due>${csMoney(s.duePayable)}</span></div>
        <div class="bg-slate-50 border rounded-lg p-2">已付<br><span class="font-bold" data-paid>${csMoney(s.paid)}</span></div>
        <div class="bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-900">${s.owing < 0 ? '多付' : '尚欠'}<br><span class="font-bold" data-owing>${csMoney(Math.abs(s.owing))}</span></div>
      </div>
      <details class="mt-2 border rounded-lg" data-pay="${c.id}" ${consignState.openPay.has(c.id) ? 'open' : ''}>
        <summary class="cursor-pointer px-2 py-1.5 font-semibold text-slate-700">💵 付款記錄（${pays.length}）</summary>
        <div class="px-2 pb-2 space-y-1.5">
          ${pays.map(p => `<div class="flex justify-between items-start gap-2 border-b border-slate-100 pb-1">
            <span>${escHtml(p.paid_on)} · <b>${csMoney(p.amount)}</b> · ${escHtml(p.method)}${p.note ? `<br><span class="text-slate-500">${escHtml(p.note)}</span>` : ''}</span>
            <span class="shrink-0"><button type="button" onclick="editConsignPayment(${p.id})" class="text-slate-600 underline mr-1">修改</button><button type="button" onclick="deleteConsignPayment(${p.id})" class="text-red-600 underline">刪除</button></span>
          </div>`).join('') || '<p class="text-slate-400 italic">未有付款記錄。</p>'}
          <form onsubmit="saveConsignPayment(event, ${c.id})" class="grid grid-cols-2 gap-1.5 pt-1">
            <input type="hidden" id="cp-id-${c.id}">
            <input type="date" id="cp-date-${c.id}" aria-label="付款日期" value="${today}" required class="border rounded px-2 py-1.5">
            <input type="number" id="cp-amount-${c.id}" aria-label="付款金額" placeholder="金額 HK$" min="0.01" step="0.01" required class="border rounded px-2 py-1.5">
            <select id="cp-method-${c.id}" aria-label="付款方式" class="border rounded px-2 py-1.5 bg-white">${CONSIGN_PAY_METHODS.map(m => `<option>${m}</option>`).join('')}</select>
            <input type="text" id="cp-note-${c.id}" aria-label="付款備註" placeholder="備註" class="border rounded px-2 py-1.5">
            <button type="submit" id="cp-save-${c.id}" class="col-span-2 bg-emerald-700 text-white rounded py-1.5 font-semibold">加入付款記錄</button>
          </form>
        </div>
      </details>
      <div class="flex flex-wrap items-center gap-1.5 mt-2">
        <button onclick="downloadConsignPdf(${c.id})" class="bg-amber-900 text-white px-2 py-1 rounded text-[11px] font-semibold"><i class="fa-solid fa-file-pdf mr-1"></i>下載收據</button>
        <button onclick="editConsignment(${c.id})" class="bg-slate-100 border px-2 py-1 rounded text-[11px] font-semibold">編輯</button>
        <select aria-label="結算狀態" onchange="setConsignStatus(${c.id}, this.value)" class="border rounded px-1.5 py-1 bg-white text-[11px]">
          <option value="auto" ${c.status_manual ? '' : 'selected'}>自動：${escHtml(s.autoStatus)}</option>
          ${CONSIGN_STATUSES.map(v => `<option value="${v}" ${c.status_manual && c.settlement_status === v ? 'selected' : ''}>人手：${v}</option>`).join('')}
        </select>
        <button onclick="deleteConsignment(${c.id})" class="text-red-600 px-2 py-1 rounded text-[11px] font-semibold">刪除</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('details[data-pay]').forEach(d => d.addEventListener('toggle', () => {
    const id = Number(d.dataset.pay);
    if (d.open) consignState.openPay.add(id); else consignState.openPay.delete(id);
  }));
}

// 自動模式下，把按金額判斷嘅狀態寫返寄售單，等 PDF 寄售單都一致。
async function syncConsignStatus(id) {
  const c = consignState.list.find(x => x.id === id);
  if (!c || c.status_manual) return;
  const auto = consignSummary(c).autoStatus;
  if (c.settlement_status === auto) return;
  const { error } = await _supabase.from('consignments').update({ settlement_status: auto }).eq('id', id);
  if (!error) c.settlement_status = auto;
}

async function setConsignStatus(id, value) {
  const c = consignState.list.find(x => x.id === id);
  if (!c) return;
  const manual = value !== 'auto';
  const status = manual ? value : consignSummary({ ...c, status_manual: false }).autoStatus;
  const { data, error } = await _supabase.from('consignments').update({ settlement_status: status, status_manual: manual }).eq('id', id).select();
  if (error || !data || !data.length) alert('更新失敗：' + (error ? error.message : '你冇寄售管理嘅修改權限。'));
  await fetchConsignments();
}

async function saveConsignPayment(e, cid) {
  e.preventDefault();
  const pid = document.getElementById(`cp-id-${cid}`).value;
  const amount = Number(document.getElementById(`cp-amount-${cid}`).value);
  if (!(amount > 0)) { alert('請輸入付款金額。'); return; }
  const payload = {
    consignment_id: cid,
    paid_on: document.getElementById(`cp-date-${cid}`).value,
    amount,
    method: document.getElementById(`cp-method-${cid}`).value,
    note: document.getElementById(`cp-note-${cid}`).value.trim() || null
  };
  const res = pid
    ? await _supabase.from('consignment_payments').update(payload).eq('id', pid).select()
    : await _supabase.from('consignment_payments').insert([payload]).select();
  if (res.error || !res.data || !res.data.length) { alert('儲存付款記錄失敗：' + (res.error ? res.error.message : '你冇寄售管理嘅修改權限。')); return; }
  consignState.openPay.add(cid);
  await fetchConsignments();
  await syncConsignStatus(cid);
  renderConsignments();
  renderStatement();
}

function editConsignPayment(pid) {
  const p = consignState.payments.find(x => x.id === pid);
  if (!p) return;
  const cid = p.consignment_id;
  document.getElementById(`cp-id-${cid}`).value = p.id;
  document.getElementById(`cp-date-${cid}`).value = p.paid_on;
  document.getElementById(`cp-amount-${cid}`).value = p.amount;
  document.getElementById(`cp-method-${cid}`).value = CONSIGN_PAY_METHODS.includes(p.method) ? p.method : '其他';
  document.getElementById(`cp-note-${cid}`).value = p.note || '';
  document.getElementById(`cp-save-${cid}`).textContent = '儲存修改';
  document.getElementById(`cp-amount-${cid}`).focus();
}

async function deleteConsignPayment(pid) {
  const p = consignState.payments.find(x => x.id === pid);
  if (!p || !confirm(`確定刪除 ${p.paid_on} 嘅 ${csMoney(p.amount)} 付款記錄？`)) return;
  const { data, error } = await _supabase.from('consignment_payments').delete().eq('id', pid).select();
  if (error || !data || !data.length) { alert('刪除失敗：' + (error ? error.message : '你冇寄售管理嘅修改權限。')); return; }
  await fetchConsignments();
  await syncConsignStatus(p.consignment_id);
  renderConsignments();
  renderStatement();
}

// --- 結算單 ---
function fillStatementConsignors() {
  const sel = document.getElementById('cs-name');
  if (!sel) return;
  const keep = sel.value;
  const names = [...new Set(consignState.list.map(c => (c.consignor_name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-HK'));
  sel.innerHTML = '<option value="">請揀寄售人…</option>' + names.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
  if (names.includes(keep)) sel.value = keep;
  if (!document.getElementById('cs-from').value && !document.getElementById('cs-to').value) setStatementRange('last');
  else renderStatement();
}

function setStatementRange(which) {
  const [y, m] = ConsignCalc.hkDate(new Date()).split('-').map(Number);
  const first = which === 'last' ? new Date(Date.UTC(y, m - 2, 1)) : new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  document.getElementById('cs-from').value = first.toISOString().slice(0, 10);
  document.getElementById('cs-to').value = last.toISOString().slice(0, 10);
  renderStatement();
}

function statementHtml(st) {
  const rows = st.rows.map(r => `<tr class="border-b border-slate-100">
      <td class="py-1">${escHtml(r.name)}<br><span class="text-slate-400">${escHtml(r.category)} · ${escHtml(r.consignment_no)}</span></td>
      <td class="py-1 text-center">${r.qty}</td><td class="py-1 text-right">${csMoney(r.price)}</td>
      <td class="py-1 text-center">${r.share_pct}%</td><td class="py-1 text-right">${csMoney(r.share)}</td></tr>`).join('')
    || '<tr><td colspan="5" class="py-2 text-center text-slate-400">期內未有銷售。</td></tr>';
  const pays = st.payments.map(p => `<p>${escHtml(p.paid_on)} · ${csMoney(p.amount)} · ${escHtml(p.method)}${p.note ? ' · ' + escHtml(p.note) : ''}</p>`).join('') || '<p class="text-slate-400">期內未有付款。</p>';
  return `<div class="border-t border-b py-3 mb-3"><table class="w-full" style="font-size:10px">
      <thead><tr class="border-b text-left text-slate-500"><th class="pb-1">貨品</th><th class="pb-1 text-center">數量</th><th class="pb-1 text-right">售價</th><th class="pb-1 text-center">分成</th><th class="pb-1 text-right">應分金額</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="text-xs mb-3"><p class="font-bold mb-1">期內付款記錄</p><div class="text-slate-600 space-y-0.5" style="font-size:10px">${pays}</div></div>
    <div class="space-y-1 text-xs text-right mb-4">
      <p>期內售出：${st.qty} 件 · 銷售額 ${csMoney(st.sales)}</p>
      <p class="text-emerald-700">期內應分寄售人：<span class="font-bold">${csMoney(st.share)}</span></p>
      <p>期內已付：<span class="font-bold">${csMoney(st.paid)}</span></p>
      <p>期內${st.owing < 0 ? '多付' : '尚欠'}：<span class="font-bold">${csMoney(Math.abs(st.owing))}</span></p>
      <p class="text-amber-800">截至期末累計${st.totalOwing < 0 ? '多付' : '尚欠'}：<span class="font-bold">${csMoney(Math.abs(st.totalOwing))}</span></p>
    </div>`;
}

function renderStatement() {
  const box = document.getElementById('cs-preview');
  if (!box) return;
  const name = document.getElementById('cs-name').value, from = document.getElementById('cs-from').value, to = document.getElementById('cs-to').value;
  document.getElementById('cs-pdf-btn').disabled = !name;
  consignState.statement = null;
  if (!name) { box.innerHTML = '<p class="text-slate-400 italic">揀寄售人同日期範圍，就會列出期內賣咗乜同應付金額。</p>'; return; }
  if (from && to && from > to) { box.innerHTML = '<p class="text-red-600">開始日期唔可以遲過結束日期。</p>'; document.getElementById('cs-pdf-btn').disabled = true; return; }
  const st = ConsignCalc.statement(consignState.list, consignState.alloc, consignState.payments, name, from, to);
  consignState.statement = { st, name, from, to };
  box.innerHTML = statementHtml(st);
}

function downloadStatementPdf() {
  const cur = consignState.statement;
  if (!cur) { alert('請先揀寄售人。'); return; }
  const c = consignState.list.find(x => (x.consignor_name || '').trim() === cur.name) || {};
  document.getElementById('spdf-date').innerText = ConsignCalc.hkDate(new Date());
  document.getElementById('spdf-name').innerText = cur.name;
  document.getElementById('spdf-type').innerText = c.consignor_type || '';
  document.getElementById('spdf-contact').innerText = [c.consignor_phone, c.consignor_email].filter(Boolean).join(' / ') || '未提供';
  document.getElementById('spdf-period').innerText = `${cur.from || '—'} 至 ${cur.to || '—'}`;
  document.getElementById('spdf-body').innerHTML = statementHtml(cur.st);
  savePdfSafely('consign-statement-pdf-template', `consignment_statement_${cur.name}_${cur.from || 'start'}_${cur.to || 'now'}.pdf`.replace(/[\\/:*?"<>|\s]+/g, '_'), 'a4');
}
