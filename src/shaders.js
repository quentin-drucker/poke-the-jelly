const noise = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec2 e = vec2(0, 1);
  return mix(mix(mix(hash3(i), hash3(i + e.yxx), f.x), mix(hash3(i + e.xyx), hash3(i + e.yyx), f.x), f.y),
             mix(mix(hash3(i + e.xxy), hash3(i + e.yxy), f.x), mix(hash3(i + e.xyy), hash3(i + e.yyy), f.x), f.y), f.z);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
`;

export const fullscreenVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

// ---------------------------------------------------------------- environments
// Each room is written as light sources seen from the jelly, then baked to a cubemap.
export const envFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform mat3 uFace;
uniform int uEnv;
${noise}
// Soft-edged rectangular light. c: direction to its center, s: half size at unit distance.
float panel(vec3 d, vec3 c, vec2 s, float soft, out vec2 uv) {
  c = normalize(c);
  vec3 r = normalize(cross(vec3(0, 1, 0.001), c)), u = cross(c, r);
  float k = dot(d, c);
  uv = vec2(dot(d, r), dot(d, u)) / max(k, 1e-3) / s;
  vec2 e = smoothstep(vec2(1. + soft), vec2(1. - soft), abs(uv));
  return k > 0. ? e.x * e.y : 0.;
}
vec3 studio(vec3 d) {
  vec2 uv;
  vec3 c = mix(vec3(.60, .53, .52), vec3(.92, .84, .82), smoothstep(-.3, .35, d.y));
  c *= 1.12 - .5 * smoothstep(.1, 1.1, length(d.xz / max(-d.z, .3) + vec2(.0, .9)));
  float a = panel(d, vec3(-.55, 1., .15), vec2(.62, .5), .1, uv);
  c = mix(c, vec3(9.5, 9.2, 8.9) * (1. - .28 * length(uv)), a);
  a = panel(d, vec3(1., .42, -.35), vec2(.16, .62), .16, uv);
  c = mix(c, vec3(6.2, 6.4, 7.), a);
  a = panel(d, vec3(-.9, .3, -.9), vec2(.1, .5), .2, uv);
  c = mix(c, vec3(4.2, 4., 4.), a);
  a = panel(d, vec3(.75, .25, 1.), vec2(.3, .34), .05, uv); // black flag: gives gloss something dark to reflect
  return mix(c, vec3(.05), a * .85);
}
vec3 kitchen(vec3 d) {
  vec2 uv;
  vec3 wall = mix(vec3(.60, .54, .46), vec3(.80, .76, .70), smoothstep(-.5, .8, d.y));
  wall *= .72 + .28 * dot(d, normalize(vec3(1., .2, .6)));
  // shelves on the back wall
  float k = -d.z;
  if (k > .25) {
    vec2 q = d.xy / k;
    float shelf = smoothstep(.016, .01, abs(q.y - .17)) + smoothstep(.02, .01, abs(q.y - .6));
    vec2 cell = vec2(floor(q.x * 7.), q.y > .18 ? 1. : 0.);
    float h = hash(cell + 3.), base = cell.y > .5 ? .18 : -.2;
    float item = step(.3, h) * smoothstep(.066, .06, abs(fract(q.x * 7.) - .5) / 7. * (1. + h)) * step(base, q.y) * step(q.y, base + .1 + .17 * h);
    vec3 tint = mix(vec3(.72, .30, .16), mix(vec3(.10, .28, .30), vec3(.8, .7, .48), hash(cell + 9.)), hash(cell + 5.));
    if (abs(q.x) < 1.7) { wall = mix(wall, vec3(.30, .17, .085), min(shelf, 1.)); wall = mix(wall, tint * .8, item); }
  }
  wall = mix(wall, vec3(.34, .27, .21) * (.8 + .4 * fbm(d.xz / max(-d.y, .1) * 2.)), smoothstep(-.2, -.23, d.y));
  float a = panel(d, vec3(-.5, .3, -1.), vec2(.17, .34), .02, uv);
  wall = mix(wall, mix(vec3(.75, 1.25, .5) * (.4 + fbm(uv * 5.)), vec3(2.7, 3.1, 3.5), smoothstep(-.5, .2, uv.y + .4 * fbm(uv * 3.))) * step(.05, abs(uv.x)) + vec3(.7) * step(abs(uv.x), .05), a);
  a = panel(d, vec3(-1., .62, -.3), vec2(.62, .56), .015, uv);
  vec2 g = abs(fract((uv * .5 + .5) * vec2(3., 2.)) - .5);
  float bars = smoothstep(.465, .45, g.x) * smoothstep(.47, .455, g.y);
  float trees = smoothstep(-.45, .1, uv.y + .5 * fbm(uv * 3.) - .3);
  vec3 sky = mix(vec3(1.5, 2.4, .95) * (.5 + fbm(uv * 9.)), mix(vec3(9., 9.6, 10.), vec3(5.5, 8., 12.), uv.y * .5 + .5), trees);
  wall = mix(wall, mix(vec3(.9, .87, .8), sky, bars), a);
  a = panel(d, vec3(1., .55, .5), vec2(.34, .42), .02, uv);
  wall = mix(wall, vec3(3.2, 3., 2.7) * step(.04, abs(uv.x)), a);
  a = panel(d, vec3(.25, 1., .1), vec2(.13), .1, uv);
  return mix(wall, vec3(6., 5., 3.7), a);
}
vec3 night(vec3 d) {
  vec2 uv;
  vec3 c = mix(vec3(.012, .012, .02), vec3(.035, .03, .055), d.y * .5 + .5);
  // city lights beyond the glass
  if (d.y > -.25 && d.y < .62) {
    vec2 q = vec2(atan(d.x, -d.z) * 9., d.y * 11.);
    for (int l = 0; l < 2; l++) {
      vec2 i = floor(q), f = fract(q) - .5; float h = hash(i + 7.);
      vec2 o = (vec2(hash(i + 1.), hash(i + 2.)) - .5) * .6;
      float on = step(.55 + max(d.y, 0.) * .7, h) * smoothstep(.13, .08, length(f - o));
      vec3 t = mix(vec3(1., .5, .16), mix(vec3(.25, .55, 1.), vec3(1., .13, .28), step(.8, hash(i + 4.))), step(.62, hash(i + 5.)));
      c += t * on * (2. + 9. * hash(i + 6.)); q = q * 1.37 + 11.3;
    }
  }
  float a = panel(d, vec3(-1., .55, -.15), vec2(.045, .85), .2, uv); c += vec3(16., 1.5, 7.5) * a;
  a = panel(d, vec3(1., .6, -.25), vec2(.045, .8), .2, uv); c += vec3(1.2, 7.5, 16.) * a;
  a = panel(d, vec3(.05, 1., .28), vec2(.42, .12), .12, uv); c += vec3(8.5, 6.6, 4.8) * a;
  return c;
}
vec3 sunset(vec3 d) {
  float y = d.y + .15;
  vec3 s = normalize(vec3(-.55, .42, -.72));
  float m = max(dot(d, s), 0.);
  vec3 c = mix(vec3(1.75, .74, .30), vec3(.92, .46, .44), smoothstep(0., .28, y));
  c = mix(c, vec3(.25, .30, .55), smoothstep(.16, .85, y));
  float cl = fbm(vec2(atan(d.x, d.z) * 2.2, y * 9.));
  c = mix(c, vec3(2.1, .92, .55), smoothstep(.5, .75, cl) * smoothstep(.7, .1, y) * .7);
  c += vec3(3.4, 1.6, .6) * pow(m, 9.) + vec3(30., 16., 7.) * smoothstep(.988, .994, m);
  float hills = .05 + .1 * vnoise(vec2(atan(d.x, d.z) * 3., 2.)) + .03 * vnoise(vec2(atan(d.x, d.z) * 14., 5.));
  vec3 land = mix(vec3(.20, .13, .13), vec3(.62, .33, .22), pow(m, 3.)) * (.7 + .3 * vnoise(d.xz * 20.));
  return mix(land, c, smoothstep(hills - .008, hills + .008, y));
}
void main() {
  vec3 d = normalize(uFace * vec3(vUv * 2. - 1., 1.));
  gl_FragColor = vec4(uEnv == 0 ? studio(d) : uEnv == 1 ? kitchen(d) : uEnv == 2 ? night(d) : sunset(d), 1.);
}`;

