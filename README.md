# Blue Leaves Last

**Live site: [blue-leaves-last.vercel.app](https://blue-leaves-last.vercel.app)**

A real-time 3D dive to the deepest point in the ocean, driven by scroll. The page plays by itself for 104 seconds. The visitor's wheel, finger, keys or scrollbar take over at once, and it plays on when they stop.

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm build` type-checks and writes a static site to `dist/`. It uses relative paths, so it runs from any folder.

## What the motion means

| Depth | What happens | Why |
| --- | --- | --- |
| 0 m | The lens sits half in, half out of the water | The one moment both worlds are visible |
| 40 m | The hull turns from orange to grey | Red light is absorbed first |
| 100 m | A school opens around the sub | Every fish keeps its distance from it |
| 620 m | A sperm whale overtakes the sub | Scale: 16 m against 3 m |
| 1,000 m | The lamp comes on and the orange returns | Colour needs light, and the sub brought its own |
| 2,600 m | Jellyfish pulse | Most animals here make light |
| 10,935 m | The lamp goes off and blue answers | Blue is the last sunlight to go, and the usual colour of living light |

The headlines get narrower as the pressure rises. The five bars show the light around the sub: the sunlight left at that depth, then its lamp, then the animals.

## Code

| File | Holds |
| --- | --- |
| `src/journey.ts` | Every keyframe, as tables over one number from 0 to 1. Change timing, camera or colour here |
| `src/scroll.ts` | Autoplay, takeover, idle resume |
| `src/ocean.ts` | Scene, camera, bloom and the final picture |
| `src/glsl.ts` | Shaders |
| `src/models.ts` | Submarine, whale, fish, jellyfish and trench, all built in code. No meshes or textures are downloaded |

Resolution drops by itself when the frame rate is poor. With `prefers-reduced-motion` nothing plays until asked. Without WebGL 2 the page reads as a plain article.

## Accuracy

Facts on the page link to their sources in the last scene. The bars use absorption of pure water (Pope & Fry 1997), so they are upper limits for sea water. Distances, light levels and the crowd of lights at the bottom are staged, not simulated.

three.js is MIT licensed. The Archivo typeface is under the SIL Open Font License, included in `src/fonts/`.
