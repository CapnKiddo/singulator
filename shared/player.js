/* One player for both games: the name, the voice setup, and who is playing on this device. Used by the front page, Flight and Racing.
 * It keeps using the places Flight always saved to (voxwing.pilots, voxwing.profile:NAME), so nobody loses anything.
 * Racing's own feel settings (sensitivity, swap, tricks, corner help) stay in racing.feel:NAME, because speed and height want different settings. */
window.PLAYER = (() => {
const MAX = 8, LEN = 14, VOWEL_VER = 4, PITCH_VER = 2, UNNAMED = 'Me', FEEL = ['volSens', 'invert', 'tricks', 'help'];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v), num = v => typeof v === 'number' && isFinite(v);
const get = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const set = (k, v) => { if (window.SAFE) return SAFE.save(k, v); try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const del = k => { try { localStorage.removeItem(k); } catch (e) {} };
const obj = k => { const o = get(k, null); return isObj(o) ? o : {}; };
const PILOTS = 'voxwing.pilots', voiceKey = n => 'voxwing.profile:' + n, tutKey = n => 'voxwing.tutDone:' + n, feelKey = n => 'racing.feel:' + n;

/* ---------------- names ---------------- */
const FIRST = ['Brave', 'Breezy', 'Bright', 'Cheeky', 'Cosmic', 'Daring', 'Dizzy', 'Fuzzy', 'Golden', 'Happy', 'Jazzy', 'Jolly', 'Lucky', 'Mellow', 'Mighty', 'Neon', 'Peppy', 'Rapid', 'Silver', 'Snappy', 'Sunny', 'Turbo', 'Wild', 'Zippy'];
const LAST = ['Badger', 'Bear', 'Comet', 'Cricket', 'Dolphin', 'Falcon', 'Fox', 'Gecko', 'Heron', 'Koala', 'Lark', 'Lynx', 'Otter', 'Owl', 'Panda', 'Parrot', 'Penguin', 'Puffin', 'Robin', 'Seal', 'Tiger', 'Toucan', 'Walrus', 'Wren'];
const rnd = n => Math.floor(Math.random() * n), madeUp = () => { for (;;) { const n = `${FIRST[rnd(FIRST.length)]} ${LAST[rnd(LAST.length)]}`; if (n.length <= LEN) return n; } };
// Words that can't be in a name, scrambled (rot13) so they don't sit here in plain sight. ANYWHERE also catches them inside a longer word; ALONE only as a whole word, because real names contain them.
const plain = s => s.split(' ').map(w => w.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)));
const ANYWHERE = plain('shpx phag avttre avttn snttbg ovgpu juber fyhg chffl ergneq uvgyre nffubyr qvpxurnq obyybpxf cravf intvan oybjwbo znfgheong zbyrfg crqbcuvy ohyyfuvg fuvgurnq fuvggl zbgureshp wvmm qvyqb wnpxnff qhzonff pbpxfhpxre genaal'), ALONE = plain('nff nefr fuvg fuvgf qvpx qvpxf pbpx pbpxf gvg gvgf phz nany frk frkl cbea encr encvfg anmv anmvf snt sntf xvxr fcvp puvax pbba cnxv jbt qlxr gjng jnax jnaxre crqb xxx xlf fhvpvqr ubzb');
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i', 'к': 'k' };
const stretchy = w => [...w.matchAll(/(.)\1*/g)].map(m => `${m[1]}{${m[0].length},}`).join(''); // also matches the word with letters repeated
const anywhere = new RegExp(ANYWHERE.map(stretchy).join('|')), alone = new RegExp(`^(${ALONE.map(stretchy).join('|')})$`);
function rude(s) {
  const base = s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/./gu, c => LEET[c] || c).replace(/['’]/g, ''), words = base.split(/[^\p{L}]+/u).filter(Boolean), all = words.join('');
  return anywhere.test(all) || alone.test(all) || words.some(w => alone.test(w));
}
const tidy = s => String(s).normalize('NFKC').replace(/’/g, "'").trim().replace(/\s+/g, ' ');
function problem(s) { // why a name can't be used, or '' if it can
  if (!s) return 'Type a name first.';
  if ([...s].length > LEN) return `Names can have up to ${LEN} letters.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '-]*$/u.test(s) || /\p{M}{3}|[\u115F\u1160\u3164\uFFA0]/u.test(s)) return 'Use only letters, numbers, spaces and dashes.';
  if (s.replace(/\P{N}/gu, '').length > 4) return 'Use four numbers at most. Never put a phone number in your name.';
  return rude(s) ? 'That name isn’t allowed. Try another one.' : '';
}
const okName = s => typeof s === 'string' && s.length <= 40 && tidy(s) === s && !problem(s); // for names that arrive from other phones

/* ---------------- who is playing ---------------- */
const whole = p => ['ooo', 'aah', 'eee'].every(v => isObj(p.takes) && p.takes[v] && isObj(p.refV) && num(p.refV[v]));
const isReady = p => isObj(p) && isObj(p.cal) && !!(p.cal.vowel && p.vowelCalVer === VOWEL_VER && whole(p) || p.cal.pitch && p.pitchCalVer === PITCH_VER);
const data = (p => isObj(p) && Array.isArray(p.names) && p.names.length && p.names.every(n => typeof n === 'string') && p.names.includes(p.active) ? p : null)(get(PILOTS, null)) || (() => {
  if (get('voxwing.profile', null)) set(voiceKey(UNNAMED), obj('voxwing.profile')); if (get('voxwing.tutDone', false)) set(tutKey(UNNAMED), true); // saves from before there were players
  return { names: [UNNAMED], active: UNNAMED };
})();
// ok: the names that were typed or confirmed after we said that friends online will see them. Older names never leave the device until then.
if (!Array.isArray(data.ok)) data.ok = [];
const write = () => set(PILOTS, data);
if (!get('racing.joined', false)) { // Racing used to keep a voice setup of its own: bring it over once, for whoever is playing now
  const own = get('racing.profile', null), n = data.active;
  if (isObj(own)) {
    const now = obj(voiceKey(n)), pick = (o, yes) => Object.fromEntries(Object.entries(o).filter(([k]) => FEEL.includes(k) === yes));
    if (!isReady(now) && isReady(own)) set(voiceKey(n), { ...pick(own, false), ...pick(now, true) });
    set(feelKey(n), pick(own, true));
  }
  set('racing.joined', true);
}
write();
const voice = game => ({ ...obj(voiceKey(data.active)), ...(game === 'racing' ? obj(feelKey(data.active)) : {}) });
function saveVoice(game, p) {
  if (game !== 'racing') return set(voiceKey(data.active), { ...obj(voiceKey(data.active)), ...p });
  const v = { ...p }, f = {}; for (const k of FEEL) if (k in v) { f[k] = v[k]; delete v[k]; }
  set(feelKey(data.active), f); return set(voiceKey(data.active), { ...obj(voiceKey(data.active)), ...v });
}
let spareName = (n => okName(n) ? n : '')(get('singulator.netname', '')) || madeUp(); // online name for someone who hasn't chosen one
const confirmed = () => data.ok.includes(data.active) && okName(data.active);
const online = () => { if (confirmed()) return data.active; set('singulator.netname', spareName); return spareName; };
const taken = (n, but) => data.names.some(x => x !== but && x.toLowerCase() === n.toLowerCase());
function rename(old, n) {
  if (n !== old) {
    for (const k of [voiceKey, tutKey, feelKey]) { const v = get(k(old), null); if (v !== null && !set(k(n), v)) return 'There’s no room left to save on this device.'; }
    data.names = data.names.map(x => x === old ? n : x); if (data.active === old) data.active = n; data.ok = data.ok.filter(x => x !== old);
  }
  if (!data.ok.includes(n)) data.ok.push(n); write(); if (n !== old) for (const k of [voiceKey, tutKey, feelKey]) del(k(old)); return '';
}

/* ---------------- the player screen ---------------- */
let H = {}, box = null, card = null, view = 'list', target = null, done = null, armed = null, only = false;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const btn = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
const CSS = `#players{position:fixed;inset:0;z-index:7;display:flex;padding:max(16px,env(safe-area-inset-top,0px)) max(20px,env(safe-area-inset-right,0px)) max(16px,env(safe-area-inset-bottom,0px)) max(20px,env(safe-area-inset-left,0px));color:#fff6ea;font:500 16px/1.45 "Chakra Petch",system-ui,sans-serif}
#players[hidden]{display:none}#players::before{content:"";position:absolute;inset:0;z-index:-1;background:rgba(10,15,34,.93)}
#players .plCard{width:min(560px,100%);max-height:100%;margin:auto;overflow:auto;scrollbar-width:none;touch-action:pan-y;display:flex;flex-direction:column;gap:16px;padding:4px}
#players h2{margin:0;font-weight:700;font-size:30px;line-height:1.1;letter-spacing:0}#players p{margin:0;color:#c9cfe2;font-size:16px}#players a{color:#6fd3ff}
#players .plList{display:flex;flex-direction:column;gap:8px}#players .plOne{display:flex;align-items:center;gap:8px;border-radius:14px;background:rgba(255,246,234,.09);padding:6px 8px 6px 0;flex-wrap:wrap}
#players .plOne.on{box-shadow:0 0 0 3px #ffb347 inset}#players .plWho{flex:1 1 110px;min-width:0;min-height:52px;text-align:left;background:none;border:0;color:inherit;font:inherit;padding:4px 4px 4px 16px;cursor:pointer;display:block}
#players .plWho b{display:block;font-size:20px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#players .plWho span{font-size:14px;color:#c9cfe2}
#players .plBtn{min-height:44px;padding:0 12px;border:0;border-radius:12px;background:rgba(255,246,234,.17);color:#fff6ea;font:600 15px "Chakra Petch",system-ui,sans-serif;cursor:pointer}
#players .plBtn.sure{background:#ff7a6b;color:#2a0703}#players .plBtn.main{background:#ffb347;color:#241503;font-weight:700}#players .plBtn.big{min-height:50px;font-size:17px;padding:0 22px;border-radius:14px}
#players .plRow{display:flex;gap:10px;flex-wrap:wrap}#players input{flex:1 1 200px;min-width:0;min-height:50px;padding:0 16px;border:0;border-radius:14px;background:rgba(255,246,234,.17);color:#fff6ea;font:600 18px "Chakra Petch",system-ui,sans-serif;-webkit-user-select:text;user-select:text}
@media (max-width:520px){#players .plWho{flex-basis:100%;min-height:0}#players .plWho+.plBtn{margin-left:16px}#players .plOne{padding-bottom:12px}}
#players .plErr{color:#fff6ea;background:rgba(255,90,80,.22);border-radius:12px;padding:12px 14px}#players :focus-visible{outline:3px solid #6fd3ff;outline-offset:2px}`;
function build() {
  if (box) return; const css = el('style'); css.textContent = CSS; document.head.append(css);
  box = el('div', 'overlay'); box.id = 'players'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Players'); card = el('div', 'plCard'); box.append(card); document.body.append(box);
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); back(); } });
}
function draw() {
  if (view === 'list') {
    const list = el('div', 'plList');
    for (const n of data.names) {
      const on = n === data.active, row = el('div', 'plOne' + (on ? ' on' : '')), who = btn('plWho', undefined, () => choose(n)); who.append(el('b', '', n), el('span', '', `${isReady(get(voiceKey(n), null)) ? 'Voice ready ✓' : 'Voice not set up yet'}${on ? ' · playing now' : ''}`)); if (on) who.setAttribute('aria-current', 'true');
      row.append(who, btn('plBtn' + (n === UNNAMED ? ' main' : ''), n === UNNAMED ? 'Add your name' : 'Rename', () => { view = 'name'; target = n; draw(); }));
      if (data.names.length > 1) row.append(btn('plBtn' + (armed === n ? ' sure' : ''), armed === n ? 'Tap again' : 'Remove', () => { if (armed !== n) { armed = n; draw(); } else drop(n); }));
      list.append(row);
    }
    const foot = el('div', 'plRow'); foot.append(btn('plBtn main big', 'Done', close)); if (data.names.length < MAX) foot.append(btn('plBtn big', 'Add a player', () => { view = 'name'; target = null; draw(); }));
    card.replaceChildren(el('h2', '', 'Who’s playing?'), el('p', '', 'Your name and voice setup work in both Flight and Racing. Add a player for each person who shares this device.'), list, foot); return;
  }
  const inp = el('input'), err = el('p', 'plErr'), row = el('div', 'plRow'), foot = el('div', 'plRow'), rules = el('p', '', 'Friends in your online rooms will see this name. Use a nickname, not your full name. By saving, you agree to the '), a = el('a', '', 'name rules');
  Object.assign(a, { href: '/privacy.html#names', target: '_blank', rel: 'noopener' }); rules.append(a, '.');
  Object.assign(inp, { id: 'playerName', maxLength: LEN, placeholder: 'Your name', autocomplete: 'off', spellcheck: false, value: target && target !== UNNAMED ? target : '' }); inp.setAttribute('aria-label', 'Your name'); inp.setAttribute('enterkeyhint', 'done');
  err.hidden = true; err.setAttribute('role', 'alert');
  const save = () => { const m = keep(tidy(inp.value)); if (m) { err.textContent = m; err.hidden = false; inp.focus(); } };
  inp.onkeydown = e => { if (e.key === 'Escape') return; e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(); } }; inp.onkeyup = e => e.stopPropagation();
  row.append(inp, btn('plBtn big', 'Surprise me', () => { inp.value = madeUp(); err.hidden = true; }));
  foot.append(btn('plBtn main big', 'Save', save), btn('plBtn big', 'Cancel', back));
  card.replaceChildren(el('h2', '', target ? 'What’s your name?' : 'Add a player'), row, err, rules, foot); inp.focus();
}
function keep(n) { // save the name on the form
  const m = problem(n); if (m) return m;
  if (taken(n, target)) return 'Someone on this device already has that name.';
  if (H.save) H.save();
  if (target) { const e = rename(target, n); if (e) return e; if (only) close(); else { view = 'list'; draw(); } }
  else { data.names.push(n); data.ok.push(n); data.active = n; write(); if (H.load) H.load(); hide(); changed(); }
  return '';
}
function choose(n) { if (n === data.active) return close(); if (H.save) H.save(); data.active = n; write(); if (H.load) H.load(); hide(); changed(); }
function drop(n) {
  const mine = data.active === n; data.names = data.names.filter(x => x !== n); data.ok = data.ok.filter(x => x !== n); if (mine) data.active = data.names[0]; write();
  for (const k of [voiceKey, tutKey, feelKey]) del(k(n)); if (mine && H.load) H.load(); armed = null; draw();
}
const hide = () => { box.hidden = true; armed = null; };
function changed() { if (H.changed) H.changed(); else if (done) done(); }
function close() { hide(); if (done) done(); }
function back() { if (!box || box.hidden) return false; if (view === 'name' && !only) { view = 'list'; draw(); } else close(); return true; }
function open(o = {}) { build(); done = o.done || null; only = !!o.name; view = only ? 'name' : 'list'; target = only ? data.active : null; armed = null; box.hidden = false; draw(); }

let left = ''; const seen = () => { try { return [PILOTS, voiceKey(data.active), feelKey(data.active)].map(k => localStorage.getItem(k)).join('|'); } catch (e) { return ''; } };
addEventListener('pagehide', () => { left = seen(); }); addEventListener('pageshow', e => { if (e.persisted && seen() !== left) location.reload(); }); // came back to a page that was asleep while the player changed

return { init(h) { H = h; }, data, voice, saveVoice, ready: n => isReady(get(voiceKey(n), null)), madeUp, okName, problem, tidy, online, confirmed, open, back, get label() { return data.active === UNNAMED ? 'Add your name' : `Player: ${data.active}`; }, get short() { return data.active === UNNAMED ? 'Add your name' : data.active; }, get showing() { return !!box && !box.hidden; } };
})();
