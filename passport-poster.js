/* Browser-only 9:16 walking-passport poster, drawn from shared palette tokens. */
(function () {
  const W = 1080, H = 1920;
  const serif = '"Noto Serif CJK TC", "Songti TC", "PMingLiU", serif';
  const sans = '"Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  function fit(ctx, t, max) { let s = String(t || ''); while (s.length > 1 && ctx.measureText(s).width > max) s = s.slice(0, -2) + '…'; return s; }
  async function render(p) {
    if (document.fonts?.ready) await document.fonts.ready;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); if (!x) throw new Error('圖片繪製暫不可用');
    const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
    x.fillStyle = col('--paper'); x.fillRect(0, 0, W, H);
    x.strokeStyle = col('--line'); x.lineWidth = 2; x.strokeRect(48, 48, W - 96, H - 96); x.strokeRect(62, 62, W - 124, H - 124);
    x.textAlign = 'center'; x.textBaseline = 'top';
    x.fillStyle = col('--muted-ink'); x.font = `32px ${sans}`; x.fillText('城市漫步手帳 · 香港文化地圖', W / 2, 140);
    x.fillStyle = col('--ink'); x.font = `bold 96px ${serif}`; x.fillText(p.title, W / 2, 230);
    x.fillStyle = col('--bookshop'); x.font = `bold 200px ${serif}`; x.fillText(String(p.count), W / 2, 380);
    x.fillStyle = col('--muted-ink'); x.font = `40px ${sans}`;
    x.fillText(`間書店 · ${p.regions} 個地區 · ${p.trails} 條路線走破`, W / 2, 620);
    const shown = p.shops.slice(0, 12), cols = 3, cw = 280, ch = 230, gx = (W - cols * cw) / 2, gy = 760;
    shown.forEach((s, i) => {
      const cx = gx + (i % cols) * cw + cw / 2, cy = gy + Math.floor(i / cols) * ch + ch / 2;
      x.save(); x.translate(cx, cy); x.rotate(((i * 37) % 7 - 3) * Math.PI / 180);
      x.strokeStyle = col(s.color) || col('--bookshop'); x.fillStyle = x.strokeStyle; x.lineWidth = 5;
      x.beginPath(); x.arc(0, 0, 100, 0, Math.PI * 2); x.stroke();
      x.lineWidth = 2; x.beginPath(); x.arc(0, 0, 86, 0, Math.PI * 2); x.stroke();
      x.textBaseline = 'middle'; x.font = `bold 30px ${serif}`; x.fillText(fit(x, s.name, 150), 0, -6);
      x.font = `22px ${sans}`; x.fillText(s.date, 0, 36); x.restore();
    });
    if (p.shops.length > 12) { x.fillStyle = col('--muted-ink'); x.font = `30px ${sans}`; x.fillText(`……還有 ${p.shops.length - 12} 間`, W / 2, 1700); }
    if (!p.shops.length) { x.fillStyle = col('--faint'); x.font = `36px ${sans}`; x.fillText('旅程即將開始，下一間書店見。', W / 2, 1100); }
    x.fillStyle = col('--bookshop'); x.fillRect(W / 2 - 6, 1760, 12, 40);
    x.fillStyle = col('--muted-ink'); x.font = `28px ${sans}`; x.fillText('donothing bookshop · hkcultureguide.com', W / 2, 1815);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('圖片繪製失敗')), 'image/png'));
  }
  window.PassportPoster = { render };
})();
