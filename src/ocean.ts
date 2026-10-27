import * as T from 'three';
import { CONFIG, type Quality } from './config';
import { Road } from './road';

/** Dense shore rings, sparse horizon rings: geometry follows the existing coastline. */
export function oceanGeometry(road: Road, segments: number, rings: readonly number[]) {
  const positions: number[] = [],
    uvs: number[] = [],
    shores: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const sample = road.sample((road.length * i) / segments);
    for (const shore of rings) {
      const p = sample.point
        .clone()
        .addScaledVector(sample.right, CONFIG.surface.shallowsEdge + shore);
      positions.push(p.x, -p.z, 0);
      uvs.push(p.x * 0.024, p.z * 0.024);
      shores.push(shore);
    }
  }
  const width = rings.length;
  for (let i = 0; i < segments; i++)
    for (let j = 0; j < width - 1; j++) {
      const a = i * width + j,
        b = a + width;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('shoreDistance', new T.Float32BufferAttribute(shores, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 1;
  return geometry;
}

/** Periodic wave slopes avoid image downloads and seams in the normal map. */
function rippleNormals() {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  const harmonics = [
    [3, 2, 0.4],
    [7, -4, 0.22],
    [-6, 13, 0.12],
    [19, 11, 0.07],
    [-23, 29, 0.035],
  ];
  const normal = new T.Vector3();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let dx = 0,
        dy = 0;
      for (const [u, v, amplitude] of harmonics) {
        const slope =
          (Math.cos(((x * u + y * v) * Math.PI * 2) / size) * amplitude) / Math.hypot(u, v);
        dx += u * slope;
        dy += v * slope;
      }
      normal.set(-dx, -dy, 1).normalize();
      const i = (y * size + x) * 4;
      data[i] = (normal.x * 0.5 + 0.5) * 255;
      data[i + 1] = (normal.y * 0.5 + 0.5) * 255;
      data[i + 2] = (normal.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  const texture = new T.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Static dusk environment, filtered by Three's built-in PMREM cache at startup. */
function duskEnvironment() {
  const width = 256,
    height = 128,
    data = new Uint16Array(width * height * 4);
  const horizon = new T.Color('#e6b58d'),
    zenith = new T.Color('#789ba9'),
    lower = new T.Color('#667f86');
  const sun = new T.Vector3(...CONFIG.ocean.sunPosition).normalize(),
    direction = new T.Vector3(),
    color = new T.Color();
  const sunlight = new T.Color('#ffe6b2');
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const latitude = (y / (height - 1) - 0.5) * Math.PI,
        longitude = (x / width - 0.5) * Math.PI * 2;
      direction.set(
        Math.cos(latitude) * Math.cos(longitude),
        Math.sin(latitude),
        Math.cos(latitude) * Math.sin(longitude),
      );
      color
        .copy(horizon)
        .lerp(
          direction.y > 0 ? zenith : lower,
          T.MathUtils.smoothstep(Math.abs(direction.y), 0, 0.8),
        );
      const glow = Math.pow(Math.max(0, direction.dot(sun)), 120);
      color.lerp(sunlight, glow * 0.5);
      if (direction.dot(sun) > 0.9988)
        color.copy(sunlight).multiplyScalar(CONFIG.ocean.sunRadiance);
      const i = (y * width + x) * 4;
      data[i] = T.DataUtils.toHalfFloat(color.r);
      data[i + 1] = T.DataUtils.toHalfFloat(color.g);
      data[i + 2] = T.DataUtils.toHalfFloat(color.b);
      data[i + 3] = T.DataUtils.toHalfFloat(1);
    }
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType);
  texture.colorSpace = T.LinearSRGBColorSpace;
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const waveShader = /* glsl */ `
  uniform float oceanTime;
  uniform float waveStrength;
  attribute float shoreDistance;
  varying vec3 vOceanPosition;
  varying float vShore;
  vec3 swell(vec2 p) {
    vec2 a = normalize(vec2(.9,.35)), b = normalize(vec2(-.35,.94)), c = normalize(vec2(.6,-.8));
    float pa = dot(p,a)*.29-oceanTime*.65;
    float pb = dot(p,b)*.49-oceanTime*.82;
    float pc = dot(p,c)*.82-oceanTime*1.05;
    float h = sin(pa)*.16+sin(pb)*.085+sin(pc)*.035;
    vec2 slope = a*cos(pa)*.0464+b*cos(pb)*.04165+c*cos(pc)*.0287;
    return vec3(h,slope)*waveStrength;
  }
`;

export class Ocean {
  readonly group = new T.Group();
  private readonly time = { value: 0 };
  private readonly normals = rippleNormals();
  private readonly material = new T.MeshPhysicalMaterial({
    color: CONFIG.ocean.deepColor,
    roughness: CONFIG.ocean.roughness,
    metalness: 0,
    ior: 1.333,
    envMap: duskEnvironment(),
    envMapIntensity: CONFIG.ocean.reflectionIntensity,
    normalMap: this.normals,
    normalScale: new T.Vector2().setScalar(CONFIG.ocean.normalScale),
    fog: false,
  });
  private readonly standard: T.Mesh;
  private readonly eco: T.Mesh;
  constructor(
    road: Road,
    private camera: T.Camera,
    registerShadows: (root: T.Object3D) => void,
  ) {
    const rings = [
      -12, -8, -4, 0, 3, 6, 10, 16, 24, 36, 52, 72, 96, 128, 180, 260, 380, 560, 850, 1300, 2000,
      3300, 5200, 8000,
    ];
    this.standard = new T.Mesh(
      oceanGeometry(road, CONFIG.ocean.standardSegments, rings),
      this.material,
    );
    this.eco = new T.Mesh(
      oceanGeometry(
        road,
        CONFIG.ocean.ecoSegments,
        rings.filter((_, i) => i < 10 || i % 2 === 1),
      ),
      this.material,
    );
    for (const mesh of [this.standard, this.eco]) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = CONFIG.surface.sea;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.name = 'Coastal water';
    this.quality('standard');
    registerShadows(this.group);
    // Compose after CSM so water deformation and physical lighting retain cascaded shadows.
    const shadows = this.material.onBeforeCompile;
    this.material.onBeforeCompile = (shader, renderer) => {
      shadows.call(this.material, shader, renderer);
      shader.uniforms.oceanTime = this.time;
      shader.uniforms.waveStrength = { value: CONFIG.ocean.waveStrength };
      shader.uniforms.shallowColor = { value: new T.Color(CONFIG.ocean.shallowColor) };
      shader.vertexShader = waveShader + shader.vertexShader;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `
        vec3 wave = swell(vec2(position.x,-position.y));
        float detail = 1.-smoothstep(180.,700.,distance(cameraPosition.xz,vec2(position.x,-position.y)));
        vec3 objectNormal = normalize(vec3(-wave.y*detail,wave.z*detail,1.));
      `,
        )
        .replace(
          '#include <begin_vertex>',
          `
        vec3 transformed = position;
        transformed.z += wave.x*detail + .20*(1.-smoothstep(0.,8.,shoreDistance));
        vShore = shoreDistance;
        vOceanPosition = (modelMatrix * vec4(transformed,1.)).xyz;
      `,
        );
      shader.fragmentShader =
        `uniform float oceanTime; uniform vec3 shallowColor; varying vec3 vOceanPosition; varying float vShore;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        T.ShaderChunk.normal_fragment_maps.replace(
          'mapN.xy *= normalScale;',
          `vec3 smallRipples = texture2D(normalMap, vNormalMapUv.yx*1.73+vec2(oceanTime*.018,-oceanTime*.011)).xyz*2.-1.;
         mapN.xy += smallRipples.yx*.55;
         mapN.xy *= normalScale;`,
        ),
      );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float depthTint = 1.-exp(-max(vShore+10.,0.)*.04);
        diffuseColor.rgb = mix(shallowColor,diffuseColor.rgb,depthTint);
        float along = vOceanPosition.x*.17+vOceanPosition.z*.13;
        float breaker = sin(vShore*.62+oceanTime*.7+sin(along*.35)*.7);
        float breakup = .55+.45*sin(along*2.3+sin(along*3.7)+oceanTime*.2);
        float foam = smoothstep(.68,.96,breaker)*breakup*(1.-smoothstep(2.,14.,abs(vShore-1.)));
        foam *= 1.-smoothstep(160.,400.,distance(cameraPosition,vOceanPosition));
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.72,.79,.72),foam*.42);
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.85,foam);
      `,
        )
        .replace(
          '#include <fog_fragment>',
          `
        float seaHaze = smoothstep(900.,6500.,distance(cameraPosition,vOceanPosition));
        gl_FragColor.rgb = mix(gl_FragColor.rgb,vec3(.73,.70,.64),seaHaze*.4);
      `,
        );
    };
    this.material.customProgramCacheKey = () => 'coastal-water-v1';
  }
  quality(quality: Quality) {
    this.standard.visible = quality === 'standard';
    this.eco.visible = quality === 'eco';
  }
  update(dt: number) {
    this.time.value += dt;
    this.normals.offset.set(this.time.value * 0.012, this.time.value * 0.007);
    const [x, , z] = CONFIG.ocean.sunPosition;
    this.material.envMapRotation.y =
      Math.atan2(z, x) - Math.atan2(z - this.camera.position.z, x - this.camera.position.x);
  }
}
