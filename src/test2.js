const AS = require('./engine.js'); let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const R = (cx, y0, w, h) => { const x0 = cx - w / 2, x1 = cx + w / 2, y1 = y0 + h, b = { x0, x1, w, cx }; return { x0, y0, x1, y1, w, h, cx, cy: y0 + h / 2, area: w * h, top: b, bot: b, sh: b, hp: b, left: { cy: y0 + h / 2 }, hull: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }; };
function sheet(type, tail) {
  const o = {}; const c3 = type !== 'simple';
  o.head = R(500, 40, 160, 200); o.torso = R(500, 300, 220, 280);
  for (const [sd, sg] of [['l', -1], ['r', 1]]) {
    if (type === 'simple') { o['arm_' + sd] = R(500 + sg * 350, 300, 60, 300); o['leg_' + sd] = R(500 + sg * 70, 610, 80, 330); continue; }
    o['upper_arm_' + sd] = R(500 + sg * 350, 300, 55, 120); o['lower_arm_' + sd] = R(500 + sg * 350, 440, 50, 110); o['hand_' + sd] = R(500 + sg * 350, 570, 50, 50);
    o['upper_leg_' + sd] = R(500 + sg * 70, 610, 70, 120); o['lower_leg_' + sd] = R(500 + sg * 70, 750, 60, 110); o['foot_' + sd] = R(500 + sg * 70, 880, 90, 40);
  }
  if (tail) o.tail = R(880, 50, 80, 60); return o;
}
for (const type of ['simple', 'complex']) for (const tail of [false, true]) {
  const truth = sheet(type, tail), comps = Object.values(truth).sort(() => Math.random() - .5), det = AS.sheetType(comps.length);
  ok(det.type === type && det.tail === tail && det.exact, `detect ${type} ${tail} -> ${JSON.stringify(det)} n=${comps.length}`);
  const cls = AS.classifySheet(comps, det.type, det.tail);
  for (const k in truth) ok(cls.map[k] === truth[k], `${type}/${tail} slot ${k}`); ok(!cls.missing.length && !cls.extras.length, 'missing/extras');
  const rig = AS.assembleSheet(cls, type, 'Test'); const notes = AS.validateRig(rig), t = AS.tiers(rig);
  ok(!notes.some(n => n.lvl === 'fix'), `${type} role fixes: ` + notes.filter(n => n.lvl === 'fix').map(n => n.msg).join('|'));
  const exp = { simple: [1, 1], complex: [3, 3] }[type]; ok(t.arms === exp[0] && t.legs === exp[1] && t.neck, `${type} tiers ${JSON.stringify(t)}`);
  ok(rig.zorder[rig.zorder.length - 1].id === 'head', 'head on top'); ok(new Set(rig.pieces.map(p => p.layer)).size === (type === 'simple' ? (tail ? 4 : 3) : 5), 'layers'); if (type !== 'simple') { const zi = id => rig.zorder.findIndex(p => p.id === id); ok(zi('head') > zi('torso') && zi('lower_arm_l') < zi('upper_arm_l') && zi('upper_arm_l') < zi('torso') && zi('foot_r') < zi('lower_leg_r'), 'child behind parent'); ok(rig.byId.lower_arm_l.range[0] === -145 && rig.byId.lower_arm_l.range[1] === 145, 'elbow both ways'); }
  ok(rig.byId.head.role === 'neck' && !rig.byId.neck && rig.chan['neck.center'], 'head and neck are one piece');
  ok(rig.box.x0 >= 0 && rig.box.x1 <= 1000 && rig.box.y1 <= 1000 && rig.box.y0 >= 0, 'fits ' + JSON.stringify(rig.box));
  for (const name of Object.keys(AS.TPL)) { const r = AS.checkAnimation(AS.template(name), rig); for (let i = 0; i <= 40; i++) { const f = AS.fullPose(r.anim, rig, r.anim.duration * i / 40); ok(isFinite(f.low), 'nan'); } }
  console.log(type, tail, 'pieces', rig.pieces.length, notes.map(n => n.lvl + ':' + n.msg).join(' | ').slice(0, 200));
  JSON.stringify(AS.rawRig(rig));
}
// exploded-diagram layout: arms hang close beside the torso, legs together under it
for (const type of ['simple', 'complex']) for (const tail of [false, true]) {
  const o = { head: R(500, 20, 160, 230), torso: R(500, 270, 220, 320) };
  for (const [sd, sg] of [['l', -1], ['r', 1]]) {
    if (type === 'simple') { o['arm_' + sd] = R(500 + sg * 165, 280, 60, 300); o['leg_' + sd] = R(500 + sg * 55, 610, 90, 380); continue; }
    o['upper_arm_' + sd] = R(500 + sg * 165, 280, 60, 120); o['lower_arm_' + sd] = R(500 + sg * 165, 410, 52, 110); o['hand_' + sd] = R(500 + sg * 165, 530, 56, 60);
    o['upper_leg_' + sd] = R(500 + sg * 55, 610, 90, 150); o['lower_leg_' + sd] = R(500 + sg * 55, 775, 75, 140); o['foot_' + sd] = R(500 + sg * 55, 930, 95, 50);
  }
  if (tail) o.tail = R(820, 40, 90, 70);
  const comps = Object.values(o).sort(() => Math.random() - .5), det = AS.sheetType(comps.length), cls = AS.classifySheet(comps, det.type, det.tail);
  ok(det.type === type && det.tail === tail, `close layout detect ${type} ${tail}`); for (const k in o) ok(cls.map[k] === o[k], `close layout ${type}/${tail} slot ${k}`);
  const rig = AS.assembleSheet(cls, type, 'Close'); ok(!AS.validateRig(rig).some(n => n.lvl === 'fix'), `close layout ${type} rigs cleanly`);
}
for (const f of AS.VIEW_KEYS) for (const ty of ['simple', 'complex']) { const pr = AS.sheetPrompt('a bald space alien', ty, f === 'left', 'photo', true, f); ok(!/\bexactly\b|\d+ (separate )?pieces/.test(pr) && /one single figure/.test(pr) && (pr.match(/\barms?\b/g) || []).length === 2 && !/\bneck piece\b|\bthree\b|\bfour\b/.test(pr), `exploded prompt ${ty} ${f}`); }
// a stray extra forearm and hand beside the real ones (as Spicy sometimes paints): the real arm is kept, the strays are left out
{ const o = { head: R(500, 20, 160, 230), torso: R(500, 270, 220, 320) };
  for (const [sd, sg] of [['l', -1], ['r', 1]]) { o['upper_arm_' + sd] = R(500 + sg * 240, 280, 60, 150); o['lower_arm_' + sd] = R(500 + sg * 250, 445, 52, 140); o['hand_' + sd] = R(500 + sg * 255, 600, 56, 140);
    o['upper_leg_' + sd] = R(500 + sg * 65, 610, 90, 150); o['lower_leg_' + sd] = R(500 + sg * 65, 775, 75, 140); o['foot_' + sd] = R(500 + sg * 65, 930, 95, 50); }
  const strays = [R(500 - 175, 520, 52, 140), R(500 - 175, 680, 56, 140)], comps = Object.values(o).concat(strays).sort(() => Math.random() - .5), det = AS.sheetType(comps.length), cls = AS.classifySheet(comps, det.type, det.tail);
  for (const k in o) ok(cls.map[k] === o[k], 'stray arm: slot ' + k); ok(cls.extras.length === 2 && !cls.map.tail && !cls.missing.length, 'stray arm: strays left out, no tail ' + JSON.stringify(cls.missing));
  const rig = AS.assembleSheet(cls, det.type, 'Stray'); const pv = id => rig.pieces.find(p => p.id === id).pivot[0], hl = pv('upper_leg_l'), hr = pv('upper_leg_r'); ok(hr - hl >= 220 * 0.28 * 0.5, 'hips apart'); }