// Uniform cone blur: out-of-focus highlights become round discs, like a real lens.
export const envBlurFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform mat3 uFace;
uniform samplerCube tCube;
uniform float uRadius;
void main() {
  vec3 d = normalize(uFace * vec3(vUv * 2. - 1., 1.));
  vec3 r = normalize(cross(abs(d.y) < .9 ? vec3(0, 1, 0) : vec3(1, 0, 0), d)), u = cross(d, r);
  vec3 s = vec3(0);
  for (int i = 0; i < 160; i++) {
    float a = float(i) * 2.399963, q = sqrt((float(i) + .5) / 160.) * uRadius;
    s += textureLod(tCube, d + r * cos(a) * q + u * sin(a) * q, uRadius > .3 ? 4. : 1.6).rgb;
  }
  gl_FragColor = vec4(s / 160., 1.);
}`;

export const surfaceFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uEnv;
${noise}
vec3 marble(vec2 p) {
  vec2 w = p + 1.1 * vec2(fbm(p * .8 + 3.), fbm(p * .8 + 9.));
  float a = 1. - abs(2. * fbm(w * .85) - 1.), b = 1. - abs(2. * fbm(w * 2.1 + 20.) - 1.);
  float cloud = fbm(p * 1.3 + 40.);
  vec3 c = mix(vec3(.66, .65, .635), vec3(.52, .52, .53), smoothstep(.35, .75, cloud));
  c = mix(c, vec3(.20, .20, .22), pow(a, 13.) * .85);
  c = mix(c, vec3(.55, .47, .38), pow(b, 22.) * .45);
  return c * (.985 + .03 * hash(floor(p * 220.)));
}
vec3 wood(vec2 p) {
  float w = 1.15, id = floor(p.y / w), v = abs(fract(p.y / w) - .5) * 2.;
  vec2 q = vec2(p.x * .32 + hash(vec2(id, 2.)) * 30., p.y + id * 7.);
  float warp = fbm(q * vec2(1.1, 1.4));
  float ring = fract((q.y * 1.5 + warp * 3.2) * 2.6);
  ring = smoothstep(0., .75, ring) * smoothstep(1., .82, ring);
  float grain = fbm(vec2(q.x * 5., q.y * 90.)), pores = smoothstep(.62, .8, vnoise(vec2(q.x * 16., q.y * 190.)));
  vec3 c = mix(vec3(.40, .215, .10), vec3(.215, .098, .042), ring * .75);
  c *= (.72 + .5 * grain) * (.86 + .28 * hash(vec2(id, 5.)));
  c = mix(c, c * .42, pores * .6);
  return mix(c, vec3(.03, .015, .008), smoothstep(.985, .997, v));
}
vec3 stone(vec2 p) {
  float f = fbm(p * 2.6), g = hash(floor(p * 190.));
  vec3 c = mix(vec3(.022, .023, .028), vec3(.05, .048, .055), f);
  float vein = 1. - abs(2. * fbm(p * .9 + 1.5 * vec2(fbm(p), fbm(p + 5.))) - 1.);
  c += vec3(.16, .13, .09) * pow(vein, 26.);
  return c + step(.988, g) * .02;
}
vec3 plaster(vec2 p) { return vec3(.54, .475, .465) * (.975 + .04 * fbm(p * 5.) + .012 * hash(floor(p * 260.))); }
void main() {
  vec2 p = (vUv - .5) * 8. + 40.;
  vec3 c = uEnv == 0 ? plaster(p) : uEnv == 1 ? marble(p) : uEnv == 2 ? stone(p) : wood(p);
  gl_FragColor = vec4(sqrt(max(c, 0.)), 1.);
}`;

