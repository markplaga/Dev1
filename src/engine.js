/* Animation Studio engine: rigs, joint tiers, motion rules 1-4, retargeting, Director contract. No DOM. */
const AS = (() => {
'use strict';
const D2R = Math.PI / 180, REST_Y = 0.55, CHAR_H = 0.72, FLOOR_Y = REST_Y + CHAR_H / 2, BOUNCE_CAP = 0.025;
const ROLES = ['neck', 'head', 'shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'waist', 'extra'];
const RANGE = { head: [-25, 25], neck: [-30, 30], shoulder: [-160, 160], elbow: [-145, 145], wrist: [-45, 45], hip: [-45, 90], knee: [0, 140], ankle: [-30, 30], waist: [-20, 20], extra: [-40, 40] };
const CHAIN_PARENT = { elbow: 'shoulder', wrist: 'elbow', knee: 'hip', ankle: 'knee' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

/* Sign of the lift/bend direction on screen (positive = clockwise). */
function sgn(role, side) { if (side !== 'left' && side !== 'right') return 1; const s = side === 'left' ? 1 : -1; return role === 'knee' ? -s : s; }
function defaultRange(role, side) { const r = RANGE[role] || RANGE.extra, s = sgn(role, side); return s > 0 ? [r[0], r[1]] : [-r[1], -r[0]]; }

/* ---------- matrices: [a,b,c,d,e,f] like canvas ---------- */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
function rotAbout(px, py, deg) { const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R); return [c, s, -s, c, px - c * px + s * py, py - s * px - c * py]; }
const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/* ---------- shapes ---------- */
function shapePts(s) {
  const out = [];
  if (s.t === 'e' || s.t === 'c') { const rx = s.t === 'c' ? s.r : s.rx, ry = s.t === 'c' ? s.r : s.ry, r = (s.rot || 0) * D2R; for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * Math.PI, x = Math.cos(a) * rx, y = Math.sin(a) * ry; out.push([s.cx + x * Math.cos(r) - y * Math.sin(r), s.cy + x * Math.sin(r) + y * Math.cos(r)]); } }
  else if (s.t === 'r') out.push([s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]);
  else if (s.t === 'p' || s.t === 'l') for (const p of s.pts || []) out.push([p[0], p[1]]);
  else if (s.t === 'k') for (const e of [[s.x1, s.y1], [s.x2, s.y2]]) for (let i = 0; i < 8; i++) out.push([e[0] + Math.cos(i / 8 * 6.283) * s.w / 2, e[1] + Math.sin(i / 8 * 6.283) * s.w / 2]);
  return out;
}
const shapesPts = shapes => shapes.reduce((a, s) => a.concat(shapePts(s)), []);
function shapeArea(s) {
  if (s.t === 'e') return Math.PI * s.rx * s.ry; if (s.t === 'c') return Math.PI * s.r * s.r; if (s.t === 'r') return s.w * s.h;
  if (s.t === 'k') return s.w * Math.hypot(s.x2 - s.x1, s.y2 - s.y1) + Math.PI * s.w * s.w / 4; if (s.t === 'p') return polyArea(s.pts); return 0;
}
function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; }
function bbox(pts) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 }; }
function bboxOct(pts) { const b = bbox(pts), p = 6, x0 = b.x0 - p, y0 = b.y0 - p, x1 = b.x1 + p, y1 = b.y1 + p, cx = (x1 - x0) * .25, cy = (y1 - y0) * .25; return [[x0 + cx, y0], [x1 - cx, y0], [x1, y0 + cy], [x1, y1 - cy], [x1 - cx, y1], [x0 + cx, y1], [x0, y1 - cy], [x0, y0 + cy]].map(q => q.map(Math.round)); }
function convexHull(pts) { const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), h = []; for (const q of p) { while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } const t = h.length + 1; for (let i = p.length - 2; i >= 0; i--) { while (h.length >= t && cr(h[h.length - 2], h[h.length - 1], p[i]) <= 0) h.pop(); h.push(p[i]); } h.pop(); return h; }
const centroid = pts => { let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; } return [x / pts.length, y / pts.length]; };

function path(ctx, pts, smooth, close) {
  if (!pts.length) return;
  if (!smooth || pts.length < 3) { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); if (close) ctx.closePath(); return; }
  const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (close) { let m = mid(pts[n - 1], pts[0]); ctx.moveTo(m[0], m[1]); for (let i = 0; i < n; i++) { const m2 = mid(pts[i], pts[(i + 1) % n]); ctx.quadraticCurveTo(pts[i][0], pts[i][1], m2[0], m2[1]); } ctx.closePath(); }
  else { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < n - 1; i++) { const m2 = i === n - 2 ? pts[n - 1] : mid(pts[i], pts[i + 1]); ctx.quadraticCurveTo(pts[i][0], pts[i][1], m2[0], m2[1]); } }
}
function drawShape(ctx, s, ol) {
  const stroke = s.s === 'none' ? null : (s.s || ol);
  ctx.beginPath(); ctx.lineJoin = 'round';
  if (s.t === 'k') { ctx.lineCap = s.sq ? 'square' : 'round'; ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = s.w + 9; ctx.stroke(); } ctx.strokeStyle = s.f || '#888'; ctx.lineWidth = s.w; ctx.stroke(); return; }
  if (s.t === 'l') { ctx.lineCap = 'round'; path(ctx, s.pts || [], s.smooth !== false, false); ctx.strokeStyle = s.s || ol || '#222'; ctx.lineWidth = s.w || 5; ctx.stroke(); return; }
  if (s.t === 'e') ctx.ellipse(s.cx, s.cy, Math.max(1, s.rx), Math.max(1, s.ry), (s.rot || 0) * D2R, 0, 6.2832);
  else if (s.t === 'c') ctx.arc(s.cx, s.cy, Math.max(1, s.r), 0, 6.2832);
  else if (s.t === 'r') { const r = Math.min(s.r || 0, s.w / 2, s.h / 2); ctx.moveTo(s.x + r, s.y); ctx.arcTo(s.x + s.w, s.y, s.x + s.w, s.y + s.h, r); ctx.arcTo(s.x + s.w, s.y + s.h, s.x, s.y + s.h, r); ctx.arcTo(s.x, s.y + s.h, s.x, s.y, r); ctx.arcTo(s.x, s.y, s.x + s.w, s.y, r); ctx.closePath(); }
  else if (s.t === 'p') path(ctx, s.pts || [], !!s.smooth, true);
  else return;
  if (s.f) { ctx.fillStyle = s.f; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = s.lw || 4.5; ctx.stroke(); }
}
const COLOR = /^#[0-9a-f]{3,8}$/i;
function cleanShape(s, ox, oy, lim) {
  if (!s || typeof s !== 'object' || !'ecrplk'.includes(s.t)) return null; lim = lim || 700;
  const n = (v, d) => clamp(num(Number(v), d), -lim, lim * 3), o = { t: s.t };
  if (COLOR.test(s.f)) o.f = s.f; if (s.s === 'none' || COLOR.test(s.s)) o.s = s.s;
  if (s.t === 'e') Object.assign(o, { cx: n(s.cx, 0) + ox, cy: n(s.cy, 0) + oy, rx: Math.abs(n(s.rx, 20)), ry: Math.abs(n(s.ry, 20)), rot: n(s.rot, 0) });
  else if (s.t === 'c') Object.assign(o, { cx: n(s.cx, 0) + ox, cy: n(s.cy, 0) + oy, r: Math.abs(n(s.r, 20)) });
  else if (s.t === 'r') Object.assign(o, { x: n(s.x, 0) + ox, y: n(s.y, 0) + oy, w: Math.abs(n(s.w, 40)), h: Math.abs(n(s.h, 40)), r: Math.abs(n(s.r, 0)) });
  else if (s.t === 'k') Object.assign(o, { x1: n(s.x1, 0) + ox, y1: n(s.y1, 0) + oy, x2: n(s.x2, 0) + ox, y2: n(s.y2, 0) + oy, w: Math.abs(n(s.w, 20)) });
  else { if (!Array.isArray(s.pts)) return null; o.pts = s.pts.slice(0, 40).filter(Array.isArray).map(p => [n(p[0], 0) + ox, n(p[1], 0) + oy]); if (o.pts.length < 2) return null; o.smooth = !!s.smooth; if (s.t === 'l') o.w = Math.abs(n(s.w, 5)); }
  if (!o.f && s.t !== 'l') o.f = '#999999';
  return o;
}

/* ---------- rig ---------- */
function channelName(p) { if (!p.parent) return 'waist.center'; if (p.role === 'extra') return p.id; return p.role + '.' + (p.role === 'neck' || p.role === 'waist' ? 'center' : p.side); }
function prepRig(rig) {
  rig.byId = {}; rig.pieces.forEach(p => rig.byId[p.id] = p);
  rig.root = rig.pieces.find(p => !p.parent) || rig.pieces[0]; rig.root.parent = null; rig.root.role = 'waist'; rig.root.side = 'center';
  const order = [], seen = {}; const visit = p => { if (seen[p.id]) return; seen[p.id] = 1; if (p.parent && rig.byId[p.parent]) visit(rig.byId[p.parent]); else if (p !== rig.root) p.parent = rig.root.id; order.push(p); };
  visit(rig.root); rig.pieces.forEach(visit); rig.order = order;
  for (const p of rig.pieces) {
    const useOutline = (rig.image || rig.sheet || p.clip) && p.outline && p.outline.length >= 3;
    p.hull = useOutline ? p.outline : shapesPts(p.shapes || []); if (!p.hull.length) p.hull = [p.pivot, [p.pivot[0] + 1, p.pivot[1] + 1]];
    if (!p.outline || p.outline.length < 3) p.outline = bboxOct(p.hull);
    if (!p.range) p.range = defaultRange(p.role, p.side);
    p.area = useOutline || !(p.shapes || []).length ? polyArea(p.outline) : Math.max(...p.shapes.map(shapeArea));
  }
  rig.zorder = rig.pieces.slice().sort((a, b) => (a.z || 0) - (b.z || 0));
  rig.chan = {}; rig.chanOf = {}; for (const p of rig.order) { const ch = channelName(p); if (!rig.chan[ch]) rig.chan[ch] = p; rig.chanOf[p.id] = ch; }
  rig.legIds = rig.pieces.filter(p => p.role === 'hip' || p.role === 'knee' || p.role === 'ankle').map(p => p.id);
  const all = bbox(rig.pieces.reduce((a, p) => a.concat(p.hull), []));
  const legPts = rig.pieces.filter(p => rig.legIds.includes(p.id)).reduce((a, p) => a.concat(p.hull), []);
  rig.box = all; rig.topG = all.y0; rig.floorG = legPts.length ? bbox(legPts).y1 : all.y1; rig.heightG = Math.max(50, rig.floorG - rig.topG); rig.cxG = rig.root.pivot[0];
  rig.areaG = rig.pieces.reduce((a, p) => a + p.area, 0);
  return rig;
}
function rawRig(rig) { return { name: rig.name, ol: rig.ol, notes: rig.notes || '', image: rig.image || undefined, sheet: rig.sheet || undefined, sheetLayers: rig.sheetLayers || undefined, sheetType: rig.sheetType || undefined, pieces: rig.pieces.map(p => ({ tex: p.tex, tx: p.tx, ty: p.ty, tw: p.tw, th: p.th, layer: p.layer, front: p.front || undefined, ball: p.ball || undefined, id: p.id, parent: p.parent, role: p.role, side: p.side, pivot: p.pivot.map(Math.round), z: p.z, range: p.range, shapes: p.shapes, outline: (rig.image || rig.sheet || p.clip) ? p.outline : undefined, clip: p.clip || undefined, target: p.target ? p.target.map(Math.round) : undefined, jointSet: p.jointSet || undefined, manual: p.manual || undefined, notes: p.notes || undefined })) }; }
function tiers(rig) {
  const has = r => rig.pieces.some(p => p.role === r), t = (a, b, c) => has(c) ? 3 : has(b) ? 2 : has(a) ? 1 : 0;
  const arms = t('shoulder', 'elbow', 'wrist'), legs = t('hip', 'knee', 'ankle');
  return { arms, legs, neck: has('neck'), joints: rig.pieces.length - 1, overall: Math.max(1, Math.min(arms || 3, legs || 3)) };
}
/* Role from the hierarchy; the hierarchy wins over the model's label. */
function hierRole(rig, p) {
  if (!p.parent) return { role: 'waist', side: 'center' };
  const par = rig.byId[p.parent], cx = rig.root.pivot[0], dx = p.pivot[0] - cx;
  if (par === rig.root) {
    if (p.role === 'extra') return { role: 'extra', side: p.side || 'center' };
    const c = centroid(p.hull), bb = bbox(rig.root.hull), midY = (bb.y0 + bb.y1) / 2;
    if (c[1] < p.pivot[1] - 10 && Math.abs(dx) < rig.heightG * 0.06) return { role: 'neck', side: 'center' };
    const side = Math.abs(dx) < 2 ? (p.side === 'left' || p.side === 'right' ? p.side : 'right') : dx > 0 ? 'right' : 'left';
    return { role: p.pivot[1] < midY ? 'shoulder' : 'hip', side };
  }
  if (p.role === 'extra') return { role: 'extra', side: p.side || par.side };
  const next = { shoulder: 'elbow', elbow: 'wrist', hip: 'knee', knee: 'ankle', neck: 'head' }[par.role];
  return { role: next || 'extra', side: par.side };
}
function validateRig(rig) {
  const notes = []; prepRig(rig);
  for (const p of rig.order) { const h = hierRole(rig, p); if (h.role !== p.role || (h.side !== p.side && p.role !== 'extra')) { notes.push({ lvl: 'fix', msg: `${p.id}: labelled ${p.role}/${p.side}, hierarchy says ${h.role}/${h.side}; hierarchy wins` }); p.role = h.role; p.side = h.side; p.range = defaultRange(h.role, h.side); } }
  for (const p of rig.pieces) { const d = defaultRange(p.role, p.side); let r = Array.isArray(p.range) ? [num(p.range[0], d[0]), num(p.range[1], d[1])] : d; if (!/range/i.test(p.notes || '')) r = [Math.max(r[0], d[0]), Math.min(r[1], d[1])]; if (r[0] > r[1]) r = d; if (!p.parent && !/range/i.test(p.notes || '')) r = [Math.max(r[0], -20), Math.min(r[1], 20)]; p.range = r; }
  const asym = /asymmetr|one-armed|one-legged/i.test(rig.notes || '');
  for (const r of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) { const l = rig.pieces.filter(p => p.role === r && p.side === 'left').length, rt = rig.pieces.filter(p => p.role === r && p.side === 'right').length; if (l !== rt && !asym) notes.push({ lvl: 'warn', msg: `Pairs do not match: ${l} left ${r}, ${rt} right ${r}` }); }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), far = p => Math.max(...p.hull.map(q => dist(q, p.pivot)));
  for (const p of rig.pieces) {
    const pr = CHAIN_PARENT[p.role]; if (!pr) continue; const par = rig.byId[p.parent]; if (!par) continue;
    let base = par; while (CHAIN_PARENT[base.role] && rig.byId[base.parent]) base = rig.byId[base.parent];
    if (dist(p.pivot, base.pivot) < 10 || (par !== base && dist(p.pivot, base.pivot) <= dist(par.pivot, base.pivot))) notes.push({ lvl: 'warn', msg: `${p.id}: pivot is not farther from the body than ${par.id}` });
    if (p.role === 'elbow' || p.role === 'knee') { const up = dist(par.pivot, p.pivot), kid = rig.pieces.find(q => q.parent === p.id && CHAIN_PARENT[q.role] === p.role), lo = kid ? dist(p.pivot, kid.pivot) : far(p) * 0.8, ratio = lo / Math.max(1, up), [a, b] = p.role === 'elbow' ? [0.6, 1.3] : [0.7, 1.3]; if (ratio < a || ratio > b) notes.push({ lvl: 'warn', msg: `${p.id}: ${p.role === 'elbow' ? 'forearm' : 'shin'} is ${Math.round(ratio * 100)}% of its ${p.role === 'elbow' ? 'upper arm' : 'thigh'} (expected ${a * 100}% to ${b * 100}%)` }); }
  }
  /* Tier 3 ends too small to read are folded back into their parent. Share is measured against the character's silhouette. */
  for (const p of rig.pieces.slice()) {
    if (rig.sheet) break; if (p.role !== 'wrist' && p.role !== 'ankle') continue; if (rig.pieces.some(q => q.parent === p.id)) continue;
    if (p.area / rig.areaG >= 0.02) continue; const par = rig.byId[p.parent];
    par.shapes = (par.shapes || []).concat(p.shapes || []); if (rig.image || par.clip) par.outline = convexHull(par.outline.concat(p.outline));
    rig.pieces.splice(rig.pieces.indexOf(p), 1);
    notes.push({ lvl: 'fix', msg: `${p.id}: ${p.role === 'wrist' ? 'hand' : 'foot'} is under 2% of the character, so this limb drops to Tier 2` });
  }
  prepRig(rig);
  if (!notes.length) notes.push({ lvl: 'ok', msg: 'Roles match the hierarchy, pairs match, chains are ordered, segment lengths are plausible.' });
  return notes;
}
function sanitizeRig(o) {
  const src = Array.isArray(o && o.pieces) ? o.pieces : [], pieces = [], ids = {};
  for (const s of src.slice(0, 22)) {
    if (!s || typeof s !== 'object') continue; let id = String(s.id || 'piece' + pieces.length).replace(/[^\w]/g, '_').slice(0, 24); while (ids[id]) id += '_'; ids[id] = 1;
    const outline = (Array.isArray(s.outline) ? s.outline : []).filter(Array.isArray).slice(0, 40).map(p => [clamp(num(+p[0], 500), 0, 1000), clamp(num(+p[1], 500), 0, 1000)]);
    if (outline.length < 3) continue;
    const c = centroid(outline), pv = Array.isArray(s.pivot) ? [clamp(num(+s.pivot[0], c[0]), 0, 1000), clamp(num(+s.pivot[1], c[1]), 0, 1000)] : c;
    pieces.push({ id, parent: s.parent ? String(s.parent).replace(/[^\w]/g, '_') : null, role: ROLES.includes(s.role) ? s.role : 'extra', side: ['left', 'right', 'center'].includes(s.side) ? s.side : 'center', pivot: pv, outline, range: Array.isArray(s.range) ? s.range.slice(0, 2).map(Number) : null, notes: String(s.notes || '').slice(0, 200), shapes: [] });
  }
  if (!pieces.length) throw new Error('The rig had no usable pieces (each piece needs an outline of at least 3 points).');
  let root = pieces.find(p => !p.parent || !ids[p.parent]) || pieces[0]; root.parent = null;
  for (const p of pieces) { if (p !== root && (!p.parent || !ids[p.parent] || p.parent === p.id)) p.parent = root.id; let q = p, n = 0; while (q && q.parent && n++ < 30) q = pieces.find(x => x.id === q.parent); if (n >= 30) p.parent = root.id; }
  const Z = { hip: 3, knee: 3.1, ankle: 3.2, waist: 5, shoulder: 7, elbow: 7.1, wrist: 7.2, neck: 8, extra: 1 };
  pieces.forEach(p => { p.z = Z[p.role] || 5; if (!p.range || p.range.some(v => !isFinite(v))) p.range = null; });
  return { name: String(o.name || 'Imported character').slice(0, 40), notes: String(o.notes || '').slice(0, 300), pieces };
}
function rigSpec(rig) {
  const t = tiers(rig), nm = { 1: ['shoulder', 'hip'], 2: ['shoulder, elbow', 'hip, knee'], 3: ['shoulder, elbow, wrist', 'hip, knee, ankle'] };
  const L = [`RIG SPEC v2: "${rig.name}"`, `tier: arms ${t.arms}${t.arms ? ' (' + nm[t.arms][0] + ')' : ''}, legs ${t.legs}${t.legs ? ' (' + nm[t.legs][1] + ')' : ''}, neck ${t.neck ? 'yes' : 'no'}`,
    `angles: degrees from the drawn pose; positive = clockwise on screen; children inherit their parent's rotation`, `stage: centre x=0.50 y=${REST_Y.toFixed(2)}, height ${CHAR_H.toFixed(2)} of stage`];
  const line = (p, d) => { const r = p.range.map(Math.round).join('..'); let s = `${'  '.repeat(d)}- ${p.id}${p.parent ? '' : ' [root]'} channel=${rig.chanOf[p.id]} role=${p.role}${p.parent ? ' side=' + p.side : ''} pivot=(${Math.round(p.pivot[0])},${Math.round(p.pivot[1])}) range=${r}`; if (p.role === 'shoulder' || p.role === 'hip') s += ` lift=${sgn(p.role, p.side) > 0 ? 'positive' : 'negative'}`; if (p.role === 'elbow' || p.role === 'knee') s += ` bend=${sgn(p.role, p.side) > 0 ? 'positive' : 'negative'}`; if (p.role === 'neck') s += ' points up'; L.push(s); rig.pieces.filter(q => q.parent === p.id).forEach(q => line(q, d + 1)); };
  line(rig.root, 0); return L.join('\n');
}