// hollow ends: each upper limb piece on a sheet rig is cut short of its end, just past the joint; other pieces are not cut
{ const o = { head: R(500, 20, 160, 230), torso: R(500, 270, 220, 320) };
  for (const [sd, sg] of [['l', -1], ['r', 1]]) { o['upper_arm_' + sd] = R(500 + sg * 240, 280, 60, 150); o['lower_arm_' + sd] = R(500 + sg * 250, 445, 52, 140); o['hand_' + sd] = R(500 + sg * 255, 600, 56, 140);
    o['upper_leg_' + sd] = R(500 + sg * 65, 610, 90, 150); o['lower_leg_' + sd] = R(500 + sg * 65, 775, 75, 140); o['foot_' + sd] = R(500 + sg * 65, 930, 95, 50); }
  const comps = Object.values(o), cls = AS.classifySheet(comps, 'complex', false), rig = AS.assembleSheet(cls, 'complex', 'Cuts'); AS.validateRig(rig);
  const P = id => rig.pieces.find(p => p.id === id);
  for (const [id, ch] of [['upper_arm_l', 'lower_arm_l'], ['lower_arm_r', 'hand_r'], ['upper_leg_l', 'lower_leg_l'], ['lower_leg_r', 'foot_r']]) { const c = AS.endCut(rig, P(id)), k = P(ch).pivot; ok(c && ((c[0] - k[0]) * c[2] + (c[1] - k[1]) * c[3]) > 0, 'cut past the joint: ' + id); }
  for (const id of ['torso', 'head', 'hand_l', 'foot_l']) ok(!AS.endCut(rig, P(id)), 'no cut: ' + id);
  ok(!AS.endCut(AS.buildCharacter(AS.CAST[5]), { role: 'shoulder', id: 'x' }), 'vector characters are not cut'); }
