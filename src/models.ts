// Everything in the scene is modelled here in code; no meshes or textures are downloaded.
import * as T from 'three';
import { lerp, rng, sample, smooth, TAU, track } from './math';
const { sin, cos, abs, pow, sign, sqrt, max } = Math;
type Vec = [number, number, number];
type Attr = number | readonly number[] | ((x: number, y: number, z: number) => readonly number[]);
type Part = [geometry: T.BufferGeometry, matrix: T.Matrix4 | null, attrs: Record<string, Attr>];
const attr = (g: T.BufferGeometry, name: string): T.BufferAttribute => {
  const a = g.getAttribute(name);
  if (!(a instanceof T.BufferAttribute)) throw new TypeError(`geometry has no plain "${name}" attribute`);
  return a;
};
const index = (g: T.BufferGeometry): T.BufferAttribute => { if (!g.index) throw new TypeError('geometry is not indexed'); return g.index; };

// skin a row of rings: at(u in 0..1, a in 0..TAU) -> [x,y,z]
export function skin(at: (u: number, a: number) => Vec, nu: number, na: number, closed = true): T.BufferGeometry {
  const p: number[] = [], ix: number[] = [], uv: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= na; j++) { p.push(...at(i / nu, j / na * (closed ? TAU : 1))); uv.push(j / na, i / nu); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j, b = a + na + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  if (closed) {                                    // the first and last column are the same line: share their normals
    const n = attr(g, 'normal');
    for (let i = 0; i <= nu; i++) {
      const a = i * (na + 1), b = a + na, v = new T.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}
/** Join parts into one geometry. `sizes` names the extra per-vertex attributes and their widths. */
export function join(parts: readonly Part[], sizes: Record<string, number>): T.BufferGeometry {
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += attr(g, 'position').count; ni += index(g).count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni);
  const extra = Object.entries(sizes).map(([name, size]) => ({ name, size, data: new Float32Array(nv * size) }));
  let v = 0, i = 0;
  for (const [g, m, attrs] of parts) {
    if (m) g.applyMatrix4(m);
    const p = attr(g, 'position'), n = attr(g, 'normal'), ix = index(g);
    P.set(p.array, v * 3); N.set(n.array, v * 3);
    for (const { name, size, data } of extra) {
      const a = attrs[name];
      if (a === undefined) throw new TypeError(`part is missing "${name}"`);
      for (let q = 0; q < p.count; q++) { const x = typeof a === 'function' ? a(p.getX(q), p.getY(q), p.getZ(q)) : a; data.set(typeof x === 'number' ? [x] : x, (v + q) * size); }
    }
    for (let q = 0; q < ix.count; q++) I[i + q] = ix.getX(q) + v;
    v += p.count; i += ix.count;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(P, 3)); out.setAttribute('normal', new T.BufferAttribute(N, 3));
  for (const { name, size, data } of extra) out.setAttribute(name, new T.BufferAttribute(data, size));
  out.setIndex(new T.BufferAttribute(I, 1));
  return out;
}
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): T.Matrix4 => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
const lin = (h: string): Vec => { const c = new T.Color(h); return [c.r, c.g, c.b]; };
const sup = (a: number, n: number): [number, number] => { const c = cos(a), s = sin(a); return [sign(c) * pow(abs(c), 2 / n), sign(s) * pow(abs(s), 2 / n)]; };
export function submarine(): T.BufferGeometry {
  const orange = lin('#ff5a0a'), white = lin('#f1f4f2'), dark = lin('#141a21'), steel = lin('#8b98a3'), seat = lin('#30363d'), skinc = lin('#c98d68'), glow = lin('#ffe2b0');
  const S = (rough = .4, metal = 0, emit = 0): Vec => [rough, metal, emit], P: Part[] = [], add = (g: T.BufferGeometry, m: T.Matrix4 | null, color: Attr, surf: Vec) => P.push([g, m, { color, surf }]);
  const cyl = (r: number, h: number, a = 28, r2 = r) => new T.CylinderGeometry(r, r2, h, a), ball = (r: number, a = 28) => new T.SphereGeometry(r, a, a >> 1), tor = (R: number, r: number, a = 56) => new T.TorusGeometry(R, r, 14, a), pill = (r: number, l: number) => new T.CapsuleGeometry(r, l, 10, 28);
  // pressure hull behind the dome
  const H = track([0, .70, .72, .02, 2], [.10, .78, .80, .02, 2.3], [.35, .80, .80, .03, 2.6], [.62, .70, .68, .05, 2.5], [.85, .44, .40, .08, 2.2], [1, .10, .10, .10, 2]);
  add(skin((u, a) => { const [w, h, y, n] = sample(H, u), [c, s] = sup(a, n); return [c * w, y + s * h, .42 - u * 2.35]; }, 60, 64), null, (_x, _y, z) => (z < -.62 && z > -.80) || (z < -.86 && z > -.92) ? white : (z > .30 ? white : orange), S(.34));
  add(tor(.735, .075), M(0, .02, .46), white, S(.3)); add(tor(.80, .022), M(0, .02, .40), dark, S(.5, .3));
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; add(ball(.021, 8), M(cos(a) * .735, .02 + sin(a) * .735, .535), steel, S(.25, .9)); }
  // cabin, with someone in it
  add(ball(.60, 28), M(0, .02, .30, 0, 0, 0, 1, 1, .42), dark, S(.8)); add(new T.BoxGeometry(.40, .46, .10), M(0, -.10, .50, -.15), seat, S(.7)); add(new T.BoxGeometry(.40, .09, .34), M(0, -.31, .64), seat, S(.7));
  add(pill(.135, .20), M(0, -.05, .64, .12), lin('#1c5fd6'), S(.7)); add(ball(.105, 20), M(0, .23, .68), skinc, S(.6)); add(ball(.112, 20), M(0, .262, .66, 0, 0, 0, 1, .82, 1), dark, S(.8));
  for (const s of [-1, 1]) add(pill(.045, .24), M(s * .15, -.07, .78, 1.2, 0, s * .15), lin('#1c5fd6'), S(.7));
  add(new T.BoxGeometry(.62, .10, .12), M(0, -.24, 1.0, .5), dark, S(.4)); for (let i = 0; i < 5; i++) add(new T.BoxGeometry(.075, .02, .05), M(-.2 + i * .1, -.175, .99, .5), i % 2 ? lin('#39c6ff') : glow, S(.4, 0, 2.2));
  add(ball(.05, 12), M(0, .60, .58), glow, S(.5, 0, 5));
  // side tanks, skids, frame
  for (const s of [-1, 1]) {
    add(pill(.235, 1.55), M(s * .98, -.30, -.42, Math.PI / 2), (_x, _y, z) => z > .38 || z < -1.24 ? white : orange, S(.34));
    for (const z of [.05, -.9]) { add(tor(.243, .018, 36), M(s * .98, -.30, z), dark, S(.5, .3)); add(cyl(.05, .42, 12), M(s * .80, -.22, z, 0, 0, Math.PI / 2 - s * .25), steel, S(.35, .8)); }
    add(pill(.05, 1.9), M(s * .72, -1.02, -.35, Math.PI / 2), dark, S(.5, .4)); for (const z of [.25, -.95]) add(cyl(.032, .50, 10), M(s * .74, -.78, z, 0, 0, s * .16), steel, S(.35, .8));
    // thrusters
    add(tor(.27, .062, 40), M(s * .66, .18, -1.78), orange, S(.34)); add(skin((u, a) => [cos(a) * lerp(.29, .25, u), sin(a) * lerp(.29, .25, u), u * -.30], 6, 40), M(s * .66, .18, -1.72), white, S(.35)); add(pill(.075, .22), M(s * .66, .18, -1.80, Math.PI / 2), dark, S(.4, .5)); add(cyl(.03, .5, 10), M(s * .42, .18, -1.70, 0, 0, Math.PI / 2), steel, S(.35, .8));
    // lamps
    add(cyl(.105, .17, 24, .085), M(s * .46, .86, .50, Math.PI / 2), dark, S(.4, .5)); add(cyl(.088, .02, 24), M(s * .46, .86, .592, Math.PI / 2), glow, S(.4, 0, 9)); add(cyl(.02, .2, 8), M(s * .46, .76, .46), steel, S(.35, .8));
    add(cyl(.075, .12, 20, .06), M(s * .17, .92, .48, Math.PI / 2), dark, S(.4, .5)); add(cyl(.062, .02, 20), M(s * .17, .92, .545, Math.PI / 2), glow, S(.4, 0, 9));
  }
  add(cyl(.026, 1.15, 10), M(0, .80, .44, 0, 0, Math.PI / 2), steel, S(.35, .8));
  add(cyl(.33, .20, 40, .38), M(0, .86, -.42), white, S(.32)); add(cyl(.27, .06, 40), M(0, .98, -.42), orange, S(.34)); add(tor(.13, .022, 24), M(0, 1.03, -.42, Math.PI / 2), steel, S(.3, .9)); add(cyl(.012, .62, 8), M(.14, 1.26, -.62, -.12), steel, S(.35, .8)); add(ball(.035, 12), M(.14, 1.57, -.66), lin('#ff2a12'), S(.4, 0, 4));
  add(skin((u, a) => { const [c, s] = sup(a, 2.4); return [c * .035, .35 + u * .75, -1.35 - u * .42 + s * lerp(.36, .20, u)]; }, 8, 24), null, white, S(.34));
  // manipulator
  add(cyl(.04, .55, 12), M(.42, -.72, .72, 1.25, .15), steel, S(.35, .8)); add(ball(.06, 14), M(.46, -.80, .98), dark, S(.4, .5)); add(cyl(.032, .36, 12), M(.40, -.76, 1.13, 1.7, -.35), steel, S(.35, .8)); for (const s of [-1, 1]) add(new T.BoxGeometry(.018, .04, .15), M(.345 + s * .035, -.735, 1.36, 0, s * .22), dark, S(.4, .6));
  return join(P, { color: 3, surf: 3 });
}
export const cabin = (): T.BufferGeometry => new T.SphereGeometry(.70, 56, 40);
export function rotor(): T.BufferGeometry { const P: Part[] = []; for (let i = 0; i < 5; i++) P.push([skin((u, a) => [cos(a) * .045 * (1 + u * .5) + u * .02, .06 + u * .17, sin(a) * .012 + cos(a) * .035], 4, 10), M(0, 0, 0, 0, 0, i / 5 * TAU), { color: lin('#2a333c'), surf: [.35, .7, 0] }]); return join(P, { color: 3, surf: 3 }); }
export function cone(): T.BufferGeometry { return skin((u, a) => [cos(a) * (.09 + u * 4.2), sin(a) * (.09 + u * 4.2), u * 21], 24, 48); }