/* ---------- moving pieces: translate, snap points, pull together, edits from a description ---------- */
function shiftShape(s, dx, dy) { if (s.t === 'e' || s.t === 'c') { s.cx += dx; s.cy += dy; } else if (s.t === 'r') { s.x += dx; s.y += dy; } else if (s.t === 'k') { s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy; } else if (s.pts) s.pts = s.pts.map(p => [p[0] + dx, p[1] + dy]); }
function descendants(rig, p) { const out = [p]; for (let i = 0; i < out.length; i++) for (const q of rig.pieces) if (q.parent === out[i].id && !out.includes(q)) out.push(q); return out; }
function movePiece(rig, p, dx, dy) {
  for (const q of descendants(rig, p)) { const sh = a => [a[0] + dx, a[1] + dy], same = q.hull === q.outline; q.pivot = sh(q.pivot); q.outline = q.outline.map(sh); q.hull = same ? q.outline : q.hull.map(sh); (q.shapes || []).forEach(s => shiftShape(s, dx, dy)); if (q !== p && q.target) q.target = sh(q.target); if (typeof q.tx === 'number') { q.tx += dx; q.ty += dy; } if (q.sprite) { q.sprite.x += dx; q.sprite.y += dy; } }
}
/* the two ends of a piece along its long axis, set in from the edge by about half its width */
function pieceEnds(p) {
  const pts = p.hull, c = centroid(pts); let sxx = 0, sxy = 0, syy = 0; for (const q of pts) { const dx = q[0] - c[0], dy = q[1] - c[1]; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(th), uy = Math.sin(th); let lo = 1e9, hi = -1e9, w = 0;
  for (const q of pts) { const dx = q[0] - c[0], dy = q[1] - c[1], t = dx * ux + dy * uy; lo = Math.min(lo, t); hi = Math.max(hi, t); w = Math.max(w, Math.abs(-dx * uy + dy * ux)); }
  const inset = Math.min(w, (hi - lo) * 0.25);
  return { a: [c[0] + ux * (lo + inset), c[1] + uy * (lo + inset)], b: [c[0] + ux * (hi - inset), c[1] + uy * (hi - inset)], long: (hi - lo) > 3 * w, len: hi - lo, w };
}
function nearestOnHull(p, pt) {
  const poly = convexHull(p.hull.map(q => [q[0], q[1]])); let best = poly[0] || p.pivot, bd = 1e18;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1, t = clamp(((pt[0] - a[0]) * vx + (pt[1] - a[1]) * vy) / L, 0, 1), q = [a[0] + vx * t, a[1] + vy * t], d = (q[0] - pt[0]) ** 2 + (q[1] - pt[1]) ** 2; if (d < bd) { bd = d; best = q; } }
  return best;
}
function insetPoint(p, q, d) { const c = centroid(p.hull), L = Math.hypot(c[0] - q[0], c[1] - q[1]) || 1, k = Math.min(d, L) / L; return [q[0] + (c[0] - q[0]) * k, q[1] + (c[1] - q[1]) * k]; }
const edgeInset = p => { const b = bbox(p.hull); return Math.min(b.w, b.h) * 0.12; };
/* where a child joins its parent: the far end of a limb, or the nearest spot just inside a round piece such as the torso */
function socketFor(rig, par, child) {
  const e = pieceEnds(par), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (par !== rig.root && e.long) return d(e.a, par.pivot) > d(e.b, par.pivot) ? e.a : e.b;
  return insetPoint(par, nearestOnHull(par, centroid(child.hull)), edgeInset(par));
}
/* The target is the spot on the parent that a piece snaps to. One set by hand wins; an attached piece's target is its joint; otherwise it is worked out from the shapes. */
function targetOf(rig, p) {
  if (p.target) return p.target; const par = p.parent && rig.byId[p.parent]; if (!par) return p.pivot;
  const b = bbox(par.hull), v = p.pivot; if (v[0] >= b.x0 - 4 && v[0] <= b.x1 + 4 && v[1] >= b.y0 - 4 && v[1] <= b.y1 + 4) return v;
  return socketFor(rig, par, p);
}
function attachPiece(rig, p) {
  const par = p.parent && rig.byId[p.parent]; if (!par) return false;
  const socket = (p.target || socketFor(rig, par, p)).slice(), e = pieceEnds(p), anchor = p.jointSet ? p.pivot : insetPoint(p, nearestOnHull(p, socket), e.long ? Math.min(e.w, e.len * 0.25) : edgeInset(p));
  movePiece(rig, p, socket[0] - anchor[0], socket[1] - anchor[1]); p.pivot = [socket[0], socket[1]]; p.target = [socket[0], socket[1]]; return true;
}
function assembleRig(rig) { prepRig(rig); let n = 0; for (const p of rig.order) if (p !== rig.root && attachPiece(rig, p)) n++; prepRig(rig); return n; }
/* points a dragged piece can snap to: joints and limb ends of the other pieces, and spots just inside the body's edge */
function snapTargets(rig, p) {
  const mine = descendants(rig, p), out = []; if (p.parent && rig.byId[p.parent]) out.push(targetOf(rig, p).slice());
  for (const q of rig.pieces) { if (mine.includes(q)) continue; out.push(q.pivot.slice()); const e = pieceEnds(q); if (e.long) out.push(e.a, e.b); else for (const v of convexHull(q.hull.map(a => [a[0], a[1]]))) out.push(insetPoint(q, v, edgeInset(q))); }
  return out;
}
/* Copy a piece with everything attached to it. The copy hangs from the same parent and sits a little to one side. */
function duplicatePiece(rig, p) {
  if (!p || p === rig.root) return null; const list = descendants(rig, p), map = {}, taken = new Set(rig.pieces.map(q => q.id));
  const fresh = id => { const base = id.replace(/_copy\d*$/, ''); let n = base + '_copy', i = 2; while (taken.has(n)) n = base + '_copy' + (i++); taken.add(n); return n; };
  const made = list.map(q => { const c = {}; for (const k of ['role', 'side', 'layer', 'z', 'clip', 'manual', 'notes', 'tex', 'tw', 'th', 'tx', 'ty', 'jointSet', 'ball']) if (q[k] !== undefined) c[k] = q[k]; c.id = map[q.id] = fresh(q.id); c.pivot = q.pivot.slice(); c.outline = q.outline.map(a => a.slice()); c.range = q.range.slice(); c.shapes = JSON.parse(JSON.stringify(q.shapes || [])); if (q.target && q !== p) c.target = q.target.slice(); if (q.sprite) c.sprite = Object.assign({}, q.sprite); return [c, q]; });
  for (const [c, q] of made) { c.parent = q === p ? p.parent : map[q.parent]; rig.pieces.push(c); }
  prepRig(rig); const root = rig.byId[map[p.id]]; movePiece(rig, root, 30, 30); prepRig(rig); return root;
}
function mirrorShape(s, ax) { const m = x => 2 * ax - x; if (s.t === 'e') { s.cx = m(s.cx); s.rot = -(s.rot || 0); } else if (s.t === 'c') s.cx = m(s.cx); else if (s.t === 'r') s.x = m(s.x) - s.w; else if (s.t === 'k') { s.x1 = m(s.x1); s.x2 = m(s.x2); } else if (s.pts) s.pts = s.pts.map(p => [m(p[0]), p[1]]); }
/* Flip a piece, with everything attached to it, left to right about the vertical line x = ax. With swap it becomes the opposite-side piece: left and right labels, turning ranges and names change over. */
function mirrorPiece(rig, p, ax, swap) {
  const list = descendants(rig, p), m = a => [2 * ax - a[0], a[1]];
  for (const q of list) {
    const same = q.hull === q.outline; q.pivot = m(q.pivot); q.outline = q.outline.map(m); q.hull = same ? q.outline : q.hull.map(m); (q.shapes || []).forEach(s => mirrorShape(s, ax));
    if (q.target && (q !== p || swap)) q.target = m(q.target); if (typeof q.tx === 'number') q.tx = 2 * ax - (q.tx + q.tw);
    if (swap && q !== rig.root) { q.side = q.side === 'left' ? 'right' : q.side === 'right' ? 'left' : q.side; q.range = [-q.range[1], -q.range[0]]; }
  }
  if (swap) for (const q of list) { const nid = q.id.replace(/_copy\d*$/, '').replace(/(^|_)(left|right|l|r)(?=_|$)/, (all, a, b) => a + ({ l: 'r', r: 'l', left: 'right', right: 'left' })[b]); if (nid !== q.id && !rig.pieces.some(x => x.id === nid)) { for (const k of rig.pieces) if (k.parent === q.id) k.parent = nid; q.id = nid; } }
  prepRig(rig); return list;
}
function removePiece(rig, p) { if (p === rig.root) return false; for (const q of rig.pieces) if (q.parent === p.id) q.parent = p.parent; rig.pieces.splice(rig.pieces.indexOf(p), 1); prepRig(rig); return true; }
/* Hang a piece from a different piece. Its children come with it. A snap target left on the old parent is dropped; one already sitting on the new parent is kept. */
function reparentPiece(rig, p, toId) {
  const to = rig.byId[toId]; if (!p || !to || p === rig.root || to === p || p.parent === toId || descendants(rig, p).includes(to)) return false;
  p.parent = toId; if (p.target) { const b = bbox(to.hull), m = 20, t = p.target; if (t[0] < b.x0 - m || t[0] > b.x1 + m || t[1] < b.y0 - m || t[1] > b.y1 + m) delete p.target; }
  prepRig(rig); for (const q of descendants(rig, p)) { if (typeof q.layer !== 'number') continue; let d = 0, k = q; while (k.parent && rig.byId[k.parent] && d < 20) { k = rig.byId[k.parent]; d++; } q.z = q.layer - d * 0.001; }
  prepRig(rig); return true;
}
/* Give a piece a new name. Children keep hanging from it. Names are letters, digits and underscores. */
function renamePiece(rig, p, name) {
  const id = String(name || '').trim().replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30); if (!p || !id) return { ok: false, why: 'empty' };
  if (id === p.id) return { ok: false, why: 'same' }; if (rig.pieces.some(q => q !== p && q.id === id)) return { ok: false, why: 'taken', id };
  prepRig(rig); const was = p.id, wasChan = rig.chanOf[was]; for (const q of rig.pieces) if (q.parent === was) q.parent = id; p.id = id; prepRig(rig);
  return { ok: true, was, id, wasChan, chan: rig.chanOf[id] };
}
/* Resize one picture piece around its joint. Pieces drawn from shapes are left alone. */
function scalePiece(rig, p, f) {
  if (!p || (p.shapes || []).length || typeof p.tx !== 'number' || !(f > 0)) return false; const b = bbox(p.outline), big = Math.max(b.w, b.h) * f; if (big < 12 || big > 1600) return false;
  const c = p.pivot, sc = a => [c[0] + (a[0] - c[0]) * f, c[1] + (a[1] - c[1]) * f], same = p.hull === p.outline, o = sc([p.tx, p.ty]);
  p.outline = p.outline.map(sc); p.hull = same ? p.outline : p.hull.map(sc); p.tx = o[0]; p.ty = o[1]; p.tw *= f; p.th *= f; if (p.ball) p.ball *= f; if (p.sprite) { p.sprite.x = p.tx; p.sprite.y = p.ty; p.sprite.w = p.tw; p.sprite.h = p.th; }
  prepRig(rig); return true;
}
/* A new piece from a separate picture. o.w and o.h are the picture's size, o.hull its outline in the picture's own pixels.
   With no head yet it becomes the head, on the neck if there is one and on the body if not; otherwise it is an extra placed beside the character. A neck piece named head counts as the head. */