// a heavy body cut at the waist: the piece under the torso is its pelvis, not a leg or a tail
{ const o = { head: R(500, 20, 160, 200), torso: R(500, 240, 300, 250) }, pelvis = R(500, 510, 260, 110);
  for (const [sd, sg] of [['l', -1], ['r', 1]]) { o['upper_arm_' + sd] = R(500 + sg * 240, 250, 60, 150); o['lower_arm_' + sd] = R(500 + sg * 250, 415, 52, 140); o['hand_' + sd] = R(500 + sg * 255, 570, 56, 120);
    o['upper_leg_' + sd] = R(500 + sg * 70, 640, 110, 140); o['lower_leg_' + sd] = R(500 + sg * 70, 795, 80, 120); o['foot_' + sd] = R(500 + sg * 70, 930, 95, 50); }
  const comps = Object.values(o).concat([pelvis]).sort(() => Math.random() - .5), det = AS.sheetType(comps.length), cls = AS.classifySheet(comps, det.type, det.tail);
  ok(cls.map.pelvis === pelvis && !cls.map.tail && !cls.missing.length && !cls.extras.length, 'pelvis found ' + JSON.stringify(cls.missing)); for (const k in o) ok(cls.map[k] === o[k], 'pelvis sheet: slot ' + k);
  const sh = AS.pelvisShift(o.torso, pelvis); ok(Math.abs(sh.dx) < 1 && pelvis.y0 + sh.dy < o.torso.y1, 'pelvis tucks under the torso'); }
// rule 5: long shins on wide hips do not cross in a crouch
{ const o = { head: R(500, 20, 160, 200), torso: R(500, 230, 360, 330) };
  for (const [sd, sg] of [['l', -1], ['r', 1]]) { o['upper_arm_' + sd] = R(500 + sg * 260, 240, 70, 150); o['lower_arm_' + sd] = R(500 + sg * 270, 400, 60, 140); o['hand_' + sd] = R(500 + sg * 275, 550, 60, 100);
    o['upper_leg_' + sd] = R(500 + sg * 110, 580, 130, 150); o['lower_leg_' + sd] = R(500 + sg * 110, 740, 90, 200); o['foot_' + sd] = R(500 + sg * 110, 950, 95, 45); }
  const cls = AS.classifySheet(Object.values(o), 'complex', false), rig = AS.assembleSheet(cls, 'complex', 'Wide'); AS.validateRig(rig);
  const x = (m, q) => m[0] * q[0] + m[2] * q[1] + m[4], fl = rig.byId.foot_l.pivot, fr = rig.byId.foot_r.pivot, rest = fr[0] - fl[0];
  for (const name of ['jump', 'dance', 'walk']) { const r = AS.checkAnimation(AS.template(name), rig); let worst = Infinity; for (let i = 0; i <= 60; i++) { const f = AS.fullPose(r.anim, rig, r.anim.duration * i / 60); worst = Math.min(worst, x(f.M.lower_leg_r, fr) - x(f.M.lower_leg_l, fl)); } ok(worst >= rest * 0.7 - 1, `${name}: feet stay apart (${Math.round(worst)} of ${Math.round(rest)})`); } }
