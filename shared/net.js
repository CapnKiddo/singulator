/* Play with friends: private rooms for both games, joined by a code or a link.
 * Phones connect straight to each other (WebRTC, through PeerJS). The player who made the room is the hub and passes messages on.
 * What is sent: the player name (one the player chose to show, or a made-up one), a paint colour, where your car or plane is, and a random number for this visit. Never sound, never messages.
 * Everything that arrives is checked before use, because the other end could be anyone's code. */
window.NET = (() => {
const VER = 2, MAX = 6, ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ', LEN = 6, SEND_MS = 66;
const $ = id => document.getElementById(id), rnd = n => Math.floor(Math.random() * n);
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(v => typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e7);
const okCode = c => typeof c === 'string' && c.length === LEN && [...c].every(x => ABC.includes(x));
const peerId = code => 'singulator1-' + code; // stays the same, so a phone with an older version is told to reload instead of finding no room;

const SPARE = [0xff5a2c, 0x2f8cff, 0x35c46a, 0xffd23d, 0xff6bd6, 0x8b5cf6, 0xf2f2f7];
const near = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255)) < 110;
const KEY = [...crypto.getRandomValues(new Uint32Array(2))].map(x => x.toString(36)).join(''); // only so the host can tell a player who dropped out and came back from a new one
const KNOCKS = 12, FLOOD = 1200; // people at the door at once, and messages from one phone in a burst
function meter(most, perSec) { let left = most, at = performance.now(); return () => { const now = performance.now(); left = Math.min(most, left + (now - at) / 1000 * perSec); at = now; if (left < 1) return false; left--; return true; }; }
let H = null, R = null, pending = null, retries = 0, view = 'entry', note = '', timer = 0, sender = 0, lastTick = 0;

/* ---------------- connection ---------------- */
let lib = null;
function loadLib() {
  return lib || (lib = new Promise((ok, no) => { if (window.Peer) return ok(); const s = document.createElement('script'); s.src = '/vendor/peerjs.min.js'; s.onload = ok; s.onerror = () => { lib = null; no(new Error('offline')); }; document.head.append(s); }));
}
const RELAY = 'https://singulator-relay.singulator.workers.dev/'; // our own small Cloudflare Worker (relay/worker.js in the project files)
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }]; let ice = null, iceAt = 0;
async function getIce() { // a pass for the backup connection, for phones that can't reach each other directly. Without it rooms still work wherever a direct connection does
  if (ice && performance.now() - iceAt < 3600e3) return; const stop = new AbortController(), t = setTimeout(() => stop.abort(), 5000);
  try { const r = await fetch(RELAY, { signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'strict-origin' }), j = r.ok && await r.json(); if (j && Array.isArray(j.iceServers) && j.iceServers.length) { ice = j.iceServers; iceAt = performance.now(); } } catch (e) {} finally { clearTimeout(t); }
}
const peerOpts = () => ({ debug: 0, config: { iceServers: ice || STUN }, ...(window.SINGULATOR_PEER || {}) });
function newCode() { const b = new Uint32Array(LEN - 1); crypto.getRandomValues(b); return H.letter + [...b].map(x => ABC[x % ABC.length]).join(''); }
const put = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) {} };
const toAll = (m, but) => { for (const p of R.players.values()) if (p.conn && p.id !== but) put(p.conn, m); };
const roster = () => [...R.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, st: p.st }));
const roomMsg = () => ({ t: 'room', players: roster(), course: R.course, playing: R.playing });
const mine = () => ({ name: PLAYER.online(), color: H.color() });

