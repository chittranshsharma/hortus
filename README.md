# Hortus

A quiet, interactive 3D English cottage garden built with React, TypeScript, Vite, Three.js (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`), and custom shaders.

## Controls & Exploring
- **Roam & Look**: Drag to orbit 360°, `WASD` or Arrow keys to walk around the garden (including through the stone wall archway into the back orchard meadow), `Q`/`E` to adjust height, Scroll or `Z`/`X` to zoom, double-click open grass to glide there, and `R` to return to the centerpiece view.
- **Four Times of Day**: Switch smoothly between **Morning** (`7:00 AM`), **Afternoon** (`4:00 PM`), **Evening** (`7:30 PM`), and **Night** (`11:00 PM`).
- **Lilies & Cottage Cat**: Tap any lily bud or bloom to open/close it cleanly; pet the cat in her trimmed sunlit clearing, toss the yarn **Ball**, wave the **Feather** wand, or click open lawn to call her.
- **Developer Overlay**: Press `` ` `` or `F3` to toggle real-time FPS, frame time, draw calls, triangles, quality tier, and active renderer.

## Development
Run `npm install`, then `npm run dev`. The local preview serves strictly on `http://127.0.0.1:5174`. Run `npm run build` for TypeScript checking (`tsc --noEmit`) and the production Vite bundle.

### Tabletop AR Testing (Android Chrome)
WebXR `immersive-ar` requires a secure HTTPS context over LAN.
1. Run `npm run dev:https` (`vite --mode https --host --port 5174 --strictPort`).
2. Open the printed LAN URL (`https://<your-local-ip>:5174`) in Chrome on an ARCore-supported Android device and accept the local development certificate.
3. Tap **View on my table**, scan a well-lit surface until the ring appears, and tap to place the 30 cm miniature garden. Pinch to scale/rotate or tap elsewhere on the table to move it.

Edit `MESSAGE` or `SITE_NAME` in [`src/config.ts`](src/config.ts) to personalize the folded note and title.
