export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Seeded random numbers, so every visitor sees the same ocean. */
export function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Row = readonly [key: number, ...values: number[]];
type Values<R> = R extends readonly [number, ...infer V] ? { -readonly [K in keyof V]: number } : never;

/** Keyframes: [key, ...values] rows with ascending keys. The type system holds every row to one length. */
export const track = <const R extends Row>(...rows: R[]): readonly R[] => rows;

const at = (r: Row | undefined, k: number): number => {
  const v = r?.[k];
  if (v === undefined) throw new RangeError('track rows must all have the same length');
  return v;
};
const slope = (x: Row, y: Row, k: number): number => (at(y, k) - at(x, k)) / (y[0] - x[0]);
const tangent = (d: number, e: number): number => (d * e <= 0 ? 0 : (2 * d * e) / (d + e));   // harmonic mean: flat at peaks, so no overshoot

/** Smooth cubic through the rows. Returns the values, without the key. */
export function sample<R extends Row>(rows: readonly R[], key: number): Values<R> {
  let i = 0;
  while (i < rows.length - 2 && key > at(rows[i + 1], 0)) i++;
  const a = rows[i], b = rows[i + 1], p = rows[i - 1], q = rows[i + 2];
  if (!a || !b) throw new RangeError('a track needs at least two rows');
  const h = b[0] - a[0], t = clamp((key - a[0]) / h), t2 = t * t, t3 = t2 * t;
  const out: number[] = [];
  for (let k = 1; k < a.length; k++) {
    const d = slope(a, b, k), m0 = p ? tangent(d, slope(p, a, k)) : 0, m1 = q ? tangent(d, slope(b, q, k)) : 0;
    out.push((2 * t3 - 3 * t2 + 1) * at(a, k) + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * at(b, k) + (t3 - t2) * h * m1);
  }
  return out as Values<R>;                       // same length as the row, checked by at()
}
