import * as T from 'three';
import { clockText, daylight } from '../world/day-night';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Quality } from '../config';
import type { VehicleState } from '../driving/driving';

export function cockpitReadings(state: VehicleState, cruise: boolean) {
  return {
    speed: Math.round(Math.abs(state.speed) * 3.6),
    gear: state.speed < -0.1 ? 'R' : state.speed > 0.1 ? 'D' : 'N',
    kilometres: (state.distance / 1000).toFixed(2),
    // Same speed-to-engine-pitch mapping as the synthesised engine, expressed as an indicative RPM.
    rpm: Math.min(5000, (34 + Math.abs(state.speed) * 3.2) * 30),
    cruise,
    braking: state.braking > 0.1,
  };
}

function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function dial(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  max: number,
  increment: number,
  title: string,
  unit: string,
) {
  ctx.fillStyle = '#172c29';
  ctx.beginPath();
  ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#bdaf8d';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = '#586858';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, radius + 4, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i <= max; i += increment / 5) {
    const angle = ((140 + (i / max) * 260) * Math.PI) / 180;
    const major = Math.abs(i / increment - Math.round(i / increment)) < 0.01;
    ctx.strokeStyle = i >= max * 0.85 ? '#c98063' : '#e9dfbe';
    ctx.lineWidth = major ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(angle) * (radius - 8), y + Math.sin(angle) * (radius - 8));
    ctx.lineTo(
      x + Math.cos(angle) * (radius - (major ? 25 : 17)),
      y + Math.sin(angle) * (radius - (major ? 25 : 17)),
    );
    ctx.stroke();
    if (major) {
      ctx.fillStyle = '#e9dfbe';
      ctx.font = `500 ${radius * 0.15}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        String(Math.round(i)),
        x + Math.cos(angle) * (radius - 44),
        y + Math.sin(angle) * (radius - 44),
      );
    }
  }
  ctx.fillStyle = '#a5b69c';
  ctx.textAlign = 'center';
  ctx.font = `${radius * 0.11}px sans-serif`;
  ctx.fillText(title, x, y - radius * 0.33);
  ctx.fillStyle = '#e2cc99';
  ctx.font = `${radius * 0.14}px sans-serif`;
  ctx.fillText(unit, x, y + radius * 0.43);
}

/** Camera-local geometry with a single, throttled canvas readout and pooled mirror targets. */
export class Cockpit {
  readonly root = new T.Group();
  readonly steeringWheel = new T.Group();
  readonly speedNeedle = new T.Group();
  private readonly rpmNeedle = new T.Group();
  readonly instrumentTexture: T.CanvasTexture;
  private readonly readout: T.CanvasTexture;
  private readonly radioTexture: T.CanvasTexture;
  private clockKey = '18:42';
  private readonly instruments = new T.Group();
  private readonly console = new T.Group();
  private readonly shifter = new T.Group();
  private readonly mirror = new T.Group();
  private readonly mirrorCamera = new T.PerspectiveCamera(48, 3.2, 0.2, 400);
  private readonly standardMirror = new T.WebGLRenderTarget(512, 160, { type: T.HalfFloatType });
  private readonly ecoMirror = new T.WebGLRenderTarget(256, 80, { type: T.HalfFloatType });
  private readonly mirrorMaterial: T.MeshBasicMaterial;
  private readonly pillars: T.Mesh[] = [];
  private readonly roof: T.Mesh;
  private readonly dashboard: T.Mesh;
  private readonly cabinLight: T.PointLight;
  private mirrorClock = 1;
  private mirrorInterval = 1 / 12;
  private readoutClock = 1;
  private readoutKey = '';
  private needleSpeed = 0;
  private needleRPM = 1020;
  private readonly viewport = new T.Vector4();
  private readonly forward = new T.Vector3();
  private readonly target = new T.Vector3();
  private readonly materials = new Map<string, T.MeshStandardMaterial>();
  readings = { speed: 0, gear: 'N', kilometres: '0.00', rpm: 1020, cruise: false, braking: false };
  mirrorTarget = this.standardMirror;

  constructor() {
    this.root.name = 'Driver cabin';
    const meshBox = (
      w: number,
      h: number,
      d: number,
      color: string,
      x: number,
      y: number,
      z: number,
      rounded = false,
    ) => {
      if (!this.materials.has(color))
        this.materials.set(
          color,
          new T.MeshStandardMaterial({
            color,
            roughness: 0.75,
            metalness: color === '#b5a689' ? 0.5 : 0,
          }),
        );
      const mesh = new T.Mesh(
        rounded
          ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.035, h / 3, d / 3))
          : new T.BoxGeometry(w, h, d),
        this.materials.get(color)!,
      );
      mesh.position.set(x, y, z);
      return mesh;
    };
    const add = (...objects: T.Object3D[]) => this.root.add(...objects);
    this.dashboard = meshBox(2.95, 0.42, 0.54, '#31443b', 0, -0.59, -1.52, true);
    add(
      this.dashboard,
      meshBox(2.97, 0.042, 0.56, '#ab906b', 0, -0.382, -1.51, true),
      meshBox(2.92, 0.13, 0.05, '#b9aa86', 0, -0.56, -1.23),
    );
    // Warm interior fill light: gives the flat single-colour panels real form shading.
    // Kept dim and short-range so it only brushes the cabin, not the world outside.
    this.cabinLight = new T.PointLight('#ffd6a0', 0.55, 2.4, 2);
    this.cabinLight.position.set(-0.05, -0.02, -1.02);
    this.cabinLight.castShadow = false;
    add(this.cabinLight);
    // A little potted plant on the dash — cheap lofi charm, a couple of primitives.
    const trinket = new T.Group();
    trinket.position.set(0.58, -0.375, -1.42);
    const pot = new T.Mesh(
      new T.CylinderGeometry(0.05, 0.04, 0.075, 14),
      new T.MeshStandardMaterial({ color: '#b3735a', roughness: 0.9 }),
    );
    pot.position.y = 0.037;
    const leaves = new T.Mesh(
      new T.IcosahedronGeometry(0.072, 0),
      new T.MeshStandardMaterial({ color: '#5f7d57', roughness: 0.85, flatShading: true }),
    );
    leaves.position.y = 0.125;
    trinket.add(pot, leaves);
    add(trinket);
    // The raised, separate binnacle leaves the road above it unobstructed.
    this.instruments.position.set(-0.43, -0.35, -1.25);
    this.instruments.name = 'Instrument binnacle';
    this.instruments.add(meshBox(0.91, 0.41, 0.19, '#24382f', 0, 0, -0.07, true));
    this.instruments.add(
      meshBox(0.96, 0.045, 0.24, '#ab906b', 0, 0.205, -0.055, true),
      meshBox(0.92, 0.025, 0.04, '#b5a689', 0, -0.2, 0.035),
    );
    this.instrumentTexture = canvasTexture(1024, 480, (ctx) => {
      ctx.fillStyle = '#24382f';
      ctx.fillRect(0, 0, 1024, 480);
      dial(ctx, 290, 212, 164, 120, 20, 'SUNSET', 'km/h');
      dial(ctx, 752, 212, 138, 5, 1, 'ENGINE', '×1000');
      ctx.fillStyle = '#bdaf8d';
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('S U N S E T   M O T O R   C O .', 512, 446);
    });
    const face = new T.Mesh(
      new T.PlaneGeometry(0.87, 0.408),
      new T.MeshBasicMaterial({ map: this.instrumentTexture, toneMapped: false }),
    );
    face.position.z = 0.031;
    this.instruments.add(face);
    // Chrome bezels sitting just proud of the printed dial face for a bit of depth.
    const bezelMaterial = new T.MeshStandardMaterial({
      color: '#cabb90',
      metalness: 0.8,
      roughness: 0.35,
    });
    for (const [cx, r] of [
      [290, 0.139],
      [752, 0.117],
    ] as const) {
      const ring = new T.Mesh(new T.TorusGeometry(r, 0.006, 8, 48), bezelMaterial);
      ring.position.set((cx / 1024 - 0.5) * 0.87, (0.5 - 212 / 480) * 0.408, 0.035);
      this.instruments.add(ring);
    }
    const needle = (group: T.Group, cx: number, radius: number) => {
      group.position.set((cx / 1024 - 0.5) * 0.87, (0.5 - 212 / 480) * 0.408, 0.037);
      const pointer = new T.Mesh(
        new T.BoxGeometry(0.005, radius, 0.003),
        new T.MeshBasicMaterial({ color: '#eea47d', toneMapped: false }),
      );
      pointer.position.y = radius * 0.32;
      group.add(pointer);
      const cap = new T.Mesh(
        new T.CircleGeometry(0.013, 20),
        new T.MeshBasicMaterial({ color: '#c4b08a', toneMapped: false }),
      );
      cap.position.z = 0.003;
      group.add(cap);
      this.instruments.add(group);
    };
    needle(this.speedNeedle, 290, 0.112);
    needle(this.rpmNeedle, 752, 0.09);
    this.readout = canvasTexture(768, 88, (ctx) => ctx.fillRect(0, 0, 768, 88));
    const readout = new T.Mesh(
      new T.PlaneGeometry(0.64, 0.073),
      new T.MeshBasicMaterial({ map: this.readout, toneMapped: false }),
    );
    readout.position.set(0, -0.105, 0.04);
    this.instruments.add(readout);
    add(this.instruments);

    this.steeringWheel.name = 'Steering wheel';
    this.steeringWheel.position.set(-0.43, -0.56, -1.16);
    this.steeringWheel.rotation.x = -0.14;
    const rim = new T.Mesh(
      new T.TorusGeometry(0.225, 0.022, 10, 64),
      this.materials.get('#ab906b'),
    );
    this.steeringWheel.add(rim);
    const innerRim = new T.Mesh(
      new T.TorusGeometry(0.207, 0.004, 6, 48),
      this.materials.get('#b5a689'),
    );
    innerRim.position.z = 0.006;
    this.steeringWheel.add(innerRim);
    for (const angle of [Math.PI / 6, (Math.PI * 5) / 6, Math.PI * 1.5]) {
      const spoke = meshBox(
        0.185,
        0.018,
        0.025,
        '#b5a689',
        Math.cos(angle) * 0.11,
        Math.sin(angle) * 0.11,
        0,
      );
      spoke.rotation.z = angle;
      this.steeringWheel.add(spoke);
    }
    this.steeringWheel.add(meshBox(0.118, 0.105, 0.045, '#31443b', 0, 0, 0.018, true));
    const badge = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#e6d5ab';
      ctx.font = '64px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText('≈', 64, 81);
    });
    const emblem = new T.Mesh(
      new T.PlaneGeometry(0.065, 0.065),
      new T.MeshBasicMaterial({ map: badge, transparent: true, toneMapped: false }),
    );
    emblem.position.z = 0.042;
    this.steeringWheel.add(emblem);
    add(this.steeringWheel);
    const column = meshBox(0.07, 0.07, 0.36, '#25382f', -0.43, -0.59, -1.37, true);
    column.rotation.x = 0.12;
    add(column);
    add(
      meshBox(0.18, 0.018, 0.025, '#25382f', -0.69, -0.52, -1.3),
      meshBox(0.14, 0.018, 0.025, '#25382f', -0.18, -0.55, -1.3),
    );

    this.console.name = 'Centre console';
    this.console.position.set(0.37, -0.52, -1.235);
    this.console.add(meshBox(0.54, 0.34, 0.1, '#ad9169', 0, 0, -0.02, true));
    this.console.add(
      meshBox(0.49, 0.018, 0.025, '#b5a689', 0, 0.147, 0.036),
      meshBox(0.49, 0.018, 0.025, '#b5a689', 0, -0.145, 0.036),
    );
    const radio = (this.radioTexture = canvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = '#263c33';
      ctx.fillRect(0, 0, 512, 256);
      ctx.strokeStyle = '#b7a67e';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, 488, 232);
      ctx.fillStyle = '#d4c18a';
      ctx.textAlign = 'center';
      ctx.font = '24px sans-serif';
      ctx.fillText('C O A S T   R A D I O', 256, 64);
      ctx.font = '46px monospace';
      ctx.fillText('18:42', 256, 128);
      ctx.font = '19px sans-serif';
      ctx.fillText('SLOW LIVING       •       OFF', 256, 178);
      ctx.fillStyle = '#7f9179';
      for (let i = 0; i < 32; i++) ctx.fillRect(32 + i * 14, 212, 1, i % 4 ? 9 : 17);
    }));
    const radioFace = new T.Mesh(
      new T.PlaneGeometry(0.36, 0.18),
      new T.MeshBasicMaterial({ map: radio, toneMapped: false }),
    );
    radioFace.position.set(0, 0.045, 0.037);
    this.console.add(radioFace);
    for (const x of [-0.22, 0.22]) {
      const knob = new T.Mesh(
        new T.CylinderGeometry(0.035, 0.035, 0.026, 20),
        this.materials.get('#b5a689'),
      );
      knob.rotation.x = Math.PI / 2;
      knob.position.set(x, 0.04, 0.045);
      this.console.add(knob);
    }
    for (let i = 0; i < 3; i++)
      this.console.add(
        meshBox(
          0.09,
          0.022,
          0.024,
          i === 1 ? '#b56e55' : '#31443b',
          (i - 1) * 0.13,
          -0.104,
          0.047,
          true,
        ),
      );
    add(this.console);
    // Repeated vent blades share one instanced draw.
    const ventFrame = meshBox(0.42, 0.14, 0.036, '#26382e', 0.98, -0.47, -1.23, true);
    add(ventFrame);
    const slats = new T.InstancedMesh(
        new T.BoxGeometry(0.37, 0.008, 0.022),
        this.materials.get('#b5a689')!,
        6,
      ),
      dummy = new T.Object3D();
    for (let i = 0; i < 6; i++) {
      dummy.position.set(0.98, -0.522 + i * 0.019, -1.204);
      dummy.updateMatrix();
      slats.setMatrixAt(i, dummy.matrix);
    }
    add(
      slats,
      meshBox(0.48, 0.18, 0.03, '#435047', 0.98, -0.68, -1.235, true),
      meshBox(0.11, 0.016, 0.035, '#b5a689', 0.98, -0.645, -1.207),
    );
    this.shifter.name = 'Gear selector';
    this.shifter.position.set(0.19, -0.78, -1.25);
    this.shifter.add(
      meshBox(0.15, 0.12, 0.18, '#26382e', 0, -0.07, 0, true),
      meshBox(0.025, 0.19, 0.025, '#b5a689', 0, 0.045, 0),
    );
    const gearKnob = new T.Mesh(new T.SphereGeometry(0.043, 16, 10), this.materials.get('#b9aa86'));
    gearKnob.position.y = 0.15;
    this.shifter.add(gearKnob);
    add(this.shifter);
    for (const side of [-1, 1]) {
      const door = new T.Group();
      door.name = side < 0 ? 'Driver door' : 'Passenger door';
      door.position.set(side * 1.05, -0.51, -1.18);
      door.add(
        meshBox(0.075, 0.48, 0.96, '#4e5c4a', 0, -0.13, 0, true),
        meshBox(0.1, 0.05, 0.94, '#b9aa86', 0, 0.105, 0),
        meshBox(0.14, 0.055, 0.36, '#ad9169', -side * 0.06, -0.08, 0, true),
        meshBox(0.13, 0.018, 0.1, '#b5a689', -side * 0.05, 0.025, -0.14),
        meshBox(0.014, 0.2, 0.36, '#6f7862', -side * 0.042, -0.22, 0.17, true),
        meshBox(0.018, 0.018, 0.19, '#b5a689', -side * 0.092, -0.045, 0.02),
      );
      // Two-tone upholstery insert + door speaker grille: fills the door card so it reads richer.
      door.add(meshBox(0.02, 0.26, 0.5, '#c9bb98', -side * 0.045, -0.03, 0.02, true));
      const speaker = new T.Mesh(
        new T.CylinderGeometry(0.055, 0.055, 0.012, 20),
        new T.MeshStandardMaterial({ color: '#2c3a32', roughness: 0.7 }),
      );
      speaker.rotation.z = Math.PI / 2;
      speaker.position.set(-side * 0.05, -0.24, 0.18);
      door.add(speaker);
      add(door);
      const pillar = meshBox(0.075, 0.95, 0.09, '#b9aa86', side * 1.14, 0.055, -1.3, true);
      pillar.rotation.z = -side * 0.18;
      this.pillars.push(pillar);
      add(pillar);
      const visor = meshBox(0.5, 0.17, 0.045, '#8b9075', side * 0.53, 0.45, -1.26, true);
      visor.name = 'Sun visor';
      add(visor);
    }
    this.roof = meshBox(2.75, 0.16, 0.36, '#6d7965', 0, 0.61, -1.25, true);
    add(this.roof);
    this.mirror.name = 'Rear view mirror';
    this.mirror.position.set(0.35, 0.29, -1.08);
    this.mirror.add(
      meshBox(0.36, 0.13, 0.045, '#31443b', 0, 0, -0.01, true),
      meshBox(0.37, 0.015, 0.025, '#b5a689', 0, 0.067, 0.002, true),
      meshBox(0.37, 0.015, 0.025, '#b5a689', 0, -0.067, 0.002, true),
      meshBox(0.018, 0.19, 0.025, '#b5a689', 0, 0.135, -0.03),
    );
    this.mirrorMaterial = new T.MeshBasicMaterial({ map: this.mirrorTarget.texture });
    const mirrorFace = new T.Mesh(new T.PlaneGeometry(0.325, 0.097), this.mirrorMaterial);
    mirrorFace.position.z = 0.017;
    this.mirror.add(mirrorFace);
    add(this.mirror);
    // A real rear view is horizontally mirrored, without mirroring gauge text or the main view.
    mirrorFace.scale.x = -1;
    this.mirrorMaterial.side = T.DoubleSide;
    this.root.traverse((object) => {
      if (object instanceof T.Mesh) {
        object.castShadow = false;
        object.receiveShadow = false;
      }
    });
    this.root.visible = false;
    this.resize(16 / 9);
  }

  resize(aspect: number) {
    const narrow = aspect < 1.25;
    const scale = T.MathUtils.clamp(aspect / 1.25, 0.62, 1);
    this.instruments.scale.setScalar(scale);
    this.instruments.position.x = narrow ? -0.02 : -0.43;
    this.instruments.position.y = narrow ? -0.36 : -0.35;
    this.instruments.position.z = narrow ? -1.18 : -1.25;
    this.steeringWheel.position.x = narrow ? -0.02 : -0.43;
    this.steeringWheel.scale.setScalar(narrow ? 0.64 : 0.78);
    this.console.visible = !narrow;
    this.shifter.visible = !narrow;
    const edge = Math.tan(T.MathUtils.degToRad(57 / 2)) * 1.3 * aspect * 0.96;
    this.pillars.forEach((pillar, i) => (pillar.position.x = (i ? 1 : -1) * edge));
    this.roof.scale.x = Math.max(0.3, aspect / (16 / 9));
    this.dashboard.scale.x = Math.max(1, aspect / (16 / 9));
    this.mirror.position.x = narrow ? 0.04 : 0.35;
    this.mirror.scale.setScalar(narrow ? 0.65 : 1);
  }
  quality(quality: Quality) {
    this.mirrorTarget = quality === 'eco' ? this.ecoMirror : this.standardMirror;
    this.mirrorMaterial.map = this.mirrorTarget.texture;
    this.mirrorInterval = quality === 'eco' ? 1 / 6 : 1 / 12;
    this.mirrorClock = 1;
  }
  update(state: VehicleState, cruise: boolean, dt: number) {
    this.readings = cockpitReadings(state, cruise);
    this.needleSpeed =
      dt > 0
        ? T.MathUtils.damp(this.needleSpeed, this.readings.speed, 12, dt)
        : this.readings.speed;
    this.needleRPM =
      dt > 0 ? T.MathUtils.damp(this.needleRPM, this.readings.rpm, 9, dt) : this.readings.rpm;
    this.speedNeedle.rotation.z = T.MathUtils.degToRad(
      130 - T.MathUtils.clamp(this.needleSpeed / 120, 0, 1) * 260,
    );
    this.rpmNeedle.rotation.z = T.MathUtils.degToRad(
      130 - T.MathUtils.clamp(this.needleRPM / 5000, 0, 1) * 260,
    );
    this.steeringWheel.rotation.z = -state.steering * 0.68;
    this.shifter.rotation.x =
      this.readings.gear === 'R' ? -0.14 : this.readings.gear === 'D' ? 0.14 : 0;
    this.readoutClock += dt;
    // Keep needles/debug at the actual speed, but avoid texture uploads for 1 km/h jitter.
    const digitalSpeed = Math.round((Math.abs(state.speed) * 3.6) / 2) * 2;
    const key = `${this.readings.gear}:${digitalSpeed}:${this.readings.kilometres}:${cruise}:${this.readings.braking}`;
    if (key === this.readoutKey || this.readoutClock < 0.1) return;
    this.readoutKey = key;
    this.readoutClock = 0;
    const ctx = (this.readout.image as HTMLCanvasElement).getContext('2d')!;
    ctx.fillStyle = '#172c25';
    ctx.fillRect(0, 0, 768, 88);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f0d49a';
    ctx.font = 'bold 43px monospace';
    ctx.fillText(this.readings.gear, 22, 44);
    ctx.font = '34px monospace';
    ctx.fillText(String(digitalSpeed).padStart(2, '0'), 90, 44);
    ctx.font = '27px monospace';
    ctx.fillText(`${this.readings.kilometres} km`, 337, 44);
    ctx.fillStyle = cruise ? '#bed4a2' : '#728270';
    ctx.font = '24px sans-serif';
    ctx.fillText('CRUISE', 566, 44);
    if (this.readings.braking) {
      ctx.fillStyle = '#e09b78';
      ctx.font = '19px sans-serif';
      ctx.fillText('BRAKE', 683, 44);
    }
    this.readout.needsUpdate = true;
  }
  renderMirror(renderer: T.WebGLRenderer, scene: T.Scene, state: VehicleState, dt: number) {
    if (!this.root.visible) return;
    this.mirrorClock += dt;
    if (this.mirrorClock < this.mirrorInterval) return;
    this.mirrorClock = 0;
    this.forward.set(
      Math.sin(state.heading),
      -Math.tan(state.groundPitch ?? 0),
      Math.cos(state.heading),
    );
    this.mirrorCamera.position
      .copy(state.position)
      .setY(state.position.y + 1.66)
      .addScaledVector(this.forward, -0.1);
    this.target.copy(this.mirrorCamera.position).addScaledVector(this.forward, -30);
    this.mirrorCamera.lookAt(this.target);
    const target = renderer.getRenderTarget(),
      visible = this.root.visible,
      shadows = renderer.shadowMap.autoUpdate;
    renderer.getViewport(this.viewport);
    try {
      this.root.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.mirrorTarget);
      renderer.render(scene, this.mirrorCamera);
    } finally {
      renderer.setRenderTarget(target);
      renderer.setViewport(this.viewport);
      renderer.shadowMap.autoUpdate = shadows;
      this.root.visible = visible;
    }
  }
  updateClock(hour: number) {
    // Cabin fill brightens toward night for a cosy amber glow, dims around midday.
    this.cabinLight.intensity = 0.4 + (1 - daylight(hour)) * 0.8;
    const text = clockText(hour);
    if (text === this.clockKey) return;
    this.clockKey = text;
    const canvas = this.radioTexture.image as HTMLCanvasElement,
      ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#263c33';
    ctx.fillRect(150, 78, 212, 62);
    ctx.fillStyle = '#d4c18a';
    ctx.textAlign = 'center';
    ctx.font = '46px monospace';
    ctx.fillText(text, 256, 128);
    this.radioTexture.needsUpdate = true;
  }
  prepareMirrors(renderer: T.WebGLRenderer, scene: T.Scene, state: VehicleState) {
    const visible = this.root.visible,
      target = this.mirrorTarget,
      interval = this.mirrorInterval;
    try {
      this.root.visible = true;
      for (const quality of ['standard', 'eco'] as const) {
        this.quality(quality);
        this.renderMirror(renderer, scene, state, 1);
      }
    } finally {
      this.root.visible = visible;
      this.mirrorTarget = target;
      this.mirrorMaterial.map = target.texture;
      this.mirrorInterval = interval;
      this.mirrorClock = 1;
    }
  }
}