function addPiece(rig, o) {
  prepRig(rig); const neck = rig.pieces.find(p => p.role === 'neck'), hasHead = rig.pieces.some(p => p.role === 'head' || /head/i.test(p.id));
  const role = hasHead ? 'extra' : neck ? 'head' : 'neck', par = role === 'head' ? neck : rig.root, H = rig.heightG;
  const k = Math.min(H * 0.3 / Math.max(1, o.h), H * 0.45 / Math.max(1, o.w)), tw = o.w * k, th = o.h * k; let tx, ty, pivot;
  if (role === 'extra') { tx = rig.box.x1 + 20; ty = (rig.box.y0 + rig.box.y1) / 2 - th / 2; pivot = [tx + tw / 2, ty + th / 2]; }
  else { const pb = bbox(par.hull), cx = role === 'head' ? (pb.x0 + pb.x1) / 2 : rig.cxG, top = role === 'head' ? pb.y0 : rig.topG; tx = cx - tw / 2; ty = top - th * 0.88; pivot = [cx, ty + th * 0.9]; }
  const taken = new Set(rig.pieces.map(q => q.id)), base = role === 'extra' ? (String(o.name || '').toLowerCase().replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'piece') : 'head'; let id = base, i = 2; while (taken.has(id)) id = base + '_' + (i++);
  let d = 1, q = par; while (q.parent && rig.byId[q.parent] && d < 20) { q = rig.byId[q.parent]; d++; }
  const p = { id, parent: par.id, role, side: 'center', pivot, shapes: [], tx, ty, tw, th, manual: true };
  if (rig.sheet) { p.outline = (o.hull && o.hull.length >= 3 ? o.hull : [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]]).map(a => [tx + a[0] * k, ty + a[1] * k]); p.layer = role === 'neck' ? 5 : 6; p.z = p.layer - d * 0.001; }
  else { const x0 = tx - 2, y0 = ty - 2, x1 = tx + tw + 2, y1 = ty + th + 2, mx = (x0 + x1) / 2, my = (y0 + y1) / 2; p.outline = [[x0, y0], [mx, y0], [x1, y0], [x1, my], [x1, y1], [mx, y1], [x0, y1], [x0, my]]; p.clip = true; p.z = Math.max(...rig.pieces.map(q => q.z || 0)) + 1; }
  rig.pieces.push(p); prepRig(rig); return p;
}
function relayer(rig) { const by = {}; rig.pieces.forEach(p => { by[p.id] = p; }); for (const p of rig.pieces) { let d = 0, q = p; while (q.parent && by[q.parent] && d < 20) { q = by[q.parent]; d++; } p.layer = p.role === 'extra' ? 1 : p.role === 'neck' || p.front ? 5 : p.role === 'head' ? 6 : Math.max(1, 4 - d); p.z = p.layer - d * 0.001; } rig.sheetLayers = 3; }
function rigEditPrompt(rig, text) {
  const pieces = rig.pieces.map(p => { const b = bbox(p.hull); return { id: p.id, parent: p.parent, role: p.role, side: p.side, layer: p.layer, pivot: p.pivot.map(Math.round), box: [b.x0, b.y0, b.x1, b.y1].map(Math.round), range: p.range.map(Math.round) }; });
  return `You edit the rig of a 2D cut-out puppet in Animation Studio. Coordinates are on a 1000x1000 grid, x right, y down. "box" is each piece's bounding box [left, top, right, bottom]; "pivot" is the joint the piece turns around, which should sit where it meets its parent. A labelled picture of the rig may follow.
RIG "${rig.name}": ${JSON.stringify(pieces)}
THE USER'S DIRECTION: ${String(text).slice(0, 600)}
Reply with one JSON object and nothing else: {"say":"one short line on what you changed","ops":[ ... ]}. Use only these operations, as few as the direction needs:
{"op":"assemble"} pulls every piece onto its parent so no gaps are left. Use it when pieces float apart or the user says they are too far apart.
{"op":"attach","id":"piece"} pulls one piece, with its children, onto its parent's joint.
{"op":"move","id":"piece","dx":0,"dy":0} moves a piece and its children. Use it for "closer", "further", "higher", "overlap less".
{"op":"pivot","id":"piece","x":0,"y":0} sets the joint point.
{"op":"target","id":"piece","x":0,"y":0} sets the spot on the parent that this piece snaps to; follow it with attach to move the piece there.
{"op":"parent","id":"piece","to":"other piece"} changes what a piece hangs from.
{"op":"role","id":"piece","role":"neck|head|shoulder|elbow|wrist|hip|knee|ankle|extra","side":"left|right|center"}
{"op":"layer","id":"piece","layer":1} draws it further back (1) or further forward (6).
{"op":"range","id":"piece","min":-90,"max":90} sets how far the joint turns, in degrees.
{"op":"delete","id":"piece"} removes a spare piece; its children pass to its parent.`;
}
function applyRigOps(rig, ops) {
  const notes = []; prepRig(rig);
  for (const o of (Array.isArray(ops) ? ops : []).slice(0, 60)) {
    if (!o || typeof o !== 'object') continue; const p = rig.byId[o.id], n = v => num(+v, NaN);
    if (o.op === 'assemble') { notes.push(`Pulled ${assembleRig(rig)} pieces onto their parents.`); continue; }
    if (!p) { if (o.id) notes.push(`No piece called "${String(o.id).slice(0, 30)}".`); continue; }
    if (o.op === 'attach') { if (attachPiece(rig, p)) notes.push(`Attached ${p.id}.`); }
    else if (o.op === 'move' && isFinite(n(o.dx)) && isFinite(n(o.dy))) { movePiece(rig, p, clamp(n(o.dx), -1000, 1000), clamp(n(o.dy), -1000, 1000)); notes.push(`Moved ${p.id}.`); }
    else if (o.op === 'pivot' && isFinite(n(o.x)) && isFinite(n(o.y))) { p.pivot = [clamp(n(o.x), -200, 1200), clamp(n(o.y), -200, 1200)]; notes.push(`Set the joint of ${p.id}.`); }
    else if (o.op === 'target' && isFinite(n(o.x)) && isFinite(n(o.y)) && p !== rig.root) { p.target = [clamp(n(o.x), -200, 1200), clamp(n(o.y), -200, 1200)]; notes.push(`Set the snap target of ${p.id}.`); }
    else if (o.op === 'parent' && rig.byId[o.to] && p !== rig.root && !descendants(rig, p).includes(rig.byId[o.to])) { p.parent = o.to; notes.push(`${p.id} now hangs from ${o.to}.`); }
    else if (o.op === 'role' && ROLES.includes(o.role) && p !== rig.root && o.role !== 'waist') { p.role = o.role; if (['left', 'right', 'center'].includes(o.side)) p.side = o.side; p.range = defaultRange(p.role, p.side); notes.push(`${p.id} is now ${p.role} ${p.side}.`); }
    else if (o.op === 'layer' && isFinite(n(o.layer))) { let d = 0, q = p; while (q.parent && rig.byId[q.parent] && d < 20) { q = rig.byId[q.parent]; d++; } p.layer = clamp(Math.round(n(o.layer)), 1, 6); p.z = p.layer - d * 0.001; notes.push(`${p.id} is on layer ${p.layer}.`); }
    else if (o.op === 'range' && isFinite(n(o.min)) && isFinite(n(o.max)) && n(o.min) < n(o.max)) { p.range = [clamp(n(o.min), -180, 180), clamp(n(o.max), -180, 180)]; if (!/range/i.test(p.notes || '')) p.notes = ((p.notes || '') + ' range set by hand').trim(); notes.push(`${p.id} turns ${p.range[0]} to ${p.range[1]} degrees.`); }
    else if (o.op === 'delete') { if (removePiece(rig, p)) notes.push(`Removed ${o.id}.`); }
    prepRig(rig);
  }
  prepRig(rig); return notes;
}

/* ---------- posing ---------- */
const clampR = (p, a) => clamp(a, p.range[0], p.range[1]);
function solve(rig, pose, rootRot) {
  const M = {}, W = {}, bodyA = clampR(rig.root, pose[rig.root.id] || 0); rootRot = rootRot || 0;
  for (const p of rig.order) {
    const a = p === rig.root ? bodyA : clampR(p, pose[p.id] || 0), eff = p.role === 'hip' ? a - bodyA : a, loc = rotAbout(p.pivot[0], p.pivot[1], eff);
    if (p === rig.root) { M[p.id] = mul(rotAbout(p.pivot[0], p.pivot[1], rootRot), loc); W[p.id] = rootRot + eff; } else { M[p.id] = mul(M[p.parent], loc); W[p.id] = W[p.parent] + eff; }
  }
  return { M, W };
}
function lowOf(rig, M, ids) { let y = -1e9; for (const id of ids) { const p = rig.byId[id], m = M[id]; for (const q of p.hull) y = Math.max(y, m[1] * q[0] + m[3] * q[1] + m[5]); } return y; }
/* Rule 4: find the lowest leg point so the stage can plant it on the floor line; Tier 3 keeps the planted foot flat. */
/* Rule 5: in a front view a knee bend swings the foot sideways, toward the middle. On a puppet with wide hips or long shins a
   crouch (jump, dance) would cross the legs. When the feet would come in by more than 30% of their standing gap, both knee
   bends are scaled back just enough to keep them apart. */
function footPt(rig, p) { const a = rig.pieces.find(q => q.parent === p.id && q.role === 'ankle'); if (a) return a.pivot; let b = p.pivot; for (const q of p.hull || p.outline || []) if (q[1] > b[1]) b = q; return b; }
function keepFeetApart(rig, pose, rootRot) {
  const kl = rig.pieces.find(p => p.role === 'knee' && p.side === 'left'), kr = rig.pieces.find(p => p.role === 'knee' && p.side === 'right'); if (!kl || !kr) return pose;
  const fl = footPt(rig, kl), fr = footPt(rig, kr), rest = fr[0] - fl[0]; if (rest <= 0) return pose;
  const a0 = pose[kl.id] || 0, b0 = pose[kr.id] || 0; if (!a0 && !b0) return pose;
  const gap = f => { pose[kl.id] = a0 * f; pose[kr.id] = b0 * f; const M = solve(rig, pose, rootRot).M, x = (m, q) => m[0] * q[0] + m[2] * q[1] + m[4]; return x(M[kr.id], fr) - x(M[kl.id], fl); }, want = rest * 0.7;
  if (gap(1) >= want) { pose[kl.id] = a0; pose[kr.id] = b0; return pose; }
  if (gap(0) < want) { pose[kl.id] = a0; pose[kr.id] = b0; return pose; } /* the hips alone bring them together: leave it */
  let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (gap(m) >= want) lo = m; else hi = m; } gap(lo); return pose;
}
function finalize(rig, pose, root, flatten) {
  pose = Object.assign({}, pose); root = Object.assign({ x: 0.5, lift: 0, rot: 0, scale: 1, flip: false }, root); keepFeetApart(rig, pose, root.rot);
  const legs = rig.legIds.length ? rig.legIds : rig.pieces.map(p => p.id); let s = solve(rig, pose, root.rot), low = lowOf(rig, s.M, legs);
  if (flatten) { let ch = false; for (const p of rig.pieces) { if (p.role !== 'ankle') continue; const w = clamp(1 - (low - lowOf(rig, s.M, [p.id])) / (rig.heightG * 0.03), 0, 1); if (w > 0) { pose[p.id] = lerp(pose[p.id] || 0, clampR(p, -s.W[p.parent]), w); ch = true; } } if (ch) { s = solve(rig, pose, root.rot); low = lowOf(rig, s.M, legs); } }
  return { pose, M: s.M, low, root };
}

/* ---------- animation ---------- */
const EASE = { linear: p => p, in: p => p * p, out: p => 1 - (1 - p) * (1 - p), inOut: p => p < .5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p), step: p => p < 1 ? 0 : 1 };
const ROOTK = ['x', 'y', 'rot', 'scale'];
function alias(ch) { ch = String(ch); if (ch === 'neck' || ch === 'head') return 'neck.center'; if (ch === 'waist' || ch === 'body') return 'waist.center'; return ch; }
function compile(a) {
  const kfs = (Array.isArray(a.keyframes) ? a.keyframes : []).filter(k => k && isFinite(+k.t)).map(k => Object.assign({}, k, { t: +k.t })).sort((x, y) => x.t - y.t);
  const c = { title: String(a.title || 'Untitled').slice(0, 60), duration: 0, loop: a.loop !== false, energy: ['subtle', 'gesture', 'expressive'].includes(a.energy) ? a.energy : 'gesture', followThrough: a.followThrough === true, tracks: {}, root: { x: [], y: [], rot: [], scale: [], flip: [], jump: [] }, bounce: [] };
  for (const k of kfs) {
    const ease = EASE[k.ease] ? k.ease : 'inOut';
    for (const ch in (k.pose || {})) { const v = +k.pose[ch]; if (!isFinite(v)) continue; (c.tracks[alias(ch)] = c.tracks[alias(ch)] || []).push({ t: k.t, v, ease }); }
    if (k.root && typeof k.root === 'object') { for (const r of ROOTK) if (isFinite(+k.root[r]) && k.root[r] !== null && k.root[r] !== undefined) c.root[r].push({ t: k.t, v: +k.root[r], ease }); c.root.flip.push({ t: k.t, v: k.root.flip ? 1 : 0, ease: 'step' }); c.root.jump.push({ t: k.t, v: k.root.jump ? 1 : 0, ease: 'step' }); }
  }
  c.duration = clamp(num(+a.duration, kfs.length ? kfs[kfs.length - 1].t : 2) || 2, 0.2, 60);
  return c;
}
function decompile(c) {
  const times = new Set(); for (const ch in c.tracks) c.tracks[ch].forEach(k => times.add(k.t)); for (const r in c.root) c.root[r].forEach(k => times.add(k.t));
  const r2 = v => Math.round(v * 100) / 100;
  const keyframes = [...times].sort((a, b) => a - b).map(t => {
    const kf = { t: r2(t) }, pose = {}, root = {}; let ease = null;
    for (const ch in c.tracks) { const k = c.tracks[ch].find(k => k.t === t); if (k) { pose[ch] = Math.round(k.v * 10) / 10; ease = ease || k.ease; } }
    for (const r of ROOTK) { const k = c.root[r].find(k => k.t === t); if (k) { root[r] = Math.round(k.v * 1000) / 1000; ease = ease || k.ease; } }
    const j = c.root.jump.find(k => k.t === t); if (j && j.v) root.jump = true; const f = c.root.flip.find(k => k.t === t); if (f && f.v) root.flip = true;
    if (ease && ease !== 'inOut') kf.ease = ease; kf.pose = pose; if (Object.keys(root).length) kf.root = root; return kf;
  });
  return { title: c.title, duration: c.duration, loop: c.loop, energy: c.energy, followThrough: c.followThrough || undefined, keyframes };
}
function sampleTrack(tr, t, over) {
  if (!tr || !tr.length) return null; if (t <= tr[0].t) return tr[0].v; const last = tr[tr.length - 1]; if (t >= last.t) return last.v;
  let i = 1; while (tr[i].t < t) i++; const a = tr[i - 1], b = tr[i], p = (t - a.t) / Math.max(1e-6, b.t - a.t); let e = (EASE[b.ease] || EASE.inOut)(p);
  if (over && b.ease !== 'step') { const d = Math.abs(b.v - a.v); if (d > 12) { const w = clamp(d * 0.12, 0, 8) / d / 0.1, q = p - 1, back = 1 + 2.70158 * q * q * q + 1.70158 * q * q; e = lerp(e, back, clamp(w, 0, 1)); } }
  return a.v + (b.v - a.v) * e;
}
/* Rule 3 lags in seconds, added on playback unless the Director wrote its own. */
function lagFor(rig, p) { const r = p.role; if (r === 'elbow' || r === 'knee') return 0.08; if (r === 'wrist' || r === 'ankle' || r === 'head') return 0.14; if (r === 'neck') return 0.10; if (r === 'shoulder' && !rig.chan['elbow.' + p.side]) return 0.06; if (r === 'extra') return 0.12; return 0; }
function poseAt(c, rig, t) {
  const dur = c.duration, wrap = x => c.loop ? ((x % dur) + dur) % dur : clamp(x, 0, dur); t = wrap(t);
  const auto = !c.followThrough, pose = {};
  const val = (p, tt) => { const tr = c.tracks[rig.chanOf[p.id]]; if (!tr) return null; return sampleTrack(tr, wrap(tt - (auto ? lagFor(rig, p) : 0)), auto && !!CHAIN_PARENT[p.role]); };
  for (const p of rig.order) {
    let v = val(p, t);
    if (v === null) { v = 0; const par = p.parent && rig.byId[p.parent]; if (auto && par && (CHAIN_PARENT[p.role] || p.role === 'extra')) { const lag = lagFor(rig, p), a = val(par, t - lag), b = val(par, t); if (a !== null && b !== null) v = 0.6 * (a - b); else if (p.role === 'extra' && c.tracks['waist.center']) v = 0; } }
    pose[p.id] = clampR(p, v);
  }
  const R = c.root, g = (k, d) => { const v = sampleTrack(R[k], t); return v === null ? d : v; };
  let jump = false; if (R.jump.length) { let i = 0; while (i < R.jump.length && R.jump[i].t <= t) i++; jump = !!((R.jump[i - 1] && R.jump[i - 1].v) || (R.jump[i] && R.jump[i].v)); }
  let lift = Math.max(0, (REST_Y - g('y', REST_Y)) / CHAR_H); if (!jump) lift = Math.min(lift, BOUNCE_CAP);
  if (c.bounce.length) lift += clamp(sampleTrack(c.bounce, t) || 0, 0, BOUNCE_CAP);
  let flip = false; for (const k of R.flip) if (k.t <= t) flip = !!k.v;
  return { pose, root: { x: clamp(g('x', 0.5), -0.2, 1.2), lift, rot: clamp(g('rot', 0), -180, 180), scale: clamp(g('scale', 1), 0.3, 2), flip, jump } };
}
function fullPose(c, rig, t) { const r = poseAt(c, rig, t); return finalize(rig, r.pose, r.root, r.root.lift < 0.03); }

