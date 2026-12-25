// Turns signed-distance shapes into (1) a smooth render mesh, (2) a tetrahedral
// lattice for the physics, and (3) smooth weights that bind one to the other.

const { hypot, min, max, abs, sqrt, cos, atan2 } = Math;
const smin = (a, b, k) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);
const ball = (x, y, z, cx, cy, cz, rx, ry = rx, rz = rx) => {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = hypot(px / rx, py / ry, pz / rz);
  const k1 = hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 < 1e-9 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

// Every shape rests on y = 0 and is roughly two units wide.
export const SHAPES = {
  blob: (x, y, z) => smax(ball(x, y, z, 0, 0.62, 0, 1.18, 0.98, 1.18), -y, 0.22),
  cube: (x, y, z) => {
    const r = 0.2, h = 0.8;
    const qx = abs(x) - h + r, qy = abs(y - h) - h + r, qz = abs(z) - h + r;
    return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
  },
  pudding: (x, y, z) => {
    const rad = hypot(x, z);
    const flute = 0.065 * cos(10 * atan2(z, x)) * min(1, rad * 1.4);
    const side = (rad - (1.17 - 0.3 * y) - flute) * 0.86;
    const top = y - 1.22 + 0.2 * Math.exp(-rad * rad * 7);
    return smax(smax(side, top * 0.9, 0.34), -y, 0.12);
  },
  ring: (x, y, z) => {
    const q = hypot(x, z) - 0.8;
    return smax(hypot(q, (y - 0.42) * 0.94) - 0.46, -y, 0.12);
  },
  heart: (x, y, z) => {
    // Puffy heart lying on its back, point toward the camera.
    const px = abs(x) / 1.18, pz = (0.62 - z) / 1.18;
    let d;
    if (pz + px > 1) d = hypot(px - 0.25, pz - 0.75) - sqrt(2) / 4;
    else {
      const m = 0.5 * max(px + pz, 0);
      d = sqrt(min(px * px + (pz - 1) ** 2, (px - m) ** 2 + (pz - m) ** 2)) * Math.sign(px - pz);
    }
    d *= 1.18;
    const r = 0.36, qy = abs(y - 0.5) - 0.5 + r, qd = d + r - 0.2;
    return hypot(max(qd, 0), max(qy, 0)) + min(max(qd, qy), 0) - r;
  },
  bear: (x, y, z) => {
    const ax = abs(x);
    let d = ball(x, y, z, 0, 0.66, 0, 0.62, 0.68, 0.52);
    d = smin(d, ball(x, y, z, 0, 1.5, 0.04, 0.52, 0.47, 0.46), 0.16);
    d = smin(d, ball(ax, y, z, 0.38, 1.87, 0, 0.2, 0.2, 0.17), 0.1);
    d = smin(d, ball(x, y, z, 0, 1.4, 0.44, 0.22, 0.17, 0.17), 0.1);
    d = smin(d, ball(ax, y, z, 0.5, 0.86, 0.34, 0.2, 0.2, 0.33), 0.12);
    d = smin(d, ball(ax, y, z, 0.44, 0.27, 0.42, 0.28, 0.28, 0.46), 0.14);
    return smax(d, -y, 0.1);
  },
};

const MIN = [-1.5, -0.12, -1.5], MAX = [1.5, 2.28, 1.5];

function gradient(f, x, y, z, out) {
  const e = 1e-3;
  out[0] = f(x + e, y, z) - f(x - e, y, z);
  out[1] = f(x, y + e, z) - f(x, y - e, z);
  out[2] = f(x, y, z + e) - f(x, y, z - e);
  const l = hypot(out[0], out[1], out[2]) || 1;
  const slope = l / (2 * e);
  out[0] /= l; out[1] /= l; out[2] /= l;
  return slope;
}

function projectToSurface(f, p, i, steps) {
  const g = [0, 0, 0];
  for (let s = 0; s < steps; s++) {
    const d = f(p[i], p[i + 1], p[i + 2]);
    const slope = max(gradient(f, p[i], p[i + 1], p[i + 2], g), 0.3);
    for (let k = 0; k < 3; k++) p[i + k] -= (g[k] * d) / slope;
  }
}

/** Surface nets: one vertex per cell that straddles the surface. */
export function buildSurface(f, LO = MIN, HI = MAX, h = 0.044) {
  const n = LO.map((lo, k) => Math.ceil((HI[k] - lo) / h) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const d = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++)
    d[at(i, j, k)] = f(LO[0] + i * h, LO[1] + j * h, LO[2] + k * h);

  const cell = new Int32Array(d.length).fill(-1);
  const pos = [], index = [];
  const step = [1, n[0], n[0] * n[1]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const c = at(i, j, k);
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) {
      const u = (a + 1) % 3, v = (a + 2) % 3, o = [0, 0, 0];
      o[u] = b & 1; o[v] = b >> 1;
      const p = c + o[0] * step[0] + o[1] * step[1] + o[2] * step[2];
      const d0 = d[p], d1 = d[p + step[a]];
      if (d0 < 0 === d1 < 0) continue;
      o[a] = d0 / (d0 - d1);
      sx += o[0]; sy += o[1]; sz += o[2]; count++;
    }
    if (!count) continue;
    cell[c] = pos.length / 3;
    pos.push(LO[0] + (i + sx / count) * h, LO[1] + (j + sy / count) * h, LO[2] + (k + sz / count) * h);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const p = at(i, j, k);
    for (let a = 0; a < 3; a++) {
      const inside = d[p] < 0;
      if (inside === d[p + step[a]] < 0) continue;
      const u = step[(a + 1) % 3], v = step[(a + 2) % 3];
      const q = [cell[p - u - v], cell[p - v], cell[p], cell[p - u]];
      if (!inside) q.reverse();
      index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
  const position = new Float32Array(pos);
  for (let i = 0; i < position.length; i += 3) projectToSurface(f, position, i, 3);
  return { position, index: new Uint32Array(index) };
}

const TETS = [
  [[0, 1, 3, 5], [0, 3, 2, 6], [0, 5, 4, 6], [3, 5, 6, 7], [0, 3, 5, 6]],
  [[1, 0, 2, 4], [1, 2, 3, 7], [1, 4, 5, 7], [2, 4, 6, 7], [1, 2, 4, 7]],
];
const vol6 = (p, a, b, c, d) => {
  a *= 3; b *= 3; c *= 3; d *= 3;
  const ax = p[b] - p[a], ay = p[b + 1] - p[a + 1], az = p[b + 2] - p[a + 2];
  const bx = p[c] - p[a], by = p[c + 1] - p[a + 1], bz = p[c + 2] - p[a + 2];
  const cx = p[d] - p[a], cy = p[d + 1] - p[a + 1], cz = p[d + 2] - p[a + 2];
  return ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
};

/** Largest group of tets joined face to face. One held by an edge would spin like a hinge. */
function faceConnected(tets) {
  const faces = new Map();
  const facesOf = (t) => [0, 1, 2, 3].map((skip) => t.filter((_, i) => i !== skip).sort((a, b) => a - b).join());
  tets.forEach((t, i) => { for (const f of facesOf(t)) faces.set(f, [...(faces.get(f) ?? []), i]); });
  const seen = new Uint8Array(tets.length);
  let best = [];
  for (let i = 0; i < tets.length; i++) {
    if (seen[i]) continue;
    const group = [i];
    seen[i] = 1;
    for (let g = 0; g < group.length; g++) for (const f of facesOf(tets[group[g]])) for (const o of faces.get(f))
      if (!seen[o]) { seen[o] = 1; group.push(o); }
    if (group.length > best.length) best = group;
  }
  return best.map((i) => tets[i]);
}

/** Cell size that fills the shape with about 520 cells, so every shape costs the same. */
function cellSize(f) {
  let inside = 0;
  const s = 0.08;
  for (let x = MIN[0]; x < MAX[0]; x += s) for (let y = 0; y < MAX[1]; y += s) for (let z = MIN[2]; z < MAX[2]; z += s)
    if (f(x, y, z) < 0) inside++;
  return Math.cbrt((inside * s ** 3) / 520);
}

/** Tet lattice whose outer nodes are pulled onto the surface, so contacts are accurate. */
export function buildLattice(f, h = cellSize(f)) {
  const nx = 2 * Math.ceil(1.5 / h), ny = Math.ceil(2.4 / h), stride = nx + 1;
  const key = (i, j, k) => i + stride * (j + (ny + 1) * k);
  const ids = new Map(), nodes = [], used = [], cells = [];
  for (let k = 0; k < nx; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i - nx / 2) * h, y = j * h, z = (k - nx / 2) * h;
    if (f(x + h / 2, y + h / 2, z + h / 2) >= 0) continue;
    const c = [];
    for (let v = 0; v < 8; v++) {
      const a = i + (v & 1), b = j + ((v >> 1) & 1), e = k + (v >> 2), id = key(a, b, e);
      if (!ids.has(id)) {
        ids.set(id, used.length);
        nodes.push((a - nx / 2) * h, b * h, (e - nx / 2) * h);
        used.push(0);
      }
      const m = ids.get(id);
      used[m]++;
      c.push(m);
    }
    cells.push([c, (i + j + k) & 1]);
  }
  const pos = new Float64Array(nodes);
  for (let i = 0; i < used.length; i++) if (used[i] < 8) projectToSurface(f, pos, i * 3, 5);

  let tets = [];
  for (const [c, parity] of cells) for (const t of TETS[parity]) tets.push(t.map((v) => c[v]));
  const minVol = h ** 3 * 0.12;
  tets = tets.filter((t) => {
    // The lattice orientation is known from the undeformed cell; flipped cells are discarded.
    const before = vol6(nodes, ...t);
    if (before < 0) [t[2], t[3]] = [t[3], t[2]];
    return vol6(pos, ...t) > minVol;
  });

  tets = faceConnected(tets);

  const remap = new Int32Array(used.length).fill(-1), out = [];
  for (const t of tets) for (let q = 0; q < 4; q++) {
    if (remap[t[q]] < 0) { remap[t[q]] = out.length / 3; out.push(...pos.subarray(t[q] * 3, t[q] * 3 + 3)); }
    t[q] = remap[t[q]];
  }
  return { position: new Float64Array(out), tets: new Uint32Array(tets.flat()), h };
}

/** Moving-least-squares weights: smooth, sum to one, and reproduce any linear motion exactly. */
export function bind(surface, nodes, h) {
  const R = 2.15 * h, count = nodes.length / 3, start = [0], ids = [], weights = [];
  const m = new Float64Array(20);
  for (let v = 0; v < surface.length; v += 3) {
    let r = R, near;
    do {
      near = [];
      for (let i = 0; i < count; i++) {
        const x = (nodes[i * 3] - surface[v]) / r, y = (nodes[i * 3 + 1] - surface[v + 1]) / r, z = (nodes[i * 3 + 2] - surface[v + 2]) / r;
        const q = 1 - x * x - y * y - z * z;
        if (q > 0) near.push([i, q * q * q, x, y, z]);
      }
      r *= 1.25;
    } while (near.length < 10);

    m.fill(0);
    for (const [, w, x, y, z] of near) {
      const p = [1, x, y, z];
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) m[a * 5 + b] += w * p[a] * p[b];
    }
    for (let a = 1; a < 4; a++) m[a * 6] += 1e-5;
    m[4] = 1;
    for (let a = 0; a < 4; a++) { // Gauss-Jordan; the matrix is symmetric positive definite
      const inv = 1 / m[a * 6];
      for (let b = a; b < 5; b++) m[a * 5 + b] *= inv;
      for (let c = 0; c < 4; c++) if (c !== a) {
        const k = m[c * 5 + a];
        for (let b = a; b < 5; b++) m[c * 5 + b] -= k * m[a * 5 + b];
      }
    }
    for (const [i, w, x, y, z] of near) {
      ids.push(i);
      weights.push(w * (m[4] + m[9] * x + m[14] * y + m[19] * z));
    }
    start.push(ids.length);
  }
  return { start: new Uint32Array(start), ids: new Uint16Array(ids), weights: new Float32Array(weights) };
}