export function fishBody(): T.BufferGeometry {
  const B = track([0, .012, .012], [.10, .05, .055], [.28, .085, .125], [.5, .078, .135], [.72, .045, .085], [.9, .014, .034], [1, .008, .03]);
  const body = skin((u, a) => { const [w, h] = sample(B, u); return [cos(a) * w, sin(a) * h, .5 - u * .92]; }, 12, 8);
  const fin = (pts: Vec[]) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts.flat(), 3)); const ix: number[] = []; for (let i = 1; i < pts.length - 1; i++) ix.push(0, i, i + 1); g.setIndex(ix); g.computeVertexNormals(); return g; };
  return join([[body, null, {}], [fin([[0, 0, -.40], [0, .17, -.62], [0, .13, -.60], [0, 0, -.50]]), null, {}], [fin([[0, 0, -.40], [0, 0, -.50], [0, -.13, -.60], [0, -.17, -.62]]), null, {}], [fin([[0, .12, .12], [0, .20, -.02], [0, .11, -.14]]), null, {}], [fin([[0, -.11, 0], [0, -.17, -.12], [0, -.08, -.2]]), null, {}]], {});
}

// sperm whale, 16 units long: the submarine beside it is about 3
export function whale(): T.BufferGeometry {
  const B = track([0, .30, .22, .25, .28, 2.6], [.012, .30, .72, .75, .62, 3], [.04, .28, 1.08, 1.12, .92, 3.2], [.12, .26, 1.28, 1.22, 1.08, 3], [.24, .20, 1.36, 1.20, 1.18, 2.7], [.32, .12, 1.36, 1.26, 1.24, 2.4], [.40, .06, 1.36, 1.38, 1.32, 2.1], [.50, .02, 1.32, 1.38, 1.32, 2], [.60, .02, 1.16, 1.16, 1.12, 2], [.69, .04, 1.0, .90, .86, 2], [.78, .06, .72, .62, .60, 2], [.87, .08, .46, .40, .36, 2], [.94, .09, .30, .27, .22, 2], [1, .10, .17, .16, .14, 2]);
  const body = skin((u, a) => { u = pow(u, 1.12); const [y, t, b, w, n] = sample(B, u); const [c, s] = sup(a, n);
    let h = s > 0 ? t : b; if (s > 0) { const k = pow(max(0, s), 6); h += k * (.30 * Math.exp(-pow((u - .665) / .028, 2)) + .10 * Math.exp(-pow((u - .72) / .016, 2)) + .08 * Math.exp(-pow((u - .757) / .015, 2)) + .06 * Math.exp(-pow((u - .792) / .014, 2))); }
    return [c * w, y + s * h, 8 - u * 14.9]; }, 150, 72);
  const J = track([0, .05, .05], [.08, .13, .12], [.5, .17, .15], [.85, .30, .20], [1, .36, .16]);
  const jaw = skin((u, a) => { const [w, h] = sample(J, u); return [cos(a) * w, -1.18 - .13 * sin(u * 2.6) + sin(a) * h, 7.35 - u * 4.3]; }, 40, 24);
  const wing = (span: number, chord: number, sweep: number, thick: number, notch: number, curve: number) => skin((u, a) => { const k = u, c = chord * pow(1 - pow(k, 2.3), .55) * (1 - .30 * k), lead = -sweep * pow(k, 1.35), ch = cos(a) * .5 + .5; const z = lead - (1 - ch) * c - (notch ? notch * Math.exp(-k * 9) * -(1 - ch) : 0); return [k * span, curve * k * k + sin(a) * thick * (1 - k * .85) * (1 - pow(k, 6)), z]; }, 40, 28);
  const P: Part[] = [[body, null, { part: 0 }], [jaw, null, { part: 0 }]], mir = (g: T.BufferGeometry) => { g.applyMatrix4(new T.Matrix4().makeScale(-1, 1, 1)); const x = index(g); for (let i = 0; i < x.count; i += 3) { const t = x.getX(i); x.setX(i, x.getX(i + 1)); x.setX(i + 1, t); } g.computeVertexNormals(); return g; };
  P.push([wing(2.35, 1.75, 1.15, .13, .55, .12), M(0, .10, -6.15), { part: 1 }], [mir(wing(2.35, 1.75, 1.15, .13, .55, .12)), M(0, .10, -6.15), { part: 1 }]);
  P.push([wing(1.55, .95, .45, .10, 0, -.25), M(1.05, -.78, 2.15, 0, .15, -.55), { part: 0 }], [mir(wing(1.55, .95, .45, .10, 0, -.25)), M(-1.05, -.78, 2.15, 0, -.15, .55), { part: 0 }]);
  return join(P, { part: 1 });
}