function keepAlive(peer) { // the introduction server is only needed for people joining later, so quietly reconnect to it
  let wait = 1000; const mineNow = () => R && R.peer === peer && !peer.destroyed;
  peer.on('open', () => { wait = 1000; });
  let t = 0; const again = () => { clearTimeout(t); t = setTimeout(() => { if (!mineNow() || !peer.disconnected) return; try { peer.reconnect(); } catch (e) {} wait = Math.min(15000, wait * 1.6); again(); }, wait); };
  peer.on('disconnected', () => { if (mineNow() && R.host) { again(); render(); } }); peer.on('open', () => render());
}
let hidAt = 0;
document.addEventListener('visibilitychange', () => { // back from sending the code: the phone may have dropped the introduction server without telling us
  if (document.hidden) { hidAt = performance.now(); return; } const my = R; if (!my || !my.host || !my.live || my.peer.destroyed) return;
  if (!my.peer.disconnected && performance.now() - hidAt < 20000) return;
  try { if (!my.peer.disconnected) my.peer.disconnect(); my.peer.reconnect(); } catch (e) {} // friends already in the room stay connected
});
async function host() {
  show('busy', 'Making your room…');
  try { await Promise.all([loadLib(), getIce()]); } catch (e) { return fail('You seem to be offline. Check your connection and try again.'); } if (view !== 'busy' || R) return; // cancelled meanwhile
  const code = newCode(), peer = new Peer(peerId(code), peerOpts());
  R = { code, host: true, me: 0, next: 1, peer, players: new Map(), course: (H.courses()[0] || {}).id, playing: false, cfg: null, out: new Set(), known: new Set(), locked: false, knocks: 0 };
  R.players.set(0, { id: 0, ...mine(), st: 'room', last: 0 }); const my = R;
  const t = setTimeout(() => { if (R === my && !my.live) fail('The room service didn’t answer. Try again in a moment.'); }, 15000);
  peer.on('open', () => { if (R !== my) return; clearTimeout(t); if (!my.live) { my.live = true; beat(); show('room'); } });
  peer.on('connection', c => greet(c, my));
  peer.on('error', e => { if (R !== my || my.live) return; clearTimeout(t); if (e.type === 'unavailable-id') { drop(); host(); } else fail('Couldn’t reach the room service. Check your connection and try again.'); });
  keepAlive(peer);
}
function greet(c, my) { // host: someone is knocking
  let id = null, waiting = true; const settle = () => { if (waiting) { waiting = false; my.knocks--; clearTimeout(late); } };
  const shut = why => { settle(); put(c, { t: 'no', why }); setTimeout(() => c.close(), 500); };
  const gone = () => { settle(); if (R === my && id !== null) remove(id); };
  my.knocks++; const late = setTimeout(() => { settle(); c.close(); }, 20000); // connected but never said hello
  if (c.serialization !== 'json' || my.knocks > KNOCKS) { settle(); c.close(); return; }
  const flood = meter(FLOOD, FLOOD / 4), chatty = meter(60, 6); // far more than a real phone sends, even one that catches up after a pause
  c.on('data', m => {
    if (R !== my || !m || typeof m !== 'object') return;
    if (!flood()) { c.close(); return gone(); }
    if (id === null) {
      if (m.t !== 'hi') return;
      if (m.v !== VER) return shut('version'); const key = typeof m.k === 'string' && m.k.length < 32 ? m.k : null, old = key && [...R.players.values()].find(p => p.key === key); if (old) remove(old.id); if (key && my.out.has(key)) return shut('removed'); if (my.locked && !(key && my.known.has(key))) return shut('locked'); if (R.players.size >= MAX) return shut('full');
      if (typeof m.name !== 'string' || !int(m.color, 0, 0xffffff)) return shut('version');
      const want = PLAYER.okName(m.name) ? m.name : PLAYER.madeUp(), taken = n => [...R.players.values()].some(p => p.name.toLowerCase() === n.toLowerCase()); let name = want; for (let i = 2; taken(name); i++) { name = `${[...want].slice(0, 12).join('').trim()} ${i}`; if (!PLAYER.okName(name)) name = PLAYER.madeUp(); }
      let color = m.color; const used = [...R.players.values()].map(p => p.color); if (used.some(u => near(u, color))) color = SPARE.find(q => !used.some(u => near(u, q))) || color; // two cars in the same paint are hard to tell apart
      settle(); if (key) my.known.add(key); id = R.next++; R.players.set(id, { id, name, color, st: 'room', last: performance.now(), conn: c, key });
      put(c, { ...roomMsg(), t: 'in', id }); toAll(roomMsg(), id); render(); return;
    }
    const p = R.players.get(id); if (!p) return; p.last = performance.now();
    if (m.t === 's' && p.st !== 'room' && nums(m.d, H.size)) { p.d = m.d; H.state(id, m.d); }
    else if (m.t === 'e') { const e = okEvent(m.e); if (e && chatty() && p.st !== 'room') { toAll({ t: 'e', from: id, e }, id); H.event(id, e); } }
    else if (m.t === 'st' && ['room', 'ready', 'done'].includes(m.s)) { if (m.s !== p.st && chatty()) setSt(id, m.s); }
    else if (m.t === 'bye') remove(id);
  });
  c.on('close', gone); c.on('error', gone);
}
async function join(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!okCode(code)) return show('entry', `A room code has ${LEN} letters.`);
  if (code[0] !== H.letter) { const o = H.other; if (code[0] === o.letter) { location.href = `${o.path}?room=${code}`; return; } return show('entry', 'That code doesn’t match any room. Check it and try again.'); }
  show('busy', 'Joining…');
  try { await Promise.all([loadLib(), getIce()]); } catch (e) { return fail('You seem to be offline. Check your connection and try again.'); } if (view !== 'busy' || R) return; // cancelled meanwhile
  const peer = new Peer(peerOpts()), my = R = { code, host: false, me: null, peer, players: new Map(), course: null, playing: false };
  const t = setTimeout(() => { if (R === my && my.me === null) fail('Couldn’t connect to that room. If it keeps happening, try both being on the same Wi-Fi.'); }, 20000);
  peer.on('error', e => { if (R !== my || my.me !== null) return; clearTimeout(t); fail(e.type === 'peer-unavailable' ? 'No open room has that code. Ask your friend to check it.' : 'Couldn’t reach the room service. Check your connection and try again.'); });
  peer.on('open', () => {
    if (R !== my || my.hub) return; const c = my.hub = peer.connect(peerId(code), { reliable: true, serialization: 'json' });
    c.on('open', () => put(c, { t: 'hi', v: VER, k: KEY, ...mine() }));
    c.on('data', m => { if (R === my && m && typeof m === 'object') { my.last = performance.now(); clearTimeout(t); hear(m); } });
    c.on('close', () => { if (R === my && my.me !== null) lost(); });
  });
}
function takeRoom(m) { // guest: the host's list of who is here
  if (!Array.isArray(m.players) || m.players.length > MAX) return;
  const now = new Map(); for (const p of m.players) if (p && int(p.id, 0, 1e6) && int(p.color, 0, 0xffffff)) now.set(p.id, { ...(R.players.get(p.id) || {}), id: p.id, name: PLAYER.okName(p.name) ? p.name : (R.players.get(p.id) || {}).name || PLAYER.madeUp(), color: p.color, st: ['room', 'play', 'ready', 'done'].includes(p.st) ? p.st : 'room' });
  const left = [...R.players.keys()].filter(id => !now.has(id)); R.players = now; left.forEach(id => H.left(id));
  if (H.courses().some(c => c.id === m.course)) R.course = m.course; R.playing = !!m.playing; render();
}
function hear(m) { // guest: a message from the host
  if (m.t === 'no') return fail(m.why === 'full' ? `That room is full. Rooms hold ${MAX} players.` : m.why === 'removed' ? 'The player who made the room removed you.' : m.why === 'locked' ? 'That room is locked. Ask your friend to unlock it, then try again.' : 'You and your friend have different versions of the game. Reload the page on both and try again.');
  if (m.t === 'in') { if (!int(m.id, 1, 1e6)) return; R.me = m.id; const my = R; setTimeout(() => { if (R === my) retries = 0; }, 15000); takeRoom(m); beat(); return show('room'); }
  if (R.me === null) return;
  if (m.t === 'room') takeRoom(m);
  else if (m.t === 'start') begin(m.cfg);
  else if (m.t === 'go') goNow();
  else if (m.t === 's' && m.p && typeof m.p === 'object') {
    if (!R.inGame) return;
    for (const k of Object.keys(m.p).slice(0, MAX)) { const id = +k, p = R.players.get(id); if (p && id !== R.me && nums(m.p[k], H.size)) { p.d = m.p[k]; H.state(id, p.d); } }
    if (Array.isArray(m.b) && H.bots) H.bots(m.b.slice(0, MAX).filter(b => nums(b, H.size + 1)));
  } else if (m.t === 'e' && R.inGame && int(m.from, 0, 1e6)) { const e = okEvent(m.e); if (e) H.event(m.from, e); }
  else if (m.t === 'bye') lost(true);
}
const TOP = 1e6 + 99; // players are numbered up to 1e6, Racing's computer cars just above that
const okEvent = e => e && ['hit', 'spun', 'pew'].includes(e.k) && int(e.to, 0, TOP) ? { k: e.k, to: e.to, ...(int(e.id, 0, TOP) ? { id: e.id } : {}) } : null;
function remove(id) { const p = R.players.get(id); if (!p) return; R.players.delete(id); try { p.conn.close(); } catch (e) {} H.left(id); toAll(roomMsg()); checkReady(); checkDone(); render(); }
function setSt(id, s) { const p = R.players.get(id); if (!p || (s === 'ready' && p.st !== 'play')) return; p.st = s; if (s === 'ready') checkReady(); checkDone(); toAll(roomMsg()); render(); }
function goNow() { if (!R.inGame) return; R.went = true; if (R.built) H.go(); } // a slow phone, or one that was in another app, may still be building the course
function checkReady() { // the countdown starts together, once every phone has built the course
  if (!R.waiting || [...R.players.values()].some(p => p.st === 'play')) return;
  R.waiting = false; clearTimeout(R.goT); toAll({ t: 'go' }); goNow();
}
function checkDone() { if (R.playing && ![...R.players.values()].some(p => p.st === 'play' || p.st === 'ready')) { R.playing = false; } }
function lost(ended) {
  const inGame = R.inGame, code = R.code; drop(); H.closed(inGame);
  const msg = ended ? 'The player who made the room closed it.' : 'You lost the connection to the room.'; if (inGame) { note = msg; view = 'entry'; if (!ended) pending = code; H.toast(msg); } else if (!ended && retries++ < 2) join(code); else show('entry', msg, ended ? '' : code);
}
function drop() { clearInterval(timer); clearInterval(sender); const r = R; R = null; if (r) { clearTimeout(r.goT); setTimeout(() => { try { r.peer.destroy(); } catch (e) {} }, 300); } }
function leave() { if (!R) return; if (R.host) toAll({ t: 'bye' }); else put(R.hub, { t: 'bye' }); drop(); }
addEventListener('pagehide', e => { if (!e.persisted) leave(); });
function fail(msg) { const code = R && !R.host ? R.code : ''; drop(); show('entry', msg, code); } // keep the code, so trying again is one tap

