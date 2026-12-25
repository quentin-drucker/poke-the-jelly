import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, buildShape, slice } from '../src/shapes.js';
import { SoftBody } from '../src/physics.js';

const run = (body, seconds, each) => {
  for (let i = 0; i < seconds * 600; i++) { each?.(i / 600); body.step(); }
};
const top = (b) => b.x.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), -Infinity);

for (const name of Object.keys(SHAPES)) {
  test(`${name}: mesh is closed and faces outward, skin reproduces the rest shape`, () => {
    const { surface: { position: p, index }, lattice, skin } = buildShape(name);
    const edges = new Set();
    let vol = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = index.subarray(i, i + 3);
      for (const [u, v] of [[a, b], [b, c], [c, a]]) edges.add(`${u},${v}`);
      const [A, B, C] = [a, b, c].map((k) => p.subarray(k * 3, k * 3 + 3));
      vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    }
    for (const e of edges) { const [u, v] = e.split(','); assert(edges.has(`${v},${u}`), 'open edge'); }
    const bodyVol = new SoftBody(lattice).volume();
    assert(vol > 0 && Math.abs(bodyVol / vol - 1) < 0.12, `volumes ${vol} vs ${bodyVol}`);
    let worst = 0;
    for (let v = 0; v < p.length / 3; v++) for (let k = 0; k < 3; k++) {
      let s = 0;
      for (let j = skin.start[v]; j < skin.start[v + 1]; j++) s += skin.weights[j] * lattice.position[skin.ids[j] * 3 + k];
      worst = Math.max(worst, Math.abs(s - p[v * 3 + k]));
    }
    assert(worst < 0.01, `skin error ${worst}`);
  });

  test(`${name}: survives a drop and a squash, then recovers`, () => {
    const body = new SoftBody(buildShape(name).lattice);
    const rest = body.volume(), height = top(body);
    body.reset(2);
    run(body, 2.5);
    assert(Math.abs(body.volume() / rest - 1) < 0.08, `volume after drop ${body.volume() / rest}`);
    run(body, 0.6, (t) => { body.plate = height * (1 - 0.5 * Math.min(1, t / 0.4)); });
    assert(top(body) <= height * 0.501);
    run(body, 0.5, (t) => { body.plate = height * (0.5 + 1.5 * t); });
    body.plate = Infinity;
    run(body, 15);
    assert(Math.abs(top(body) / height - 1) < 0.15, `height ${top(body) / height}`);
    assert(Math.abs(body.volume() / rest - 1) < 0.08);
  });
}

test('hard poke and throw stay finite; jelly comes to rest and sleeps', () => {
  const body = new SoftBody(buildShape('blob').lattice);
  const p = body.startGrab(0, 1.6, 0);
  run(body, 0.5, (t) => { body.grab.target = [p[0] + 3 * Math.sin(t * 20), p[1] + 2 * Math.sin(t * 13), p[2]]; });
  body.grab = null;
  body.viscosity = 0.6;
  run(body, 15);
  assert(body.x.every(Number.isFinite));
  assert(Math.abs(body.volume() / new SoftBody(buildShape('blob').lattice).volume() - 1) < 0.08);
  assert(body.asleep, `still moving: ${Math.max(...body.v.map(Math.abs))}`);
});

test('firmer jelly sags less; thicker jelly settles sooner', () => {
  const sag = (stiffness) => { const b = new SoftBody(buildShape('cube').lattice); b.stiffness = stiffness; b.viscosity = 0.8; run(b, 2); return top(b); };
  assert(sag(600) > sag(80));
  const energy = (viscosity) => { const b = new SoftBody(buildShape('cube').lattice); b.viscosity = viscosity; b.reset(1); let sum = 0; run(b, 3, () => { for (const v of b.v) sum += v * v; }); return sum; };
  assert(energy(0.1) > energy(0.9));
});