// one piece missing: still rigs
const tr = sheet('complex', false); delete tr.foot_l; const cs = Object.values(tr), d2 = AS.sheetType(cs.length), c2 = AS.classifySheet(cs, d2.type, d2.tail); console.log('13 pieces ->', d2, 'missing', c2.missing, 'extras', c2.extras.length); AS.validateRig(AS.assembleSheet(c2, d2.type));
console.log(AS.sheetPrompt('a brown bear in a red knitted scarf', 'complex', true));
console.log(fail ? fail + ' FAILED' : 'ALL PASS');
// tweak, concat
{ const rig = AS.buildCharacter(AS.CAST[6]); AS.validateRig(rig); const w = AS.template('wave');
  const f = AS.tweak(w, 'faster'); ok(Math.abs(f.duration - w.duration * 0.8) < 1e-6, 'faster');
  const m = AS.tweak(w, 'mirror'); ok(m.keyframes[2].pose['shoulder.left'] === -w.keyframes[2].pose['shoulder.right'] && w.keyframes[2].pose['shoulder.right'] === -90, 'mirror ' + m.keyframes[2].pose['shoulder.left']);
  const mm = AS.checkAnimation(m, rig); ok(Math.max(...mm.anim.tracks['shoulder.left'].map(k => k.v)) === 90, 'mirror lifts left arm');
  const b = AS.tweak(w, 'bigger'); ok(b.keyframes[2].pose['shoulder.right'] === -108, 'bigger'); ok(AS.tweak(w, 'loop').loop === false, 'loop');
  const tl = AS.concat([{ json: w, repeat: 1 }, { json: AS.template('walk'), repeat: 3 }, { json: AS.template('jump'), repeat: 1 }, { json: AS.template('bow'), repeat: 1 }], false);
  const exp = 3.2 + .25 + 1.6 * 3 + .25 + 2.2 + .25 + 3; ok(Math.abs(tl.duration - exp) < 0.01, 'concat duration ' + tl.duration + ' vs ' + exp);
  for (const c of AS.CAST) { const r2 = AS.buildCharacter(c); AS.validateRig(r2); const r = AS.checkAnimation(tl, r2); ok(!r.anim.scaled, 'tl not scaled'); let lift = 0, sh = 0; for (let i = 0; i <= 600; i++) { const fp = AS.fullPose(r.anim, r2, r.anim.duration * i / 600); lift = Math.max(lift, fp.root.lift); const t = r.anim.duration * i / 600; if (t < 3) sh = Math.max(sh, Math.abs(fp.pose[r2.chan['shoulder.right'].id])); ok(isFinite(fp.low), 'nan'); } ok(lift > 0.1, 'jump in timeline ' + lift); ok(sh > 80, 'wave in timeline ' + sh); }
  ok(AS.directorPrompt(rig, [], 'bigger', AS.decompile(AS.compile(w))).includes('CURRENT ACTION'), 'modify prompt'); ok(AS.matchTweak('make it faster') === 'faster', 'matchTweak');
  console.log(fail ? fail + ' FAILED (incl. 2 known simple-layer test expectations)' : 'ALL PASS');
}
{ const rig = AS.buildCharacter(AS.CAST[3]); AS.validateRig(rig);
  // wave at .2, walk x3 starting at .2 (travels to .8), jump at .8 after a 1s wait, bow at .3
  const tl = AS.concat([{ json: AS.template('wave'), repeat: 1, x: 0.2 }, { json: AS.template('walk'), repeat: 3, x: null }, { json: AS.template('jump'), repeat: 1, x: 0.8, wait: 1 }, { json: AS.template('bow'), repeat: 1, x: 0.3 }], false, 0.5);
  const c = AS.checkAnimation(tl, rig).anim, X = t => AS.fullPose(c, rig, t).root.x, sp = tl.spans;
  ok(sp.length === 4 && Math.abs(sp[2].start - sp[1].end - 1.25) < 0.01, 'wait adds time ' + JSON.stringify(sp));
  ok(Math.abs(X(0) - 0.2) < 1e-3 && Math.abs(X(sp[0].end) - 0.2) < 1e-3 && Math.abs(X(sp[1].start) - 0.2) < 1e-3, 'wave stays at .2');
  ok(Math.abs(X(sp[1].end) - 0.8) < 1e-3 && Math.abs(X(sp[2].start) - 0.8) < 1e-3 && Math.abs(X(sp[1].end + 0.6) - 0.8) < 1e-3, 'walk arrives at jump start and waits there');
  let mono = true, prev = -1; for (let t = sp[1].start; t <= sp[1].end; t += 0.05) { const v = X(t); if (v < prev - 1e-6) mono = false; prev = v; } ok(mono, 'walk x monotone');
  ok(Math.abs(X(sp[3].start) - 0.3) < 1e-3 && Math.abs(X(sp[3].end) - 0.3) < 1e-3, 'bow starts and stays at .3'); let lift = 0; for (let t = sp[2].start; t < sp[2].end; t += 0.02) lift = Math.max(lift, AS.fullPose(c, rig, t).root.lift); ok(lift > 0.1, 'jump still jumps ' + lift);
  const w0 = AS.concat([{ json: AS.template('wave'), repeat: 1, wait: 2 }], false); ok(w0.spans[0].start === 2 && w0.keyframes[0].t === 0 && Math.abs(w0.keyframes[0].root.x - 0.5) < 1e-9, 'first-step wait holds');
  const tiny = AS.checkAnimation({ exact: true, energy: 'subtle', loop: false, duration: 1, keyframes: [{ t: 0, pose: { 'shoulder.right': 0 } }, { t: 1, pose: { 'shoulder.right': -2 } }] }, rig); ok(!tiny.anim.scaled, 'exact not scaled');
  console.log(fail ? fail + ' FAILED' : 'ALL PASS (positions)'); }
{ // explode a rig, then pull it together
  for (const spec of [AS.CAST[3], AS.CAST[6], AS.CAST[0]]) {
    const rig = AS.buildCharacter(spec); AS.validateRig(rig); const c0 = AS.centroid(rig.root.hull);
    for (const p of rig.order.slice().reverse()) { if (p === rig.root) continue; const c = AS.centroid(p.hull), L = Math.hypot(c[0] - c0[0], c[1] - c0[1]) || 1; AS.movePiece(rig, p, (c[0] - c0[0]) / L * 140, (c[1] - c0[1]) / L * 140); } // 140: far enough that chunky limbs (plush bear) separate too
    AS.prepRig(rig); const gap = (a, b) => { const A = AS.bbox(a.hull), B = AS.bbox(b.hull); return Math.max(0, Math.max(A.x0 - B.x1, B.x0 - A.x1), Math.max(A.y0 - B.y1, B.y0 - A.y1)); };
    const before = rig.pieces.filter(p => p.parent).filter(p => gap(p, rig.byId[p.parent]) > 5).length;
    const n = AS.assembleRig(rig); let bad = 0; for (const p of rig.pieces) { if (!p.parent) continue; const par = rig.byId[p.parent], B = AS.bbox(par.hull); if (gap(p, par) > 0.5) bad++; if (p.pivot[0] < B.x0 - 1 || p.pivot[0] > B.x1 + 1 || p.pivot[1] < B.y0 - 1 || p.pivot[1] > B.y1 + 1) bad++; }
    ok(before > 3 && bad === 0 && n === rig.pieces.length - 1, `assemble ${rig.name}: gaps before ${before}, bad after ${bad}`);
    for (const name of ['wave', 'dance']) { const r = AS.checkAnimation(AS.template(name), rig); ok(isFinite(AS.fullPose(r.anim, rig, 1).low), 'pose after assemble'); }
  }
  const rig = AS.buildCharacter(AS.CAST[3]); AS.validateRig(rig); const x0 = rig.byId.arm_l_lo.pivot[0];
  const notes = AS.applyRigOps(rig, [{ op: 'move', id: 'arm_l_up', dx: 10, dy: 0 }, { op: 'layer', id: 'head', layer: 2 }, { op: 'range', id: 'leg_l_lo', min: -90, max: 90 }, { op: 'delete', id: 'arm_r_lo' }, { op: 'parent', id: 'body', to: 'head' }, { op: 'pivot', id: 'nope', x: 1, y: 1 }, { op: 'attach', id: 'head' }]);
  ok(rig.byId.arm_l_lo.pivot[0] === x0 + 10 && rig.byId.head.layer === 2 && rig.byId.leg_l_lo.range[0] === -90 && !rig.byId.arm_r_lo && rig.root.id === 'body', 'ops ' + notes.join(' '));
  ok(AS.snapTargets(rig, rig.byId.arm_l_up).length > 10 && AS.rigEditPrompt(rig, 'closer').includes('assemble'), 'targets/prompt');
  console.log(fail ? fail + ' FAILED' : 'ALL PASS (move/assemble)'); }
{ // hand-set targets and joints
  const rig = AS.buildCharacter(AS.CAST[3]); AS.validateRig(rig); const arm = rig.byId.arm_l_up, lo = rig.byId.arm_l_lo;
  ok(AS.targetOf(rig, arm) === arm.pivot, 'attached piece: target is its joint');
  AS.movePiece(rig, arm, -150, -40); AS.prepRig(rig); const auto = AS.targetOf(rig, arm); ok(auto !== arm.pivot, 'detached piece gets a worked-out target');
  arm.target = [420, 430]; arm.jointSet = true; const pv = arm.pivot.slice(), lo0 = lo.pivot.slice(); AS.attachPiece(rig, arm); AS.prepRig(rig);
  ok(arm.pivot[0] === 420 && arm.pivot[1] === 430 && Math.abs((lo.pivot[0] - lo0[0]) - (420 - pv[0])) < 1e-6, 'attach lands the joint on the hand-set target and carries children');
  const t0 = lo.target; AS.attachPiece(rig, lo); const lt = lo.target.slice(); AS.movePiece(rig, arm, 30, 10); ok(Math.abs(lo.target[0] - lt[0] - 30) < 1e-6 && arm.target[0] === 420, 'child targets travel with the parent; own target stays');
  ok(AS.snapTargets(rig, lo)[0][0] === lo.target[0], 'own target is offered first'); AS.applyRigOps(rig, [{ op: 'target', id: 'head', x: 500, y: 300 }, { op: 'attach', id: 'head' }]); ok(rig.byId.head.pivot[1] === 300, 'target op');
  ok(JSON.stringify(AS.rawRig(rig)).includes('"target"'), 'saved'); console.log(fail ? fail + ' FAILED' : 'ALL PASS (targets)'); }
{ // duplicate and mirror
  const rig = AS.buildCharacter(AS.CAST[3]); AS.validateRig(rig); AS.removePiece(rig, rig.byId.arm_r_lo); AS.removePiece(rig, rig.byId.arm_r_up); const n0 = rig.pieces.length, src = rig.byId.arm_l_up, sp = src.pivot.slice();
  const c = AS.duplicatePiece(rig, src); ok(rig.pieces.length === n0 + 2 && c.id === 'arm_l_up_copy' && rig.byId.arm_l_lo_copy.parent === 'arm_l_up_copy' && c.parent === 'body' && c.pivot[0] === sp[0] + 30, 'duplicate with children ' + c.id);
  const cx = rig.root.pivot[0]; AS.movePiece(rig, c, -30, -30); AS.mirrorPiece(rig, c, cx, true);
  ok(rig.byId.arm_r_up && rig.byId.arm_r_lo && rig.byId.arm_r_lo.parent === 'arm_r_up' && rig.byId.arm_r_up.side === 'right', 'renamed to the other side');
  ok(Math.abs(rig.byId.arm_r_up.pivot[0] - (2 * cx - sp[0])) < 1e-6 && rig.byId.arm_r_lo.range[0] === -145, 'mirrored position');
  const notes = AS.validateRig(rig), t = AS.tiers(rig); ok(t.arms === 2 && !notes.some(x => x.lvl === 'fix' || /Pairs/.test(x.msg)), 'mirrored arm validates: ' + notes.map(x => x.msg).join('|'));
  const r = AS.checkAnimation(AS.template('wave'), rig), f = AS.fullPose(r.anim, rig, 1.2); ok(Math.abs(f.pose.arm_r_up) > 60, 'mirrored arm animates ' + f.pose.arm_r_up);
  const b0 = AS.bbox(rig.byId.head.hull); AS.mirrorPiece(rig, rig.byId.head, (b0.x0 + b0.x1) / 2, false); const b1 = AS.bbox(rig.byId.head.hull); ok(Math.abs(b0.x0 - b1.x0) < 1e-6 && rig.byId.head.side === 'center', 'flip in place keeps position');
  console.log(fail ? fail + ' FAILED' : 'ALL PASS (duplicate/mirror)'); }
