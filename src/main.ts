import * as T from 'three';
import { Road } from './road';
import { Vehicle, FixedStepper, chooseInput, cruiseInput } from './driving';
import { carModel, carContactShadow } from './models';
import { CONFIG } from './config';
import { Input } from './input';
import { World } from './world';
import { CameraRig } from './camera';
import { Ambience } from './audio';
import { UI, preferences, savePreferences, type AppMode } from './ui';
import seedrandom from 'seedrandom';
import { EventScheduler, type EventKind } from './events';
import { EventVisuals } from './event-visuals';
import { prepareGraphics } from './warmup';
import './style.css';

async function boot() {
  const road = new Road(),
    vehicle = new Vehicle(road),
    rig = new CameraRig(),
    world = new World(road, rig.camera),
    sound = new Ambience(),
    prefs = preferences();
  const renderer = new T.WebGLRenderer({
    canvas: document.querySelector<HTMLCanvasElement>('#world')!,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const car = carModel(),
    contactShadow = carContactShadow();
  world.scene.add(car, contactShadow, rig.camera);
  world.shadows.register(world.scene);
  const params = new URLSearchParams(location.search),
    debug = import.meta.env.DEV && params.has('debug');
  const scheduler = new EventScheduler(
    road,
    seedrandom(params.get('seed') ?? String(Date.now())),
    debug && params.get('events') === 'fast' ? 12 : 1,
  );
  scheduler.setEnabled(prefs.events);
  const eventVisuals = new EventVisuals(world.scene, road, (root) => world.shadows.register(root));
  eventVisuals.prepare();
  let mode: AppMode = 'start',
    cruise = false,
    settingsReturn: AppMode = 'paused',
    pausedReturn: AppMode = 'driving',
    time = 0;
  let notifiedEncounter = scheduler.active;
  const stepper = new FixedStepper();
  const ui = new UI(road, prefs, action, (key, value) => {
    Object.assign(prefs, { [key]: value });
    savePreferences(prefs);
    sound.volumes(prefs.environment, prefs.engine);
    if (key === 'quality') resize();
    if (key === 'events') {
      scheduler.setEnabled(prefs.events);
      eventVisuals.sync(scheduler.active);
      if (!prefs.events && settingsReturn === 'rest') settingsReturn = 'driving';
    }
  });
  const input = new Input((key) => {
    if (key === 'escape') {
      if (!document.querySelector<HTMLElement>('#settings-panel')!.hidden) action('close-settings');
      else action('pause');
    }
    if (mode !== 'driving') return;
    const mapping: Record<string, string> = { p: 'cruise', c: 'camera', r: 'reset', e: 'interact' };
    if (mapping[key]) action(mapping[key]);
  });
  function setMode(next: AppMode) {
    mode = next;
    input.clear();
    stepper.clear();
    ui.mode(mode);
  }
  async function resumeAudio() {
    sound.volumes(prefs.environment, prefs.engine);
    if (!(await sound.start(rig.camera))) ui.toast('声音暂不可用，你仍可以继续驾驶');
  }
  function action(name: string) {
    if (name === 'start' || name === 'resume') {
      setMode(name === 'resume' ? pausedReturn : 'driving');
      void resumeAudio();
    }
    if (name === 'pause') {
      if (mode === 'driving' || mode === 'rest') {
        pausedReturn = mode;
        setMode('paused');
        sound.suspend();
      } else if (mode === 'paused') {
        setMode(pausedReturn);
        void resumeAudio();
      }
    }
    if (name === 'cruise' && mode === 'driving') {
      cruise = !cruise;
      ui.toast(cruise ? '巡航已开启，交给海岸线吧' : '方向盘交还给你');
    }
    if (name === 'camera') {
      prefs.camera = prefs.camera === 'chase' ? 'cockpit' : 'chase';
      rig.snap();
      savePreferences(prefs);
    }
    if (name === 'reset' && mode === 'driving') {
      vehicle.reset();
      cruise = false;
      rig.snap();
      ui.toast('已回到公路，慢慢出发');
    }
    if (name === 'settings') {
      settingsReturn = mode;
      if (mode === 'driving' || mode === 'rest') setMode('paused');
      sound.suspend();
      ui.settings(true);
    }
    if (name === 'close-settings') {
      ui.settings(false);
      setMode(settingsReturn);
      if (mode === 'driving' || mode === 'rest') void resumeAudio();
    }
    if (name === 'interact' && mode === 'driving' && scheduler.canInteract(vehicle.state)) {
      vehicle.state.speed = 0;
      cruise = false;
      setMode('rest');
      sound.cue('rest');
      document.querySelector('#rest-title')!.textContent =
        scheduler.active!.kind === 'coffee' ? '一杯咖啡，半刻闲暇。' : '把时间交给海风。';
    }
    if (name === 'leave-rest' && mode === 'rest') {
      scheduler.finish();
      eventVisuals.sync(null);
      setMode('driving');
      rig.snap();
    }
  }
  function resize() {
    const eco = prefs.quality === 'eco';
    renderer.setPixelRatio(Math.min(devicePixelRatio, eco ? 1 : 1.6));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = !eco;
    world.quality(prefs.quality);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
    world.shadows.resize();
  }
  window.addEventListener('resize', resize);
  const loseFocus = () => {
    if (mode === 'driving' || mode === 'rest') {
      pausedReturn = mode;
      setMode('paused');
      sound.suspend();
    }
  };
  window.addEventListener('blur', loseFocus);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) loseFocus();
  });
  resize();
  ui.mode(mode);
  rig.update(vehicle.state, prefs.camera, 0);
  world.update(0);
  await prepareGraphics(renderer, world.scene, rig.camera);
  ui.ready();
  function simulate(fixed: number) {
    const selection = chooseInput(
      input.read(),
      cruise,
      cruise ? cruiseInput(vehicle.state, road) : { throttle: 0, brake: 0, steer: 0 },
    );
    cruise = selection.cruise;
    vehicle.update(selection.input, fixed);
    scheduler.update(fixed, vehicle.state, false, eventVisuals.visible(rig.camera));
  }
  const frames: number[] = [];
  const frameTimings = () => {
    const sorted = [...frames].sort((a, b) => a - b);
    return {
      p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      max: sorted.at(-1) ?? 0,
      over50: sorted.filter((ms) => ms > 50).length,
    };
  };
  if (debug)
    Object.assign(window, {
      coastDebug: {
        snapshot: () => ({
          mode,
          cruise,
          speed: vehicle.state.speed,
          heading: vehicle.state.heading,
          offset: road.nearest(vehicle.state.position).offset,
          distance: vehicle.state.distance,
          roadLength: road.length,
          event: scheduler.active && {
            kind: scheduler.active.kind,
            age: scheduler.active.age,
            anchor: scheduler.active.anchorDistance,
          },
          remaining: scheduler.remaining,
          fps: frames.length / (frames.reduce((a, b) => a + b, 0) / 1000),
          frameMs: frameTimings(),
          calls: renderer.info.render.calls,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          prefs: { ...prefs },
          input: input.read(),
        }),
        force: (kind: EventKind) => {
          scheduler.force(kind, vehicle.state);
          eventVisuals.sync(scheduler.active);
        },
        visit: () => {
          if (scheduler.active) {
            const r = road.sample(
              scheduler.active.anchorDistance - (scheduler.active.interactive ? 0 : 120),
              scheduler.active.interactive ? 14 : 2.5,
            );
            vehicle.state.position.copy(r.point);
            vehicle.state.roadDistance = r.distance;
            vehicle.state.heading = Math.atan2(r.tangent.x, r.tangent.z);
            vehicle.state.speed = 0;
            cruise = false;
            rig.snap();
          }
        },
        teleport: (distance: number, offset = 2.5) => {
          const r = road.sample(distance, offset);
          vehicle.state.position.copy(r.point);
          vehicle.state.roadDistance = r.distance;
          vehicle.state.heading = Math.atan2(r.tangent.x, r.tangent.z);
          vehicle.state.speed = 0;
          rig.snap();
        },
        advance: (seconds: number) => {
          if (mode === 'driving')
            for (let i = 0; i < Math.min(seconds, 400) * 60; i++) simulate(1 / 60);
        },
        action,
      },
    });
  let last = performance.now(),
    uiTime = 0;
  renderer.setAnimationLoop((now) => {
    frames.push(now - last);
    if (frames.length > 180) frames.shift();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (mode !== 'paused') time += dt;
    if (mode === 'driving') stepper.advance(dt, simulate);
    const state = vehicle.state;
    car.position.copy(state.position);
    car.rotation.y = state.heading;
    contactShadow.position.copy(state.position);
    contactShadow.position.y += 0.022;
    contactShadow.rotation.set(-Math.PI / 2, 0, state.heading);
    car.visible = prefs.camera !== 'cockpit' || mode === 'rest';
    for (const wheel of car.userData.wheels as T.Mesh[])
      wheel.rotation.x = state.distance / CONFIG.vehicle.wheelRadius;
    const restView = mode === 'rest' ? eventVisuals.restView(time) : null;
    rig.update(state, prefs.camera, dt, restView);
    world.update(mode === 'paused' ? 0 : dt);
    sound.update(mode === 'driving' ? state.speed : 0, time);
    eventVisuals.sync(scheduler.active);
    eventVisuals.update(time);
    uiTime += dt;
    if (uiTime > 0.1) {
      ui.update(state, cruise, prefs.camera);
      uiTime = 0;
      const event = scheduler.active,
        near = event && event.position.distanceTo(state.position) < (event.interactive ? 110 : 150);
      ui.hint(mode === 'driving' && near ? event.title : null, scheduler.canInteract(state));
      if (near && event !== notifiedEncounter) {
        if (event.kind === 'birds' || event.kind === 'dolphins') sound.cue(event.kind);
        notifiedEncounter = event;
      }
    }
    renderer.render(world.scene, rig.camera);
  });
}
void boot().catch((error) => {
  document.querySelector('#app')!.innerHTML =
    '<section style="padding:10%;font-family:sans-serif;color:#253f35"><h1>暂时没能打开海岸</h1><p>请使用支持 WebGL 2 的浏览器，并开启硬件加速后刷新。</p></section>';
  console.error(error);
});