/* Rule 1: fold channels for joints this rig lacks into the nearest parent. */
function retarget(c, rig) {
  const notes = [], has = ch => !!rig.chan[ch];
  if (has('head.center') && c.tracks['neck.center'] && !c.tracks['head.center']) { c.tracks['head.center'] = c.tracks['neck.center'].map(k => ({ t: k.t, v: k.v * 0.5, ease: k.ease })); c.tracks['neck.center'].forEach(k => { k.v *= 0.5; }); }
  const step = (child, parent, side, f, what) => {
    const ch = child + '.' + side, pch = parent + '.' + side, tr = c.tracks[ch]; if (!tr || has(ch)) return;
    const nz = tr.filter(k => Math.abs(k.v) > 1), mean = nz.length ? nz.reduce((a, k) => a + k.v, 0) / nz.length : 0, ptr = c.tracks[pch] || [];
    const times = [...new Set(tr.map(k => k.t).concat(ptr.map(k => k.t)))].sort((a, b) => a - b);
    c.tracks[pch] = times.map(t => { const kc = tr.find(k => k.t === t), kp = ptr.find(k => k.t === t); return { t, v: (sampleTrack(ptr, t) || 0) + f(sampleTrack(tr, t) || 0, mean), ease: (kc || kp).ease }; });
    delete c.tracks[ch]; notes.push(`${ch} ${what} ${pch}`);
  };
  for (const side of ['left', 'right']) {
    step('wrist', 'elbow', side, (v, m) => clamp((v - m) * 0.4, -12, 12), 'becomes an overshoot on');
    step('elbow', 'shoulder', side, (v, m) => { const w = m ? clamp(Math.abs(v) / (0.5 * Math.abs(m)), 0, 1) : 0; return w * ((v - m) + 0.5 * m); }, 'folds into');
    const an = 'ankle.' + side; if (c.tracks[an] && !has(an)) { const tr = c.tracks[an]; for (const k of tr) { const lift = Math.abs(k.v) / 30 * 0.015, e = c.bounce.find(b => b.t === k.t); if (e) e.v = Math.max(e.v, lift); else c.bounce.push({ t: k.t, v: lift, ease: 'inOut' }); } c.bounce.sort((a, b) => a.t - b.t); delete c.tracks[an]; notes.push(`${an} becomes a root bounce`); }
    step('knee', 'hip', side, v => -0.3 * v, 'folds into');
  }
  if (c.tracks['neck.center'] && !has('neck.center')) { const tr = c.tracks['neck.center']; c.root.rot = tr.map(k => ({ t: k.t, v: (sampleTrack(c.root.rot, k.t) || 0) + 0.2 * k.v, ease: k.ease })); delete c.tracks['neck.center']; notes.push('neck.center becomes a body rotation'); }
  return notes;
}
const BAND = { expressive: { shoulder: [[.7, .9], [.5, .7], [.4, .6]], elbow: [null, [.4, .6], [.4, .6]], wrist: [null, null, [.3, .5]], hip: [[.3, .5], [.25, .4], [.2, .35]], knee: [null, [.3, .5], [.3, .5]] } };
function bandFor(role, tier, energy) { if (energy === 'subtle') return [.05, .15]; if (energy === 'gesture') return [.3, .5]; const b = BAND.expressive[role]; return b && b[tier - 1]; }
function peaks(c, rig) {
  const t = tiers(rig), out = [];
  for (const role of ['shoulder', 'elbow', 'wrist', 'hip', 'knee']) { let pk = 0, any = false; for (const side of ['left', 'right']) { const tr = c.tracks[role + '.' + side]; if (tr && rig.chan[role + '.' + side]) { any = true; for (const k of tr) pk = Math.max(pk, Math.abs(k.v)); } } if (!any) continue; const tier = 'hipkneeankle'.includes(role) ? t.legs : t.arms, band = bandFor(role, tier, c.energy), frac = pk / Math.max(...RANGE[role].map(Math.abs)); out.push({ role, tier, frac, band }); }
  return out;
}
/* Director contract: check an animation against the rig before it plays. */
function checkAnimation(json, rig) {
  const c = compile(json), notes = [], total = Math.max(1, Object.keys(c.tracks).length); let fixed = 0;
  const folded = retarget(c, rig); if (folded.length) { fixed += folded.length; notes.push('Folded for this rig: ' + folded.join('; ') + '.'); }
  for (const ch of Object.keys(c.tracks)) { if (!rig.chan[ch]) { delete c.tracks[ch]; fixed++; notes.push(`Dropped unknown joint "${ch}".`); } }
  const clamped = []; for (const ch in c.tracks) { const p = rig.chan[ch]; let hit = false; for (const k of c.tracks[ch]) { const v = clamp(k.v, p.range[0], p.range[1]); if (Math.abs(v - k.v) > 0.5) hit = true; k.v = v; } if (hit) { clamped.push(ch); fixed++; } }
  if (clamped.length) notes.push('Clamped to joint range: ' + clamped.join(', ') + '.');
  const pk = peaks(c, rig).filter(p => p.band); if (pk.length && !json.exact) { const best = Math.max(...pk.map(p => p.frac / p.band[0])); if (best < 0.4 && best > 0.001) { const k = Math.min(1 / best, 8); for (const ch in c.tracks) { const p = rig.chan[ch]; for (const key of c.tracks[ch]) key.v = clamp(key.v * k, p.range[0], p.range[1]); } notes.push('Scaled for clarity.'); c.scaled = true; } }
  if (c.loop) { let closed = false; const fix = tr => { if (!tr.length) return; const f = tr[0], l = tr[tr.length - 1]; if (Math.abs(l.v - f.v) > 3 || (l.t < c.duration - 1e-3 && Math.abs(l.v - f.v) > 0.01)) { if (l.t >= c.duration - 1e-3) c.duration = l.t + 0.4; tr.push({ t: c.duration, v: f.v, ease: 'inOut' }); closed = true; } }; for (const ch in c.tracks) fix(c.tracks[ch]); for (const r of ROOTK) fix(c.root[r]); if (closed) notes.push('Closed the loop with a final keyframe.'); }
  return { anim: c, notes, fixedFrac: fixed / total, peaks: peaks(c, rig) };
}

/* ---------- templates, authored at Tier 3 in lift/bend-positive units ---------- */
const TPL = {
  idle: { title: 'Idle', duration: 4, energy: 'subtle', k: [[0, {}], [2, { 'shoulder.both': 7, 'elbow.both': 6, neck: 3, waist: 1.5 }], [4, {}]] },
  wave: { title: 'Wave hello', duration: 3.2, energy: 'gesture', k: [[0, {}], [.6, { 'shoulder.right': 90, 'elbow.right': 50, neck: -6 }, 'out'], [1.0, { 'shoulder.right': 90, 'elbow.right': 70, 'wrist.right': 22 }], [1.4, { 'shoulder.right': 90, 'elbow.right': 30, 'wrist.right': -22 }], [1.8, { 'shoulder.right': 90, 'elbow.right': 70, 'wrist.right': 22 }], [2.2, { 'shoulder.right': 90, 'elbow.right': 30, 'wrist.right': -22 }], [2.6, { 'shoulder.right': 90, 'elbow.right': 50, 'wrist.right': 0, neck: -6 }], [3.2, {}]] },
  walk: { title: 'Walk in place', duration: 1.6, energy: 'gesture', k: [[0, {}], [.4, { 'hip.left': 30, 'knee.left': 45, 'ankle.left': -12, 'shoulder.right': 20, 'elbow.right': 15, 'shoulder.left': -12, waist: -2.5 }], [.8, { 'ankle.left': 10 }], [1.2, { 'hip.right': 30, 'knee.right': 45, 'ankle.right': -12, 'shoulder.left': 20, 'elbow.left': 15, 'shoulder.right': -12, waist: 2.5 }], [1.6, { 'ankle.right': 10 }]], end: {} },
  jump: { title: 'Jump', duration: 2.2, energy: 'expressive', k: [[0, {}], [.45, { 'hip.both': 25, 'knee.both': 60, 'ankle.both': 15, 'shoulder.both': -18, 'elbow.both': 20 }, 'out'], [.65, { 'ankle.both': -25, 'shoulder.both': 150, 'elbow.both': 10 }, 'out', { y: REST_Y - 0.11, jump: true }], [.85, { 'shoulder.both': 150, 'ankle.both': -25, 'hip.both': 8 }, 'out', { y: REST_Y - 0.13, jump: true }], [1.15, { 'hip.both': 25, 'knee.both': 60, 'ankle.both': 15, 'shoulder.both': 60, 'elbow.both': 25 }, 'in', { y: REST_Y }], [1.6, {}, 'out'], [2.2, {}]] },
  bow: { title: 'Bow', duration: 3, loop: false, energy: 'gesture', k: [[0, {}], [1.0, { waist: 20, neck: 15, 'shoulder.both': -10, 'elbow.both': 45, 'wrist.right': 20 }], [1.7, { waist: 20, neck: 15, 'shoulder.both': -10, 'elbow.both': 45, 'wrist.right': 20 }], [2.6, {}], [3, {}]] },
  point: { title: 'Point', duration: 2.6, loop: false, energy: 'gesture', k: [[0, {}], [.5, { 'shoulder.right': 80, 'elbow.right': 30, neck: -8 }, 'out'], [.9, { 'shoulder.right': 92, 'elbow.right': 0, 'wrist.right': 12, neck: -8 }, 'out'], [1.9, { 'shoulder.right': 92, 'elbow.right': 0, 'wrist.right': 12, neck: -8 }], [2.6, {}]] },
  dance: { title: 'Little dance', duration: 4, energy: 'expressive', k: [[0, {}],
    [.5, { 'shoulder.right': 90, 'elbow.right': 70, 'wrist.right': 18, 'shoulder.left': 25, 'elbow.left': 40, waist: 6, neck: -8, 'hip.left': 24, 'knee.left': 55 }, 'out', { y: REST_Y - 0.012 }],
    [1, { 'shoulder.left': 90, 'elbow.left': 70, 'wrist.left': 18, 'shoulder.right': 25, 'elbow.right': 40, waist: -6, neck: 8, 'hip.right': 24, 'knee.right': 55 }, 'out', { y: REST_Y }],
    [1.5, { 'shoulder.both': 90, 'elbow.both': 30, 'wrist.both': -18, 'hip.both': 14, 'knee.both': 45 }, 'out', { y: REST_Y - 0.012 }],
    [2, { 'shoulder.both': 35, 'elbow.both': 70, 'ankle.both': -12 }, 'out', { y: REST_Y }],
    [2.5, { 'shoulder.left': 90, 'elbow.left': 70, 'wrist.left': 18, 'shoulder.right': 25, 'elbow.right': 40, waist: -6, neck: 8, 'hip.right': 24, 'knee.right': 55 }, 'out', { y: REST_Y - 0.012 }],
    [3, { 'shoulder.right': 90, 'elbow.right': 70, 'wrist.right': 18, 'shoulder.left': 25, 'elbow.left': 40, waist: 6, neck: -8, 'hip.left': 24, 'knee.left': 55 }, 'out', { y: REST_Y }],
    [3.5, { 'shoulder.both': 90, 'elbow.both': 30, 'wrist.both': -18, 'hip.both': 14, 'knee.both': 45 }, 'out', { y: REST_Y - 0.012 }], [4, {}, 'inOut', { y: REST_Y }]] }
};
const TPL_CH = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
function template(name) {
  const T = TPL[name]; if (!T) return null;
  const keyframes = T.k.map(([t, n, ease, root]) => {
    const pose = {}; for (const r of TPL_CH) for (const s of ['left', 'right']) pose[r + '.' + s] = 0; pose['neck.center'] = 0; pose['waist.center'] = 0;
    for (const key in n) { const [role, side] = alias(key).split('.'); if (side === 'both') { pose[role + '.left'] = n[key] * sgn(role, 'left'); pose[role + '.right'] = n[key] * sgn(role, 'right'); } else pose[role + '.' + side] = n[key] * sgn(role, side); }
    const kf = { t, pose, root: Object.assign({ x: 0.5, y: REST_Y }, root) }; if (ease) kf.ease = ease; return kf;
  });
  return { title: T.title, duration: T.duration, loop: T.loop !== false, tier: 3, energy: T.energy, keyframes };
}
function matchTemplate(text) { const t = String(text).toLowerCase(); const m = [['wave', /wav|hello|greet|\bhi\b/], ['walk', /walk|march|step/], ['jump', /jump|hop|leap/], ['bow', /\bbow/], ['point', /point/], ['dance', /danc|groov|boogie|cheer/], ['idle', /idle|breath|rest|stand/]].find(([, re]) => re.test(t)); return m ? m[0] : null; }