// one jellyfish: bell, tentacles and arms carry their own coordinates and are shaped in the shader
export function jelly(): T.InstancedBufferGeometry {
  const K: number[] = [], I: number[] = []; let v = 0;
  const strip = (th: number, n: number, na: number, fill: (u: number, w: number, th: number) => [kind: number, theta: number, along: number, side: number]) => { for (let i = 0; i <= n; i++) for (let j = 0; j <= na; j++) K.push(...fill(i / n, j / na, th)); for (let i = 0; i < n; i++) for (let j = 0; j < na; j++) { const a = v + i * (na + 1) + j, b = a + na + 1; I.push(a, a + 1, b, b, a + 1, b + 1); } v += (n + 1) * (na + 1); };
  strip(0, 26, 64, (u, w) => [0, w * TAU, u, 0]);
  for (let i = 0; i < 28; i++) strip(i / 28 * TAU, 34, 1, (u, w, th) => [1, th, u, w * 2 - 1]);
  for (let i = 0; i < 5; i++) strip(i / 5 * TAU, 44, 2, (u, w, th) => [2, th, u, w * 2 - 1]);
  const g = new T.InstancedBufferGeometry(); g.setAttribute('aK', new T.Float32BufferAttribute(K, 4)); g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(v * 3), 3)); g.setIndex(I); return g;
}

