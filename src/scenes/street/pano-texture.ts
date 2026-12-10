// Panorama textures. Images are decoded off the main thread with createImageBitmap (and downscaled there
// when larger than the GPU allows), so switching pictures doesn't stall XR frames while JPEGs decode.
import * as THREE from 'three';

/**
 * @param size the picture's pixel size when known from its metadata: oversized pictures are then decoded
 *   straight to the target size, instead of fully first (a 13888×6944 JPEG is ~385 MB decoded).
 */
export async function loadPanoTexture(
  url: string,
  maxWidth: number,
  { signal, size, onProgress }: { signal?: AbortSignal; size?: [number, number]; onProgress?: (p: LoadProgress) => void } = {},
): Promise<THREE.Texture> {
  const blob = await fetchWithProgress(url, signal, onProgress);
  onProgress?.({ phase: 'decoding', loaded: blob.size, total: blob.size });
  const fit = (w: number, h: number): ImageBitmapOptions => ({
    imageOrientation: 'flipY',
    resizeWidth: maxWidth,
    resizeHeight: Math.round((h * maxWidth) / w),
    resizeQuality: 'high',
  });
  let bmp: ImageBitmap;
  if (size && size[0] > maxWidth) bmp = await createImageBitmap(blob, fit(size[0], size[1]));
  else {
    bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
    if (bmp.width > maxWidth) {
      // metadata was missing or wrong: scale the decoded picture down
      const { imageOrientation: _flipped, ...opts } = fit(bmp.width, bmp.height); // already flipped once
      const scaled = await createImageBitmap(bmp, opts);
      bmp.close();
      bmp = scaled;
    }
  }
  const tex = new THREE.Texture(bmp);
  tex.flipY = false; // already flipped while decoding (ImageBitmaps ignore flipY)
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; // seen from the inside at ~1 texel per pixel; saves a third of the memory
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface LoadProgress {
  phase: 'downloading' | 'decoding';
  loaded: number;
  /** Bytes expected (Content-Length), 0 when the server didn't say. */
  total: number;
}

/** Download a file, reporting bytes as they arrive (so a slow 18 MB picture visibly makes progress). */
async function fetchWithProgress(url: string, signal?: AbortSignal, onProgress?: (p: LoadProgress) => void): Promise<Blob> {
  const r = await fetch(url, { mode: 'cors', signal });
  if (!r.ok) throw new Error(`image ${r.status}`);
  if (!onProgress || !r.body) return r.blob();
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  onProgress({ phase: 'downloading', loaded, total });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress({ phase: 'downloading', loaded, total });
  }
  return new Blob(chunks, { type: r.headers.get('content-type') ?? 'image/jpeg' });
}

/** "3.2 of 18.5 MB (17%)", or "3.2 MB" when the size is unknown. */
export function formatProgress(p: LoadProgress): string {
  const mb = (n: number) => (n / 1e6).toFixed(1);
  if (!p.total) return `${mb(p.loaded)} MB`;
  return `${mb(p.loaded)} of ${mb(p.total)} MB (${Math.min(100, Math.round((100 * p.loaded) / p.total))}%)`;
}

export function disposeTexture(t: THREE.Texture | null | undefined): void {
  if (!t) return;
  const img = t.image as ImageBitmap | undefined;
  t.dispose();
  img?.close?.();
}
