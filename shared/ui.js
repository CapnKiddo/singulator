/* Small interface helpers shared by both games: tabs, draggable card rails, arrow-key focus, the screen wipe, counting numbers. */
window.UI = (() => {
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, tapBuzz = () => { try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {} };
function tabs(root, key) {
  const ts = [...root.querySelectorAll('.tab')], bar = root.querySelector('.tabBar'); let cur = 0;
  const place = () => { const t = ts[cur]; if (t.offsetWidth) bar.style.transform = `translateX(${t.offsetLeft + 14}px) scaleX(${(t.offsetWidth - 28) / 100})`; };
  const pick = (i, quiet) => { const dir = i >= cur ? 28 : -28; cur = i; ts.forEach((t, j) => { t.setAttribute('aria-selected', j === i); t.tabIndex = j === i ? 0 : -1; const p = document.getElementById('pane-' + t.dataset.tab); p.style.setProperty('--dir', dir + 'px'); p.hidden = j !== i; }); place(); if (!quiet) { ts[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); root.dispatchEvent(new CustomEvent('tab', { detail: ts[i].dataset.tab })); } };
  ts.forEach((t, i) => { t.setAttribute('role', 'tab'); t.onclick = () => { tapBuzz(); pick(i); }; }); pick(0, true); addEventListener('resize', place); if (document.fonts) document.fonts.ready.then(place);
  return { place, pick: name => pick(Math.max(0, ts.findIndex(t => t.dataset.tab === name))), get now() { return ts[cur].dataset.tab; } };
}
function rail(el) { // drag with a mouse, scroll sideways with a wheel; touch scrolls natively
  let x0 = null, s0 = 0, moved = false, v = 0, lx = 0;
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button) return; x0 = lx = e.clientX; s0 = el.scrollLeft; moved = false; v = 0; });
  addEventListener('pointermove', e => { if (x0 === null) return; const d = e.clientX - x0; if (Math.abs(d) > 6 && !moved) { moved = true; el.classList.add('drag'); } if (moved) { el.scrollLeft = s0 - d; v = e.clientX - lx; lx = e.clientX; } });
  addEventListener('pointerup', () => { if (x0 === null) return; x0 = null; if (!moved) return; el.classList.remove('drag'); el.scrollBy({ left: -v * 14, behavior: 'smooth' }); });
  el.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  el.addEventListener('wheel', e => { if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); el.scrollLeft += e.deltaY; } }, { passive: false });
}
addEventListener('keydown', e => { // arrow keys walk through whatever menu is open
  if (!/^Arrow/.test(e.code) || /INPUT/.test(document.activeElement && document.activeElement.tagName)) return;
  const o = [...document.querySelectorAll('.overlay:not([hidden])')].pop(); if (!o) return;
  const L = [...o.querySelectorAll('button,a,summary,input')].filter(b => b.offsetParent && !b.disabled), a = document.activeElement, r = a && L.includes(a) ? a.getBoundingClientRect() : null; e.preventDefault();
  if (!r) { (o.querySelector('.run') && o.querySelector('.run').offsetParent ? o.querySelector('.run') : o.querySelector('.go') || L[0] || document.body).focus(); return; }
  const h = e.code === 'ArrowLeft' || e.code === 'ArrowRight', s = e.code === 'ArrowRight' || e.code === 'ArrowDown' ? 1 : -1; let best = null, bd = 1e9;
  for (const b of L) { if (b === a) continue; const q = b.getBoundingClientRect(), dx = q.left + q.width / 2 - r.left - r.width / 2, dy = q.top + q.height / 2 - r.top - r.height / 2, m = (h ? dx : dy) * s, c = Math.abs(h ? dy : dx); if (m < 4) continue; const d = m + c * (h ? 4 : 1.2); if (d < bd) { bd = d; best = b; } }
  if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' }); }
});
let busy = false, box = null;
function wipe(title, sub, fn) { // cover the screen, do the heavy work unseen, uncover
  if (busy) return; busy = true;
  if (!box) { box = document.createElement('div'); box.id = 'curtain'; box.innerHTML = '<i></i><i></i><div><b></b><span></span></div>'; document.body.append(box); }
  const [a, b, t] = box.children; t.children[0].textContent = title; t.children[1].textContent = sub || ''; box.classList.add('on'); tapBuzz();
  const X = p => `translateX(${p}%) skewX(-14deg)`, go = (el, f, to, d, dl) => el.animate([{ transform: X(f) }, { transform: X(to) }], { duration: calm ? 1 : d, delay: calm ? 0 : dl, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'both' });
  go(a, -135, 0, 340, 0); const inn = go(b, -135, 0, 340, 70), tx = t.animate([{ opacity: 0, transform: 'translateX(-40px)' }, { opacity: 1, transform: 'none' }], { duration: calm ? 1 : 260, delay: calm ? 0 : 220, easing: 'ease-out', fill: 'both' });
  const done = () => { box.classList.remove('on'); box.querySelectorAll('*').forEach(e => e.getAnimations().forEach(q => q.cancel())); busy = false; };
  Promise.all([inn.finished, tx.finished]).then(() => new Promise(r => setTimeout(r, calm ? 0 : 60))).then(() => { try { fn(); } catch (e) { done(); throw e; }
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm ? 1 : 160, fill: 'both' }); go(b, 0, 135, 380, 60); go(a, 0, 135, 380, 150).finished.then(done, done); }, calm ? 0 : 180))); });
}
function count(el, to, ms = 900) { if (calm || !(to > 0)) { el.textContent = to; return; } const t0 = performance.now(); (function f(now) { const k = Math.min(1, Math.max(0, (now - t0) / ms)); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 4))); if (k < 1) requestAnimationFrame(f); })(t0); }
const bump = el => { if (!calm && el.animate) el.animate([{ transform: 'scale(1.28)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
const put = (el, v) => { v = String(v); if (el.textContent !== v) { el.textContent = v; return true; } return false; };
const stars = n => [0, 1, 2].map(i => `<i class="${i < n ? '' : 'off'}" style="--n:${i}">★</i>`).join('');
return { tabs, rail, wipe, count, bump, put, stars, calm, get busy() { return busy; } };
})();
