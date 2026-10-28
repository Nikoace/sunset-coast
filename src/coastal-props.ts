import * as T from 'three';
import { box, material } from './models';

const cream = '#eee2c7',
  timber = '#ad8b62',
  dark = '#36585c';
const labels = new Map<string, T.CanvasTexture>();
const canopyMaterial = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.95,
  flatShading: true,
});
export interface PropCollider {
  position: T.Vector3;
  size: T.Vector3;
}
function solid(root: T.Group, position: T.Vector3, size: T.Vector3) {
  const list = (root.userData.colliders ??= []) as PropCollider[];
  list.push({ position, size });
}
function pole(radius: number, height: number, color: string, x = 0, y = height / 2, z = 0) {
  const mesh = new T.Mesh(
    new T.CylinderGeometry(radius * 0.85, radius, height, 8),
    material(color),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function label(title: string, subtitle: string, width: number, color = dark) {
  const key = `${title}:${subtitle}:${color}`;
  if (!labels.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#e7d6ac';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4e9ce';
    ctx.font = '500 48px sans-serif';
    ctx.fillText(title, 256, 72);
    ctx.font = '21px sans-serif';
    ctx.fillText(subtitle, 256, 120);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    labels.set(key, texture);
  }
  return new T.Mesh(
    new T.PlaneGeometry(width, (width * 160) / 512),
    new T.MeshBasicMaterial({ map: labels.get(key), side: T.DoubleSide }),
  );
}

export function surfboard(color = '#6faaa0', length = 2.4) {
  const root = new T.Group();
  root.name = 'Striped surfboard';
  const body = new T.Mesh(new T.SphereGeometry(1, 12, 8), material(color, 0.42));
  body.scale.set(length * 0.16, length * 0.5, 0.075);
  body.position.y = length * 0.5;
  root.add(body);
  root.add(box(0.035, length * 0.83, 0.012, cream, 0, length * 0.5, 0.077));
  return root;
}

export function beachUmbrella(color = '#c98169') {
  const root = new T.Group();
  root.name = 'Striped beach umbrella';
  root.add(pole(0.045, 2.75, timber));
  const positions: number[] = [],
    colors: number[] = [];
  for (let panel = 0; panel < 10; panel++) {
    const tint = new T.Color(panel % 2 ? cream : color);
    const point = (radius: number, angle: number, height: number) => [
      Math.cos(angle) * radius,
      height,
      Math.sin(angle) * radius,
    ];
    const a = (panel * Math.PI * 2) / 10,
      b = ((panel + 1) * Math.PI * 2) / 10,
      mid = (a + b) / 2;
    const triangles = [
      [[0, 2.9, 0], point(1.12, a, 2.6), point(1.12, b, 2.6)],
      [point(1.12, a, 2.6), point(1.85, a, 2.18), point(1.85, mid, 2.08)],
      [point(1.12, a, 2.6), point(1.85, mid, 2.08), point(1.12, b, 2.6)],
      [point(1.12, b, 2.6), point(1.85, mid, 2.08), point(1.85, b, 2.18)],
    ];
    for (const triangle of triangles)
      for (const p of triangle) {
        positions.push(...p);
        tint.toArray(colors, colors.length);
      }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const canopy = new T.Mesh(geometry, canopyMaterial);
  canopy.castShadow = canopy.receiveShadow = true;
  root.add(canopy);
  solid(root, new T.Vector3(0, 1.35, 0), new T.Vector3(0.12, 2.7, 0.12));
  return root;
}
export function beachLounger(color = '#d6cda8') {
  const root = new T.Group();
  root.name = 'Beach lounger';
  for (const x of [-0.4, 0.4]) {
    root.add(box(0.06, 0.09, 1.85, cream, x, 0.35));
    for (const z of [-0.62, 0.62]) root.add(box(0.06, 0.36, 0.06, timber, x, 0.18, z));
  }
  for (let i = 0; i < 7; i++) root.add(box(0.75, 0.04, 0.12, color, 0, 0.4, -0.2 + i * 0.17));
  const back = new T.Group();
  for (let i = 0; i < 6; i++) back.add(box(0.75, 0.04, 0.11, color, 0, 0, -i * 0.14));
  back.position.set(0, 0.4, -0.4);
  back.rotation.x = 0.65;
  root.add(back);
  solid(root, new T.Vector3(0, 0.35, 0), new T.Vector3(0.9, 0.7, 1.9));
  return root;
}
export function picnicPergola() {
  const root = new T.Group();
  root.name = 'Timber overlook pergola';
  for (const x of [-3, 3])
    for (const z of [-1.65, 1.65]) {
      root.add(box(0.16, 3.25, 0.16, timber, x, 1.625, z));
      solid(root, new T.Vector3(x, 1.625, z), new T.Vector3(0.16, 3.25, 0.16));
    }
  for (const z of [-1.65, 1.65]) root.add(box(6.6, 0.22, 0.18, timber, 0, 3.25, z));
  for (let i = 0; i < 13; i++) root.add(box(0.13, 0.12, 4.1, cream, -3.3 + i * 0.55, 3.44));
  return root;
}
export function beachWayfinder() {
  const root = new T.Group();
  root.name = 'Beach access wayfinder';
  root.add(box(0.13, 2.6, 0.13, timber, 0, 1.3));
  const board = label('海滩入口  →', 'BEACH ACCESS · SLOW COAST', 2.5);
  board.position.set(0, 2.1, 0.08);
  root.add(board);
  solid(root, new T.Vector3(0, 1.3, 0), new T.Vector3(0.16, 2.6, 0.16));
  return root;
}
export function lifeguardHut() {
  const root = new T.Group();
  root.name = 'Seaside lifeguard station';
  for (const x of [-1.5, 1.5])
    for (const z of [-1.15, 1.15]) {
      root.add(box(0.15, 3.2, 0.15, cream, x, 1.6, z));
      solid(root, new T.Vector3(x, 1.6, z), new T.Vector3(0.17, 3.2, 0.17));
    }
  root.add(box(3.55, 0.14, 3.2, timber, 0, 1.8), box(2.6, 1.8, 2.1, '#91b5ac', 0, 2.77, -0.2));
  for (const z of [-1.27, 0.87]) {
    root.add(box(2.1, 0.76, 0.06, dark, 0, 2.95, z));
    root.add(box(2.25, 0.08, 0.12, cream, 0, 2.52, z), box(2.25, 0.08, 0.12, cream, 0, 3.37, z));
    for (const x of [-1.1, 0, 1.1]) root.add(box(0.06, 0.9, 0.12, cream, x, 2.95, z));
  }
  for (let i = 0; i < 10; i++) root.add(box(2.6, 0.035, 0.035, '#bbd1bc', 0, 2 + i * 0.16, 0.89));
  const roof = box(3.3, 0.17, 3.0, '#bb7864', 0, 3.85, -0.15);
  roof.rotation.x = 0.1;
  root.add(roof);
  for (const x of [-1.65, 1.65]) root.add(box(0.08, 0.08, 3.2, cream, x, 2.6));
  for (let i = 0; i < 7; i++)
    root.add(box(0.72, 0.08, 0.22, timber, 0, 0.15 + i * 0.24, 2.7 - i * 0.2));
  const sign = label('BEACH 01', 'LIFEGUARD · 慢岸', 1.9);
  sign.position.set(0, 3.58, -1.31);
  sign.rotation.y = Math.PI;
  root.add(sign);
  const ring = new T.Mesh(new T.TorusGeometry(0.36, 0.095, 6, 16), material('#d68c6b'));
  ring.position.set(1.2, 1.05, -1.5);
  root.add(ring);
  root.add(pole(0.035, 1.7, cream, 1.25, 4.65, -0.6));
  const flagGeometry = new T.BufferGeometry();
  flagGeometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([0, 0, 0, 0.8, -0.2, 0.1, 0, -0.43, 0], 3),
  );
  flagGeometry.computeVertexNormals();
  const flag = new T.Mesh(
    flagGeometry,
    new T.MeshStandardMaterial({ color: '#d88f68', side: T.DoubleSide }),
  );
  flag.position.set(1.25, 5.4, -0.6);
  root.add(flag);
  solid(root, new T.Vector3(0, 2.77, -0.2), new T.Vector3(2.6, 1.8, 2.1));
  return root;
}

function gabledRoof(width: number, depth: number, color: string) {
  const x = width / 2 + 0.45,
    z = depth / 2 + 0.5,
    h = 1.9;
  const vertices = [-x, 0, -z, x, 0, -z, x, h, 0, -x, h, 0, -x, 0, z, x, 0, z];
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex([0, 3, 2, 0, 2, 1, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5]);
  geometry.computeVertexNormals();
  geometry.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(12), 2));
  return new T.Mesh(geometry, material(color));
}
export function seasideHouse(width: number, height: number, index: number) {
  const root = new T.Group();
  root.name = 'Seafront village house';
  const wall = ['#e2d0ae', '#b2c6b4', '#d8ada0', '#a7bdc0'][index % 4];
  const accent = index % 2 ? '#638d87' : '#b67d67',
    depth = 9;
  root.add(box(width, height, depth, wall, 0, height / 2));
  root.add(box(width + 0.12, 0.3, depth + 0.12, cream, 0, 0.15));
  const roof = gabledRoof(width, depth, '#ae8068');
  roof.position.y = height;
  roof.castShadow = roof.receiveShadow = true;
  root.add(roof);
  for (const z of [-4.9, 4.9]) root.add(box(width + 1, 0.16, 0.12, cream, 0, height, z));
  for (const x of [-width * 0.28, width * 0.28]) {
    const y = height * 0.64;
    root.add(box(1.55, 1.65, 0.08, dark, x, y, 4.54));
    for (const dx of [-0.85, 0, 0.85]) root.add(box(0.075, 1.83, 0.14, cream, x + dx, y, 4.6));
    for (const dy of [-0.89, 0.89]) root.add(box(1.82, 0.075, 0.14, cream, x, y + dy, 4.6));
    for (const side of [-1, 1]) {
      root.add(box(0.48, 1.8, 0.1, accent, x + side * 1.15, y, 4.58));
      for (let slat = 0; slat < 5; slat++)
        root.add(box(0.44, 0.045, 0.14, cream, x + side * 1.15, y - 0.6 + slat * 0.3, 4.66));
    }
  }
  root.add(
    box(1.18, 2.45, 0.1, accent, 0, 1.23, 4.58),
    box(0.82, 1.1, 0.05, dark, 0, 1.55, 4.66),
    box(0.1, 0.1, 0.12, cream, 0.42, 1.15, 4.72),
  );
  for (let i = 0; i < 9; i++) {
    const strip = box(
      width * 0.095,
      0.08,
      1.85,
      i % 2 ? cream : accent,
      -width * 0.43 + i * width * 0.108,
      2.9,
      5.2,
    );
    strip.rotation.x = 0.13;
    root.add(strip);
  }
  for (const x of [-width * 0.47, width * 0.47]) {
    root.add(box(0.11, 2.85, 0.11, cream, x, 1.425, 6));
    solid(root, new T.Vector3(x, 1.425, 6), new T.Vector3(0.13, 2.85, 0.13));
    root.add(box(0.85, 0.65, 0.85, '#c49176', x * 0.85, 0.325, 5.8));
    const plant = new T.Mesh(new T.DodecahedronGeometry(0.55), material('#67855b'));
    plant.position.set(x * 0.85, 0.9, 5.8);
    plant.scale.y = 0.75;
    root.add(plant);
    for (let flower = 0; flower < 3; flower++) {
      const bloom = new T.Mesh(
        new T.DodecahedronGeometry(0.14),
        material(index % 2 ? '#c78897' : '#dfad86'),
      );
      bloom.position.set(
        x * 0.85 + Math.cos(flower * 2.1) * 0.28,
        1.13,
        5.8 + Math.sin(flower * 2.1) * 0.28,
      );
      root.add(bloom);
    }
  }
  if (index % 3 === 0) {
    const titles = [
      ['海风食堂', 'SEASIDE CAFÉ'],
      ['浪边小屋', 'SURF & SUP'],
      ['晚风旅舍', 'COASTAL GUESTHOUSE'],
    ][Math.floor(index / 3) % 3];
    const board = label(titles[0], titles[1], 3.2);
    board.position.set(0, 3.65, 4.7);
    root.add(board);
    const boardModel = surfboard(index % 2 ? '#82aaa1' : '#d5a275');
    boardModel.position.set(width * 0.35, 0.1, 5.05);
    boardModel.rotation.z = -0.16;
    root.add(boardModel);
  }
  if (height > 6.2 && index % 3 !== 0) {
    root.add(box(width * 0.72, 0.13, 1.1, timber, 0, height * 0.43, 4.95));
    root.add(box(width * 0.72, 0.08, 0.08, cream, 0, height * 0.43 + 0.9, 5.5));
    for (let i = 0; i < 10; i++)
      root.add(
        box(
          0.045,
          0.85,
          0.045,
          cream,
          -width * 0.34 + i * width * 0.068,
          height * 0.43 + 0.45,
          5.5,
        ),
      );
  }
  solid(root, new T.Vector3(0, height / 2, 0), new T.Vector3(width, height, depth));
  return root;
}
