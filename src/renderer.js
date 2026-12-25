import * as THREE from 'three';
import * as S from './shaders.js';

export const SETTINGS = {
  studio: { id: 0, label: 'Studio', key: [-0.5, 1, 0.12], keyColor: [2.3, 2.2, 2.1], ambient: 0.26, gloss: 0.8, exposure: 0.86, theme: 'light' },
  kitchen: { id: 1, label: 'Kitchen', key: [-1, 0.95, -0.42], keyColor: [2.7, 2.3, 1.75], ambient: 0.5, gloss: 1, exposure: 0.86, theme: 'light' },
  sunset: { id: 3, label: 'Sunset', key: [-0.62, 0.66, -0.72], keyColor: [4.2, 2.2, 1.05], ambient: 1.0, gloss: 0.8, exposure: 0.92, theme: 'light' },
  night: { id: 2, label: 'Night', key: [0.06, 1, 0.22], keyColor: [3.4, 2.7, 2.2], ambient: 1.0, gloss: 1.5, exposure: 1.0, theme: 'dark' },
};

const HALF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true };
const FACES = [ // right, up and forward axes of each cubemap face, in GL face order
  [0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0],
  [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0],
  [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1],
];

export class JellyRenderer {
  constructor(canvas) {
    const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    gl.autoClear = false;
    gl.setClearColor(0, 0);
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.5, 60);
    this.shapeDirty = true;

