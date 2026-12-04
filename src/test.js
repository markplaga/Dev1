const AS = require('./engine.js');
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const rigs = AS.CAST.map(s => { const r = AS.buildCharacter(s); const n = AS.validateRig(r); return { r, n, s }; });
for (const { r, n } of rigs) { const t = AS.tiers(r); console.log(r.name.padEnd(16), 'arms', t.arms, 'legs', t.legs, 'joints', t.joints, '|', n.map(x => x.lvl + ':' + x.msg).join(' | ').slice(0, 150)); }
for (const { r, s } of rigs) { const t = AS.tiers(r); ok(t.arms === s.tier.arms && t.legs === s.tier.legs, r.name + ' tier kept ' + JSON.stringify(t)); }
for (const name of Object.keys(AS.TPL)) for (const { r } of rigs) {
  const res = AS.checkAnimation(AS.template(name), r), c = res.anim, t = AS.tiers(r);
  for (const ch in c.tracks) ok(r.chan[ch], `${name}/${r.name} unknown channel ${ch}`);
  if (c.loop) for (const ch in c.tracks) { const tr = c.tracks[ch]; ok(Math.abs(tr[0].v - tr[tr.length - 1].v) <= 3, `${name}/${r.name} loop open ${ch}`); }
  // feet never below the floor, rest pose stays at rest
  let maxLift = 0, kneeMoved = false, elbowSwing = [1e9, -1e9], shSwing = [1e9, -1e9];
  for (let i = 0; i <= 200; i++) {
    const tt = c.duration * i / 200, f = AS.fullPose(c, r, tt);
    const legs = r.legIds; const low = AS.lowOf(r, f.M, legs); ok(Math.abs(low - f.low) < 1e-6, 'low'); ok(f.root.lift >= 0, 'lift<0'); maxLift = Math.max(maxLift, f.root.lift);
    for (const p of r.pieces) { ok(f.pose[p.id] >= p.range[0] - 1e-6 && f.pose[p.id] <= p.range[1] + 1e-6, `${name}/${r.name} ${p.id} out of range ${f.pose[p.id]}`); if (p.role === 'knee' && Math.abs(f.pose[p.id]) > 5) kneeMoved = true; }
    const e = r.chan['elbow.right'], sh = r.chan['shoulder.right'];
    if (e) { elbowSwing[0] = Math.min(elbowSwing[0], f.pose[e.id]); elbowSwing[1] = Math.max(elbowSwing[1], f.pose[e.id]); }
    shSwing[0] = Math.min(shSwing[0], f.pose[sh.id]); shSwing[1] = Math.max(shSwing[1], f.pose[sh.id]);
  }
  if (name === 'jump') ok(maxLift > 0.1, `${name}/${r.name} jump lift ${maxLift}`); else ok(maxLift <= 0.0251 * 2, `${name}/${r.name} lift ${maxLift}`);
  if (name === 'walk') ok(kneeMoved === (t.legs >= 2), `${name}/${r.name} knees ${kneeMoved}`);
  if (name === 'wave') { if (t.arms === 1) ok(shSwing[1] - shSwing[0] > 120 && -shSwing[0] > 110, `wave T1 shoulder ${shSwing}`); else ok(elbowSwing[1] - elbowSwing[0] > 35, `wave elbow ${elbowSwing}`); }
  if (name === 'dance') { const line = res.peaks.map(p => `${p.role} ${(p.frac * 100).toFixed(0)}% [${p.band ? p.band.map(b => b * 100).join('-') : ''}]`).join(', '); console.log('dance', r.name.padEnd(15), line); for (const p of res.peaks) if (p.band) ok(p.frac >= p.band[0] - 0.01 && p.frac <= p.band[1] + 0.01, `dance/${r.name} ${p.role} ${(p.frac * 100).toFixed(0)}% outside ${p.band}`); }
}
// Director contract
const bear = rigs[0].r;
let r = AS.checkAnimation({ title: 'x', duration: 2, loop: true, energy: 'expressive', keyframes: [{ t: 0, pose: { 'shoulder.right': 0, 'elbow.right': 0, 'tentacle.left': 0 } }, { t: 1, pose: { 'shoulder.right': -10, 'elbow.right': -40, 'tentacle.left': 5 } }] }, bear);
console.log(r.notes.join(' '), 'fixed', r.fixedFrac.toFixed(2)); ok(r.fixedFrac > 0.25, 'revision trigger'); ok(/Closed/.test(r.notes.join()), 'loop close'); ok(!r.anim.tracks['tentacle.left'], 'drop');
r = AS.checkAnimation({ duration: 2, energy: 'expressive', keyframes: [{ t: 0, pose: { 'shoulder.right': 0 } }, { t: 1, pose: { 'shoulder.right': -20 } }, { t: 2, pose: { 'shoulder.right': 0 } }] }, bear);
ok(r.anim.scaled && Math.abs(r.anim.tracks['shoulder.right'][1].v) >= 111, 'scaled for clarity ' + JSON.stringify(r.anim.tracks['shoulder.right']));
// knees are one-way: a wrong-sign bend clamps straight. Elbows turn both ways, so the same bend is kept.
r = AS.checkAnimation({ duration: 1, loop: false, keyframes: [{ t: 0, pose: { 'knee.right': 0 } }, { t: 1, pose: { 'knee.right': -80 } }] }, rigs[3].r); ok(r.anim.tracks['knee.right'][1].v === 0, 'wrong-sign knee clamps straight');
r = AS.checkAnimation({ duration: 1, loop: false, keyframes: [{ t: 0, pose: { 'elbow.right': 0 } }, { t: 1, pose: { 'elbow.right': 80 } }] }, rigs[3].r); ok(r.anim.tracks['elbow.right'][1].v === 80, 'elbow bends both ways');
// hierarchy wins
const k = AS.buildCharacter(AS.CAST[3]); k.pieces.find(p => p.id === 'arm_r_lo').role = 'knee'; const n = AS.validateRig(k); ok(k.byId.arm_r_lo.role === 'elbow' && n.some(x => x.lvl === 'fix'), 'hierarchy wins');
// tiny hands downgrade
const d = AS.buildCharacter(Object.assign({}, AS.CAST[6], { limbs: { arm: 26, leg: 42, armLen: 275, legLen: 290 } })); d.pieces.filter(p => p.role === 'wrist').forEach(p => p.shapes.forEach(s => { s.rx = 8; s.ry = 8; })); AS.validateRig(d); ok(AS.tiers(d).arms === 2, 'downgrade ' + AS.tiers(d).arms);
console.log(AS.rigSpec(rigs[2].r));
const rt = AS.decompile(AS.checkAnimation(AS.template('wave'), bear).anim); ok(rt.keyframes.length > 4, 'decompile');
AS.sanitizeRig({ pieces: [{ id: 'a', outline: [[0, 0], [10, 0], [10, 10]] }, { id: 'b', parent: 'zz', outline: [[0, 0], [10, 0], [10, 10]] }] });
console.log(fail ? fail + ' FAILED' : 'ALL PASS', 'prompt chars', AS.directorPrompt(bear, [], 'wave').length);
