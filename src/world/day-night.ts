import * as T from 'three';
import type { SunShadows } from './shadows';
import type { Quality } from '../config';

export class DayNightClock {
  hour: number;
  revision = 0;
  constructor(hour = 8) {
    this.hour = hour;
  }
  setHour(hour: number) {
    if (Number.isFinite(hour)) {
      this.hour = ((hour % 24) + 24) % 24;
      this.revision++;
    }
  }
  advance(seconds: number, active: boolean) {
    if (active && seconds > 0) this.hour = (this.hour + (seconds * 24) / 1800) % 24;
  }
}
export function daylight(hour: number) {
  return T.MathUtils.smoothstep(Math.sin(((hour - 6) / 24) * Math.PI * 2), -0.4, 0.4);
}
export function clockText(hour: number) {
  const minutes = Math.floor(hour * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** A fixed sky/reflection resource set; clock changes never create materials or render targets. */
export class CycleSky {
  private readonly horizon = new T.Color();
  private readonly zenith = new T.Color();
  private readonly direction = new T.Vector3();
  private readonly source = new T.DataTexture(
    new Uint16Array(256 * 128 * 4),
    256,
    128,
    T.RGBAFormat,
    T.HalfFloatType,
  );
  private readonly uniforms = {
    low: { value: this.horizon },
    high: { value: this.zenith },
    night: { value: 0 },
  };
  private readonly sun = new T.Mesh(
    new T.SphereGeometry(90, 16, 12),
    new T.MeshBasicMaterial({ color: '#ffe5aa', fog: false }),
  );
  private readonly moon = new T.Mesh(
    new T.SphereGeometry(56, 16, 12),
    new T.MeshBasicMaterial({ color: '#dbe6dd', fog: false }),
  );
  private generator?: T.PMREMGenerator;
  private target?: T.WebGLRenderTarget;
  private elapsed = 10;
  private interval = 1;
  private revision = -1;
  private lastEnvironmentTime = -Infinity;
  private readonly color = new T.Color();
  private readonly ray = new T.Vector3();
  private readonly dayHorizon = new T.Color('#c9d3c3');
  private readonly duskHorizon = new T.Color('#f2a76b');
  private readonly nightHorizon = new T.Color('#33475b');
  private readonly dayZenith = new T.Color('#8fb6c4');
  private readonly duskZenith = new T.Color('#c48f7a');
  private readonly nightZenith = new T.Color('#1a2b3f');
  private readonly dayAmbient = new T.Color('#e8f0d9');
  constructor(
    readonly clock: DayNightClock,
    private scene: T.Scene,
    private shadows: SunShadows,
    private hemisphere: T.HemisphereLight,
    private water: T.MeshPhysicalMaterial,
  ) {
    this.source.mapping = T.EquirectangularReflectionMapping;
    this.source.colorSpace = T.LinearSRGBColorSpace;
    const sky = new T.Mesh(
      new T.SphereGeometry(5000, 24, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: this.uniforms,
        vertexShader:
          'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec3 v;uniform vec3 low;uniform vec3 high;uniform float night;
        void main(){vec3 d=normalize(v);float h=max(0.,d.y);vec3 color=mix(low,high,smoothstep(-.1,1.,h));
        vec2 cell=floor(d.xz*850.);float star=step(.9988,fract(sin(dot(cell,vec2(12.9898,78.233)))*43758.5453));
        color+=vec3(.55,.62,.65)*star*night*smoothstep(.1,.5,h);gl_FragColor=vec4(color,1.);}`,
      }),
    );
    sky.name = 'Dynamic lake sky';
    scene.add(sky, this.sun, this.moon);
    this.update(0);
  }
  quality(quality: Quality) {
    this.interval = quality === 'eco' ? 2 : 1;
  }
  update(dt: number) {
    this.elapsed += dt;
    const angle = ((this.clock.hour - 6) / 24) * Math.PI * 2,
      light = daylight(this.clock.hour),
      altitude = Math.sin(angle);
    const dusk = (1 - Math.min(1, Math.abs(altitude) * 3)) * light;
    this.horizon
      .copy(this.nightHorizon)
      .lerp(this.dayHorizon, light)
      .lerp(this.duskHorizon, dusk * 0.85);
    this.zenith.copy(this.nightZenith).lerp(this.dayZenith, light).lerp(this.duskZenith, dusk * 0.6);
    this.uniforms.night.value = 1 - light;
    this.direction.set(Math.cos(angle) * 0.8, altitude, Math.cos(angle) * 0.6).normalize();
    this.sun.position.copy(this.direction).multiplyScalar(4000);
    this.sun.visible = altitude > 0;
    this.moon.position.copy(this.direction).multiplyScalar(-4000);
    this.moon.visible = altitude < 0;
    const moon = altitude < 0;
    this.shadows.csm.lightDirection.copy(this.direction).multiplyScalar(moon ? 1 : -1);
    this.shadows.csm.lightDirection.y = -Math.max(
      0.06,
      Math.abs(this.shadows.csm.lightDirection.y),
    );
    this.shadows.csm.lightDirection.normalize();
    this.color.set(moon ? '#c2dce9' : '#ffe4b8');
    for (const lamp of this.shadows.csm.lights) {
      lamp.color.copy(this.color);
      const elevation = T.MathUtils.smoothstep(Math.abs(altitude), 0, 0.25);
      lamp.intensity = (moon ? 0.32 * (1 - light) : 1.85 * light) * elevation;
      lamp.shadow.normalBias = 0.015 * elevation;
    }
    this.hemisphere.intensity = 1.2 + light * 1.25;
    this.hemisphere.color.set('#c2d7df').lerp(this.dayAmbient, light);
    this.scene.fog!.color.copy(this.horizon);
    this.scene.background = this.horizon;
    this.scene.environmentIntensity = 0.36 + light * 0.18;
  }
  renderEnvironment(renderer: T.WebGLRenderer, now = performance.now()) {
    // Manual time changes coalesce here; dragging cannot rebuild PMREM every frame.
    if (this.target && now - this.lastEnvironmentTime < 100) return;
    if (this.elapsed < this.interval && this.revision === this.clock.revision && this.target)
      return;
    this.elapsed = 0;
    this.lastEnvironmentTime = now;
    this.revision = this.clock.revision;
    const data = this.source.image.data as Uint16Array,
      moon = this.direction.y < 0,
      radiant = moon ? 2 : 30;
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 256; x++) {
        const lat = (y / 127 - 0.5) * Math.PI,
          lon = (x / 256 - 0.5) * Math.PI * 2;
        this.ray.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
        this.color
          .copy(this.horizon)
          .lerp(this.zenith, T.MathUtils.smoothstep(Math.abs(this.ray.y), 0, 0.85));
        if (this.ray.dot(this.direction) * (moon ? -1 : 1) > 0.998)
          this.color.set(moon ? '#d7e4e0' : '#ffe6b2').multiplyScalar(radiant);
        const i = (y * 256 + x) * 4;
        data[i] = T.DataUtils.toHalfFloat(this.color.r);
        data[i + 1] = T.DataUtils.toHalfFloat(this.color.g);
        data[i + 2] = T.DataUtils.toHalfFloat(this.color.b);
        data[i + 3] = T.DataUtils.toHalfFloat(1);
      }
    this.source.needsUpdate = true;
    this.generator ??= new T.PMREMGenerator(renderer);
    const first = !this.target;
    this.target = this.generator.fromEquirectangular(this.source, this.target);
    this.scene.environment = this.target.texture;
    this.water.envMap = this.target.texture;
    if (first) this.water.needsUpdate = true;
  }
}
