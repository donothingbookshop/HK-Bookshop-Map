let ebookRows = [];
async function fetchEbooks() {
  const list = document.getElementById('admin-ebook-list');
  list.textContent = '正在載入…';
  try {
    ebookRows = [];
    for (let offset = 0; ; offset += 500) {
      const {data,error} = await _supabase.from('ebook_recommendations').select('*').order('sort_order').order('id').range(offset,offset+499);
      if (error) throw error;
      ebookRows.push(...data);
      if (data.length < 500) break;
    }
    const esc = EbookCatalog.escape;
    list.innerHTML = ebookRows.map(b => `<div class="border rounded-xl p-3 flex flex-wrap gap-3 items-center"><div class="flex-1 min-w-0"><b>${esc(b.title)}</b><p class="text-xs">${esc(b.author)} · 排序 ${b.sort_order} · ${b.active?'上架':'已下架'}</p></div><button type="button" onclick="editEbook(${b.id})" class="border rounded px-3 py-2">編輯</button><button type="button" onclick="toggleEbook(${b.id})" class="border rounded px-3 py-2">${b.active?'下架':'上架'}</button><button type="button" onclick="deleteEbook(${b.id})" class="border rounded px-3 py-2">刪除</button></div>`).join('') || '暫無電子書推薦。';
  } catch (_) { list.innerHTML = '<p>未能載入，請確認你有此版面的權限。<button onclick="fetchEbooks()">重新載入</button></p>'; }
}
function resetEbookForm() {
  document.getElementById('ebook-form').reset();
  document.getElementById('eb-id').value = '';
  document.getElementById('eb-form-title').textContent = '新增電子書推薦';
  document.getElementById('eb-message').textContent = '';
}
function editEbook(id) {
  const b = ebookRows.find(b => b.id === id); if (!b) return;
  document.getElementById('eb-cover-file').value = '';
  for (const [field,key] of [['id','id'],['title','title'],['author','author'],['cover','cover_url'],['url','book_url'],['sort','sort_order']]) document.getElementById('eb-'+field).value = b[key] ?? '';
  document.getElementById('eb-active').checked = b.active;
  document.getElementById('eb-form-title').textContent = '編輯電子書推薦';
  document.getElementById('ebook-form').scrollIntoView({block:'start'});
}
function ebookCoverSize(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('無法讀取封面尺寸。');
  const scale = Math.min(1, 640 / Math.max(width, height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
async function uploadEbookCover(file) {
  if (permOf('ebooks') !== 'edit') throw new Error('你只有查看權限。');
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('封面請選 JPG、PNG 或 WebP 圖片。');
  if (file.size > 10*1024*1024) throw new Error('封面圖片不可超過 10 MB。');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch (_) { throw new Error('無法讀取圖片，請選另一張封面。'); }
  let blob;
  try {
    const size = ebookCoverSize(bitmap.width,bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('未能處理封面，請換個瀏覽器再試。');
    context.fillStyle = '#ffffff'; context.fillRect(0,0,size.width,size.height);
    context.drawImage(bitmap,0,0,size.width,size.height);
    for (const quality of [0.8,0.65,0.5]) {
      blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',quality));
      if (blob && blob.size <= 200*1024) break;
    }
    if (!blob || blob.size > 200*1024) throw new Error('未能壓縮封面，請選另一張圖片。');
  } finally { bitmap.close(); }
  const ext = blob.type === 'image/webp' ? 'webp' : 'png';
  const name = `ebooks/upload-${crypto.randomUUID()}.${ext}`;
  const {error} = await _supabase.storage.from('images').upload(name,blob,{contentType:blob.type,cacheControl:'31536000',upsert:false});
  if (error) throw new Error('封面上載失敗，請確認編輯權限及網絡後再試。');
  return EbookCatalog.imageUrl(_supabase.storage.from('images').getPublicUrl(name).data.publicUrl);
}
async function saveEbook(event) {
  event.preventDefault();
  if (permOf('ebooks') !== 'edit') return alert('你只有查看權限。');
  const button = document.getElementById('eb-save'), msg = document.getElementById('eb-message');
  if (button.disabled) return;
  button.disabled = true; msg.textContent = '正在儲存…';
  try {
    const g = key => document.getElementById('eb-'+key).value.trim();
    const row = {title:g('title'),author:g('author'),cover_url:EbookCatalog.imageUrl(g('cover')),book_url:EbookCatalog.affiliateUrl(g('url')),sort_order:Number(g('sort') || 0),active:document.getElementById('eb-active').checked};
    if (!row.title || !Number.isSafeInteger(row.sort_order)) throw new Error('請填寫書名及有效排序數字。');
    const file = document.getElementById('eb-cover-file')?.files?.[0];
    if (file) {
      msg.textContent = '正在壓縮及上載封面…';
      row.cover_url = await uploadEbookCover(file);
      document.getElementById('eb-cover').value = row.cover_url;
      document.getElementById('eb-cover-file').value = '';
    }
    const id = g('id');
    const {data,error} = id ? await _supabase.from('ebook_recommendations').update(row).eq('id',Number(id)).select('id') : await _supabase.from('ebook_recommendations').insert(row).select('id');
    if (error || !data?.length) throw new Error('未能儲存，請確認編輯權限後重試。');
    resetEbookForm(); msg.textContent = '✓ 已儲存；公開書單重新載入後會更新。';
    await fetchEbooks();
  } catch (e) { msg.textContent = e.message || '儲存失敗，請重試。'; }
  finally { button.disabled = false; }
}
async function toggleEbook(id) {
  if (permOf('ebooks') !== 'edit') return alert('你只有查看權限。');
  const b = ebookRows.find(b => b.id === id); if (!b) return;
  const {data,error} = await _supabase.from('ebook_recommendations').update({active:!b.active}).eq('id',id).select('id');
  if (error || !data?.length) return alert('更新失敗，請確認編輯權限。');
  await fetchEbooks();
}
async function deleteEbook(id) {
  if (permOf('ebooks') !== 'edit') return alert('你只有查看權限。');
  if (!confirm('確定刪除此電子書推薦？')) return;
  const {data,error} = await _supabase.from('ebook_recommendations').delete().eq('id',id).select('id');
  if (error || !data?.length) return alert('刪除失敗，請確認編輯權限。');
  if (document.getElementById('eb-id').value === String(id)) resetEbookForm();
  await fetchEbooks();
}
