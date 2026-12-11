(() => {
'use strict';
const VERSION = '3.10.1', KEY = 'animation-studio.v1', D2R = Math.PI / 180;
const $ = id => document.getElementById(id);
const el = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props || {}) { const v = props[k]; if (v === null || v === undefined || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } kids.flat().forEach(c => { if (c !== null && c !== undefined && c !== false) e.append(c); }); return e; };
const FORMATS = { '16:9': 16 / 9, 'iPhone': 9 / 19.5, 'iPad': 4 / 3, 'Square': 1 };
const TABS = [['cast', 'Cast'], ['direct', 'Direct'], ['timeline', 'Timeline'], ['pose', 'Poses'], ['scene', 'Scene'], ['rig', 'Rig'], ['file', 'File']];
const S = { profiles: [], cur: 2, scenes: AS.SCENES.map(AS.cleanScene), scene: 0, format: '16:9', tab: 'direct', playing: false, animOn: false, anim: null, animJSON: null, animNotes: [], t: 0, speed: 1, dirty: true, sel: null, selPt: -1, view: { z: 1, x: 0, y: 0 }, ideas: null, busy: false, actions: [], session: [], tlLoop: false, tlSel: null, tlScroll: 0, cast: null, sounds: [], chan: [{ mute: false, clips: [] }, { mute: false, clips: [] }], sndChan: 0, act: { list: null, id: null }, profileName: 'My profile', sheet: { desc: '', type: 'complex', style: 'flat', tail: false, keyed: false, views: 'front', prompt: '', shot: null }, sheetImport: 'auto', rigTool: 'outline', poses: [], poseName: '', sheets: [], refs: [], keepRefs: true, bg: { desc: '', style: 'storybook', status: '', bad: false }, rigNotes: null, steps: null, storeNote: '' };
const cv = $('stage'), ctx = cv.getContext('2d'), layer = document.createElement('canvas'), lctx = layer.getContext('2d');
let dpr = 1, lastSol = null, lastXf = null, drag = null, toastT = 0;
const cur = () => S.profiles[S.cur], curRig = () => cur().rig;
/* Activity log: one line for each thing the user asked the app to do, kept with the profile. What the app answered is not logged, with two exceptions the user asked for: every prompt the app writes for an image model, and a note for each picture Spicy sends back. */
const logPrompt = (what, prompt) => logIt(`Image prompt ${what}: ${prompt}`, 8000);
const LOG_MAX = 3000; let logT = 0;
const cleanLog = l => (Array.isArray(l) ? l : []).filter(x => x && typeof x.m === 'string' && typeof x.t === 'string').slice(-LOG_MAX).map(x => ({ t: x.t.slice(0, 30), m: x.m.slice(0, 8000) }));
function logIt(text, max) {
  text = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, max || 300); if (!text) return; const L = S.log = S.log || [], last = L[L.length - 1], now = new Date();
  if (last && last.m === text && now - new Date(last.t) < 1500) return; L.push({ t: now.toISOString(), m: text }); if (L.length > LOG_MAX) L.splice(0, L.length - LOG_MAX);
  clearTimeout(logT); logT = setTimeout(() => { if (S.logReady && S.profiles.length) { try { store(); } catch (e) { } } }, 1500);
}
const logText = n => (S.log || []).slice(-(n || LOG_MAX)).map(e => { const d = new Date(e.t); return (isNaN(d) ? e.t : d.toLocaleString()) + '  ' + e.m; }).join('\n');
/* A question with buttons, drawn in the page because browser pop-ups are blocked in some views. Resolves to { pick, text } or null. */
function choose(title, text, buttons, input) {
  return new Promise(res => {
    const inp = input ? el('input', { type: 'text', id: 'dlgIn', value: input.value, maxlength: 40 }) : null, done = v => { ov.remove(); res(v === null ? null : { pick: v, text: inp ? inp.value : '' }); };
    const ov = el('div', { id: 'dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onkeydown: e => { if (e.key === 'Escape') done(null); } }, el('div', { class: 'dlgBox' }, el('h2', { text: title }), el('p', { text }), inp ? [el('label', { for: 'dlgIn', text: input.label }), inp] : null, el('div', { class: 'row' }, buttons.map(([label, val, cls]) => btn(label, () => done(val), cls ? { class: cls } : undefined)))));
    document.body.append(ov); (inp || ov.querySelector('button')).focus();
  });
}
const toast = m => { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', 2800); };
const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- Claude ---------- */
let samp;
async function getSample() { if (samp !== undefined) return samp; try { samp = (window.claude && typeof window.claude.use === 'function') ? await window.claude.use('sample') : null; } catch (e) { samp = null; } $('aiPill').textContent = samp ? 'Claude connected' : 'Claude not reachable here'; return samp; }
async function ask(prompt, opt) {
  opt = opt || {}; const s = await getSample(); if (!s) throw { code: 'no_claude', message: 'Claude is not reachable from this view.' };
  const o = { modelTier: opt.tier || 'default', cache: false }; if (opt.onText) o.onText = opt.onText;
  if (opt.images) { let lim = {}; try { lim = await s.limits(); } catch (e) { } if (!lim || !lim.images) throw { code: 'no_images', message: 'This view cannot send pictures to Claude.' }; o.images = opt.images; }
  const r = await s(prompt, o), t = String((r && r.text) || ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw { code: r && r.truncated ? 'cut_off' : 'not_json', message: r && r.truncated ? 'The reply was cut off before any JSON finished.' : 'Claude replied without JSON: "' + t.slice(0, 140) + '"' };
  try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { throw { code: r.truncated ? 'cut_off' : 'bad_json', message: r.truncated ? 'The reply was cut off in the middle of the JSON.' : 'The JSON in the reply did not parse: ' + e.message }; }
}
function explain(e) {
  const code = (e && e.code) || 'error', msg = (e && e.message) || String(e);
  const tip = { no_claude: 'Open this page inside claude.ai to use the AI steps. Built-in motions and hand editing still work.', not_granted: 'Allow this page to ask Claude when prompted, then try again.', rate_limited: 'Claude is limiting requests from this page. Wait a minute, then try again.', cut_off: 'Ask for something shorter, or try again.', not_json: 'Try again, or rephrase the request.', bad_json: 'Try again.', no_images: 'Rig the picture by hand in the Rig tab.', too_few_pieces: 'Make the sheet again with more space between the pieces.' }[code] || 'Try again.';
  return `${msg} [${code}] ${tip}`;
}

/* ---------- storage ---------- */
const clone = o => JSON.parse(JSON.stringify(o)), aid = () => 'a' + uid();
const slug = t => String(t).replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/ +/g, '-') || 'animation-studio';
function cleanAction(a) { return a && a.json && Array.isArray(a.json.keyframes) && a.json.keyframes.length ? { id: String(a.id || aid()), title: String(a.title || a.json.title || 'Untitled').slice(0, 60), json: a.json, savedId: a.savedId, repeat: AS.clamp((a.repeat | 0) || 1, 1, 8), history: [] } : null; }
/* ---------- sound: a library of files and clips placed on channels ---------- */
const packSounds = () => S.sounds.map(s => ({ id: s.id, name: s.name, dur: s.dur, data: s.data }));
function takeSounds(d) {
  stopAudio(); S.sounds = (Array.isArray(d.sounds) ? d.sounds : []).filter(s => s && typeof s.id === 'string').slice(0, 40).map(s => ({ id: s.id, name: String(s.name || 'Sound').slice(0, 40), dur: AS.clamp(+s.dur || 1, 0.05, 3600), data: typeof s.data === 'string' && /^data:(audio|video|application)\/[\w.+-]+;base64,/.test(s.data) ? s.data : undefined }));
  const ch = (Array.isArray(d.soundChannels) ? d.soundChannels : []).slice(0, 8).map(c => ({ mute: !!(c && c.mute), clips: (Array.isArray(c && c.clips) ? c.clips : []).filter(k => k && S.sounds.some(s => s.id === k.sid)).slice(0, 60).map(k => ({ id: String(k.id || aid()), sid: k.sid, start: AS.clamp(+k.start || 0, 0, 3600), gain: AS.clamp(k.gain === undefined ? 1 : +k.gain || 0, 0, 2) })) }));
  while (ch.length < 2) ch.push({ mute: false, clips: [] }); S.chan = ch; S.sndChan = 0;
}
let actx = null, mixOut = null, recDest = null, voices = [], audioOn = false, audioRef = null;
const hasClips = () => S.chan.some(c => c.clips.length);
const soundEnd = () => { let e = 0; for (const c of S.chan) for (const k of c.clips) { const s = S.sounds.find(x => x.id === k.sid); e = Math.max(e, k.start + (s ? s.dur : 0)); } return e; };
function b64buf(u) { const b = atob(u.slice(u.indexOf(',') + 1)), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out.buffer; }
function decode(data) { return new Promise((res, rej) => { try { const pr = actx.decodeAudioData(b64buf(data), res, () => rej(new Error('This file is not a sound format this browser can play.'))); if (pr && pr.catch) pr.catch(() => { }); } catch (e) { rej(e); } }); }
/* Browsers only let sound start after a tap, so this runs from the Play and Add buttons. */
function primeAudio() {
  try { if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false; actx = new AC(); mixOut = actx.createGain(); mixOut.connect(actx.destination); } if (actx.state === 'suspended') { const p = actx.resume(); if (p && p.catch) p.catch(() => { }); }
    for (const s of S.sounds) { if (s.buf || s.busy || !s.data) continue; s.busy = true; decode(s.data).then(b => { s.buf = b; s.dur = b.duration; s.busy = false; }, () => { s.busy = false; s.bad = true; }); } return true; } catch (e) { return false; }
}
function stopAudio() { for (const v of voices) { try { v.stop(); } catch (e) { } } voices = []; audioOn = false; }
function startAudio(t) {
  stopAudio(); if (!actx || actx.state !== 'running') return; const now = actx.currentTime + 0.04, rate = S.speed || 1;
  for (const ch of S.chan) { if (ch.mute) continue; for (const c of ch.clips) { const s = S.sounds.find(x => x.id === c.sid); if (!s || !s.buf) continue; const off = t - c.start; if (off >= s.buf.duration) continue; const src = actx.createBufferSource(), g = actx.createGain(); src.buffer = s.buf; src.playbackRate.value = rate; g.gain.value = c.gain; src.connect(g); g.connect(mixOut); if (off >= 0) src.start(now, off); else src.start(now - off / rate); voices.push(src); } }
  audioOn = true; audioRef = { t, wall: performance.now(), rate };
}
function syncAudio() {
  const want = S.playing && S.animOn && S.act.list === 'timeline' && S.tab !== 'rig' && hasClips(); if (!want) { if (audioOn) stopAudio(); return; }
  const tt = tlTime(); if (!audioOn) { startAudio(tt); return; } const exp = audioRef.t + (performance.now() - audioRef.wall) / 1000 * audioRef.rate; if (Math.abs(exp - tt) > 0.35 || audioRef.rate !== (S.speed || 1)) startAudio(tt);
}
async function addSound(file) {
  if (!file) return; if (file.size > 8e6) return toast('That sound file is over 8 MB. Use a shorter or more compressed file.'); if (!primeAudio()) return toast('This browser cannot play sound here.');
  try { const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('The file could not be read.')); r.readAsDataURL(file); }), buf = await decode(data);
    const s = { id: aid(), name: String(file.name || 'Sound').replace(/\.[^.]+$/, '').slice(0, 40) || 'Sound', data, dur: buf.duration, buf }; S.sounds.push(s); placeSound(s); } catch (e) { toast('Could not add the sound: ' + (e.message || e)); }
}
function placeSound(s) { const ch = S.chan[S.sndChan] || S.chan[0], c = { id: aid(), sid: s.id, start: Math.round((S.act.list === 'timeline' ? tlTime() : 0) * 20) / 20, gain: 1 }; ch.clips.push(c); S.tlSel = c.id; tlChanged(); toast(`Added "${s.name}" to Sound ${S.chan.indexOf(ch) + 1} at ${c.start.toFixed(1)}s.` + (S.storeNote ? ' ' + S.storeNote : '')); }
/* ---------- speech and thought bubbles ---------- */
function cleanBubbles(l) { return (Array.isArray(l) ? l : []).filter(b => b && typeof b === 'object').slice(0, 80).map(b => ({ id: String(b.id || aid()), kind: b.kind === 'thought' ? 'thought' : 'speech', text: String(b.text || '').slice(0, 200), start: AS.clamp(+b.start || 0, 0, 3600), dur: AS.clamp(+b.dur || 2, 0.3, 60) })); }
const hasBubbles = () => S.profiles.some(p => p.bubbles.length), bubEnd = () => { let e = 0; for (const p of S.profiles) for (const b of p.bubbles) e = Math.max(e, b.start + b.dur); return e; };
function drawBubble(g, b, x, yTop, W, H, alpha) {
  const fs = Math.max(12 * dpr, Math.min(24 * dpr, H * 0.045)), maxW = Math.max(90 * dpr, W * 0.36), lines = []; let line = '';
  g.save(); g.font = `700 ${fs}px "Atkinson Hyperlegible",system-ui,sans-serif`;
  for (const w of (b.text.trim() || '…').split(/\s+/)) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; } if (line) lines.push(line); lines.splice(6);
  const tw = Math.max(...lines.map(l => g.measureText(l).width)), pad = fs * 0.7, bw = Math.max(tw + pad * 2, fs * 3), bh = lines.length * fs * 1.25 + pad * 1.5, gap = fs * 1.6, thought = b.kind === 'thought';
  const bx = AS.clamp(x - bw * 0.3, 4 * dpr, Math.max(4 * dpr, W - bw - 4 * dpr)), by = Math.max(4 * dpr, yTop - gap - bh), r = thought ? Math.min(bh / 2, bw / 2) : Math.min(fs * 0.8, bh / 2), ax = AS.clamp(x, bx + r + fs * 0.5, bx + bw - r - fs * 0.5), tipY = Math.max(by + bh + fs * 0.5, Math.min(yTop - fs * 0.2, by + bh + gap));
  g.globalAlpha = alpha; g.fillStyle = '#ffffff'; g.strokeStyle = '#1b2130'; g.lineWidth = 2.5 * dpr; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(bx + r, by); g.arcTo(bx + bw, by, bx + bw, by + bh, r); g.arcTo(bx + bw, by + bh, bx, by + bh, r); g.arcTo(bx, by + bh, bx, by, r); g.arcTo(bx, by, bx + bw, by, r); g.closePath(); g.fill(); g.stroke();
  if (thought) { [[0.3, 0.3], [0.62, 0.2], [0.9, 0.12]].forEach(([k, s]) => { g.beginPath(); g.arc(ax + (x - ax) * k, by + bh + (tipY - by - bh) * k + fs * 0.1, fs * s, 0, 6.2832); g.fill(); g.stroke(); }); }
  else { const hw = fs * 0.45; g.beginPath(); g.moveTo(ax - hw, by + bh - dpr); g.lineTo(x, tipY); g.lineTo(ax + hw, by + bh - dpr); g.fill(); g.stroke(); g.beginPath(); g.moveTo(ax - hw + 2 * dpr, by + bh - 0.5 * dpr); g.lineTo(ax + hw - 2 * dpr, by + bh - 0.5 * dpr); g.strokeStyle = '#ffffff'; g.lineWidth = 3.5 * dpr; g.stroke(); }
  g.fillStyle = '#1b2130'; g.textAlign = 'center'; g.textBaseline = 'middle'; lines.forEach((l, i) => g.fillText(l, bx + bw / 2, by + pad * 0.75 + fs * 0.62 + i * fs * 1.25));
  g.restore();
}
function cleanTimeline(list) { return (Array.isArray(list) ? list : []).map(r => { const s = cleanAction(r); if (!s) return null; return { id: s.id, title: s.title, json: s.json, repeat: s.repeat, x: typeof r.x === 'number' && isFinite(r.x) ? AS.clamp(r.x, 0, 1) : null, wait: AS.clamp(+r.wait || 0, 0, 60), hidden: !!r.hidden, pose: !!r.pose, face: AS.FACES.includes(r.face) ? r.face : '' }; }).filter(Boolean); }
function cleanKf(k) { const o = { name: 'My action', loop: false, keys: [], sel: -1 }; if (!k || typeof k !== 'object') return o; o.name = String(k.name || o.name).slice(0, 60); o.loop = !!k.loop; o.keys = (Array.isArray(k.keys) ? k.keys : []).filter(q => q && q.pose && typeof q.pose === 'object').slice(0, 60).map(q => ({ id: String(q.id || aid()), gap: AS.clamp(+q.gap || 1, 0.05, 20), ease: ['linear', 'in', 'out', 'inOut', 'step'].includes(q.ease) ? q.ease : 'inOut', pose: q.pose, x: AS.clamp(+q.x || 0.5, 0, 1), lift: AS.clamp(+q.lift || 0, 0, 0.4) })); return o; }
/* Older saves kept one shared timeline whose position meant "moves to". Give it to one character and shift positions to "starts at". */
function legacyTimeline(d) { const tl = cleanTimeline(d.timeline); if (!tl.length || S.profiles.some(p => p.timeline.length)) return; const start = typeof d.tlStart === 'number' ? d.tlStart : typeof d.timelineStart === 'number' ? d.timelineStart : 0.5, ends = tl.map(s => s.x); tl.forEach((s, i) => { s.x = i === 0 ? start : ends[i - 1]; }); cur().timeline = tl; }
function packProfile(p) { return { id: p.id, name: p.rig.name, painted: p.painted, rigEdited: p.rigEdited || undefined, rig: AS.rawRig(p.rig), pose: p.pose, animations: [], chat: p.chat.slice(-24), scene: p.scene, timeline: p.timeline, bubbles: p.bubbles, tlStart: p.tlStart, onTL: !!p.onTL, tlHidden: !!p.tlHidden, kf: p.kf, place: p.place, group: p.group, view: p.view }; }
function store() {
  try { sessionStorage.setItem(KEY + '.session', JSON.stringify(S.session.map(a => ({ id: a.id, title: a.title, json: a.json, savedId: a.savedId })))); } catch (e) { }
  const data = { v: 2, poses: S.poses, sheets: S.sheets, refs: S.refs, sounds: packSounds(), soundChannels: S.chan, actions: S.actions, tlLoop: S.tlLoop, profileName: S.profileName, log: (S.log || []).slice(-1000), paintedSeen: S.paintedSeen || [], profiles: S.profiles.map(p => { const o = packProfile(p); if (p.painted && !p.rigEdited) o.rig = { painted: p.painted }; return o; }), scenes: S.scenes.slice(AS.SCENES.length).map(sc => sc.painted ? { painted: sc.painted, name: sc.name } : sc), settings: { format: S.format, scene: S.scene, cur: S.cur } };
  try { localStorage.setItem(KEY, JSON.stringify(data)); S.storeNote = ''; }
  catch (e0) { try { data.sounds = data.sounds.map(s => Object.assign({}, s, { data: undefined })); data.sheets = []; data.refs = []; localStorage.setItem(KEY, JSON.stringify(data)); S.storeNote = 'Sounds and painted parts sheets are too large for this browser\u2019s storage. Save a profile file to keep them.'; return; } catch (e1) { }
    try { data.profiles = data.profiles.filter(p => !p.rig.image && !p.rig.sheet); data.scenes = data.scenes.map(sc => sc.image ? Object.assign({}, sc, { image: undefined, img: undefined }) : sc); localStorage.setItem(KEY, JSON.stringify(data)); S.storeNote = 'Imported pictures are too large for this browser’s storage. Save a file to keep them.'; } catch (e2) { S.storeNote = 'This view cannot keep data between visits. Save a file to keep your work.'; } }
}
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The picture could not be read.')); i.src = src; }); }
async function unpackProfile(o) {
  const pc = o.rig && o.rig.painted ? PAINTED.find(c => c.key === o.rig.painted) : null; if (o.rig && o.rig.painted && !pc) throw new Error('A painted character is no longer in this version.');
  const rig = pc ? JSON.parse(JSON.stringify(pc.rig)) : o.rig; if (!rig || !Array.isArray(rig.pieces) || !rig.pieces.length) throw new Error('A character in the file has no rig.');
  rig.pieces.forEach(p => { p.shapes = p.shapes || []; if (p.role === 'elbow' && Array.isArray(p.range) && (p.range[0] === 0 || p.range[1] === 0)) p.range = AS.defaultRange('elbow', p.side); });
  if (rig.sheet && rig.sheetLayers !== 3) { const by = {}; rig.pieces.forEach(p => { by[p.id] = p; }); for (const p of rig.pieces) { let d = 0, q = p; while (q.parent && by[q.parent] && d < 20) { q = by[q.parent]; d++; } p.layer = p.role === 'extra' ? 1 : p.role === 'neck' || p.front ? 5 : p.role === 'head' ? 6 : Math.max(1, 4 - d); p.z = p.layer - d * 0.001; } rig.sheetLayers = 3; }
  AS.prepRig(rig);
  const p = { id: o.id || uid(), rig, pose: o.pose || {}, animations: Array.isArray(o.animations) ? o.animations : [], chat: Array.isArray(o.chat) ? o.chat : [], scene: o.scene === undefined ? null : o.scene, timeline: cleanTimeline(o.timeline), bubbles: cleanBubbles(o.bubbles), onTL: !!o.onTL, tlHidden: !!o.tlHidden, tlStart: typeof o.tlStart === 'number' ? AS.clamp(o.tlStart, 0, 1) : 0.5, place: o.place && typeof o.place === 'object' ? { x: AS.clamp(+o.place.x || 0.5, 0, 1), lift: AS.clamp(+o.place.lift || 0, 0, 0.4) } : { x: 0.5, lift: 0 }, kf: cleanKf(o.kf) };
  if (typeof o.group === 'string') p.group = o.group.slice(0, 40); if (AS.VIEW_KEYS.includes(o.view)) p.view = o.view;
  if (pc) p.painted = pc.key; else if (typeof o.painted === 'string' && PAINTED.some(c => c.key === o.painted)) { p.painted = o.painted; p.rigEdited = true; }
  if (rig.image) { try { rig.img = await loadImg(rig.image); buildSprites(rig); } catch (e) { rig.image = undefined; } }
  if (!rig.image) for (const q of rig.pieces) { if (typeof q.tex === 'string' && /^data:image\//.test(q.tex)) { try { q.sprite = { c: await loadImg(q.tex), x: q.tx, y: q.ty, w: q.tw, h: q.th }; } catch (e) { } } }
  return p;
}
/* ---------- the painted cast ----------
   PAINTED (src/cast.js) holds characters Spicy painted as parts sheets in each of the eight styles, rigged by the app, each with
   a background painted in the same style. They come first in a new cast, before the seven drawn characters. A painted character
   or background is kept in browser storage by name only, unless its rig was edited. */
const styleName = k => (AS.STYLES.find(x => x[0] === k) || [0, k])[1];
function paintedScene(key) { const c = PAINTED.find(x => x.key === key); if (!c) return null; const sc = AS.cleanScene({ name: c.name, image: c.bg }); sc.painted = key; return sc; }
async function freshCast() {
  S.scenes = AS.SCENES.map(AS.cleanScene);
  const got = await Promise.all(PAINTED.map(c => unpackProfile({ id: 'painted-' + c.key, rig: { painted: c.key } }).catch(() => null))), ps = [];
  PAINTED.forEach((c, i) => { const p = got[i]; if (!p) return; S.scenes.push(paintedScene(c.key)); p.scene = S.scenes.length - 1; ps.push(p); });
  S.profiles = ps.concat(builtins()); S.cur = 0; S.scene = ps.length ? ps[0].scene : 0; hydrateScenes(); S.paintedSeen = PAINTED.map(c => c.key);
}
/* A saved cast from an earlier version gets the painted characters added since, at the front. A painted character the user
   deleted stays deleted: every key this browser was given is remembered. Saves from before this list existed get every one
   they do not already have. */
async function addNewPainted(d) {
  const seen = new Set(Array.isArray(d.paintedSeen) ? d.paintedSeen : []), have = new Set(S.profiles.map(p => p.painted).filter(Boolean));
  const add = PAINTED.filter(c => !seen.has(c.key) && !have.has(c.key)), got = await Promise.all(add.map(c => unpackProfile({ id: 'painted-' + c.key, rig: { painted: c.key } }).catch(() => null))), ps = [];
  add.forEach((c, i) => { const p = got[i]; if (!p) return; const sc = paintedScene(c.key); if (sc) { S.scenes.push(sc); p.scene = S.scenes.length - 1; } ps.push(p); });
  if (ps.length) { S.profiles = ps.concat(S.profiles); S.cur = 0; S.scene = ps[0].scene != null ? ps[0].scene : S.scene; hydrateScenes(); }
  S.paintedSeen = [...new Set([...seen, ...PAINTED.map(c => c.key)])]; return ps.length;
}
function builtins() { return AS.CAST.map((spec, i) => { const rig = AS.buildCharacter(spec); AS.validateRig(rig); return { id: 'builtin' + i, rig, pose: {}, animations: [], chat: [], scene: null, timeline: [], bubbles: [], tlStart: 0.5, place: { x: 0.5, lift: 0 }, kf: cleanKf(null) }; }); }
const cleanRefs = (l, kind) => (Array.isArray(l) ? l : []).filter(x => x && typeof x.data === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(x.data)).slice(0, 12).map(x => ({ id: String(x.id || aid()), name: String(x.name || kind).slice(0, 40), data: x.data, kind: String(x.kind || kind).slice(0, 20), prompt: typeof x.prompt === 'string' ? x.prompt.slice(0, 8000) : undefined, t: typeof x.t === 'string' ? x.t.slice(0, 30) : undefined }));
function takeLists(d) { S.log = cleanLog(d.log); S.actions = (Array.isArray(d.actions) ? d.actions : []).map(cleanAction).filter(Boolean).map(a => ({ id: a.id, title: a.title, json: a.json })); S.tlLoop = !!(d.tlLoop || d.timelineLoop); S.poses = (Array.isArray(d.poses) ? d.poses : []).filter(x => x && x.pose && typeof x.pose === 'object').slice(0, 80).map(x => ({ id: String(x.id || aid()), name: String(x.name || 'Pose').slice(0, 40), pose: x.pose, lift: AS.clamp(+x.lift || 0, 0, 0.4) })); takeSounds(d); S.sheets = cleanRefs(d.sheets, 'Parts sheet'); S.refs = cleanRefs(d.refs, 'Background'); if (d.profileName || d.name) S.profileName = String(d.profileName || d.name).slice(0, 40); legacyTimeline(d); }
async function restore() {
  let d = null, ok = false; try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { }
  if (d && Array.isArray(d.profiles) && d.profiles.length) { try { const ps = []; (await Promise.all(d.profiles.map(o => unpackProfile(o).catch(() => null)))).forEach(p => { if (p) ps.push(p); }); if (!ps.length) throw new Error('empty'); S.profiles = ps; (d.scenes || []).forEach(s => S.scenes.push(s && s.painted ? paintedScene(s.painted) || AS.cleanScene({ name: s.name }) : AS.cleanScene(s))); hydrateScenes(); const st = d.settings || {}; if (FORMATS[st.format]) S.format = st.format; S.scene = AS.clamp(st.scene | 0, 0, S.scenes.length - 1); S.cur = AS.clamp(st.cur | 0, 0, ps.length - 1); takeLists(d); ok = true; } catch (e) { } }
  if (!ok) await freshCast(); else if (await addNewPainted(d)) store();
  try { S.session = (JSON.parse(sessionStorage.getItem(KEY + '.session') || '[]') || []).map(cleanAction).filter(Boolean); } catch (e) { S.session = []; }
  for (const p of S.profiles) { for (const j of p.animations || []) { const a = cleanAction({ json: j }); if (a) S.session.push(a); } p.animations = []; }
}

/* ---------- pictures: cut-out and sprites ---------- */
/* Remove the light edge a background leaves on a cut-out: peel edge pixels that look like the background, trim one pixel, and recolour the rim from the pixels just inside it. */
function defringe(d, W, H, key, passes) {
  const n = W * H, kd = i => Math.hypot(d[i] - key[0], d[i + 1] - key[1], d[i + 2] - key[2]);
  for (let pass = 0; key && pass < passes; pass++) { const kill = []; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 4; if (d[i + 3] < 128) continue; if ((d[i - 1] < 128 || d[i + 7] < 128 || d[i + 3 - W * 4] < 128 || d[i + 3 + W * 4] < 128) && kd(i) < 95) kill.push(i); } if (!kill.length) break; for (const i of kill) d[i + 3] = 0; }
  let A = new Uint8Array(n); for (let p = 0; p < n; p++) A[p] = d[p * 4 + 3] >= 128 ? 1 : 0;
  const erode = M => { const B = M.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (M[p] && !(M[p - 1] && M[p + 1] && M[p - W] && M[p + W])) B[p] = 0; } return B; };
  const E = erode(A), D = erode(erode(E)), dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, i = p * 4; if (!A[p]) { d[i + 3] = 0; continue; } if (D[p]) { d[i + 3] = 255; continue; }
    let q = -1; for (let r = 1; r <= 4 && q < 0; r++) for (const [dx, dy] of dirs) { const nx = x + dx * r, ny = y + dy * r; if (nx >= 0 && ny >= 0 && nx < W && ny < H && D[ny * W + nx]) { q = (ny * W + nx) * 4; break; } }
    if (q >= 0 && key && kd(q) > kd(i) + 12) { d[i] = d[q]; d[i + 1] = d[q + 1]; d[i + 2] = d[q + 2]; }
    if (E[p]) d[i + 3] = 255; else d[i + 3] = (q < 0 && key && kd(i) < 95) ? 0 : 120;
  }
}
function cutout(img) {
  const c = document.createElement('canvas'); c.width = c.height = 1000; const g = c.getContext('2d', { willReadFrequently: true });
  const k = Math.min(920 / img.width, 920 / img.height), w = img.width * k, h = img.height * k; g.drawImage(img, (1000 - w) / 2, (1000 - h) / 2, w, h);
  const x0 = Math.round((1000 - w) / 2), y0 = Math.round((1000 - h) / 2), W = Math.round(w), H = Math.round(h), id = g.getImageData(x0, y0, W, H), d = id.data, n = W * H;
  let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 16) clear++;
  const WHITE = [255, 255, 255]; let key = null, passes = 0;
  if (clear > n * 0.02) {
    /* already transparent: drop haze, then look for a light halo or sticker border left around the pieces */
    let ring = 0, light = 0, sr = 0, sg = 0, sb = 0, sn = 0;
    for (let i = 3; i < d.length; i += 4) { if (d[i] < 28) d[i] = 0; else if (d[i] < 200) { sr += d[i - 3]; sg += d[i - 2]; sb += d[i - 1]; sn++; } }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x, i = p * 4; if (d[i + 3] < 128) continue; if (d[i - 1] < 128 || d[i + 7] < 128 || d[i + 3 - W * 4] < 128 || d[i + 3 + W * 4] < 128) { ring++; if (Math.hypot(255 - d[i], 255 - d[i + 1], 255 - d[i + 2]) < 80) light++; } }
    if (ring && light / ring > 0.6) { key = WHITE; passes = 12; } else if (sn > 50) key = [sr / sn, sg / sn, sb / sn];
  } else {
    let r = 0, gg = 0, b = 0, m = 0; for (const [cx, cy] of [[2, 2], [W - 8, 2], [2, H - 8], [W - 8, H - 8]]) for (let y = cy; y < cy + 6; y++) for (let x = cx; x < cx + 6; x++) { const i = (y * W + x) * 4; r += d[i]; gg += d[i + 1]; b += d[i + 2]; m++; }
    r /= m; gg /= m; b /= m; key = [r, gg, b]; passes = 3; const T = 58, dist = i => Math.hypot(d[i] - r, d[i + 1] - gg, d[i + 2] - b), seen = new Uint8Array(n), stack = new Int32Array(n); let sp = 0;
    const push = p => { if (!seen[p] && dist(p * 4) < T) { seen[p] = 1; stack[sp++] = p; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (sp) { const p = stack[--sp], x = p % W, y = (p / W) | 0; d[p * 4 + 3] = 0; if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (y > 0) push(p - W); if (y < H - 1) push(p + W); }
    /* background shut inside a piece (between fingers, under an arm) is not reached from the edge: clear what is very close to the key */
    for (let p = 0; p < n; p++) if (!seen[p] && dist(p * 4) < T * 0.6) d[p * 4 + 3] = 0;
  }
  defringe(d, W, H, key, passes);
  /* despill: a sheet painted on green (or magenta) picks up tinted reflections on the pieces; pull that colour back to neutral */
  if (passes === 3) { const gk = key[1] - Math.max(key[0], key[2]) > 80, mk = Math.min(key[0], key[2]) - key[1] > 80;
    /* only within a few pixels of the background, where spill lands; a green or purple character keeps its own colour inside */
    const near = new Uint8Array(n); for (let p = 0; p < n; p++) near[p] = d[p * 4 + 3] < 60 ? 1 : 0;
    for (let it = 0; it < 4; it++) { const nx = near.slice(); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x; if (!near[p] && (near[p - 1] || near[p + 1] || near[p - W] || near[p + W])) nx[p] = 1; } near.set(nx); }
    if (gk || mk) for (let i = 0; i < d.length; i += 4) { if (!d[i + 3] || !near[i / 4]) continue; const r = d[i], gg = d[i + 1], b = d[i + 2];
      if (gk) { const m = Math.max(r, b); if (gg > m) d[i + 1] = m + (gg - m) * 0.15; } else { const m = Math.min(r, b); if (m > gg) { const e = (m - gg) * 0.85; d[i] = r - e; d[i + 2] = b - e; } } } }
  g.putImageData(id, x0, y0);
  let bx0 = 1000, by0 = 1000, bx1 = 0, by1 = 0; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (d[(y * W + x) * 4 + 3] > 60) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  if (bx1 <= bx0) { bx0 = 0; by0 = 0; bx1 = W; by1 = H; }
  return { canvas: c, box: { x0: x0 + bx0, y0: y0 + by0, w: bx1 - bx0, h: by1 - by0 } };
}
function templateRig(b) {
  const P = (fx, fy) => [Math.round(b.x0 + fx * b.w), Math.round(b.y0 + fy * b.h)], R = (a, c, d, e) => { const mx = (a + d) / 2, my = (c + e) / 2; return [P(a, c), P(mx, c), P(d, c), P(d, my), P(d, e), P(mx, e), P(a, e), P(a, my)]; };
  return { name: 'Imported character', notes: 'Starter Tier 1 rig placed by proportion. Fix outlines and pivots in the Rig tab.', pieces: [
    { id: 'body', parent: null, role: 'waist', side: 'center', pivot: P(.5, .62), outline: R(.28, .3, .72, .66) }, { id: 'head', parent: 'body', role: 'neck', side: 'center', pivot: P(.5, .31), outline: R(.24, 0, .76, .32) },
    { id: 'arm_l', parent: 'body', role: 'shoulder', side: 'left', pivot: P(.3, .36), outline: R(0, .3, .31, .68) }, { id: 'arm_r', parent: 'body', role: 'shoulder', side: 'right', pivot: P(.7, .36), outline: R(.69, .3, 1, .68) },
    { id: 'leg_l', parent: 'body', role: 'hip', side: 'left', pivot: P(.39, .65), outline: R(.2, .62, .5, 1) }, { id: 'leg_r', parent: 'body', role: 'hip', side: 'right', pivot: P(.61, .65), outline: R(.5, .62, .8, 1) }] };
}
function buildSprites(rig) {
  if (!rig.img) return;
  for (const p of rig.pieces) {
    const b = AS.bbox(p.outline), x = Math.floor(b.x0) - 2, y = Math.floor(b.y0) - 2, c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(b.w) + 4); c.height = Math.max(2, Math.ceil(b.h) + 4);
    const g = c.getContext('2d'), kids = rig.pieces.filter(q => q.parent === p.id), fillKids = () => { for (const k of kids) { g.beginPath(); AS.path(g, k.outline, false, true); g.fill(); } };
    g.translate(-x, -y); g.beginPath(); AS.path(g, p.outline, false, true); g.clip(); g.drawImage(rig.img, 0, 0, 1000, 1000);
    if (kids.length) {
      const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, gr = 0, bl = 0, n = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { r += d[i]; gr += d[i + 1]; bl += d[i + 2]; n++; }
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; fillKids();
      if (n) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = `rgb(${r / n | 0},${gr / n | 0},${bl / n | 0})`; fillKids(); g.globalCompositeOperation = 'destination-in'; g.drawImage(rig.img, 0, 0, 1000, 1000); }
      g.globalCompositeOperation = 'source-over';
      for (const k of kids) { let cr = 70; for (const q of k.outline) cr = Math.min(cr, Math.hypot(q[0] - k.pivot[0], q[1] - k.pivot[1])); g.save(); g.beginPath(); g.arc(k.pivot[0], k.pivot[1], Math.max(10, cr * 0.9), 0, 6.2832); g.clip(); g.drawImage(rig.img, 0, 0, 1000, 1000); g.restore(); }
    }
    p.sprite = { c, x, y };
  }
}

