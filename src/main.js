import '@fontsource-variable/gabarito';
import './style.css';
import { Vector2, Vector3, Raycaster, Spherical } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildShape, slice } from './shapes.js';
import { SoftBody, SUBSTEP } from './physics.js';
import { JellyRenderer } from './renderer.js';
import { createUI, readRecipe, say } from './ui.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let view;
try { view = new JellyRenderer(canvas); } catch (error) {
  say('This page needs WebGL 2. Turn on hardware acceleration or try another browser.', 0);
  throw error;
}
const { camera } = view;
const recipe = readRecipe();
let body, shape, mesh, raw, dirty = true;
const center = new Vector3(0, 0.8, 0);

const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 5, maxDistance: 11, minPolarAngle: 0.35, maxPolarAngle: 1.46, rotateSpeed: 0.7 });
controls.target.set(0, 0.72, 0);
// Flat shapes read best from above. The camera eases there until the visitor takes over.
const TILT = { heart: 0.86, ring: 1.12 };
const orbit = new Spherical(7.65, TILT[recipe.shape] ?? 1.38, 0.12), offset = new Vector3();
camera.position.setFromSpherical(orbit).add(controls.target);
let tilting = false, tiltTo = null;
controls.addEventListener('start', () => { tilting = false; });
canvas.addEventListener('wheel', () => { tilting = false; }, { passive: true });
controls.addEventListener('change', () => { dirty = true; });

// ------------------------------------------------------------------ jelly
function setShape(name) {
  adopt(buildShape(name));
  puff = 0;
  if (!calm) body.reset(1.1);
}
/** Switch the simulation and the picture over to another shape or set of pieces. */
function adopt(next) {
  shape = next;
  body = new SoftBody(shape.lattice);
  mesh = view.setSurface(shape.surface);
  raw = new Float32Array(mesh.normal.length);
  grabbing = null;
  test = null;
  applyPhysics();
  $('mend').hidden = shape.pieces.length < 2;
}
function applyPhysics() {
  body.stiffness = 45 * 20 ** recipe.firmness;
  body.viscosity = recipe.viscosity;
  body.gravity = 1.6 * 14 ** recipe.gravity * 1.6;
  body.wake();
}

/** Carry the lattice motion over to the render mesh, then rebuild its normals. */
function skin() {
  const { start, ids, weights } = shape.skin, { position: p, normal: n } = mesh, { x } = body, { index } = shape.surface;
  for (let v = 0, o = 0; o < p.length; v++, o += 3) {
    let a = 0, b = 0, c = 0;
    for (let j = start[v], end = start[v + 1]; j < end; j++) {
      const w = weights[j], i = ids[j] * 3;
      a += w * x[i]; b += w * x[i + 1]; c += w * x[i + 2];
    }
    p[o] = a; p[o + 1] = b < 0 ? 0 : b; p[o + 2] = c;
  }
  n.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const i = index[t] * 3, j = index[t + 1] * 3, k = index[t + 2] * 3;
    const ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2];
    const vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
    const x0 = uy * vz - uz * vy, y0 = uz * vx - ux * vz, z0 = ux * vy - uy * vx;
    n[i] += x0; n[i + 1] += y0; n[i + 2] += z0;
    n[j] += x0; n[j + 1] += y0; n[j + 2] += z0;
    n[k] += x0; n[k + 1] += y0; n[k + 2] += z0;
  }
  // One smoothing pass: refraction magnifies even tiny kinks between triangles.
  raw.set(n);
  for (let i = 0; i < raw.length; i += 3) {
    const l = 1 / (Math.hypot(raw[i], raw[i + 1], raw[i + 2]) || 1);
    raw[i] *= l; raw[i + 1] *= l; raw[i + 2] *= l;
  }
  n.set(raw);
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) {
    const i = index[t + c] * 3, j = index[t + ((c + 1) % 3)] * 3;
    n[i] += raw[j]; n[i + 1] += raw[j + 1]; n[i + 2] += raw[j + 2];
  }
  view.touchSurface();
}

// ------------------------------------------------------------------ touch
const ray = new Raycaster(), pointer = new Vector2();
let grabbing = null, touched = false;