/* ---------- prompts ---------- */
function directorPrompt(rig, history, text, current) {
  const t = tiers(rig), pct = b => b ? `${b[0] * 100}-${b[1] * 100}%` : 'n/a';
  const A = { 1: ['Wave: shoulder up to 120, swing +-20.', 'Point: straight arm to the target.', 'Bow: body rotates 20, head 15.'], 2: ['Wave: shoulder 90, elbow swings 30 to 70.', 'Point: slight elbow bend, then straighten.', 'Bow: body 20, head 15, elbows bend in front.'], 3: ['Wave: shoulder 90, elbow swings 30 to 70, wrist flick.', 'Point: elbow straightens, wrist aims the hand.', 'Bow: body 20, head 15, elbows bend, a hand turns at the wrist.'] }[t.arms || 1];
  const Lg = { 1: ['Walk in place: one hip lifts 25 to 35 while the other leg stands, then swap; arms counter-swing 20.', 'Jump: hips splay 40 for the crouch, launch 15% up, arms lift to 150.', 'Dance: big shoulder lifts, hip sway, bounce on the beat.'], 2: ['Walk in place: the lifting hip 30 with its knee bent 40 on the passing pose; elbows bend 15.', 'Jump: knees bend 60 on the crouch and the landing.', 'Dance: add elbow pumps and knee bounces.'], 3: ['Walk in place: as Tier 2 plus heel strike and toe push-off at the ankle.', 'Jump: knees 60; ankles extend at launch and flex on landing.', 'Dance: add wrist rolls and heel taps.'] }[t.legs || 1];
  return `You are the Director of Animation Studio. You animate ONE jointed 2D cut-out puppet, seen from the front, by writing keyframes. Reply with a single JSON object and nothing else.

${rigSpec(rig)}

HOW TO WRITE MOTION
- Decide the intent first, then map it onto the joints this rig has. Use only the channel names listed above.
- Rule 1, fold missing joints into the parent: no elbow, the shoulder oscillates +-20 around the raised angle and a reach is a straight-arm lift; no wrist, the elbow or shoulder overshoots 8 to 12 and settles; no knee, the hip swings the whole leg and a crouch is a wide hip splay; no ankle, a small root bounce at each foot contact; no neck, a body rotation of 3 to 6.
- Rule 2, share of each joint's range for an expressive move (dance, cheer, big wave) on this rig: shoulder ${pct(bandFor('shoulder', t.arms || 1, 'expressive'))}, elbow ${pct(bandFor('elbow', t.arms || 1, 'expressive'))}, wrist ${pct(bandFor('wrist', t.arms || 1, 'expressive'))}, hip ${pct(bandFor('hip', t.legs || 1, 'expressive'))}, knee ${pct(bandFor('knee', t.legs || 1, 'expressive'))}. Subtle moves use 5-15%, ordinary gestures 30-50%.
- Rule 3: do not write follow-through lags or overshoot; the app adds them from the joint roles.
- Rule 4: the app keeps the feet on the floor. Leave root.y at ${REST_Y} except for a small bounce (no lower than ${(REST_Y - 0.018).toFixed(3)}) or a jump. For a jump set root.jump true on the airborne keyframes with root.y near ${(REST_Y - 0.11).toFixed(2)}.
- Signs: lift= and bend= give the sign that raises or bends each joint. Elbows turn both ways; the bend= sign is the natural forward bend. Knees are one-way: their range has one end at 0; stay inside it.
- waist.center leans the upper body while the legs stay planted. root.rot tilts the whole figure. root.x moves it across the stage (0 to 1).
- On this rig. ${A.join(' ')} ${Lg.join(' ')}

FORMAT
{"say":"one short line to the user","title":"...","duration":4,"loop":true,"tier":${t.overall},"energy":"subtle|gesture|expressive","keyframes":[{"t":0,"pose":{"shoulder.right":0},"root":{"x":0.5,"y":${REST_Y}}},{"t":1.0,"ease":"out","pose":{"shoulder.right":-125}}]}
- ease is linear, in, out, inOut or step and shapes the move INTO its keyframe. First keyframe t=0, last t=duration, 6 to 14 keyframes, duration 1 to 10 seconds. A loop ends on its first pose. List every joint you use in the first keyframe.
- If the user asks for ideas, reply instead with {"ideas":[{"title":"...","prompt":"a plain-words motion request"}]} holding 4 to 5 ideas that suit this character and its joints.

${current ? 'CURRENT ACTION\n' + JSON.stringify(current) + '\nThe user wants a change to this action. Keep everything they did not ask to change, keep its title unless they rename it, and reply with the whole updated action in the FORMAT above.\n\n' : ''}${history.slice(-6).map(m => (m.who === 'user' ? 'USER: ' : 'DIRECTOR: ') + m.text).join('\n')}
USER: ${text}`;
}
/* Quick changes to an action: speed, size, mirror, loop. Returns a new action. */
function tweak(json, op) {
  const a = JSON.parse(JSON.stringify(json)), ks = Array.isArray(a.keyframes) ? a.keyframes : [], ts = op === 'faster' ? 0.8 : op === 'slower' ? 1.25 : 1, as = op === 'bigger' ? 1.2 : op === 'smaller' ? 0.8 : 1, r3 = v => Math.round(v * 1000) / 1000;
  if (op === 'loop') a.loop = a.loop === false;
  a.duration = r3((+a.duration || (ks.length ? +ks[ks.length - 1].t : 2)) * ts);
  for (const k of ks) {
    k.t = r3(k.t * ts); const pose = {};
    for (const ch in (k.pose || {})) { let v = +k.pose[ch] * as, name = alias(ch); if (op === 'mirror') { v = -v; name = /\.left$/.test(name) ? name.replace(/left$/, 'right') : /\.right$/.test(name) ? name.replace(/right$/, 'left') : name; } if (isFinite(v)) pose[name] = Math.round(v * 10) / 10; }
    k.pose = pose;
    if (k.root) { if (as !== 1 && isFinite(+k.root.y)) k.root.y = r3(REST_Y - (REST_Y - k.root.y) * as); if (op === 'mirror') { if (isFinite(+k.root.x)) k.root.x = r3(1 - k.root.x); if (isFinite(+k.root.rot)) k.root.rot = -k.root.rot; } }
  }
  return a;
}
function matchTweak(text) { const t = String(text).toLowerCase(); const m = [['faster', /fast|quick|speed up/], ['slower', /slow/], ['bigger', /bigger|larger|more|wider|higher/], ['smaller', /smaller|less|subtle|gentl/], ['mirror', /mirror|other (arm|hand|side|leg)|flip|swap/], ['loop', /loop|repeat|once/]].find(([, re]) => re.test(t)); return m ? m[0] : null; }
/* Timeline: join actions end to end into one animation, with a short blend between them. */
/* Each step has a start position (x, or null for "where the previous step started") and an optional wait before it. While a step plays, the character travels to the next step's start position. */
function concat(items, loop, startX) {
  const gap = 0.25, cs = items.map(it => ({ c: compile(it.json), rep: clamp((it.repeat | 0) || 1, 1, 8), x: typeof it.x === 'number' && isFinite(it.x) ? clamp(it.x, 0, 1) : null, w: clamp(num(+it.wait, 0), 0, 60) })), U = new Set(), kfs = [], spans = [], r3 = v => Math.round(v * 1000) / 1000; let t0 = 0, prev = typeof startX === 'number' && isFinite(startX) ? clamp(startX, 0, 1) : 0.5;
  const starts = cs.map(x => (prev = x.x === null ? prev : x.x));
  cs.forEach(x => Object.keys(x.c.tracks).forEach(ch => U.add(ch)));
  cs.forEach(({ c, rep, w }, i) => {
    const from = starts[i], to = i + 1 < cs.length ? starts[i + 1] : from, hold0 = w > 0 && !kfs.length;
    if (w > 0) { if (kfs.length) kfs.push(Object.assign({}, kfs[kfs.length - 1], { t: r3(t0 + w - gap), ease: 'linear' })); t0 += w; }
    const start = t0, total = c.duration * rep + (c.loop ? 0 : gap * (rep - 1));
    for (let r = 0; r < rep; r++) {
      const flag = (arr, lt) => { let v = 0; for (const k of arr) if (k.t <= lt + 1e-6) v = k.v; return !!v; };
      const px = lt => { const own = sampleTrack(c.root.x, lt); return r3(lerp(from, to, clamp((t0 + lt - start) / total, 0, 1)) + (own === null ? 0 : own - 0.5)); };
      const full = (lt, ease) => { const pose = {}; for (const ch of U) pose[ch] = Math.round((sampleTrack(c.tracks[ch], lt) || 0) * 10) / 10; const g = (k, d) => { const v = sampleTrack(c.root[k], lt); return v === null ? d : r3(v); }; const kf = { t: r3(t0 + lt), pose, root: { x: px(lt), y: g('y', REST_Y), rot: g('rot', 0), scale: g('scale', 1), flip: flag(c.root.flip, lt), jump: flag(c.root.jump, lt) } }; if (ease) kf.ease = ease; return kf; };
      const seam = c.loop && r > 0; let endEase; if (!seam) { const k0 = full(0); if (hold0 && r === 0) kfs.push(Object.assign({}, k0, { t: 0 })); kfs.push(k0); }
      for (const k of decompile(c).keyframes) { if (k.t <= 1e-6) continue; if (k.t >= c.duration - 1e-6) { endEase = k.ease; continue; } const o = { t: r3(t0 + k.t), pose: k.pose, root: Object.assign({}, k.root, { x: px(k.t), flip: flag(c.root.flip, k.t), jump: flag(c.root.jump, k.t) }) }; if (k.ease) o.ease = k.ease; kfs.push(o); }
      kfs.push(full(c.duration, endEase)); t0 += c.duration + (c.loop && r < rep - 1 ? 0 : gap);
    }
    spans.push({ start: r3(start), end: r3(t0 - gap), x: from });
  });
  return { title: 'Timeline', duration: r3(Math.max(0.3, t0 - gap)), loop: !!loop, energy: 'subtle', exact: true, keyframes: kfs, spans, marks: spans.map(x => x.end) };
}
function revisePrompt(prompt, notes) { return prompt + `\n\nYour last reply needed these fixes before it could play: ${notes.join(' ')} Write it again so that none are needed. JSON only.`; }
const SHAPE_DOC = `Shapes use a 1000-unit grid, y down: {"t":"e","cx":0,"cy":0,"rx":40,"ry":30,"rot":0,"f":"#rrggbb"} ellipse; {"t":"c","cx":0,"cy":0,"r":20,"f":"#rrggbb"} circle; {"t":"r","x":0,"y":0,"w":80,"h":40,"r":10,"f":"#rrggbb"} rounded rectangle; {"t":"p","pts":[[0,0],[40,0],[20,30]],"smooth":false,"f":"#rrggbb"} polygon; {"t":"k","x1":0,"y1":0,"x2":50,"y2":0,"w":20,"f":"#rrggbb"} capsule; {"t":"l","pts":[[0,0],[10,8],[20,0]],"w":5,"s":"#rrggbb"} line. Add "s":"none" for no outline.`;
function designPrompt(desc) {
  return `You are the character designer of Animation Studio. Design ONE front-facing 2D cut-out puppet for this request and reply with a single JSON object, nothing else.

REQUEST: ${desc}

The app paints the puppet from your plan as layered vector pieces in a symmetrical A-pose (arms 30 degrees from the body, legs apart) and rigs it. You choose the look and the joint tier.
Joint tiers: 1 = neck, shoulders, hips (simple drawings, plush toys, chunky mascots, robots with straight limbs). 2 = adds elbows and knees (most people and upright animals). 3 = adds wrists and ankles (detailed humans, puppets, characters whose hands and feet act). Arms and legs may differ.

FORMAT
{"name":"short name","notes":"one line on the character","tier":{"arms":2,"legs":2,"why":"one sentence"},
 "colors":{"main":"#skin or fur","body":"#torso or clothing","belly":"#lighter patch","limbs":"#arms","legs":"#legs","hands":"#","feet":"#","outline":"#dark line colour","eyes":"#","accent":"#"},
 "head":{"shape":"round|oval|square","w":240,"h":215,"ears":"none|bear|cat|bunny|antenna","snout":false,"eyes":"dot|big|visor","mouth":"smile|line|none","hair":"#colour or null"},
 "body":{"shape":"round|rect","w":260,"h":310,"belly":false},
 "limbs":{"arm":56,"leg":64,"armLen":250,"legLen":240,"square":false},
 "tail":"none|cat|stub|fluffy",
 "decorations":[{"on":"head|body","shapes":[ ... ]}],
 "environment":{"name":"where this character lives","sky":["#top","#bottom"],"ground":"#","light":"#tint of the light","props":[ ... ]}}
- Sizes are in the 1000-unit grid: head w 170-300, h 160-280; body w 180-340, h 220-380; arm and leg width 30-90; armLen 200-300; legLen 180-300.
- Decorations are accessories and details (scarf, hat, buttons, hair bun, nose, belt, tutu). Each sits entirely on ONE piece and never crosses a joint. Coordinates are relative to that piece's centre (0,0): the head spans about -w/2..w/2 and -h/2..h/2, the body likewise. Up to 8 shapes per piece.
- ${SHAPE_DOC}
- Environment props are background shapes on a 1000x1000 scene grid: the floor line is at y=910, the horizon near y=700, x from -300 to 1300 so wide screens are covered. 6 to 14 props, back to front, nothing in front of the character at the centre.`;
}
function scenePrompt(rig) { return `Write the world of this character as one painted background for Animation Studio. Character: "${rig.name}". ${rig.notes || ''}\nReply with a single JSON object, nothing else:\n{"name":"...","sky":["#top","#bottom"],"ground":"#","light":"#tint of the light","props":[ ... ]}\nProps are background shapes on a 1000x1000 scene grid: the floor line is at y=910, the horizon near y=700, x from -300 to 1300 so wide and tall screens are covered. 8 to 16 props, back to front, keep the centre near the floor clear for the character.\n${SHAPE_DOC}`; }
function rigPrompt() {
  return `You rig a 2D cut-out character for Animation Studio. The picture is on a 1000x1000 grid (x right, y down, origin top-left). Reply with a single JSON object, nothing else:
{"name":"...","notes":"one line","tier":{"arms":1,"legs":1,"why":"..."},"pieces":[{"id":"body","parent":null,"role":"waist","side":"center","pivot":[500,600],"outline":[[x,y],...],"notes":""}]}
- Roles: neck, shoulder, elbow, wrist, hip, knee, ankle, waist (the root body), extra (tail, ears, wings, props). side is left, right or center AS SEEN ON SCREEN.
- Tier 1 = neck, 2 shoulders, 2 hips. Tier 2 adds elbows and knees. Tier 3 adds wrists and ankles. Only cut a joint where the picture shows the bend clearly. Hierarchy: body > head, body > upper arm > forearm > hand, body > thigh > shin > foot.
- Each outline has 8 to 16 points and fully contains its piece with a little margin. Limb outlines include fur or fabric hanging under the limb and stop short of torso clothing. Overlap neighbours slightly at each joint.
- Pivots are the joint centres. Shoulder and hip pivots sit just inside the body outline. Accessories stay on one piece.`;
}
function checkPrompt(rig) {
  return `You are the self-check of Animation Studio. Four pictures of one rigged cut-out puppet follow: 1 rest pose with labelled outlines, 2 limbs lifted, 3 limbs swung the other way, 4 lower joints bent. Look for these faults, in this order: "clothing" riding a limb, "scrap" left behind, wrong "bend" point, cut through the "face".
Current rig (1000x1000 grid): ${JSON.stringify(rig.pieces.map(p => ({ id: p.id, parent: p.parent, role: p.role, pivot: p.pivot.map(Math.round), outline: p.outline.map(q => q.map(Math.round)), editedByHand: !!p.manual })))}
Reply with a single JSON object, nothing else: {"summary":"one line","fixes":[{"id":"piece id","fault":"clothing|scrap|bend|face","pivot":[x,y],"outline":[[x,y],...],"note":"what was wrong"}]}
Give pivot and/or outline only where they change. Leave pieces edited by hand alone unless they show one of the four faults. An empty fixes list means the cuts are good.`;
}

