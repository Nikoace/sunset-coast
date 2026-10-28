import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** Lofi bloom defaults: present but restrained so the scene never turns to soup. */
const BLOOM = { strength: 0.28, radius: 0.45, threshold: 0.9 };

/**
 * Optional post-processing chain (RenderPass → UnrealBloom → OutputPass).
 *
 * IMPORTANT (perf): this is an explicit opt-in, NOT tied to the quality tier. On the
 * integrated-GPU target, EffectComposer forces every material to compile a second
 * (offscreen / non-tone-mapped) shader variant and bloom runs several full-screen blur
 * passes — measured here as load 4s→24s and frame P95 17ms→183ms. So it stays off unless
 * the caller explicitly enables it (e.g. via `?fx=1` for A/B on capable hardware).
 *
 * Tone mapping note: three applies a material's tone mapping only when rendering to the
 * default framebuffer. The composer's passes render into offscreen HDR targets, so materials
 * output linear light; OutputPass applies the renderer's tone mapping + output color space
 * once at the end. No double tone mapping.
 */
export class PostFX {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom?: UnrealBloomPass;
  private readonly output: OutputPass;
  private readonly enabled: boolean;
  private width = 0;
  private height = 0;
  private ratio = 0;

  constructor(
    private readonly renderer: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.Camera,
    enabled: boolean,
    useBloom = true,
  ) {
    this.enabled = enabled;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    if (useBloom) {
      this.bloom = new UnrealBloomPass(
        new T.Vector2(1, 1),
        BLOOM.strength,
        BLOOM.radius,
        BLOOM.threshold,
      );
      this.composer.addPass(this.bloom);
    }
    this.output = new OutputPass();
    this.composer.addPass(this.output);
  }

  /** Whether the FX chain is doing any work (false ⇒ renderer.render passthrough). */
  get active() {
    return this.enabled;
  }

  /** Point the chain at the currently active world scene (used on route switches). */
  setScene(scene: T.Scene, camera: T.Camera) {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
  }

  setSize(width: number, height: number, ratio: number) {
    if (width === this.width && height === this.height && ratio === this.ratio) return;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
  }

  /** Render one frame: through the composer when enabled, otherwise straight to screen. */
  render(scene: T.Scene, camera: T.Camera, dt: number) {
    if (!this.enabled) {
      this.renderer.render(scene, camera);
      return;
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.composer.render(dt);
  }
}
