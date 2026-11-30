# Hortus Regression Checklist

Verify every item below after each implementation stage (`npm run build` clean, 0 console/page errors, 0 failed network requests):

## Existing Features & Behavior
- [ ] **Time-of-day toggle**: Morning (`7:00 AM`), Afternoon (`4:00 PM`, default), Evening (`7:30 PM`), Night (`11:00 PM`) switch smoothly (~2s interpolation) and update header clock label & atmospheric lighting (sky/fog/HDRI intensity/sun angle/moon/stars/cottage window).
- [ ] **Repeatable lilies**: Clicking/tapping any hero (or planted) lily bud/bloom smoothly toggles open <-> closed indefinitely; clicking mid-animation reverses cleanly without snapping; 140ms debounce + hold-to-focus suppression works.
- [ ] **Hold-to-focus**: Holding a lily focuses the camera close and releases smoothly without triggering accidental bloom toggle.
- [ ] **Cursor-following butterfly**: Blue morpho follows pointer smoothly with orbital flutter, banking, and velocity-scaled wings; lands on an open lily after idle and lifts off on move; stays inside garden bounds above terrain.
- [ ] **Interactive cat & toys**: Cottage cat wanders across trimmed cat clearing without sticking or hiding in tall grass; clicks trigger purr + slow-blink; responds to yarn Ball toss/drag/flick, Feather wand crouch/stalk/pounce, ground call treats, butterfly/bee watching, gust startle, and night warmth sleep.
- [ ] **Wildlife & Weather**: Honeybee, ladybug, robin, dragonfly, wall snail, pollen motes, canopy drifters, Evening/Night fireflies, Watering can shower + wet soil sheen, and gentle Rain toggle all work cleanly.
- [ ] **Wind & Interactions**: Drag-to-gust wind swipe, Breeze button, and tap-ground circular wind rings work smoothly via fixed-size ring buffers (`uWindField`, `uWindRings`).
- [ ] **Free-roam camera**: Left-drag 360° orbit, Right-drag/Shift-drag pan, WASD/Arrows walking around the expanded 360° garden, Wheel/Pinch zoom, Double-click glide-to, and `R` reset view work cleanly.
- [ ] **Folded note**: Unlocks after blooming / exploring; uses editable `MESSAGE` constant in `src/config.ts`; opens/closes via click & Escape.
- [ ] **Controls & Accessibility**: Pause/Resume freezes motion; `visibilitychange` pauses when tab hidden; `prefers-reduced-motion` skips/slows motion; visible `:focus-visible` keyboard outlines; mobile responsive layout with no overflow; Photo mode & PNG Save work.
- [ ] **Fallbacks & Tools**: Loading curtain hides when scene is ready; WebGL-failure fallback renders static `garden.png`; Dev stats overlay toggles via `` ` `` or `F3` showing FPS, ms, calls, tris, quality tier, and active renderer.
- [ ] **Branding & Privacy**: Project name is **Hortus** (`title`, wordmark, loading screen, favicon); zero `"Lilies at four"` or `"The Lily Hour"` copy; zero Credits buttons, footers, or dialogs in the live UI.

## Performance & Glitch-Prevention Invariants
- [ ] Zero React `setState` inside `pointermove`, `useFrame`, or scroll handlers.
- [ ] Zero per-frame object allocations (`new THREE.Vector3`, `new THREE.Color`, etc.) inside `useFrame`, raycasts, or creature/particle loops.
- [ ] Raycasting only against simplified single ground plane (plus explicit low-poly click targets), throttled during move.
- [ ] Fixed-size GPU buffers (`InstancedMesh` counts resized without reallocation) and `customProgramCacheKey` set on all custom `onBeforeCompile` shaders.
- [ ] Adaptive quality hysteresis (5s cooldown) and full geometry/material/texture/listener disposal on unmount.
- [ ] No audio playback of any kind (`audioCtx.destination` never connected).