/* ---------- drawing ---------- */
function drawPiece(g, rig, p) {
  if (rig.img) { if (p.sprite) g.drawImage(p.sprite.c, p.sprite.x, p.sprite.y); return; }
  if (p.clip) { g.save(); g.beginPath(); AS.path(g, p.outline, false, true); g.clip(); }
  const cuts = p.sprite ? [AS.endCut(rig, p), AS.topCut(rig, p)].filter(Boolean) : [];
  for (const [x, y, dx, dy] of cuts) { const L = 5000; g.save(); g.beginPath(); g.moveTo(x - dy * L, y + dx * L); g.lineTo(x - dy * L - dx * L, y + dx * L - dy * L); g.lineTo(x + dy * L - dx * L, y - dx * L - dy * L); g.lineTo(x + dy * L, y - dx * L); g.closePath(); g.clip(); }
  if (p.sprite) g.drawImage(p.sprite.c, p.sprite.x, p.sprite.y, p.sprite.w, p.sprite.h);
  for (let i = 0; i < cuts.length; i++) g.restore();
  if (!p.sprite) for (const s of p.shapes) AS.drawShape(g, s, rig.ol || '#333');
  if (p.clip) g.restore();
}
function drawChar(g, rig, sol, xf) { g.save(); g.translate(xf.X, xf.Y); g.scale(xf.sx, xf.sy); g.translate(-xf.cx, -xf.low); for (const p of rig.zorder) { const m = sol.M[p.id]; g.save(); g.transform(m[0], m[1], m[2], m[3], m[4], m[5]); drawPiece(g, rig, p); g.restore(); } g.restore(); }
const scr = (xf, q) => [xf.X + (q[0] - xf.cx) * xf.sx, xf.Y + (q[1] - xf.low) * xf.sy];
function restSol(rig) { const s = AS.solve(rig, {}, 0); return { M: s.M, low: 0, pose: {}, root: { x: .5, lift: 0, rot: 0, scale: 1, flip: false } }; }
function fitXf(rig, W, H, pad) { const b = rig.box, k = Math.min(W / (b.w + pad), H / (b.h + pad)); return { X: W / 2 - (b.x0 + b.w / 2) * k, Y: H / 2 - (b.y0 + b.h / 2) * k, sx: k, sy: k, cx: 0, low: 0 }; }
function currentSol() { const rig = curRig(), pl = cur().place || {}; if (S.anim && S.animOn) return AS.fullPose(S.anim, rig, S.t); return AS.finalize(rig, cur().pose, { x: pl.x === undefined ? 0.5 : pl.x, lift: pl.lift || 0 }, false); }
function drawActor(rig, sol, sc, W, H, keep) {
  const charH = Math.min(AS.CHAR_H * H, 1.25 * W) * sol.root.scale, k = charH / rig.heightG, floorY = AS.FLOOR_Y * H;
  const xf = { X: sol.root.x * W, Y: floorY - sol.root.lift * charH, sx: k * (sol.root.flip ? -1 : 1), sy: k, cx: rig.cxG, low: sol.low };
  const sh = AS.clamp(1 - sol.root.lift * 3, 0.25, 1); ctx.fillStyle = `rgba(0,0,0,${0.24 * sh})`; ctx.beginPath(); ctx.ellipse(xf.X, floorY, rig.box.w * k * 0.36 * sh, rig.box.w * k * 0.06 * sh, 0, 0, 6.2832); ctx.fill();
  if (layer.width !== W || layer.height !== H) { layer.width = W; layer.height = H; }
  lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.globalCompositeOperation = 'source-over'; lctx.globalAlpha = 1; lctx.clearRect(0, 0, W, H); drawChar(lctx, rig, sol, xf);
  lctx.globalCompositeOperation = 'source-atop'; lctx.globalAlpha = 0.14; lctx.fillStyle = sc.light; lctx.fillRect(0, 0, W, H);
  ctx.drawImage(layer, 0, 0); if (keep) { lastSol = sol; lastXf = xf; } return xf;
}
const tlTime = () => (S.anim && S.anim.loop ? S.t % S.anim.duration : S.t);
function drawStage() {
  const W = cv.width, H = cv.height, sc = S.scenes[S.scene] || S.scenes[0]; AS.drawScene(ctx, sc, W, H);
  if (S.cast && S.cast.length && S.animOn && S.act.list === 'timeline') { lastSol = null; const tt = tlTime(); for (const a of S.cast.slice().sort((x, y) => (x.p === cur()) - (y.p === cur()))) { if (hiddenAt(a, tt)) { a.sx = null; continue; } const v = a.p.group ? viewFor(a.p, AS.facingAt(a.p.timeline, a.json.spans, tt, a.p.view)) : { p: a.p }, rig = v.p.rig, anim = v.p === a.p ? a.anim : (a.alt[v.p.id] || (a.alt[v.p.id] = AS.checkAnimation(a.json, rig).anim)), sol = AS.fullPose(anim, rig, tt); if (v.mirror) sol.root.flip = !sol.root.flip; const xf = drawActor(rig, sol, sc, W, H, a.p === cur() && v.p === a.p); a.sx = xf.X; a.half = rig.box.w * xf.sy * 0.5; a.top = xf.Y + (rig.topG - sol.low) * xf.sy; }
    for (const a of S.cast) for (const b of a.p.bubbles) if (a.sx !== null && tt >= b.start && tt < b.start + b.dur) drawBubble(ctx, b, a.sx, a.top, W, H, AS.clamp(Math.min((tt - b.start) / 0.15, (b.start + b.dur - tt) / 0.15), 0, 1));
    return; }
  drawActor(curRig(), currentSol(), sc, W, H, true);
}
function rigXf() { const rig = curRig(), f = fitXf(rig, cv.width, cv.height, 140), z = f.sx * S.view.z, b = rig.box; return { X: cv.width / 2 - (b.x0 + b.w / 2) * z + S.view.x, Y: cv.height / 2 - (b.y0 + b.h / 2) * z + S.view.y, sx: z, sy: z, cx: 0, low: 0 }; }
function drawRig() {
  const W = cv.width, H = cv.height, rig = curRig(), xf = rigXf(), q = 14 * dpr;
  for (let y = 0; y < H; y += q) for (let x = 0; x < W; x += q) { ctx.fillStyle = ((x / q + y / q) & 1) ? '#c9ccd3' : '#e6e8ec'; ctx.fillRect(x, y, q, q); }
  drawChar(ctx, rig, restSol(rig), xf); lastXf = xf;
  const P = p => scr(xf, p);
  for (const p of rig.zorder) { const sel = p.id === S.sel; ctx.beginPath(); AS.path(ctx, p.outline.map(P), false, true); ctx.lineWidth = (sel ? 2.5 : 1.2) * dpr; ctx.strokeStyle = sel ? '#e2a100' : 'rgba(20,30,50,.55)'; ctx.setLineDash(sel ? [] : [5 * dpr, 4 * dpr]); ctx.stroke(); ctx.setLineDash([]); }
  const tgt = S.rigTool === 'target'; if (tgt || S.rigTool === 'joint') for (const p of rig.pieces) { if (!p.parent) continue; const t = P(AS.targetOf(rig, p)), c = P(p.pivot), sel = p.id === S.sel, r = (tgt ? (sel ? 14 : 11) : 6) * dpr; if (Math.hypot(t[0] - c[0], t[1] - c[1]) > 3 * dpr) { ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(t[0], t[1]); ctx.setLineDash([4 * dpr, 4 * dpr]); ctx.strokeStyle = '#a86400'; ctx.lineWidth = 1.5 * dpr; ctx.stroke(); ctx.setLineDash([]); } ctx.beginPath(); ctx.moveTo(t[0], t[1] - r); ctx.lineTo(t[0] + r, t[1]); ctx.lineTo(t[0], t[1] + r); ctx.lineTo(t[0] - r, t[1]); ctx.closePath(); ctx.fillStyle = sel ? '#e2a100' : 'rgba(255,255,255,.9)'; ctx.fill(); ctx.strokeStyle = '#a86400'; ctx.lineWidth = 2 * dpr; ctx.stroke(); }
  for (const p of rig.pieces) { const c = P(p.pivot), sel = p.id === S.sel, r = (S.rigTool === 'joint' ? (sel ? 12 : 9) : S.rigTool === 'target' ? 4 : (sel ? 8 : 6)) * dpr; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 6.2832); ctx.fillStyle = sel ? '#0f7f78' : '#ffffff'; ctx.fill(); ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#0f7f78'; ctx.stroke(); ctx.beginPath(); ctx.moveTo(c[0] - r, c[1]); ctx.lineTo(c[0] + r, c[1]); ctx.moveTo(c[0], c[1] - r); ctx.lineTo(c[0], c[1] + r); ctx.strokeStyle = sel ? '#ffffff' : '#0f7f78'; ctx.lineWidth = 1.5 * dpr; ctx.stroke(); }
  const s = rig.byId[S.sel];
  if (drag && drag.targets) { for (const t of drag.targets) { const c = P(t), hit = drag.snap === t; ctx.beginPath(); ctx.arc(c[0], c[1], (hit ? 9 : 5) * dpr, 0, 6.2832); ctx.fillStyle = hit ? '#1f8a4c' : 'rgba(255,255,255,.85)'; ctx.fill(); ctx.strokeStyle = hit ? '#ffffff' : '#a86400'; ctx.lineWidth = 1.5 * dpr; ctx.stroke(); } }
  if (s && S.rigTool === 'outline') { const o = s.outline.map(P); ctx.font = `700 ${13 * dpr}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    o.forEach((a, i) => { const b = o[(i + 1) % o.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; ctx.beginPath(); ctx.arc(m[0], m[1], 8 * dpr, 0, 6.2832); ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill(); ctx.strokeStyle = '#a86400'; ctx.lineWidth = dpr; ctx.stroke(); ctx.fillStyle = '#a86400'; ctx.fillText('+', m[0], m[1] + dpr); });
    o.forEach((a, i) => { ctx.beginPath(); ctx.rect(a[0] - 7 * dpr, a[1] - 7 * dpr, 14 * dpr, 14 * dpr); ctx.fillStyle = i === S.selPt ? '#b3261e' : '#e2a100'; ctx.fill(); ctx.strokeStyle = '#1b2130'; ctx.lineWidth = 1.5 * dpr; ctx.stroke(); }); }
  $('zPct').textContent = Math.round(S.view.z * 100) + '%';
}
function draw() { ctx.setTransform(1, 0, 0, 1, 0, 0); if (S.tab === 'rig') drawRig(); else drawStage(); }
function resize() {
  const w = $('stageWrap'), rigM = S.tab === 'rig' || S.full, pw = w.clientWidth - (rigM ? 0 : 32), ph = w.clientHeight; if (pw < 20 || ph < 20) return;
  let cw = pw, ch = ph; if (!rigM) { const a = FORMATS[S.format]; if (pw / ph > a) cw = ph * a; else ch = pw / a; }
  dpr = Math.min(2, window.devicePixelRatio || 1); cv.style.width = Math.floor(cw) + 'px'; cv.style.height = Math.floor(ch) + 'px'; cv.width = Math.max(2, Math.floor(cw * dpr)); cv.height = Math.max(2, Math.floor(ch * dpr)); S.dirty = true;
}
function renderPoseCanvas(rig, pose, labels) {
  const c = document.createElement('canvas'); c.width = c.height = 640; const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 640, 640);
  const f = AS.finalize(rig, pose, {}, false), b = rig.box, k = Math.min(640 / (b.w + 420), 640 / (b.h + 260)), xf = { X: 320, Y: 600, sx: k, sy: k, cx: rig.cxG, low: f.low }; drawChar(g, rig, f, xf);
  if (labels) { g.font = '700 12px sans-serif'; for (const p of rig.pieces) { g.beginPath(); AS.path(g, p.outline.map(q => scr(xf, q)), false, true); g.strokeStyle = '#d0006f'; g.lineWidth = 1.5; g.stroke(); const cc = scr(xf, AS.centroid(p.outline)); g.fillStyle = '#000'; g.fillText(p.id, cc[0] - 14, cc[1]); const pv = scr(xf, p.pivot); g.fillStyle = '#0a7'; g.fillRect(pv[0] - 3, pv[1] - 3, 6, 6); } }
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
}

/* ---------- motion ---------- */
const nSteps = () => S.profiles.reduce((n, p) => n + p.timeline.length, 0), hasTL = () => nSteps() > 0 || hasClips() || hasBubbles() || S.profiles.some(p => p.onTL);
const onTimeline = p => !!(p.onTL || p.timeline.length || p.bubbles.length);
/* a character is out of sight when its whole track is hidden, or while a step marked hidden plays (from the end of the step before it) */
function hiddenAt(a, tt) { if (a.p.tlHidden) return true; const sp = a.json.spans || []; if (!sp.length) return false; let i = sp.findIndex(x => tt <= x.end + 1e-6); if (i < 0) i = sp.length - 1; return !!(a.p.timeline[i] && a.p.timeline[i].hidden); }
function joinTL(p) { if (!onTimeline(p)) { const n = S.profiles.filter(q => q !== p && onTimeline(q)).length; if (n) p.tlStart = [0.5, 0.25, 0.75, 0.12, 0.88, 0.38, 0.62][n % 7]; } p.onTL = true; }
/* Views: characters that share a group are one character seen from different sides. */
const viewName = k => (AS.VIEWS.find(v => v[0] === k) || [0, k])[1];
function viewsOf(p) { const m = {}; if (!p.group) return m; for (const q of S.profiles) if (q.group === p.group && q.view && !m[q.view]) m[q.view] = q; return m; }
/* The character to draw for a facing. A missing left or right view is the other one mirrored; any other missing view leaves the character as it is. */
function viewFor(p, key) { const m = viewsOf(p); if (m[key]) return { p: m[key], mirror: false }; const opp = { left: 'right', right: 'left' }[key]; if (opp && m[opp]) return { p: m[opp], mirror: true }; return { p, mirror: false }; }
function linkViewsByName() { const by = {}; for (const p of S.profiles) { if (p.group === '') continue; const m = /^(.*\S)\s*[-_ ]\s*(forward|front|left|right|backward|back)$/i.exec(p.rig.name || ''); if (!m) continue; const k = m[1].toLowerCase(), v = { front: 'forward', back: 'backward' }[m[2].toLowerCase()] || m[2].toLowerCase(); (by[k] = by[k] || []).push([p, v]); } let n = 0; for (const k in by) { if (by[k].length < 2) continue; const had = by[k].find(([p]) => p.group), g = had ? had[0].group : uid(); for (const [p, v] of by[k]) { if (p.group) continue; p.group = g; p.view = v; n++; } } return n; }
function setGroup(p, other) { if (!other) { p.group = ''; return; } if (!other.group) { other.group = uid(); if (!other.view) other.view = 'forward'; } p.group = other.group; if (!p.view) p.view = AS.VIEW_KEYS.find(k => !viewsOf(other)[k]) || 'forward'; }
/* Timeline playback: every character with steps performs its own track at the same time. */
function buildCast() { const actors = []; for (const p of S.profiles) { if (!onTimeline(p)) continue; const json = p.timeline.length ? AS.concat(p.timeline, false, p.tlStart) : { title: '', duration: 0.3, loop: false, exact: true, keyframes: [{ t: 0, pose: {}, root: { x: p.tlStart, y: AS.REST_Y } }], spans: [] }; actors.push({ p, json, anim: AS.checkAnimation(json, p.rig).anim, alt: {} }); } const dur = Math.max(0.3, soundEnd(), bubEnd(), ...actors.map(x => x.anim.duration)); S.cast = actors; S.animJSON = { title: 'Timeline', duration: dur, loop: S.tlLoop, keyframes: [{ t: 0, pose: {} }, { t: dur, pose: {} }] }; S.anim = AS.compile(S.animJSON); S.anim.duration = dur; S.animNotes = []; return { anim: S.anim, notes: [] }; }
function recheck() { if (S.act.list === 'timeline') return buildCast(); S.cast = null; if (!S.animJSON) { S.anim = null; return null; } const r = AS.checkAnimation(S.animJSON, curRig()); S.anim = r.anim; S.animNotes = r.notes; return r; }
function useAnim(json, play) { S.animJSON = json; const r = recheck(); S.t = 0; S.animOn = true; S.playing = play !== false; syncTransport(); S.dirty = true; return r; }
function syncTransport() { $('play').textContent = S.playing ? 'Pause' : 'Play'; $('animTitle').textContent = S.anim ? S.anim.title + (S.anim.loop ? ' · loop' : '') + ' · ' + S.anim.duration.toFixed(1) + 's' : 'No motion yet'; }
function say(who, text) { if (who === 'user') logIt(`[${S.tab}] Told the Director: "${String(text).slice(0, 240)}"`); cur().chat.push({ who, text: String(text).slice(0, 1200) }); if (cur().chat.length > 40) cur().chat.shift(); }
const isSaved = a => { const sv = S.actions.find(x => x.id === a.savedId); return !!sv && JSON.stringify(sv.json) === JSON.stringify(a.json); };
function actState() { const l = S.act.list; if (!S.animJSON) return ''; if (l === 'timeline') return 'Timeline'; if (l === 'kf') return 'Pose-to-pose preview'; if (l === 'saved') return 'Saved'; if (l === 'session') { const a = S.session.find(x => x.id === S.act.id); if (!a) return 'Built-in'; return isSaved(a) ? 'Saved' : a.savedId && S.actions.some(x => x.id === a.savedId) ? 'Changed since last save' : 'Not saved yet'; } return 'Built-in'; }
function newSession(json, title, savedId) { const a = { id: aid(), title: String(title || json.title || 'Untitled').slice(0, 60), json, savedId, history: [] }; json.title = a.title; S.session.unshift(a); if (S.session.length > 40) S.session.pop(); return a; }
/* The working copy of the current action. Changes land here, never in the saved copy, until Save action. */
function ensureEntry() {
  let a = S.act.list === 'session' ? S.session.find(x => x.id === S.act.id) : null; if (a) return a;
  a = newSession(clone(S.animJSON), S.animJSON.title, S.act.list === 'saved' ? S.act.id : undefined); S.act = { list: 'session', id: a.id }; S.animJSON = a.json; recheck(); return a;
}
function change(json) { const a = ensureEntry(); a.history.push(a.json); if (a.history.length > 12) a.history.shift(); if (!json.title) json.title = a.title; a.title = String(json.title).slice(0, 60); a.json = json; const r = useAnim(json); store(); return r; }
function quick(op) { if (!S.animJSON || S.act.list === 'timeline') return; const keepT = S.t; change(AS.tweak(S.animJSON, op)); if (op === 'bigger' || op === 'smaller' || op === 'mirror') S.t = keepT; toast({ faster: 'Faster.', slower: 'Slower.', bigger: 'Bigger moves.', smaller: 'Smaller moves.', mirror: 'Mirrored left and right.', loop: S.anim.loop ? 'Loops.' : 'Plays once.' }[op] + (S.animNotes.length ? ' ' + S.animNotes.join(' ') : '')); render(); }
function undoChange() { const a = S.session.find(x => x.id === S.act.id); if (!a || !a.history.length) return; a.json = a.history.pop(); a.title = String(a.json.title || a.title); useAnim(a.json); store(); render(); }
function renameAction(v) { v = String(v).trim().slice(0, 60); if (!v || !S.animJSON || S.act.list === 'timeline') return; const a = ensureEntry(); a.title = v; a.json.title = v; recheck(); syncTransport(); store(); render(); }
function saveAction() {
  if (!S.animJSON || S.act.list === 'timeline') return; if (S.act.list === 'saved') return toast('This action is already saved.');
  const a = ensureEntry(), json = clone(a.json); json.title = a.title; let sv = S.actions.find(x => x.id === a.savedId);
  if (sv) { sv.json = json; sv.title = a.title; } else { sv = { id: aid(), title: a.title, json }; S.actions.unshift(sv); a.savedId = sv.id; }
  store(); toast(`Saved "${a.title}" to your actions.`); render();
}
function addTL(json, title, more) { const p = cur(); joinTL(p); const it = { id: aid(), title: String(title || json.title || 'Action').slice(0, 60), json: clone(json), repeat: 1, x: null, wait: 0, hidden: false }; Object.assign(it, more); p.timeline.push(it); S.tlSel = it.id; if (S.act.list === 'timeline') recheck(); else if (S.tab === 'timeline') seekTL(0); store(); toast(`Added "${it.title}" to ${p.rig.name}’s timeline.`); render(); }
function seekTL(t) { if (!hasTL()) return; S.act = { list: 'timeline', id: null }; recheck(); S.animOn = true; S.playing = false; S.t = AS.clamp(t, 0, S.anim.duration); syncTransport(); S.dirty = true; }
function playTL() { if (!hasTL()) return toast('Add an action or a sound to the timeline first.'); primeAudio(); S.act = { list: 'timeline', id: null }; useAnim(null); render(); }
function tlChanged() { store(); if (S.tab === 'timeline' && S.act.list !== 'timeline' && hasTL()) { const t = S.t; seekTL(0); }
  if (S.act.list === 'timeline') { if (hasTL()) { stopAudio(); recheck(); S.t = Math.min(S.t, S.anim.duration); syncTransport(); S.dirty = true; } else { S.act = { list: 'builtin', id: 'idle' }; useAnim(AS.template('idle')); } } render(); }
function selectChar(p) { const i = S.profiles.indexOf(p); if (i < 0 || i === S.cur) return; S.cur = i; S.sel = null; S.selPt = -1; S.ideas = null; if (S.animJSON) recheck(); S.dirty = true; }
/* ---------- pose-to-pose: key poses the app tweens between ---------- */
function grabKey(p) { const rig = p.rig, src = (S.animOn && lastSol && !S.cast) ? lastSol.pose : p.pose, pose = {}; for (const q of rig.pieces) pose[rig.chanOf[q.id]] = Math.round((src[q.id] || 0) * 10) / 10; const pl = p.place || {}; return { pose, x: pl.x === undefined ? 0.5 : pl.x, lift: pl.lift || 0 }; }
function loadKey(p, k) { p.pose = {}; for (const ch in k.pose) { const q = p.rig.chan[ch]; if (q) p.pose[q.id] = +k.pose[ch] || 0; } p.place = { x: k.x, lift: k.lift }; S.animOn = false; S.playing = false; syncTransport(); S.dirty = true; }
function kfJSON(p) { let t = 0; const keyframes = p.kf.keys.map((k, i) => { if (i) t += k.gap; const kf = { t: Math.round(t * 1000) / 1000, pose: clone(k.pose), root: { x: k.x, y: AS.REST_Y - k.lift * AS.CHAR_H, jump: k.lift > 0.025 } }; if (i && k.ease !== 'inOut') kf.ease = k.ease; return kf; }); return { title: p.kf.name || 'My action', duration: Math.max(0.3, t), loop: !!p.kf.loop, energy: 'subtle', followThrough: true, exact: true, keyframes }; }
/* ---------- saved poses: one stance, kept with the profile, usable on any character and on the timeline ---------- */
function poseJSON(z, hold) { const root = { x: 0.5, y: AS.REST_Y - (z.lift || 0) * AS.CHAR_H, jump: (z.lift || 0) > 0.025 }; return { title: z.name, duration: hold, loop: false, energy: 'subtle', followThrough: true, exact: true, keyframes: [{ t: 0, pose: clone(z.pose), root: clone(root) }, { t: hold, pose: clone(z.pose), root: clone(root) }] }; }
function savePose(alsoTimeline) {
  manualPose(); const p = cur(), g = grabKey(p), name = (S.poseName.trim() || `${p.rig.name} pose ${S.poses.length + 1}`).slice(0, 40), z = { id: aid(), name, pose: g.pose, lift: g.lift };
  S.poses.unshift(z); S.poseName = ''; store(); if (alsoTimeline) addTL(poseJSON(z, 2), z.name, { pose: true }); else { toast(`Saved the pose "${name}". It is kept with your profile.`); render(); }
}
function applyPose(z) { const p = cur(); loadKey(p, { pose: z.pose, x: (p.place && p.place.x !== undefined) ? p.place.x : 0.5, lift: z.lift || 0 }); store(); render(); }
function manualPose() { const p = cur(); if (S.animOn) { if (lastSol && !S.cast) p.pose = Object.assign({}, lastSol.pose); S.animOn = false; S.playing = false; syncTransport(); } }
async function direct(text, modify) {
  text = text.trim(); if (!text || S.busy) return; modify = !!modify && !!S.animJSON && S.act.list !== 'timeline'; say('user', text); S.ideas = null; S.busy = true; render(); const rig = curRig(), prof = cur();
  try {
    if (!await getSample()) {
      if (modify) { const op = AS.matchTweak(text); if (op) { quick(op); say('app', 'Claude is not reachable from this view, so this used the quick change "' + op + '".'); } else say('error', explain({ code: 'no_claude', message: 'Changing an action in plain words needs Claude. The quick changes (Faster, Slower, Bigger, Smaller, Mirror, Loop) work without it.' })); return; }
      const k = AS.matchTemplate(text); if (k) { S.act = { list: 'builtin', id: k }; const r = useAnim(AS.template(k)); say('app', `Claude is not reachable from this view, so this is the built-in "${AS.TPL[k].title}" motion, mapped onto this rig. ${r.notes.join(' ')}`); } else say('error', explain({ code: 'no_claude', message: 'The Director needs Claude to write a new motion.' })); return;
    }
    const current = modify ? AS.decompile(AS.compile(S.animJSON)) : null;
    const prompt = AS.directorPrompt(rig, prof.chat.slice(0, -1).filter(m => m.who === 'user' || m.who === 'director'), text, current);
    let obj = await ask(prompt, { tier: 'default' });
    if (Array.isArray(obj.ideas)) { S.ideas = obj.ideas.slice(0, 5).map(i => ({ title: String(i.title || 'Idea').slice(0, 50), prompt: String(i.prompt || i.title || '').slice(0, 240) })); say('director', 'Here are some ideas. Pick one to see it.'); return; }
    let r = AS.checkAnimation(obj, rig);
    if (r.fixedFrac > 0.25) { say('app', 'More than a quarter of the channels needed fixing, so the Director is revising once. ' + r.notes.join(' ')); render(); try { const o2 = await ask(AS.revisePrompt(prompt, r.notes), { tier: 'default' }); if (Array.isArray(o2.keyframes)) obj = o2; } catch (e) { say('app', 'The revision failed, so the fixed first version plays. ' + explain(e)); } }
    if (!Array.isArray(obj.keyframes) || obj.keyframes.length < 2) throw { code: 'not_json', message: 'The reply had no keyframes.' };
    const line = obj.say ? String(obj.say) : ''; delete obj.ideas; delete obj.say;
    if (modify) r = change(obj); else { const a = newSession(obj, obj.title); S.act = { list: 'session', id: a.id }; r = useAnim(obj); }
    say('director', (line || r.anim.title) + (r.notes.length ? '\n' + r.notes.join(' ') : '') + (modify ? '\nChanged. Undo change takes it back; Save action keeps it.' : ''));
  } catch (e) { say('error', explain(e)); }
  finally { S.busy = false; store(); render(); }
}

/* ---------- pipeline: describe, import, self-check, scene ---------- */
function setStep(i, state, extra) { if (!S.steps) return; S.steps[i].state = state; if (extra) S.steps[i].extra = extra; if (S.tab === 'cast') render(); }
function addProfile(rig) { const p = { id: uid(), rig, pose: {}, animations: [], chat: [], scene: null, timeline: [], bubbles: [], tlStart: 0.5, place: { x: 0.5, lift: 0 }, kf: cleanKf(null) }; S.profiles.push(p); S.cur = S.profiles.length - 1; S.sel = null; return p; }
async function describe(text) {
  text = text.trim(); if (!text || S.busy) return; S.busy = true;
  S.stepsFor = 'cast'; S.steps = ['Design the character and choose its joint tier', 'Paint the pieces in an A-pose', 'Rig and validate the joints', 'Describe the skeleton for the Director', 'First motion'].map(t => ({ t, state: '' })); setStep(0, 'on');
  try {
    const plan = await ask(AS.designPrompt(text), { tier: 'default' }); setStep(0, 'done', plan.tier && plan.tier.why ? String(plan.tier.why).slice(0, 160) : ''); setStep(1, 'on');
    const rig = AS.buildCharacter(plan); setStep(1, 'done'); setStep(2, 'on'); const notes = AS.validateRig(rig); S.rigNotes = notes; const t = AS.tiers(rig); setStep(2, 'done', `arms Tier ${t.arms}, legs Tier ${t.legs}, ${t.joints} joints`);
    const p = addProfile(rig); if (plan.environment) { S.scenes.push(AS.cleanScene(plan.environment)); S.scene = p.scene = S.scenes.length - 1; }
    setStep(3, 'done'); S.act = { list: 'builtin', id: 'wave' }; useAnim(AS.template('wave')); setStep(4, 'done', 'Wave hello'); say('app', `${rig.name} is rigged. Tell the Director what to do.`); resize();
  } catch (e) { const i = S.steps.findIndex(s => s.state === 'on'); setStep(i < 0 ? 0 : i, 'bad', explain(e)); }
  finally { S.busy = false; store(); render(); }
}
async function importPicture(file) {
  if (!file || S.busy) return; S.busy = true;
  S.stepsFor = 'cast'; S.steps = ['Cut the character out of its background', 'Rig: outlines, pivots and joint roles', 'Cut into pieces and validate', 'Self-check the cuts in four poses'].map(t => ({ t, state: '' })); setStep(0, 'on');
  try {
    const url = URL.createObjectURL(file), img = await loadImg(url), cut = cutout(img); URL.revokeObjectURL(url); setStep(0, 'done'); setStep(1, 'on');
    let raw, ai = !!(await getSample());
    if (ai) { try { const flat = document.createElement('canvas'); flat.width = flat.height = 1000; const g = flat.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1000); g.drawImage(cut.canvas, 0, 0); const blob = await new Promise(r => flat.toBlob(r, 'image/jpeg', 0.88)); raw = AS.sanitizeRig(await ask(AS.rigPrompt(), { images: [blob], tier: 'complex' })); setStep(1, 'done'); } catch (e) { ai = false; raw = null; setStep(1, 'bad', explain(e) + ' A starter rig was placed by proportion instead.'); } }
    if (!raw) { raw = templateRig(cut.box); if (S.steps[1].state !== 'bad') setStep(1, 'done', 'Claude is not reachable here, so a starter Tier 1 rig was placed by proportion.'); }
    setStep(2, 'on'); raw.image = cut.canvas.toDataURL('image/png'); raw.img = cut.canvas; S.rigNotes = AS.validateRig(raw); buildSprites(raw); addProfile(raw); const t = AS.tiers(raw); setStep(2, 'done', `arms Tier ${t.arms}, legs Tier ${t.legs}`);
    if (ai) { setStep(3, 'on'); try { const n = await selfCheck(); setStep(3, 'done', n); } catch (e) { setStep(3, 'bad', explain(e)); } } else setStep(3, 'bad', 'Skipped. Fix outlines and pivots by hand in the Rig tab.');
    S.animJSON = null; S.anim = null; S.animOn = false; syncTransport(); resize();
  } catch (e) { const i = S.steps.findIndex(s => s.state === 'on'); setStep(i < 0 ? 0 : i, 'bad', explain(e)); }
  finally { S.busy = false; store(); render(); }
}
/* ---------- rig changes: undo, moving pieces, edits from a description ---------- */
function pushUndo() { const c = cur(); c.rigEdited = true; (c._undo = c._undo || []).push(c.rig.pieces.map(p => ({ ref: p, parent: p.parent, role: p.role, side: p.side, layer: p.layer, z: p.z, range: p.range.slice(), pivot: p.pivot.slice(), outline: p.outline.map(q => q.slice()), shapes: clone(p.shapes || []), tx: p.tx, ty: p.ty, tw: p.tw, th: p.th, clip: p.clip, manual: p.manual, notes: p.notes, target: p.target ? p.target.slice() : undefined, jointSet: p.jointSet, id: p.id, tex: p.tex, spr: p.sprite ? p.sprite.c : null }))); if (c._undo.length > 20) c._undo.shift(); }
function undoRig() {
  const c = cur(), snap = c._undo && c._undo.pop(); if (!snap) return; const rig = c.rig;
  rig.pieces = snap.map(s => { const p = s.ref; Object.assign(p, { parent: s.parent, role: s.role, side: s.side, layer: s.layer, z: s.z, range: s.range, pivot: s.pivot, outline: s.outline, shapes: s.shapes, tx: s.tx, ty: s.ty, tw: s.tw, th: s.th, clip: s.clip, manual: s.manual, notes: s.notes, target: s.target, jointSet: s.jointSet, id: s.id, tex: s.tex }); if (p.sprite && s.spr) p.sprite.c = s.spr; if (p.sprite && typeof s.tx === 'number') { p.sprite.x = s.tx; p.sprite.y = s.ty; if (typeof s.tw === 'number' && p.sprite.w !== undefined) { p.sprite.w = s.tw; p.sprite.h = s.th; } } return p; });
  AS.prepRig(rig); buildSprites(rig); if (!rig.byId[S.sel]) S.sel = null; recheck(); S.dirty = true; store(); render();
}
/* A whole-picture rig cuts every piece from one image in place. To move pieces, give each its own cut-out. */
function convertToSheet(rig) {
  if (!rig.img) return; for (const p of rig.pieces) { if (!p.sprite) continue; p.tex = p.sprite.c.toDataURL('image/png'); p.tx = p.sprite.x; p.ty = p.sprite.y; p.tw = p.sprite.c.width; p.th = p.sprite.c.height; p.sprite = { c: p.sprite.c, x: p.tx, y: p.ty, w: p.tw, h: p.th }; p.clip = false; }
  rig.img = undefined; rig.image = undefined; rig.sheet = true; AS.relayer(rig); AS.prepRig(rig);
}
function rigChanged(note) { const rig = curRig(); AS.prepRig(rig); if (!rig.byId[S.sel]) { S.sel = null; S.selPt = -1; } recheck(); if (note) S.rigNotes = [{ lvl: 'fix', msg: note }]; S.dirty = true; store(); render(); }
function pullTogether() { const rig = curRig(); convertToSheet(rig); pushUndo(); const n = AS.assembleRig(rig); rigChanged(`Pulled ${n} pieces onto their parents. Each joint now sits where the piece meets its parent. Undo takes it back.`); }
function flipSprite(q) { if (!q.sprite) return; const src = q.sprite.c, w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.translate(w, 0); g.scale(-1, 1); g.drawImage(src, 0, 0); q.sprite = { c, x: q.tx, y: q.ty, w: q.tw, h: q.th }; q.tex = c.toDataURL('image/png'); }
function dupPiece() { const rig = curRig(); if (!rig.byId[S.sel] || rig.byId[S.sel] === rig.root) return; convertToSheet(rig); pushUndo(); const src = rig.byId[S.sel], n = AS.descendants(rig, src).length, c = AS.duplicatePiece(rig, src); S.sel = c.id; rigChanged(`Copied ${src.id}${n > 1 ? ` with the ${n - 1} piece${n > 2 ? 's' : ''} attached to it` : ''} as ${c.id}. Drag the copy into place, or mirror it to the other side.`); }
function flipPiece(swap) {
  const rig = curRig(); if (!rig.byId[S.sel]) return; convertToSheet(rig); pushUndo(); const s = rig.byId[S.sel]; if (swap && s === rig.root) return;
  const b = AS.bbox(AS.descendants(rig, s).reduce((acc, q) => acc.concat(q.hull), [])), ax = swap ? rig.root.pivot[0] : (b.x0 + b.x1) / 2, was = s.id;
  const list = AS.mirrorPiece(rig, s, ax, swap); list.forEach(flipSprite); S.sel = s.id;
  rigChanged(swap ? `${was} is now mirrored on the other side of the body as ${s.id}, with left and right swapped.` : `Flipped ${s.id} left to right where it stands.`);
}
function renameSel(name) {
  const rig = curRig(), s = rig.byId[S.sel], c = cur(); if (!s) return; pushUndo(); const r = AS.renamePiece(rig, s, name);
  if (!r.ok) { c._undo.pop(); if (r.why === 'taken') S.rigNotes = [{ lvl: 'warn', msg: `Another piece is already called ${r.id}. Pick a different name.` }]; else if (r.why === 'empty') S.rigNotes = [{ lvl: 'warn', msg: 'A name needs at least one letter or number.' }]; render(); return; }
  if (r.was in c.pose) { c.pose[r.id] = c.pose[r.was]; delete c.pose[r.was]; }
  const moved = r.wasChan !== r.chan; if (moved) { const mv = o => { if (o && r.wasChan in o && !(r.chan in o)) { o[r.chan] = o[r.wasChan]; delete o[r.wasChan]; } }; c.kf.keys.forEach(k => mv(k.pose)); c.timeline.forEach(t => ((t.json && t.json.keyframes) || []).forEach(k => mv(k.pose))); }
  S.sel = r.id; rigChanged(`Renamed ${r.was} to ${r.id}.` + (moved ? ` Its moves in this character's timeline and pose-to-pose action came with it. Other saved actions that moved ${r.was} by name will no longer move it.` : '') + ' Undo takes it back.');
}
function sizePiece(f) { const rig = curRig(); if (!rig.byId[S.sel]) return; convertToSheet(rig); pushUndo(); const q = rig.byId[S.sel]; if (!AS.scalePiece(rig, q, f)) { cur()._undo.pop(); render(); return; } rigChanged(`${q.id} is ${f > 1 ? 'bigger' : 'smaller'}, resized around its joint. Undo takes it back.`); }
async function addPieceFromPicture(file) {
  if (!file || S.busy) return; S.busy = true; render();
  try {
    const url = URL.createObjectURL(file), img = await loadImg(url), cut = cutout(img); URL.revokeObjectURL(url); const { comps } = labelPieces(cut.canvas);
    if (!comps.length) throw { code: 'no_piece', message: 'No piece was found in that picture. Use a picture of one piece on a transparent background or one flat colour.' };
    const x0 = Math.min(...comps.map(c => c.x0)), y0 = Math.min(...comps.map(c => c.y0)), w = Math.max(...comps.map(c => c.x1)) - x0 + 1, h = Math.max(...comps.map(c => c.y1)) - y0 + 1;
    const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').drawImage(cut.canvas, x0, y0, w, h, 0, 0, w, h);
    let hull = AS.convexHull(comps.reduce((acc, c) => acc.concat(c.hull), [])).map(q => [q[0] - x0, q[1] - y0]); while (hull.length > 14) hull = hull.filter((_, i) => i % 2 === 0);
    const rig = curRig(); convertToSheet(rig); pushUndo(); const p = AS.addPiece(rig, { name: String(file.name || '').replace(/\.[^.]*$/, ''), w, h, hull });
    p.tex = t.toDataURL('image/png'); p.sprite = { c: t, x: p.tx, y: p.ty, w: p.tw, h: p.th }; S.sel = p.id; S.selPt = -1; S.rigTool = 'move'; S.rigNotes = AS.validateRig(rig); recheck();
    S.rigNotes.unshift({ lvl: 'fix', msg: `Added ${p.id}, hanging from ${p.parent}. Drag it into place, use Smaller and Bigger to size it, and change its name, role or what it hangs from at the top. Undo takes it back.` }); S.dirty = true; store();
  } catch (e) { S.rigNotes = [{ lvl: 'warn', msg: explain(e) }]; }
  finally { S.busy = false; render(); }
}
function deletePiece() { const rig = curRig(), s = rig.byId[S.sel]; if (!s || s === rig.root) return; convertToSheet(rig); pushUndo(); AS.removePiece(rig, rig.byId[S.sel]); rigChanged(`Removed ${s.id}. Its children now hang from ${s.parent}.`); }
async function editRig(text) {
  text = String(text).trim(); if (!text || S.busy) return; logIt(`[rig] Asked to change the rig: "${text.slice(0, 240)}"`); const rig = curRig(); S.busy = true; render();
  try {
    let out;
    if (!await getSample()) { if (/close|together|gap|space|snap|assembl|apart|attach|join|far/i.test(text)) out = { say: 'Claude is not reachable from this view, so every piece was pulled onto its parent.', ops: [{ op: 'assemble' }] }; else throw { code: 'no_claude', message: 'Changing the rig from a description needs Claude. Move pieces and Pull pieces together work without it.' }; }
    else { const prompt = AS.rigEditPrompt(rig, text); try { out = await ask(prompt, { images: [await renderPoseCanvas(rig, {}, true)], tier: 'default' }); } catch (e) { if (e && e.code === 'no_images') out = await ask(prompt, { tier: 'default' }); else throw e; } }
    const ops = Array.isArray(out.ops) ? out.ops : []; if (ops.some(o => o && ['assemble', 'attach', 'move', 'delete'].includes(o.op))) convertToSheet(rig);
    pushUndo(); const notes = AS.applyRigOps(rig, ops); if (!notes.length) cur()._undo.pop();
    rigChanged((out.say ? String(out.say).slice(0, 240) + ' ' : '') + (notes.length ? notes.join(' ') + ' Undo takes it back.' : 'Nothing was changed.'));
  } catch (e) { S.rigNotes = [{ lvl: 'warn', msg: explain(e) }]; }
  finally { S.busy = false; render(); }
}
/* Image models paint the bottom of a torso piece as an open end, a grey or dark band along its lower edge that would show in
   front of the thighs. Trim a thin strip off every downward-facing edge in the lower part of the torso; the thighs, which reach
   well up behind the torso, show there instead. */
function trimRim(p) {
  const c = p && p.comp && p.comp.tex; if (!c || !c.width) return; const W = c.width, H = c.height, g = c.getContext('2d', { willReadFrequently: true }), im = g.getImageData(0, 0, W, H), d = im.data;
  const k = Math.max(3, Math.round(H * 0.035)), from = Math.floor(H * 0.6), a = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) a[i] = d[i * 4 + 3] > 60 ? 1 : 0;
  for (let y = from; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (a[i] && (y + k >= H || !a[i + k * W])) d[i * 4 + 3] = 0; }
  g.putImageData(im, 0, 0);
}
/* Join a pelvis piece onto the bottom of its torso, so the body is one piece as the rig expects. The torso is drawn over the
   pelvis, so a belly that hangs over the pelvis stays in front. Returns a new piece measured like the others. */
