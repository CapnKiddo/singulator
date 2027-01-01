/* Singulator graphics kit, shared by Flight and Racing. Needs three.js r128 loaded first.
 * Colour-managed lighting, one sky that also lights every object, water, terrain, bloom, and automatic quality. */
window.GFX = (() => {
const T = THREE, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Hex colours are written as they look on screen; lighting needs them linear.
T.Color.prototype.setHex = function (h) { h = Math.floor(h); this.r = (h >> 16 & 255) / 255; this.g = (h >> 8 & 255) / 255; this.b = (h & 255) / 255; return this.convertSRGBToLinear(); };
const col = h => new T.Color(h);
const srgb = t => { t.encoding = T.sRGBEncoding; return t; };

/* ---------- noise ---------- */
const PERM = new Uint8Array(512); { let s = 7; const p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1);[p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; }
function noise2(x, y, per = 256) { // value noise 0..1, tileable every `per` cells
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const m = a => ((a % per) + per) % per, h = (a, b) => PERM[PERM[m(a) & 255] + (m(b) & 255)] / 255;
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 4, per = 256) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * noise2(x, y, per); n += a; a *= 0.5; x *= 2; y *= 2; per *= 2; } return s / n; }
const ridge = (x, y, o = 4) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(noise2(x, y) * 2 - 1)); n += a; a *= 0.5; x = x * 2.03 + 17; y = y * 2.03 + 31; } return s / n; };
function dataTex(n, fn) { const d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = fn(x / n, y / n); for (let k = 0; k < 4; k++) d[(y * n + x) * 4 + k] = clamp(c[k], 0, 1) * 255; } const t = new T.DataTexture(d, n, n, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }
const noiseTex = dataTex(256, (u, v) => [fbm(u * 4, v * 4, 6, 4), fbm(u * 16 + 9, v * 16 + 5, 4, 16), fbm(u * 6 + 3, v * 6 + 8, 5, 6), 1]);
const waveTex = (() => { const n = 256, H = new Float32Array(n * n), W = []; let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) { const k = 2 + Math.floor(r() * 13), a = r() * 6.28; W.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.28, 1 / (k + 1)]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let h = 0; for (const w of W) h += (1 - Math.abs(Math.sin((x * w[0] + y * w[1]) / n * Math.PI + w[2]))) * w[3]; H[y * n + x] = h; }
  const at = (x, y) => H[((y + n) % n) * n + (x + n) % n];
  return dataTex(n, (u, v) => { const x = Math.round(u * n), y = Math.round(v * n); return [0.5 + (at(x - 1, y) - at(x + 1, y)) * 2.2, 0.5 + (at(x, y - 1) - at(x, y + 1)) * 2.2, at(x, y) / 3, 1]; }); })();

/* ---------- shared light and sky ---------- */
const U = { uTime: { value: 0 }, uSun: { value: new T.Vector3(-0.8, 0.25, -0.5).normalize() }, uTop: { value: col(0) }, uMid: { value: col(0) }, uHor: { value: col(0) }, uGnd: { value: col(0) }, uSunC: { value: col(0) }, uCloudL: { value: col(0) }, uCloudS: { value: col(0) },
  uStars: { value: 0 }, uCover: { value: 0.5 }, uDisc: { value: 1 }, uSnow: { value: 0 }, uFogN: { value: 300 }, uFogF: { value: 1900 }, uNoise: { value: noiseTex }, uWave: { value: waveTex } };
const SKY_GLSL = `
uniform vec3 uSun,uTop,uMid,uHor,uGnd,uSunC,uCloudL,uCloudS; uniform float uStars,uCover,uDisc,uTime,uFogN,uFogF; uniform sampler2D uNoise,uWave;
vec3 skyCol(vec3 d){ float y=max(d.y,0.); vec3 c=mix(uHor,uMid,smoothstep(0.,.24,y)); c=mix(c,uTop,smoothstep(.14,.8,y));
  float s=max(dot(d,uSun),0.); return c+uSunC*(pow(s,5.)*.16+pow(s,40.)*.32); }`;
const OUT = '\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n';
const skyMat = new T.ShaderMaterial({ uniforms: U, side: T.BackSide, depthWrite: false, depthTest: false,
  vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
  fragmentShader: SKY_GLSL + `
varying vec3 vD;
float hash(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){ vec3 d=normalize(vD); vec3 c=skyCol(d); float up=max(d.y,0.), s=max(dot(d,uSun),0.);
  if(uStars>0.&&d.y>0.){ vec3 q=d*170., id=floor(q); float h=hash(id); if(h>.985){ float r=length(fract(q)-.5); c+=vec3(.8,.88,1.)*smoothstep(.2,.0,r)*2.2*(.55+.45*sin(uTime*2.+h*900.))*uStars*smoothstep(.02,.3,d.y)*1.6; } 
    float band=texture2D(uNoise,vec2(d.x+d.y*.6,d.z-d.y*.4)*.35).r; c+=vec3(.10,.09,.2)*pow(band,3.)*uStars*up; }
  c+=uSunC*uDisc*(smoothstep(.99925,.9996,s)*mix(9.,2.2,min(uStars,1.))+pow(s,700.)*1.4);
  if(d.y>.0){ vec2 p=d.xz/(d.y+.16); float t=uTime*.004;
    float n=texture2D(uNoise,p*.085+t).r*.62+texture2D(uNoise,p*.21-t*1.4).g*.26+texture2D(uNoise,p*vec2(.03,.1)+t*.5).b*.34;
    float a=smoothstep(1.02-uCover*.62,1.28-uCover*.5,n*1.12)*smoothstep(.015,.2,d.y);
    float n2=texture2D(uNoise,(p+uSun.xz*.35)*.085+t).r; float lit=clamp((n-n2*.9)*1.6+.35,0.,1.);
    vec3 cc=mix(uCloudS,uCloudL,lit)+uSunC*pow(s,7.)*.55*(1.2-a); c=mix(c,cc,a*.82); }
  if(d.y<0.) c=mix(uHor,uGnd,smoothstep(0.,uDisc>.5?.9:.14,-d.y));
  gl_FragColor=vec4(c,1.); ${OUT} }` });