test('a drop lands once per bounce; wobbling does not count as landing', () => {
  const landings = (body, seconds, each) => {
    const hits = [];
    run(body, seconds, (t) => { each?.(t); if (body.impact) hits.push(body.impact); body.impact = 0; });
    return hits;
  };
  for (const name of Object.keys(SHAPES)) {
    const body = new SoftBody(buildShape(name).lattice);
    body.reset(1.5);
    const hits = landings(body, 5);
    assert(hits.length >= 1 && hits.length <= 4, `${name}: ${hits.length} landings`);
    assert(hits.every((v, i) => !i || v < hits[i - 1]), `${name}: bounces should weaken: ${hits}`);
    body.startGrab(0, top(body), 0);
    body.grab.target[1] -= 0.4;
    // A firm poke can make it hop, so allow a real landing or two, never a stream of them.
    assert(landings(body, 3, (t) => { if (t > 0.4) body.grab = null; }).length <= 2, `${name}: poke`);
  }
});

for (const name of Object.keys(SHAPES)) {
  test(`${name}: springs back whole after a full press, a fast spin and inflation`, () => {
    const body = new SoftBody(buildShape(name).lattice), rest = body.volume(), height = top(body);
    const whole = (what) => assert(Math.abs(body.volume() / rest - 1) < 0.05, `${what}: volume ${body.volume() / rest}`);
    body.friction = 0; body.plateRadius = 1.5;
    run(body, 3.2, (t) => { body.plate = height * (1 - 0.83 * Math.min(1, t / 3)); });
    assert(Math.hypot(body.center[0], body.center[2]) < 0.35, `slipped out of the press: ${body.center}`);
    body.plate = body.plateRadius = Infinity; body.friction = 0.9;
    run(body, 4); whole('press');
    body.friction = 0; body.spin = 36;
    run(body, 1.15);
    body.friction = 0.9; body.spin = 0;
    run(body, 4); whole('spin');
    run(body, 1, () => { body.scale += (1.52 - body.scale) * 0.02; });
    assert(Math.abs(body.volume() / rest / 1.52 ** 3 - 1) < 0.08, 'inflated volume');
    run(body, 3, () => { body.scale += (1 - body.scale) * 0.01; }); whole('deflate');
  });
}

for (const name of Object.keys(SHAPES)) {
  test(`${name}: slices into closed pieces that stay apart and settle`, () => {
    let shape = buildShape(name), body = new SoftBody(shape.lattice);
    const whole = body.volume();
    for (const n of [[1, 0, 0], [0, 0, 1]]) {
      const cut = slice(shape, body, n, [0.04, 0, 0.04]);
      assert(cut, 'plane through the middle must cut');
      shape = cut.shape;
      body = new SoftBody(shape.lattice);
      body.x.set(cut.x); body.v.set(cut.v);
      run(body, 1);
    }
    assert(shape.pieces.length >= 4, `${shape.pieces.length} pieces`);
    assert(Math.abs(body.volume() / whole - 1) < 0.12, `volume ${body.volume() / whole}`);
    // Pull on one piece: the others must not come along.
    body.startGrab(...shape.pieces[0].lattice.position.subarray(0, 3), 0);
    assert(body.grab.w.every((w, i) => !w || body.owner[i] === 0));
    body.grab = null;
    // No node may sit deep inside another piece.
    body.findTouching();
    let deepest = 0;
    for (let t = 0; t < body.touching.length; t += 2) {
      const [a, b] = [body.touching[t] * 3, body.touching[t + 1] * 3];
      deepest = Math.max(deepest, [0, 1, 2].reduce((s, k) => s + (body.x[b + k] - body.x[a + k]) * body.normal[b + k], 0));
    }
    assert(deepest < 0.08, `overlap ${deepest}`);
    run(body, 12);
    assert(body.asleep, `still moving: ${Math.max(...body.v.map(Math.abs))}`);
    assert.equal(slice(shape, body, [1, 0, 0], [50, 0, 0]), null);
  });
}