/** One connected lump: its distance function, mesh, lattice, weights and bounding box. Null if too thin to simulate. */
function buildPiece(f, lo, hi, h) {
  const lattice = buildLattice(f, h);
  if (lattice.tets.length < 4 * 12) return null;
  const surface = buildSurface(f, lo, hi), box = [[9, 9, 9], [-9, -9, -9]];
  surface.position.forEach((v, i) => { box[0][i % 3] = Math.min(box[0][i % 3], v); box[1][i % 3] = Math.max(box[1][i % 3], v); });
  return { f, surface, lattice, skin: bind(surface.position, lattice.position, lattice.h), lo: box[0], hi: box[1] };
}

const concat = (Type, arrays) => {
  const out = new Type(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) { out.set(a, at); at += a.length; }
  return out;
};
/** Lay several pieces end to end so one body and one mesh can hold them all. */
function join(pieces) {
  let node = 0, vert = 0, weight = 0;
  const parts = pieces.map((p) => {
    const part = {
      tets: p.lattice.tets.map((i) => i + node), index: p.surface.index.map((i) => i + vert),
      ids: p.skin.ids.map((i) => i + node), start: p.skin.start.subarray(0, -1).map((i) => i + weight),
    };
    p.firstNode = node; p.firstVertex = vert;
    node += p.lattice.position.length / 3; vert += p.surface.position.length / 3; weight += p.skin.ids.length;
    return part;
  });
  const owner = new Uint8Array(node);
  pieces.forEach((p, i) => owner.fill(i, p.firstNode));
  return {
    pieces,
    surface: { position: concat(Float32Array, pieces.map((p) => p.surface.position)), index: concat(Uint32Array, parts.map((p) => p.index)) },
    lattice: { position: concat(Float64Array, pieces.map((p) => p.lattice.position)), tets: concat(Uint32Array, parts.map((p) => p.tets)), h: pieces[0].lattice.h, owner },
    skin: { start: concat(Uint32Array, [...parts.map((p) => p.start), [weight]]), ids: concat(Uint16Array, parts.map((p) => p.ids)), weights: concat(Float32Array, pieces.map((p) => p.skin.weights)) },
  };
}

