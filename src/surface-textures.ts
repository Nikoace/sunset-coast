import * as T from 'three';
import { material } from './models';

const textures = new Map<string, T.DataTexture>();
/** Small, deterministic aggregate/ripple textures, generated locally once. */
export function terrainMaterial(kind: string, color: string) {
  const style =
    kind === 'road'
      ? 'asphalt'
      : kind === 'sand' || kind === 'beach' || kind === 'seabed'
        ? 'sand'
        : kind === 'land'
          ? 'grass'
          : 'gravel';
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
  return result;
}