// ---------------------------------------------------------------- shared world lookup
const world = /* glsl */ `
uniform samplerCube tEnv, tBokeh;
uniform sampler2D tSurface, tLight, tContact;
uniform vec3 uKeyDir, uKeyColor, uAmbient, uAbsorb, uGel;
uniform float uGloss, uTableR;
uniform vec3 uPress; // center of the press face
#define LIGHT_SIZE 5.0
const vec2 TAPS[8] = vec2[8](vec2(.35, .1), vec2(-.2, .45), vec2(-.55, -.2), vec2(.15, -.6), vec2(.8, -.35), vec2(.55, .75), vec2(-.75, .55), vec2(-.5, -.8));
// The steel press is a disc at height uPress. It shades the scene and shows up in rays that go up.
#define PRESS_R 1.5
float pressShade(vec3 p) {
  vec2 q = p.xz + uKeyDir.xz * (max(uPress.y - p.y, 0.) / uKeyDir.y) - uPress.xz;
  return uPress.y > 50. ? 1. : smoothstep(PRESS_R - .2, PRESS_R + .25, length(q));
}
vec3 seePress(vec3 o, vec3 d, vec3 c) {
  if (uPress.y > 50. || d.y < .002) return c;
  vec2 q = o.xz + d.xz * (max(uPress.y - o.y, 0.) / d.y) - uPress.xz;
  return mix(uAmbient * .22, c, smoothstep(PRESS_R - .04, PRESS_R + .04, length(q)));
}
vec4 lightAt(vec2 p, float blur) {
  vec2 uv = p / LIGHT_SIZE * .5 + .5;
  if (any(greaterThan(abs(uv - .5), vec2(.49)))) return vec4(0);
  vec4 s = textureLod(tLight, uv, 1.) ;
  for (int i = 0; i < 8; i++) s += textureLod(tLight, uv + TAPS[i] * blur, 1.6);
  s /= 9.; s.a = min(s.a, 1.);
  return s;
}
float contactAt(vec2 p) {
  vec2 uv = p / LIGHT_SIZE * .5 + .5;
  float o = 0.;
  for (int i = 0; i < 8; i++) o += textureLod(tContact, uv + TAPS[i] * .028, 2.).r * .5 + textureLod(tContact, uv + TAPS[i] * .085, 3.6).r * .5;
  return clamp(o / 8., 0., 1.);
}
vec3 tableDiffuse(vec2 p, float lod) {
  vec3 a = textureLod(tSurface, p / 8. + .5, lod).rgb; a *= a;
  vec4 l = lightAt(p, .0045);
  float occ = contactAt(p);
  vec3 key = uKeyColor * uKeyDir.y * (1. - l.a + l.rgb) * pressShade(vec3(p.x, 0., p.y));
  if (uPress.y < 50.) occ = max(occ, smoothstep(PRESS_R + .7, PRESS_R - .8, length(p - uPress.xz)) * smoothstep(2.6, .2, uPress.y));
  // Light that bounces inside the jelly tints the table around it.
  vec3 amb = uAmbient * mix(vec3(1.), uGel * .5, occ * .8);
  return a * (key + amb);
}
float tableMask(vec2 p) { return 1. - smoothstep(uTableR * .9, uTableR * 1.1, length(p)); }
vec3 worldRay(vec3 o, vec3 d, float lod) {
  vec3 e = seePress(o, d, textureLod(tEnv, d, lod).rgb);
  if (d.y < -.002) {
    vec2 p = o.xz + d.xz * (max(o.y, 0.) / -d.y);
    float m = tableMask(p);
    if (m > 0.) {
      vec3 t = tableDiffuse(p, 2.);
      float f = .03 + .5 * pow(1. + d.y, 5.);
      t = mix(t, textureLod(tBokeh, reflect(d, vec3(0, 1, 0)), 0.).rgb, f * uGloss);
      e = mix(textureLod(tBokeh, d, 0.).rgb, t, m);
    }
  }
  return e;
}
`;