    const cube = (size) => new THREE.WebGLCubeRenderTarget(size, HALF);
    this.envCube = cube(512);
    this.bokehCube = cube(256);
    this.softCube = cube(16);
    this.surface = new THREE.WebGLRenderTarget(2048, 2048, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 8,
    });
    this.light = new THREE.WebGLRenderTarget(1024, 1024, HALF);
    this.contact = new THREE.WebGLRenderTarget(256, 256, HALF);
    this.lightDepth = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
    this.back = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { ...HALF, depthBuffer: true });
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.bright = new THREE.WebGLRenderTarget(4, 4, HALF);

    const v3 = () => ({ value: new THREE.Vector3() });
    this.u = {
      tEnv: { value: this.envCube.texture }, tBokeh: { value: this.bokehCube.texture }, tCube: { value: this.envCube.texture },
      tSurface: { value: this.surface.texture }, tLight: { value: this.light.texture }, tContact: { value: this.contact.texture },
      tLightDepth: { value: this.lightDepth.texture }, tBack: { value: this.back.texture }, tMirror: { value: this.mirror.texture },
      tScene: { value: this.scene.texture }, tBright: { value: this.bright.texture },
      uKeyDir: v3(), uKeyColor: v3(), uAmbient: v3(), uAbsorb: v3(), uGel: v3(),
      uGloss: { value: 1 }, uTableR: { value: 9 }, uPress: { value: new THREE.Vector3(0, 100, 0) }, uScatter: { value: 0.3 }, uCamDist: { value: 1 }, uShadow: { value: 0 },
      uExposure: { value: 1 }, uSeed: { value: 0 }, uRadius: { value: 0.05 }, uOpacity: { value: 0 }, uEnv: { value: 0 },
      uFace: { value: new THREE.Matrix3() }, uLightView: { value: new THREE.Matrix4() },
      uViewProj: { value: new THREE.Matrix4() }, uInvViewProj: { value: new THREE.Matrix4() },
      uResolution: { value: new THREE.Vector2() },
    };
    const mat = (vertexShader, fragmentShader, opts) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.u, ...opts });
    const flat = { depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
    this.m = {
      env: mat(S.fullscreenVert, S.envFrag, { depthTest: false }),
      envBlur: mat(S.fullscreenVert, S.envBlurFrag, { depthTest: false }),
      surface: mat(S.fullscreenVert, S.surfaceFrag, { depthTest: false }),
      backdrop: mat(S.fullscreenVert, S.backdropFrag, { depthTest: false, depthWrite: false }),
      bright: mat(S.fullscreenVert, S.brightFrag, { depthTest: false }),
      lens: mat(S.fullscreenVert, S.lensFrag, { depthTest: false }),
      back: mat(S.jellyVert, S.backFrag, { side: THREE.BackSide }),
      lightDepth: mat(S.lightDepthVert, S.lightDepthFrag, { side: THREE.DoubleSide }),
      caustic: mat(S.causticVert, S.causticFrag, flat),
      contact: mat(S.contactVert, S.contactFrag, { ...flat, blendEquation: THREE.MaxEquation }),
      mirror: mat(S.mirrorVert, S.mirrorFrag, { side: THREE.BackSide }),
      jelly: mat(S.jellyVert, S.jellyFrag),
      table: mat(S.tableVert, S.tableFrag),
      steel: mat(S.plateVert, S.steelFrag),
      plate: mat(S.plateVert, S.plateFrag, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    };

    this.stage = new THREE.Scene();
    const add = (geometry) => {
      const mesh = new THREE.Mesh(geometry, this.m.lens);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.stage.add(mesh);
      return mesh;
    };
    this.quad = add(new THREE.PlaneGeometry(2, 2));
    this.jelly = add(new THREE.BufferGeometry());
    this.table = add(new THREE.CircleGeometry(11, 64));
    // Profile of the press from the middle of its face, around the rim and up the piston.
    this.press = add(new THREE.LatheGeometry([[0, 0], [1.45, 0], [1.45, 0], [1.5, 0.05], [1.5, 0.05], [1.5, 0.33], [1.5, 0.33], [1.45, 0.38], [1.45, 0.38], [0.72, 0.38], [0.72, 0.38], [0.6, 0.53], [0.6, 0.53], [0.4, 0.53], [0.4, 0.53], [0.4, 9]].map(([x, y]) => new THREE.Vector2(x, y)), 128));
    this.plate = add(new THREE.CylinderGeometry(1.75, 1.75, 0.09, 96));
  }

  draw(mesh, material, target) {
    this.gl.setRenderTarget(target);
    mesh.material = material;
    mesh.visible = true;
    this.gl.render(this.stage, this.camera);
    mesh.visible = false;
  }

  setSetting(name) {
    const s = SETTINGS[name], { u, m } = this;
    u.uEnv.value = s.id;
    u.uGloss.value = s.gloss;
    u.uExposure.value = s.exposure;
    u.uKeyDir.value.fromArray(s.key).normalize();
    u.uKeyColor.value.fromArray(s.keyColor);
    const bake = (target, material) => FACES.forEach((f, i) => {
      // Matrix3.set takes rows; each axis is a column.
      u.uFace.value.set(f[0], f[3], f[6], f[1], f[4], f[7], f[2], f[5], f[8]);
      this.gl.setRenderTarget(target, i);
      this.quad.material = material;
      this.quad.visible = true;
      this.gl.render(this.stage, this.camera);
      this.quad.visible = false;
    });
    u.tCube.value = null;
    bake(this.envCube, m.env);
    u.tCube.value = this.envCube.texture;
    u.uRadius.value = 0.055;
    bake(this.bokehCube, m.envBlur);
    u.uRadius.value = 1.1;
    bake(this.softCube, m.envBlur);
    this.draw(this.quad, m.surface, this.surface);

    // Ambient light on the table is the blurred view straight up.
    const px = new Uint16Array(4);
    this.gl.readRenderTargetPixels(this.softCube, 8, 8, 1, 1, px, 2);
    u.uAmbient.value.set(...[0, 1, 2].map((k) => THREE.DataUtils.fromHalfFloat(px[k]) * s.ambient));

    // Light-space frame: x/y across the beam, z along it.
    const z = u.uKeyDir.value.clone().negate(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
    u.uLightView.value.set(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1);
    this.shapeDirty = true;
  }

  /** @param {string} hex gel color  @param {number} clarity 0 (milky) to 1 (glass clear) */
  setGel(hex, clarity) {
    const c = new THREE.Color(hex);
    this.u.uGel.value.set(c.r, c.g, c.b);
    this.u.uAbsorb.value.set(...[c.r, c.g, c.b].map((v) => -Math.log(Math.min(Math.max(v, 0.012), 0.97)) * 0.72));
    this.u.uScatter.value = 0.06 + 3.6 * (1 - clarity) ** 2.4;
    this.shapeDirty = true;
  }

  setSurface({ position, index }) {
    const g = new THREE.BufferGeometry();
    const dynamic = (a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dynamic(position.slice()));
    g.setAttribute('normal', dynamic(new Float32Array(position.length)));
    g.setAttribute('rest', new THREE.BufferAttribute(position, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.jelly.geometry.dispose();
    this.jelly.geometry = g;
    this.shapeDirty = true;
    return { position: g.attributes.position.array, normal: g.attributes.normal.array };
  }

  touchSurface() {
    this.jelly.geometry.attributes.position.needsUpdate = true;
    this.jelly.geometry.attributes.normal.needsUpdate = true;
    this.shapeDirty = true;
  }

  resize(width, height, ratio) {
    const w = Math.max(2, Math.round(width * ratio)), h = Math.max(2, Math.round(height * ratio));
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.scene.setSize(w, h);
    this.back.setSize(w, h);
    this.mirror.setSize(w >> 1, h >> 1);
    this.bright.setSize(w >> 2, h >> 2);
    this.u.uResolution.value.set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(center) {
    const { gl, u, m, camera } = this;
    camera.updateMatrixWorld();
    u.uCamDist.value = camera.position.distanceTo(center);
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvViewProj.value.copy(u.uViewProj.value).invert();
    u.uSeed.value = (u.uSeed.value + 17.3) % 997;
    const clear = (t) => { gl.setRenderTarget(t); gl.clear(); };

    if (this.shapeDirty) {
      // Light-space maps only change when the jelly, the light or the gel does.
      this.shapeDirty = false;
      const e = u.uLightView.value.elements, c = center;
      for (let r = 0; r < 3; r++) e[12 + r] = -(e[r] * c.x + e[4 + r] * c.y + e[8 + r] * c.z);
      clear(this.lightDepth); this.draw(this.jelly, m.lightDepth, this.lightDepth);
      clear(this.contact); this.draw(this.jelly, m.contact, this.contact);
      clear(this.light);
      const mips = this.light.texture;
      mips.generateMipmaps = false;
      u.uShadow.value = 1; this.draw(this.jelly, m.caustic, this.light);
      mips.generateMipmaps = true;
      u.uShadow.value = 0; m.caustic.uniformsNeedUpdate = true; this.draw(this.jelly, m.caustic, this.light);
    }
    clear(this.back); this.draw(this.jelly, m.back, this.back);
    clear(this.mirror); this.draw(this.jelly, m.mirror, this.mirror);

    // The multisampled target resolves after every render call, so the set is drawn in one.
    gl.setRenderTarget(this.scene);
    gl.clear();
    const parts = [[this.quad, m.backdrop], [this.table, m.table], [this.jelly, m.jelly], [this.press, m.steel], [this.plate, m.plate]];
    parts.forEach(([mesh, material], i) => { mesh.material = material; mesh.renderOrder = i; mesh.visible = true; });
    this.plate.visible = u.uOpacity.value > 0.001;
    this.press.visible = u.uPress.value.y < 50;
    this.press.position.copy(u.uPress.value);
    gl.render(this.stage, camera);
    parts.forEach(([mesh]) => { mesh.visible = false; });

    this.draw(this.quad, m.bright, this.bright);
    this.draw(this.quad, m.lens, null);
  }
}
