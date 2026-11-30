# The Lily Hour

A quiet, interactive 3D English cottage garden built with React, TypeScript, Vite, Three.js (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`), and custom GLSL wind & lighting shaders.

## Features
- **Four Times of Day**: Smooth ~2-second transitions between **Morning** (`7:00 AM` cool dewy breeze), **Afternoon** (`4:00 PM` warm golden sun, default), **Evening** (`7:30 PM` amber sunset and fireflies), and **Night** (`11:00 PM` moonlit garden, starry dome, glowing moon, fireflies, and warm cottage window).
- **Repeatable White Lilies**: Tap or click any lily bud or bloom to smoothly toggle open <-> closed at any stage; hold to focus the camera closely.
- **Cursor-Following Blue Morpho & Wildlife**: Guide the morpho butterfly across the meadow (resting on open lilies when the pointer settles), spot the honeybee, ladybug, robin, dragonfly, and wall snail.
- **Interactive Cottage Cat & Toys**: Pet the articulated tabby cat, toss or flick the yarn **Ball**, wave the **Feather** wand to make her stalk and pounce, or click open grass to call her closer.
- **Developer Overlay**: Press `` ` `` or `F3` to toggle real-time FPS, frame time, draw calls, triangles, and adaptive quality tier.

## Development
Run `npm install`, then `npm run dev`. The local preview serves strictly on `http://127.0.0.1:5174`. Run `npm run build` for TypeScript checking (`tsc --noEmit`) and the production Vite bundle.

Edit `MESSAGE` or `SITE_NAME` in [`src/config.ts`](src/config.ts) (re-exported via [`src/garden3d/message.ts`](src/garden3d/message.ts)) to personalize the folded garden note and branding. Media provenance and licenses are documented in [`CREDITS.md`](CREDITS.md).