// ---------------------------------------------------------------- jelly passes
const jellyVarying = /* glsl */ `varying vec3 vP, vN, vR;`;
export const jellyVert = /* glsl */ `
attribute vec3 rest;
${jellyVarying}
void main() { vP = position; vN = normal; vR = rest; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

export const backFrag = /* glsl */ `
precision highp float;
${jellyVarying}
uniform float uCamDist;
void main() { gl_FragColor = vec4(normalize(vN), distance(vP, cameraPosition) - uCamDist); }`;

export const lightDepthVert = /* glsl */ `
uniform mat4 uLightView;
varying float vD;
void main() { vec3 p = (uLightView * vec4(position, 1.)).xyz; vD = p.z; gl_Position = vec4(p.xy / 2.6, p.z / 12., 1.); }`;
export const lightDepthFrag = /* glsl */ `precision highp float; varying float vD; void main() { gl_FragColor = vec4(vD, 1., 0., 1.); }`;

// Refract the key light through the jelly onto the table. Where triangles shrink, light focuses.
export const causticVert = /* glsl */ `
uniform vec3 uKeyDir;
uniform float uShadow;
varying vec2 vOld, vNew;
varying float vPath, vFacing, vFresnel;
void main() {
  vec3 n = normalize(normal), i = -uKeyDir;
  vFacing = dot(n, uKeyDir);
  vec3 t = vFacing > 0. ? refract(i, n, 1. / 1.4) : i;
  float y = max(position.y, 0.);
  vOld = position.xz + i.xz * (y / -i.y);
  vNew = position.xz + t.xz * (y / max(-t.y, .2));
  vPath = min(y / max(-t.y, .2), 1.7);
  vFresnel = pow(1. - clamp(vFacing, 0., 1.), 5.);
  gl_Position = vec4((uShadow > .5 ? vOld : vNew) / 5., 0., 1.);
}`;
export const causticFrag = /* glsl */ `
precision highp float;
uniform vec3 uAbsorb;
uniform float uShadow, uScatter;
varying vec2 vOld, vNew;
varying float vPath, vFacing, vFresnel;
void main() {
  if (vFacing < 0.) discard;
  if (uShadow > .5) { gl_FragColor = vec4(0, 0, 0, 1); return; }
  vec2 a = dFdx(vOld), b = dFdy(vOld), c = dFdx(vNew), d = dFdy(vNew);
  float gain = abs(a.x * b.y - a.y * b.x) / max(abs(c.x * d.y - c.y * d.x), 1e-9);
  gl_FragColor = vec4(exp(-uAbsorb * vPath * .95) * exp(-uScatter * vPath * .45) * (1. - vFresnel) * min(gain, 5.), 0.);
}`;

export const contactVert = /* glsl */ `varying float vH; void main() { vH = max(position.y, 0.); gl_Position = vec4(position.xz / 5., 0., 1.); }`;
export const contactFrag = /* glsl */ `precision highp float; varying float vH; void main() { gl_FragColor = vec4(exp(-vH * 2.6)); }`;

export const mirrorVert = /* glsl */ `
${jellyVarying}
void main() { vP = position; vN = normal; vR = vec3(0); gl_Position = projectionMatrix * viewMatrix * vec4(position * vec3(1, -1, 1), 1.); }`;
export const mirrorFrag = /* glsl */ `
precision highp float;
${jellyVarying}
${world}
uniform float uScatter;
void main() {
  vec3 v = normalize(cameraPosition * vec3(1, -1, 1) - vP), n = normalize(vN);
  float f = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.);
  vec3 t = refract(-v, n, 1. / 1.35);
  vec3 body = textureLod(tEnv, t, 3.).rgb * exp(-uAbsorb * 1.2 - uScatter * .6) + uGel * uAmbient * (1. - exp(-uScatter * 1.2)) * .8;
  gl_FragColor = vec4(mix(body, textureLod(tEnv, reflect(-v, n), 2.).rgb, f), 1.);
}`;

export const jellyFrag = /* glsl */ `
precision highp float;
${jellyVarying}
${world}
${noise}
uniform sampler2D tBack, tLightDepth;
uniform mat4 uViewProj, uLightView;
uniform float uCamDist, uScatter;
#define IOR 1.36
bool backAt(vec3 p, out vec3 n, out float dist) {
  vec4 c = uViewProj * vec4(p, 1.);
  vec4 b = textureLod(tBack, c.xy / c.w * .5 + .5, 0.);
  n = b.xyz; dist = b.w + uCamDist;
  return dot(n, n) > .4;
}
float ggx(vec3 n, vec3 h, float a) { float d = max(dot(n, h), 0.); a *= a; d = d * d * (a * a - 1.) + 1.; return a * a / (3.14159 * d * d); }
void main() {
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN);
  // Barely visible unevenness, fixed to the gel, so highlights are not computer-perfect.
  vec3 q = vR * 5.5;
  n = normalize(n + .022 * (vec3(vnoise3(q), vnoise3(q + 17.), vnoise3(q + 41.)) - .5));
  float nv = max(dot(n, v), 1e-3);
  float fres = .023 + .977 * pow(1. - nv, 5.);

  // 1. Refract into the gel and find where the ray leaves it.
  vec3 t = refract(-v, n, 1. / IOR), bn, nn;
  float dist, s = .01;
  if (backAt(vP, bn, dist)) s = max(dist - distance(vP, cameraPosition), .01); else bn = -n;
  float miss = 0.;
  for (int i = 0; i < 7; i++) {
    vec3 p = vP + t * s, toP = p - cameraPosition;
    float l = length(toP);
    if (backAt(p, nn, dist)) { bn = nn; miss = abs(dist - l); s = clamp(s + (dist - l) / max(dot(t, toP / l), .4) * .75, .005, 4.); }
    else { s *= .72; miss = .1; }
  }
  // In creases the search can jump between limbs; there, treat the gel as a plain slab.
  bn = normalize(mix(normalize(bn), -n, smoothstep(.02, .12, miss)));
  vec3 e = vP + t * s;
  if (e.y < 0. && t.y < 0.) { s *= vP.y / max(vP.y - e.y, 1e-4); e = vP + t * s; }

  // 2. What lies beyond, seen through the back surface.
  float path = s;
  float cosIn = clamp(dot(t, bn), .02, 1.), k = 1. - IOR * IOR * (1. - cosIn * cosIn);
  vec3 bounced = reflect(t, -bn), o = normalize(IOR * t + (sqrt(max(k, .0004)) - IOR * cosIn) * bn);
  // Past the critical angle light stays inside, bounces once more and leaves elsewhere.
  float trapped = smoothstep(.16, -.02, k);
  vec3 behind = vec3(0);
  if (trapped < 1.) behind = min(worldRay(e, o, 2.2), 5.) * (1. - trapped);
  if (trapped > 0.) behind += min(worldRay(e, bounced, 3.), 3.) * exp(-uAbsorb * .6) * trapped;
  // Where the gel is pressed onto the table there is no air gap, so the table shows straight through.
  float wet = smoothstep(.13, .02, e.y) * step(t.y, 0.);
  if (wet > 0.) behind = mix(behind, tableDiffuse(e.xz + t.xz * (e.y / max(-t.y, .15)), 1.5), wet);

  // 3. Light scattered toward the eye along the way through.
  vec3 scattered = vec3(0);
  float shade = pressShade(vP);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  for (int i = 0; i < 8; i++) {
    // Samples crowd toward the eye, where a milky gel is brightest.
    float a = float(i) / 8., b = a + .125, u = a + jitter * .125, x = u * u * s, ds = (b * b - a * a) * s;
    vec3 p = vP + t * x, lp = (uLightView * vec4(p, 1.)).xyz;
    vec2 ld = textureLod(tLightDepth, lp.xy / 2.6 * .5 + .5, 0.).rg;
    float inside = ld.y > .5 ? max(lp.z - ld.x, 0.) : 0.;
    vec3 li = uKeyColor * shade * exp(-(uAbsorb + uScatter * .35) * inside) * .62 + uAmbient * exp(-uAbsorb * .45) * .85;
    scattered += li * exp(-(uAbsorb + uScatter * .5) * x) * ds;
  }
  // Skylight comes from above, so the underside of a milky gel is darker.
  scattered *= (.7 + .3 * n.y) * (1. - .45 * smoothstep(.7, 0., vP.y) * (1. - max(n.y, 0.)));
  scattered *= uScatter * mix(uGel, vec3(1), .07) * .8;
  vec3 color = behind * exp(-uAbsorb * path - uScatter * path * .75) + scattered;

  // 4. The wet surface.
  vec3 r = reflect(-v, n);
  color = mix(color, worldRay(vP, r, .6), fres);
  color += uKeyColor * shade * min(ggx(n, normalize(uKeyDir + v), .22) * .02, 3.) * max(dot(n, uKeyDir), 0.);
  gl_FragColor = vec4(color, 1.);
}`;

// ---------------------------------------------------------------- set
export const backdropFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform samplerCube tBokeh;
uniform mat4 uInvViewProj;
void main() {
  vec4 p = uInvViewProj * vec4(vUv * 2. - 1., 1., 1.);
  gl_FragColor = vec4(textureLod(tBokeh, normalize(p.xyz / p.w - cameraPosition), 0.).rgb, 1.);
}`;
export const tableVert = /* glsl */ `varying vec3 vP; void main() { vP = vec3(position.x, 0., -position.y); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`;
export const tableFrag = /* glsl */ `
precision highp float;
varying vec3 vP;
${world}
uniform sampler2D tMirror;
uniform vec2 uResolution;
uniform float uCamDist;
void main() {
  vec3 v = normalize(cameraPosition - vP);
  float away = max(distance(cameraPosition, vP) - uCamDist, 0.);
  vec2 g = vP.xz / 8. * 2048.;
  float lod = .5 * log2(max(dot(dFdx(g), dFdx(g)), dot(dFdy(g), dFdy(g)))) - .35;
  vec3 c = tableDiffuse(vP.xz, max(lod, 0.) + min(away * .75, 5.)); // lens blur grows with distance
  float f = .035 + .75 * pow(1. - max(v.y, 0.), 5.);
  vec3 d = reflect(-v, vec3(0, 1, 0)), r = seePress(vP, d, textureLod(tBokeh, d, 0.).rgb);
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec4 m = vec4(0);
  for (int i = 0; i < 8; i++) m += textureLod(tMirror, uv + TAPS[i] * .006, 1.8) / 8.;
  r = mix(r, m.rgb / max(m.a, 1e-3), m.a);
  c = mix(c, r, f * uGloss);
  vec3 bg = textureLod(tBokeh, -v, 0.).rgb;
  gl_FragColor = vec4(mix(bg, c, tableMask(vP.xz)), 1.);
}`;