// Hangs from: a hand left on the body moves onto the forearm and becomes a wrist
{ const AS2 = require('./engine.js'); let bad = 0; const ok2 = (c, m) => { if (!c) { bad++; console.log('FAIL reparent', m); } };
  for (const s of AS2.CAST) { const r = AS2.buildCharacter(s); AS2.validateRig(r); const hand = r.pieces.find(p => p.role === 'wrist'); if (!hand) continue;
    const fore = hand.parent, side = hand.side; ok2(AS2.reparentPiece(r, hand, r.root.id), 'to root'); AS2.validateRig(r); ok2(hand.parent === r.root.id && hand.role !== 'wrist', r.name + ' on body is ' + hand.role);
    ok2(AS2.reparentPiece(r, hand, fore), 'back'); AS2.validateRig(r); ok2(hand.parent === fore && hand.role === 'wrist' && hand.side === side, r.name + ' back on forearm is ' + hand.role + ' ' + hand.side);
    ok2(!AS2.reparentPiece(r, r.byId[fore], hand.id), 'cannot hang a piece from its own child'); ok2(!AS2.reparentPiece(r, r.root, hand.id), 'root stays root'); ok2(!AS2.reparentPiece(r, hand, fore), 'same parent is no change'); }
  console.log(bad ? bad + ' FAILED (reparent)' : 'ALL PASS (reparent)'); }