const dome = new T.Mesh(new T.SphereGeometry(1, 32, 20), skyMat); dome.frustumCulled = false; dome.renderOrder = -10;

let renderer, scene, pmrem, envRT = null, envScene = null, sun, hemi;
/* sky preset: {top,mid,hor,gnd, sun:[x,y,z], sunC, sunI, hemi, cloudL, cloudS, stars, cover, fogN, fogF, exp, env} */
function setSky(k) {
  U.uTop.value.set(k.top); U.uMid.value.set(k.mid); U.uHor.value.set(k.hor); U.uGnd.value.set(k.gnd); U.uSunC.value.set(k.sunC); U.uCloudL.value.set(k.cloudL); U.uCloudS.value.set(k.cloudS);
  U.uSun.value.set(...k.sun).normalize(); U.uStars.value = k.stars || 0; U.uCover.value = k.cover == null ? 0.5 : k.cover; U.uFogN.value = k.fogN; U.uFogF.value = k.fogF;
  scene.fog = scene.fog || new T.Fog(0, 1, 2); scene.fog.color.set(k.hor); scene.fog.near = k.fogN; scene.fog.far = k.fogF;
  sun.color.set(k.light || k.sunC); sun.intensity = k.sunI; hemi.color.set(k.mid); hemi.groundColor.set(k.gnd); hemi.intensity = k.hemi == null ? 0.25 : k.hemi;
  Q.exposure = k.exp || 1; if (!Q.post) renderer.toneMappingExposure = Q.exposure;
  U.uDisc.value = 0; const old = envRT; envRT = pmrem.fromScene(envScene, 0.02, 0.1, 10); U.uDisc.value = 1; scene.environment = envRT.texture; if (old) old.dispose();
}