function beat() {
  clearInterval(timer); clearInterval(sender); lastTick = performance.now(); R.last = lastTick;
  timer = setInterval(() => {
    const now = performance.now(), slept = now - lastTick > 4000; lastTick = now; const limit = R.playing ? 12000 : 60000; // people leave the room screen to send the code, so be patient there
    if (R.host) { toAll({ t: 'p' }); for (const p of [...R.players.values()]) if (p.conn) { if (slept) p.last = now; else if (now - p.last > limit) remove(p.id); } }
    else { put(R.hub, { t: 'p' }); if (slept) R.last = now; else if (now - R.last > limit) lost(); }
  }, 1000);
  sender = setInterval(() => {
    if (!R) return; const d = R.inGame && !document.hidden ? H.snapshot() : null; // in another app the game is frozen, so say nothing and let the others carry on
    const full = c => c && c.dataChannel && c.dataChannel.bufferedAmount > 65536; // a slow phone skips old positions instead of queueing them
    if (!R.host) { if (d && !full(R.hub)) put(R.hub, { t: 's', d }); return; }
    if (!R.playing && !d) return; const p = d ? { 0: d } : {}; for (const q of R.players.values()) if (q.conn && q.d && q.st !== 'room') p[q.id] = q.d;
    const m = { t: 's', p, b: d && H.botStates ? H.botStates() : [] }; for (const q of R.players.values()) if (q.conn && q.st !== 'room' && !full(q.conn)) put(q.conn, m);
  }, SEND_MS);
}

