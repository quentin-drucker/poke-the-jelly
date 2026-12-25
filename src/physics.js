// Extended position-based dynamics (XPBD) on a stable neo-Hookean tetrahedral solid.

export const SUBSTEP = 1 / 600;

export class SoftBody {
  /** @param {{position: Float64Array, tets: Uint32Array, h: number, owner: Uint8Array}} lattice owner: which piece each node is in */
  constructor({ position, tets, h, owner }) {
    this.rest = position;
    this.tets = tets;
    this.n = position.length / 3;
    this.x = Float64Array.from(position);
    this.prev = Float64Array.from(position);
    this.v = new Float64Array(position.length);
    this.invMass = new Float64Array(this.n);

    this.stiffness = 220;
    this.viscosity = 0.3;
    this.gravity = 9.8;
    this.friction = 0.9;
    this.plate = Infinity; // height of a pressing plate
    this.plateRadius = Infinity; // a round ram lets jelly ooze past its rim
    this.plateAt = [0, 0];
    this.bounds = 2.3;
    this.accel = [0, 0, 0]; // extra uniform acceleration (table shake)
    this.twist = 0; // turning acceleration that grows with height
    this.spin = 0; // turning acceleration of the whole jelly
    this.scale = 1; // inflation: multiplies every resting length
    this.grab = null; // { w, sumSq, target: [x, y, z] }
    this.impact = 0; // speed of the last landing, until the app reads it
    this.airTime = 0;
    this.h = h;
    this.owner = owner;
    this.touching = []; // pairs of nodes where two sliced pieces meet
    this.sinceSearch = 0;
    this.quiet = 0;
    this.grounded = false;

    const count = tets.length / 4;
    this.q = new Float64Array(count * 9);
    this.vol = new Float64Array(count);
    const mass = new Float64Array(this.n), edges = new Set();
    for (let t = 0; t < count; t++) {
      const [a, b, c, d] = tets.subarray(t * 4, t * 4 + 4), p = position;
      const m = [];
      for (let r = 0; r < 3; r++) for (const j of [b, c, d]) m.push(p[j * 3 + r] - p[a * 3 + r]);
      const c0 = m[4] * m[8] - m[5] * m[7], c1 = m[5] * m[6] - m[3] * m[8], c2 = m[3] * m[7] - m[4] * m[6];
      const det = m[0] * c0 + m[1] * c1 + m[2] * c2;
      this.q.set([
        c0, m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
        c1, m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
        c2, m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
      ].map((v) => v / det), t * 9);
      this.vol[t] = det / 6;
      const ids = [a, b, c, d];
      for (let i = 0; i < 4; i++) {
        mass[ids[i]] += det / 24;
        for (let j = i + 1; j < 4; j++) edges.add(Math.min(ids[i], ids[j]) * 65536 + Math.max(ids[i], ids[j]));
      }
    }
    // Very light nodes flutter between substeps against the stiff volume constraint.
    const lightest = 0.6 * mass.reduce((a, b) => a + b, 0) / this.n;
    for (let i = 0; i < this.n; i++) this.invMass[i] = 1 / Math.max(mass[i], lightest);
    this.edges = new Uint16Array(edges.size * 2);
    let e = 0;
    for (const k of edges) { this.edges[e++] = k >>> 16; this.edges[e++] = k & 65535; }
    this.center = [0, 0, 0];
    this.updateCenter();
    this.findSkin();
  }

  /** Outer triangles, needed only so that sliced pieces can push on each other. */
  findSkin() {
    this.skin = [];
    if (!this.owner?.at(-1)) return;
    const faces = new Map(), { tets: t } = this;
    for (let e = 0; e < t.length; e += 4) {
      const [a, b, c, d] = t.subarray(e, e + 4);
      for (const f of [[a, c, b], [a, b, d], [a, d, c], [b, c, d]]) {
        const key = [...f].sort((p, q) => p - q).join();
        if (!faces.delete(key)) faces.set(key, f);
      }
    }
    this.skin = [...faces.values()];
    this.skinNodes = [...new Set(this.skin.flat())];
    this.normal = new Float64Array(this.x.length);
  }