/* ---------- quality + bloom ---------- */
const Q = { post: true, shadows: true, pr: 1, exposure: 1, boost: 0, bloom: 0.55, level: 0, mobile: false };
let rt = null, mips = [], fsq, fsCam, mDown, mUp, mOut;
const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
function initPost() {
  fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); fsq = new T.Mesh(new T.PlaneGeometry(2, 2)); fsq.frustumCulled = false;
  const mk = (u, f, o) => new T.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: 'varying vec2 v; uniform sampler2D t; uniform vec2 px;' + f, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  mDown = mk({ t: { value: null }, px: { value: new T.Vector2() }, first: { value: 0 } }, `uniform float first; vec3 g(vec2 o){ return min(texture2D(t,v+o*px).rgb,vec3(24.)); }
    void main(){ vec3 c=g(vec2(0.))*4.+g(vec2(-1.))+g(vec2(1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.)); c/=8.; if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.85,1.7,l); } gl_FragColor=vec4(c,1.); }`);
  mUp = mk({ t: { value: null }, px: { value: new T.Vector2() } }, `vec3 g(float x,float y){ return texture2D(t,v+vec2(x,y)*px).rgb; }
    void main(){ gl_FragColor=vec4((g(-2.,0.)+g(2.,0.)+g(0.,2.)+g(0.,-2.)+2.*(g(-1.,1.)+g(1.,1.)+g(1.,-1.)+g(-1.,-1.)))/12.,1.); }`, { blending: T.AdditiveBlending, transparent: true });
  mOut = mk({ t: { value: null }, b: { value: null }, px: { value: new T.Vector2() }, k: { value: 0.5 }, e: { value: 1 }, boost: { value: 0 }, time: U.uTime }, `uniform sampler2D b; uniform float k,e,boost,time;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){ vec2 q=v-.5; vec3 c;
      if(boost>.01){ c=vec3(0.); float s=boost*.06*smoothstep(.08,.6,length(q)); for(int i=0;i<7;i++){ float f=1.-s*float(i)/6.; vec3 a=texture2D(t,.5+q*f).rgb; c+=vec3(a.r,a.g,texture2D(t,.5+q*(f-s*.12)).b); } c/=7.; }
      else c=texture2D(t,v).rgb;
      c+=texture2D(b,v).rgb*k; c*=e*(1.-dot(q,q)*.62); c=aces(c*.78); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.12);
      c=mix(c*12.92,1.055*pow(max(c,vec3(.0031)),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(fract(sin(dot(v+fract(time),vec2(12.99,78.23)))*43758.5)-.5)/170.; gl_FragColor=vec4(c,1.); }`);
}
function sizePost() {
  if (rt) { rt.dispose(); mips.forEach(m => m.dispose()); mips = []; rt = null; }
  if (!Q.post) return;
  const s = renderer.getDrawingBufferSize(new T.Vector2()), o = { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
  rt = new T.WebGLMultisampleRenderTarget(s.x, s.y, { ...o, stencilBuffer: true }); /* stencil makes the depth 24 bit, plain is 16 and flickers far away */ rt.samples = Q.mobile ? 2 : 4;
  let w = s.x, h = s.y; for (let i = 0; i < (Q.mobile ? 5 : 6); i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); mips.push(new T.WebGLRenderTarget(w, h, { ...o, depthBuffer: false, stencilBuffer: false })); }
}
function pass(m, src, dst, w, h) { m.uniforms.t.value = src.texture; m.uniforms.px.value.set(1 / w, 1 / h); fsq.material = m; renderer.setRenderTarget(dst); renderer.render(fsq, fsCam); }
function applyMode() { renderer.toneMapping = Q.post ? T.NoToneMapping : T.ACESFilmicToneMapping; renderer.toneMappingExposure = Q.post ? 1 : Q.exposure; }
function render(camera) {
  cull(camera);
  dome.position.copy(camera.position);
  if (!Q.post) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  renderer.setRenderTarget(rt); renderer.render(scene, camera);
  const ac = renderer.autoClear, sm = renderer.shadowMap.autoUpdate; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
  let src = rt; mips.forEach((m, i) => { mDown.uniforms.first.value = i ? 0 : 1; pass(mDown, src, m, src.width, src.height); src = m; });
  for (let i = mips.length - 1; i > 0; i--) pass(mUp, mips[i], mips[i - 1], mips[i].width, mips[i].height);
  mOut.uniforms.b.value = mips[0].texture; mOut.uniforms.k.value = Q.bloom / mips.length * 2.2; mOut.uniforms.e.value = Q.exposure; mOut.uniforms.boost.value = Q.boost;
  pass(mOut, rt, null, rt.width, rt.height);
  renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sm;
}
function init(canvas, scn, o) {
  scene = scn; Q.mobile = o.mobile; const dpr = window.devicePixelRatio || 1;
  renderer = new T.WebGLRenderer({ canvas, antialias: !(o.mobile && dpr >= 2), powerPreference: 'high-performance' });
  Q.pr = Q.maxPr = Math.min(o.mobile ? 1.5 : 2, dpr); renderer.outputEncoding = T.sRGBEncoding; renderer.setPixelRatio(Q.pr);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  pmrem = new T.PMREMGenerator(renderer); envScene = new T.Scene(); const d2 = new T.Mesh(dome.geometry, skyMat); d2.frustumCulled = false; envScene.add(d2);
  hemi = new T.HemisphereLight(0, 0, 0.3); sun = new T.DirectionalLight(0xffffff, 2); sun.castShadow = true; const r = o.shadowR || 40, c = sun.shadow.camera;
  c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 400; sun.shadow.mapSize.setScalar(o.mobile ? 1024 : 2048); sun.shadow.normalBias = 0.06; sun.shadow.bias = -0.0004; sun.shadowR = r;
  scene.add(hemi, sun, sun.target, dome);
  const gl = renderer.getContext(); Q.post = renderer.capabilities.isWebGL2 && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  try { const s = JSON.parse(localStorage.getItem('singulator.gfx') || 'null'); if (s && Date.now() - s.t < 6048e5) for (let i = 0; i < s.l; i++) lower(false); } catch (e) {}
  if (/[?&]gfx=low/.test(location.search)) { Q.post = false; setShadows(false); }
  initPost(); applyMode(); return { renderer, sun, hemi };
}
function setShadows(on) { Q.shadows = on; sun.castShadow = on; }
function resize(w, h) { renderer.setPixelRatio(Q.pr); renderer.setSize(w, h, false); sizePost(); }
// Give up the least visible thing first: resolution, then shadows, then bloom, then more resolution
function lower(save = true) {
  if (Q.pr > 1.01) Q.pr = Math.max(1, Q.pr - 0.25); else if (Q.shadows) setShadows(false); else if (Q.post) { Q.post = false; applyModeSafe(); } else if (Q.pr > 0.7) Q.pr -= 0.15; else return false;
  Q.level++; if (save) try { localStorage.setItem('singulator.gfx', JSON.stringify({ l: Q.level, t: Date.now() })); } catch (e) {} return true;
}
function applyModeSafe() { if (renderer) applyMode(); }
const F = { t0: 0, n: 0, last: 0, flat: 0, stop: /[?&]gfx=(high|low)/.test(location.search) };
function watch(now, on, resizeFn) { // call every frame
  if (!on || document.hidden || F.stop) { F.t0 = now; F.n = 0; return; }
  F.n++; if (now - F.t0 < 1800) return; const fps = F.n * 1000 / (now - F.t0); F.t0 = now; F.n = 0; Q.fps = fps;
  if (fps > 48 || F.stop) return;
  if (F.last && fps < F.last * 1.06) { if (++F.flat >= 3) F.stop = true; } else F.flat = 0; // no gain from lowering: the screen or battery saver is the limit
  F.last = fps; if (!F.stop && lower()) resizeFn();
}
function follow(p) { // keep the shadow box on the action, snapped to texels so edges don't crawl
  const st = sun.shadowR * 2 / sun.shadow.mapSize.x * 4; sun.target.position.set(Math.round(p.x / st) * st, Math.round(p.y / st) * st, Math.round(p.z / st) * st);
  sun.position.copy(sun.target.position).addScaledVector(LDIR, 200);
}
const LDIR = new T.Vector3(-1, 1, -0.5).normalize(); const lightFrom = (x, y, z) => LDIR.set(x, y, z).normalize();

