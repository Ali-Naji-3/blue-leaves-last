import * as T from 'three';
import * as glsl from './glsl';
import * as journey from './journey';
import { lerp, rng, sample, smooth } from './math';
import * as model from './models';

type Program = { vertex: string; fragment: string };
type Span = readonly [from: number, to: number];

const SUN = new T.Vector3(.34, .40, -.85).normalize();

export class Ocean {
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly view = new T.PerspectiveCamera(42, 1, .1, 2000);
  private readonly craft = new T.Group();
  private readonly rotors: T.Mesh[] = [];
  private readonly whale: T.Mesh;
  private readonly staged: { object: T.Object3D; span: Span }[] = [];
  private readonly screen: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private readonly screenScene = new T.Scene();
  private readonly passes: Record<'down' | 'up' | 'finish', T.ShaderMaterial>;
  private readonly frameTarget: T.WebGLRenderTarget;
  private readonly bloom: T.WebGLRenderTarget[] = [];
  private readonly pointer = new T.Vector2();
  private readonly drift = new T.Vector2();
  private spin = 0;
  private quality = 1;
  private readonly dpr: number;
  private readonly maxPixels: number;    // the multisampled HDR target costs about 56 bytes a pixel

  private readonly u = {
    uTime: { value: 0 }, uUp: { value: new T.Vector3() }, uMid: { value: new T.Vector3() }, uLow: { value: new T.Vector3() }, uSun: { value: SUN }, uGlow: { value: 0 }, uDay: { value: new T.Vector3() },
    uFog: { value: 0 }, uCaustic: { value: 0 }, uSplit: { value: 0 }, uAir: { value: 1 }, uLampPos: { value: new T.Vector3() }, uLampDir: { value: new T.Vector3(0, 0, 1) }, uLampCol: { value: new T.Vector3() }, uLampOn: { value: 0 },
    uRays: { value: 0 }, uFill: { value: new T.Vector3() }, uCentre: { value: new T.Vector3(0, -50, 0) }, uSub: { value: new T.Vector3() }, uBeat: { value: 0 }, uJelly: { value: 0 }, uWave: { value: 0 },
    uPx: { value: 1 }, uSize: { value: 0 }, uFall: { value: 0 }, uBub: { value: 0 },
    tA: { value: null as T.Texture | null }, tB: { value: null as T.Texture | null }, uT: { value: new T.Vector2() }, uFirst: { value: 0 }, uBloom: { value: .5 }, uVig: { value: .5 },
    uInv: { value: new T.Matrix4() }, uCamW: { value: new T.Matrix4() },
  };

