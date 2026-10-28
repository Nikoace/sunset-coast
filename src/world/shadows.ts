import * as T from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { CONFIG, type Quality } from '../config';
import { composeShaderHooks } from './shader-hooks';

/** Official cascades supply distance fading and texel-stable camera tracking. */
export class SunShadows {
  readonly csm: CSM;
  private materials = new WeakSet<T.Material>();
  constructor(
    private camera: T.PerspectiveCamera,
    scene: T.Scene,
  ) {
    const settings = CONFIG.shadows;
    this.csm = new CSM({
      camera,
      parent: scene,
      cascades: 3,
      maxFar: settings.distance,
      mode: 'custom',
      customSplitsCallback: (_count, _near, far, breaks) => breaks.push(35 / far, 95 / far, 1),
      shadowMapSize: settings.mapSize,
      shadowBias: -0.00003,
      lightDirection: new T.Vector3(...settings.direction).normalize().negate(),
      lightIntensity: 1.85,
      lightNear: 0.5,
      lightFar: 700,
      lightMargin: 180,
    });
    this.csm.fade = true;
    this.csm.updateFrustums();
    for (const light of this.csm.lights) {
      light.color.set('#ffe1ad');
      light.shadow.normalBias = 0.015;
      light.shadow.intensity = settings.intensity;
    }
  }
  register(root: T.Object3D) {
    root.traverse((object) => {
      if (!(object instanceof T.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!(material instanceof T.MeshStandardMaterial) || this.materials.has(material)) continue;
        const appearance = material.onBeforeCompile;
        this.csm.setupMaterial(material);
        material.onBeforeCompile = composeShaderHooks(material.onBeforeCompile, appearance);
        material.needsUpdate = true;
        this.materials.add(material);
      }
    });
  }
  /** Materials keep one CSM owner while its fixed light pool follows the active scene. */
  attach(scene: T.Scene) {
    this.csm.parent = scene;
    for (const light of this.csm.lights) scene.add(light, light.target);
  }
  resize() {
    this.csm.updateFrustums();
  }
  update() {
    this.camera.updateMatrixWorld();
    this.csm.update();
  }
}

export function enableObjectShadows(root: T.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof T.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.some((m) => m.transparent)) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
}

/** Reusable, one-draw-call ambient contact for stationary scenery and event props. */
export class GroundContacts {
  private entries: {
    position: T.Vector3;
    width: number;
    length: number;
    angle: number;
    opacity: number;
  }[] = [];
  private readonly material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { strength: { value: 0.11 } },
    vertexShader: `attribute float contactOpacity; varying vec2 vUv; varying float vOpacity; varying float vDepth;
      void main(){vUv=uv;vOpacity=contactOpacity;vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);vDepth=-mvPosition.z;gl_Position=projectionMatrix*mvPosition;}`,
    fragmentShader: `uniform float strength; varying vec2 vUv; varying float vOpacity; varying float vDepth;
      void main(){vec2 p=(vUv-.5)*2.;float radius=dot(p,p);float a=exp(-radius*2.5)*(1.-smoothstep(.55,1.,radius));a*=strength*vOpacity*(1.-smoothstep(180.,420.,vDepth));if(a<.002)discard;gl_FragColor=vec4(.12,.17,.15,a);}`,
  });
  get strength() {
    return this.material.uniforms.strength.value as number;
  }
  quality(quality: Quality) {
    this.material.uniforms.strength.value = quality === 'eco' ? 0.22 : 0.11;
  }
  add(position: T.Vector3, width: number, length: number, angle = 0, opacity = 1) {
    this.entries.push({ position: position.clone(), width, length, angle, opacity });
  }
  build() {
    const geometry = new T.PlaneGeometry(1, 1);
    geometry.setAttribute(
      'contactOpacity',
      new T.InstancedBufferAttribute(new Float32Array(this.entries.map((e) => e.opacity)), 1),
    );
    const mesh = new T.InstancedMesh(geometry, this.material, this.entries.length),
      transform = new T.Object3D();
    this.entries.forEach((entry, i) => {
      transform.position.copy(entry.position);
      transform.position.y += 0.022;
      transform.scale.set(entry.width, entry.length, 1);
      transform.rotation.set(-Math.PI / 2, 0, entry.angle);
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
    });
    mesh.name = 'Scenery contact shadows';
    mesh.computeBoundingSphere();
    return mesh;
  }
}
