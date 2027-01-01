/* Safety net shared by both games: the microphone, the Android back button, lost graphics, failed loading, and saved data.
 * Load this first, so it can also report that something after it didn't load. */
window.SAFE = (() => {
const UA = navigator.userAgent, ANDROID = /Android/.test(UA), IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const wait = ms => new Promise(r => setTimeout(r, ms));
const inApp = () => { try { return matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches && !document.fullscreenElement; } catch (e) { return false; } };
let H = {}, ready = false;

/* ---------------- a message with buttons, above everything ---------------- */
let bar = null, barKey = '';
function notice(key, text, buttons = []) {
  if (!bar) {
    const css = document.createElement('style'); css.textContent = '#safeBar{position:fixed;z-index:99;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translateX(-50%);width:min(560px,calc(100vw - 24px));box-sizing:border-box;padding:16px 18px;border-radius:18px;background:#1b1f3a;color:#fff6e8;font:500 17px/1.35 "Chakra Petch",system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.5)}#safeBar[hidden]{display:none}#safeBar div{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}#safeBar button{font:700 17px/1 "Chakra Petch",system-ui,sans-serif;min-height:46px;padding:0 20px;border:0;border-radius:13px;background:#ffc24d;color:#241503;cursor:pointer}#safeBar button+button{background:#39406b;color:#fff6e8}';
    document.head.append(css); bar = document.createElement('section'); bar.id = 'safeBar'; bar.setAttribute('role', 'alert'); document.body.append(bar);
  }
  barKey = key; const row = document.createElement('div');
  for (const [label, fn] of buttons) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { clear(key); if (fn) fn(); }; row.append(b); }
  bar.replaceChildren(document.createTextNode(text), ...(buttons.length ? [row] : [])); bar.hidden = false;
}
function clear(key) { if (bar && !bar.hidden && (!key || barKey === key)) bar.hidden = true; }

/* ---------------- loading and graphics ---------------- */
const reload = ['Reload', () => location.reload()];
function broken(text) { const go = () => notice('load', text, [reload]); if (document.body) go(); else addEventListener('DOMContentLoaded', go); }
addEventListener('error', e => {
  if (ready) return; const t = e.target;
  if (t && t.tagName === 'SCRIPT') broken('Part of the game didn’t load. Check your connection, then reload.');
  else if (t === window && !(bar && !bar.hidden)) broken('The game couldn’t start its 3D graphics here. Close other tabs or apps and reload. If it keeps happening, update your browser or try another one.');
}, true);
function graphics(canvas) { // phones can take the graphics away from a page, mostly while it is in the background
  canvas.addEventListener('webglcontextlost', () => { if (H.halt) H.halt(); notice('gl', 'Your device stopped the graphics. Your progress is saved. Reload to keep playing.', [reload]); });
}

/* ---------------- microphone ---------------- */
const RAW = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
let live = null, opening = null, zeroAt = 0, wokeAt = 0;
const err = (name, m) => Object.assign(new Error(m || name), { name });
async function ask() {
  const md = navigator.mediaDevices; if (!md || !md.getUserMedia) throw err('NoMicSupport');
  try { return await md.getUserMedia(RAW); }
  catch (e) {
    if (e.name === 'OverconstrainedError') return md.getUserMedia({ audio: true });
    if (e.name === 'NotReadableError' || e.name === 'AbortError') { await wait(700); return md.getUserMedia(RAW); } // often still being let go by another app
    throw e;
  }
}
function wire(stream, AC, opts) {
  const ctx = new AC(opts);
  try {
    const src = ctx.createMediaStreamSource(stream), hp = ctx.createBiquadFilter(), an = ctx.createAnalyser(); hp.type = 'highpass'; hp.frequency.value = 55;
    an.fftSize = ctx.sampleRate > 100000 ? 8192 : ctx.sampleRate > 50000 ? 4096 : 2048; an.smoothingTimeConstant = 0; // the same slice of time whatever the sound card runs at
    src.connect(hp); hp.connect(an); return { ctx, analyser: an, src };
  } catch (e) { ctx.close(); throw e; }
}
function shut() { const m = live; live = null; zeroAt = 0; if (!m) return; m.track.onended = null; m.stream.getTracks().forEach(t => t.stop()); m.ctx.close().catch(() => {}); }
async function open() {
  shut(); const stream = await ask(); let g;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; g = wire(stream, AC);
    if (g.ctx.sampleRate > 50000) try { const h = wire(stream, AC, { sampleRate: 48000 }); g.ctx.close(); g = h; } catch (e) {} // studio sound cards: ask for a normal rate, which is far less work
  } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
  const track = stream.getAudioTracks()[0], me = live = { stream, track, ...g };
  track.onended = () => { if (live === me) { shut(); if (H.micLost) H.micLost(); } }; // a call, an unplugged headset, or permission taken away
  await Promise.race([g.ctx.resume(), wait(1500)]); return me;
}
const mic = () => live && live.track.readyState === 'live' ? Promise.resolve(live) : opening || (opening = open().finally(() => { opening = null; }));
const micOn = () => !!(live && live.ctx.state === 'running');
function wake() { if (live && live.ctx.state !== 'running' && live.ctx.state !== 'closed') live.ctx.resume().catch(() => {}); if (H.sound) { const c = H.sound(); if (c && c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => {}); } }
function micTick(now, silent) { // call with every slice of sound. Exact zeros mean a muted microphone: a quiet room is never perfectly silent
  if (!silent) { if (zeroAt) { zeroAt = 0; clear('mute'); } return; }
  if (!zeroAt) zeroAt = now; else if (zeroAt > 0 && now - zeroAt > 4000) { zeroAt = -1; notice('mute', `Your microphone is on, but it’s completely silent. Check that it isn’t muted${ANDROID ? ' in your phone’s quick settings' : ' on your headset or computer'}.`, [['Try again', () => { shut(); if (H.micLost) H.micLost(); }], [`Use ${H.hand}`, H.byHand], ['Dismiss']]); }
}
function micStalled(now) { if (now - wokeAt > 1000) { wokeAt = now; wake(); } }
const EMBED = /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|Snapchat|Twitter|LinkedInApp|Pinterest|; wv\)/.test(UA); // a link opened inside another app: no address bar, and often no microphone
function micError(e) {
  const n = e && e.name, by = H.hand ? `, or play with ${H.hand}` : '';
  if (EMBED && ['NoMicSupport', 'TypeError', 'NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(n)) return `The browser inside this app is blocking the microphone. Open singulator.co in ${IOS ? 'Safari' : 'Chrome'} instead: look for “Open in ${IOS ? 'Safari' : 'Chrome'}” or “Open in browser” in this app’s menu${by}.`;
  if (n === 'NoMicSupport' || n === 'TypeError') return `This browser can’t use the microphone. Open singulator.co in ${IOS ? 'Safari' : 'Chrome'} to play with your voice${by}.`;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return (ANDROID && inApp() ? 'The microphone is blocked. Press and hold the Singulator icon on your home screen, tap Site settings, and allow the microphone. If it’s already allowed there, allow it for Chrome in your phone’s Settings too'
    : ANDROID ? 'The microphone is blocked. Tap the icon beside the web address, then Permissions, and allow the microphone. If it’s already allowed there, allow it for your browser in your phone’s Settings too'
    : IOS ? 'The microphone is blocked. Reload the page and tap Allow when asked. If you aren’t asked, open Settings, then Apps, then Safari, then Microphone'
    : 'The microphone is blocked. Click the icon beside the web address, allow the microphone, and try again') + `${by}.`;
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return `No microphone was found. Plug one in and try again${by}.`;
  if (n === 'NotReadableError' || n === 'AbortError') return `Another app is using the microphone, maybe a call. Close it and try again${by}.`;
  return `The microphone didn’t start (${n || 'unknown problem'}). Try again${by}.`;
}
/* Asks for the microphone every time a game is opened, whatever was answered before. The browser shows its own box only while it has
 * no saved answer, and never again after a block, so this question comes first and says what to do in each case. */
let askBox = null;
function askMic({ title, text, yes, no }) {
  const o = askBox = document.createElement('div'), tag = (t, txt, cls) => { const e = document.createElement(t); e.textContent = txt; if (cls) e.className = cls; return e; };
  o.id = 'micAsk'; o.className = 'overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-labelledby', 'micAskT');
  const card = tag('div', '', 'card'), h = tag('h2', title), p = tag('p', text), row = tag('div', '', 'btns'), on = tag('button', 'Turn on microphone', 'go big'), by = tag('button', `Use ${H.hand}`, 'go alt'), later = tag('button', 'See how to play first', 'go alt small later');
  h.id = 'micAskT'; row.append(on, by); card.append(h, p, row, later); o.append(card); document.body.append(o);
  const shut = fn => () => { closeAsk(); if (fn) fn(); }; on.onclick = shut(yes); by.onclick = shut(no); later.onclick = shut();
  const say = state => { if (state === 'denied') { p.textContent = micError({ name: 'NotAllowedError' }); on.textContent = 'Try again'; } else { p.textContent = text + (state === 'prompt' ? ' Your phone or browser will ask too, so tap Allow there.' : ''); on.textContent = 'Turn on microphone'; } };
  try { navigator.permissions.query({ name: 'microphone' }).then(s => { say(s.state); s.onchange = () => say(s.state); }).catch(() => {}); } catch (e) {}
}
function closeAsk() { if (askBox) askBox.remove(); askBox = null; }
document.addEventListener('pointerdown', wake, true); document.addEventListener('keydown', wake, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

/* ---------------- back button ---------------- */
// Away from the home screen of a game there is always one spare history entry, so "back" steps back inside the game instead of closing it.
const spare = () => !!(history.state && history.state.spare);
function arm() { if (H.home && !H.home() && !spare()) try { history.pushState({ spare: 1 }, ''); } catch (e) {} }
document.addEventListener('click', () => setTimeout(arm, 0), true);
addEventListener('popstate', () => { if (spare() || !H.back) return; if (H.home()) history.back(); else { H.back(); arm(); } });

/* ---------------- saved data ---------------- */
function save(key, value) {
  const s = JSON.stringify(value);
  try { localStorage.setItem(key, s); return true; } catch (e) {}
  try { Object.keys(localStorage).filter(k => k.startsWith('voxwing.ghost:')).forEach(k => localStorage.removeItem(k)); localStorage.setItem(key, s); return true; } catch (e) { return false; } // full: old replays matter least
}
let kept = false;
function keep() { if (kept || /Firefox/.test(UA)) return; kept = true; try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {} } // ask the browser not to clear saves when space runs low
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v), num = v => typeof v === 'number' && isFinite(v);
const like = (v, d) => typeof d === 'number' ? num(v) : isObj(d) ? isObj(v) : typeof v === typeof d;
function profile(p, def) { // a saved voice profile with anything damaged left out, so it can never stop the game from starting
  if (!isObj(p)) return {}; const out = {};
  for (const k of Object.keys(p)) if (k in def && like(p[k], def[k])) out[k] = p[k];
  if (out.steer && out.steer !== 'vowel' && out.steer !== 'pitch') delete out.steer;
  const row = a => Array.isArray(a) && a.length === 12 && a.every(num), T = {}; for (const k of Object.keys(out.takes || {})) { const t = out.takes[k]; if (isObj(t) && row(t.m) && row(t.v)) T[k] = t; }
  out.takes = T; out.refV = Object.fromEntries(Object.entries(out.refV || {}).filter(e => num(e[1]))); out.loudV = Object.fromEntries(Object.entries(out.loudV || {}).filter(e => num(e[1])));
  const whole = ['ooo', 'aah', 'eee'].every(v => T[v] && num(out.refV[v])), cal = out.cal || {}; out.cal = { vowel: !!cal.vowel && whole, pitch: !!cal.pitch }; return out;
}
const records = o => isObj(o) ? Object.fromEntries(Object.entries(o).filter(e => isObj(e[1]))) : {};

return { init(h) { H = h; ready = true; clear('load'); }, notice, clear, graphics, mic, micOn, micTick, micStalled, micError, askMic, wake, arm, save, keep, profile, records, get showing() { return bar && !bar.hidden ? barKey : ''; } };
})();
