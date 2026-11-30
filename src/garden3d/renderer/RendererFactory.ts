import * as THREE from 'three';
import type { RendererBackend } from '../types';

export type RequestedRendererMode = 'auto' | 'webgpu' | 'webgl';

export type TslShaderLibrary = typeof import('../webgpu/TslShaders');

let loadedTslLibrary: TslShaderLibrary | null = null;
let activeBackend: RendererBackend = 'webgl2';

export function getLoadedTslLibrary(): TslShaderLibrary | null {
  return loadedTslLibrary;
}

export function getActiveRendererBackend(): RendererBackend {
  return activeBackend;
}

export function isWebGpuRenderer(gl: unknown): boolean {
  return Boolean(
    gl &&
      typeof gl === 'object' &&
      (gl as { isWebGPURenderer?: boolean }).isWebGPURenderer
  );
}

export function getRequestedRendererMode(): RequestedRendererMode {
  if (typeof window === 'undefined') return 'auto';
  const param = new URLSearchParams(window.location.search).get('renderer')?.toLowerCase();
  if (param === 'webgpu') return 'webgpu';
  if (param === 'webgl' || param === 'webgl2') return 'webgl';
  return 'auto';
}

async function probeWebGpuHardware(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      gpu?: {
        requestAdapter: () => Promise<{ requestDevice: () => Promise<unknown> } | null>;
      };
    };
    if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return false;
    const device = await adapter.requestDevice();
    return Boolean(device);
  } catch {
    return false;
  }
}

export interface CreateGardenRendererOptions {
  canvas: HTMLCanvasElement;
  alpha?: boolean;
  antialias: boolean;
  shadowType: THREE.ShadowMapType;
  forceWebgl?: boolean;
  onBackendResolved: (backend: RendererBackend) => void;
  onWebGpuDeviceLost?: () => void;
}

function createWebGlFallback(
  canvas: HTMLCanvasElement,
  alpha: boolean,
  antialias: boolean,
  shadowType: THREE.ShadowMapType,
  onBackendResolved: (backend: RendererBackend) => void
): THREE.WebGLRenderer {
  activeBackend = 'webgl2';
  onBackendResolved('webgl2');
  const gl = new THREE.WebGLRenderer({
    canvas,
    alpha,
    antialias,
    powerPreference: 'high-performance',
  });
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = shadowType;
  gl.toneMapping = THREE.AgXToneMapping;
  gl.toneMappingExposure = 0.88;
  gl.outputColorSpace = THREE.SRGBColorSpace;
  return gl;
}

/**
 * Resolves the rendering backend safely:
 * - Default ('auto') stays on verified WebGL2 until WebGPU + TSL shows full device parity.
 * - '?renderer=webgpu' probes adapter/device, preloads the lazy TSL library, and awaits WebGPURenderer.init(),
 *   falling back silently to WebGL2 on any unsupported hardware, init failure, or device loss.
 */
export async function createGardenRenderer({
  canvas,
  alpha = false,
  antialias,
  shadowType,
  forceWebgl = false,
  onBackendResolved,
  onWebGpuDeviceLost,
}: CreateGardenRendererOptions): Promise<THREE.WebGLRenderer> {
  const requested = forceWebgl ? 'webgl' : getRequestedRendererMode();

  if (requested === 'webgpu') {
    const supported = await probeWebGpuHardware();
    if (supported) {
      try {
        const [{ WebGPURenderer }, tslLib] = await Promise.all([
          import('three/webgpu'),
          import('../webgpu/TslShaders'),
        ]);
        const gpuRenderer = new WebGPURenderer({
          canvas,
          alpha,
          antialias,
        });
        gpuRenderer.toneMapping = THREE.AgXToneMapping;
        gpuRenderer.toneMappingExposure = 0.88;
        gpuRenderer.shadowMap.enabled = true;
        gpuRenderer.shadowMap.type = shadowType;

        await gpuRenderer.init();

        // Compatibility bridge so shared Three helpers reading gl.capabilities continue seamlessly
        const bridged = gpuRenderer as unknown as {
          capabilities?: { getMaxAnisotropy: () => number };
          getMaxAnisotropy: () => number;
          onDeviceLost: () => void;
        };
        if (!bridged.capabilities) {
          bridged.capabilities = {
            getMaxAnisotropy: () => gpuRenderer.getMaxAnisotropy(),
          };
        }
        gpuRenderer.onDeviceLost = () => {
          onWebGpuDeviceLost?.();
        };

        loadedTslLibrary = tslLib;
        activeBackend = 'webgpu';
        onBackendResolved('webgpu');
        return gpuRenderer as unknown as THREE.WebGLRenderer;
      } catch {
        // Silent automatic fallback to WebGL2 below
      }
    }
  }

  return createWebGlFallback(canvas, alpha, antialias, shadowType, onBackendResolved);
}