// value noise for the terrain
const hash = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const vn = (x: number, y: number, z: number) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = x - i, b = y - j, c = z - k; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c); const L = lerp;
  return L(L(L(hash(i, j, k), hash(i + 1, j, k), a), L(hash(i, j + 1, k), hash(i + 1, j + 1, k), a), b), L(L(hash(i, j, k + 1), hash(i + 1, j, k + 1), a), L(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), a), b), c); };
const fb = (x: number, y: number, z: number, o = 5) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * vn(x, y, z); x = x * 2.03 + 11; y = y * 2.03 + 5; z = z * 2.03 + 3; a *= .5; } return s; };
const ridge = (x: number, y: number, z: number) => { let s = 0, a = .5; for (let i = 0; i < 4; i++) { s += a * (1 - abs(vn(x, y, z) * 2 - 1)); x = x * 2.1 + 4; y = y * 2.1 + 9; z = z * 2.1 + 1; a *= .5; } return s; };
export function trench(floor: number, small: boolean): T.BufferGeometry {
  const nu = small ? 110 : 170, nv = small ? 90 : 140, P: Part[] = [];
  for (const s of [-1, 1]) P.push([skin((u, w) => { const z = lerp(-95, 80, w), t = u, y = floor - 1 + pow(t, 1.15) * 104; const W = lerp(11.5, 40, pow(t, .8)) + 13 * Math.exp(-pow(z / 24, 2)) * max(0, 1 - t * 2.2); const led = smooth(.35, .65, vn(z * .02 + 9, y * .11, s * 3)) * 3.5;
    const x = W + 9 * (fb(z * .045 + s * 20, y * .05, 3) - .5) * (1 + t) - 8 * (ridge(z * .06, y * .035, s * 7) - .55) + led; return [s * x, y, z]; }, nv, nu, false), null, { tone: 0 }]);
  P.push([skin((u, w) => { const x = lerp(-46, 46, w), z = lerp(-95, 80, u); const e = smooth(9, 24, abs(x) - 11 * Math.exp(-pow(z / 24, 2))); return [x, floor + (fb(x * .09, 1, z * .09) - .45) * 1.5 * smooth(3, 12, sqrt(x * x + z * z)) + e * 7 + ridge(x * .16, 2, z * .16) * e * 3, z]; }, nu, small ? 60 : 90, false), null, { tone: 1 }]);
  const r = rng(5); for (let i = 0; i < 46; i++) { const a = r() * TAU, d = 6 + r() * 26, x = cos(a) * d * .55, z = sin(a) * d, k = .25 + pow(r(), 3) * 1.9; const g = skin((u, q) => { const f = u * Math.PI, n = .75 + .5 * vn(cos(q) * 1.6 + i * 9, u * 4, sin(q) * 1.6); return [sin(f) * cos(q) * n, cos(f) * n * .7, sin(f) * sin(q) * n]; }, 10, 14); P.push([g, M(x, floor + .05, z, r(), r() * 6, r(), k), { tone: .25 }]); }
  return join(P, { tone: 1 });
}
export function sea(): T.BufferGeometry { const n = 150, m = 200; return skin((u, a) => { const r = 5 * u + 900 * pow(u, 4.2); return [cos(a) * r, 0, -sin(a) * r]; }, n, m); }