function joinPelvis(t, pv) {
  const sh = AS.pelvisShift(t, pv), px0 = pv.x0 + sh.dx, py0 = pv.y0 + sh.dy, x0 = Math.floor(Math.min(t.x0, px0)), y0 = t.y0, x1 = Math.ceil(Math.max(t.x1, px0 + pv.w - 1)), y1 = Math.ceil(Math.max(t.y1, py0 + pv.h - 1));
  const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1; const g = c.getContext('2d');
  g.drawImage(pv.tex, Math.round(px0 - x0), Math.round(py0 - y0)); g.drawImage(t.tex, t.x0 - x0, 0);
  const mv = (r, dx) => ({ x0: r.x0 + dx, x1: r.x1 + dx, w: r.w, cx: r.cx + dx }), w = c.width, h = c.height;
  const at = f => { const y = y0 + h * f; return y <= t.y1 ? t : null; };
  return { id: t.id, x0, y0, x1, y1, w, h, cx: (t.cx * t.area + (pv.cx + sh.dx) * pv.area) / (t.area + pv.area), cy: (t.cy * t.area + (pv.cy + sh.dy) * pv.area) / (t.area + pv.area), area: t.area + pv.area,
    top: t.top, sh: t.sh, bot: mv(pv.bot, sh.dx), hp: at(0.9) ? t.hp : mv(pv.top, sh.dx), left: t.left, tex: c,
    hull: AS.convexHull(t.hull.concat(pv.hull.map(q => [q[0] + sh.dx, q[1] + sh.dy]))) };
}
/* Separate a cut-out parts sheet into its pieces and measure each one. */
function labelPieces(canvas) {
  const N = 1000, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, N, N).data, lab = new Int32Array(N * N), stack = new Int32Array(N * N), raw = [];
  for (let s = 0; s < N * N; s++) {
    if (lab[s] || d[s * 4 + 3] < 60) continue; const id = raw.length + 1, c = { id, area: 0, x0: N, y0: N, x1: 0, y1: 0, sx: 0, sy: 0 }; let sp = 0; stack[sp++] = s; lab[s] = id;
    while (sp) { const p = stack[--sp], x = p % N, y = (p / N) | 0; c.area++; c.sx += x; c.sy += y; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue; const q = ny * N + nx; if (!lab[q] && d[q * 4 + 3] >= 60) { lab[q] = id; stack[sp++] = q; } } }
    raw.push(c);
  }
  const total = raw.reduce((a, c) => a + c.area, 0), comps = raw.filter(c => c.area >= Math.max(150, total * 0.0025));
  for (const c of comps) {
    c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; c.cx = c.sx / c.area; c.cy = c.sy / c.area;
    const rows = (f0, f1) => { let a = N, b = 0, sx = 0, n = 0; for (let y = c.y0 + Math.floor(c.h * f0); y <= Math.min(c.y1, c.y0 + Math.ceil(c.h * f1)); y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * N + x] === c.id) { if (x < a) a = x; if (x > b) b = x; sx += x; n++; } return n ? { x0: a, x1: b, w: b - a + 1, cx: sx / n } : { x0: c.x0, x1: c.x1, w: c.w, cx: c.cx }; };
    c.top = rows(0, 0.15); c.bot = rows(0.85, 1); c.sh = rows(0.14, 0.18); c.hp = rows(0.88, 0.92);
    let sy = 0, n = 0; const pts = [[c.top.x0 - 2, c.y0 - 2], [c.top.x1 + 2, c.y0 - 2], [c.bot.x0 - 2, c.y1 + 2], [c.bot.x1 + 2, c.y1 + 2]], stepY = Math.max(2, Math.floor(c.h / 24));
    const t = document.createElement('canvas'); t.width = c.w; t.height = c.h; const tg = t.getContext('2d'), im = tg.createImageData(c.w, c.h);
    for (let y = c.y0; y <= c.y1; y++) { let a = -1, b = -1; for (let x = c.x0; x <= c.x1; x++) { if (lab[y * N + x] !== c.id) continue; if (a < 0) a = x; b = x; const i = (y * N + x) * 4, j = ((y - c.y0) * c.w + x - c.x0) * 4; im.data[j] = d[i]; im.data[j + 1] = d[i + 1]; im.data[j + 2] = d[i + 2]; im.data[j + 3] = d[i + 3]; if (x <= c.x0 + c.w * 0.15) { sy += y; n++; } } if (a >= 0 && (y - c.y0) % stepY === 0) pts.push([a - 2, y], [b + 2, y]); }
    tg.putImageData(im, 0, 0); c.tex = t; c.left = { cy: n ? sy / n : c.cy };
    let hull = AS.convexHull(pts); while (hull.length > 14) hull = hull.filter((_, i) => i % 2 === 0); c.hull = hull;
  }
  return { comps, dropped: raw.length - comps.length };
}
async function aiLabels(canvas, comps, det) {
  const c = document.createElement('canvas'); c.width = c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#eef0f2'; g.fillRect(0, 0, 1000, 1000); g.drawImage(canvas, 0, 0); g.font = '700 22px sans-serif'; g.textBaseline = 'top';
  comps.forEach((k, i) => { g.strokeStyle = '#d0006f'; g.lineWidth = 2; g.strokeRect(k.x0 - 4, k.y0 - 4, k.w + 8, k.h + 8); const tx = String(i + 1), w = g.measureText(tx).width + 8; g.fillStyle = '#d0006f'; g.fillRect(k.x0 - 4, Math.max(0, k.y0 - 28), w, 24); g.fillStyle = '#fff'; g.fillText(tx, k.x0, Math.max(0, k.y0 - 28) + 2); });
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)), slots = AS.sheetSlots(det.type, det.tail), out = await ask(AS.sheetLabelPrompt(slots, comps.length), { images: [blob], tier: 'default' }), L = (out && out.labels) || {}, map = {}, used = new Set();
  for (const k in L) { const piece = comps[(+k) - 1], s = String(L[k]); if (!piece || !slots.includes(s) || map[s] || used.has(piece)) continue; map[s] = piece; used.add(piece); }
  if (!map.torso || Object.keys(map).length < Math.min(4, slots.length)) return null;
  return { map, extras: comps.filter(k => !used.has(k)), missing: slots.filter(s => !map[s]) };
}
/* ---------- Spicy: the user's own text-to-image Space, called over its Gradio HTTP API ---------- */
const SPICY = { base: 'https://marktheartist-spicy-krea2.hf.space', endpoint: 'generate_image' };
const hfToken = v => { try { if (v === undefined) return localStorage.getItem(KEY + '.hf') || ''; if (v) localStorage.setItem(KEY + '.hf', v); else localStorage.removeItem(KEY + '.hf'); } catch (e) { } return v || ''; };
function spicyExplain(e) {
  const code = (e && e.code) || 'error', msg = (e && e.message) ? String(e.message).slice(0, 300) : '';
  const tip = code === 'blocked' ? 'The request never left this page. Inside claude.ai, pages are not allowed to call other sites, so Spicy cannot be reached from here. Open this app from your own hosting (it is one HTML file) and the same button works; or copy the prompt into Spicy and import the picture.'
    : code === 'http_401' || code === 'http_403' ? 'Spicy refused the request. Check the Hugging Face token: it needs permission to call Spaces.'
    : code === 'http_429' ? 'Spicy is rate limiting. Wait a few minutes; a token raises the GPU quota.'
    : code === 'http_503' || code === 'http_502' || code === 'http_504' ? 'The Space is asleep or starting. Open it once on Hugging Face to wake it, then try again.'
    : code === 'spicy_error' ? 'Spicy started but reported a problem. If it mentions GPU or quota, wait a few minutes or add your token.'
    : code === 'no_image' ? 'Spicy finished without a picture. Try again.' : 'Try again.';
  return `${msg ? msg + ' ' : ''}[${code}] ${tip}`;
}
const SPICY_COMMON = { steps: 8, cfg: 1, sampler_name: 'Euler', enable_lora: false, lora_name: 'krea2_darkbrush.safetensors', lora_strength: 0.8, trigger_word: '', prompt_enhance: false, thinking: false, max_tokens: 512 };
async function spicyFetch(url, opt) { let r; try { r = await fetch(url, opt); } catch (e) { throw { code: 'blocked', message: '' }; } if (!r.ok) { let t = ''; try { t = (await r.text()).slice(0, 200); } catch (e) { } throw { code: 'http_' + r.status, message: t }; } return r; }
/* Start a job on the Space, wait for it, and return the result list. */
async function spicyCall(endpoint, body, token) {
  const auth = token ? { Authorization: 'Bearer ' + token } : {};
  const start = await (await spicyFetch(`${SPICY.base}/gradio_api/call/v2/${endpoint}`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) })).json();
  if (!start || !start.event_id) throw { code: 'no_event', message: 'Spicy did not return a job id.' };
  const stream = await (await spicyFetch(`${SPICY.base}/gradio_api/call/${endpoint}/${start.event_id}`, { headers: auth })).text();
  const err = /event:\s*error\s*\r?\ndata:\s*(.*)/.exec(stream), done = /event:\s*complete\s*\r?\ndata:\s*(.*)/.exec(stream);
  if (!done) throw { code: 'spicy_error', message: err ? String(err[1]).slice(0, 200) : 'The job ended without a result.' };
  let out; try { out = JSON.parse(done[1]); } catch (e) { throw { code: 'no_image', message: 'The result could not be read.' }; } return Array.isArray(out) ? out : [out];
}
async function spicyImage(im, token) { const url = im && (im.url || (im.path ? `${SPICY.base}/gradio_api/file=${im.path}` : '')); if (!url || typeof url !== 'string') throw { code: 'no_image', message: '' }; return await (await spicyFetch(url, /^data:/.test(url) || !token ? {} : { headers: { Authorization: 'Bearer ' + token } })).blob(); }
/* How complete a painted sheet would rig, without keeping it: the number of pieces found and the parts still missing. */
async function checkSheet(blob, type, tail) {
  const url = URL.createObjectURL(blob); try { const img = await loadImg(url), cut = cutout(img), { comps } = labelPieces(cut.canvas), n = comps.length; if (n < 3) return { n, missing: 99 };
    const ch = type || S.sheetImport, det = ch === 'auto' ? AS.sheetType(n) : { type: ch, tail: tail !== undefined ? tail : n > AS.SHEET[ch].n, exact: n === AS.SHEET[ch].n || n === AS.SHEET[ch].n + 1 }, cls = AS.classifySheet(comps, det.type, det.tail);
    return { n, missing: cls.missing.filter(m => m !== 'tail' || cls.map.pelvis === undefined).length };
  } finally { URL.revokeObjectURL(url); }
}
/* Paint a parts sheet until one rigs completely, up to SHEET_TRIES paintings (first, if given, is the first try). Spicy sometimes
   paints pieces touching or the wrong view; a fresh seed usually fixes it. Returns the closest sheet. */