  /** Pair each outer node with the closest outer node of another piece. */
  findTouching() {
    const { x, normal: m, owner, skinNodes } = this, reach = (this.h * this.scale * 1.15) ** 2;
    m.fill(0);
    for (const [i, j, k] of this.skin) {
      const a = i * 3, b = j * 3, c = k * 3;
      const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2];
      const vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const o of [a, b, c]) { m[o] += nx; m[o + 1] += ny; m[o + 2] += nz; }
    }
    for (const i of skinNodes) { const o = i * 3, l = Math.hypot(m[o], m[o + 1], m[o + 2]) || 1; m[o] /= l; m[o + 1] /= l; m[o + 2] /= l; }
    this.touching.length = 0;
    for (const i of skinNodes) {
      let best = reach, mate = -1;
      const a = i * 3;
      for (const j of skinNodes) {
        if (owner[i] === owner[j]) continue;
        const b = j * 3, dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2], d = dx * dx + dy * dy + dz * dz;
        if (d < best && m[a] * m[b] + m[a + 1] * m[b + 1] + m[a + 2] * m[b + 2] < 0) { best = d; mate = j; }
      }
      if (mate >= 0) this.touching.push(i, mate);
    }
  }

  solveTouching() {
    if (!this.skin.length) return;
    if (this.sinceSearch-- <= 0) { this.findTouching(); this.sinceSearch = 9; }
    const { x, normal: m, invMass, touching } = this;
    for (let t = 0; t < touching.length; t += 2) {
      const i = touching[t], j = touching[t + 1], a = i * 3, b = j * 3;
      const depth = (x[b] - x[a]) * m[b] + (x[b + 1] - x[a + 1]) * m[b + 1] + (x[b + 2] - x[a + 2]) * m[b + 2];
      if (depth <= 0) continue;
      const s = (0.5 * depth) / (invMass[i] + invMass[j]), p = s * invMass[i], r = s * invMass[j];
      for (let k = 0; k < 3; k++) { x[a + k] += m[b + k] * p; x[b + k] -= m[b + k] * r; }
    }
  }

  updateCenter() {
    let x = 0, y = 0, z = 0, m = 0;
    for (let i = 0; i < this.n; i++) {
      const w = 1 / this.invMass[i];
      x += this.x[i * 3] * w; y += this.x[i * 3 + 1] * w; z += this.x[i * 3 + 2] * w; m += w;
    }
    this.center[0] = x / m; this.center[1] = y / m; this.center[2] = z / m;
  }

  volume() {
    let v = 0;
    const p = this.x;
    for (let t = 0; t < this.tets.length; t += 4) {
      const a = this.tets[t] * 3, b = this.tets[t + 1] * 3, c = this.tets[t + 2] * 3, d = this.tets[t + 3] * 3;
      const ax = p[b] - p[a], ay = p[b + 1] - p[a + 1], az = p[b + 2] - p[a + 2];
      const bx = p[c] - p[a], by = p[c + 1] - p[a + 1], bz = p[c + 2] - p[a + 2];
      const cx = p[d] - p[a], cy = p[d + 1] - p[a + 1], cz = p[d + 2] - p[a + 2];
      v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    }
    return v / 6;
  }

  reset(height = 0) {
    this.x.set(this.rest);
    this.v.fill(0);
    for (let i = 1; i < this.x.length; i += 3) this.x[i] += height;
    this.prev.set(this.x);
    this.grab = null;
    this.wake();
  }

  wake() { this.quiet = 0; }
  get asleep() { return this.quiet > 300; }

  /** Hold a soft patch of jelly around a rest-space point. */
  startGrab(px, py, pz, piece = 0, radius = 0.36) {
    const w = new Float64Array(this.n);
    let sum = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.owner[i] !== piece) continue;
      const dx = this.rest[i * 3] - px, dy = this.rest[i * 3 + 1] - py, dz = this.rest[i * 3 + 2] - pz;
      const g = Math.exp(-(dx * dx + dy * dy + dz * dz) / (radius * radius));
      if (g > 0.02) sum += w[i] = g;
    }
    let sumSq = 0;
    for (let i = 0; i < this.n; i++) { w[i] /= sum; sumSq += w[i] * w[i]; }
    this.grab = { w, sumSq, target: [0, 0, 0] };
    this.grab.target = this.grabPoint();
    this.wake();
    return this.grab.target.slice();
  }

  grabPoint() {
    const c = [0, 0, 0], { w } = this.grab;
    for (let i = 0; i < this.n; i++) if (w[i]) for (let k = 0; k < 3; k++) c[k] += w[i] * this.x[i * 3 + k];
    return c;
  }

  step(h = SUBSTEP) {
    const { x, v, prev, n, invMass } = this;
    // Sticky contact gives rolling resistance; in the air there is almost no drag.
    const drag = Math.exp(-(this.grounded ? 0.9 : 0.1) * h);
    const cx = this.center[0], cz = this.center[2];
    // Gentle homing so a rolling jelly drifts back to the middle of the table.
    // Under the ram the pull is strong, or the slippery jelly would squirt out to one side.
    const pressed = this.plateRadius < Infinity, pull = pressed ? 150 : this.grab ? 0 : 0.5;
    const homeX = pull * ((pressed ? this.plateAt[0] : 0) - cx), homeZ = pull * ((pressed ? this.plateAt[1] : 0) - cz);
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const tw = this.twist * x[j + 1] + this.spin;
      v[j] = (v[j] + h * (this.accel[0] + homeX - tw * (x[j + 2] - cz))) * drag;
      v[j + 1] = (v[j + 1] + h * (this.accel[1] - this.gravity)) * drag;
      v[j + 2] = (v[j + 2] + h * (this.accel[2] + homeZ + tw * (x[j] - cx))) * drag;
      const s2 = v[j] * v[j] + v[j + 1] * v[j + 1] + v[j + 2] * v[j + 2];
      const cap = s2 > 625 ? 25 / Math.sqrt(s2) : 1;
      for (let k = j; k < j + 3; k++) { prev[k] = x[k]; v[k] *= cap; x[k] += h * v[k]; }
    }
    this.solveElastic(h);
    this.solveGrab();
    this.solveTouching();
    this.solveContacts(h);

    let fastest = 0;
    for (let k = 0; k < x.length; k++) {
      v[k] = (x[k] - prev[k]) / h;
      const a = Math.abs(v[k]);
      if (a > fastest) fastest = a;
    }
    this.dampEdges(h);
    const before = this.center[1];
    this.updateCenter();
    // Only the whole jelly coming down counts. A wobble re-touches the table many times a second.
    if (this.grounded) {
      const fall = (before - this.center[1]) / h;
      if (this.airTime > 0.12 && fall > 1.2) this.impact = fall;
      this.airTime = 0;
    } else this.airTime += h;
    if (!Number.isFinite(this.center[0])) this.reset(0.4);
    this.quiet = fastest < 0.02 && !this.grab && this.plate === Infinity ? this.quiet + 1 : 0;
  }

  solveElastic(h) {
    const { x, tets, q, vol, invMass } = this;
    const mu = this.stiffness, lambda = mu * 14, ih2 = 1 / (h * h), gamma = 1 + mu / lambda;
    const g = 1 / this.scale, size = this.scale ** 3;
    for (let t = 0, m = 0, e = 0; e < vol.length; t += 4, m += 9, e++) {
      const a = tets[t] * 3, b = tets[t + 1] * 3, c = tets[t + 2] * 3, d = tets[t + 3] * 3;
      const wa = invMass[tets[t]], wb = invMass[tets[t + 1]], wc = invMass[tets[t + 2]], wd = invMass[tets[t + 3]];
      const q0 = q[m] * g, q1 = q[m + 1] * g, q2 = q[m + 2] * g, q3 = q[m + 3] * g, q4 = q[m + 4] * g, q5 = q[m + 5] * g, q6 = q[m + 6] * g, q7 = q[m + 7] * g, q8 = q[m + 8] * g;
      for (let pass = 0; pass < 2; pass++) {
        const x0 = x[a], y0 = x[a + 1], z0 = x[a + 2];
        const px = x[b] - x0, py = x[b + 1] - y0, pz = x[b + 2] - z0;
        const rx = x[c] - x0, ry = x[c + 1] - y0, rz = x[c + 2] - z0;
        const sx = x[d] - x0, sy = x[d + 1] - y0, sz = x[d + 2] - z0;
        // Columns of the deformation gradient F.
        const ax = px * q0 + rx * q3 + sx * q6, ay = py * q0 + ry * q3 + sy * q6, az = pz * q0 + rz * q3 + sz * q6;
        const bx = px * q1 + rx * q4 + sx * q7, by = py * q1 + ry * q4 + sy * q7, bz = pz * q1 + rz * q4 + sz * q7;
        const cx = px * q2 + rx * q5 + sx * q8, cy = py * q2 + ry * q5 + sy * q8, cz = pz * q2 + rz * q5 + sz * q8;
        let C, k, ux, uy, uz, vx, vy, vz, wx, wy, wz;
        if (pass === 0) { // shape
          C = Math.sqrt(ax * ax + ay * ay + az * az + bx * bx + by * by + bz * bz + cx * cx + cy * cy + cz * cz);
          if (C < 1e-9) continue;
          const i = 1 / C;
          ux = ax * i; uy = ay * i; uz = az * i; vx = bx * i; vy = by * i; vz = bz * i; wx = cx * i; wy = cy * i; wz = cz * i;
          k = mu;
        } else { // volume
          ux = by * cz - bz * cy; uy = bz * cx - bx * cz; uz = bx * cy - by * cx;
          vx = cy * az - cz * ay; vy = cz * ax - cx * az; vz = cx * ay - cy * ax;
          wx = ay * bz - az * by; wy = az * bx - ax * bz; wz = ax * by - ay * bx;
          C = ax * ux + ay * uy + az * uz - gamma;
          k = lambda;
        }
        const gbx = ux * q0 + vx * q1 + wx * q2, gby = uy * q0 + vy * q1 + wy * q2, gbz = uz * q0 + vz * q1 + wz * q2;
        const gcx = ux * q3 + vx * q4 + wx * q5, gcy = uy * q3 + vy * q4 + wy * q5, gcz = uz * q3 + vz * q4 + wz * q5;
        const gdx = ux * q6 + vx * q7 + wx * q8, gdy = uy * q6 + vy * q7 + wy * q8, gdz = uz * q6 + vz * q7 + wz * q8;
        const gax = -gbx - gcx - gdx, gay = -gby - gcy - gdy, gaz = -gbz - gcz - gdz;
        const sum = wa * (gax * gax + gay * gay + gaz * gaz) + wb * (gbx * gbx + gby * gby + gbz * gbz)
          + wc * (gcx * gcx + gcy * gcy + gcz * gcz) + wd * (gdx * gdx + gdy * gdy + gdz * gdz);
        const s = -C / (sum + ih2 / (k * vol[e] * size));
        x[a] += gax * s * wa; x[a + 1] += gay * s * wa; x[a + 2] += gaz * s * wa;
        x[b] += gbx * s * wb; x[b + 1] += gby * s * wb; x[b + 2] += gbz * s * wb;
        x[c] += gcx * s * wc; x[c + 1] += gcy * s * wc; x[c + 2] += gcz * s * wc;
        x[d] += gdx * s * wd; x[d + 1] += gdy * s * wd; x[d + 2] += gdz * s * wd;
      }
    }
  }

  solveGrab() {
    if (!this.grab) return;
    const { w, sumSq, target } = this.grab, c = this.grabPoint();
    let dx = target[0] - c[0], dy = target[1] - c[1], dz = target[2] - c[2];
    const len = Math.hypot(dx, dy, dz);
    const s = (0.25 * Math.min(1, 0.05 / (len + 1e-9))) / sumSq;
    dx *= s; dy *= s; dz *= s;
    for (let i = 0; i < this.n; i++) if (w[i]) {
      this.x[i * 3] += w[i] * dx; this.x[i * 3 + 1] += w[i] * dy; this.x[i * 3 + 2] += w[i] * dz;
    }
  }

  solveContacts(h) {
    const { x, prev } = this;
    this.grounded = false;
    for (let j = 0; j < x.length; j += 3) {
      let depth = -x[j + 1];
      if (depth > 0) {
        this.grounded = true;
        x[j + 1] = 0;
      } else if (x[j + 1] > this.plate) {
        const px = x[j] - this.plateAt[0], pz = x[j + 2] - this.plateAt[1], out = Math.hypot(px, pz);
        const over = x[j + 1] - this.plate, rim = this.plateRadius - out;
        if (rim > 0 && rim < over) { // beside the ram: slide out along its wall
          const s = this.plateRadius / (out || 1);
          x[j] = this.plateAt[0] + px * s; x[j + 2] = this.plateAt[1] + pz * s;
        } else if (rim > 0) { depth = over; x[j + 1] = this.plate; }
      } else depth = 0;
      if (depth > 0) {
        const dx = x[j] - prev[j], dz = x[j + 2] - prev[j + 2], len = Math.hypot(dx, dz);
        const keep = len > 1e-12 ? Math.max(0, 1 - (this.friction * depth) / len) : 0;
        x[j] = prev[j] + dx * keep; x[j + 2] = prev[j + 2] + dz * keep;
      }
      const r = Math.hypot(x[j], x[j + 2]);
      if (r > this.bounds) {
        const s = 1 + (this.bounds / r - 1) * 0.08;
        x[j] *= s; x[j + 2] *= s;
      }
    }
  }

  /** Internal friction along edges. Conserves momentum, so it never slows falling or spinning. */
  dampEdges(h) {
    const { x, v, edges, invMass } = this;
    const k = 1 - Math.exp(-(0.4 + 60 * this.viscosity * this.viscosity) * h);
    for (let e = 0; e < edges.length; e += 2) {
      const i = edges[e], j = edges[e + 1], a = i * 3, b = j * 3;
      const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2];
      const rel = (v[b] - v[a]) * dx + (v[b + 1] - v[a + 1]) * dy + (v[b + 2] - v[a + 2]) * dz;
      const s = (k * rel) / ((dx * dx + dy * dy + dz * dz + 1e-12) * (invMass[i] + invMass[j]));
      const p = s * invMass[i], r = s * invMass[j];
      v[a] += dx * p; v[a + 1] += dy * p; v[a + 2] += dz * p;
      v[b] -= dx * r; v[b + 1] -= dy * r; v[b + 2] -= dz * r;
    }
  }
}