const MAX_PIECES = 14;
/**
 * Cut every piece the plane n·(p - o) = 0 passes through. Returns the new shape with the motion of
 * the old one carried over ({ shape, x, v }), or null if nothing was cut.
 */
export function slice(shape, body, n, o, reaches = () => true) {
  const next = [];
  let cuts = 0;
  for (const [i, p] of shape.pieces.entries()) {
    const plane = shape.pieces.length + cuts < MAX_PIECES && restPlane(p, body, n, o, reaches);
    const halves = plane && [1, -1].map((side) => {
      const f = (x, y, z) => smax(p.f(x, y, z), side * (plane[0] * x + plane[1] * y + plane[2] * z - plane[3]) + 0.008, 0.05);
      const pad = 0.1;
      return buildPiece(f, p.lo.map((v) => v - pad), p.hi.map((v) => v + pad), p.lattice.h);
    });
    if (halves && halves[0] && halves[1]) { cuts++; next.push(...halves.map((half, k) => ({ half, from: i, push: k ? 0.55 : -0.55 }))); }
    else next.push({ half: p, from: i, push: 0 });
  }
  if (!cuts) return null;
  const old = shape.pieces.map((p) => p.firstNode), out = { ...join(next.map((q) => q.half)), height: shape.height };
  const x = new Float64Array(out.lattice.position.length), v = new Float64Array(x.length);
  next.forEach(({ half, from, push }) => {
    const p = shape.pieces[from], pos = half.lattice.position, at = half.firstNode * 3;
    if (half === p) {
      const a = old[from] * 3;
      x.set(body.x.subarray(a, a + pos.length), at); v.set(body.v.subarray(a, a + pos.length), at);
      return;
    }
    const w = bind(pos, p.lattice.position, p.lattice.h);
    for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) {
      let sx = 0, sv = 0;
      for (let j = w.start[i]; j < w.start[i + 1]; j++) { const q = (w.ids[j] + old[from]) * 3 + k; sx += w.weights[j] * body.x[q]; sv += w.weights[j] * body.v[q]; }
      x[at + i * 3 + k] = sx; v[at + i * 3 + k] = sv + push * n[k];
    }
  });
  return { shape: out, x, v };
}