/* ---------------- starting a game ---------------- */
function start() {
  if (!R || !R.host || R.players.size < 2) return;
  const cfg = { ...H.setup(R.course, [...R.players.keys()]), course: R.course };
  R.playing = true; R.waiting = true; for (const p of R.players.values()) { p.st = 'play'; p.d = null; }
  toAll(roomMsg()); toAll({ t: 'start', cfg }); clearTimeout(R.goT); R.goT = setTimeout(() => { if (!R || !R.waiting) return; for (const p of R.players.values()) if (p.st === 'play') p.st = 'ready'; checkReady(); }, 12000);
  begin(cfg);
}
function begin(cfg) {
  if (!cfg || typeof cfg !== 'object' || !H.valid(cfg, [...R.players.keys()])) { if (!R.host) { put(R.hub, { t: 'st', s: 'room' }); note = ''; H.toast('This game didn’t start here. Reload to get the newest version.'); } return; } // don't keep the others waiting
  for (const p of R.players.values()) { p.d = null; if (p.st === 'room') p.st = 'play'; }
  R.inGame = true; R.went = R.built = false; $('room').hidden = true; H.start(cfg);
}
function status(s) { if (!R) return; if (s === 'room') R.inGame = false; if (R.host) setSt(0, s); else put(R.hub, { t: 'st', s }); const me = R.players.get(R.me); if (me && !R.host) me.st = s; if (s === 'ready') { R.built = true; if (R.went) H.go(); } }
function event(e) { if (!R || !R.inGame) return; if (R.host) toAll({ t: 'e', from: 0, e }); else put(R.hub, { t: 'e', e }); }