/* ---------- geometry ---------- */
function xf(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) { return g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz))); }
function tint(g, c, k = 0, vary) { // vertex colour; k > 0 makes it glow (values above 1 are emitted light)
  const n = g.attributes.position.count, a = new Float32Array(n * 3), q = c.isColor ? c : col(c); for (let i = 0; i < n; i++) { const f = vary ? vary(g.attributes.position, i) : 1; a[i * 3] = k ? 1 + q.r * k : q.r * f; a[i * 3 + 1] = k ? 1 + q.g * k : q.g * f; a[i * 3 + 2] = k ? 1 + q.b * k : q.b * f; }
  g.setAttribute('color', new T.BufferAttribute(a, 3)); return g;
}
function merge(list) {
  const gs = list.map(g => { const q = g.index ? g.toNonIndexed() : g; if (!q.attributes.normal) q.computeVertexNormals(); return q; }), n = gs.reduce((s, g) => s + g.attributes.position.count, 0), out = new T.BufferGeometry();
  for (const [k, w] of [['position', 3], ['normal', 3], ['color', 3], ...(gs.some(g => g.attributes.hgt) ? [['hgt', 1]] : [])]) { const a = new Float32Array(n * w); let o = 0; for (const g of gs) { const s = g.attributes[k]; if (s) a.set(s.array.subarray(0, s.count * w), o); else a.fill(1, o, o + g.attributes.position.count * w); o += g.attributes.position.count * w; } out.setAttribute(k, new T.BufferAttribute(a, w)); }
  return out;
}
function crease(g, deg = 38) { // smooth shading that keeps hard edges hard
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = p.count, map = new Map(), fn = [], cs = Math.cos(deg * Math.PI / 180), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), out = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); fn.push(new T.Vector3().crossVectors(b, c)); }
  const key = i => `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`, ks = [];
  for (let i = 0; i < n; i++) { const k = key(i); ks.push(k); (map.get(k) || map.set(k, []).get(k)).push(i / 3 | 0); }
  const un = fn.map(v => v.clone().normalize());
  for (let i = 0; i < n; i++) { const f = i / 3 | 0; a.set(0, 0, 0); for (const j of map.get(ks[i])) if (un[j].dot(un[f]) > cs) a.add(fn[j]); if (!a.lengthSq()) a.copy(un[f]); a.normalize(); out.set([a.x, a.y, a.z], i * 3); }
  g.setAttribute('normal', new T.BufferAttribute(out, 3)); return g;
}
function loft(rows, close = true) { // rows of equal-length point lists [[x,y,z]...]; skins them into a smooth surface
  const m = rows[0].length, pos = [], idx = []; rows.forEach(r => r.forEach(p => pos.push(...p)));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < (close ? m : m - 1); j++) { const a = i * m + j, b = i * m + (j + 1) % m, c = a + m, d = b + m; idx.push(a, c, b, b, c, d); }
  if (close) for (const [i, f] of [[0, 1], [rows.length - 1, 0]]) { const r = rows[i], o = pos.length / 3, q = r.reduce((s, p) => [s[0] + p[0] / m, s[1] + p[1] / m, s[2] + p[2] / m], [0, 0, 0]); pos.push(...q); for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; f ? idx.push(o, a, b) : idx.push(o, b, a); } }
  if (close) { let v = 0; for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]; v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
    if (v < 0) for (let i = 0; i < idx.length; i += 3) { const q = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = q; } } // always face outwards
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
const oval = (z, rx, ry, cy = 0, n = 24, pw = 1) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), f = v => Math.sign(v) * Math.pow(Math.abs(v), pw); return [f(c) * rx, cy + f(s) * ry, z]; });
const noUv = g => { g.deleteAttribute('uv'); return g; };

/* ---------- materials ---------- */
const WORLD_VS = `#include <begin_vertex>
 #ifdef USE_INSTANCING
 vec4 wp_=modelMatrix*instanceMatrix*vec4(transformed,1.); vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);
 #else
 vec4 wp_=modelMatrix*vec4(transformed,1.); vWN=normalize(mat3(modelMatrix)*objectNormal);
 #endif
 vWP=wp_.xyz;`;
