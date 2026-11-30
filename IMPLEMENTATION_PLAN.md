# Lily Garden implementation plan

## Purpose
A personal, playable garden at four in the afternoon, centered on white lilies. The scene should reward curiosity without scores, counters, or game rules.

## Current implementation
- React, TypeScript, Vite, plain CSS, and a small 2D canvas layer. No backend or WebGL dependency.
- A single AI-generated garden image establishes coherent light and perspective. It is disclosed as synthetic in CREDITS.md.
- Canvas grass bends when the visitor swipes or presses Send a breeze. Warm light motes drift through the garden. Canvas resolution is capped at 2× device pixel ratio.
- Three lilies respond to touch or keyboard activation with a warm bloom highlight. Tending all three reveals an editable personal note; the message lives in one `MESSAGE` constant near the top of `src/main.tsx`.
- A photographic blue morpho butterfly moves between flowers, reacts to the pointer, and can be guided with its button.
- A light slider moves the scene from afternoon through golden hour to dusk. Pause and reduced-motion settings stop motion; switching away from the tab pauses rendering.
- The butterfly's CC BY-SA 3.0 credit is visible on the page, including phones.

## Remaining refinement
- The base garden is a still synthetic image. The grass layer and motes move, but the photographed lilies do not physically open or sway. A true photographic bloom animation would require a separate matched asset or frame sequence.
- The note's text should be personalized by the owner before sharing.
- Manually review on the intended phone and browser, especially flower hit areas and performance.

## Validation
Run `npm run build` for TypeScript and production bundling. Preview with `npm run dev` at http://127.0.0.1:5174. No deployment is part of this project phase.