function aim(e) {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  ray.setFromCamera(pointer, camera);
}
/** Nearest front-facing hit on the deformed mesh. */
function hitJelly() {
  const { position: p } = mesh, { index } = shape.surface, o = ray.ray.origin, d = ray.ray.direction;
  let best = Infinity, tri = -1;
  for (let t = 0; t < index.length; t += 3) {
    const i = index[t] * 3, j = index[t + 1] * 3, k = index[t + 2] * 3;
    const ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2];
    const vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
    const qx = d.y * vz - d.z * vy, qy = d.z * vx - d.x * vz, qz = d.x * vy - d.y * vx;
    const det = ux * qx + uy * qy + uz * qz;
    if (det < 1e-10) continue;
    const sx = o.x - p[i], sy = o.y - p[i + 1], sz = o.z - p[i + 2];
    const a = sx * qx + sy * qy + sz * qz;
    if (a < 0 || a > det) continue;
    const rx = sy * uz - sz * uy, ry = sz * ux - sx * uz, rz = sx * uy - sy * ux;
    const b = d.x * rx + d.y * ry + d.z * rz;
    if (b < 0 || a + b > det) continue;
    const dist = (vx * rx + vy * ry + vz * rz) / det;
    if (dist > 0 && dist < best) { best = dist; tri = t; }
  }
  if (tri < 0) return null;
  const v = index[tri];
  return { dist: best, vertex: v, normal: new Vector3().fromArray(mesh.normal, v * 3).normalize() };
}
function beginGrab(hit, id) {
  const r = shape.surface.position, at = hit.vertex * 3;
  const piece = body.owner[shape.skin.ids[shape.skin.start[hit.vertex]]];
  const base = new Vector3(...body.startGrab(r[at], r[at + 1], r[at + 2], piece));
  const point = ray.ray.at(hit.dist, new Vector3());
  // Push partly along the finger, partly straight into the surface.
  const push = ray.ray.direction.clone().addScaledVector(hit.normal, -1).normalize();
  grabbing = { id, base, point, push, facing: camera.getWorldDirection(new Vector3()), pull: new Vector3(), age: 0 };
  audio.bloop(210 - 60 * recipe.viscosity, 110, 0.16, 0.22);
  navigator.vibrate?.(8);
}
function endGrab() {
  if (!grabbing) return;
  const strength = Math.min(grabbing.pull.length() / 1.4, 1);
  grabbing = null;
  body.grab = null;
  const pitch = 130 + 170 * recipe.firmness;
  audio.bloop(pitch * (1 + strength), pitch * 0.55, 0.28 + 0.35 * strength * (1 - recipe.viscosity * 0.6), 0.07 + 0.3 * strength);
}

// Runs before OrbitControls sees the event, so a grab never turns the camera.
addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (e.target !== canvas) return;
  if (e.button > 0 || grabbing || !e.isPrimary) return;
  if (slicing) {
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    cutFrom = { id: e.pointerId, x: e.clientX, y: e.clientY };
    return;
  }
  aim(e);
  const hit = hitJelly();
  controls.enabled = !hit;
  if (!hit) {
    if (e.pointerType === 'touch' && document.body.classList.contains('bare')) { document.body.classList.remove('bare'); layout(); }
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  if (test?.name === 'squash' || test?.name === 'press') endTest();
  beginGrab(hit, e.pointerId);
  document.body.classList.add('grabbing');
  if (!touched) { touched = true; say('Drag the background to look around.', 5); }
}, true);
canvas.addEventListener('pointermove', (e) => {
  if (cutFrom?.id === e.pointerId) {
    const line = $('blade').firstElementChild, ends = { x1: cutFrom.x, y1: cutFrom.y, x2: e.clientX, y2: e.clientY };
    for (const k in ends) line.setAttribute(k, ends[k]);
    $('blade').classList.add('on');
  } else if (grabbing?.id === e.pointerId) {
    aim(e);
    const { origin, direction } = ray.ray;
    const t = grabbing.point.clone().sub(origin).dot(grabbing.facing) / direction.dot(grabbing.facing);
    grabbing.pull.copy(origin).addScaledVector(direction, t).sub(grabbing.point);
  } else if (e.pointerType === 'mouse' && !e.buttons) { hover = e; }
});
let hover = null;
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (e) => {
  if (cutFrom?.id === e.pointerId) {
    const from = cutFrom;
    cutFrom = null;
    controls.enabled = true;
    $('blade').classList.remove('on');
    if (type === 'pointerup' && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 30) cutAlong(from, { x: e.clientX, y: e.clientY });
    return;
  }
  if (grabbing?.id !== e.pointerId) return;
  endGrab();
  controls.enabled = true;
  document.body.classList.remove('grabbing');
});
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || grabbing || e.target.closest('button, a, input')) return;
  e.preventDefault();
  audio.unlock();
  pointer.set(0, 0);
  ray.ray.origin.set(body.center[0] + 0.15, 6, body.center[2] + 0.1);
  ray.ray.direction.set(0, -1, 0);
  const hit = hitJelly();
  if (hit) beginGrab(hit, 'key');
});
addEventListener('keyup', (e) => { if (e.code === 'Space' && grabbing?.id === 'key') endGrab(); });
addEventListener('blur', () => { if (grabbing?.id === 'key') endGrab(); });

