/* Shared by the GitHub Pages shop and administration. */
window.EbookCatalog = {
  affiliateUrl(value) {
    const u = new URL(String(value).trim());
    if (u.protocol !== 'https:' || u.hostname !== '3ook.com' || u.port || u.username || u.password || u.pathname === '/' || /^\/store\/?$/.test(u.pathname)) throw new Error('請輸入個別書籍的 https://3ook.com 連結，唔係全站網址。');
    if (u.pathname.startsWith('/s/')) {
      if (!/^\/s\/[^/@]+@donothingbookshop$/i.test(u.pathname)) throw new Error('請貼上屬於 @donothingbookshop 的完整書籍分享連結。');
      return u.href;
    }
    for (const key of [...u.searchParams.keys()]) if (key.toLowerCase() === 'from') u.searchParams.delete(key);
    u.searchParams.set('FROM', '@DONOTHINGBOOKSHOP');
    return u.href;
  },
  imageUrl(value) {
    if (!String(value).trim()) return '';
    const u = new URL(String(value).trim());
    if (u.protocol !== 'https:' || u.username || u.password) throw new Error('封面請使用 HTTPS 圖片連結。');
    return u.href;
  },
  escape(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
};
async function loadEbookShelf() {
  const grid = document.getElementById('ebook-grid');
  if (!grid) return;
  grid.textContent = '正在載入電子書單…';
  try {
    let books = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await _supabase.from('ebook_recommendations').select('id,title,author,cover_url,book_url').eq('active', true).order('sort_order').order('id').range(offset, offset + 499);
      if (error) throw error;
      books.push(...data);
      if (data.length < 500) break;
    }
    document.getElementById('ebook-heading').textContent = `📱 店長選讀・3ook 香港電子書單（共 ${books.length} 本精選）`;
    const esc = EbookCatalog.escape;
    grid.innerHTML = books.map(b => {
      try {
        const url = EbookCatalog.affiliateUrl(b.book_url), cover = EbookCatalog.imageUrl(b.cover_url);
        return `<a href="${esc(url)}" target="_blank" rel="noopener sponsored" class="ebook-card">${cover ? `<img src="${esc(cover)}" alt="${esc(b.title)} 封面" loading="lazy" width="150" height="210">` : '<div style="aspect-ratio:5/7;display:grid;place-items:center">電子書</div>'}<span class="ebook-t">${esc(b.title)}</span><span class="ebook-a">${esc(b.author)}</span><span class="ebook-go">前往 3ook 購買 ↗</span></a>`;
      } catch (_) { return ''; }
    }).join('');
    if (!books.length) grid.textContent = '更多店長選讀將陸續更新。';
  } catch (_) {
    grid.innerHTML = '<p>暫時未能載入電子書單。<button type="button" onclick="loadEbookShelf()">重新載入</button></p>';
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadEbookShelf); else loadEbookShelf();
