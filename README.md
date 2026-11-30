# Hortus

A real-time, interactive 3D English cottage garden built with **React**, **TypeScript**, **Three.js** (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`), **custom GLSL / Three Shading Language (TSL)** shaders, **on-device MediaPipe hand tracking**, **microphone DSP**, and **WebXR tabletop AR**.

![Hortus Garden](public/media/garden.png)

---

## Architecture & Highlights

### Dual Rendering Engine (`WebGL2` + `WebGPU / TSL`)
- **Zero-compromise shader pipeline**: Built primarily around PBR `MeshStandardMaterial` / `MeshPhysicalMaterial` augmented via `onBeforeCompile` vertex wind sway, procedural root AO, subsurface leaf & petal rim glow, dynamic wet soil sheen, and fertile soil highlights.
- **Lazy `WebGPURenderer` & `RenderPipeline`**: Supports `?renderer=webgpu` via an async factory ([`RendererFactory.ts`](src/garden3d/renderer/RendererFactory.ts)) that probes hardware adapter/device availability, preloads node shaders ported into **TSL** ([`TslShaders.ts`](src/garden3d/webgpu/TslShaders.ts)), routes bloom/vignette grading through Three r187 `RenderPipeline` ([`WebGpuPostProcessing.tsx`](src/garden3d/webgpu/WebGpuPostProcessing.tsx)), and falls back silently to `WebGL2` on unsupported hardware or device loss.
- **Zero-hitch pre-warming**: Awaits HDRI PMREM generation, GLTF foliage loading, synchronous `gl.compile()` shader compilation, and warmup frames behind the loading screen so materials and sky transitions appear cleanly without pop-in.

### Real-Time Flora, Physics & Autonomous AI
- **Hero & Planted Oriental Lilies** (`Lilies.tsx`, `PlantedLilies.tsx`): High-subdivision recurved tepals (`28x7`), central midribs, golden stamens, repeatable open/close interpolation, hold-to-focus rack-focus depth of field, and persistent GPU-instanced user plantings (`12`-instance pool saved in `localStorage`) with fertile soil rings and soil puff bursts.
- **Enclosed Sanctuary Terrain & Instanced Meadow** (`Terrain.tsx`, `Grass.tsx`, `Environment.tsx`): Tightly bounded `24x24m` multi-material terrain blending grass, dark garden loam, gravel pathing, and mossy shade enclosed on all four sides by dry-stone walls, overhanging branches, and `390` swaying hedge foliage cards plus dense instanced grass blades driven 100% on the GPU via fixed ring buffers (`uWindField`, `uWindRings`).
- **Kinematic Cottage Cat AI** (`GardenCat.tsx`): Sculpted procedural tabby mesh with articulated joints, velvet fresnel fur, continuous velocity integration, tangential obstacle steering around flower beds/bench/walls/props, pitch & roll ground-slope matching, yarn ball pouncing, feather stalking, wind startles, night lantern warmth seeking, and steady-hand purring.
- **Dynamic Brass Lanterns & Nocturnal Wildlife** (`Lanterns.tsx`, `Creatures.tsx`): Place up to 8 toggleable lanterns + 2 wind-swaying hanging lanterns backed by strictly pooled `PointLight`s (`<=3` active lights), drawing evening/night fireflies into orbital paths alongside a honeybee, ladybug, butterfly, robin, dragonfly, and wall snail.

### On-Device Sensor & XR Modes (Local Processing & Optional Sound)
- **Blow Wind (Mic DSP)**: Input-only Web Audio `AnalyserNode` (`audioCtx.destination` never connected), 1.5s room noise calibration, broadband breath → directional wind gusts, and 80–400 Hz hum → firefly/lily luminescence.
- **Reach In (Self-Hosted Vision)**: Local `@mediapipe/tasks-vision` WASM + `hand_landmarker.task` smoothed through a `OneEuroFilter`, rendered as a floating 3D hover ring cursor (`HandRing.tsx`) for sweeping gusts, pinching blooms, calling/petting the cat, and perching the butterfly.
- **Tabletop AR (`View on my table`)**: Feature-gated raw `gl.xr` `immersive-ar` controller with surface hit-test reticle, optional XRLightEstimate directional key light, `ShadowMaterial` contact shadows, 2-finger pinch scale/rotation, and low-density 30 cm slice diorama (`ArDiorama.tsx`).
- **Optional Sound**: Toggle Sound on for locally synthesized breeze, birds, cat purrs, and meows. Sound pauses when the tab is hidden.
- **Desktop & Mobile Exploration**: Full 360° camera orbit, `WASD`/Arrow keys, `Q`/`E` elevation, double-click glide, plus a touch-native virtual roaming joystick (`MobileJoystick.tsx`) on mobile viewports.

---

## Controls

| Action | Desktop | Mobile / Sensor |
| :--- | :--- | :--- |
| **Orbit / Look** | Left-click + Drag | 1-finger Drag |
| **Walk / Roam** | `W A S D` or Arrow Keys · `Q`/`E` height · Double-click grass | On-screen Left Thumb Joystick · Double-tap grass |
| **Zoom / Reset** | Scroll Wheel / `Z` / `X` · `R` or `Home` | Pinch · `Home` button |
| **Gust Wind** | Swipe across grass or **Breeze** | Swipe grass · **Blow wind** (Mic) · Hand wave (**Reach in**) |
| **Bloom / Care** | Click lily buds, props, toys, or `Plant` / `Lanterns` tools | Tap buds/objects · Pinch in **Reach in** |
| **Times & Camera** | `Morning` · `Afternoon` · `Evening` · `Night` · `Photo` · `Save` | Same responsive bottom dock + AR (`View on my table`) |
| **Perf Metrics** | Press `` ` `` or `F3` (`FPS`, draw calls, tris, tier, backend) | — |

---

## Local Development

```bash
npm install
npm run dev       # http://127.0.0.1:5174
npm run build     # tsc --noEmit && vite build
```

### Testing URLs & Hardware AR
- **Renderer testing**: `?renderer=webgpu` (automatic fallback to WebGL2 if unavailable) or `?renderer=webgl`
- **Tabletop AR on Android Chrome** (requires HTTPS):
  1. Run `npm run dev:https` (`vite --mode https --host --port 5174 --strictPort`).
  2. Open `https://<your-local-ip>:5174` on an ARCore Android device and accept the local certificate.
  3. Tap **View on my table**, scan a well-lit flat surface, and tap to anchor the miniature garden.

*Custom shaders and interaction logic live in `src/garden3d/`, `src/features/`, and `src/components/`. The scene uses CC0 Poly Haven assets and self-hosted Apache-2.0 MediaPipe artifacts.*