// Rename, add a piece from a picture, resize
{ const A = require('./engine.js'); let bad = 0; const ok3 = (c, m) => { if (!c) { bad++; console.log('FAIL pieces', m); } };
  for (const s of A.CAST) { const r = A.buildCharacter(s); A.validateRig(r); const n = r.pieces.length, kid = r.pieces.find(p => p.parent && r.pieces.some(q => q.parent === p.id)) || r.pieces.find(p => p.parent);
    const child = r.pieces.find(q => q.parent === kid.id), ch = r.chanOf[kid.id], was = kid.id, other = r.pieces.find(p => p !== kid).id;
    ok3(A.renamePiece(r, kid, other).why === 'taken', 'taken name refused'); ok3(A.renamePiece(r, kid, '  !! ').why === 'empty', 'empty name refused');
    const res = A.renamePiece(r, kid, 'My new name!'); ok3(res.ok && kid.id === 'My_new_name' && r.byId.My_new_name === kid && !r.byId[was], r.name + ' renamed'); ok3(!child || child.parent === 'My_new_name', 'children follow'); ok3(kid.role === 'extra' || r.chanOf[kid.id] === ch, 'channel kept');
    const neckWas = r.pieces.some(p => p.role === 'neck'), headWas = r.pieces.some(p => p.role === 'head' || /head/i.test(p.id)), p = A.addPiece(r, { name: 'Hat 1', w: 300, h: 400, hull: [[0, 0], [300, 0], [300, 400], [0, 400]] }); A.validateRig(r);
    ok3(r.pieces.length === n + 1 && r.byId[p.id] === p && r.byId[p.parent], r.name + ' piece added'); ok3(isFinite(p.tx + p.ty + p.tw + p.th + p.z) && p.tw > 5 && Math.abs(p.tw / p.th - 0.75) < 1e-6, 'placed and in proportion');
    if (neckWas && !headWas) ok3(p.role === 'head', r.name + ' new piece is the head, got ' + p.role); if (!neckWas && !headWas) ok3(p.role === 'neck', r.name + ' new piece is head on body, got ' + p.role); if (headWas) ok3(p.role === 'extra' && p.id === 'hat_1', r.name + ' new piece is an extra, got ' + p.role + ' ' + p.id);
    const w0 = p.tw, pv = p.pivot.slice(), ol = A.bbox(p.outline).w; ok3(A.scalePiece(r, p, 1.1) && Math.abs(p.tw - w0 * 1.1) < 1e-6 && p.pivot[0] === pv[0] && Math.abs(A.bbox(p.outline).w - ol * 1.1) < 1e-6, 'resized around its joint'); ok3(!A.scalePiece(r, r.root, 1.1), 'shape pieces are not resized');
    const f = A.fullPose(A.checkAnimation(A.template('walk'), r).anim, r, 0.3); ok3(f.M[p.id] && f.M[p.id].every(isFinite), r.name + ' still animates'); }
  { const r = A.buildCharacter(A.CAST[0]); A.validateRig(r); const nk = r.pieces.find(p => p.role === 'neck'); A.renamePiece(r, nk, 'neck'); const p = A.addPiece(r, { name: 'x', w: 200, h: 200 }); A.validateRig(r); ok3(p.role === 'head' && p.parent === 'neck' && p.id === 'head', 'missing head goes on the neck: ' + p.role + ' ' + p.id);
    const r2 = A.buildCharacter(A.CAST[0]); A.validateRig(r2); const n2 = r2.pieces.find(p => p.role === 'neck'); if (!r2.pieces.some(q => q.parent === n2.id)) { A.removePiece(r2, n2); A.validateRig(r2); const p2 = A.addPiece(r2, { name: 'x', w: 200, h: 200 }); A.validateRig(r2); ok3(p2.role === 'neck' && p2.parent === r2.root.id && p2.id === 'head', 'missing head goes on the body: ' + p2.role + ' ' + p2.id); } else console.log('note: body-head case not run'); }
  console.log(bad ? bad + ' FAILED (pieces)' : 'ALL PASS (pieces)'); }