const SHEET_TRIES = 6;
async function paintBest(prompt, token, first, status, type, tail) {
  let best = null, bestScore = Infinity, lastErr = null;
  for (let k = 1; k <= SHEET_TRIES; k++) {
    let blob = k === 1 && first ? first : null;
    if (!blob) { status(`painting, try ${k} of ${SHEET_TRIES}`); try { blob = await spicyPaint(prompt, token); } catch (e) { lastErr = e; if (e && (e.code === 'blocked' || e.code === 'http_401' || e.code === 'http_403' || e.code === 'http_429')) break; continue; } }
    if (!blob || !blob.size) continue; let r; try { r = await checkSheet(blob, type, tail); } catch (e) { r = { n: 0, missing: 99 }; }
    const score = r.missing; if (score < bestScore) { best = blob; bestScore = score; }
    status(score ? `try ${k} of ${SHEET_TRIES}: ${r.n} pieces, ${score} part${score > 1 ? 's' : ''} missing` + (k < SHEET_TRIES ? ', painting again' : '') : `try ${k} of ${SHEET_TRIES} rigs completely`);
    if (!score) break;
  }
  if (!best) throw lastErr || { code: 'no_image', message: '' }; return best;
}
/* parts sheets always go to Spicy as a 9:16 portrait; backgrounds match the stage format */
async function spicyPaint(prompt, token, width, height, seed) {
  const out = await spicyCall(SPICY.endpoint, Object.assign({ prompt, width: width || 768, height: height || 1344, seed: seed === undefined ? -1 : seed }, SPICY_COMMON), token);
  return await spicyImage(out[0], token);
}
/* Four views in one batch job: one prompt per paragraph, paragraphs separated by a blank line. Falls back to one job per view. */
async function spicyFour(prompts, token) {
  const seed = Math.floor(Math.random() * 2147483647);
  try {
    const out = await spicyCall('generate_batch', Object.assign({ prompt_file: null, pasted_prompts: prompts.join('\n\n'), images_per_prompt: 1, width: 768, height: 1344, seed }, SPICY_COMMON), token);
    const gal = (Array.isArray(out[0]) ? out[0] : []).map(g => g && (g.image || g)).filter(g => g && (g.url || g.path));
    if (gal.length === prompts.length) { const blobs = []; for (const g of gal) blobs.push(await spicyImage(g, token)); return blobs; }
  } catch (e) { if (e && (e.code === 'blocked' || e.code === 'http_401' || e.code === 'http_403' || e.code === 'http_429')) throw e; }
  const blobs = []; for (const p of prompts) blobs.push(await spicyPaint(p, token, 768, 1344, seed)); return blobs;
}
const blobData = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('The picture could not be read.')); r.readAsDataURL(blob); });
function keepSheet(name, data, prompt) { if (typeof data === 'string' && /^data:image\//.test(data)) { S.sheets.unshift({ id: aid(), name: String(name || 'Parts sheet').slice(0, 40), data, kind: 'Parts sheet', prompt, t: new Date().toISOString() }); S.sheets.length = Math.min(S.sheets.length, 12); logIt(`Spicy returned the parts sheet "${S.sheets[0].name}". The picture is kept in Reference material on the File tab.`); } }
function keepRef(kind, name, data, prompt) { if (typeof data === 'string' && /^data:image\//.test(data)) { S.refs.unshift({ id: aid(), name: String(name || kind).slice(0, 40), data, kind, prompt, t: new Date().toISOString() }); S.refs.length = Math.min(S.refs.length, 12); logIt(`Spicy returned the ${kind.toLowerCase()} "${S.refs[0].name}". The picture is kept in Reference material on the File tab.`); } }
async function paintFourViews() {
  if (S.busy) return; const sh = S.sheet, base = (sh.desc.trim() || 'Character').slice(0, 30); sh.keyed = true; const prompts = AS.sheetPrompts(sh.desc, sh.type, sh.tail, sh.style, true); sh.prompt = prompts.join('\n\n'); prompts.forEach((p, i) => logPrompt(`sent to Spicy for the parts sheet "${base}-${AS.VIEWS[i][0]}"`, p));
  S.busy = true; S.stepsFor = 'sheet'; S.steps = [{ t: 'Spicy is painting four parts sheets at 9:16, then paints again any view that will not rig, up to 6 tries each (this can take several minutes)', state: 'on' }].concat(AS.VIEWS.map(v => ({ t: `${v[1]}: separate and rig as "${base}-${v[0]}"`, state: '' }))); render();
  let blobs;
  try { blobs = await spicyFour(prompts, hfToken()); if (!blobs || blobs.length !== 4 || blobs.some(b => !b || !b.size)) throw { code: 'no_image', message: 'Spicy did not return four pictures.' }; }
  catch (e) { S.steps[0].state = 'bad'; S.steps[0].extra = spicyExplain(e && e.code ? e : { code: 'error', message: (e && e.message) || String(e) }); S.busy = false; render(); return; }
  S.steps[0].state = 'done'; render();
  /* a view that does not rig completely is painted again, up to SHEET_TRIES times in all; the closest try is kept */
  for (let i = 0; i < 4; i++) { S.steps[i + 1].state = 'on'; try { blobs[i] = await paintBest(prompts[i], hfToken(), blobs[i], x => { S.steps[i + 1].extra = x; render(); }, sh.type, sh.tail); } catch (e) { } S.steps[i + 1].state = ''; }
  let made = 0; const gid = uid();
  for (let i = 3; i >= 0; i--) { try { keepSheet(`${base}-${AS.VIEWS[i][0]}`, await blobData(blobs[i]), prompts[i]); } catch (e) { } }
  for (let i = 0; i < 4; i++) {
    S.steps[i + 1].state = 'on'; render(); const o = { sub: true, review: i === 0, name: `${base}-${AS.VIEWS[i][0]}`, type: sh.type, tail: sh.tail };
    try { const n0 = S.profiles.length; await importSheet(blobs[i], o); if (S.profiles.length > n0) { const np = S.profiles[S.profiles.length - 1]; np.group = gid; np.view = AS.VIEWS[i][0]; } S.steps[i + 1].state = 'done'; S.steps[i + 1].extra = o.summary; made++; } catch (e) { S.steps[i + 1].state = 'bad'; S.steps[i + 1].extra = explain(e); }
  }
  S.busy = false; if (made) { S.act = { list: 'builtin', id: 'idle' }; useAnim(AS.template('idle')); } store(); resize(); render();
}
async function paintWithSpicy() {
  if (S.busy) return; const sh = S.sheet; sh.keyed = true; sh.prompt = AS.sheetPrompt(sh.desc, sh.type, sh.tail, sh.style, true); logPrompt(`sent to Spicy for the parts sheet "${sh.desc || 'Parts sheet'}"`, sh.prompt);
  S.busy = true; S.stepsFor = 'sheet'; S.steps = [{ t: 'Spicy is painting the parts sheet at 9:16, and paints again if it will not rig, up to 6 tries (this can take a few minutes)', state: 'on' }]; render();
  let blob = null;
  try { blob = await paintBest(sh.prompt, hfToken(), null, x => { S.steps[0].extra = x; render(); }, sh.type, sh.tail); if (sh.shot) URL.revokeObjectURL(sh.shot); sh.shot = URL.createObjectURL(blob);
    /* keep every painted sheet until it is deleted; it is saved with the profile */
    keepSheet(sh.desc || 'Parts sheet', await blobData(blob), sh.prompt); }
  catch (e) { S.steps[0].state = 'bad'; S.steps[0].extra = spicyExplain(e && e.code ? e : { code: 'error', message: (e && e.message) || String(e) }); S.busy = false; render(); return; }
  S.busy = false; await importSheet(blob, { type: sh.type, tail: sh.tail });
}
const dataBlob = u => { const b = atob(u.slice(u.indexOf(',') + 1)), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return new Blob([out], { type: (/^data:([^;]+)/.exec(u) || [])[1] || 'image/png' }); };
/* Spicy sizes for each stage format, about one megapixel, sides in multiples of 16 */
const SPICY_SIZE = { '16:9': [1280, 720], 'iPhone': [592, 1280], 'iPad': [1152, 864], 'Square': [1024, 1024] };
async function paintBackground() {
  if (S.busy) return; const bg = S.bg, size = SPICY_SIZE[S.format] || SPICY_SIZE['16:9'], look = (AS.STYLES.find(x => x[0] === bg.style) || AS.STYLES[0])[2];
  const what = (bg.desc.trim().replace(/\s+/g, ' ').replace(/[.!?;:]+ /g, ', ').replace(/\.+$/, '')) || 'a sunny meadow with rolling hills';
  const prompt = `A background scene for a 2D animation showing ${what}, a wide establishing view with clear open ground across the lower quarter of the picture for characters to stand on, all in ${look}, with no characters, people, animals, text, labels, logos or border, as a ${size[0] >= size[1] ? (size[0] === size[1] ? 'square' : 'wide ' + S.format) : 'tall ' + (S.format === 'iPhone' ? '9:19.5' : S.format)} image.`;
  logPrompt(`sent to Spicy for the background "${what.slice(0, 30)}"`, prompt);
  S.busy = true; bg.bad = false; bg.status = `Spicy is painting a ${size[0]} by ${size[1]} background for the ${S.format} format (this can take a minute)…`; render();
  try { const blob = await spicyPaint(prompt, hfToken(), size[0], size[1]); if (!blob || !blob.size) throw { code: 'no_image', message: '' }; try { keepRef('Background', what.slice(0, 30), await blobData(blob), prompt); } catch (e) { } S.busy = false; await importBackground(blob, what.slice(0, 30)); bg.status = 'Painted for the ' + S.format + ' format and saved with your backgrounds.'; }
  catch (e) { bg.bad = true; bg.status = spicyExplain(e && e.code ? e : { code: 'error', message: (e && e.message) || String(e) }); }
  finally { S.busy = false; render(); }
}
async function importSheet(file, opt) {
  opt = opt || {}; if (!file || (S.busy && !opt.sub)) return; S.busy = true; const step = opt.sub ? () => { } : setStep;
  if (!opt.sub) S.stepsFor = 'sheet'; if (!opt.sub) S.steps = ['Cut out the background', 'Separate the pieces', 'Recognize each piece and the rig type', 'Bring the pieces together, rig and layer them', 'Validate the rig'].map(t => ({ t, state: '' })); step(0, 'on');
  try {
    const url = URL.createObjectURL(file), img = await loadImg(url), cut = cutout(img); URL.revokeObjectURL(url); step(0, 'done'); step(1, 'on');
    const lab = labelPieces(cut.canvas), dropped = lab.dropped, skip = (opt.skip || []).filter(i => i < lab.comps.length), comps = lab.comps.filter((c, i) => !skip.includes(i)), n = comps.length;
    if (n < 3) throw { code: 'too_few_pieces', message: `Only ${n} separate piece${n === 1 ? ' was' : 's were'} found. Pieces must not touch each other, and the background must be transparent or one flat colour.` };
    step(1, 'done', `${n} pieces` + (skip.length ? `, ${skip.length} erased by you` : '') + (dropped ? `, ${dropped} specks ignored` : '')); step(2, 'on');
    const ch = opt.type || S.sheetImport, det = ch === 'auto' ? AS.sheetType(n) : { type: ch, tail: opt.tail !== undefined ? opt.tail : n > AS.SHEET[ch].n, exact: n === AS.SHEET[ch].n || n === AS.SHEET[ch].n + 1 };
    let cls = AS.classifySheet(comps, det.type, det.tail), by = 'their position on the sheet';
    if (await getSample()) { try { const c2 = await aiLabels(cut.canvas, comps, det); if (c2) { cls = c2; by = 'Claude'; } } catch (e) { } }
    if (det.tail && !cls.map.tail && (!det.exact || cls.map.pelvis)) det.tail = false; /* the extra piece was a stray or a pelvis, not a tail */
    const used = {}; for (const k in cls.map) { const i = lab.comps.indexOf(cls.map[k]); if (i >= 0) used[i] = k; }
    /* pieces of one limb painted in more pieces than the rig has slots are joined, top to bottom; so are a pelvis and anything under it */
    for (const k in cls.join || {}) { cls.join[k].forEach((c, j) => { const i = lab.comps.indexOf(c); if (i >= 0) used[i] = k + (j ? ' (part ' + (j + 1) + ')' : ''); }); cls.map[k] = cls.join[k].reduce((a, b) => joinPelvis(a, b)); }
    if (cls.map.pelvis) { cls.map.torso = joinPelvis(cls.map.torso, cls.map.pelvis); delete cls.map.pelvis; }
    const want = AS.SHEET[det.type].n + (det.tail ? 1 : 0);
    step(2, 'done', `${AS.SHEET[det.type].label} rig${det.tail ? ' with a tail' : ''}; pieces named by ${by}` + (det.exact ? '' : `. ${n} pieces is not a standard count (6 or 14, plus 1 for a tail), so the closest type was used`) + (cls.missing.length ? `. Missing: ${cls.missing.join(', ')}` : '') + (cls.extras.length ? `. ${cls.extras.length} piece${cls.extras.length > 1 ? 's' : ''} left out` : ''));
    step(3, 'on'); const rig = AS.assembleSheet(cls, det.type, opt.name || S.sheet.desc || 'Sheet character');
    trimRim(rig.pieces.find(p => p.id === 'torso'));
    for (const p of rig.pieces) { p.tex = p.comp.tex.toDataURL('image/png'); p.sprite = { c: p.comp.tex, x: p.tx, y: p.ty, w: p.tw, h: p.th }; delete p.comp; }
    step(3, 'done', 'Back to front: 1 hands, feet and tail, 2 lower limbs, 3 upper limbs, 4 torso, 5 head'); step(4, 'on');
    S.rigNotes = AS.validateRig(rig); const old = opt.replace && S.profiles.find(q => q.id === opt.replace), prof = old || addProfile(rig);
    if (old) { rig.name = old.rig.name; old.rig = rig; old.pose = {}; old.rigEdited = true; S.cur = S.profiles.indexOf(old); S.sel = null; }
    if (!opt.sub || opt.review) S.review = { file, opt: Object.assign({}, opt, { skip: undefined, replace: undefined, summary: undefined }), canvas: cut.canvas, comps: lab.comps, skip, used, marks: [], profile: prof.id };
    const t = AS.tiers(rig); opt.summary = `${AS.SHEET[det.type].label} rig, ${rig.pieces.length} of ${want} pieces` + (cls.missing.length ? `, missing ${cls.missing.join(', ')}` : ''); step(4, 'done', `${rig.pieces.length} of ${want} pieces rigged; arms Tier ${t.arms}, legs Tier ${t.legs}`);
    S.act = { list: 'builtin', id: 'idle' }; useAnim(AS.template('idle')); say('app', `${rig.name} is rigged from its parts sheet. Check the joints in the Rig tab, then tell the Director what to do.`); resize();
  } catch (e) { if (opt.sub) throw e; const i = S.steps.findIndex(s => s.state === 'on'); step(i < 0 ? 0 : i, 'bad', explain(e)); }
  finally { if (!opt.sub) { S.busy = false; store(); render(); } }
}
/* Strike out extra pieces: the cut-out sheet with every piece outlined and named. Tap a piece to mark it; the marked pieces are
   erased and the same character is rigged again from what is left. */
function reviewPanel() {
  const R = S.review; if (!R || !S.profiles.some(q => q.id === R.profile)) return null;
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9; for (const c of R.comps) { bx0 = Math.min(bx0, c.x0); by0 = Math.min(by0, c.y0); bx1 = Math.max(bx1, c.x1); by1 = Math.max(by1, c.y1); }
  const pad = 20; bx0 = Math.max(0, bx0 - pad); by0 = Math.max(0, by0 - pad); bx1 = Math.min(1000, bx1 + pad); by1 = Math.min(1000, by1 + pad);
  const k = 1000 / Math.max(bx1 - bx0, by1 - by0), W = Math.round((bx1 - bx0) * k), H = Math.round((by1 - by0) * k), N = 1000;
  const cv = el('canvas', { width: W, height: H, class: 'review', 'aria-label': 'Pieces of the parts sheet. Tap a piece to mark it as extra.', style: `width:100%;max-width:${Math.round(560 * W / H)}px;aspect-ratio:${W}/${H};display:block;margin:8px 0;border:1px solid var(--line);border-radius:6px;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/20px 20px;cursor:pointer` });
  const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, -bx0 * k, -by0 * k); g.drawImage(R.canvas, 0, 0, N, N); g.font = `700 ${Math.round(24 / k)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  R.comps.forEach((c, i) => { const gone = R.skip.includes(i), mk = R.marks.includes(i), name = R.used[i], col = mk ? '#d0021b' : gone ? '#888' : name ? '#0f7f78' : '#a86400';
    if (gone) { g.save(); g.globalAlpha = 0.75; g.fillStyle = '#fff'; g.beginPath(); AS.path(g, c.hull, false, true); g.fill(); g.restore(); }
    g.beginPath(); AS.path(g, c.hull, false, true); g.setLineDash(name && !mk ? [] : [8 / k, 6 / k]); g.lineWidth = (mk ? 5 : 2.5) / k; g.strokeStyle = col; g.stroke(); g.setLineDash([]);
    if (mk) { g.beginPath(); g.moveTo(c.x0, c.y0); g.lineTo(c.x1, c.y1); g.moveTo(c.x1, c.y0); g.lineTo(c.x0, c.y1); g.lineWidth = 5 / k; g.stroke(); }
    const t = mk ? 'erase' : gone ? 'erased' : name ? name.replace(/_/g, ' ') : 'left out', w = g.measureText(t).width + 12 / k, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(cx - w / 2, cy - 15 / k, w, 30 / k); g.fillStyle = col; g.fillText(t, cx, cy); });
  cv.addEventListener('click', e => { const b = cv.getBoundingClientRect(), pt = [bx0 + (e.clientX - b.left) / b.width * (bx1 - bx0), by0 + (e.clientY - b.top) / b.height * (by1 - by0)];
    let hit = -1, best = Infinity; R.comps.forEach((c, i) => { if (R.skip.includes(i)) return; if (inPoly(pt, c.hull) && c.area < best) { best = c.area; hit = i; } }); if (hit < 0) return;
    R.marks = R.marks.includes(hit) ? R.marks.filter(i => i !== hit) : R.marks.concat(hit); render(); });
  const redo = skip => importSheet(R.file, Object.assign({}, R.opt, { skip, replace: R.profile }));
  return [el('h3', { text: 'Check the pieces' }), el('p', { class: 'mute', text: 'Each piece is named by the part it became. Tap any extra arm, leg or other stray piece to mark it, then erase the marked pieces and the character is rigged again from what is left. Pieces marked "left out" were already not used.' }), cv,
    el('div', { class: 'row' }, btn(R.marks.length ? `Erase ${R.marks.length} marked piece${R.marks.length > 1 ? 's' : ''} and re-rig` : 'Erase marked pieces and re-rig', () => redo(R.skip.concat(R.marks)), { class: 'primary', disabled: S.busy || !R.marks.length }),
      btn('Clear marks', () => { R.marks = []; render(); }, { disabled: !R.marks.length }), btn('Bring back erased pieces', () => redo([]), { disabled: S.busy || !R.skip.length }))]; }
async function selfCheck() {
  cur().rigEdited = true; const rig = curRig(), ids = r => rig.pieces.filter(p => p.role === r), mk = f => { const o = {}; for (const p of rig.pieces) { const v = f(p); if (v) o[p.id] = v * AS.sgn(p.role, p.side); } return o; };
  const poses = [{}, mk(p => ({ shoulder: 75, hip: 30 })[p.role]), mk(p => ({ shoulder: -20, hip: -25 })[p.role]), mk(p => ({ shoulder: 40, elbow: 90, hip: 30, knee: 80, wrist: 30, ankle: 20 })[p.role])];
  const images = []; for (let i = 0; i < 4; i++) images.push(await renderPoseCanvas(rig, poses[i], i === 0));
  const out = await ask(AS.checkPrompt(rig), { images, tier: 'complex' }), faults = ['clothing', 'scrap', 'bend', 'face']; let n = 0;
  for (const f of (Array.isArray(out.fixes) ? out.fixes : []).sort((a, b) => faults.indexOf(a.fault) - faults.indexOf(b.fault))) {
    const p = rig.byId[f && f.id]; if (!p || !faults.includes(f.fault)) continue;
    if (Array.isArray(f.outline) && f.outline.length >= 3) { p.outline = f.outline.slice(0, 40).filter(Array.isArray).map(q => [AS.clamp(+q[0] || 0, 0, 1000), AS.clamp(+q[1] || 0, 0, 1000)]); if (!rig.img) p.clip = true; }
    if (Array.isArray(f.pivot) && isFinite(+f.pivot[0]) && isFinite(+f.pivot[1])) p.pivot = [AS.clamp(+f.pivot[0], 0, 1000), AS.clamp(+f.pivot[1], 0, 1000)];
    n++;
  }
  S.rigNotes = AS.validateRig(rig); buildSprites(rig); S.dirty = true;
  const msg = (n ? `Fixed ${n} piece${n > 1 ? 's' : ''}. ` : 'No faults found. ') + String(out.summary || '').slice(0, 200); S.rigNotes.unshift({ lvl: n ? 'fix' : 'ok', msg: 'Self-check: ' + msg }); return msg;
}
async function hydrateScenes() { for (const sc of S.scenes) if (sc.image && !sc.img) { try { sc.img = await loadImg(sc.image); S.dirty = true; } catch (e) { } } }
async function importBackground(file, name) {
  if (!file) return;
  try {
    const url = URL.createObjectURL(file), img = await loadImg(url); URL.revokeObjectURL(url);
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(2, Math.round(img.width * k)); c.height = Math.max(2, Math.round(img.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, gr = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 97) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
    const hx = v => Math.round(v / n * 0.4 + 255 * 0.6).toString(16).padStart(2, '0');
    const sc = AS.cleanScene({ name: String(name || file.name || '').replace(/\.[^.]+$/, '').slice(0, 30) || 'Imported picture', image: c.toDataURL('image/jpeg', 0.86), light: '#' + hx(r) + hx(gr) + hx(b) }); sc.img = c;
    S.scenes.push(sc); S.scene = cur().scene = S.scenes.length - 1; S.dirty = true; store(); render(); toast(`"${sc.name}" is the background. It is cropped to fill each format.` + (S.storeNote ? ' ' + S.storeNote : ''));
  } catch (e) { toast('Could not import the picture: ' + (e.message || e)); }
}
function removeScene(i) { if (i < AS.SCENES.length) return; S.scenes.splice(i, 1); for (const p of S.profiles) { if (p.scene === i) p.scene = null; else if (p.scene > i) p.scene--; } if (S.scene === i) S.scene = 0; else if (S.scene > i) S.scene--; S.dirty = true; store(); render(); }
async function writeScene() {
  if (S.busy) return; S.busy = true; render();
  try { const sc = AS.cleanScene(await ask(AS.scenePrompt(curRig()), { tier: 'default' })); S.scenes.push(sc); S.scene = cur().scene = S.scenes.length - 1; toast('Painted "' + sc.name + '" in all four formats.'); }
  catch (e) { toast(explain(e)); } finally { S.busy = false; S.dirty = true; store(); render(); }
}

/* ---------- save, restore, record ---------- */
function fileJSON(one) {
  const assets = {}, profiles = (one ? [one] : S.profiles).map(p => { const o = packProfile(p); if (o.rig.image) { assets[p.id] = o.rig.image; o.rig.image = 'asset:' + p.id; } return { id: o.id, name: o.name, rig: o.rig, pose: o.pose, placement: { x: 0.5, scale: 1 }, animations: [], timeline: o.timeline, bubbles: o.bubbles, tlStart: o.tlStart, onTL: o.onTL, tlHidden: o.tlHidden, kf: o.kf, place: o.place, group: o.group, view: o.view, environment: one ? null : o.scene, background: one && p.scene !== null && p.scene >= AS.SCENES.length ? S.scenes[p.scene] : undefined, chat: one ? [] : o.chat }; });
  const out = { format: 'animation-studio', version: 2, kind: one ? 'character' : 'profile', name: one ? one.rig.name : S.profileName, app: VERSION, saved: new Date().toISOString(), profiles, assets };
  if (!one) { const acts = S.actions.map(a => ({ id: a.id, title: a.title, json: a.json })); for (const a of S.session) if (!isSaved(a)) acts.push({ id: a.id, title: a.title, json: a.json }); Object.assign(out, { log: S.log || [], actions: acts, timelineLoop: S.tlLoop, poses: S.poses, sheets: S.keepRefs ? S.sheets : [], refs: S.keepRefs ? S.refs : [], sounds: packSounds(), soundChannels: S.chan, backgrounds: S.scenes.slice(AS.SCENES.length), settings: { format: S.format, scene: S.scene, cur: S.cur } }); }
  return JSON.stringify(out);
}
async function saveOut(filename, data) {
  let d = null; try { d = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('downloads') : null; } catch (e) { }
  if (d) { try { await d.save({ filename, data }); toast('Saved ' + filename); return true; } catch (e) { toast(e && e.code === 'declined' ? 'Save cancelled.' : 'Could not save: ' + ((e && e.message) || (e && e.code) || e)); return false; } }
  try { const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/json' }), a = el('a', { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove(); toast('If no download started, this view blocks saving. Use Copy file text.'); return true; } catch (e) { toast('This view cannot save files. Use Copy file text.'); return false; }
}
const profFile = () => slug(S.profileName) + '.animstudio.json';
async function newProfile() {
  const old = S.profileName, r = await choose('Start a new profile', `This clears everything in "${old}": its characters, actions, timelines, poses, sounds, backgrounds and log. The new profile starts with the built-in cast. Save "${old}" first if you want to keep it.`, [['Save first, then start new', 'save', 'primary'], ['Start new without saving', 'new'], ['Cancel', null]], { label: 'Name for the new profile', value: 'New profile' });
  if (!r) return; if (r.pick === 'save' && !await saveOut(profFile(), fileJSON())) { toast(`"${old}" was not saved, so nothing was cleared.`); return; }
  await freshCast(); S.sel = null; S.tlSel = null; S.rigNotes = null; takeLists({}); S.session = []; S.profileName = r.text.trim().slice(0, 40) || 'New profile';
  S.act = { list: 'builtin', id: 'idle' }; useAnim(AS.template('idle')); S.log = []; logIt(`Started the new profile "${S.profileName}"` + (r.pick === 'save' ? `, after saving "${old}".` : `, without saving "${old}".`)); store(); resize(); render(); toast(`New profile "${S.profileName}" started.`);
}
async function saveAs() {
  const old = S.profileName, r = await choose('Save as a new profile', `This makes a copy of "${old}" under a new name, and from then on you work in the copy. Do you also want to save "${old}" under its own name first?`, [[`Save "${old}" first, then save as`, 'both', 'primary'], ['Just save as', 'as'], ['Cancel', null]], { label: 'New profile name', value: (old + ' 2').slice(0, 40) });
  if (!r) return; const name = r.text.trim().slice(0, 40); if (!name) { toast('Give the new profile a name.'); return; } if (name === old) { toast('Pick a name different from the current one.'); return; }
  if (r.pick === 'both') { if (!await saveOut(profFile(), fileJSON())) { toast(`"${old}" was not saved, so nothing was changed.`); return; } await new Promise(res => setTimeout(res, 700)); }
  S.profileName = name; logIt(`Saved as "${name}", branched from "${old}"` + (r.pick === 'both' ? `, after saving "${old}".` : '.')); store(); render();
  if (!await saveOut(profFile(), fileJSON())) toast(`You are now working in "${name}", but its file was not saved. Use Save profile.`);
}
async function loadFile(file) {
  try {
    const d = JSON.parse(await file.text()); if (!d || d.format !== 'animation-studio' || !Array.isArray(d.profiles)) throw new Error('This is not an Animation Studio file (format should be "animation-studio").');
    const ps = []; for (const o of d.profiles) { const rig = o.rig || {}; if (typeof rig.image === 'string' && rig.image.indexOf('asset:') === 0) rig.image = (d.assets || {})[rig.image.slice(6)]; if (rig.image && !/^data:image\//.test(rig.image)) rig.image = undefined; const p = await unpackProfile({ id: o.id, rig, pose: o.pose, animations: o.animations, chat: o.chat, scene: o.environment, timeline: o.timeline, bubbles: o.bubbles, onTL: o.onTL, tlHidden: o.tlHidden, tlStart: o.tlStart, kf: o.kf, place: o.place, group: o.group, view: o.view }); p.bg = o.background; ps.push(p); }
    if (!ps.length) throw new Error('The file holds no characters.');
    if (d.kind === 'character') {
      for (const p of ps) { if (S.profiles.some(q => q.id === p.id)) p.id = uid(); p.scene = null; if (p.bg) { S.scenes.push(AS.cleanScene(p.bg)); p.scene = S.scenes.length - 1; hydrateScenes(); } delete p.bg; p.animations = []; S.profiles.push(p); }
      S.cur = S.profiles.length - 1; if (cur().scene !== null) S.scene = cur().scene; recheck(); S.sel = null; store(); syncTransport(); resize(); render(); toast(`Added ${ps.map(p => p.rig.name).join(', ')} to the cast.`); return;
    }
    S.profiles = ps; S.scenes = AS.SCENES.map(AS.cleanScene).concat((d.backgrounds || []).map(AS.cleanScene)); const st = d.settings || {}; if (FORMATS[st.format]) S.format = st.format; S.scene = AS.clamp(st.scene | 0, 0, S.scenes.length - 1); S.cur = AS.clamp(st.cur | 0, 0, ps.length - 1);
    for (const p of ps) { delete p.bg; if (p.scene !== null && !S.scenes[p.scene]) p.scene = null; }
    takeLists(d); hydrateScenes(); S.session = []; for (const p of ps) { for (const j of p.animations || []) { const a = cleanAction({ json: j }); if (a) S.actions.push({ id: a.id, title: a.title, json: a.json }); } p.animations = []; }
    linkViewsByName(); S.act = { list: 'builtin', id: 'idle' }; S.sel = null; useAnim(AS.template('idle')); store(); resize(); render(); toast(`Opened profile "${S.profileName}": ${ps.length} character${ps.length > 1 ? 's' : ''}, ${S.actions.length} action${S.actions.length === 1 ? '' : 's'}, ${nSteps()} timeline step${nSteps() === 1 ? '' : 's'}.`);
  } catch (e) { toast('Could not open the file: ' + (e.message || e)); }
}
function record() {
  if (!S.anim) return toast('Play a motion first, then record it.'); if (!cv.captureStream || !window.MediaRecorder) return toast('This browser cannot record the stage.');
  const withSound = S.act.list === 'timeline' && hasClips() && primeAudio(), mime = (withSound ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'] : []).concat(['video/webm;codecs=vp9', 'video/webm', 'video/mp4']).find(m => MediaRecorder.isTypeSupported(m)); if (!mime) return toast('This browser offers no video format to record in.');
  let rec, stream = cv.captureStream(30), sound = false; if (withSound) { try { recDest = recDest || actx.createMediaStreamDestination(); mixOut.connect(recDest); stream = new MediaStream(stream.getVideoTracks().concat(recDest.stream.getAudioTracks())); sound = true; } catch (e) { } }
  try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4e6 }); } catch (e) { try { rec = new MediaRecorder(cv.captureStream(30), { videoBitsPerSecond: 4e6 }); sound = false; } catch (e2) { return toast('Recording could not start: ' + e2.message); } }
  stopAudio();
  const chunks = [], ext = mime.indexOf('mp4') > 0 ? 'mp4' : 'webm', secs = Math.min(20, S.anim.duration * (S.anim.loop ? 2 : 1) + 0.3);
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); }; rec.onstop = () => { S.recording = false; render(); saveOut((curRig().name + ' ' + S.anim.title).replace(/[^\w ]+/g, '').trim().replace(/ +/g, '-') + '.' + ext, new Blob(chunks, { type: mime.split(';')[0] })); };
  S.tab = S.tab === 'rig' ? 'direct' : S.tab; S.t = 0; S.animOn = true; S.playing = true; S.recording = true; syncTransport(); render(); rec.start(); setTimeout(() => rec.stop(), secs * 1000); toast(`Recording ${secs.toFixed(1)} seconds${sound ? ' with sound' : hasClips() && S.act.list === 'timeline' ? ' without sound' : ''}${ext === 'mp4' ? ' (this browser records MP4, not WebM)' : ''}.`);
}

/* ---------- panels ---------- */
const btn = (text, onclick, o) => el('button', Object.assign({ type: 'button', text, onclick }, o));
function tierText(rig) { const t = AS.tiers(rig); return (t.arms === t.legs ? `Tier ${t.arms}` : `Arms T${t.arms} · legs T${t.legs}`) + ` · ${t.joints} joints`; }
function stepsList() { return S.steps ? el('ul', { class: 'steps' }, S.steps.map(s => el('li', { class: s.state === 'on' ? 'on' : s.state, text: s.t + (s.extra ? ': ' + s.extra : '') }))) : null; }
function panelCast() {
  const cards = S.profiles.map((p, i) => { const c = el('canvas', { width: 168, height: 168 }), g = c.getContext('2d'); drawChar(g, p.rig, restSol(p.rig), fitXf(p.rig, 168, 168, 60)); return el('button', { type: 'button', 'aria-pressed': String(i === S.cur), onclick: () => { S.cur = i; S.sel = null; S.selPt = -1; S.view = { z: 1, x: 0, y: 0 }; S.ideas = null; if (S.animJSON) { recheck(); S.animOn = true; } if (p.scene !== null && S.scenes[p.scene]) S.scene = p.scene; S.dirty = true; syncTransport(); store(); render(); } }, c, el('span', { text: p.rig.name }), el('span', { class: 'mute', text: tierText(p.rig) })); });
  const ta = el('textarea', { id: 'desc', rows: 2, placeholder: 'a brown bear in a red knitted scarf', 'aria-label': 'Describe a character' });
  const me = cur(), vm = viewsOf(me), mates = Object.keys(vm).map(k => vm[k]).filter(q => q !== me), others = S.profiles.filter(q => q !== me && q.group !== (me.group || '\u0000')), relink = () => { if (S.cast) recheck(); S.dirty = true; store(); render(); };
  const views = [el('h2', { text: 'Views of one character' }), el('p', { class: 'mute', text: me.group ? `${me.rig.name} is the ${viewName(me.view).toLowerCase()} view` + (mates.length ? ` of the same character as ${mates.map(q => `${q.rig.name} (${viewName(q.view).toLowerCase()})`).join(', ')}.` : '. No other view is linked yet.') + ' On the Timeline tab, each step can choose which way the character faces, or spin it round.' : 'Link characters that are the same character seen from different sides. A timeline step can then choose which way it faces, and the app swaps in that view.' }),
    el('div', { class: 'row' }, el('select', { id: 'viewOf', 'aria-label': 'Same character as', style: 'width:auto', onchange: e => { const v = e.target.value; if (v === '') return; if (v === '-') setGroup(me, null); else setGroup(me, S.profiles.find(q => q.id === v)); relink(); } }, el('option', { value: '', text: me.group ? 'Link to another character\u2026' : 'Same character as\u2026' }), others.map(q => el('option', { value: q.id, text: q.rig.name })), me.group ? el('option', { value: '-', text: 'Not linked to anything' }) : null),
      me.group ? el('select', { id: 'viewKey', 'aria-label': 'This view is', style: 'width:auto', onchange: e => { me.view = e.target.value; relink(); } }, AS.VIEWS.map(v => el('option', { value: v[0], selected: v[0] === me.view, text: 'This is the ' + v[1].toLowerCase() + ' view' + (vm[v[0]] && vm[v[0]] !== me ? ' (taken by ' + vm[v[0]].rig.name + ')' : '') }))) : null,
      btn('Link views by name', () => { S.profiles.forEach(q => { if (q.group === '') q.group = undefined; }); const n = linkViewsByName(); relink(); toast(n ? `Linked ${n} characters whose names end in -forward, -left, -right or -backward.` : 'No unlinked characters share a name ending in -forward, -left, -right or -backward.'); }))];
  return [el('h2', { text: 'Cast' }), el('p', { class: 'mute', text: 'Pick a character. The motion that is playing carries over and is refitted to the new skeleton.' }), el('div', { class: 'cast' }, cards),
    el('h2', { text: 'Describe a character' }), ta, el('div', { class: 'row' }, btn('Create character', () => describe(ta.value), { class: 'primary ai', disabled: S.busy }), el('span', { class: 'mute', text: 'Design, paint, rig and first motion run without you.' })),
    views, panelSheet(),
    el('h2', { text: 'Import a whole picture' }), el('p', { class: 'mute', text: 'One character, whole body, on a plain or transparent background. Arms away from the body cut best.' }), el('input', { type: 'file', id: 'pic', accept: 'image/*', 'aria-label': 'Picture to import', onchange: e => importPicture(e.target.files[0]) }), S.stepsFor !== 'sheet' ? stepsList() : null,
    S.profiles.length > 1 ? el('div', { class: 'row' }, btn('Remove ' + curRig().name, () => { S.profiles.splice(S.cur, 1); S.cur = Math.max(0, S.cur - 1); recheck(); S.dirty = true; store(); syncTransport(); render(); })) : null];
}
function panelSheet() {
  const sh = S.sheet, T = AS.SHEET[sh.type], types = Object.keys(AS.SHEET);
  return [el('h2', { text: 'Rig from a parts sheet' }), el('p', { class: 'mute', text: 'Step 1 writes a prompt for a text-to-image model. Step 2 takes the sheet that model paints, separates the pieces and rigs them.' }),
    el('h3', { text: '1. Write the parts-sheet prompt' }),
    el('label', { for: 'sheetDesc', text: 'What kind of character?' }), el('input', { type: 'text', id: 'sheetDesc', value: sh.desc, placeholder: 'a brown bear in a red knitted scarf, storybook style', oninput: e => { sh.desc = e.target.value; } }),
    el('label', { for: 'sheetStyle', text: 'Which style?' }), el('select', { id: 'sheetStyle', onchange: e => { sh.style = e.target.value; sh.prompt = ''; render(); } }, AS.STYLES.map(x => el('option', { value: x[0], selected: x[0] === sh.style, text: x[1] }))),
    el('label', { for: 'sheetType', text: 'How many pieces make up the rig?' }), el('select', { id: 'sheetType', onchange: e => { sh.type = e.target.value; sh.prompt = ''; render(); } }, types.map(k => el('option', { value: k, selected: k === sh.type, text: `${AS.SHEET[k].label}: ${AS.SHEET[k].n} pieces` }))),
    el('p', { class: 'mute', text: T.parts }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'sheetTail', checked: sh.tail, onchange: e => { sh.tail = e.target.checked; sh.prompt = ''; render(); } }), ' This character has a tail (one more piece)'),
    el('label', { text: 'Views' }), el('div', { class: 'row', style: 'margin-top:0' }, btn('Front facing', () => { sh.views = 'front'; sh.prompt = ''; render(); }, { 'aria-pressed': String(sh.views !== 'four') }), btn('Four views', () => { sh.views = 'four'; sh.prompt = ''; render(); }, { 'aria-pressed': String(sh.views === 'four') }), el('span', { class: 'mute', text: sh.views === 'four' ? 'Forward, left, right and backward. Makes four characters named ' + ((sh.desc.trim() || 'Character').slice(0, 30)) + '-forward, -left, -right and -backward.' : 'One sheet, one character.' })),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'sheetKey', checked: sh.keyed, onchange: e => { sh.keyed = e.target.checked; sh.prompt = ''; render(); } }), ' Flat green background, for models that cannot paint transparency'),
    el('div', { class: 'row' }, btn(sh.views === 'four' ? 'Paint four views with Spicy and rig them' : 'Paint with Spicy and rig it', () => (sh.views === 'four' ? paintFourViews() : paintWithSpicy()), { class: 'primary', disabled: S.busy }), el('span', { class: 'mute', text: 'Calls your Spicy-krea2 Space directly, always at 9:16. It paints on flat green, and the app removes the green.' })),
    el('label', { for: 'hfTok', text: 'Hugging Face token (optional; kept only in this browser, never in saved files)' }), el('input', { type: 'password', id: 'hfTok', autocomplete: 'off', value: hfToken(), placeholder: 'hf_\u2026', onchange: e => hfToken(e.target.value.trim()) }),
    S.sheets.length ? [el('h3', { text: 'Sheets Spicy painted' }), el('p', { class: 'mute', text: 'Kept until you delete them, and saved with your profile.' }), S.sheets.map(x => el('div', { class: 'arow' }, el('img', { src: x.data, alt: '', style: 'width:44px;height:78px;object-fit:cover;border:1px solid var(--line);border-radius:4px' }), el('span', { class: 'grow', text: x.name }), btn('Rig again', () => importSheet(dataBlob(x.data)), { disabled: S.busy }), btn('Save picture', () => saveOut(slug(x.name) + '-parts-sheet.png', dataBlob(x.data))), btn('Delete', () => { S.sheets.splice(S.sheets.indexOf(x), 1); store(); render(); })))] : null,
    el('div', { class: 'row' }, btn('Write the prompt only', () => { sh.prompt = sh.views === 'four' ? AS.sheetPrompts(sh.desc, sh.type, sh.tail, sh.style, sh.keyed).join('\n\n') : AS.sheetPrompt(sh.desc, sh.type, sh.tail, sh.style, sh.keyed); logPrompt(`written for the parts sheet "${sh.desc || 'Parts sheet'}" (${sh.views === 'four' ? 'four views' : 'front view'})`, sh.prompt); render(); }), sh.prompt ? btn('Copy prompt', () => copy(sh.prompt)) : null),
    sh.prompt ? [el('pre', { class: 'wrap', text: sh.prompt }), el('p', { class: 'mute', text: (sh.views === 'four' ? 'Four prompts, one per view, separated by a blank line. ' : '') + `Paste this into your image model. It describes ${T.n + (sh.tail ? 1 : 0)} pieces on a ${sh.keyed ? 'flat green' : 'transparent'} background. Set your image model to 768 by 1344 (9:16) and turn off any prompt rewriting or enhancing, which turns it back into a list of parts and brings extra arms.` })] : null,
    el('h3', { text: '2. Import the parts sheet' }),
    el('label', { for: 'sheetAs', text: 'Rig type' }), el('select', { id: 'sheetAs', onchange: e => { S.sheetImport = e.target.value; } }, el('option', { value: 'auto', selected: S.sheetImport === 'auto', text: 'Work it out from the number of pieces' }), types.map(k => el('option', { value: k, selected: k === S.sheetImport, text: `Treat as ${AS.SHEET[k].label.toLowerCase()} (${AS.SHEET[k].n} pieces)` }))),
    el('input', { type: 'file', id: 'sheetFile', accept: 'image/*', 'aria-label': 'Parts sheet to import', style: 'margin-top:8px', onchange: e => importSheet(e.target.files[0]) }), S.stepsFor === 'sheet' ? stepsList() : null, reviewPanel()];
}
function panelDirect() {
  const p = cur(), tl = S.act.list === 'timeline', has = !!S.animJSON && !tl, ent = S.act.list === 'session' ? S.session.find(a => a.id === S.act.id) : null, st = actState();
  const inp = el('input', { type: 'text', id: 'say', placeholder: has ? 'Describe a new action, or a change to this one' : 'wave, then hop twice to the right', 'aria-label': 'Tell the Director what to do', onkeydown: e => { if (e.key === 'Enter') direct(inp.value, false); } });
  const chat = el('div', { class: 'chat' }, p.chat.slice(-10).map(m => el('div', { class: 'msg ' + m.who, text: m.text })), S.busy ? el('div', { class: 'msg app', text: 'The Director is writing\u2026' }) : null);
  const tpl = Object.keys(AS.TPL).map(k => btn(AS.TPL[k].title, () => { S.act = { list: 'builtin', id: k }; useAnim(AS.template(k)); S.ideas = null; render(); }));
  const q = (label, op) => btn(label, () => quick(op), { disabled: !has });
  return [el('h2', { text: 'Direct ' + p.rig.name }), chat,
    S.ideas ? el('div', { class: 'row' }, S.ideas.map(i => btn(i.title, () => direct(i.prompt, false), { title: i.prompt, disabled: S.busy }))) : null,
    el('div', { class: 'row' }, el('div', { class: 'grow' }, inp)), el('div', { class: 'row' }, btn('New action', () => direct(inp.value, false), { class: 'primary ai', disabled: S.busy }), btn('Change this action', () => direct(inp.value, true), { class: 'ai', disabled: S.busy || !has }), btn('Give me ideas', () => direct('Give me ideas', false), { class: 'ai', disabled: S.busy })),
    S.animJSON ? [el('h2', { text: 'This action' }), el('div', { class: 'row' }, el('div', { class: 'grow' }, el('input', { type: 'text', id: 'actName', 'aria-label': 'Action name', value: S.anim ? S.anim.title : '', disabled: tl, onchange: e => renameAction(e.target.value) })), el('span', { class: 'pill', text: st })),
      el('div', { class: 'row' }, q('Faster', 'faster'), q('Slower', 'slower'), q('Bigger', 'bigger'), q('Smaller', 'smaller'), q('Mirror', 'mirror'), q(S.anim && S.anim.loop ? 'Play once' : 'Loop', 'loop'), btn('Undo change', undoChange, { disabled: !(ent && ent.history.length) })),
      el('div', { class: 'row' }, btn('Save action', saveAction, { class: 'primary', disabled: !has || st === 'Saved' }), btn('Add to timeline', () => addTL(S.animJSON, S.anim.title), { disabled: !has })),
      el('p', { class: 'mute', text: tl ? 'The timeline is playing. Pick an action to change it.' : 'Change it until it is right, then save it. Every action you make stays in the Timeline tab for this session, saved or not. Add to timeline puts it on ' + p.rig.name + '\u2019s track.' })] : null,
    el('h2', { text: 'Built-in motions' }), el('p', { class: 'mute', text: 'Each is written once for 13 joints and folded onto whatever joints this character has.' }), el('div', { class: 'row' }, tpl),
    el('div', { class: 'row' }, el('label', { for: 'speed', text: 'Playback speed', style: 'margin:0' }), el('select', { id: 'speed', style: 'width:auto', onchange: e => { S.speed = +e.target.value; } }, [0.25, 0.5, 1, 1.5].map(v => el('option', { value: v, selected: v === S.speed, text: v + '\u00d7' })))),
    S.anim ? el('details', {}, el('summary', { text: 'How this motion fits this rig' }), S.animNotes.length ? S.animNotes.map(n => el('div', { class: 'note fix', text: n })) : el('div', { class: 'note ok', text: 'No fixes were needed.' }), tl ? null : AS.peaks(S.anim, p.rig).map(k => el('div', { class: 'note', text: `${k.role}: peak ${Math.round(k.frac * 100)}% of range` + (k.band ? `, ${S.anim.energy} band ${Math.round(k.band[0] * 100)} to ${Math.round(k.band[1] * 100)}%` : '') })), el('pre', { text: JSON.stringify(AS.decompile(S.anim)) })) : null];
}
const TL_PPS = 46;
function panelTimeline() {
  const me = cur(), rows = S.profiles.filter(p => onTimeline(p) || p === me), data = rows.map(p => ({ p, spans: p.timeline.length ? AS.concat(p.timeline, false, p.tlStart).spans : [] }));
  const total = Math.max(2, soundEnd(), bubEnd(), ...data.map(d => d.spans.length ? d.spans[d.spans.length - 1].end : 0)), W = (Math.ceil(total) + 1) * TL_PPS;
  const ruler = el('div', { class: 'ruler', style: `width:${W}px` }, Array.from({ length: Math.ceil(total) + 2 }, (_, i) => el('span', { style: `left:${i * TL_PPS}px`, text: i + 's' })));
  const bubLane = d => (d.p.bubbles.length || d.p === me) ? el('div', { class: 'lane sub' + (d.p === me ? ' cur' : ''), style: `width:${W}px` }, d.p.bubbles.map(b => el('button', { type: 'button', class: 'blk bub' + (S.tlSel === b.id ? ' sel' : ''), style: `left:${b.start * TL_PPS}px;width:${Math.max(20, b.dur * TL_PPS - 2)}px`, title: b.text, text: (b.kind === 'thought' ? '\u25cb ' : '\u201c') + (b.text || '\u2026'), onclick: e => e.stopPropagation(), onpointerdown: e => dragClip(b, e, d.p) }))) : null;
  const lanes = data.flatMap(d => [el('div', { class: 'lane' + (d.p === me ? ' cur' : '') + (d.p.tlHidden ? ' off' : ''), style: `width:${W}px` }, d.p.timeline.map((it, i) => { const sp = d.spans[i]; return el('button', { type: 'button', class: 'blk' + (S.tlSel === it.id ? ' sel' : '') + (it.hidden ? ' hid' : ''), style: `left:${sp.start * TL_PPS}px;width:${Math.max(20, (sp.end - sp.start) * TL_PPS - 2)}px`, title: it.title, text: it.title, onclick: e => { e.stopPropagation(); selectChar(d.p); S.tlSel = it.id; seekTL(sp.start); render(); } }); })), bubLane(d)]);
  const dragClip = (c, e, owner) => { e.stopPropagation(); const b = e.currentTarget, x0 = e.clientX, s0 = c.start; let moved = false; try { b.setPointerCapture(e.pointerId); } catch (x) { }
    const mv = ev => { const dx = ev.clientX - x0; if (Math.abs(dx) > 3) moved = true; if (moved) { c.start = Math.max(0, Math.round((s0 + dx / TL_PPS) * 20) / 20); b.style.left = c.start * TL_PPS + 'px'; } }, up = () => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); S.tlSel = c.id; const ci = S.chan.findIndex(ch => ch.clips.includes(c)); if (ci >= 0) S.sndChan = ci; if (owner) { selectChar(owner); tlChanged(); seekTL(c.start + 0.2); render(); } else tlChanged(); };
    b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); };
  const sLanes = S.chan.map((ch, ci) => el('div', { class: 'lane' + (ci === S.sndChan ? ' cur' : ''), style: `width:${W}px` }, ch.clips.map(c => { const s = S.sounds.find(x => x.id === c.sid), nm = s ? s.name : 'Missing sound'; return el('button', { type: 'button', class: 'blk snd' + (S.tlSel === c.id ? ' sel' : '') + (ch.mute ? ' off' : ''), style: `left:${c.start * TL_PPS}px;width:${Math.max(20, (s ? s.dur : 1) * TL_PPS - 2)}px`, title: nm, text: '♪ ' + nm, onclick: e => e.stopPropagation(), onpointerdown: e => dragClip(c, e) }); })));
  const sNames = S.chan.map((ch, ci) => el('button', { type: 'button', class: 'lname' + (ci === S.sndChan ? ' cur' : ''), text: `Sound ${ci + 1}` + (ch.mute ? ' (muted)' : ''), onclick: () => { S.sndChan = ci; S.tlSel = null; render(); } }));
  let clip = null, clipCh = -1; S.chan.forEach((ch, ci) => ch.clips.forEach(c => { if (c.id === S.tlSel) { clip = c; clipCh = ci; } }));
  const scroll = el('div', { class: 'tscroll', id: 'tscroll', onscroll: e => { S.tlScroll = e.target.scrollLeft; }, onclick: e => { const r = e.currentTarget.getBoundingClientRect(); seekTL((e.clientX - r.left + e.currentTarget.scrollLeft) / TL_PPS); } }, ruler, lanes, sLanes, el('div', { id: 'phead', style: `left:${(S.act.list === 'timeline' ? tlTime() : 0) * TL_PPS}px` }));
  const names = el('div', { class: 'names' }, el('div', { class: 'ruler' }), data.flatMap(d => [el('button', { type: 'button', class: 'lname' + (d.p === me ? ' cur' : ''), text: d.p.rig.name + (d.p.tlHidden ? ' (hidden)' : ''), title: 'Work on ' + d.p.rig.name, onclick: () => { selectChar(d.p); S.tlSel = null; render(); } }), (d.p.bubbles.length || d.p === me) ? el('div', { class: 'lname sub', text: 'says, thinks' }) : null]), sNames);
  const idx = me.timeline.findIndex(it => it.id === S.tlSel), it = me.timeline[idx], mv = d => { const j = idx + d, t = me.timeline; if (j < 0 || j >= t.length) return; const x = t[idx]; t[idx] = t[j]; t[j] = x; tlChanged(); };
  const startOf = i => { for (let k = i; k >= 0; k--) if (me.timeline[k].x !== null && me.timeline[k].x !== undefined) return me.timeline[k].x; return me.tlStart; };
  let editor = el('p', { class: 'mute', text: me.timeline.length ? 'Tap a block to change it. Tap the ruler to move the playhead.' : `${me.rig.name} has nothing on its timeline yet. Add actions from the lists below.` });
  if (it) {
    const out = el('span', { class: 'mute', text: Math.round(startOf(idx) * 100) + '% across' + (it.x === null ? ' (same as before)' : '') });
    editor = [el('h3', { text: `${idx + 1}. ${it.title}` }), el('div', { class: 'row' },
      it.pose ? [el('label', { for: 'tlHold', text: 'Holds for', style: 'margin:0' }), el('select', { id: 'tlHold', style: 'width:auto', onchange: e => { const h = +e.target.value, k = it.json.keyframes; it.json.duration = h; if (k && k.length) k[k.length - 1].t = h; tlChanged(); } }, [0.5, 1, 1.5, 2, 3, 4, 5, 8, 10].map(n => el('option', { value: n, selected: n === it.json.duration, text: n + 's' })))]
        : [el('label', { for: 'tlRep', text: 'Plays', style: 'margin:0' }), el('select', { id: 'tlRep', style: 'width:auto', onchange: e => { it.repeat = +e.target.value; tlChanged(); } }, [1, 2, 3, 4, 6, 8].map(n => el('option', { value: n, selected: n === it.repeat, text: n + '×' })))],
      el('label', { for: 'tlWait', text: 'Waits first', style: 'margin:0' }), el('select', { id: 'tlWait', style: 'width:auto', onchange: e => { it.wait = +e.target.value; tlChanged(); } }, [0, 0.5, 1, 1.5, 2, 3, 4, 5, 8, 10].map(n => el('option', { value: n, selected: n === it.wait, text: n + 's' }))),
      me.group ? [el('label', { for: 'tlFace', text: 'Facing', style: 'margin:0' }), el('select', { id: 'tlFace', style: 'width:auto', onchange: e => { it.face = e.target.value; tlChanged(); } }, [['', 'Same as before']].concat(AS.VIEWS.map(v => { const f = viewFor(me, v[0]); return [v[0], v[1] + (viewsOf(me)[v[0]] ? '' : f.mirror ? ' (mirrored ' + viewName(f.p.view).toLowerCase() + ')' : ' (no view linked)')]; }), [['spin-left', 'Spins once, turning left first'], ['spin-right', 'Spins once, turning right first']]).map(([v, t]) => el('option', { value: v, selected: v === (it.face || ''), text: t })))] : null,
      el('label', { class: 'check', style: 'margin:0' }, el('input', { type: 'checkbox', id: 'tlHid', checked: !!it.hidden, onchange: e => { it.hidden = e.target.checked; tlChanged(); } }),  ' Hidden while this plays'), btn('◀ Earlier', () => mv(-1), { disabled: idx === 0 }), btn('Later ▶', () => mv(1), { disabled: idx === me.timeline.length - 1 }), btn('Remove', () => { me.timeline.splice(idx, 1); S.tlSel = null; tlChanged(); })),
      el('div', { class: 'posrow' }, el('label', { for: 'tlX', text: 'Starts at', style: 'margin:0' }), el('input', { type: 'range', id: 'tlX', min: 0, max: 100, value: Math.round(startOf(idx) * 100), oninput: e => { it.x = +e.target.value / 100; out.textContent = e.target.value + '% across'; seekTL(AS.concat(me.timeline, false, me.tlStart).spans[idx].start); }, onchange: () => { store(); render(); } }), out, it.x !== null ? btn('Same as before', () => { it.x = null; tlChanged(); }) : null),
      el('p', { class: 'mute', text: 'You can also drag the character on the stage to set where this action starts. If the next action starts somewhere else, the character travels there while this one plays.' })];
  }
  if (clip) {
    const s = S.sounds.find(x => x.id === clip.sid), vol = el('span', { class: 'mute', text: Math.round(clip.gain * 100) + '%' }), nudge = d => { clip.start = Math.max(0, Math.round((clip.start + d) * 20) / 20); tlChanged(); };
    editor = [el('h3', { text: `♪ ${s ? s.name : 'Missing sound'}, starts at ${clip.start.toFixed(2)}s on Sound ${clipCh + 1}` }), el('div', { class: 'row' }, btn('◀ 0.1s', () => nudge(-0.1)), btn('0.1s ▶', () => nudge(0.1)), btn('To the playhead', () => { clip.start = Math.round((S.act.list === 'timeline' ? tlTime() : 0) * 20) / 20; tlChanged(); }),
      el('label', { for: 'clipCh', text: 'Channel', style: 'margin:0' }), el('select', { id: 'clipCh', style: 'width:auto', onchange: e => { const to = +e.target.value; S.chan[clipCh].clips.splice(S.chan[clipCh].clips.indexOf(clip), 1); S.chan[to].clips.push(clip); S.sndChan = to; tlChanged(); } }, S.chan.map((c, i) => el('option', { value: i, selected: i === clipCh, text: 'Sound ' + (i + 1) }))),
      btn('Remove', () => { S.chan[clipCh].clips.splice(S.chan[clipCh].clips.indexOf(clip), 1); S.tlSel = null; tlChanged(); })),
      el('div', { class: 'posrow' }, el('label', { for: 'clipVol', text: 'Volume', style: 'margin:0' }), el('input', { type: 'range', id: 'clipVol', min: 0, max: 150, value: Math.round(clip.gain * 100), oninput: e => { clip.gain = +e.target.value / 100; vol.textContent = e.target.value + '%'; }, onchange: () => tlChanged() }), vol),
      el('p', { class: 'mute', text: 'Drag the block left or right to move it in time.' + (s && !s.data ? ' This sound’s file was not kept in the browser, so it is silent. Add the file again or open your profile file.' : '') })];
  }
  const bub = me.bubbles.find(b => b.id === S.tlSel), head = () => Math.round((S.act.list === 'timeline' ? tlTime() : 0) * 20) / 20;
  if (bub) {
    const nudge = d => { bub.start = Math.max(0, Math.round((bub.start + d) * 20) / 20); tlChanged(); seekTL(bub.start + 0.2); render(); };
    editor = [el('h3', { text: `${bub.kind === 'thought' ? 'Thought' : 'Speech'} bubble for ${me.rig.name}, at ${bub.start.toFixed(2)}s` }),
      el('textarea', { id: 'bubText', rows: 2, 'aria-label': 'Bubble text', maxlength: 200, text: bub.text, oninput: e => { bub.text = e.target.value; S.dirty = true; }, onchange: () => { store(); render(); } }),
      el('div', { class: 'row' }, el('select', { id: 'bubKind', 'aria-label': 'Bubble kind', style: 'width:auto', onchange: e => { bub.kind = e.target.value; tlChanged(); } }, [['speech', 'Speech'], ['thought', 'Thought']].map(([v, tx]) => el('option', { value: v, selected: v === bub.kind, text: tx }))),
        el('label', { for: 'bubDur', text: 'Shows for', style: 'margin:0' }), el('select', { id: 'bubDur', style: 'width:auto', onchange: e => { bub.dur = +e.target.value; tlChanged(); } }, [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(n => el('option', { value: n, selected: n === bub.dur, text: n + 's' }))),
        btn('◀ 0.1s', () => nudge(-0.1)), btn('0.1s ▶', () => nudge(0.1)), btn('Remove', () => { me.bubbles.splice(me.bubbles.indexOf(bub), 1); S.tlSel = null; tlChanged(); })),
      el('p', { class: 'mute', text: 'Drag the block left or right to move it in time. The bubble follows the character on stage.' })];
  }
  const addBub = kind => { const b = { id: aid(), kind, text: kind === 'thought' ? 'Hmm…' : 'Hello!', start: head(), dur: 2 }; me.bubbles.push(b); S.tlSel = b.id; tlChanged(); seekTL(b.start + 0.2); render(); const t = $('bubText'); if (t) { t.focus(); t.select(); } };
  const bubbles = el('div', { class: 'row' }, btn('Add speech bubble', () => addBub('speech')), btn('Add thought bubble', () => addBub('thought')), el('span', { class: 'mute', text: `for ${me.rig.name}, at the playhead` }));
  const cch = S.chan[S.sndChan] || S.chan[0], sounds = [el('h2', { text: 'Sounds' }), el('p', { class: 'mute', text: `New sounds go on Sound ${S.sndChan + 1} at the playhead. Tap a channel name to pick another. Channels play together.` }),
    el('label', { for: 'sndFile', text: 'Add a sound file' }), el('input', { type: 'file', id: 'sndFile', accept: 'audio/*,.mp3,.wav,.m4a,.ogg', onchange: e => addSound(e.target.files[0]) }),
    el('div', { class: 'row' }, btn(cch.mute ? `Unmute Sound ${S.sndChan + 1}` : `Mute Sound ${S.sndChan + 1}`, () => { cch.mute = !cch.mute; tlChanged(); }), btn('Add a channel', () => { S.chan.push({ mute: false, clips: [] }); S.sndChan = S.chan.length - 1; tlChanged(); }, { disabled: S.chan.length >= 8 }), btn(`Remove Sound ${S.sndChan + 1}`, () => { S.chan.splice(S.sndChan, 1); S.sndChan = Math.max(0, S.sndChan - 1); S.tlSel = null; tlChanged(); }, { disabled: S.chan.length <= 2 })),
    S.sounds.map(s => el('div', { class: 'arow' }, el('span', { class: 'grow' }, s.name + ' ', el('span', { class: 'mute', text: s.dur.toFixed(1) + 's' + (s.data ? '' : ', file not kept') })), btn('Add at the playhead', () => { primeAudio(); placeSound(s); }), btn('Delete', () => { S.sounds.splice(S.sounds.indexOf(s), 1); for (const c of S.chan) c.clips = c.clips.filter(k => k.sid !== s.id); tlChanged(); })))];
  const play = (kind, a2) => { S.act = { list: kind, id: a2.id }; useAnim(a2.json); render(); };
  const lib = (title, list, kind, empty) => [el('h3', { text: title }), list.length ? list.map(a2 => el('div', { class: 'arow' }, el('span', { class: 'grow', text: a2.title + (kind === 'session' && isSaved(a2) ? ' (saved)' : '') }), btn('Play', () => play(kind, a2)), btn('Add to timeline', () => addTL(a2.json, a2.title)),
    kind === 'session' && !isSaved(a2) ? btn('Save', () => { S.act = { list: 'session', id: a2.id }; useAnim(a2.json); saveAction(); }) : null,
    kind !== 'builtin' ? btn('Delete', () => { const L = kind === 'session' ? S.session : S.actions; L.splice(L.indexOf(a2), 1); if (S.act.id === a2.id) S.act = { list: 'builtin', id: null }; store(); render(); }) : null)) : el('p', { class: 'mute', text: empty })];
  return [el('h2', { text: 'Timeline' }), el('p', { class: 'mute', text: 'One track per character with its speech and thought bubbles under it, then the sound channels. Everything plays together.' }),
    el('div', { class: 'tl' }, names, scroll),
    el('div', { class: 'row' }, btn('Play timeline', playTL, { class: 'primary', disabled: !hasTL() }), el('label', { class: 'check', style: 'margin:0' }, el('input', { type: 'checkbox', id: 'tlLoop', checked: S.tlLoop, onchange: e => { S.tlLoop = e.target.checked; tlChanged(); } }), ' Loop'), btn('Clear ' + me.rig.name, () => { me.timeline = []; S.tlSel = null; tlChanged(); }, { disabled: !me.timeline.length }), el('span', { class: 'mute', text: hasTL() ? `${total.toFixed(1)}s` : '' })),
    (() => { const off = S.profiles.filter(p => !onTimeline(p)), pick = el('select', { id: 'tlAdd', 'aria-label': 'Character to add', style: 'width:auto;max-width:60%' }, off.map(p => el('option', { value: p.id, text: p.rig.name })));
      return [el('h3', { text: 'Characters on the timeline' }), el('div', { class: 'row' }, off.length ? [pick, btn('Add to the timeline', () => { const p = S.profiles.find(q => q.id === pick.value); if (!p) return; joinTL(p); selectChar(p); S.tlSel = null; tlChanged(); if (S.act.list !== 'timeline') seekTL(0); render(); })] : el('span', { class: 'mute', text: 'Every character is on the timeline.' })),
        el('div', { class: 'row' }, onTimeline(me) ? btn(me.tlHidden ? `Show ${me.rig.name}` : `Hide ${me.rig.name}`, () => { me.tlHidden = !me.tlHidden; tlChanged(); }, { 'aria-pressed': String(!!me.tlHidden) }) : btn(`Add ${me.rig.name} to the timeline`, () => { joinTL(me); tlChanged(); if (S.act.list !== 'timeline') seekTL(0); render(); }),
          onTimeline(me) ? btn(`Take ${me.rig.name} off, with its steps and bubbles`, () => { me.onTL = false; me.tlHidden = false; me.timeline = []; me.bubbles = []; S.tlSel = null; tlChanged(); }) : null),
        el('p', { class: 'mute', text: 'A character on the timeline stands on stage even with no actions. Hide a whole character here, or tick Hidden on a single step to hide it only while that step plays.' })]; })(),
    editor, bubbles, sounds,
    el('h2', { text: `Add to ${me.rig.name}’s timeline` }),
    lib('Made this session', S.session, 'session', 'Actions the Director writes, you change, or you build from key poses appear here and stay until you close this page.'),
    [el('h3', { text: 'Saved poses' }), S.poses.length ? S.poses.map(z => el('div', { class: 'arow' }, el('span', { class: 'grow', text: z.name }), btn('Add to timeline', () => addTL(poseJSON(z, 2), z.name, { pose: true })))) : el('p', { class: 'mute', text: 'No saved poses yet. Stand a character the way you want in the Poses tab and press Save pose.' })],
    lib('Saved actions', S.actions, 'saved', 'Nothing saved yet. Use Save action in the Direct tab, or Save as action in the Poses tab.'),
    lib('Built-in', Object.keys(AS.TPL).map(k => ({ id: k, title: AS.TPL[k].title, json: AS.template(k) })), 'builtin', '')];
}
function panelPose() {
  const p = cur(), rig = p.rig, kf = p.kf, K = kf.keys, src = (S.animOn && lastSol && !S.cast) ? lastSol.pose : p.pose, pl = p.place || (p.place = { x: 0.5, lift: 0 }), sel = K[kf.sel];
  const times = []; let t = 0; K.forEach((k, i) => { if (i) t += k.gap; times.push(t); }); const total = Math.max(t, 0.001);
  const track = el('div', { class: 'ktrack' }, K.map((k, i) => el('button', { type: 'button', class: 'kdot' + (i === kf.sel ? ' sel' : ''), style: `left:calc(${K.length > 1 ? times[i] / total * 100 : 0}% - 15px)`, text: String(i + 1), title: `Key pose ${i + 1} at ${times[i].toFixed(2)}s`, onclick: () => { kf.sel = i; loadKey(p, k); render(); } })));
  const add = () => { manualPose(); const k = Object.assign({ id: aid(), gap: 1, ease: 'inOut' }, grabKey(p)); K.splice(kf.sel + 1 > 0 ? kf.sel + 1 : K.length, 0, k); kf.sel = K.indexOf(k); store(); render(); };
  const preview = () => { S.act = { list: 'kf', id: null }; useAnim(kfJSON(p)); render(); };
  const saveKf = () => { const json = kfJSON(p), a2 = newSession(json, kf.name); S.act = { list: 'session', id: a2.id }; useAnim(json); saveAction(); };
  const rows = rig.order.map(q => { const out = el('output', { text: Math.round(src[q.id] || 0) + '°' }), id = 'sl_' + q.id; return el('div', { class: 'slider' }, el('label', { for: id, text: rig.chanOf[q.id], style: 'margin:0' }), el('input', { type: 'range', id, min: Math.round(q.range[0]), max: Math.round(q.range[1]), value: Math.round(src[q.id] || 0), oninput: e => { manualPose(); p.pose[q.id] = +e.target.value; out.textContent = e.target.value + '°'; S.dirty = true; }, onchange: store }), out); });
  const place = (id, label, key, max, unit) => { const out = el('output', { text: Math.round((pl[key] === undefined ? 0.5 : pl[key]) * 100) + unit }); return el('div', { class: 'slider' }, el('label', { for: id, text: label, style: 'margin:0' }), el('input', { type: 'range', id, min: 0, max, value: Math.round((pl[key] === undefined ? 0.5 : pl[key]) * 100), oninput: e => { manualPose(); pl[key] = +e.target.value / 100; out.textContent = e.target.value + unit; S.dirty = true; }, onchange: store }), out); };
  const pn = el('input', { type: 'text', id: 'poseName', 'aria-label': 'Pose name', placeholder: 'Name this pose, for example Arms crossed', value: S.poseName, oninput: e => { S.poseName = e.target.value; } });
  const poseRow = z => el('div', { class: 'arow' }, el('span', { class: 'grow', text: z.name }), btn('Use', () => applyPose(z)), btn('Add to timeline', () => addTL(poseJSON(z, 2), z.name, { pose: true })), btn('Delete', () => { S.poses.splice(S.poses.indexOf(z), 1); store(); render(); }));
  return [el('h2', { text: 'Save this pose' }), el('p', { class: 'mute', text: 'Stand ' + rig.name + ' the way you want: drag limbs on the stage, or use the sliders further down. Then save it. A saved pose is kept with your profile, works on any character, and can go on the timeline as a held stance.' }),
    el('div', { class: 'row' }, el('div', { class: 'grow' }, pn)), el('div', { class: 'row' }, btn('Save pose', () => savePose(false), { class: 'primary' }), btn('Save and add to ' + rig.name + '’s timeline', () => savePose(true))),
    S.poses.length ? [el('h3', { text: 'Saved poses' }), S.poses.map(poseRow)] : el('p', { class: 'mute', text: 'No saved poses yet.' }),
    el('h2', { text: 'Pose to pose' }), el('p', { class: 'mute', text: 'For movement: add the current stance as a key pose, change the stance, add another, and the app tweens between them. Save the result as an action.' }),
    K.length ? [track, el('p', { class: 'mute', text: K.map((k, i) => `${i + 1} at ${times[i].toFixed(1)}s`).join(', ') })] : el('p', { class: 'mute', text: 'No key poses yet.' }),
    el('div', { class: 'row' }, btn(K.length ? 'Add key pose' : 'Add first key pose', add, { class: 'primary' }), sel ? btn('Update pose ' + (kf.sel + 1), () => { manualPose(); Object.assign(sel, grabKey(p)); store(); toast('Key pose ' + (kf.sel + 1) + ' now holds this pose.'); render(); }) : null, sel ? btn('Delete pose ' + (kf.sel + 1), () => { K.splice(kf.sel, 1); kf.sel = Math.min(kf.sel, K.length - 1); store(); render(); }) : null),
    sel && kf.sel > 0 ? el('div', { class: 'row' }, el('label', { for: 'kfGap', text: `Seconds after pose ${kf.sel}`, style: 'margin:0' }), el('select', { id: 'kfGap', style: 'width:auto', onchange: e => { sel.gap = +e.target.value; store(); render(); } }, [0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 5].map(n => el('option', { value: n, selected: n === sel.gap, text: n + 's' }))),
      el('label', { for: 'kfEase', text: 'Move in', style: 'margin:0' }), el('select', { id: 'kfEase', style: 'width:auto', onchange: e => { sel.ease = e.target.value; store(); } }, [['inOut', 'Smooth'], ['linear', 'Even'], ['in', 'Slow start'], ['out', 'Slow stop'], ['step', 'Hold, then snap']].map(([v, tx]) => el('option', { value: v, selected: v === sel.ease, text: tx })))) : null,
    el('div', { class: 'row' }, el('div', { class: 'grow' }, el('input', { type: 'text', id: 'kfName', 'aria-label': 'Action name', value: kf.name, onchange: e => { kf.name = e.target.value.trim().slice(0, 60) || 'My action'; store(); } })), el('label', { class: 'check', style: 'margin:0' }, el('input', { type: 'checkbox', id: 'kfLoop', checked: kf.loop, onchange: e => { kf.loop = e.target.checked; store(); } }), ' Loop')),
    el('div', { class: 'row' }, btn('Play the tween', preview, { disabled: K.length < 2 }), btn('Save as action', saveKf, { class: 'primary', disabled: K.length < 2 }), btn('Clear poses', () => { kf.keys = []; kf.sel = -1; store(); render(); }, { disabled: !K.length })),
    el('h2', { text: 'Adjust the pose' }), place('plX', 'across the stage', 'x', 100, '%'), place('plLift', 'off the floor', 'lift', 35, '%'), rows,
    el('div', { class: 'row' }, btn('Back to the drawn pose', () => { p.pose = {}; p.place = { x: 0.5, lift: 0 }; S.animOn = false; S.playing = false; S.dirty = true; syncTransport(); store(); render(); }))];
}
function panelScene() {
  return [el('h2', { text: 'Format' }), el('div', { class: 'row' }, Object.keys(FORMATS).map(f => btn(f, () => { S.format = f; resize(); store(); render(); }, { 'aria-pressed': String(f === S.format) }))),
    el('h2', { text: 'Background' }), el('div', { class: 'row' }, S.scenes.map((s, i) => btn(s.name, () => { S.scene = cur().scene = i; S.dirty = true; store(); render(); }, { 'aria-pressed': String(i === S.scene) }))),
    el('h2', { text: 'Paint a background with Spicy' }),
    el('label', { for: 'bgDesc', text: 'What should the background show?' }), el('input', { type: 'text', id: 'bgDesc', value: S.bg.desc, placeholder: 'a pine forest clearing at sunset', oninput: e => { S.bg.desc = e.target.value; } }),
    el('label', { for: 'bgStyle', text: 'Which style?' }), el('select', { id: 'bgStyle', onchange: e => { S.bg.style = e.target.value; } }, AS.STYLES.map(x => el('option', { value: x[0], selected: x[0] === S.bg.style, text: x[1] }))),
    el('div', { class: 'row' }, btn('Paint with Spicy', paintBackground, { class: 'primary', disabled: S.busy }), el('span', { class: 'mute', text: `Painted to fit the ${S.format} format picked above (${(SPICY_SIZE[S.format] || [])[0]} by ${(SPICY_SIZE[S.format] || [])[1]}). Uses the Hugging Face token from the Cast tab, if you set one.` })),
    S.bg.status ? el('div', { class: 'note ' + (S.bg.bad ? 'warn' : S.busy ? 'fix' : 'ok'), text: S.bg.status }) : null,
    el('p', { class: 'mute', text: 'Painted and imported backgrounds stay in the list above until you remove them, and are saved with your profile.' }),
    el('label', { for: 'bgFile', text: 'Import a picture as the background' }), el('input', { type: 'file', id: 'bgFile', accept: 'image/*', onchange: e => importBackground(e.target.files[0]) }),
    S.scene >= AS.SCENES.length ? el('div', { class: 'row' }, btn('Remove "' + S.scenes[S.scene].name + '"', () => removeScene(S.scene))) : null,
    el('div', { class: 'row' }, btn('Write ' + curRig().name + '’s world', writeScene, { class: 'ai', disabled: S.busy }), el('span', { class: 'mute', text: 'Painted once as shapes, so it fills all four formats.' }))];
}
function panelRig() {
  const rig = curRig(), s = rig.byId[S.sel];
  const sel = el('select', { id: 'piece', 'aria-label': 'Piece', style: 'width:auto', onchange: e => { S.sel = e.target.value || null; S.selPt = -1; S.dirty = true; render(); } }, el('option', { value: '', text: 'Tap a piece…' }), rig.order.map(p => el('option', { value: p.id, selected: p.id === S.sel, text: `${p.id} (${p.role}${p.parent ? ' ' + p.side : ''})` })));
  const roleSel = s && s.parent ? el('select', { id: 'role', 'aria-label': 'Role', style: 'width:auto', onchange: e => { s.role = e.target.value; s.range = null; S.rigNotes = AS.validateRig(rig); recheck(); store(); render(); } }, AS.ROLES.filter(r => r !== 'waist').map(r => el('option', { value: r, selected: r === s.role, text: r }))) : null;
  const below = s && s.parent ? AS.descendants(rig, s) : [];
  const parentSel = s && s.parent ? el('select', { id: 'hangs', 'aria-label': 'Hangs from', style: 'width:auto', onchange: e => { const to = e.target.value, was = s.parent; pushUndo(); if (!AS.reparentPiece(rig, s, to)) { cur()._undo.pop(); render(); return; } S.rigNotes = AS.validateRig(rig); buildSprites(rig); recheck(); S.rigNotes.unshift({ lvl: 'fix', msg: `${s.id} now hangs from ${to} (was ${was}) and is ${s.role} ${s.side}. Press Snap to its target in Move targets to seat it. Undo takes it back.` }); S.dirty = true; store(); render(); } }, rig.order.filter(p => !below.includes(p)).map(p => el('option', { value: p.id, selected: p.id === s.parent, text: 'Hangs from ' + p.id }))) : null;
  const nameIn = s ? el('input', { type: 'text', id: 'pname', value: s.id, 'aria-label': 'Piece name', title: 'Rename this piece', maxlength: 30, style: 'width:9em', onchange: e => renameSel(e.target.value), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); } }) : null;
  const pieceFile = el('input', { type: 'file', id: 'pieceFile', accept: 'image/*', hidden: true, 'aria-label': 'Picture of one piece to add', onchange: e => addPieceFromPicture(e.target.files[0]) });
  const canSize = s && !(s.shapes || []).length && (rig.img || typeof s.tx === 'number');
  const layerSel = s && rig.sheet ? el('select', { id: 'layer', 'aria-label': 'Layer', style: 'width:auto', onchange: e => { let d = 0, q = s; while (q.parent && rig.byId[q.parent] && d < 20) { q = rig.byId[q.parent]; d++; } s.layer = +e.target.value; s.z = s.layer - d * 0.001; AS.prepRig(rig); S.dirty = true; store(); render(); } }, [[1, 'Layer 1 (back)'], [2, 'Layer 2'], [3, 'Layer 3'], [4, 'Layer 4'], [5, 'Layer 5'], [6, 'Layer 6 (front)']].map(([v, t]) => el('option', { value: v, selected: v === s.layer, text: t }))) : null;
  const mv = S.rigTool === 'move', tool = (k, label) => btn(label, () => { S.rigTool = k; S.selPt = -1; S.dirty = true; render(); }, { 'aria-pressed': String(S.rigTool === k) });
  const ask1 = el('input', { type: 'text', id: 'rigSay', placeholder: 'The arms are too far from the body. Pull everything together.', 'aria-label': 'Tell Claude what to change in this rig', onkeydown: e => { if (e.key === 'Enter') editRig(ask1.value); } });
  return [el('div', { class: 'row' }, el('h2', { text: 'Rig', style: 'margin:8px 8px 8px 0' }), sel, nameIn, roleSel, parentSel, layerSel, btn('Done', () => setTab('direct'), { class: 'primary' })),
    el('div', { class: 'row' }, tool('outline', 'Edit outlines'), tool('move', 'Move pieces'), tool('joint', 'Move joints'), tool('target', 'Move targets'), btn('Pull pieces together', pullTogether), btn('Undo', undoRig, { disabled: !(cur()._undo && cur()._undo.length) }),
      mv ? [btn('Duplicate', dupPiece, { disabled: !s || s === rig.root }), btn('Flip', () => flipPiece(false), { disabled: !s }), btn('Mirror to the other side', () => flipPiece(true), { disabled: !s || s === rig.root }), btn('Smaller', () => sizePiece(1 / 1.1), { disabled: !canSize }), btn('Bigger', () => sizePiece(1.1), { disabled: !canSize }), btn('Delete piece', deletePiece, { disabled: !s || s === rig.root })] : (S.rigTool === 'joint' || S.rigTool === 'target') ? btn(s && s.parent ? `Snap ${s.id} to its target` : 'Snap to its target', () => { const q = rig.byId[S.sel]; if (!q || !q.parent) return; convertToSheet(rig); pushUndo(); AS.attachPiece(rig, rig.byId[S.sel]); rigChanged(`${q.id} moved onto its target, with everything attached to it.`); }, { disabled: !s || !s.parent }) : btn('Delete point', deletePoint, { disabled: !(s && S.selPt >= 0 && s.outline.length > 3) })),
    el('p', { class: 'mute', text: S.rigTool === 'target' ? 'Each diamond is a target: the spot on the parent piece that a piece snaps to. Drag a diamond to where the piece should join. Then press Snap, drag the piece near its diamond in Move pieces, or use Pull pieces together.' : S.rigTool === 'joint' ? 'Drag a round joint marker to the spot on the piece it should turn around. The piece itself stays put. Dots mark the ends of the piece and of the piece it hangs from; drop near one to snap. The small diamonds show where each piece will snap to.' : mv ? 'Drag a piece to move it with everything attached to it. Dots show joint points; drop near one and the piece snaps there and its joint is set. Duplicate copies the selected piece and what hangs from it. Flip turns it left to right where it stands. Mirror to the other side moves it across the body and makes it the opposite-side piece. Smaller and Bigger resize a picture piece around its joint.' : 'Squares move the outline, + adds a point, the round target is the pivot. Drag empty space to pan; pinch, wheel or +/− to zoom from 20% to 1200%.' }),
    el('div', { class: 'row' }, el('div', { class: 'grow' }, ask1), btn('Change rig', () => editRig(ask1.value), { class: 'ai', disabled: S.busy })),
    el('div', { class: 'row' }, btn('Add a piece from a picture', () => pieceFile.click(), { disabled: S.busy }), pieceFile, btn('Validate', () => { S.rigNotes = AS.validateRig(rig); buildSprites(rig); recheck(); S.dirty = true; store(); render(); }), btn('Check cuts', async () => { if (S.busy) return; S.busy = true; render(); try { toast(await selfCheck()); } catch (e) { toast(explain(e)); } S.busy = false; store(); render(); }, { class: 'ai', disabled: S.busy }), s && s.clip && !rig.img ? btn('Remove cut on ' + s.id, () => { s.clip = false; if (!rig.sheet) s.outline = null; s.manual = false; AS.prepRig(rig); S.dirty = true; store(); render(); }) : null),
    (S.rigNotes || []).map(n => el('div', { class: 'note ' + n.lvl, text: n.msg })),
    el('details', {}, el('summary', { text: 'Rig spec the Director reads' }), el('pre', { text: AS.rigSpec(rig) }), btn('Copy rig spec', () => copy(AS.rigSpec(rig))))];
}
function panelFile() {
  const no = ['Painting from OpenAI images or Spicy, and the Anthropic API or OpenAI as the language model: a claude.ai page cannot call other hosts. Here Claude designs each character and the app paints it as layered shapes.', 'Installing as an app and opening offline: service workers are blocked on this page.', 'Syncing between devices. Move a profile with Save profile and Open a file.', 'Mirrored-texture gap filling. Holes under lifted limbs on imported pictures are filled with the parent piece\u2019s average colour.'];
  const unsaved = S.session.filter(a => !isSaved(a)).length, nAct = S.actions.length + unsaved;
  const refs = S.sheets.map(x => [x, S.sheets]).concat(S.refs.map(x => [x, S.refs])), refMB = refs.reduce((n, [x]) => n + x.data.length * 0.75, 0) / 1048576, refSize = refMB >= 0.1 ? refMB.toFixed(1) + ' MB' : Math.max(1, Math.round(refMB * 1024)) + ' KB';
  const refRow = ([x, list]) => el('div', { class: 'arow' }, el('img', { src: x.data, alt: '', style: 'width:44px;height:60px;object-fit:cover;border:1px solid var(--line);border-radius:4px' }), el('span', { class: 'grow', text: `${x.kind || 'Parts sheet'}: ${x.name}` + (x.t && !isNaN(new Date(x.t)) ? ' \u00b7 ' + new Date(x.t).toLocaleString() : '') }), btn('Save picture', () => saveOut(slug(x.name) + '.' + ((/^data:image\/(\w+)/.exec(x.data) || [])[1] || 'png').replace('jpeg', 'jpg'), dataBlob(x.data))), x.prompt ? btn('Copy prompt', () => copy(x.prompt)) : null, btn('Delete', () => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); store(); render(); }));
  return [el('h2', { text: 'Profile' }), el('p', { class: 'mute', text: `One file with everything: ${S.profiles.length} characters, ${nAct} action${nAct === 1 ? '' : 's'}${unsaved ? ` (${unsaved} from this session not yet saved, included anyway)` : ''}, each character\u2019s timeline (${nSteps()} step${nSteps() === 1 ? '' : 's'} in all) and key poses, your backgrounds, and the activity log.` }),
    el('label', { for: 'profName', text: 'Profile name' }), el('input', { type: 'text', id: 'profName', value: S.profileName, onchange: e => { S.profileName = e.target.value.trim().slice(0, 40) || 'My profile'; store(); } }),
    el('div', { class: 'row' }, btn('Save profile', () => saveOut(profFile(), fileJSON()), { class: 'primary' }), btn('Save as\u2026', saveAs), btn('New profile', newProfile), btn('Copy profile text', () => copy(fileJSON()))),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'keepRefs', 'aria-label': 'Keep reference material in the saved file', checked: S.keepRefs, onchange: e => { S.keepRefs = e.target.checked; render(); } }), ` Keep reference material in the saved file (${refs.length} picture${refs.length === 1 ? '' : 's'}${refs.length ? ', about ' + refSize : ''})`),
    el('p', { class: 'mute', text: (S.keepRefs ? 'The saved file will include the pictures Spicy sent back.' : 'The saved file will leave out the pictures Spicy sent back, which keeps it small. They stay here in this browser until you delete them or start a new profile.') + ' The prompts are always in the log. This applies to Save profile, Save as and Copy profile text.' }),
    el('p', { class: 'mute', text: 'Save as makes a copy under a new name and keeps you working in the copy. New profile clears everything and asks whether to save first.' }),
    el('h2', { text: 'Reference material' }), el('p', { class: 'mute', text: refs.length ? 'Every picture Spicy sent back, newest first, with the prompt that made it. The newest 12 parts sheets and 12 backgrounds are kept.' : 'Pictures Spicy sends back are kept here with the prompt that made them, so you can check what came in.' }), refs.map(refRow),
    el('h2', { text: 'Activity log' }), el('p', { class: 'mute', text: `${(S.log || []).length} entr${(S.log || []).length === 1 ? 'y' : 'ies'}: what you asked the app to do: buttons pressed, settings changed, files chosen, pieces dragged and what you told the Director, plus every prompt the app writes for an image model and a note for each picture Spicy sends back. Other replies from the app are not logged. It is saved inside the profile file, and the newest ${LOG_MAX} are kept.` }),
    el('details', {}, el('summary', { text: 'Show the newest 200' }), el('pre', { class: 'wrap', style: 'max-height:260px;overflow:auto', text: logText(200) || 'Nothing logged yet.' })),
    el('div', { class: 'row' }, btn('Copy log', () => copy(logText())), btn('Save log as text', () => saveOut(slug(S.profileName) + '.log.txt', new Blob([logText()], { type: 'text/plain' }))), btn('Clear log', async () => { const r = await choose('Clear the log', 'This removes every log entry from this profile. It cannot be undone.', [['Clear the log', 'clear', 'primary'], ['Cancel', null]]); if (!r) return; S.log = []; logIt('Log cleared.'); store(); render(); })),
    el('h2', { text: 'Characters' }), el('div', { class: 'row' }, btn('Save ' + curRig().name, () => saveOut(slug(curRig().name) + '.character.animstudio.json', fileJSON(cur())), { class: 'primary' })),
    el('p', { class: 'mute', text: 'A character file holds one character: its rig, pictures, pose and background. Pick another character in the Cast tab to save that one.' }),
    el('h2', { text: 'Open a file' }), el('input', { type: 'file', id: 'restore', accept: '.json,application/json', 'aria-label': 'Profile or character file', onchange: e => e.target.files[0] && loadFile(e.target.files[0]) }),
    el('p', { class: 'mute', text: 'A profile file replaces everything here. A character file is added to the cast.' }),
    el('h2', { text: 'Video' }), el('div', { class: 'row' }, btn(S.recording ? 'Recording\u2026' : 'Record what is playing', record, { disabled: !!S.recording })),
    el('p', { class: 'mute', text: S.storeNote || 'Characters, saved actions and the timeline are also kept in this browser as you work. No keys are stored.' }),
    el('div', { class: 'row' }, btn('Reset to the built-in cast', async () => { await freshCast(); S.sel = null; recheck(); store(); resize(); render(); })),
    el('h2', { text: 'Not in this build' }), no.map(t => el('div', { class: 'note warn', text: t })), el('p', { class: 'mute', text: 'Animation Studio ' + VERSION })];
}
function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Copied.'), () => toast('Copying is blocked in this view.')); }
function render() {
  const rig = curRig(), t = AS.tiers(rig); $('charName').textContent = rig.name; $('tierPill').textContent = tierText(rig); $('tierPill').className = 'pill t' + t.overall;
  const tabs = $('tabs'); tabs.replaceChildren(...TABS.map(([k, label]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === S.tab), text: label, onclick: () => setTab(k) })));
  const keep = document.activeElement && document.activeElement.id, val = keep && $(keep) && $(keep).value, sc = $('panel').scrollTop;
  $('panel').replaceChildren(...[({ cast: panelCast, direct: panelDirect, timeline: panelTimeline, pose: panelPose, scene: panelScene, rig: panelRig, file: panelFile })[S.tab]()].flat(Infinity).filter(Boolean));
  $('panel').scrollTop = sc; if ($('tscroll')) $('tscroll').scrollLeft = S.tlScroll; if (keep && $(keep) && (keep === 'say' || keep === 'desc' || keep === 'sheetDesc' || keep === 'rigSay' || keep === 'kfName' || keep === 'bubText' || keep === 'bgDesc' || keep === 'poseName') && !$(keep).disabled) { $(keep).value = val || ''; $(keep).focus(); }
}
function setTab(k) { const was = S.tab; S.tab = k; document.body.classList.toggle('rig', k === 'rig'); if (k === 'rig') { S.playing = false; syncTransport(); if (!S.rigNotes) S.rigNotes = AS.validateRig(curRig()); } if (k === 'pose' && S.animOn) { S.playing = false; syncTransport(); } if (k === 'timeline' && hasTL() && S.act.list !== 'timeline') seekTL(0); render(); $('panel').scrollTop = 0; if ((was === 'rig') !== (k === 'rig')) requestAnimationFrame(resize); S.dirty = true; }

/* ---------- pointer: posing on stage, editing in the rig view ---------- */
const pts = new Map(); let pinch = null;
const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
const grid = p => [AS.clamp(Math.round((p[0] - lastXf.X) / lastXf.sx), 0, 1000), AS.clamp(Math.round((p[1] - lastXf.Y) / lastXf.sy), 0, 1000)];
const near = (a, b, r) => Math.hypot(a[0] - b[0], a[1] - b[1]) < r;
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function markEdit(p) { if (drag && !drag.undo) { drag.undo = true; pushUndo(); } p.manual = true; if (!curRig().img) p.clip = true; drag.edited = true; }
function zoom(f, at) { const z0 = S.view.z, z = AS.clamp(z0 * f, 0.2, 12), c = at || [cv.width / 2, cv.height / 2], k = z / z0, cx = cv.width / 2 + S.view.x, cy = cv.height / 2 + S.view.y; S.view.x += (c[0] - cx) * (1 - k); S.view.y += (c[1] - cy) * (1 - k); S.view.z = z; S.dirty = true; }
function deletePoint() { const s = curRig().byId[S.sel]; if (!s || S.selPt < 0 || s.outline.length <= 3) return; s.outline.splice(S.selPt, 1); S.selPt = -1; s.manual = true; if (!curRig().img) s.clip = true; AS.prepRig(curRig()); buildSprites(curRig()); S.dirty = true; store(); render(); }
function down(p) {
  const rig = curRig(), R = 20 * dpr;
  if (S.tab === 'rig' && S.rigTool === 'target') {
    const P = q => scr(lastXf, q); let bt = null, td = 40 * dpr; for (const q of rig.pieces) { if (!q.parent) continue; const c = P(AS.targetOf(rig, q)), d = Math.hypot(c[0] - p[0], c[1] - p[1]) * (q.id === S.sel ? 0.6 : 1); if (d < td) { td = d; bt = q; } }
    if (bt) { S.sel = bt.id; S.selPt = -1; pushUndo(); bt.target = AS.targetOf(rig, bt).slice(); drag = { k: 'target', q: bt, undo: true }; render(); return; }
    const g = [(p[0] - lastXf.X) / lastXf.sx, (p[1] - lastXf.Y) / lastXf.sy], hit = rig.zorder.slice().reverse().find(q => inPoly(g, q.outline)); if (hit && hit.id !== S.sel) { S.sel = hit.id; S.selPt = -1; render(); }
    drag = { k: 'pan', p, v: Object.assign({}, S.view) }; return;
  }
  if (S.tab === 'rig' && S.rigTool === 'joint') {
    const P = q => scr(lastXf, q); let best = null, bd = 34 * dpr;
    for (const q of rig.pieces) { const c = P(q.pivot), d = Math.hypot(c[0] - p[0], c[1] - p[1]) * (q.id === S.sel ? 0.6 : 1); if (d < bd) { bd = d; best = q; } }
    if (best) { S.sel = best.id; S.selPt = -1; pushUndo(); const e = AS.pieceEnds(best), par = best.parent && rig.byId[best.parent], t = [e.a, e.b]; if (par) { const pe = AS.pieceEnds(par); t.push(pe.a, pe.b); } drag = { k: 'pivot', targets: t, snap: null, undo: true }; render(); return; }
    const g = [(p[0] - lastXf.X) / lastXf.sx, (p[1] - lastXf.Y) / lastXf.sy], hit = rig.zorder.slice().reverse().find(q => inPoly(g, q.outline)); if (hit && hit.id !== S.sel) { S.sel = hit.id; S.selPt = -1; render(); }
    drag = { k: 'pan', p, v: Object.assign({}, S.view) }; return;
  }
  if (S.tab === 'rig' && S.rigTool === 'move') {
    const g = [(p[0] - lastXf.X) / lastXf.sx, (p[1] - lastXf.Y) / lastXf.sy], hit = rig.zorder.slice().reverse().find(q => inPoly(g, q.outline));
    if (!hit) { drag = { k: 'pan', p, v: Object.assign({}, S.view) }; return; }
    convertToSheet(rig); pushUndo(); const piece = rig.byId[hit.id]; S.sel = piece.id; S.selPt = -1;
    const b = AS.bbox(piece.hull), pv = piece.pivot, inside = pv[0] > b.x0 - 12 && pv[0] < b.x1 + 12 && pv[1] > b.y0 - 12 && pv[1] < b.y1 + 12;
    drag = { k: 'piece', q: piece, g0: g, done: [0, 0], anchor: inside ? pv.slice() : AS.pieceEnds(piece).a, targets: AS.snapTargets(rig, piece), snap: null }; render(); return;
  }
  if (S.tab === 'rig') {
    const s = rig.byId[S.sel], P = q => scr(lastXf, q);
    if (s) { const o = s.outline; for (let i = 0; i < o.length; i++) if (near(P(o[i]), p, R)) { S.selPt = i; drag = { k: 'pt', i }; render(); return; }
      for (let i = 0; i < o.length; i++) { const a = P(o[i]), b = P(o[(i + 1) % o.length]); if (near([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p, R * 0.8) && o.length < 40) { o.splice(i + 1, 0, grid(p)); S.selPt = i + 1; drag = { k: 'pt', i: i + 1 }; markEdit(s); render(); return; } } }
    for (const q of rig.zorder.slice().reverse()) if (near(P(q.pivot), p, R)) { S.sel = q.id; S.selPt = -1; pushUndo(); drag = { k: 'pivot', undo: true }; render(); return; }
    const g = [(p[0] - lastXf.X) / lastXf.sx, (p[1] - lastXf.Y) / lastXf.sy], hit = rig.zorder.slice().reverse().find(q => inPoly(g, q.outline));
    if (hit && hit.id !== S.sel) { S.sel = hit.id; S.selPt = -1; render(); }
    drag = { k: 'pan', p, v: Object.assign({}, S.view) }; return;
  }
  if (S.cast && S.cast.length && S.animOn && S.act.list === 'timeline') {
    let hit = null, hd = 1e9; for (const x of S.cast) { if (x.sx === null || x.sx === undefined) continue; const d = Math.abs(x.sx - p[0]); if (d < Math.max(40 * dpr, x.half || 0) && d < hd) { hd = d; hit = x; } } if (!hit) return;
    selectChar(hit.p); const tt = tlTime(), sp = hit.json.spans; let i = 0; for (let k = 0; k < sp.length; k++) if (sp[k].start <= tt + 0.13) i = k;
    if (!sp.length) { S.playing = false; syncTransport(); drag = { k: 'tlstart', p: hit.p, x0: hit.p.tlStart, px: p[0] }; if (S.tab === 'timeline') render(); return; }
    const it = hit.p.timeline[i]; S.tlSel = it.id; S.playing = false; syncTransport(); drag = { k: 'tlx', it, i, p: hit.p, x0: sp[i].x, px: p[0], moved: false }; if (S.tab === 'timeline') render(); return;
  }
  if (!lastSol) return; let best = null, bd = 90 * dpr;
  for (const q of rig.pieces) { const c = scr(lastXf, AS.apply(lastSol.M[q.id], AS.centroid(q.hull))), d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bd) { bd = d; best = q; } }
  if (!best) return; const prof = cur(); if (S.animOn) { prof.pose = Object.assign({}, lastSol.pose); S.animOn = false; S.playing = false; syncTransport(); }
  const pv = scr(lastXf, AS.apply(lastSol.M[best.id], best.pivot)); drag = { k: 'pose', q: best, pv, a0: Math.atan2(p[1] - pv[1], p[0] - pv[0]), v0: prof.pose[best.id] || 0, flip: lastXf.sx < 0 ? -1 : 1 };
}
function move(p) {
  if (!drag) return; const rig = curRig(), s = rig.byId[S.sel];
  if (drag.k === 'pt' && s) { s.outline[drag.i] = grid(p); markEdit(s); }
  else if (drag.k === 'pivot' && s) { const g = grid(p); let best = null, bd = 16 * dpr / lastXf.sx; for (const t of drag.targets || []) { const d = Math.hypot(t[0] - g[0], t[1] - g[1]); if (d < bd) { bd = d; best = t; } } drag.snap = best; const was = s.pivot, np = best ? best.slice() : g; if (S.rigTool === 'joint') { if (s.target && Math.hypot(s.target[0] - was[0], s.target[1] - was[1]) < 2) s.target = np.slice(); s.jointSet = true; } s.pivot = np; s.manual = true; drag.edited = true; }
  else if (drag.k === 'target') { drag.q.target = [(p[0] - lastXf.X) / lastXf.sx, (p[1] - lastXf.Y) / lastXf.sy].map(Math.round); drag.edited = true; }
  else if (drag.k === 'piece') {
    let dx = (p[0] - lastXf.X) / lastXf.sx - drag.g0[0], dy = (p[1] - lastXf.Y) / lastXf.sy - drag.g0[1]; const ax = drag.anchor[0] + dx, ay = drag.anchor[1] + dy, lim = 22 * dpr / lastXf.sx; let best = null, bd = lim;
    for (const t of drag.targets) { const d = Math.hypot(t[0] - ax, t[1] - ay); if (d < bd) { bd = d; best = t; } }
    if (best) { dx += best[0] - ax; dy += best[1] - ay; } drag.snap = best;
    AS.movePiece(rig, drag.q, dx - drag.done[0], dy - drag.done[1]); drag.done = [dx, dy]; drag.edited = true;
  }
  else if (drag.k === 'tlstart') { drag.p.tlStart = AS.clamp(drag.x0 + (p[0] - drag.px) / cv.width, 0, 1); recheck(); drag.moved = true; }
  else if (drag.k === 'tlx') { if (Math.abs(p[0] - drag.px) > 4 * dpr) drag.moved = true; if (drag.moved) { drag.it.x = AS.clamp(drag.x0 + (p[0] - drag.px) / cv.width, 0, 1); recheck(); S.t = Math.min(AS.concat(drag.p.timeline, false, drag.p.tlStart).spans[drag.i].start, S.anim.duration); } }
  else if (drag.k === 'pan') { S.view.x = drag.v.x + p[0] - drag.p[0]; S.view.y = drag.v.y + p[1] - drag.p[1]; }
  else if (drag.k === 'pose') { let d = (Math.atan2(p[1] - drag.pv[1], p[0] - drag.pv[0]) - drag.a0) / D2R; d = ((d + 540) % 360) - 180; cur().pose[drag.q.id] = AS.clamp(drag.v0 + d * drag.flip, drag.q.range[0], drag.q.range[1]); }
  S.dirty = true;
}
function up() { if (!drag) return; const d = drag; drag = null; if (d.k === 'target') { if (!d.edited) cur()._undo.pop(); else S.rigNotes = [{ lvl: 'ok', msg: `${d.q.id} will now snap to the diamond. Press Snap to its target, drag the piece near it, or use Pull pieces together.` }]; }
  if (d.k === 'pivot') { if (!d.edited) cur()._undo.pop(); else if (S.rigTool === 'joint') S.rigNotes = [{ lvl: 'ok', msg: `${S.sel} now turns around its new joint point` + (d.snap ? ', snapped to an end.' : '.') }]; }
  if (d.k === 'piece') { if (d.snap) { d.q.pivot = d.snap.slice(); d.q.target = d.snap.slice(); } if (!d.edited) cur()._undo.pop(); else S.rigNotes = [{ lvl: d.snap ? 'ok' : 'fix', msg: d.snap ? `${d.q.id} snapped onto a joint point, and its joint was set there.` : `${d.q.id} moved. Drag it near a dot to snap its joint.` }]; }
  if (d.k === 'pose' && d.q) logIt(`[${S.tab}] Turned ${d.q.id} to ${Math.round(cur().pose[d.q.id] || 0)} degrees`); else if (d.k === 'tlx' && d.moved) logIt(`[timeline] Dragged "${d.it.title}" to start ${Math.round(d.it.x * 100)}% across`); else if (d.k === 'tlstart') logIt('[timeline] Dragged a character\u2019s start position');
  else if (d.edited && d.k === 'piece') logIt(`[rig] Dragged ${d.q.id}` + (d.snap ? ' onto a joint point' : ' to a new spot')); else if (d.edited && d.k === 'target') logIt(`[rig] Dragged the snap target of ${d.q.id}`); else if (d.edited && d.k === 'pivot') logIt(`[rig] Dragged the joint of ${S.sel}`); else if ((d.edited || d.undo) && d.k === 'pt') logIt(`[rig] Dragged an outline point of ${S.sel}`);
  if (d.edited) { const rig = curRig(); AS.prepRig(rig); buildSprites(rig); recheck(); store(); S.dirty = true; } if (d.k === 'pose') { store(); if (S.tab === 'pose') render(); } if (d.k === 'tlstart') store();
  if (d.k === 'tlx') { store(); if (d.moved) toast(`"${d.it.title}" now starts ${Math.round(d.it.x * 100)}% across.`); render(); } if (d.k === 'piece' || ((d.k === 'pivot' || d.k === 'target') && d.edited)) render(); }
cv.addEventListener('pointerdown', e => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) { } pts.set(e.pointerId, pos(e)); if (pts.size === 2 && S.tab === 'rig') { up(); const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; return; } if (pts.size === 1) down(pos(e)); });
cv.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, pos(e)); if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch.d > 0) zoom(d / pinch.d, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); pinch.d = d; return; } move(pos(e)); });
const end = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) up(); };
cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
cv.addEventListener('wheel', e => { if (S.tab !== 'rig') return; e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, pos(e)); }, { passive: false });
document.addEventListener('keydown', e => { if (S.tab !== 'rig' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(0.8); else if (e.key === '0') { S.view = { z: 1, x: 0, y: 0 }; S.dirty = true; } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deletePoint(); } });
$('zIn').onclick = () => zoom(1.25); $('zOut').onclick = () => zoom(0.8); $('zFit').onclick = () => { S.view = { z: 1, x: 0, y: 0 }; S.dirty = true; };
$('play').onclick = () => { primeAudio(); if (!S.anim) { S.act = { list: 'builtin', id: 'wave' }; useAnim(AS.template('wave')); render(); return; } if (S.tab === 'rig') setTab('direct'); if (!S.animOn) { S.animOn = true; } if (!S.anim.loop && S.t >= S.anim.duration) S.t = 0; S.playing = !S.playing; syncTransport(); S.dirty = true; };
function setFull(on) {
  S.full = on; if (on && S.tab === 'rig') setTab('direct'); document.body.classList.toggle('full', on); $('fullBtn').textContent = on ? 'Exit full screen' : 'Full screen';
  try { const d = document.documentElement; if (on) { const r = d.requestFullscreen || d.webkitRequestFullscreen; if (r) { const p = r.call(d); if (p && p.catch) p.catch(() => { }); } } else if (document.fullscreenElement || document.webkitFullscreenElement) { const x = document.exitFullscreen || document.webkitExitFullscreen; if (x) { const p = x.call(document); if (p && p.catch) p.catch(() => { }); } } } catch (e) { }
  requestAnimationFrame(resize); setTimeout(resize, 300);
}
$('fullBtn').onclick = () => setFull(!S.full);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.full) setFull(false); else resize(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.full) setFull(false); });
$('scrub').oninput = e => { if (!S.anim) return; S.playing = false; S.animOn = true; S.t = e.target.value / 1000 * S.anim.duration; syncTransport(); S.dirty = true; };

/* ---------- loop ---------- */
let last = 0;
function tick(ts) {
  const dt = Math.min(0.1, (ts - last) / 1000 || 0); last = ts;
  if (S.playing && S.anim && S.animOn && S.tab !== 'rig') { S.t += dt * S.speed; if (!S.anim.loop && S.t >= S.anim.duration) { S.t = S.anim.duration; S.playing = false; syncTransport(); } $('scrub').value = Math.round((S.anim.loop ? S.t % S.anim.duration : S.t) / S.anim.duration * 1000); S.dirty = true; }
  syncAudio();
  if (S.dirty) { S.dirty = false; try { draw(); } catch (e) { console.error(e); } const ph = $('phead'); if (ph && S.act.list === 'timeline') { ph.style.left = (tlTime() * TL_PPS) + 'px'; if (S.playing) { const sc = $('tscroll'), x = tlTime() * TL_PPS; if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 30) sc.scrollLeft = Math.max(0, x - 40); } } }
  requestAnimationFrame(tick);
}
(async () => {
  await restore(); linkViewsByName(); if (window.ResizeObserver) new ResizeObserver(resize).observe($('stageWrap')); window.addEventListener('resize', resize);
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  S.act = { list: 'builtin', id: 'wave' }; useAnim(AS.template('wave'), !still); if (!cur().chat.length) say('app', 'Tell the Director what ' + curRig().name + ' should do, or pick a built-in motion.');
  const nameOf = t => { let n = t.getAttribute('aria-label') || ''; if (!n && t.id) { const l = document.querySelector('label[for="' + t.id + '"]'); n = (l && l.textContent) || t.id; } return (n || t.tagName.toLowerCase()).trim().slice(0, 60); };
  document.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('button'); if (!b || b.disabled) return; const txt = (b.textContent || b.getAttribute('aria-label') || b.id || 'button').trim().slice(0, 80); logIt(`[${b.closest('#dlg') ? 'question' : S.tab}] Pressed "${txt}"`); }, true);
  document.addEventListener('change', e => {
    const t = e.target; if (!t || !t.tagName || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return; const n = nameOf(t), pre = `[${t.closest('#dlg') ? 'question' : S.tab}] `;
    if (t.type === 'file') { if (t.files && t.files[0]) logIt(`${pre}Chose the file "${t.files[0].name}" for ${n}`); }
    else if (t.type === 'password' || /token|key|secret/i.test((t.id || '') + ' ' + n)) logIt(`${pre}Changed ${n}`);
    else if (t.tagName === 'SELECT') logIt(`${pre}Set ${n} to "${((t.selectedOptions[0] && t.selectedOptions[0].textContent) || t.value).slice(0, 80)}"`);
    else if (t.type === 'checkbox' || t.type === 'radio') logIt(`${pre}Turned ${n} ${t.checked ? 'on' : 'off'}`);
    else if (t.id !== 'rigSay') logIt(`${pre}Set ${n} to "${String(t.value).slice(0, 160)}"`);
  }, true);
  S.logReady = true;
  render(); resize(); requestAnimationFrame(tick); getSample(); hydrateScenes();
})();
})();
