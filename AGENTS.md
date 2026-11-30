# The Lily Hour (lily-garden)

## Scope
This is a standalone personal garden website. Work only inside this folder. Never modify the sibling pet website. All code and copy must be English.

## Product direction
A quiet, realistic garden with white lilies, grass moving in a breeze, and the feeling of late afternoon. Prioritize real licensed footage, restrained typography, natural greens and warm light. Do not add games, pets, confetti, dashboards, or unrelated features.

## Stack
React, TypeScript, Vite, plain CSS. For the 3D garden: three.js with @react-three/fiber, @react-three/drei, and @react-three/postprocessing. Custom GLSL via onBeforeCompile or ShaderMaterial. No backend or database. All assets are procedural or locally stored; no CDN assets at runtime.

## Development
Run `npm install`, `npm run dev`, and `npm run build`. The development server uses localhost:5174 with strict port selection. Keep it running when the user asks for a live preview. Do not deploy or create a remote repository as part of local preview work.

## Media and quality
Record creator, source and license in CREDITS.md. Never claim stock media was authored by the project owner. Do not claim audio was auditioned without actual listening. Keep the selected audio provisional until checked. Audio must start only through an explicit user action. Provide pause controls, visible keyboard focus, readable text and reduced-motion support. Keep a poster visible on loading or playback failure. Pause media while the tab is hidden.

## Validation
Type-check and production-build after substantive changes. Inspect desktop and mobile layout and exercise scene switching and pause controls. Document remaining composition, audio and device-testing limits honestly. Avoid presenting an initial footage prototype as a finished seamless composite.