/* ---------- parametric painter: plan -> layered vector pieces ---------- */
function buildCharacter(o) {
  o = o || {}; const col = (v, d) => COLOR.test(v) ? v : d, co = o.colors || {};
  const C = { main: col(co.main, '#b07a45'), belly: col(co.belly, '#ecd2a8'), outline: col(co.outline, '#3b2a1c'), eyes: col(co.eyes, '#1d1b1a'), accent: col(co.accent, '#c8372d') };
  C.body = col(co.body, C.main); C.limbs = col(co.limbs, C.main); C.legs = col(co.legs, C.limbs); C.hands = col(co.hands, C.limbs); C.feet = col(co.feet, C.legs);
  const h0 = o.head || {}, b0 = o.body || {}, l0 = o.limbs || {}, cl = (v, a, b, d) => clamp(num(+v, d), a, b);
  const Hd = { shape: h0.shape || 'round', w: cl(h0.w, 150, 320, 240), h: cl(h0.h, 140, 300, 215), ears: h0.ears || 'none', snout: !!h0.snout, eyes: h0.eyes || 'dot', mouth: h0.mouth || 'smile', hair: col(h0.hair, null) };
  const B = { shape: b0.shape === 'rect' ? 'rect' : 'round', w: cl(b0.w, 160, 360, 260), h: cl(b0.h, 200, 400, 310), belly: !!b0.belly };
  const L = { arm: cl(l0.arm, 26, 95, 56), leg: cl(l0.leg, 28, 100, 64), armLen: cl(l0.armLen, 180, 320, 250), legLen: cl(l0.legLen, 160, 320, 240), square: !!l0.square };
  const tr = v => clamp(Math.round(num(+v, 1)), 1, 3), ta = tr(o.tier && o.tier.arms), tl = tr(o.tier && o.tier.legs);
  const cx = 500, floor = 950, ol = C.outline, footH = 22, legA = 6 * D2R, armA = 30 * D2R;
  const hipY = floor - footH - L.legLen * Math.cos(legA), bodyBot = hipY + L.leg * 0.55, bodyCy = bodyBot - B.h / 2, bodyTop = bodyCy - B.h / 2, neckY = bodyTop + 18, headCy = neckY - Hd.h / 2 + 22;
  const halfAt = y => B.shape === 'rect' ? B.w / 2 : B.w / 2 * Math.sqrt(Math.max(0.05, 1 - Math.pow((y - bodyCy) / (B.h / 2), 2)));
  const shY = bodyTop + B.h * 0.22, shX = halfAt(shY) - L.arm * 0.3, hipX = Math.min(B.w * 0.26, halfAt(hipY) * 0.8);
  const P = [], add = (id, parent, role, side, pivot, z, shapes) => { P.push({ id, parent, role, side, pivot, z, shapes, range: defaultRange(role, side) }); return shapes; };
  const bs = [B.shape === 'rect' ? { t: 'r', x: cx - B.w / 2, y: bodyTop, w: B.w, h: B.h, r: 28, f: C.body } : { t: 'e', cx, cy: bodyCy, rx: B.w / 2, ry: B.h / 2, f: C.body }];
  if (B.belly) bs.push({ t: 'e', cx, cy: bodyCy + B.h * 0.08, rx: B.w * 0.31, ry: B.h * 0.33, f: C.belly, s: 'none' });
  add('body', null, 'waist', 'center', [cx, hipY - 8], 5, bs);
  const hs = [], hw = Hd.w, hh = Hd.h;
  if (Hd.ears === 'bear') for (const s of [-1, 1]) hs.push({ t: 'c', cx: cx + s * hw * 0.36, cy: headCy - hh * 0.38, r: hw * 0.17, f: C.main }, { t: 'c', cx: cx + s * hw * 0.36, cy: headCy - hh * 0.38, r: hw * 0.09, f: C.belly, s: 'none' });
  if (Hd.ears === 'cat') for (const s of [-1, 1]) hs.push({ t: 'p', pts: [[cx + s * hw * 0.44, headCy - hh * 0.2], [cx + s * hw * 0.4, headCy - hh * 0.72], [cx + s * hw * 0.1, headCy - hh * 0.42]], f: C.main });
  if (Hd.ears === 'bunny') for (const s of [-1, 1]) hs.push({ t: 'e', cx: cx + s * hw * 0.22, cy: headCy - hh * 0.75, rx: hw * 0.1, ry: hh * 0.4, rot: s * 8, f: C.main });
  if (Hd.ears === 'antenna') hs.push({ t: 'k', x1: cx, y1: headCy - hh * 0.5, x2: cx, y2: headCy - hh * 0.5 - 50, w: 8, f: C.outline, s: 'none' }, { t: 'c', cx, cy: headCy - hh * 0.5 - 58, r: 15, f: C.accent });
  hs.push(Hd.shape === 'square' ? { t: 'r', x: cx - hw / 2, y: headCy - hh / 2, w: hw, h: hh, r: 30, f: C.main } : { t: 'e', cx, cy: headCy, rx: hw / 2 * (Hd.shape === 'oval' ? 0.86 : 1), ry: hh / 2, f: C.main });
  if (Hd.hair) hs.push({ t: 'p', smooth: true, pts: [[cx - hw * 0.46, headCy - hh * 0.05], [cx - hw * 0.44, headCy - hh * 0.5], [cx, headCy - hh * 0.62], [cx + hw * 0.44, headCy - hh * 0.5], [cx + hw * 0.46, headCy - hh * 0.05], [cx + hw * 0.2, headCy - hh * 0.3], [cx - hw * 0.2, headCy - hh * 0.3]], f: Hd.hair });
  const eyeY = headCy - hh * 0.02, ex = hw * 0.2;
  if (Hd.eyes === 'visor') hs.push({ t: 'r', x: cx - hw * 0.34, y: eyeY - 24, w: hw * 0.68, h: 48, r: 22, f: C.eyes }, { t: 'c', cx: cx - ex, cy: eyeY, r: 9, f: C.accent, s: 'none' }, { t: 'c', cx: cx + ex, cy: eyeY, r: 9, f: C.accent, s: 'none' });
  else for (const s of [-1, 1]) { if (Hd.eyes === 'big') hs.push({ t: 'c', cx: cx + s * ex, cy: eyeY, r: 21, f: '#ffffff' }); hs.push({ t: 'c', cx: cx + s * ex, cy: eyeY, r: Hd.eyes === 'big' ? 10 : 9, f: C.eyes, s: 'none' }); }
  let my = headCy + hh * 0.24;
  if (Hd.snout) { hs.push({ t: 'e', cx, cy: headCy + hh * 0.2, rx: hw * 0.23, ry: hh * 0.19, f: C.belly, s: 'none' }, { t: 'e', cx, cy: headCy + hh * 0.11, rx: 17, ry: 12, f: C.eyes, s: 'none' }); my = headCy + hh * 0.24; }
  if (Hd.mouth === 'smile') hs.push({ t: 'l', pts: [[cx - 22, my], [cx, my + 13], [cx + 22, my]], w: 5, s: C.eyes });
  if (Hd.mouth === 'line') hs.push({ t: 'l', pts: [[cx - 20, my + 5], [cx + 20, my + 5]], w: 5, s: C.eyes, smooth: false });
  add('head', 'body', 'neck', 'center', [cx, neckY + 8], 8, hs);
  const cap = (a, b, w, f) => ({ t: 'k', x1: a[0], y1: a[1], x2: b[0], y2: b[1], w, f, sq: L.square });
  for (const sd of [-1, 1]) {
    const n = sd > 0 ? 'r' : 'l', side = sd > 0 ? 'right' : 'left', hr = Math.max(38, L.arm * 0.62);
    const S = [cx + sd * shX, shY], d = [sd * Math.sin(armA), Math.cos(armA)], at = (o2, k) => [o2[0] + d[0] * k, o2[1] + d[1] * k];
    const E = at(S, L.armLen * 0.5), Hc = at(S, L.armLen), W = at(S, L.armLen - hr * 0.8);
    const hand = L.square ? { t: 'r', x: Hc[0] - hr, y: Hc[1] - hr, w: hr * 2, h: hr * 2, r: 8, f: C.hands } : { t: 'e', cx: Hc[0], cy: Hc[1], rx: hr, ry: hr * 1.12, rot: -sd * 30, f: C.hands };
    if (ta === 1) add('arm_' + n, 'body', 'shoulder', side, S, 7, [cap(S, W, L.arm, C.limbs), hand]);
    else { add('arm_' + n + '_up', 'body', 'shoulder', side, S, 7, [cap(S, E, L.arm, C.limbs)]); if (ta === 2) add('arm_' + n + '_lo', 'arm_' + n + '_up', 'elbow', side, E, 7.1, [cap(E, W, L.arm * 0.92, C.limbs), hand]); else { add('arm_' + n + '_lo', 'arm_' + n + '_up', 'elbow', side, E, 7.1, [cap(E, W, L.arm * 0.92, C.limbs)]); add('hand_' + n, 'arm_' + n + '_lo', 'wrist', side, W, 7.2, [hand]); } }
    const Hp = [cx + sd * hipX, hipY], dl = [sd * Math.sin(legA), Math.cos(legA)], al = (o2, k) => [o2[0] + dl[0] * k, o2[1] + dl[1] * k], K = al(Hp, L.legLen * 0.5), A = al(Hp, L.legLen);
    const foot = L.square ? { t: 'r', x: A[0] - 40 + sd * 14, y: floor - 44, w: 84, h: 44, r: 8, f: C.feet } : { t: 'e', cx: A[0] + sd * 16, cy: floor - footH, rx: Math.max(56, L.leg * 0.8), ry: footH + 4, f: C.feet };
    if (tl === 1) add('leg_' + n, 'body', 'hip', side, Hp, 3, [cap(Hp, A, L.leg, C.legs), foot]);
    else { add('leg_' + n + '_up', 'body', 'hip', side, Hp, 3, [cap(Hp, K, L.leg, C.legs)]); if (tl === 2) add('leg_' + n + '_lo', 'leg_' + n + '_up', 'knee', side, K, 3.1, [cap(K, A, L.leg * 0.92, C.legs), foot]); else { add('leg_' + n + '_lo', 'leg_' + n + '_up', 'knee', side, K, 3.1, [cap(K, A, L.leg * 0.92, C.legs)]); add('foot_' + n, 'leg_' + n + '_lo', 'ankle', side, A, 3.2, [foot]); } }
  }
  if (o.tail && o.tail !== 'none') { const T0 = [cx + B.w * 0.3, hipY - 25]; const sh = o.tail === 'cat' ? [{ t: 'k', x1: T0[0], y1: T0[1], x2: T0[0] + 95, y2: T0[1] - 40, w: 26, f: C.main }, { t: 'k', x1: T0[0] + 95, y1: T0[1] - 40, x2: T0[0] + 120, y2: T0[1] - 140, w: 24, f: C.main }] : o.tail === 'fluffy' ? [{ t: 'e', cx: T0[0] + 80, cy: T0[1] - 50, rx: 85, ry: 50, rot: -35, f: C.main }] : [{ t: 'c', cx: T0[0] + 38, cy: T0[1] + 5, r: 34, f: C.main }]; add('tail', 'body', 'extra', 'center', T0, 1, sh); P[P.length - 1].range = [-30, 30]; }
  for (const d of (Array.isArray(o.decorations) ? o.decorations : []).slice(0, 6)) { const piece = P.find(p => p.id === (d && d.on === 'head' ? 'head' : 'body')), org = piece.id === 'head' ? [cx, headCy] : [cx, bodyCy]; for (const s of (Array.isArray(d && d.shapes) ? d.shapes : []).slice(0, 10)) { const c = cleanShape(s, org[0], org[1], 420); if (c) piece.shapes.push(c); } }
  return { ol: C.outline, name: String(o.name || 'Character').slice(0, 40), notes: String(o.notes || '').slice(0, 300) + (o.tier && o.tier.why ? ' Tier: ' + String(o.tier.why).slice(0, 200) : ''), pieces: P };
}
const CAST = [
  { name: 'Plush bear', notes: 'A chunky plush toy with straight limbs.', tier: { arms: 1, legs: 1 }, colors: { main: '#c98d4f', belly: '#f0d9b0', outline: '#4a2f18' }, head: { ears: 'bear', snout: true, w: 250, h: 220 }, body: { belly: true, w: 280, h: 300 }, limbs: { arm: 66, leg: 76, armLen: 215, legLen: 190 }, tail: 'stub' },
  { name: 'Box robot', notes: 'A box robot with straight limbs.', tier: { arms: 1, legs: 1 }, colors: { main: '#9fb3c1', body: '#7f97a8', limbs: '#5c6f7d', hands: '#e8a13a', feet: '#3e4c57', outline: '#22303a', eyes: '#16242e', accent: '#3fe0c5' }, head: { shape: 'square', ears: 'antenna', eyes: 'visor', mouth: 'none', w: 230, h: 180 }, body: { shape: 'rect', w: 250, h: 290 }, limbs: { arm: 44, leg: 52, square: true, armLen: 240, legLen: 220 }, decorations: [{ on: 'body', shapes: [{ t: 'r', x: -70, y: -70, w: 140, h: 80, r: 10, f: '#22303a' }, { t: 'c', cx: -35, cy: -30, r: 12, f: '#3fe0c5', s: 'none' }, { t: 'c', cx: 5, cy: -30, r: 12, f: '#e8a13a', s: 'none' }, { t: 'c', cx: 45, cy: -30, r: 12, f: '#e2574c', s: 'none' }] }] },
  { name: 'Bruno', notes: 'A brown bear in a red knitted scarf. Arms bend, legs are straight.', tier: { arms: 2, legs: 1 }, colors: { main: '#8a5a33', belly: '#d9b88c', outline: '#33200f' }, head: { ears: 'bear', snout: true, w: 245, h: 220 }, body: { belly: true, w: 270, h: 320 }, limbs: { arm: 62, leg: 74, armLen: 250, legLen: 200 }, tail: 'stub', decorations: [{ on: 'body', shapes: [{ t: 'r', x: -100, y: -168, w: 200, h: 50, r: 24, f: '#c8372d' }, { t: 'r', x: 28, y: -140, w: 46, h: 105, r: 12, f: '#c8372d' }, { t: 'l', pts: [[34, -48], [68, -48]], w: 5, s: '#8f1f18', smooth: false }] }] },
  { name: 'Knight', notes: 'A knight in armour with a blue tabard.', tier: { arms: 2, legs: 2 }, colors: { main: '#b9c2cb', body: '#aab4be', limbs: '#98a3ae', hands: '#7b8792', feet: '#5d6872', outline: '#2a3138', eyes: '#1b2026', accent: '#f2c230' }, head: { shape: 'oval', eyes: 'visor', mouth: 'none', w: 220, h: 220 }, body: { shape: 'rect', w: 250, h: 310 }, limbs: { arm: 52, leg: 60, armLen: 255, legLen: 250 }, decorations: [{ on: 'body', shapes: [{ t: 'r', x: -62, y: -110, w: 124, h: 240, r: 14, f: '#2f6fd0' }, { t: 'p', pts: [[0, -60], [28, -10], [0, 60], [-28, -10]], f: '#f2c230' }] }, { on: 'head', shapes: [{ t: 'e', cx: 0, cy: -128, rx: 22, ry: 46, f: '#d23c3c' }] }] },
  { name: 'Upright cat', notes: 'A grey cat that stands on two legs.', tier: { arms: 2, legs: 2 }, colors: { main: '#8d9099', belly: '#e9e6df', hands: '#e9e6df', feet: '#e9e6df', outline: '#2b2c33', eyes: '#2d5a1e', accent: '#e58aa2' }, head: { ears: 'cat', snout: true, eyes: 'big', w: 250, h: 205 }, body: { belly: true, w: 220, h: 300 }, limbs: { arm: 46, leg: 52, armLen: 235, legLen: 240 }, tail: 'cat' },
  { name: 'Wooden puppet', notes: 'A Pinocchio-style wooden puppet whose hands and feet act.', tier: { arms: 3, legs: 3 }, colors: { main: '#e0b06f', body: '#d8432f', limbs: '#e0b06f', legs: '#2f5fb5', hands: '#e0b06f', feet: '#5a3a1e', outline: '#3d2812', eyes: '#1d1b1a', accent: '#f2c230' }, head: { hair: '#2b1d12', w: 215, h: 205 }, body: { shape: 'rect', w: 215, h: 280 }, limbs: { arm: 42, leg: 48, armLen: 275, legLen: 275 }, decorations: [{ on: 'head', shapes: [{ t: 'k', x1: 6, y1: 22, x2: 82, y2: 30, w: 17, f: '#e0b06f' }, { t: 'p', pts: [[-80, -92], [0, -190], [80, -92]], f: '#f2c230' }, { t: 'r', x: -95, y: -100, w: 190, h: 22, r: 10, f: '#d8432f' }] }, { on: 'body', shapes: [{ t: 'c', cx: 0, cy: -60, r: 11, f: '#f2c230' }, { t: 'c', cx: 0, cy: 0, r: 11, f: '#f2c230' }, { t: 'c', cx: 0, cy: 60, r: 11, f: '#f2c230' }] }] },
  { name: 'Ballet dancer', notes: 'A ballet dancer in a pink tutu.', tier: { arms: 3, legs: 3 }, colors: { main: '#ecc09c', body: '#ee8fb0', limbs: '#ecc09c', legs: '#f7e4ea', hands: '#ecc09c', feet: '#ee8fb0', outline: '#4a2a35', eyes: '#2a1c20' }, head: { shape: 'oval', hair: '#3a2418', w: 205, h: 205 }, body: { w: 185, h: 270 }, limbs: { arm: 36, leg: 42, armLen: 275, legLen: 290 }, decorations: [{ on: 'head', shapes: [{ t: 'c', cx: 0, cy: -122, r: 34, f: '#3a2418' }] }, { on: 'body', shapes: [{ t: 'e', cx: 0, cy: 96, rx: 185, ry: 40, f: '#f8c4d6' }, { t: 'e', cx: 0, cy: 86, rx: 150, ry: 28, f: '#fbdbe6', s: 'none' }] }] }
];
const SCENES = [
  { name: 'Meadow', sky: ['#7cc4f2', '#e3f4fb'], ground: '#79b85c', light: '#fff1c9', props: [{ t: 'c', cx: 1050, cy: 150, r: 70, f: '#ffe680', s: 'none' }, { t: 'e', cx: 120, cy: 190, rx: 150, ry: 38, f: '#ffffff', s: 'none' }, { t: 'e', cx: 700, cy: 120, rx: 120, ry: 30, f: '#ffffff', s: 'none' }, { t: 'e', cx: -80, cy: 760, rx: 520, ry: 150, f: '#5fa64b', s: 'none' }, { t: 'e', cx: 1050, cy: 780, rx: 600, ry: 170, f: '#69ad52', s: 'none' }, { t: 'r', x: -400, y: 760, w: 1800, h: 300, r: 0, f: '#79b85c', s: 'none' }, { t: 'k', x1: 60, y1: 800, x2: 60, y2: 640, w: 26, f: '#7a5230', s: 'none' }, { t: 'c', cx: 60, cy: 560, r: 110, f: '#3f8f3d', s: 'none' }] },
  { name: 'Theatre', sky: ['#2a0e14', '#5a1820'], ground: '#8a5a33', light: '#ffe2b0', props: [{ t: 'r', x: -400, y: 0, w: 520, h: 800, r: 0, f: '#8f1d24', s: 'none' }, { t: 'r', x: 880, y: 0, w: 520, h: 800, r: 0, f: '#8f1d24', s: 'none' }, { t: 'r', x: -400, y: 0, w: 1800, h: 110, r: 0, f: '#6f141b', s: 'none' }, { t: 'e', cx: 500, cy: 500, rx: 330, ry: 430, f: '#ffffff18', s: 'none' }, { t: 'r', x: -400, y: 780, w: 1800, h: 260, r: 0, f: '#8a5a33', s: 'none' }, { t: 'e', cx: 500, cy: 915, rx: 330, ry: 46, f: '#ffffff22', s: 'none' }] },
  { name: 'Night', sky: ['#0d1330', '#2a3566'], ground: '#243a44', light: '#b9c9ff', props: [{ t: 'c', cx: 780, cy: 170, r: 62, f: '#f4f1d8', s: 'none' }, { t: 'c', cx: 150, cy: 120, r: 5, f: '#ffffff', s: 'none' }, { t: 'c', cx: 340, cy: 240, r: 4, f: '#ffffff', s: 'none' }, { t: 'c', cx: 560, cy: 90, r: 5, f: '#ffffff', s: 'none' }, { t: 'c', cx: 1010, cy: 300, r: 4, f: '#ffffff', s: 'none' }, { t: 'c', cx: -90, cy: 320, r: 5, f: '#ffffff', s: 'none' }, { t: 'e', cx: 300, cy: 790, rx: 620, ry: 130, f: '#1c2f38', s: 'none' }, { t: 'r', x: -400, y: 770, w: 1800, h: 280, r: 0, f: '#243a44', s: 'none' }] },
  { name: 'Studio', sky: ['#d9dde3', '#f3f4f6'], ground: '#c6cbd3', light: '#ffffff', props: [] }
];
function cleanScene(o) { const c = (v, d) => COLOR.test(v) ? v : d; return { image: o && typeof o.image === 'string' && /^data:image\/(png|jpeg|webp);/.test(o.image) ? o.image : undefined, name: String((o && o.name) || 'Scene').slice(0, 40), sky: [c(o && o.sky && o.sky[0], '#8fc9ee'), c(o && o.sky && o.sky[1], '#e6f3fa')], ground: c(o && o.ground, '#7cb866'), light: c(o && o.light, '#ffffff'), props: (Array.isArray(o && o.props) ? o.props : []).slice(0, 24).map(s => cleanShape(s, 0, 0, 1400)).filter(Boolean).map(s => (s.s ? s : Object.assign(s, { s: 'none' }))) }; }
function drawScene(ctx, sc, W, H) {
  if (sc.img && sc.img.width) { const k = Math.max(W / sc.img.width, H / sc.img.height), w = sc.img.width * k, h = sc.img.height * k; ctx.drawImage(sc.img, (W - w) / 2, (H - h) / 2, w, h); return; }
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.78); g.addColorStop(0, sc.sky[0]); g.addColorStop(1, sc.sky[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = sc.ground; ctx.fillRect(0, H * 0.78, W, H * 0.22);
  const u = H / 1000; ctx.save(); ctx.translate(W / 2 - 500 * u, 0); ctx.scale(u, u); for (const s of sc.props) drawShape(ctx, s, null); ctx.restore();
}

/* ---------- parts sheets: prompt, piece recognition, assembly ---------- */
const SHEET = {
  simple: { label: 'Simple', n: 6, parts: 'Head with neck (one piece), torso, 2 arms, 2 legs with feet. Tail if needed.', list: '1 head with its neck attached, 1 torso, 2 whole arms with the hands attached, 2 whole legs with the feet attached', centre: ['head', 'torso'], arm: ['arm'], leg: ['leg'] },
  complex: { label: 'Complex', n: 14, parts: 'Head with neck (one piece), torso, 2 upper arms, 2 lower arms, 2 hands, 2 upper legs, 2 lower legs, 2 feet. Tail if needed.', list: '1 head with its neck attached, 1 torso, 2 upper arms, 2 lower arms, 2 hands, 2 upper legs, 2 lower legs, 2 feet', centre: ['head', 'torso'], arm: ['upper_arm', 'lower_arm', 'hand'], leg: ['upper_leg', 'lower_leg', 'foot'] }
};
function sheetSlots(type, tail) { const T = SHEET[type], s = T.centre.slice(); for (const sd of ['l', 'r']) { T.arm.forEach(a => s.push(a + '_' + sd)); T.leg.forEach(a => s.push(a + '_' + sd)); } if (tail) s.push('tail'); return s; }
function sheetType(n) { const t = { 6: ['simple', false], 7: ['simple', true], 14: ['complex', false], 15: ['complex', true] }[n]; if (t) return { type: t[0], tail: t[1], exact: true }; const type = n < 10 ? 'simple' : 'complex'; return { type, tail: n > SHEET[type].n, exact: false }; }
const STYLES = [
  ['photo', 'Photorealistic', 'a photorealistic style with natural textures and studio lighting'],
  ['film3d', '3D animated film', 'a polished 3D animated film style with soft rounded forms'],
  ['clay', 'Claymation', 'a stop-motion claymation style with handmade clay texture'],
  ['storybook', 'Painted storybook', 'a hand-painted storybook style in watercolour and gouache'],
  ['anime', 'Anime', 'a cel-shaded anime style with clean line art'],
  ['comic', 'Comic book', 'a comic book style with bold ink outlines and strong flat colour'],
  ['paper', 'Paper cut-out', 'a layered paper cut-out collage style with visible paper texture'],
  ['flat', 'Flat cartoon', 'a flat vector cartoon style with simple shapes and solid colours']
];
const VIEWS = [
  ['forward', 'Forward', 'seen from the front, with the character facing forward toward the viewer', 'each left piece mirroring its right piece'],
  ['left', 'Left', 'seen from the side, with the character facing left toward the left edge of the image', 'each left piece matching its right piece in size and style'],
  ['right', 'Right', 'seen from the side, with the character facing right toward the right edge of the image', 'each left piece matching its right piece in size and style'],
  ['backward', 'Backward', 'seen from behind, with the character facing backward away from the viewer and showing its back', 'each left piece mirroring its right piece']
];
/* Facing. A turn passes through the views in this order: forward, left, backward, right. */
const VIEW_KEYS = VIEWS.map(v => v[0]), TURN = ['forward', 'left', 'backward', 'right'], FACES = VIEW_KEYS.concat(['spin-left', 'spin-right']);
/* Which view a character shows at time tt. steps[i].face is '' (as before), a view, or a full spin; spans[i] is that step's start and end. A step's facing applies from the end of the step before it. */
function facingAt(steps, spans, tt, base) {
  let cur = VIEW_KEYS.includes(base) ? base : 'forward'; if (!spans || !spans.length) return cur; let i = spans.findIndex(x => tt <= x.end + 1e-6); if (i < 0) i = spans.length - 1;
  for (let k = 0; k <= i; k++) { const f = steps[k] && steps[k].face; if (VIEW_KEYS.includes(f)) cur = f; else if (k === i && (f === 'spin-left' || f === 'spin-right')) { const sp = spans[i], n = Math.min(4, Math.floor(clamp((tt - sp.start) / Math.max(1e-6, sp.end - sp.start), 0, 1) * 4 + 1e-9)); cur = TURN[(TURN.indexOf(cur) + (f === 'spin-left' ? n : -n) + 8) % 4]; } }
  return cur;
}
function sheetPrompts(desc, type, tail, style, keyed) { return VIEWS.map(v => sheetPrompt(desc, type, tail, style, keyed, v[0])); }
function sheetPrompt(desc, type, tail, style, keyed, facing) {
  /* Written as an exploded diagram of one figure. Image models do not count: every limb is named once and there are no count words.
     The wide bands between pieces matter most: on Spicy (Krea 2 Turbo) pieces that touch cannot be separated, while a stray extra
     arm is dropped by classifySheet. Tested on four characters in four styles. */
  const view = VIEWS.find(v => v[0] === facing) || VIEWS[0];
  const look = (STYLES.find(x => x[0] === style) || STYLES[STYLES.length - 1])[2];
  const d = String(desc || '').trim().replace(/\.+$/, '') || 'a friendly cartoon character', who = d.replace(/\s+/g, ' ').replace(/[.!?;:]+ /g, ', ');
  /* Spicy paints a front view unless the back is spelled out piece by piece, and a three-quarter view unless profile is */
  const side = { forward: 'front view', left: 'in strict side profile facing the left edge of the picture, every piece turned sideways so it shows one eye, the side of the belly and the side of each limb', right: 'in strict side profile facing the right edge of the picture, every piece turned sideways so it shows one eye, the side of the belly and the side of each limb', backward: 'seen from directly behind, every piece showing its back: the back of the head, the back and the backs of the limbs, with the face and belly hidden' }[view[0]];
  const key = keyed ? (/green|lime|emerald|frog|lizard|dragon|plant|leaf/i.test(who) ? ['magenta', 'a flat pure magenta (#FF00FF) background'] : ['green', 'a flat pure chroma-key green (#00FF00) background']) : ['background', 'a transparent background'];
  const cuts = type === 'simple' ? 'neck, shoulders and hips' : 'neck, shoulders, elbows, wrists, hips, knees and ankles';
  const legs = type === 'simple' ? 'then the legs, each one whole piece with its foot, reaching the bottom edge' : 'then the thighs, the shins and the feet reaching the bottom edge';
  const arm = type === 'simple' ? 'as one whole piece from shoulder to hand' : 'pulled apart into shoulder piece, forearm and hand';
  const mirror = view[0] === 'left' || view[0] === 'right' ? 'left and right pieces match in size and style' : 'left and right mirror each other';
  return `Puppet cut-out kit of ${who}, in ${look}, ${side}${/lighting/.test(look) ? '' : ', studio lighting'}, on ${key[1]}. Like an exploded diagram of one single figure, the body is pulled apart at the ${cuts}, with a wide band of ${key[0]} between neighbouring pieces so each piece is a separate island, and the pieces fill the whole frame from edge to edge. Down the middle: the head with neck, the torso as one long uncut piece from the collarbones to the top of the thighs with no cut at the waist, ${legs}. Beside each side of the torso hangs its arm, ${arm}, ending level with the bottom of the torso; below each arm is empty ${key[0]}.${tail ? ' The tail lies on its own in the top corner beside the head.' : ''} Rounded joint caps, ${mirror}. No text, no shadows.`;
}
function sheetLabelPrompt(slots, n) { return `This picture is a parts sheet for a 2D cut-out puppet: ${n} separate body-part pieces, each inside a numbered box. Name every piece.\nAllowed names: ${slots.join(', ')}. A name ending in _l is the piece on the LEFT half of the picture, _r the one on the right half. Use each name at most once. Use "extra" for anything that is not one of these.\nReply with a single JSON object, nothing else: {"labels":{"1":"head","2":"torso"}}`; }
/* Recognize pieces. Image models paint the kit as one figure pulled apart in place, so each piece sits near where it belongs
   on the body, but they cut it their own way: an arm can come in two to five pieces (a shoulder cap, a sleeve, a cuff), a pair
   of shorts or a belly can sit under the chest, and a raised arm can be painted above the shoulder as well as the hanging one.
   So the head and the torso come from the middle column; anything wide under the torso is a pelvis that joins it; each limb is
   then followed piece by piece from its shoulder or hip, outward and down. When a limb has more pieces than the rig has slots,
   neighbouring pieces are joined (cls.join lists them, top first); pieces painted wholly above the shoulders are left out. */
function classifySheet(comps, type, tail) {
  const T = SHEET[type], xs = comps.map(c => c.cx).sort((a, b) => a - b), n = xs.length, mid = n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const W = Math.max(...comps.map(c => c.x1)) - Math.min(...comps.map(c => c.x0)), map = {}, join = {}, used = new Set(), take = (s, c) => { if (c && !used.has(c) && !map[s]) { map[s] = c; used.add(c); return true; } return false; }, byY = (a, b) => a.cy - b.cy;
  const centre = comps.filter(c => c.x0 < mid && c.x1 > mid && Math.abs(c.cx - mid) < 0.22 * W).sort(byY);
  if (!centre.length) take('torso', comps.slice().sort((a, b) => b.area - a.area)[0]);
  else if (centre.length === 1) take('torso', centre[0]);
  else { take('head', centre[0]); const rest = centre.slice(1), big = Math.max(...rest.map(c => c.area));
    /* the torso is the piece straight under the head (unless that is a scrap); a seat painted bigger than the chest is the pelvis */
    const torso = rest[0].area >= big * 0.5 ? rest[0] : rest.slice().sort((a, b) => b.area - a.area)[0]; take('torso', torso);
    /* under the torso: a long narrow piece is a tail hanging between the legs; a wide one is the pelvis (shorts, a belly, a robe) */
    for (const c of rest.filter(c => c !== torso && c.cy > torso.cy && Math.abs(c.cx - torso.cx) < torso.w * 0.25).sort(byY)) {
      if (c.h > c.w * (tail ? 1.8 : 1.5) && c.w < torso.w * (tail ? 0.65 : 0.45)) { if (tail && !map.tail) take('tail', c); }
      else if (c.w >= torso.w * 0.35 && c.y0 < (map.pelvis || torso).y1 + torso.h * 0.4) { if (!take('pelvis', c)) { (join.pelvis = join.pelvis || [map.pelvis]).push(c); used.add(c); } } }
    if (T.centre.includes('neck')) take('neck', rest.filter(c => c !== torso && c.cy < torso.cy).pop()); }
  const torso = map.torso, rest = () => comps.filter(c => !used.has(c)), far = c => Math.abs(c.cx - mid);
  if (tail) take('tail', rest().filter(c => c.cy < torso.y0 && !(c.x0 < mid && c.x1 > mid)).sort((a, b) => far(b) - far(a))[0]);
  const low = Math.max(torso.y1, ...(join.pelvis || [map.pelvis]).filter(Boolean).map(c => c.y1));
  /* nearest gap between a point and a piece's box */
  const gap = (q, c) => Math.hypot(Math.max(c.x0 - q[0], 0, q[0] - c.x1), Math.max(c.y0 - q[1], 0, q[1] - c.y1));
  /* limbs on these sheets hang down: from the shoulder or hip, take the nearest piece, then go on from the bottom of each piece.
     The next piece must sit under the last one, not off to the side (a stray second forearm hangs beside the real one). */
  const follow = (cs, start) => { const out = []; let at = start; cs = cs.slice();
    while (cs.length) { let bi = -1, bc = Infinity; cs.forEach((c, i) => { const last = out[out.length - 1];
        if (last && (Math.abs(c.cx - at[0]) > Math.max(last.w, c.w) * 0.6 || c.y0 > at[1] + Math.max(last.h, c.h) * 0.8 || c.cy < at[1] - c.h * 0.2)) return;
        const d = gap(at, c) + Math.max(0, at[1] - c.y1) * 1.5; if (d < bc) { bc = d; bi = i; } });
      if (bi < 0) break; const c = cs.splice(bi, 1)[0]; out.push(c); at = [c.bot.cx, c.y1]; }
    return out; };
  const fit = (list, k) => { const g = list.map(c => [c]); while (g.length > k) { let bi = 0, bh = Infinity; for (let i = 0; i + 1 < g.length; i++) { const h = g[i].concat(g[i + 1]).reduce((s, c) => s + c.h, 0); if (h < bh) { bh = h; bi = i; } } g.splice(bi, 2, g[bi].concat(g[bi + 1])); } return g; };
  for (const [sd, sign] of [['l', -1], ['r', 1]]) {
    const side = rest().filter(c => (c.cx - mid) * sign > 0 && c.cy >= torso.y0); if (!side.length) continue;
    /* the arm is followed first, from the shoulder down to the hand; what is left on this side and under the chest is the leg */
    const sh = [sign < 0 ? torso.x0 : torso.x1, torso.y0 + torso.h * 0.15], hp = [torso.cx + sign * torso.w * 0.25, low];
    const arms = follow(side.filter(c => c.y0 < low + torso.h * 0.5), sh), lc = side.filter(c => !arms.includes(c) && c.y0 > torso.cy); hp[1] = Math.min(low, ...lc.map(c => c.y0)); const legs = follow(lc, hp);
    for (const [cs, slots] of [[arms, T.arm], [legs, T.leg]])
      fit(cs, slots.length).forEach((g, i) => { const s = slots[i] + '_' + sd; take(s, g[0]); if (g.length > 1) { join[s] = g; g.forEach(c => used.add(c)); } });
  }
  /* a leftover piece only stands in for the tail when the count is exact; otherwise it is a stray (an extra hand, say) */
  if (tail && !map.tail && comps.length === sheetSlots(type, tail).length + (map.pelvis ? 1 : 0)) take('tail', rest().pop());
  const exact = comps.length === sheetSlots(type, tail).length + (map.pelvis ? 1 : 0); return { map, join, extras: rest(), missing: sheetSlots(type, tail).filter(s => !map[s] && (s !== 'tail' || exact)) };
}
/* Image models paint every limb piece with an open, hollow end. A limb piece is drawn in front of the piece that hangs from it
   (upper arm over forearm), so that hollow end would show at the joint. On a parts-sheet rig each upper limb piece is therefore
   drawn without its hollow tip, and the piece behind fills the rest. Returns the cut as a point and the direction to cut away,
   or null. It follows the joints, so moving pieces or joints in the Rig tab keeps it right. */
const NEXT = { shoulder: 'elbow', elbow: 'wrist', hip: 'knee', knee: 'ankle' };
function endCut(rig, p) {
  if (!rig.sheet || !NEXT[p.role]) return null; const c = rig.pieces.find(q => q.parent === p.id && q.role === NEXT[p.role]);
  if (!c || !((c.z !== undefined ? c.z : c.layer) < (p.z !== undefined ? p.z : p.layer))) return null;
  const dx = c.pivot[0] - p.pivot[0], dy = c.pivot[1] - p.pivot[1], l = Math.hypot(dx, dy); if (l < 1) return null; const ux = dx / l, uy = dy / l;
  return tipCut(p, ux, uy);
}
/* Only the hollow tip goes. The joint sat a quarter of the piece's length in from its end (at most half its width); the cut
   sits a third of that from the joint, so the piece still overlaps the one behind it and the joint keeps its rounded shape.
   It is measured from the piece's own end, so it is the same wherever the joint point is. */
function tipCut(p, ux, uy) {
  const o = p.outline || []; if (o.length < 3) return null; let t = -Infinity, b = Infinity, w0 = Infinity, w1 = -Infinity;
  for (const q of o) { const a = q[0] * ux + q[1] * uy, w = -q[0] * uy + q[1] * ux; t = Math.max(t, a); b = Math.min(b, a); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  const k = t - Math.min((w1 - w0) * 0.5, (t - b) * 0.25) * 0.67; return [ux * k, uy * k, ux, uy];
}
/* Where a pelvis piece goes under its torso: centred under the torso's bottom, overlapping it by a little, so the two read as
   one body. Returns the shift to apply to the pelvis. */
function pelvisShift(t, pv) { const lap = Math.min(t.h, pv.h) * 0.12; return { dx: t.bot.cx - pv.top.cx, dy: t.y1 - lap - pv.y0 }; }
/* The other way round: a limb piece drawn in front of the piece it hangs from (a forearm over a fat character's belly is drawn
   in front of its upper arm) loses its own hollow top instead. */
function topCut(rig, p) {
  if (!rig.sheet || !p.parent) return null; const q = rig.pieces.find(x => x.id === p.parent); if (!q || NEXT[q.role] !== p.role) return null;
  if (!((q.z !== undefined ? q.z : q.layer) < (p.z !== undefined ? p.z : p.layer))) return null;
  const dx = p.pivot[0] - q.pivot[0], dy = p.pivot[1] - q.pivot[1], l = Math.hypot(dx, dy); if (l < 1) return null; const ux = -dx / l, uy = -dy / l;
  return tipCut(p, ux, uy);
}
/* Left and right x of a closed outline at height y. */
function hullSpan(poly, y) { if (!poly || poly.length < 3) return null; let a = Infinity, b = -Infinity; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; if ((p[1] - y) * (q[1] - y) > 0 || p[1] === q[1]) continue; const x = p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]); a = Math.min(a, x); b = Math.max(b, x); } return a < b ? [a, b] : null; }
/* Bring the pieces together: each piece's top joint moves onto its parent's socket. Four layers, torso in front. */
/* Top and bottom y of a closed outline at x. */
function hullVSpan(poly, x) { const sw = (poly || []).map(q => [q[1], q[0]]), r = hullSpan(sw, x); return r; }
/* Ball joint of a sheet piece: an unseen ball as wide as the piece's end, centred on the middle of the edge that faces its
   parent. Its centre is the joint. The ball sits inside the end of the parent piece, so the joint turns around a point hidden
   in the receiving limb. A head's ball is neck-sized: half the width of its lower end. Returns [x, y, radius]. */