// ------------------------------------------------------------------ slicing
let slicing = false, cutFrom = null, turns = 0;
/** Cut along the plane through the eye and both ends of a line drawn on screen. */
function cutAlong(from, to) {
  aim({ clientX: from.x, clientY: from.y });
  const n = ray.ray.direction.clone();
  aim({ clientX: to.x, clientY: to.y });
  n.cross(ray.ray.direction).normalize();
  const dx = to.x - from.x, dy = to.y - from.y, p = new Vector3();
  // Spare pieces the line did not get to.
  cut(n, camera.position, (c) => {
    p.fromArray(c).project(camera);
    const t = (((p.x + 1) / 2 * innerWidth - from.x) * dx + ((1 - p.y) / 2 * innerHeight - from.y) * dy) / (dx * dx + dy * dy);
    return t > -0.15 && t < 1.15;
  });
}
function cut(n, o, reaches) {
  endTest();
  const { scale } = body, done = slice(shape, body, n.toArray(), o.toArray(), reaches);
  if (!done) return say(shape.pieces.length > 12 ? 'That is as small as it gets. Mend it to start again.' : 'Draw the line right across the jelly.');
  adopt(done.shape);
  body.x.set(done.x); body.prev.set(done.x); body.v.set(done.v);
  body.scale = scale;
  body.updateCenter();
  audio.cut();
  navigator.vibrate?.(12);
}
$('slice').onclick = (e) => {
  if (e.detail === 0) { // from the keyboard: cut through the middle, turning a little each time
    const a = 0.5 + turns++ * 2.4;
    return cut(new Vector3(Math.cos(a), 0, Math.sin(a)), new Vector3(...body.center));
  }
  slicing = !slicing;
  $('slice').setAttribute('aria-pressed', slicing);
  document.body.classList.toggle('slicing', slicing);
  say(slicing ? 'Draw a line across the jelly to cut it.' : 'Press to poke, drag to stretch.');
};

const aimPoint = new Vector3();
function moveGrab(dt) {
  const g = grabbing;
  g.age += dt;
  const pulling = Math.min(g.pull.length() / 0.45, 1);
  const press = 0.52 * (1 - Math.exp(-g.age * 22)) * (1 - pulling);
  aimPoint.copy(g.base).add(g.pull).addScaledVector(g.push, press);
  const reach = Math.hypot(aimPoint.x, aimPoint.z);
  if (reach > 2) { aimPoint.x *= 2 / reach; aimPoint.z *= 2 / reach; }
  aimPoint.y = Math.min(Math.max(aimPoint.y, 0.1), 3);
  const t = body.grab.target, follow = 1 - Math.exp(-dt * 26);
  t[0] += (aimPoint.x - t[0]) * follow; t[1] += (aimPoint.y - t[1]) * follow; t[2] += (aimPoint.z - t[2]) * follow;
}

