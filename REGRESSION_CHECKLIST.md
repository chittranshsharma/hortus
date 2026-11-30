# Hortus Regression Checklist

Status: Verified across Stages 0-8 (`tsc --noEmit && vite build` green, dev server alive at `http://127.0.0.1:5174`).

## Existing Features & Behavior
- [x] **Time-of-day toggle**: Morning (`7:00 AM`), Afternoon (`4:00 PM`, default), Evening (`7:30 PM`), Night (`11:00 PM`) switch smoothly and update clock label & atmospheric lighting.
- [x] **Repeatable lilies**: Hero & planted lily buds/blooms toggle open <-> closed indefinitely cleanly without snapping (`140ms` debounce).
- [x] **Hold-to-focus**: Holding a lily focuses the camera close and releases smoothly.
- [x] **Cursor-following butterfly**: Blue morpho (procedural wing texture) follows pointer/hand smoothly, perches gently on open lilies or a steady index fingertip.
- [x] **Interactive cat & toys**: Cottage cat wanders across trimmed cat clearing (`getCatClearingWeight`), purrs + blinks on tap/hand-pet, chases yarn Ball & Feather wand, responds to ground treats & gusts, and curls beside warm lit lanterns at Night.
- [x] **Wildlife & Weather**: Honeybee, ladybug, robin, dragonfly, wall snail, pollen motes, canopy drifters, Evening/Night fireflies (flocking to lit lanterns), Watering shower + wet soil sheen, and gentle Rain toggle.
- [x] **Wind & Interactions**: Drag-to-gust wind swipe, Breeze button, and tap-ground ripple rings via fixed-size ring buffers (`uWindField`, `uWindRings`).
- [x] **Free-roam camera**: 360° orbit, Right-drag/Shift-drag pan, WASD/Arrows walking through the stone archway & back orchard meadow, Wheel/Pinch zoom, Double-click glide-to, and `R` reset view.
- [x] **Folded note**: Unlocks after blooming / exploring; uses editable `MESSAGE` constant in `src/config.ts`.
- [x] **Controls & Accessibility**: Pause/Resume freezes motion; `visibilitychange` pauses when tab hidden; `prefers-reduced-motion` slows/skips motion; `:focus-visible` outlines; responsive mobile layout (`390x844` verified with zero horizontal overflow); Photo mode & PNG Save work.
- [x] **Fallbacks & Tools**: Loading curtain hides when scene is ready; WebGL-failure fallback renders static `garden.png`; Dev stats overlay toggles via `` ` `` or `F3` showing FPS, ms, calls, tris, quality tier, and active renderer.
- [x] **Branding & Privacy**: Project name is **Hortus** (`title`, wordmark, loading screen, favicon); zero `"Lilies at four"`, `"The Lily Hour"`, `"Credits"`, or `"for fun only"` copy in live UI.

## Stages 1-8 Features
- [x] **Stage 1 (Cinematic Intro)**: 8.5s macro petal intro with rack-focus DOF, zero-snap Skip/Escape pullout, and Replay intro.
- [x] **Stage 2 (Plant Lilies)**: Instanced planted lilies (3 varieties, 6/7 tepals), fertile soil glow, soil puff, per-tier cap, two-tap Confirm clear, `localStorage` persistence.
- [x] **Stage 3 (Knockable Props)**: Terracotta rosemary pot, metal watering can, cedar bucket with spring wobble, tip threshold, spills, cat bat/sniff, Set upright button.
- [x] **Stage 4 (Lanterns)**: Instanced placed brass lanterns, 2 wind-swaying hanging lanterns, strictly pooled 2-3 `PointLight`s, dusk/night flame flicker, firefly flocking, night cat attraction, `localStorage` persistence.
- [x] **Stage 5 (Mic Breath & Hum Wind)**: Lazy-loaded input-only `AnalyserNode` (`audioCtx.destination` never connected), 1.5s room noise calibration, broadband breath gusts + 80-400Hz hum glow, `"Processed on this device. Never recorded."`, permission fallback.
- [x] **Stage 6 (Hand Tracking)**: Self-hosted `@mediapipe/tasks-vision` WASM + `hand_landmarker.task`, One-Euro filter, mirrored glow ring cursor, GPU->CPU fallback, 30fps cap, pinch/sweep/perch/pet/call gestures, optional preview, full camera cleanup.
- [x] **Stage 7 (WebXR AR)**: Feature-gated `"View on my table"` button (hidden on unsupported browsers), hit-test reticle + 30cm tabletop diorama + `ShadowMaterial` + light estimation + pinch scale/turn + `dev:https` LAN server.
- [x] **Stage 8 (WebGPU & TSL)**: `RendererFactory` with `?renderer=webgpu` / `?renderer=webgl`, lazy `three/webgpu` + `three/tsl` shader library + `RenderPipeline` post-processing, silent WebGL2 fallback on unavailable GPU / device loss.