function outPoint(c, dir) {
  if (dir === 'left') { const v = hullSpan(c.hull, c.left.cy), x0 = v ? v[0] : c.x0, hs = hullVSpan(c.hull, x0 + c.w * 0.06), r = Math.max(4, (hs ? hs[1] - hs[0] : c.h * 0.5) / 2); return [x0, c.left.cy, r]; }
  const x = dir === 'up' ? c.top.cx : c.bot.cx, v = hullVSpan(c.hull, x), e = v ? (dir === 'up' ? v[0] : v[1]) : (dir === 'up' ? c.y0 : c.y1), sg = dir === 'up' ? -1 : 1;
  const hs = hullSpan(c.hull, e - sg * c.h * 0.06), r = Math.max(4, Math.min((hs ? hs[1] - hs[0] : (dir === 'up' ? c.top.w : c.bot.w)) / 2 * (dir === 'down' ? 0.5 : 1), c.h * 0.35));
  return [x, e, r]; }
/* Half the width of a piece near its lower end, at most a third of its height */
function endR(c) { const v = hullVSpan(c.hull, c.bot.cx), e = v ? v[1] : c.y1, hs = hullSpan(c.hull, e - c.h * 0.06); return Math.max(4, Math.min((hs ? hs[1] - hs[0] : c.bot.w) / 2, c.h * 0.35)); }
function assembleSheet(cls, type, name) {
  const m = cls.map, T = SHEET[type], t = m.torso, place = { torso: { dx: 0, dy: 0 } }, P = [];
  const topA = c => [c.top.cx, c.y0 + Math.min(c.top.w * 0.5, c.h * 0.25)], botA = c => [c.bot.cx, c.y1 - Math.min(c.bot.w * 0.5, c.h * 0.25)];
  const hx = (t.hp.x0 + t.hp.x1) / 2, hw = t.hp.x1 - t.hp.x0, hipY = t.y1 - t.h * 0.1, neckS = [t.top.cx, t.y0 + t.h * 0.06];
  /* Legs: the hip joints sit up inside the torso, where it is still full width, so the top of each thigh tucks behind the torso;
     each thigh's outer edge lines up with the torso's side there. The narrow crotch at the bottom is not used. */
  const legY = t.y0 + t.h * 0.8, span = hullSpan(t.hull, legY) || [t.x0, t.x1];
  P.push({ id: 'torso', parent: null, role: 'waist', side: 'center', layer: 4, comp: t, d: place.torso, pivot: [hx, hipY], depth: 0 });
  const add = (slot, par, role, side, layer, anchor, socket, dir) => { const pp = place[par], at = [socket[0] + pp.dx, socket[1] + pp.dy]; place[slot] = { dx: at[0] - anchor[0], dy: at[1] - anchor[1] }; const op = outPoint(m[slot], dir || 'up'), pv = [op[0] + place[slot].dx, op[1] + place[slot].dy], ball = op[2]; const depth = P.find(q => q.id === par).depth + 1; P.push({ id: slot, parent: par, role, side, ball, layer: role === 'extra' ? 1 : role === 'neck' ? 5 : role === 'head' ? 6 : Math.max(1, 4 - depth), comp: m[slot], d: place[slot], pivot: pv, depth }); };
  const chin = c => [c.bot.cx, c.y1 - c.h * 0.1];
  /* Each hip sits where its thigh hangs on the sheet, kept inside the torso, and never closer to the middle than half a thigh,
     so the legs hang side by side instead of crossing. The narrow crotch of the torso is not used for this. */
  const hipOff = c => { const half = Math.min(c.top.w, c.w) / 2, edge = sign => (sign < 0 ? hx - span[0] : span[1] - hx); return { l: clamp(edge(-1) - half, half * 0.8, t.w * 0.4), r: clamp(edge(1) - half, half * 0.8, t.w * 0.4) }; };
  if (m.neck) { add('neck', 'torso', 'neck', 'center', 2, [m.neck.bot.cx, m.neck.y1 - m.neck.h * 0.25], neckS, 'down'); if (m.head) add('head', 'neck', 'head', 'center', 3, chin(m.head), [m.neck.top.cx, m.neck.y0 + m.neck.h * 0.25], 'down'); }
  /* the head is one piece with its neck: it turns at the base of the neck */
  else if (m.head) add('head', 'torso', 'neck', 'center', 2, botA(m.head), neckS, 'down');
  for (const [sd, sign, side] of [['l', -1, 'left'], ['r', 1, 'right']]) {
    const chains = [[T.arm, ['shoulder', 'elbow', 'wrist'], c => [sign < 0 ? t.sh.x0 + c.top.w * 0.3 : t.sh.x1 - c.top.w * 0.3, t.y0 + t.h * 0.16]], [T.leg, ['hip', 'knee', 'ankle'], c => [hx + sign * hipOff(c)[sign < 0 ? 'l' : 'r'], legY]]];
    for (const [slots, roles, first] of chains) { let prev = 'torso', i = 0; for (const s of slots) { const slot = s + '_' + sd, c = m[slot]; if (!c) continue; if (prev === 'torso') add(slot, prev, roles[i], side, i === 0 ? 2 : 3, topA(c), first(c));
        /* elbow, wrist, knee, ankle: the ball sits wholly inside the end of the piece above, as deep as the two pieces always
           overlapped, so the character keeps its proportions and the joint turns around a point inside the receiving limb */
        else { const op = outPoint(c, 'up'), pc = m[prev], v = hullVSpan(pc.hull, pc.bot.cx), inset = Math.max(Math.min(pc.bot.w * 0.5, pc.h * 0.25) + Math.min(c.top.w * 0.5, c.h * 0.25), op[2]); add(slot, prev, roles[i], side, 3, [op[0], op[1]], [pc.bot.cx, (v ? v[1] : pc.y1) - inset]); }
        prev = slot; i++; } }
  }
  if (m.tail) add('tail', 'torso', 'extra', 'center', 1, [m.tail.x0 + m.tail.w * 0.1, m.tail.left.cy], [hx + hw * 0.3, t.y1 - t.h * 0.18], 'left');
  /* A forearm that would hang behind the torso (a big belly is wider than the shoulders) is drawn in front of it, with its hand */
  for (const sd of ['l', 'r']) { const fa = P.find(p => p.id === 'lower_arm_' + sd); if (!fa) continue; const cx = fa.comp.cx + fa.d.dx, cy = fa.comp.cy + fa.d.dy, sp = hullSpan(t.hull, cy), m = fa.comp.w * 0.5;
    if (sp && cx > sp[0] + m && cx < sp[1] - m) for (const p of P) if (p.id === 'lower_arm_' + sd || p.id === 'hand_' + sd) { p.layer = 5; p.front = true; } }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of P) { x0 = Math.min(x0, p.comp.x0 + p.d.dx); y0 = Math.min(y0, p.comp.y0 + p.d.dy); x1 = Math.max(x1, p.comp.x1 + p.d.dx); y1 = Math.max(y1, p.comp.y1 + p.d.dy); }
  const s = Math.min(900 / Math.max(1, x1 - x0), 900 / Math.max(1, y1 - y0)), ox = 500 - (x0 + x1) / 2 * s, oy = 955 - y1 * s, G = (q, d) => [(q[0] + d.dx) * s + ox, (q[1] + d.dy) * s + oy], Z = { dx: 0, dy: 0 };
  return { name: String(name || 'Sheet character').slice(0, 40), notes: `${SHEET[type].label} parts-sheet rig.`, sheet: true, sheetLayers: 3, sheetType: type, pieces: P.map(p => { const o = G([p.comp.x0, p.comp.y0], p.d); return { id: p.id, parent: p.parent, role: p.role, side: p.side, layer: p.layer, front: p.front || undefined, z: p.layer - p.depth * 0.001, pivot: G(p.pivot, Z), target: p.parent ? G(p.pivot, Z) : undefined, jointSet: p.parent ? true : undefined, ball: p.ball ? +(p.ball * s).toFixed(1) : undefined, outline: p.comp.hull.map(q => G(q, p.d).map(Math.round)), tx: o[0], ty: o[1], tw: p.comp.w * s, th: p.comp.h * s, comp: p.comp, shapes: [] }; }) };
}

return { pelvisShift, endCut, topCut, REST_Y, CHAR_H, FLOOR_Y, RANGE, ROLES, clamp, lerp, sgn, defaultRange, mul, apply, rotAbout, bbox, centroid, polyArea, path, drawShape, cleanShape, prepRig, rawRig, tiers, validateRig, sanitizeRig, rigSpec, solve, lowOf, finalize, compile, decompile, sampleTrack, poseAt, fullPose, retarget, bandFor, peaks, checkAnimation, template, matchTemplate, tweak, matchTweak, concat, TPL, directorPrompt, revisePrompt, designPrompt, scenePrompt, rigPrompt, checkPrompt, buildCharacter, CAST, SCENES, convexHull, duplicatePiece, mirrorPiece, targetOf, VIEWS, VIEW_KEYS, FACES, facingAt, sheetPrompts, movePiece, descendants, pieceEnds, attachPiece, assembleRig, snapTargets, removePiece, reparentPiece, renamePiece, scalePiece, addPiece, relayer, rigEditPrompt, applyRigOps, STYLES, SHEET, sheetSlots, sheetType, sheetPrompt, sheetLabelPrompt, classifySheet, assembleSheet, cleanScene, drawScene };
})();
if (typeof module !== 'undefined') module.exports = AS;