// ------------------------------------------------------------------ physics tests
let test = null;
let puff = 0, deflateAt = 0; // extra size from pumping, and seconds until the air escapes
const top = () => { let m = 0; for (let i = 1; i < body.x.length; i += 3) if (body.x[i] > m) m = body.x[i]; return m; };
const ease = (t) => t * t * (3 - 2 * t);
const TESTS = {
  drop: {
    length: 0,
    start() {
      const spin = [Math.random() - 0.5, 0, Math.random() - 0.5].map((v) => v * 2.4);
      body.reset(1.4); // also stands a toppled bear back up
      body.updateCenter();
      const [cx, cy, cz] = body.center, { x, v } = body;
      for (let i = 0; i < x.length; i += 3) {
        const rx = x[i] - cx, ry = x[i + 1] - cy, rz = x[i + 2] - cz;
        v[i] = -spin[2] * ry; v[i + 1] = spin[2] * rx - spin[0] * rz; v[i + 2] = spin[0] * ry;
      }
      audio.bloop(180, 420, 0.22, 0.12);
    },
  },
  squash: {
    length: 1.5,
    start() { this.from = top() + 0.25; this.to = shape.height * 0.42; audio.bloop(170, 62, 0.75, 0.22); },
    step(t) {
      if (t < 0.6) body.plate = this.from + (this.to - this.from) * ease(t / 0.6);
      else if (t < 0.95) body.plate = this.to;
      else body.plate = this.to + (this.from + 0.7 - this.to) * ease((t - 0.95) / 0.55);
      view.plate.position.y = body.plate + 0.045;
      view.u.uOpacity.value = Math.min(1, t * 6, (1.5 - t) * 5);
    },
    end() { body.plate = Infinity; view.u.uOpacity.value = 0; dirty = true; },
  },
  press: {
    length: 5.4,
    start() {
      this.from = top() + 0.5;
      this.to = Math.max(shape.height * 0.17, 0.2);
      body.friction = 0; // oiled plates let the jelly flow outward
      body.plateRadius = 1.5;
      body.plateAt = [body.center[0], body.center[2]];
      tiltTo = 1.45; tilting = true;
      audio.motor(3.9);
    },
    step(t) {
      // Quick approach, slow relentless squeeze, a pause to admire it, then a fast release.
      const touch = this.from - 0.42;
      if (t < 0.6) body.plate = this.from + (touch - this.from) * ease(t / 0.6);
      else if (t < 3.8) body.plate = this.to + (touch - this.to) * (1 - (t - 0.6) / 3.2) ** 1.5;
      else if (t < 4.5) body.plate = this.to;
      else {
        if (body.friction === 0) { body.friction = 0.9; audio.hush(); audio.air(900, 260, 0.6, 0.12); audio.bloop(80, 300, 0.4, 0.3); }
        body.plate = this.to + 4.2 * ((t - 4.5) / 0.9) ** 1.6;
      }
      view.u.uPress.value.set(body.plateAt[0], body.plate, body.plateAt[1]);
    },
    end() { body.plate = body.plateRadius = Infinity; view.u.uPress.value.y = 100; body.friction = 0.9; audio.hush(); tiltTo = null; tilting = true; dirty = true; },
  },
  inflate: {
    length: 0,
    start() {
      puff = Math.min(puff + 0.13, 0.52); // four or five pumps fill it
      deflateAt = 2.4;
      const f = 300 + 900 * puff;
      audio.air(f, f * 1.9, 0.3, 0.16);
      audio.bloop(110 + 160 * puff, 190 + 330 * puff, 0.24, 0.16);
    },
  },
  mend: {
    length: 0.5,
    start() { audio.bloop(120, 340, 0.5, 0.22); },
    step(t, dt) {
      const { x, v, rest } = body, k = 1 - Math.exp(-dt * 16);
      for (let i = 0; i < x.length; i++) { x[i] += (rest[i] - x[i]) * k; v[i] = 0; }
    },
    end() {
      adopt(buildShape(recipe.shape));
      body.scale = 1.18; // the seams close with a little swell
      audio.slap(0.25);
    },
  },
  spin: {
    length: 1.15,
    start() { body.friction = 0; audio.air(180, 900, 1.5, 0.12); },
    step() { body.spin = 36; },
    end() { body.spin = 0; body.friction = 0.9; },
  },
  shake: {
    length: 1.3,
    step(t) { const k = Math.sin((Math.PI * t) / 1.3) * 30; body.accel[0] = k * Math.sin(t * 21); body.accel[2] = k * 0.5 * Math.sin(t * 16 + 1); },
    end() { body.accel.fill(0); },
  },
  twist: {
    length: 0.75,
    step(t) { body.twist = t < 0.3 ? 55 : t < 0.6 ? -75 : 0; },
    end() { body.twist = 0; },
  },
};
function endTest() { const ended = test; test = null; if (ended) TESTS[ended.name].end?.(); }
function startTest(name) {
  endTest();
  endGrab();
  body.wake();
  test = { name, t: 0 };
  TESTS[name].start?.();
}
document.querySelectorAll('[data-test]').forEach((b) => { b.onclick = () => startTest(b.dataset.test); });

let slow = false;
const toggle = (id, set) => { $(id).onclick = () => $(id).setAttribute('aria-pressed', set()); };
toggle('slow', () => (slow = !slow));
toggle('sound', () => { audio.hush(); return (audio.on = !audio.on); });