/* ---------------- the room screen ---------------- */
let box = null, card = null;
const hex = c => '#' + c.toString(16).padStart(6, '0');
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
const btn = (cls, text, fn) => { const b = el('button', cls, text); b.onclick = fn; return b; };
function row(...kids) { const d = el('div', 'btns'); d.append(...kids); return d; }
function show(v, msg = '', code = '') { view = v; note = msg; if (code) pending = code; H.open(); $('room').hidden = false; render(true); }
function shareLink() { return `https://singulator.co${H.path}?room=${R.code}`; }
async function invite(b) {
  const text = `${H.invite} Room code: ${R.code}`, url = shareLink();
  try { if (navigator.share) { await navigator.share({ title: 'Singulator', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); b.textContent = 'Copied, paste it to a friend'; } catch (e) { b.textContent = 'Read them the code above'; }
}
function render(fresh) {
  if (!box || box.hidden) return; card.classList.toggle('still', !fresh); const K = [];
  const warn = m => { const p = el('p', 'tip warn', m); p.setAttribute('role', 'status'); return p; };
  if (view === 'busy') K.push(el('h2', '', note), row(btn('go alt', 'Cancel', () => { drop(); show('entry'); })));
  else if (view === 'entry') {
    K.push(el('h2', '', pending ? 'You’re invited' : 'Play with friends')); if (note) K.push(warn(note));
    const nm = el('div', 'netName'); nm.append(el('span', '', 'You’ll play as'), el('b', '', PLAYER.online()), btn('chipBtn', PLAYER.confirmed() ? 'Change name' : 'Use my own name', () => PLAYER.open({ name: true, done: () => render() }))); K.push(nm);
    const inp = el('input', 'txt netCode'); Object.assign(inp, { id: 'roomCode', maxLength: LEN + 2, placeholder: 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: pending || '' }); inp.setAttribute('aria-label', 'Room code');
    const go = () => { const c = inp.value; pending = null; join(c); }; inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') go(); }; inp.onkeyup = e => e.stopPropagation();
    const j = row(inp, btn(pending ? 'go' : 'go alt', 'Join', go)), h = row(btn(pending ? 'go alt' : 'go big', 'Make a room', () => { pending = null; host(); }));
    K.push(...(pending ? [j, h] : [h, el('h3', '', 'Got a code from a friend?'), j]));
    K.push(el('p', 'tip', `Up to ${MAX} players, each on their own phone or computer. Only people with the code can join. Your voice stays on your device.`), row(btn('go alt small', 'Back', () => { pending = null; close(); })));
  } else if (R) {
    const L = [...R.players.values()], hostP = R.players.get(0), busy = L.filter(p => p.st === 'play' || p.st === 'ready');
    const top = el('div', 'netTop'), c = el('div'); c.append(el('span', '', 'Room code'), el('b', 'netBig', R.code)); const inv = btn('go' + (L.length > 1 ? ' alt' : ''), 'Invite friends', () => invite(inv)); top.append(c, inv); K.push(top);
    const crew = el('div', 'crew'); for (const p of L) { const d = el('div'), i = el('i'); i.style.background = hex(p.color); d.append(i, el('b', '', shown(p)), el('span', '', p.id === R.me ? 'You' : busy.includes(p) ? 'Still playing' : p.id === 0 ? 'Host' : 'Ready')); if (p.id !== R.me) { const o = btn('chipBtn more', '⋯', () => { picked = picked === p.id ? null : p.id; render(); }); o.setAttribute('aria-label', `Options for ${shown(p)}`); o.setAttribute('aria-expanded', picked === p.id); d.append(o); } crew.append(d); if (picked === p.id && p.id !== R.me) crew.append(options(p)); } K.push(crew);
    if (R.host) { const s = btn('go big', busy.length ? 'Start without waiting' : H.startWord, start); s.id = 'roomStart'; s.disabled = L.length < 2; K.push(row(s, btn('go alt', 'Close room', quit))); if (R.peer.disconnected) K.push(warn('Reconnecting… New friends can join again in a moment.')); else if (!R.locked && L.length < 2) K.push(el('p', 'tip', 'Waiting for a friend to join. You can start as soon as one is here.'));
      const lock = btn('chipBtn' + (R.locked ? ' on' : ''), R.locked ? 'Unlock room' : 'Lock room', () => { R.locked = !R.locked; render(); }); lock.id = 'roomLock'; K.push(row(lock)); if (R.locked) K.push(el('p', 'tip', 'Room locked. Nobody new can join, even with the code.')); }
    else K.push(el('p', 'tip', R.playing && busy.length ? 'A game is still going. You’re in the next one.' : `Waiting for ${hostP ? shown(hostP) : 'the host'} to start.`), row(btn('go alt', 'Leave room', quit)));
    const chips = el('div', 'chips'); for (const q of H.courses()) { if (!R.host && q.id !== R.course) continue; const b = btn('chipBtn' + (q.id === R.course ? ' on' : ''), q.name, () => { if (!R.host) return; R.course = q.id; toAll(roomMsg()); render(); }); if (!R.host) b.disabled = true; else b.setAttribute('aria-pressed', q.id === R.course); chips.append(b); } K.push(el('h3', '', H.courseWord), chips);
  }
  const had = document.activeElement && document.activeElement.id; card.replaceChildren(...K); if (had && $(had) && had !== 'roomCode') $(had).focus();
}
let picked = null; const shown = p => p.alias || p.name;
function options(p) { // for a name nobody wants to see
  const d = row(); d.classList.add('opts'); const hideName = () => { p.alias = p.alias || PLAYER.madeUp(); };
  if (!p.alias) d.append(btn('chipBtn', 'Hide name', () => { hideName(); picked = null; render(); }));
  d.append(btn('chipBtn', 'Report name', () => { const text = `Player name: ${p.name}\nRoom: ${R.code}\n\nWhat happened? `; hideName(); picked = null; render(); location.href = `mailto:support@singulator.co?subject=${encodeURIComponent('Report a player name')}&body=${encodeURIComponent(text)}`; }));
  if (R.host) d.append(btn('chipBtn', 'Remove from room', () => { picked = null; if (p.key) { R.out.add(p.key); R.known.delete(p.key); } R.locked = true; const c = p.conn; put(c, { t: 'no', why: 'removed' }); p.conn = null; setTimeout(() => { try { c.close(); } catch (e) {} }, 500); remove(p.id); }));
  return d;
}
function close() { $('room').hidden = true; H.back(); }
function quit() { leave(); close(); }
function back() { // the phone's back button. In a room it does nothing, so a stray swipe can't close it for everyone
  if (!box || box.hidden) return false; if (view === 'busy') { drop(); show('entry'); } else if (view === 'entry') { pending = null; close(); } else H.toast(R && R.host ? 'Tap “Close room” to leave' : 'Tap “Leave room” to leave'); return true;
}

function init(hooks) {
  H = hooks; box = el('div', 'overlay'); box.id = 'room'; box.hidden = true; card = el('div', 'card'); box.append(card); document.body.append(box);
  const q = (new URLSearchParams(location.search).get('room') || '').toUpperCase(); if (okCode(q) && q[0] === H.letter) pending = q;
  if (location.search.includes('room=')) { const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
}
function tag(text, color, w) { // a name that floats over a friend's car or plane
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d'); g.font = '700 54px "Chakra Petch", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = 'rgba(13,18,36,.85)'; g.strokeText(text, 256, 50); g.fillStyle = color; g.fillText(text, 256, 50);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, fog: false, depthWrite: false })); s.scale.set(w, w * 96 / 512, 1); return s;
}
return { init, back, tag, nums, status, event, leave, open: () => show(R ? 'room' : 'entry'), get pending() { return pending; }, get room() { return R; }, get id() { return R ? R.me : null; }, get isHost() { return !!(R && R.host); }, get players() { return R ? [...R.players.values()] : []; }, name: id => { const p = R && R.players.get(id); return p ? shown(p) : 'A friend'; } };
})();