/** Express a world-space plane in a piece's undeformed space, using its best-fit affine motion. */
function restPlane(p, body, n, o, reaches) {
  const X = p.lattice.position, count = X.length / 3, a = p.firstNode * 3, c = [0, 0, 0], C = [0, 0, 0];
  for (let i = 0; i < X.length; i++) { C[i % 3] += X[i] / count; c[i % 3] += body.x[a + i] / count; }
  if (!reaches(c)) return null;
  // Least squares fit of  n·(x - c) = m·(X - C)
  const S = new Float64Array(9), b = [0, 0, 0];
  for (let i = 0; i < X.length; i += 3) {
    const d = [X[i] - C[0], X[i + 1] - C[1], X[i + 2] - C[2]];
    const s = n[0] * (body.x[a + i] - c[0]) + n[1] * (body.x[a + i + 1] - c[1]) + n[2] * (body.x[a + i + 2] - c[2]);
    for (let r = 0; r < 3; r++) { b[r] += d[r] * s; for (let q = 0; q < 3; q++) S[r * 3 + q] += d[r] * d[q]; }
  }
  const det3 = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const D = det3(S), m = [0, 1, 2].map((k) => det3(S.map((v, i) => (i % 3 === k ? b[(i / 3) | 0] : v))) / D);
  const len = hypot(...m), offset = n[0] * (c[0] - o[0]) + n[1] * (c[1] - o[1]) + n[2] * (c[2] - o[2]);
  const d = m[0] * C[0] + m[1] * C[1] + m[2] * C[2] - offset;
  let above = 0;
  for (let i = 0; i < X.length; i += 3) if (m[0] * X[i] + m[1] * X[i + 1] + m[2] * X[i + 2] > d) above++;
  return above > count * 0.04 && above < count * 0.96 ? [m[0] / len, m[1] / len, m[2] / len, d / len] : null;
}

const cache = new Map();
export function buildShape(name) {
  if (!cache.has(name)) {
    const piece = buildPiece(SHAPES[name]);
    cache.set(name, { ...join([piece]), height: piece.hi[1] });
  }
  return cache.get(name);
}
