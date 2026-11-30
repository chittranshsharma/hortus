import React, { useEffect, useRef } from 'react';

interface CreditsDialogProps {
  onClose: () => void;
}

export const CreditsDialog: React.FC<CreditsDialogProps> = ({ onClose }) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="credits-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Garden credits and licenses"
      onClick={onClose}
    >
      <div className="credits-card" onClick={(e) => e.stopPropagation()}>
        <button
          ref={closeBtnRef}
          className="credits-close"
          onClick={onClose}
          aria-label="Close credits"
        >
          ✕
        </button>
        <h2>Credits &amp; Licenses</h2>
        <ul className="credits-list">
          <li>
            <strong>Morpho butterfly wing texture</strong> — Photograph by Gregory Phillips;
            transparent version by Lycaon (
            <a
              href="https://commons.wikimedia.org/wiki/File:Morpho_menelaus.png"
              target="_blank"
              rel="noreferrer"
            >
              Wikimedia Commons
            </a>
            , CC BY-SA 3.0).
          </li>
          <li>
            <strong>Reference &amp; fallback image</strong> (<code>public/media/garden.png</code>) —
            AI-generated for this project with OpenAI image generation (synthetic, not a real
            photograph). Lily petal albedo, normal, and roughness maps are derived from it.
          </li>
          <li>
            <strong>Poly Haven HDRI &amp; Textures (CC0 1.0)</strong> —{' '}
            <a href="https://polyhaven.com/a/garden_nook" target="_blank" rel="noreferrer">
              Garden Nook
            </a>{' '}
            (Dimitrios Savva &amp; Jarod Guest),{' '}
            <a href="https://polyhaven.com/a/leafy_grass" target="_blank" rel="noreferrer">
              Leafy Grass
            </a>{' '}
            (Charlotte Baglioni),{' '}
            <a href="https://polyhaven.com/a/brown_mud_leaves_01" target="_blank" rel="noreferrer">
              Brown Mud Leaves
            </a>{' '}
            &amp;{' '}
            <a href="https://polyhaven.com/a/forrest_ground_01" target="_blank" rel="noreferrer">
              Forest Ground
            </a>{' '}
            (Rob Tuytel),{' '}
            <a href="https://polyhaven.com/a/mossy_stone_wall" target="_blank" rel="noreferrer">
              Mossy Stone Wall
            </a>{' '}
            (Amal Kumar),{' '}
            <a href="https://polyhaven.com/a/rustic_stone_wall" target="_blank" rel="noreferrer">
              Rustic Stone Wall
            </a>{' '}
            (Dimitrios Savva),{' '}
            <a href="https://polyhaven.com/a/sandy_gravel_02" target="_blank" rel="noreferrer">
              Sandy Gravel 02
            </a>{' '}
            (Dario Barresi),{' '}
            <a href="https://polyhaven.com/a/roof_tiles_14" target="_blank" rel="noreferrer">
              Roof Tiles 14
            </a>{' '}
            (Rob Tuytel).
          </li>
          <li>
            <strong>Poly Haven 3D Models (CC0 1.0)</strong> —{' '}
            <a href="https://polyhaven.com/a/tree_small_02" target="_blank" rel="noreferrer">
              Tree Small 02 textures
            </a>
            , Shrub 03, Shrub Sorrel 01, Grass Bermuda 01, Grass Medium 02 (Rico Cilliers); Fern 02,
            Celandine 01 (Rob Tuytel &amp; Rico Cilliers); Periwinkle Plant (Amal Kumar); Painted
            Wooden Bench (Kirill Sannikov); Watering Can Metal 01 (Charles Nderitu); Flower
            Empodium (Jenelle van Heerden &amp; Rico Cilliers).
          </li>
          <li>
            <strong>Garden Cat &amp; Toys</strong> — Articulated procedural cottage tabby cat,
            yarn ball, and feather wand crafted for this project with canvas fur textures and a
            fresnel rim shader. Optional animated replacement GLBs:{' '}
            <a
              href="https://sketchfab.com/models/2e3030b71a6d4b219fdc7304f8e58013"
              target="_blank"
              rel="noreferrer"
            >
              Stripe the Cat
            </a>{' '}
            or{' '}
            <a
              href="https://sketchfab.com/models/aec25699660043a29595f9572149d1e8"
              target="_blank"
              rel="noreferrer"
            >
              An Animated Cat
            </a>{' '}
            on Sketchfab under CC Attribution (see <code>CREDITS.md</code>).
          </li>
          <li>
            <strong>Typography</strong> — Cormorant Garamond &amp; DM Sans (Google Fonts).
          </li>
        </ul>
      </div>
    </div>
  );
};

export default CreditsDialog;