export const plateVert = /* glsl */ `varying vec3 vP, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const plateFrag = /* glsl */ `
precision highp float;
varying vec3 vP, vN;
uniform samplerCube tEnv;
uniform float uOpacity;
void main() {
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN);
  float f = .04 + .96 * pow(1. - abs(dot(n, v)), 5.);
  float edge = smoothstep(.5, .1, abs(n.y));
  vec3 c = textureLod(tEnv, reflect(-v, n), 1.).rgb * f + vec3(.35, .62, .56) * edge * .55;
  gl_FragColor = vec4(c, clamp(f * .6 + edge * .55 + .03, 0., 1.)) * uOpacity;
}`;

export const steelFrag = /* glsl */ `
precision highp float;
varying vec3 vP, vN;
uniform samplerCube tEnv, tBokeh;
uniform vec3 uKeyDir, uKeyColor, uAmbient;
uniform vec3 uPress;
${noise}
void main() {
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN);
  // Machined grooves run around the head, so highlights smear up and down.
  vec3 p = vP - uPress;
  float y = p.y, groove = vnoise(vec2(y * 260., 1.)) - .5;
  n = normalize(n + vec3(0, 1, 0) * groove * .10 * (1. - abs(n.y)));
  vec3 r = reflect(-v, n);
  vec3 c = mix(textureLod(tBokeh, r, 0.).rgb, textureLod(tEnv, r, 3.).rgb, .4) + uAmbient * .12;
  c *= vec3(.60, .62, .65) * (.92 + .16 * vnoise(vP.xz * 3. + y * 4.));
  float h = max(dot(n, normalize(uKeyDir + v)), 0.);
  c += uKeyColor * (pow(h, 60.) * .5 + max(dot(n, uKeyDir), 0.) * .05);
  // Hazard band around the rim.
  float band = step(.11, y) * step(y, .27) * step(1.4, length(p.xz));
  float stripe = smoothstep(-.06, .06, sin(atan(p.z, p.x) * 16. + y * 15.));
  c = mix(c, mix(vec3(.02), vec3(.85, .50, .03), stripe) * (uAmbient * .5 + uKeyColor * max(dot(n, uKeyDir), 0.) * .5 + .05) + c * .12, band);
  gl_FragColor = vec4(c, 1.);
}`;

// ---------------------------------------------------------------- lens
export const brightFrag = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tScene;
void main() { vec3 c = min(textureLod(tScene, vUv, 0.).rgb, 14.); float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.1, 3.2, l), 1.); }`;
export const lensFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene, tBright;
uniform vec2 uResolution;
uniform float uExposure, uSeed;
vec3 glow(float lod) {
  vec2 px = exp2(lod) / uResolution * 4.; vec3 s = textureLod(tBright, vUv, lod).rgb * 4.;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; s += textureLod(tBright, vUv + o * px * .7, lod).rgb * 2. + textureLod(tBright, vUv + (i < 2 ? vec2(o.x, 0.) : vec2(0., o.x)) * px * 1.1, lod).rgb; }
  return s / 16.;
}
// Khronos PBR Neutral: keeps candy colors saturated instead of washing them out.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o;
  float p = max(c.r, max(c.g, c.b)); if (p < .76) return c;
  float d = .24, np = 1. - d * d / (p + d - .76); c *= np / p;
  return mix(c, vec3(np), 1. - 1. / (.15 * (p - np) + 1.));
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += (glow(1.) + glow(2.) + glow(3.) + glow(4.) + glow(5.)) * .035;
  vec2 q = (vUv - .5) * vec2(min(uResolution.x / uResolution.y, 1.4), 1.);
  c *= uExposure * (1. - .34 * smoothstep(.25, 1., length(q)));
  c = neutral(max(c, 0.));
  c = mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  float g = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  gl_FragColor = vec4(c + g * .012, 1.);
}`;