function kit(o = {}) { // vertex-coloured material: colours above 1 glow; hgt: sway by height above each plant's own foot (attribute), for plants merged into one mesh; sway bends with the wind; snow settles on top
  const sway = o.sway || 0, hgt = !!o.hgt, m = new T.MeshStandardMaterial({ vertexColors: true, roughness: o.rough == null ? 0.82 : o.rough, metalness: o.metal || 0, side: o.side || T.FrontSide, envMapIntensity: o.env == null ? 1 : o.env });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, { uTime: U.uTime, uSnow: U.uSnow });
    s.vertexShader = 'varying vec3 vWP,vWN; uniform float uTime;\n' + (hgt ? 'attribute float hgt;\n' : '') + s.vertexShader.replace('#include <begin_vertex>', WORLD_VS + (sway ? `\n { float h_=max(${hgt ? 'hgt' : 'position.y'}-1.,0.)*${sway.toFixed(4)}; transformed.x+=sin(uTime*1.7+vWP.x*.11+vWP.z*.07)*h_*h_; transformed.z+=cos(uTime*1.3+vWP.z*.13)*h_*h_*.6; }` : ''));
    s.fragmentShader = 'varying vec3 vWP,vWN; uniform float uSnow;\n' + s.fragmentShader.replace('#include <color_fragment>', 'vec3 em_=max(vColor-1.,0.); diffuseColor.rgb*=min(vColor,1.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.91,1.),uSnow*smoothstep(.35,.75,vWN.y));').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=em_;'); };
  m.customProgramCacheKey = () => 'kit' + sway + hgt; return m;
}
function terrain(o) { // o: sand, g1, g2, rock, sandY, snowY, scale
  const u = { cS: { value: col(o.sand) }, c1: { value: col(o.g1) }, c2: { value: col(o.g2) }, cR: { value: col(o.rock) }, ySand: { value: o.sandY }, ySnow: { value: o.snowY == null ? 1e5 : o.snowY } };
  const m = new T.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: o.env || 1 }); m.userData = u;
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u, { uNoise: U.uNoise, uSnow: U.uSnow });
    s.vertexShader = 'varying vec3 vWP,vWN;\n' + s.vertexShader.replace('#include <begin_vertex>', WORLD_VS);
    s.fragmentShader = 'varying vec3 vWP,vWN; uniform vec3 cS,c1,c2,cR; uniform float ySand,ySnow,uSnow; uniform sampler2D uNoise;\n' + s.fragmentShader.replace('#include <color_fragment>', `
      vec4 nA=texture2D(uNoise,vWP.xz*.0045), nB=texture2D(uNoise,vWP.xz*.031), nC=texture2D(uNoise,vWP.xz*.17);
      float sl=vWN.y+(nB.g-.5)*.34, hy=vWP.y+(nB.r-.5)*5.;
      vec3 gr=mix(c1,c2,smoothstep(.34,.66,nA.r*.6+nB.b*.4))*(.72+.56*nC.g);
      vec4 nR=texture2D(uNoise,vec2((vWP.x+vWP.z)*.022,vWP.y*.03)), nQ=texture2D(uNoise,vec2((vWP.x-vWP.z)*.09,vWP.y*.11));
      vec3 rk=cR*(.45+.65*nR.g+.45*nQ.r)*(.95+.06*sin(vWP.y*.9+nR.r*12.));
      vec3 sd=cS*(.88+.24*nC.g)*mix(.55,1.,smoothstep(.1,1.5,vWP.y+nB.r));
      vec3 cT=mix(sd,gr,smoothstep(ySand,ySand+2.4,hy)); cT=mix(rk,cT,smoothstep(.62,.8,sl));
      float sn=max(smoothstep(ySnow,ySnow+14.,vWP.y+(nB.r-.5)*46.),uSnow*step(1.2,vWP.y))*smoothstep(.5,.72,sl); cT=mix(cT,vec3(.84,.9,1.)*(.92+.12*nC.g),sn);
      diffuseColor.rgb=cT;`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal=normalize(normal+vec3(nC.r-.5,nC.g-.5,nC.b-.5)*.5+vec3(nB.r-.5,nB.b-.5,0.)*.4);'); };
  m.customProgramCacheKey = () => 'terrain'; return m;
}
function carPaint(color, trim, stripe, o = {}) { // glossy two-tone paint; `stripe` is a GLSL test on the local position p and normal n
  const M = o.mobile ? T.MeshStandardMaterial : T.MeshPhysicalMaterial, m = new M({ color, roughness: o.rough || 0.32, metalness: o.metal == null ? 0.35 : o.metal, envMapIntensity: 1.25 });
  if (!o.mobile) { m.clearcoat = 1; m.clearcoatRoughness = 0.04; }
  m.onBeforeCompile = s => { s.uniforms.uTrim = { value: trim.color }; s.vertexShader = 'varying vec3 vP,vN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vP=position; vN=normal;');
    s.fragmentShader = 'varying vec3 vP,vN; uniform vec3 uTrim;\n' + s.fragmentShader.replace('#include <color_fragment>', `{ vec3 p=vP,n=normalize(vN); float e=max(fwidth(p.x)+fwidth(p.y),.004); float k=${stripe}; diffuseColor.rgb=mix(diffuseColor.rgb,uTrim,clamp(k,0.,1.)); }`); };
  m.customProgramCacheKey = () => 'paint' + stripe; m.extensions = { derivatives: true }; return m;
}
function water(o = {}) {
  const u = { ...U, uDeep: { value: col(o.deep || 0x0d3a5c) }, uScat: { value: col(o.scat || 0x1f7f8c) }, uRough: { value: o.rough || 1 }, uMap: { value: o.depth || null }, uBox: { value: new T.Vector3(...(o.box || [0, 0, 1])) } };
  const m = new T.ShaderMaterial({ uniforms: u, defines: o.depth ? { SHORE: 1 } : {}, vertexShader: 'varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: SKY_GLSL + `
uniform vec3 uDeep,uScat,uBox; uniform float uRough; uniform sampler2D uMap; varying vec3 w;
void main(){ vec3 V=cameraPosition-w; float d=length(V); V/=d; float t=uTime;
  vec2 a=texture2D(uWave,w.xz*.021+vec2(t*.012,t*.008)).xy-.5, b=texture2D(uWave,w.xz*.0067-vec2(t*.004,-t*.006)).xy-.5, c=texture2D(uWave,w.zx*.071+vec2(-t*.03,t*.022)).xy-.5;
  float f1=1./(1.+d*.004), f2=1./(1.+d*.02); vec2 n2=(a*f1*1.1+b*1.0+c*f2*.9)*uRough*(.35+.65/(1.+d*.0012)); vec3 N=normalize(vec3(-n2.x,1.,-n2.y));
  float fr=.03+.97*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); R.y=abs(R.y);
  vec3 body=uDeep+uScat*(.28+.9*max(-n2.x*uSun.x-n2.y*uSun.z,0.)+texture2D(uNoise,w.xz*.0016).r*.35)*(.35+.65*V.y);
  vec3 c1=mix(body,skyCol(R),fr*.92); float s=max(dot(R,uSun),0.); c1+=uSunC*(pow(s,900.)*14.+pow(s,140.)*1.1);
  #ifdef SHORE
  vec2 q=(w.xz-uBox.xy)/uBox.z; if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){ float dp=(texture2D(uMap,q).r*255.-30.)/200.*8., n=texture2D(uNoise,w.xz*.012+t*.006).r, m=texture2D(uNoise,w.xz*.07-t*.012).g; float lum=clamp(dot(uHor,vec3(.35))+.12+uSunC.r*.15,.08,1.);
    c1=mix(c1,mix(vec3(.03,.44,.48),vec3(.2,.8,.7),smoothstep(3.,.3,dp))*lum,smoothstep(6.5,.6,dp)*.62); float wv=sin((dp*.75+n*1.4-t*.17)*6.2831); float fo=smoothstep(.7,.97,wv)*smoothstep(4.2,.8,dp)*smoothstep(.34,.6,m)+smoothstep(.75,.0,dp+(m-.5)*.9); c1=mix(c1,vec3(.95,.98,1.)*lum*1.2,clamp(fo,0.,1.)*.88); }
  #endif
  c1=mix(c1,uHor+uSunC*pow(max(dot(-V,uSun),0.),5.)*.16,smoothstep(uFogN*.6,uFogF,d)); gl_FragColor=vec4(c1,1.); ${OUT} }` });
  return m;
}
function shore(inner = 0.62) { // turquoise shallows and rolling foam round an island; plane uv 0..1, radius 0.5
  return new T.ShaderMaterial({ uniforms: { ...U, uIn: { value: inner } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    vertexShader: 'attribute float edge; varying float e; varying vec3 w; void main(){ e=edge; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: SKY_GLSL + `varying float e; varying vec3 w; void main(){ float d=distance(cameraPosition,w), n=texture2D(uNoise,w.xz*.012+uTime*.006).r, m=texture2D(uNoise,w.xz*.06-uTime*.01).g;
      float lum=clamp(dot(uHor,vec3(.35))+.12+uSunC.r*.15,.08,1.); vec3 c=mix(vec3(.02,.42,.46),vec3(.16,.78,.70),1.-e)*lum;
      float wave=sin((e*3.2+n*1.1-uTime*.16)*6.2831); float foam=smoothstep(.80,.98,wave)*smoothstep(.75,.25,e)*smoothstep(.34,.6,m)+smoothstep(.12,.0,e+(m-.5)*.12)*.9;
      float a=smoothstep(1.,.15,e+(n-.5)*.3)*.62; c=mix(c,vec3(.95,.98,1.)*lum*1.25,clamp(foam,0.,1.)); a=max(a,clamp(foam,0.,1.)*.85); a*=1.-smoothstep(uFogN,uFogF*.85,d); gl_FragColor=vec4(c,a); ${OUT} }` });
}
/* soft billboard clouds that wrap round the camera; one draw call */
function clouds(count, R, yMin, yMax, puffs = 9) {
  const n = count * puffs, g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  const C = new Float32Array(n * 3), O = new Float32Array(n * 4), rnd = Math.random; let i = 0;
  for (let c = 0; c < count; c++) { const x = (rnd() * 2 - 1) * R, z = (rnd() * 2 - 1) * R, y = yMin + rnd() * (yMax - yMin), s = 0.7 + rnd() * 1.1, el = 0.8 + rnd() * 1.4;
    for (let k = 0; k < puffs; k++, i++) { const a = rnd() * 6.28, r = Math.sqrt(rnd()), big = 1 - r * 0.55; C.set([x, y, z], i * 3); O.set([Math.cos(a) * r * 48 * s * el, (rnd() * 0.9) * 20 * s * big, Math.sin(a) * r * 32 * s, (46 + rnd() * 34) * s * big], i * 4); } }
  g.setAttribute('aC', new T.InstancedBufferAttribute(C, 3)); g.setAttribute('aO', new T.InstancedBufferAttribute(O, 4)); g.instanceCount = n;
  const puff = dataTex(128, (u, v) => { const x = u * 2 - 1, y = v * 2 - 1, r = Math.hypot(x, y), f = fbm(u * 5, v * 5, 5, 5); const a = clamp((1 - r * 1.05) * 1.5 + (f - 0.55) * 1.5, 0, 1); return [clamp(0.5 + y * 0.35 + (f - 0.5) * 0.9, 0, 1), f, 0, a * a * (3 - 2 * a) * clamp((1 - r) * 5, 0, 1)]; });
  const m = new T.ShaderMaterial({ uniforms: { ...U, uPuff: { value: puff }, uR: { value: R } }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aC; attribute vec4 aO; uniform float uR,uTime; varying vec2 v; varying float h,d; varying vec3 vd;
      void main(){ v=uv; vec3 c=aC; c.x+=uTime*1.6; c.xz=mod(c.xz-cameraPosition.xz+uR,2.*uR)-uR+cameraPosition.xz; h=clamp(aO.y/26.,0.,1.); c+=aO.xyz; vec4 p=viewMatrix*vec4(c,1.); d=length(p.xyz); vd=(c-cameraPosition)/d;
      p.xy+=position.xy*aO.w*vec2(1.15,.85); gl_Position=projectionMatrix*p; }`,
    fragmentShader: SKY_GLSL + `uniform float uR; uniform sampler2D uPuff; varying vec2 v; varying float h,d; varying vec3 vd; void main(){ vec4 t=texture2D(uPuff,v); float a=t.a*.8*smoothstep(12.,70.,d)*(1.-smoothstep(uR*.72,uR*.98,d)); if(a<.01) discard;
      vec3 c=mix(uCloudS,uCloudL,clamp(t.r*.75+h*.5-.1,0.,1.)); float s=max(dot(vd,uSun),0.); c+=uSunC*(pow(s,6.)*.5)*(1.3-t.a); c=mix(c,uHor,smoothstep(uFogN,uFogF*1.15,d)*.6); gl_FragColor=vec4(c,a); ${OUT} }` });
  const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
}
/* instances split into map cells so the ones behind you cost nothing */
// Clumps of small things are skipped once they are too far away to make out
let CELLS = [], cellI = 0; const cullV = new T.Vector3();
function cull(camera) { const n = CELLS.length, step = Math.ceil(n / 6); for (let i = 0; i < step && n; i++) { const m = CELLS[cellI = (cellI + 1) % n]; m.visible = cullV.setFromMatrixPosition(m.matrixWorld).distanceToSquared(camera.position) < m.userData.far * m.userData.far; } }
function clearCells() { CELLS = CELLS.filter(m => { let q = m; while (q.parent) q = q.parent; return q === scene; }); }
function scatterMesh(parent, geo, mat, list, o = {}) { // list items: {x,y,z,s,ry,sy?,rx?,rz?,c?}
  const cell = o.cell || 130, m = new Map(); list.forEach(p => { const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell); (m.get(k) || m.set(k, []).get(k)).push(p); });
  geo.computeBoundingSphere(); const M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), a = new T.Vector3(), b = new T.Vector3(), out = [];
  for (const L of m.values()) { const cx = L.reduce((s, p) => s + p.x, 0) / L.length, cz = L.reduce((s, p) => s + p.z, 0) / L.length, g = new T.BufferGeometry(); g.index = geo.index; Object.assign(g.attributes, geo.attributes); let r = 0;
    const im = new T.InstancedMesh(g, mat, L.length); L.forEach((p, i) => { const s = p.s || 1; q.setFromEuler(e.set(p.rx || 0, p.ry || 0, p.rz || 0)); im.setMatrixAt(i, M.compose(a.set(p.x - cx, p.y, p.z - cz), q, b.set(p.sx || s, p.sy || s, p.sz || s))); if (p.c) im.setColorAt(i, p.c); r = Math.max(r, a.length() + geo.boundingSphere.radius * 2 * Math.max(p.sx || s, p.sy || s, p.sz || s)); });
    g.boundingSphere = new T.Sphere(new T.Vector3(), r); im.position.set(cx, 0, cz); im.castShadow = !!o.cast; im.receiveShadow = !!o.receive; im.userData.shared = true; im.userData.far = Math.max(130, geo.boundingSphere.radius * 90 * (L[0].sx || L[0].s || 1)) + r; CELLS.push(im); parent.add(im); out.push(im); }
  return out;
}
const spriteTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();
const glow = (c, s, k = 1) => { const m = new T.Sprite(new T.SpriteMaterial({ map: spriteTex, color: col(c).multiplyScalar(k), blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); m.scale.setScalar(s); return m; };
const hdr = (c, k) => col(c).multiplyScalar(k);

/* ---------- tree and prop shapes ---------- */
const shapes = {
  palm() { const P = [], bend = t => [t * t * 1.6, t * 8.2]; const rows = []; const K = shapes.lite ? 4 : 7, J = shapes.lite ? 5 : 7; for (let i = 0; i <= K; i++) { const t = i / K, [x, y] = bend(t), r = 0.34 - t * 0.16 + (i === 0 ? 0.14 : 0); rows.push(Array.from({ length: J }, (_, j) => { const a = -j / J * 6.283; return [x + Math.cos(a) * r, y, Math.sin(a) * r]; })); }
    P.push(tint(crease(loft(rows), 60), 0x8a6747, 0, (p, i) => 0.7 + 0.3 * Math.abs(Math.sin(p.getY(i) * 4)))); const [tx, ty] = bend(1);
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + (i % 2) * 0.2, L = 3.9 + (i % 3) * 0.5, pos = [], up = i % 2 ? 0.5 : 1.1, S = shapes.lite ? 3 : 6; const at = (t, s) => { const y = up * Math.sin(t * 2.6) * 1.1 - t * t * 2.3, w = 0.62 * Math.sin(Math.min(1, t * 1.15 + 0.1) * Math.PI) + 0.02, r = t * L; return [tx + Math.cos(a) * r - Math.sin(a) * s * w, ty + y - Math.abs(s) * 0.32 * w, Math.sin(a) * r + Math.cos(a) * s * w]; };
      for (let k = 0; k < S; k++) { const t = k / S, u = (k + 1) / S; for (const s of [-1, 1]) { const A = at(t, 0), B = at(u, 0), C = at(t, s), D = at(u, s); s > 0 ? pos.push(...A, ...C, ...B, ...B, ...C, ...D) : pos.push(...A, ...B, ...C, ...B, ...D, ...C); } }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); const n = g.attributes.normal; for (let k = 0; k < n.count; k++) if (n.getY(k) < 0) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k)); P.push(tint(g, i % 2 ? 0x3f9a4c : 0x57ab4a, 0, (p, q) => 0.62 + 0.38 * clamp((p.getY(q) - ty + 1.5) / 2, 0, 1))); }
    if (!shapes.lite) for (let i = 0; i < 3; i++) P.push(tint(noUv(xf(new T.IcosahedronGeometry(0.24, 1), tx + Math.cos(i * 2.1) * 0.3, ty - 0.25, Math.sin(i * 2.1) * 0.3)), 0x6b4423)); return merge(P); },
  pine(snow) { const P = [tint(noUv(xf(new T.CylinderGeometry(0.2, 0.36, 2.4, 6), 0, 1.2, 0)), 0x5c4030)]; for (let i = 0; i < 5; i++) { const t = i / 4, r = 2.9 - t * 2.1, n = 11, pos = [], y = 1.8 + t * 6.2, h = 3 - t * 0.7; for (let j = 0; j < n; j++) { const f = k => { const a = k / n * 6.283 + i, q = r * (k % 1 ? 0.72 : 1); return [Math.cos(a) * q, y + (k % 1 ? 0.35 : -0.15), Math.sin(a) * q]; }; pos.push(0, y + h, 0, ...f(j + 0.5), ...f(j), 0, y + h, 0, ...f(j + 1), ...f(j + 0.5)); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); const c0 = col(0x1f5a41), c1 = col(snow ? 0xf2f8ff : 0x3f8a55), a = [], p = g.attributes.position; for (let k = 0; k < p.count; k++) { const u = clamp((p.getY(k) - y) / h * (snow ? 2.6 : 1), 0, 1), c = c0.clone().lerp(c1, u); a.push(c.r, c.g, c.b); } g.setAttribute('color', new T.Float32BufferAttribute(a, 3)); P.push(g); } return merge(P); },
  bush(c = 0x4d8f45) { const P = []; [[0, 0.7, 0, 1.1], [0.9, 0.5, 0.3, 0.8], [-0.8, 0.5, -0.2, 0.85], [0.1, 0.45, 0.9, 0.7]].forEach(([x, y, z, s]) => { const g = noUv(new T.IcosahedronGeometry(s, shapes.lite ? 1 : 2)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.86 + 0.28 * noise2(p.getX(i) * 4 + 20 + x, p.getY(i) * 4 + p.getZ(i) * 3 + 40); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.85, p.getZ(i) * f); } xf(g, x, y, z); g.computeVertexNormals(); P.push(tint(g, c, 0, (q, i) => 0.55 + 0.5 * clamp(q.getY(i) / 1.6, 0, 1))); }); return merge(P); },
  tree(c = 0x4f9148) { const P = [tint(noUv(xf(new T.CylinderGeometry(0.2, 0.34, 3.4, 7), 0, 1.7, 0)), 0x6d4e38)]; [[0, 5, 0, 2.1], [1.3, 4.2, 0.5, 1.5], [-1.2, 4.4, -0.5, 1.6], [0.2, 4, 1.3, 1.4], [-0.1, 4.1, -1.4, 1.35]].forEach(([x, y, z, s]) => { const g = noUv(new T.IcosahedronGeometry(s, shapes.lite ? 1 : 2)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.84 + 0.32 * noise2(p.getX(i) * 2.4 + 20 + x, p.getY(i) * 2.4 + p.getZ(i) * 2 + 40); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); } xf(g, x, y, z); g.computeVertexNormals(); P.push(tint(g, c, 0, (q, i) => 0.5 + 0.55 * clamp((q.getY(i) - 2.6) / 4, 0, 1))); }); return merge(P); },
  rock() { const g = noUv(new T.IcosahedronGeometry(1, 2)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.7 + 0.55 * noise2(p.getX(i) * 2.2 + 30, p.getY(i) * 2.2 + p.getZ(i) * 1.7 + 50); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.8, p.getZ(i) * f); } return tint(crease(g, 28), 0x8b8389, 0, (q, i) => 0.6 + 0.45 * clamp(q.getY(i) + 0.4, 0, 1)); },
  house(wall = 0xfff3e0, roof = 0xd4603c, lit = 0) { const P = [], bx = (w, h, d, x, y, z, c, k) => P.push(tint(noUv(xf(new T.BoxGeometry(w, h, d), x, y, z)), c, k)); bx(5, 3.6, 4, 0, 1.8, 0, wall); bx(5.3, 0.25, 4.3, 0, 3.6, 0, wall);
    const s = new T.Shape(); s.moveTo(-2.5, 0); s.lineTo(0, 1.9); s.lineTo(2.5, 0); P.push(tint(noUv(xf(new T.ExtrudeGeometry(s, { depth: 5.6, bevelEnabled: false }), -2.8, 3.7, 0, 0, Math.PI / 2)), roof)); bx(0.6, 1.5, 0.6, 1.4, 5.2, 0.7, wall);
    for (const x of [-1.5, 0, 1.5]) for (const z of [2.02, -2.02]) x === 0 && z > 0 ? bx(0.9, 2, 0.1, 0, 1, z, 0x6d4a35) : bx(0.85, 1, 0.1, x, 2, z, lit ? 0xffc36b : 0x39516b, lit); return merge(P); },
  boat() { const rows = [[-3.6, 0.05, 1.1], [-2.4, 0.75, 1], [-0.5, 1.15, 0.9], [1.6, 1.1, 0.9], [2.8, 0.85, 0.95]].map(([z, w, h]) => [[0, -0.5, z], [w * 0.75, -0.1, z], [w, h, z], [w * 0.8, h - 0.12, z], [-w * 0.8, h - 0.12, z], [-w, h, z], [-w * 0.75, -0.1, z]]); const P = [tint(crease(loft(rows), 50), 0xffffff), tint(noUv(xf(new T.CylinderGeometry(0.07, 0.09, 9, 6), 0, 5, -0.3)), 0xb08a5f), tint(noUv(xf(new T.BoxGeometry(1.2, 0.6, 1.7), 0, 1.1, 0.4)), 0xc98d55)];
    const sail = (A, B, C, c) => { const g = new T.BufferGeometry(), S = 6, pos = [], pt = (u, v) => { const b = Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.9) * 0.9; return [0, 1, 2].map(k => (A[k] * (1 - u) + B[k] * u) * (1 - v) + C[k] * v + (k === 0 ? b : 0)); }; for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) { const a = pt(i / S, j / S), b = pt((i + 1) / S, j / S), d = pt(i / S, (j + 1) / S), e = pt((i + 1) / S, (j + 1) / S); pos.push(...a, ...b, ...d, ...b, ...e, ...d, ...a, ...d, ...b, ...b, ...d, ...e); } g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return tint(g, c); };
    P.push(sail([0, 1.7, -0.2], [0, 1.7, 2.9], [0, 9.2, -0.2], 0xfffaf0), sail([0, 1.6, -0.5], [0, 1.4, -3.4], [0, 8.4, -0.4], 0xff7a4a)); return merge(P); }
};
/* a glowing light ribbon that always faces the camera */
function ribbon(N, life, additive = true) {
  const g = new T.BufferGeometry(), pos = new Float32Array(N * 6), cl = new Float32Array(N * 8), idx = [], P = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('col', new T.BufferAttribute(cl, 4)); g.setIndex(idx); g.setDrawRange(0, 0);
  const side = new Float32Array(N * 2); for (let i = 0; i < N; i++) side[i * 2 + 1] = 1; g.setAttribute('sd', new T.BufferAttribute(side, 1));
  const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: additive ? T.AdditiveBlending : T.NormalBlending, vertexShader: 'attribute vec4 col; attribute float sd; varying vec4 c; varying float s; void main(){ c=col; s=sd*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec4 c; varying float s; void main(){ float e=1.-s*s; gl_FragColor=vec4(c.rgb*(.35+.65*e*e),c.a*e); ' + OUT + ' }' });
  const mesh = new T.Mesh(g, m), d = new T.Vector3(), v = new T.Vector3(), n = new T.Vector3(); mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, clear() { P.length = 0; g.setDrawRange(0, 0); }, push(p, c, a, w, t) { P.unshift({ x: p.x, y: p.y, z: p.z, r: c.r, g: c.g, b: c.b, a, w, t }); if (P.length > N) P.pop(); },
    update(cam, t) { while (P.length && t - P[P.length - 1].t > life) P.pop(); const L = P.length; g.setDrawRange(0, Math.max(0, (L - 1) * 6)); if (L < 2) return;
      for (let i = 0; i < L; i++) { const p = P[i], a = P[Math.max(0, i - 1)], b = P[Math.min(L - 1, i + 1)], f = Math.max(0, 1 - (t - p.t) / life); d.set(a.x - b.x, a.y - b.y, a.z - b.z); v.set(cam.position.x - p.x, cam.position.y - p.y, cam.position.z - p.z); n.crossVectors(d, v).normalize().multiplyScalar(p.w * (0.35 + 0.65 * f));
        const o = i * 6; pos[o] = p.x - n.x; pos[o + 1] = p.y - n.y; pos[o + 2] = p.z - n.z; pos[o + 3] = p.x + n.x; pos[o + 4] = p.y + n.y; pos[o + 5] = p.z + n.z; const q = i * 8, al = p.a * f; cl[q] = cl[q + 4] = p.r; cl[q + 1] = cl[q + 5] = p.g; cl[q + 2] = cl[q + 6] = p.b; cl[q + 3] = cl[q + 7] = al; }
      g.attributes.position.needsUpdate = g.attributes.col.needsUpdate = true; } };
}
function tick(now) { U.uTime.value = now / 1000 % 3600; }
return { U, Q, init, render, resize, watch, setSky, follow, lightFrom, tick, noise2, fbm, ridge, col, hdr, srgb, clamp, xf, tint, merge, crease, loft, oval, noUv, kit, terrain, carPaint, water, shore, clearCells, clouds, ribbon, scatterMesh, glow, spriteTex, shapes, noiseTex, SKY_GLSL, OUT };
})();