// Facing: which view shows at each moment of a timeline
{ const A = require('./engine.js'); let bad = 0; const ok4 = (c, m) => { if (!c) { bad++; console.log('FAIL facing', m); } };
  const spans = [{ start: 0, end: 1 }, { start: 1.25, end: 2.25 }, { start: 3.25, end: 7.25 }, { start: 7.5, end: 8.5 }], steps = [{ face: '' }, { face: 'left' }, { face: 'spin-left' }, {}];
  const at = t => A.facingAt(steps, spans, t, 'forward');
  ok4(at(0) === 'forward' && at(1) === 'forward', 'keeps its own view'); ok4(at(1.1) === 'left' && at(2.25) === 'left', 'a step faces a view from the end of the step before');
  ok4(at(2.5) === 'left' && at(3.25) === 'left', 'waits before a spin hold the last facing'); ok4(at(3.26) === 'left' && at(4.3) === 'backward' && at(5.3) === 'right' && at(6.3) === 'forward' && at(7.25) === 'left', 'spin goes left, backward, right, forward and ends where it began: ' + [3.26, 4.3, 5.3, 6.3, 7.25].map(at));
  ok4(at(8) === 'left' && at(99) === 'left', 'later steps keep the facing'); ok4(A.facingAt([{ face: 'spin-right' }], [{ start: 0, end: 4 }], 1.5, 'forward') === 'right', 'spin the other way'); ok4(A.facingAt([], [], 1, 'backward') === 'backward' && A.facingAt([], [], 1, undefined) === 'forward', 'no steps');
  console.log(bad ? bad + ' FAILED (facing)' : 'ALL PASS (facing)'); }
// fat body: forearms and hands that would hang hidden behind a wide belly are drawn in front of it, behind the head; their hollow tops are cut instead
{ let bad = 0; const ok5 = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
  const o = { head: R(500, 20, 160, 200), torso: R(500, 240, 520, 380) }, tb = o.torso, sh = { x0: 360, x1: 640, w: 280, cx: 500 };
  tb.top = sh; tb.sh = sh; tb.hull = [[360, 240], [640, 240], [760, 380], [760, 540], [680, 620], [320, 620], [240, 540], [240, 380]];
  for (const [sd, sg] of [['l', -1], ['r', 1]]) { o['upper_arm_' + sd] = R(500 + sg * 380, 250, 60, 130); o['lower_arm_' + sd] = R(500 + sg * 380, 400, 52, 120); o['hand_' + sd] = R(500 + sg * 380, 540, 56, 60);
    o['upper_leg_' + sd] = R(500 + sg * 90, 640, 90, 130); o['lower_leg_' + sd] = R(500 + sg * 90, 790, 75, 120); o['foot_' + sd] = R(500 + sg * 90, 930, 95, 50); }
  const cls = AS.classifySheet(Object.values(o), 'complex', false), rig = AS.assembleSheet(cls, 'complex', 'Fat'); AS.validateRig(rig);
  const zi = id => rig.zorder.findIndex(p => p.id === id), P = id => rig.pieces.find(p => p.id === id);
  for (const sd of ['l', 'r']) { ok5(P('lower_arm_' + sd).front && P('hand_' + sd).front && !P('upper_arm_' + sd).front, 'fat: forearm and hand marked front ' + sd);
    ok5(zi('torso') < zi('hand_' + sd) && zi('hand_' + sd) < zi('lower_arm_' + sd) && zi('lower_arm_' + sd) < zi('head') && zi('upper_arm_' + sd) < zi('torso'), 'fat: order ' + sd);
    const c = AS.topCut(rig, P('lower_arm_' + sd)), pr = P('lower_arm_' + sd).outline.map(q => q[0] * c[2] + q[1] * c[3]), cp = c[0] * c[2] + c[1] * c[3], top = Math.max(...pr), len = top - Math.min(...pr);
    ok5(cp < top && cp > top - len * 0.3, 'fat: forearm top cut near its top ' + sd);
    ok5(!AS.endCut(rig, P('upper_arm_' + sd)), 'fat: upper arm keeps its end ' + sd); ok5(AS.endCut(rig, P('lower_arm_' + sd)), 'fat: forearm end still cut over the hand ' + sd); }
  for (const id of ['torso', 'head', 'upper_arm_l', 'lower_leg_l']) ok5(!AS.topCut(rig, P(id)), 'fat: no top cut ' + id);
  const keep = rig.pieces.map(p => p.layer).join(); AS.relayer(rig); ok5(rig.pieces.map(p => p.layer).join() === keep, 'fat: relayer keeps the front arms');
  console.log(bad ? bad + ' FAILED (front arms)' : 'ALL PASS (front arms)'); }
