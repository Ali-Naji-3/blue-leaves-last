import { colours, LAMP_OFF, LAMP_ON, metres, SECONDS, WAVE } from './journey';
import { clamp, lerp, sample, smooth } from './math';
import { Ocean } from './ocean';
import { Scroller } from './scroll';

function el<T extends HTMLElement>(selector: string, type: new () => T, root: ParentNode = document): T {
  const e = root.querySelector(selector);
  if (!(e instanceof type)) throw new Error(`missing ${selector}`);
  return e;
}
const PAINT: Record<(typeof colours)[number]['name'], string> = { red: '#ff3b30', orange: '#ff8a1f', yellow: '#ffd93b', green: '#35d07f', blue: '#3aa8ff' };

const canvas = el('#ocean', HTMLCanvasElement), depth = el('#metres', HTMLOutputElement), play = el('#play', HTMLButtonElement), root = document.documentElement;
const captions = [...document.querySelectorAll('section')].map(section => ({ section, from: Number(section.dataset.from), to: Number(section.dataset.to) }));

function webgl2(): boolean { return document.createElement('canvas').getContext('webgl2') !== null; }

/** Drops internal resolution when the frame rate is poor, and undoes it if that was not the cause (a 30 Hz screen, say). */
class Governor {
  private times: number[] = [];
  private quality = 1;
  private before: number | null = null;
  private done = false;
  constructor(private readonly apply: (q: number) => void) {}
  frame(dt: number): void {
    if (this.done || dt > .25) return;           // a hidden tab is not a slow one
    this.times.push(dt);
    if (this.times.length < 50) return;
    const mid = this.times.sort((a, b) => a - b)[25] ?? 0; this.times = [];
    if (this.before !== null && mid > this.before * .92) { this.quality /= .8; this.done = true; this.apply(this.quality); return; }
    if (mid < 1 / 48) { this.before = null; return; }
    if (this.quality < .55) { this.done = true; return; }
    this.before = mid; this.quality *= .8; this.apply(this.quality);
  }
}

function gauge(): (p: number, m: number) => void {
  const bars = colours.map(c => {
    const label = document.createElement('span'), rail = document.createElement('i'), bar = document.createElement('b');
    bar.style.setProperty('--c', PAINT[c.name]); rail.append(bar); label.append(rail, c.name); el('#light', HTMLDivElement).append(label);
    return { ...c, bar };
  });
  let shown = -1;
  return (p, m) => {
    const lamp = smooth(LAMP_ON, LAMP_ON + .006, p) * (1 - smooth(LAMP_OFF, LAMP_OFF + .003, p)), alive = smooth(WAVE, .975, p);
    for (const { name, perMetre, bar } of bars) {
      const sun = Math.exp(-perMetre * m);       // what is left of the sunlight; the square root keeps small shares visible
      bar.style.transform = `scaleX(${Math.max(Math.sqrt(sun), lamp, name === 'blue' ? alive : 0).toFixed(4)})`;
    }
    const round = Math.round(m < 200 ? m : m / 5) * (m < 200 ? 1 : 5);
    if (round !== shown) { depth.value = round.toLocaleString('en'); shown = round; }
  };
}

function caption(p: number, still: boolean): void {
  const wdth = Math.round(lerp(125, 62, smooth(.05, .92, p)));   // the type is squeezed as the pressure rises
  root.style.setProperty('--wdth', String(p > .96 ? Math.round(lerp(62, 112, smooth(.955, .985, p))) : wdth));
  for (const { section, from, to } of captions) {
    const o = Math.min(smooth(from, from + .014, p), 1 - smooth(to - .012, to, p)), y = still ? 0 : clamp((from + .02 - p) / .02, 0, 1) * 34 + clamp((to - .014 - p) / .014, -1, 0) * 34;
    section.style.visibility = o > .01 ? 'visible' : 'hidden'; section.style.opacity = o.toFixed(3); section.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`;
  }
}

async function start(): Promise<void> {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const small = Math.min(innerWidth, innerHeight) < 600 || matchMedia('(pointer: coarse)').matches;
  document.body.classList.add('live');
  const ocean = new Ocean(canvas, small), light = gauge();
  const resize = (): void => { ocean.resize(canvas.clientWidth, canvas.clientHeight); };
  resize();
  const label = (): void => { play.textContent = scroller.playing ? 'Pause' : 'Play'; };
  const scroller = new Scroller(SECONDS, !reduced.matches, label);
  let width = innerWidth;
  addEventListener('resize', () => {
    resize();
    if (innerWidth !== width) { width = innerWidth; scroller.seek(scroller.position); }   // height alone changes when a phone hides its address bar
  });
  label(); play.addEventListener('click', () => { scroller.toggle(); });
  el('#again', HTMLButtonElement).addEventListener('click', () => {
    document.body.classList.add('dark');
    setTimeout(() => { scroller.seek(0, true); if (!scroller.playing && !reduced.matches) scroller.toggle(); document.body.classList.remove('dark'); }, reduced.matches ? 0 : 480);
  });
  const governor = new Governor(q => { ocean.setQuality(q); resize(); });

  caption(scroller.position, reduced.matches);
  await Promise.all([ocean.prepare(), document.fonts.ready]);

  let last = performance.now(), time = 0;
  const frame = (now: number): void => {
    const raw = (now - last) / 1000, dt = Math.min(raw, .1); last = now; time += dt;
    scroller.step(dt); governor.frame(raw);
    const p = scroller.position;
    ocean.render(p, time, dt, reduced.matches); caption(p, reduced.matches); light(p, sample(metres, p)[0]);
    requestAnimationFrame(frame);
  };
  if (import.meta.env.DEV) Object.assign(window, { scroller });   // for screenshots at a fixed point
  requestAnimationFrame(now => { last = now; frame(now); document.body.classList.add('ready'); });
}

if (webgl2()) start().catch((error: unknown) => {
  document.body.classList.remove('live');        // the words still read as a plain page
  console.error(error);
});
