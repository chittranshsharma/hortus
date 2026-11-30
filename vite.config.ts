import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** Include the current scene's local assets and each GLTF's companion files. */
function gardenAssets(): Plugin {
  return {
    name: 'garden-assets',
    apply: 'build',
    generateBundle() {
      const selected = new Set<string>();
      const include = (path: string): void => {
        if (statSync(path).isDirectory()) {
          for (const entry of readdirSync(path)) include(join(path, entry));
        } else selected.add(path);
      };
      const scan = (directory: string): void => {
        for (const entry of readdirSync(directory)) {
          const path = join(directory, entry);
          if (statSync(path).isDirectory()) scan(path);
          else if (/\.tsx?$/.test(entry) && !['garden.ts', 'GardenCanvas.tsx'].includes(entry)) {
            const source = readFileSync(path, 'utf8');
            for (const match of source.matchAll(/['"](\/(?:assets|media)\/[^'"`]+)['"]/g)) {
              const asset = join('public', match[1]);
              include(asset.endsWith('.gltf') ? dirname(asset) : asset);
            }
          }
        }
      };
      scan('src');
      include('public/mediapipe');
      for (const path of selected) {
        this.emitFile({ type: 'asset', fileName: relative('public', path).replaceAll('\\', '/'), source: readFileSync(path) });
      }
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  publicDir: command === 'build' ? false : 'public',
  plugins: [gardenAssets(), ...(mode === 'https' ? [basicSsl()] : [])],
}));