$('photo').onclick = () => {
  view.render(center); // the drawing buffer is only readable right after a draw
  canvas.toBlob((blob) => {
    if (!blob) return say('The photo could not be saved. Try again.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'jelly.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
};

// ------------------------------------------------------------------ layout and loop
let ratio = Math.min(Math.max(devicePixelRatio, 1.5), 2); // supersample ordinary screens; the loop backs off if that is too much
function layout() {
  const w = innerWidth, h = innerHeight;
  // Frame the jelly in the space the controls leave free.
  const bare = document.body.classList.contains('bare'), wide = w > 760;
  const box = $('panel').getBoundingClientRect();
  const dx = !bare && wide ? (w - box.left) / 2 : 0, dy = !bare && !wide ? (h - box.top) / 2 : 0;
  const zoomOut = Math.max(h / (h - 2 * dy), (1.02 * h) / (w - 2 * dx));
  camera.fov = (Math.atan(Math.tan((14 * Math.PI) / 180) * Math.min(zoomOut, 3)) * 360) / Math.PI;
  view.resize(w, h, Math.min(ratio, Math.sqrt(3.2e6 / (w * h))));
  camera.setViewOffset(w, h, dx, dy, w, h);
  dirty = true;
}
addEventListener('resize', layout);

createUI(recipe, (_, keys) => {
  if (keys.includes('setting')) view.setSetting(recipe.setting);
  if (keys.includes('color') || keys.includes('clarity')) view.setGel(recipe.color, recipe.clarity);
  if (keys.includes('shape')) { endTest(); setShape(recipe.shape); measure(); tilting = true; }
  applyPhysics();
  dirty = true;
});
const measure = () => { shape.height ??= shape.surface.position.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), 0); };

view.setSetting(recipe.setting);
view.setGel(recipe.color, recipe.clarity);
setShape(recipe.shape);
measure();
layout();

let last = performance.now(), owed = 0, slowFrames = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - last) / 1000;
  last = now;
  const dt = Math.min(real, 1 / 30) * (slow ? 0.18 : 1);
  if (tilting) {
    orbit.setFromVector3(offset.copy(camera.position).sub(controls.target));
    const left = (tiltTo ?? TILT[recipe.shape] ?? 1.38) - orbit.phi;
    orbit.phi += left * (1 - Math.exp(-real * 5));
    camera.position.setFromSpherical(orbit).add(controls.target);
    if (Math.abs(left) < 0.003) tilting = false;
  }
  controls.update();
  if (hover) { aim(hover); document.body.classList.toggle('over', !!hitJelly()); hover = null; }

  const active = !body.asleep || grabbing || test || puff;
  if (active) {
    if (test) {
      const kind = TESTS[test.name];
      test.t += dt;
      if (test.t >= kind.length) endTest(); else kind.step(test.t, dt);
    }
    if (grabbing) moveGrab(dt);
    if (puff && (deflateAt -= dt) <= 0) { audio.air(1500, 240, 0.9, 0.2 * (puff / 0.52)); puff = 0; }
    body.scale += (1 + puff - body.scale) * (1 - Math.exp(-dt * (puff ? 14 : 5)));
    // Step back a little so a fully pumped jelly still fits the frame.
    camera.zoom = 1 / (1 + 0.75 * (body.scale - 1));
    camera.updateProjectionMatrix();
    owed += dt;
    for (; owed >= SUBSTEP; owed -= SUBSTEP) body.step();
    if (body.impact && !grabbing) {
      const hard = Math.min(body.impact / 7, 1) ** 1.5; // each smaller bounce is clearly quieter
      audio.slap(0.6 * hard);
      audio.bloop(150 + 60 * recipe.firmness, 70, 0.2 + 0.2 * hard, 0.3 * hard);
    }
    body.impact = 0;
    skin();
  }
  if (!active && !dirty) return; // nothing moved: leave the last picture up and let the GPU rest
  dirty = false;
  center.fromArray(body.center);
  view.render(center);

  // Trade resolution for smoothness on slower devices.
  slowFrames = real > 0.021 && real < 0.2 ? slowFrames + 1 : Math.max(0, slowFrames - 0.5);
  if (slowFrames > 30 && ratio > 0.6) { ratio = Math.max(0.6, ratio * 0.82); slowFrames = 0; layout(); }
}
requestAnimationFrame(frame);
if (import.meta.env.DEV) window.jelly = { get body() { return body; }, view, controls, get ratio() { return ratio; }, startTest };