// every joint of a sheet rig sits on the edge of its piece that faces its parent, and inside the parent piece
{ let bad = 0; const ok6 = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
  const inP = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (const tail of [false, true]) { const truth = sheet('complex', tail), cls = AS.classifySheet(Object.values(truth), 'complex', tail), rig = AS.assembleSheet(cls, 'complex', 'Out'); AS.prepRig(rig);
    for (const p of rig.pieces) { if (!p.parent) continue; const par = rig.byId[p.parent], t = AS.targetOf(rig, p);
      const eg = Math.min(...p.outline.map((q, i) => { const c = p.outline[(i + 1) % p.outline.length], dx = c[0] - q[0], dy = c[1] - q[1], t = Math.max(0, Math.min(1, ((p.pivot[0] - q[0]) * dx + (p.pivot[1] - q[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(q[0] + dx * t - p.pivot[0], q[1] + dy * t - p.pivot[1]); })); ok6(eg < 1.5, 'joint on the edge of its piece: ' + p.id); ok6(inP(t, par.outline), 'target inside the parent: ' + p.id); ok6(Math.hypot(t[0] - p.pivot[0], t[1] - p.pivot[1]) < 1, 'joint on its target: ' + p.id); ok6(p.jointSet, 'joint kept on attach: ' + p.id); }
    const before = rig.pieces.map(p => p.outline[0].join()).join('|'); AS.assembleRig(rig); ok6(rig.pieces.map(p => p.outline[0].join()).join('|') === before, 'Pull pieces together leaves a fresh sheet rig as it is ' + tail); }
  console.log(bad ? bad + ' FAILED (outside joints)' : 'ALL PASS (outside joints)'); }
// ball joints: each sheet piece has an unseen ball as wide as its end, centred on its joint; between limbs it lies inside the receiving limb
{ let bad = 0; const ok7 = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
  const truth = sheet('complex', true), rig = AS.assembleSheet(AS.classifySheet(Object.values(truth), 'complex', true), 'complex', 'Balls'); AS.prepRig(rig);
  for (const p of rig.pieces) { if (!p.parent) { ok7(!p.ball, 'no ball on the root'); continue; } const b = AS.bbox(p.outline), seg = (a, c, v) => { const dx = c[0] - a[0], dy = c[1] - a[1], t = Math.max(0, Math.min(1, ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - v[0], a[1] + dy * t - v[1]); }, near = Math.min(...p.outline.map((q, i) => seg(q, p.outline[(i + 1) % p.outline.length], p.pivot)));
    ok7(p.ball > 0 && p.ball <= Math.max(b.w, b.h) * 0.5 + 1, 'ball size ' + p.id + ' ' + p.ball); ok7(near < p.ball, 'ball reaches into its piece ' + p.id); }
  for (const p of rig.pieces) { if (!['elbow', 'wrist', 'knee', 'ankle'].includes(p.role)) continue; const b = AS.bbox(rig.byId[p.parent].outline), [x, y] = p.pivot, r = p.ball;
    ok7(x - r >= b.x0 - 0.5 && x + r <= b.x1 + 0.5 && y - r >= b.y0 - 0.5 && y + r <= b.y1 + 0.5, 'ball inside the receiving limb: ' + p.id); }
  const raw = AS.rawRig(rig); ok7(raw.pieces.every(q => !q.parent || q.ball), 'balls are saved');
  const ua = rig.byId.upper_arm_l, r0 = ua.ball; AS.scalePiece(rig, ua, 1.5); ok7(Math.abs(ua.ball - r0 * 1.5) < 1e-6, 'ball scales with its piece');
  console.log(bad ? bad + ' FAILED (ball joints)' : 'ALL PASS (ball joints)'); }
