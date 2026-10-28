import * as T from 'three';
import { material } from './models';

const textures = new Map<string, T.DataTexture>();

/** Small, deterministic aggregate/ripple textures, generated locally once. */
export function terrainMaterial(kind: string, color: string) {
  const style = styleFor(kind);
  if (!textures.has(style)) {
    const size = 128,
      data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const hash = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        const noise = hash - Math.floor(hash);
        const ripple =
          style === 'sand' ? Math.sin(y * 0.34 + Math.sin((x * Math.PI * 2) / size) * 1.4) * 8 : 0;
        const value = Math.min(
          255,
          Math.round(style === 'asphalt' ? 195 + noise * 58 : 224 + noise * 26 + ripple),
        );
        const offset = (y * size + x) * 4;
        data[offset] = data[offset + 1] = data[offset + 2] = value;
        data[offset + 3] = 255;
      }
    const texture = new T.DataTexture(data, size, size);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.colorSpace = T.SRGBColorSpace;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    textures.set(style, texture);
  }
  const result = material(color).clone();
  result.map = textures.get(style)!;
  result.roughness = 0.96;
  result.normalMap = detailNormal(style);
  result.normalScale = new T.Vector2(0.32, 0.32);
  return result;
}

function styleFor(kind: string) {
  return kind === 'road'
    ? 'asphalt'
    : kind === 'sand' || kind === 'beach' || kind === 'seabed'
      ? 'sand'
      : kind === 'land'
        ? 'grass'
        : 'gravel';
}

/**
 * Tileable tangent-space normal map derived from a smooth periodic height field via finite
 * differences. It encodes a normal in RGB and therefore stays NoColorSpace (linear), unlike
 * the sRGB colour map. Adds fine surface relief so large flat ground planes stop reading as
 * flat plastic.
 */
export function detailNormal(style: string): T.DataTexture {
  const key = `n:${style}`;
  const cached = textures.get(key);
  if (cached) return cached;
  const size = 128,
    data = new Uint8Array(size * size * 4),
    heights = new Float32Array(size * size);
  const f = style === 'asphalt' ? 4 : style === 'gravel' ? 3 : 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2,
        v = (y / size) * Math.PI * 2;
      heights[y * size + x] =
        Math.sin(u * f) * Math.cos(v * f) * 0.5 +
        Math.sin(u * f * 2 + v * 1.7) * 0.3 +
        Math.sin(v * f * 3) * 0.2;
    }
  const strength = style === 'asphalt' ? 1.4 : 1.0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size,
        xp = (x + 1) % size,
        ym = (y - 1 + size) % size,
        yp = (y + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      let nx = -dx,
        ny = -dy,
        nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const o = (y * size + x) * 4;
      data[o] = Math.round((nx * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  const texture = new T.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  textures.set(key, texture);
  return texture;
}