  constructor(canvas: HTMLCanvasElement, small: boolean) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.dpr = Math.min(devicePixelRatio, small ? 1.75 : 2);
    this.maxPixels = small ? 1.9e6 : 3.8e6;
    this.frameTarget = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 });
    for (let i = 0; i < 5; i++) this.bloom.push(new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false }));

    const random = rng(11), many = (n: number, size: number, f: (i: number) => number[]): T.InstancedBufferAttribute => { const a = new Float32Array(n * size); for (let i = 0; i < n; i++) a.set(f(i), i * size); return new T.InstancedBufferAttribute(a, size); };
    const show = (object: T.Object3D, from: number, to: number, order = 0): void => { object.traverse(o => { o.frustumCulled = false; o.renderOrder = order; }); this.staged.push({ object, span: [from, to] }); };
    const glow = { transparent: true, depthWrite: false, blending: T.AdditiveBlending } as const;

    const dome = new T.Mesh(new T.BoxGeometry(2, 2, 2), this.material(glsl.dome, { side: T.BackSide, depthWrite: false })); this.scene.add(dome); show(dome, 0, 1, -10);
    const surface = new T.Mesh(model.sea(), this.material(glsl.surface, { side: T.DoubleSide })); this.scene.add(surface); show(surface, 0, .30);

    // submarine
    const hull = this.material(glsl.solid), body = new T.Mesh(model.submarine(), hull); this.craft.add(body);
    const rotor = model.rotor();
    for (const s of [-1, 1]) { const r = new T.Mesh(rotor, hull); r.position.set(s * .66, .18, -1.86); r.rotation.x = Math.PI / 2; const g = new T.Group(); g.position.copy(r.position); r.position.set(0, 0, 0); g.add(r); this.rotors.push(r); this.craft.add(g); }
    const cabin = new T.Mesh(model.cabin(), this.material(glsl.glass, { transparent: true, depthWrite: false })); cabin.position.set(0, .02, .50); this.craft.add(cabin);
    this.scene.add(this.craft); show(this.craft, 0, 1); cabin.renderOrder = 5;
    const cone = model.cone(), beamPaint = this.material(glsl.beam, { ...glow, side: T.DoubleSide }), beams = new T.Group();
    for (const s of [-1, 1]) { const b = new T.Mesh(cone, beamPaint); b.position.set(s * .46, .86, .62); b.rotation.set(.10, s * .07, 0); beams.add(b); }
    this.craft.add(beams); show(beams, journey.LAMP_ON - .01, journey.LAMP_OFF + .01, 6);

    // shafts of daylight
    const shafts = new T.InstancedBufferGeometry(), plane = new T.PlaneGeometry(1, 1, 1, 24); shafts.index = plane.index; for (const n of ['position', 'uv']) shafts.setAttribute(n, plane.getAttribute(n));
    const nShaft = small ? 26 : 44; shafts.instanceCount = nShaft; shafts.setAttribute('iA', many(nShaft, 4, () => [(random() - .5) * 70, (random() - .5) * 70 - 8, .5 + random() * 2.6, random()]));
    const shaft = new T.Mesh(shafts, this.material(glsl.shaft, { ...glow, side: T.DoubleSide })); this.scene.add(shaft); show(shaft, .06, .46, 3);

    // the school
    const fish = new T.InstancedBufferGeometry(), one = model.fishBody(); fish.index = one.index; for (const n of ['position', 'normal']) fish.setAttribute(n, one.getAttribute(n));
    const nFish = small ? 1100 : 2600; fish.instanceCount = nFish; fish.setAttribute('iA', many(nFish, 4, () => [random(), random(), random(), random()])); fish.setAttribute('iB', many(nFish, 1, () => [random()]));
    const school = new T.Mesh(fish, this.material(glsl.fish, { side: T.DoubleSide })); this.scene.add(school); show(school, .20, .50);

    this.whale = new T.Mesh(model.whale(), this.material(glsl.whale, { side: T.DoubleSide })); this.scene.add(this.whale); show(this.whale, .42, .62);

    const jelly = model.jelly(), nJelly = small ? 20 : 40; jelly.instanceCount = nJelly;
    const places: number[][] = [];
    for (let i = 0; i < nJelly; i++) { const near = i % 5 === 0, right = i % 2 ? 1 : -1, y = -162 - (i / nJelly) * 56;        // most of them hang behind the submarine, in view
      places.push(near ? [right * (4.2 + random() * 2.4), y, -1.5 - random() * 3, .75 + random() * .4] : [right * (3 + random() * 19), y + (random() - .5) * 6, -8 - random() * 24, 1 + random() * 1.9]); }
    jelly.setAttribute('iA', many(nJelly, 4, i => places[i] ?? [])); jelly.setAttribute('iB', many(nJelly, 3, () => [random(), random(), random()]));
    const bloom = new T.Mesh(jelly, this.material(glsl.jelly, { ...glow, side: T.DoubleSide })); this.scene.add(bloom); show(bloom, .63, .82, 4);

    const trench = new T.Mesh(model.trench(journey.FLOOR, small), this.material(glsl.rock, { side: T.DoubleSide })); this.scene.add(trench); show(trench, .765, 1);

    const cloud = (n: number, size: number, f: () => number[], p: Program, from: number, to: number, order: number): void => {
      const a = new Float32Array(n * size), g = new T.BufferGeometry(); for (let i = 0; i < n; i++) a.set(f(), i * size);
      g.setAttribute('iS', new T.BufferAttribute(a, size)); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3));
      const m = new T.Points(g, this.material(p, glow)); this.scene.add(m); show(m, from, to, order);
    };
    const r4 = (): number[] => [random(), random(), random(), random()];
    cloud(small ? 2600 : 6500, 3, () => [random(), random(), random()], glsl.motes, .06, 1, 7);
    cloud(small ? 90 : 170, 4, r4, glsl.bubbles, .06, .34, 7);
    cloud(small ? 8000 : 24000, 4, r4, glsl.stars, journey.WAVE - .005, 1, 7);

    const flat = { depthTest: false, depthWrite: false } as const;
    this.passes = { down: this.material(glsl.down, flat), up: this.material(glsl.up, { ...flat, blending: T.AdditiveBlending, transparent: true }), finish: this.material(glsl.finish, flat) };
    const tri = new T.BufferGeometry(); tri.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.screen = new T.Mesh(tri, this.passes.finish); this.screen.frustumCulled = false; this.screenScene.add(this.screen);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') this.pointer.set(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); }, { passive: true });
  }

  private material(p: Program, options: T.ShaderMaterialParameters = {}): T.ShaderMaterial {
    return new T.ShaderMaterial({ vertexShader: p.vertex, fragmentShader: p.fragment, uniforms: this.u, ...options });
  }

  /** Compile every shader and upload every mesh before the first visible frame, so nothing stalls mid-dive. */
  async prepare(): Promise<void> {
    for (const { object } of this.staged) object.visible = true;
    await this.renderer.compileAsync(this.scene, this.view);
    for (const m of Object.values(this.passes)) { this.screen.material = m; await this.renderer.compileAsync(this.screenScene, this.view); }
    this.renderer.setRenderTarget(this.bloom[4] ?? null); this.renderer.render(this.scene, this.view); this.renderer.setRenderTarget(null);
  }

  resize(width: number, height: number): void {
    const s = Math.min(this.dpr, Math.sqrt(this.maxPixels / (width * height))) * this.quality, w = Math.max(2, Math.round(width * s)), h = Math.max(2, Math.round(height * s));
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false);
    this.frameTarget.setSize(w, h); this.bloom.forEach((t, i) => { t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))); });
    this.view.aspect = width / height;
  }
  /** Scale the internal resolution; 1 is full. Call resize() after. */
  setQuality(q: number): void { this.quality = q; }

  render(p: number, time: number, dt: number, still: boolean): void {
    const u = this.u, height = this.renderer.domElement.height;
    u.uTime.value = still ? 40 : time;
    const t = u.uTime.value;

    // submarine
    const [y, yaw, pitch, roll] = sample(journey.sub, p), sway = still ? 0 : 1, floating = 1 - smooth(.06, .09, p), landed = smooth(.89, .905, p);
    this.craft.position.set(0, y + (Math.sin(t * .9) * .09 * floating + Math.sin(t * .5) * .10 * (1 - floating) * (1 - landed)) * sway, 0);
    this.craft.rotation.set(pitch + Math.sin(t * .7) * lerp(.02, .055, floating) * (1 - landed) * sway, yaw + Math.sin(t * .23) * .05 * (1 - landed) * sway, roll + Math.cos(t * .8) * lerp(.02, .06, floating) * (1 - landed) * sway, 'YXZ');
    this.craft.updateMatrixWorld();
    this.spin += dt * (landed > .9 ? 0 : 9) * sway; for (const r of this.rotors) r.rotation.y = this.spin;
    u.uSub.value.copy(this.craft.position);

    // camera
    const [az, el, dist, fx, fy, fz, tilt] = sample(journey.camera, p), wide = smooth(.75, 1.35, this.view.aspect), d = dist * lerp(1.62, 1, wide);
    this.drift.lerp(this.pointer, 1 - Math.exp(-dt * 2.5));
    const a = az + (this.drift.x * .13 + Math.sin(t * .13) * .025 * sway), e = el + this.drift.y * .06 * smooth(.09, .14, p), cam = this.view;
    const focusY = y + fy + (floating > 0 ? 0 : (this.craft.position.y - y) * .4);
    cam.position.set(fx + d * Math.sin(a) * Math.cos(e), focusY + d * Math.sin(e), fz + d * Math.cos(a) * Math.cos(e));
    cam.up.set(Math.sin(tilt), Math.cos(tilt), 0); cam.lookAt(fx, focusY, fz); cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const [right, up] = sample(journey.side, p);
    cam.projectionMatrix.elements[8] = -right * wide; cam.projectionMatrix.elements[9] = -lerp(.24, up, wide);   // slide the picture, keep the perspective
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    u.uInv.value.copy(cam.projectionMatrixInverse); u.uCamW.value.copy(cam.matrixWorld); u.uPx.value = height / (2 * Math.tan(cam.fov * Math.PI / 360));
    u.uSplit.value = Math.abs(cam.position.y) < 1.7 ? 1 : 0; u.uAir.value = cam.position.y > 0 ? 1 : 0;

    // water and light
    const w = sample(journey.water, p);
    u.uUp.value.set(w[0], w[1], w[2]); u.uMid.value.set(w[3], w[4], w[5]); u.uLow.value.set(w[6], w[7], w[8]); u.uDay.value.set(w[9], w[10], w[11]); u.uFog.value = w[12]; u.uGlow.value = w[13]; u.uRays.value = w[14]; u.uCaustic.value = w[15] * smooth(.07, .10, p);
    u.uFill.value.set(...sample(journey.fill, p));
    const strike = smooth(journey.LAMP_ON, journey.LAMP_ON + .003, p) * (1 - .7 * Math.exp(-(((p - journey.LAMP_ON - .0065) / .0018) ** 2))), lamp = strike *   // catches, dips once, holds: no strobing
      (1 - smooth(journey.LAMP_OFF, journey.LAMP_OFF + .003, p));
    u.uLampOn.value = lamp; u.uLampCol.value.set(11, 10, 8.8).multiplyScalar(lamp);
    u.uLampPos.value.set(0, .86, .62).applyMatrix4(this.craft.matrixWorld); u.uLampDir.value.set(0, -.10, 1).transformDirection(this.craft.matrixWorld);

    // life
    u.uCentre.value.set(0, -52, 0); u.uJelly.value = sample(journey.jellies, p)[0]; u.uWave.value = sample(journey.wave, p)[0];
    [u.uSize.value, u.uFall.value] = sample(journey.snow, p); u.uBub.value = smooth(.07, .095, p) * (1 - smooth(.24, .32, p));
    const [wx, wy, wz] = sample(journey.whale, p), [nx, ny, nz] = sample(journey.whale, p + .004); this.whale.position.set(wx, wy, wz);
    if (nx !== wx) this.whale.rotation.set(-Math.atan2(ny - wy, Math.hypot(nx - wx, nz - wz)) * .7, Math.atan2(nx - wx, nz - wz), smooth(.49, .54, p) * -.22, 'YXZ');
    u.uBeat.value = t * 1.05 + p * 60;

    for (const { object, span } of this.staged) object.visible = p >= span[0] && p <= span[1];
    const r = this.renderer;
    r.setRenderTarget(this.frameTarget); r.clear(); r.render(this.scene, cam);

    // bloom, then the final picture
    let from: T.WebGLRenderTarget = this.frameTarget;
    this.screen.material = this.passes.down;
    for (const target of this.bloom) { u.uFirst.value = from === this.frameTarget ? 1 : 0; this.pass(from, target); from = target; }
    this.screen.material = this.passes.up;
    for (let i = this.bloom.length - 2; i >= 0; i--) { const target = this.bloom[i]; if (target) { this.pass(from, target); from = target; } }
    u.tB.value = from.texture; u.uBloom.value = lerp(.10, .22, smooth(.55, .66, p)); u.uVig.value = lerp(.35, .7, smooth(.1, .6, p));
    this.screen.material = this.passes.finish; this.pass(this.frameTarget, null);
  }

  private pass(from: T.WebGLRenderTarget, to: T.WebGLRenderTarget | null): void {
    this.u.tA.value = from.texture; this.u.uT.value.set(1 / from.width, 1 / from.height);
    this.renderer.setRenderTarget(to); this.renderer.render(this.screenScene, this.view);
  }
}
