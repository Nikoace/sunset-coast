import * as T from 'three';
import { Road, createRoadSample } from './world/road';
import { Vehicle, FixedStepper, chooseInput, cruiseInput } from './driving/driving';
import { carModel, carContactShadow, setCarSkin } from './world/models';
import { Input } from './driving/input';
import { World } from './world/world';
import { CameraRig } from './presentation/camera';
import { Ambience } from './presentation/audio';
import { UI, preferences, savePreferences, type AppMode } from './presentation/ui';
import { sessionRandom } from './app/session-random';
import { EventScheduler, type EventKind } from './encounters/events';
import { EventVisuals } from './encounters/event-visuals';
import { prepareGraphics } from './app/warmup';
import { VehicleEffects } from './driving/vehicle-effects';
import '@fontsource-variable/nunito/index.css';
import './presentation/style.css';
import {
  routeFromSearch,
  routeUrl,
  ROUTES,
  type RouteId,
  type RouteDefinition,
} from './world/routes';
import type { SunShadows } from './world/shadows';
import { SceneTransition } from './app/scene-transition';
import { FixedStops } from './encounters/stops';
import { PostFX } from './presentation/post-processing';

async function boot() {
  const rig = new CameraRig(),
    sound = new Ambience(),
    prefs = preferences();
  const params = new URLSearchParams(location.search),
    debug = import.meta.env.DEV && params.has('debug'),
    randomForRoute = sessionRandom(location.search, debug);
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
    contactShadow = carContactShadow(),
    transitionFrame = new SceneTransition(renderer.domElement);
  let sharedShadows: SunShadows | undefined;
  function buildScene(definition: RouteDefinition) {
    const road = new Road(definition),
      world = new World(road, rig.camera, sharedShadows);
    sharedShadows ??= world.shadows;
    const vehicle = new Vehicle(road, world.physics),
      stops = new FixedStops(road),
      effects = new VehicleEffects(road, world.scene);
    const scheduler = new EventScheduler(
      road,
      randomForRoute(definition.id),
      debug && params.get('events') === 'fast' ? 12 : 1,
      undefined,
      () => world.clock?.hour ?? road.route.initialHour,
    );
    scheduler.setEnabled(prefs.events);
    const eventVisuals = new EventVisuals(
      world.scene,
      road,
      (root) => world.shadows.register(root),
      world.physics,
    );
    eventVisuals.prepare();
    return { road, world, vehicle, stops, effects, scheduler, eventVisuals };
  }
  const scenes = new Map<RouteId, ReturnType<typeof buildScene>>();
  const sceneCacheLimit = 2;
  function sceneFor(id: RouteId) {
    let scene = scenes.get(id);
    if (!scene) {
      // A third route requires a disposal policy for shared materials, CSM and GPU targets first.
      if (scenes.size >= sceneCacheLimit) throw new Error('Route cache capacity exceeded');
      scene = buildScene(ROUTES[id]);
      scenes.set(id, scene);
    }
    return scene;
  }
  let { road, world, vehicle, stops, effects, scheduler, eventVisuals } = sceneFor(
    routeFromSearch(location.search).id,
  );
  // Optional lofi post-processing — explicit opt-in only, never tied to quality tier.
  //   ?fx=1        → enable bloom + output (for A/B on capable hardware)
  //   ?fx=nobloom  → enable output only (no bloom)
  //   (default)    → plain renderer, no extra shader variants or per-frame cost
  const fxParam = params.get('fx');
  const postFX = new PostFX(
    renderer,
    world.scene,
    rig.camera,
    fxParam === '1' || fxParam === 'nobloom',
    fxParam !== 'nobloom',
  );
  function activate(scene: ReturnType<typeof buildScene>) {
    ({ road, world, vehicle, stops, effects, scheduler, eventVisuals } = scene);
    setCarSkin(car, road.route.id);
    world.scene.add(car, contactShadow, rig.camera);
    world.activate();
    world.shadows.register(world.scene);
    postFX.setScene(world.scene, rig.camera);
  }
  activate(scenes.get(road.route.id)!);
  let mode: AppMode = 'start',
    cruise = false,
    settingsReturn: AppMode = 'paused',
    pausedReturn: AppMode = 'driving',
    time = 0,
    interpolation = 1;
  let graphicsPreparation = Promise.resolve(),
    graphicsPending = 0,
    focusRevision = 0;
  let switching = false,
    routeQueue = Promise.resolve(),
    initialPreparation = Promise.resolve();
  let pendingHour: number | undefined;
  let notifiedEncounter = scheduler.active;
  const stepper = new FixedStepper();
  const ui = new UI(road, prefs, action, (key, value) => {
    Object.assign(prefs, { [key]: value });
    savePreferences(prefs);
    sound.volumes(prefs.environment, prefs.engine);
    if (key === 'quality') {
      resize();
      void prepare().catch((error) => {
        console.error(error);
        ui.toast('画面准备未完成，请重试切换画质');
      });
    }
    if (key === 'events') {
      scheduler.setEnabled(prefs.events);
      eventVisuals.sync(scheduler.active);
      if (!prefs.events && settingsReturn === 'rest' && !stops.active) settingsReturn = 'driving';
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
    interpolation = 1;
    ui.mode(mode);
  }
  async function resumeAudio() {
    sound.volumes(prefs.environment, prefs.engine);
    if (!(await sound.start(rig.camera))) ui.toast('声音暂不可用，你仍可以继续驾驶');
  }
  function queueRoute(id: RouteId, writeHistory = true) {
    routeQueue = routeQueue
      .catch(() => {})
      .then(async () => {
        await initialPreparation;
        await changeRoute(id, writeHistory);
      });
  }
  async function changeRoute(id: RouteId, writeHistory: boolean) {
    if (id === road.route.id) return;
    const previous = scenes.get(road.route.id)!,
      previousMode = mode,
      previousTime = time,
      previousStopId = stops.active?.id ?? null,
      previousTitle = document.querySelector('#rest-title')!.textContent,
      previousFocus = document.activeElement,
      previousCruise = cruise,
      previousPausedReturn = pausedReturn,
      previousSettingsReturn = settingsReturn,
      previousRenderTarget = renderer.getRenderTarget(),
      previousCubeFace = renderer.getActiveCubeFace(),
      previousMipmap = renderer.getActiveMipmapLevel(),
      previousViewport = renderer.getViewport(new T.Vector4()),
      previousAutoClear = renderer.autoClear,
      previousXr = renderer.xr.enabled,
      settingsWereOpen = !document.querySelector<HTMLElement>('#settings-panel')!.hidden;
    let succeeded = false;
    try {
      // Capture belongs to the transaction too: a failed 2D copy must remain recoverable.
      renderer.render(world.scene, rig.camera);
      transitionFrame.capture(renderer.domElement);
      if (settingsWereOpen) ui.settings(false);
      switching = true;
      input.clear();
      stepper.clear();
      sound.suspend();
      setMode('start');
      ui.switching(true, ROUTES[id].name);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      await graphicsPreparation.catch(() => {});
      const next = sceneFor(id);
      next.vehicle.restart();
      next.scheduler.setEnabled(prefs.events);
      next.scheduler.restart();
      next.eventVisuals.sync(null);
      next.stops.leave();
      next.effects.clear();
      next.world.clock?.setHour(next.road.route.initialHour);
      activate(next);
      resize();
      rig.snap();
      rig.update(vehicle.state, prefs.camera, 0);
      rig.cockpit.updateClock(road.route.initialHour);
      rig.cockpit.update(vehicle.state, false, 1);
      world.update(0, vehicle.state);
      await prepare();
      cruise = false;
      pausedReturn = 'driving';
      settingsReturn = 'start';
      time = 0;
      interpolation = 1;
      notifiedEncounter = null;
      frames.length = 0;
      car.position.copy(vehicle.state.position);
      car.rotation.y = vehicle.state.heading;
      effects.update(car, vehicle.state, 0);
      contactShadow.position.copy(vehicle.state.position);
      contactShadow.position.y += 0.022;
      contactShadow.quaternion
        .setFromEuler(
          shadowRotation.set(
            vehicle.state.groundPitch ?? 0,
            vehicle.state.heading,
            vehicle.state.groundRoll ?? 0,
          ),
        )
        .multiply(shadowPlane);
      car.visible = prefs.camera !== 'cockpit';
      ui.setRoute(road);
      setMode('start');
      ui.update(vehicle.state, false, prefs.camera);
      if (writeHistory) history.pushState(null, '', routeUrl(location.href, id));
      renderer.render(world.scene, rig.camera);
      await transitionFrame.reveal();
      succeeded = true;
    } catch (error) {
      sound.suspend();
      // PMREM can throw before its internal cleanup restores the canvas target.
      renderer.setRenderTarget(previousRenderTarget, previousCubeFace, previousMipmap);
      renderer.setViewport(previousViewport);
      renderer.autoClear = previousAutoClear;
      renderer.xr.enabled = previousXr;
      activate(previous);
      time = previousTime;
      cruise = previousCruise;
      pausedReturn = previousPausedReturn;
      settingsReturn = previousSettingsReturn;
      stops.restore(previousStopId);
      document.querySelector('#rest-title')!.textContent = previousTitle;
      resize();
      rig.snap();
      const state = vehicle.renderState(1);
      car.position.copy(state.position);
      car.rotation.y = state.heading;
      effects.update(car, state, 0);
      rig.update(
        state,
        prefs.camera,
        0,
        previousMode === 'rest' ? (stops.restView() ?? eventVisuals.restView(time)) : null,
      );
      world.update(0, state);
      world.prepareEnvironment(renderer);
      ui.setRoute(road);
      if (world.clock) ui.updateTime(world.clock.hour);
      setMode(previousMode === 'driving' ? 'paused' : previousMode);
      if (settingsWereOpen) ui.settings(true);
      history.replaceState(null, '', routeUrl(location.href, road.route.id));
      renderer.render(world.scene, rig.camera);
      await transitionFrame.reveal();
      console.error(error);
      ui.toast('这条路线暂时没准备好，当前风景还在，可以重试');
    } finally {
      switching = false;
      input.clear();
      stepper.clear();
      interpolation = 1;
      ui.switching(false);
      if (document.querySelector<HTMLElement>('#settings-panel')!.hidden)
        ui.focusMode(mode, succeeded ? null : previousFocus);
    }
  }
  window.addEventListener('popstate', () => queueRoute(routeFromSearch(location.search).id, false));
  function action(name: string) {
    if (switching) return;
    if (name.startsWith('time-') && world.clock) {
      const hour = Number(name.slice(5));
      if (Number.isFinite(hour)) {
        pendingHour = hour;
        ui.updateTime(hour);
      }
      return;
    }
    if (name === 'route-coast' || name === 'route-lake') {
      queueRoute(name === 'route-lake' ? 'lake' : 'coast');
      return;
    }
    if (name === 'choose-route') {
      setMode('start');
      sound.suspend();
      return;
    }
    if (graphicsPending && (name === 'start' || name === 'resume' || name === 'close-settings')) {
      const requestedAtFocus = focusRevision;
      void graphicsPreparation
        .then(() => {
          if (requestedAtFocus !== focusRevision || document.hidden) {
            const requestedMode =
              name === 'close-settings'
                ? settingsReturn
                : name === 'resume'
                  ? pausedReturn
                  : 'driving';
            if (name === 'close-settings') ui.settings(false);
            pausedReturn = requestedMode === 'rest' ? 'rest' : 'driving';
            setMode(requestedMode === 'start' ? 'start' : 'paused');
            return;
          }
          action(name);
        })
        .catch(() => ui.toast('画面准备未完成，请重试切换画质'));
      return;
    }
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
      ui.toast(
        cruise
          ? road.route.id === 'lake'
            ? '巡航已开启，沿着湖岸慢慢走'
            : '巡航已开启，交给海岸线吧'
          : '方向盘交还给你',
      );
    }
    if (name === 'camera' && mode === 'driving') {
      prefs.camera = prefs.camera === 'chase' ? 'cockpit' : 'chase';
      rig.snap();
      savePreferences(prefs);
    }
    if (name === 'reset' && mode === 'driving') {
      vehicle.reset();
      effects.clear();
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
    if (
      name === 'interact' &&
      mode === 'driving' &&
      (stops.canInteract(vehicle.state) || scheduler.canInteract(vehicle.state))
    ) {
      stops.enter(vehicle.state);
      vehicle.stop();
      cruise = false;
      setMode('rest');
      sound.cue('rest');
      document.querySelector('#rest-title')!.textContent = stops.active
        ? `${stops.active.title}，坐一会儿。`
        : scheduler.active!.kind === 'coffee'
          ? '一杯咖啡，半刻闲暇。'
          : '把时间交给海风。';
    }
    if (name === 'leave-rest' && mode === 'rest') {
      stops.leave();
      scheduler.finish();
      eventVisuals.sync(null);
      setMode('driving');
      rig.snap();
    }
  }
  let width = 0,
    height = 0,
    pixelRatio = 0;
  function resize() {
    const eco = prefs.quality === 'eco';
    const ratio = Math.min(devicePixelRatio, eco ? 1 : 1.6);
    if (ratio !== pixelRatio) renderer.setPixelRatio(ratio);
    if (width !== innerWidth || height !== innerHeight || ratio !== pixelRatio)
      renderer.setSize(innerWidth, innerHeight);
    width = innerWidth;
    height = innerHeight;
    pixelRatio = ratio;
    renderer.shadowMap.enabled = !eco;
    world.quality(prefs.quality);
    effects.quality(prefs.quality);
    rig.cockpit.quality(prefs.quality);
    postFX.setSize(width, height, ratio);
    const aspect = width / height;
    if (rig.camera.aspect !== aspect) {
      rig.camera.aspect = aspect;
      rig.camera.updateProjectionMatrix();
      rig.cockpit.resize(aspect);
      world.shadows.resize();
    }
  }
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      resize();
    });
  });
  function prepare() {
    graphicsPending++;
    const pending = graphicsPreparation
      .catch(() => {})
      .then(async () => {
        world.prepareEnvironment(renderer);
        await prepareGraphics(renderer, world.scene, rig.camera);
        // Warm the FX chain only when it is active, so the default path adds no extra render/shader work.
        if (postFX.active) postFX.render(world.scene, rig.camera, 0);
        rig.cockpit.prepareMirrors(renderer, world.scene, vehicle.state);
      });
    graphicsPreparation = pending.finally(() => {
      graphicsPending--;
    });
    return graphicsPreparation;
  }
  const loseFocus = () => {
    focusRevision++;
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
  rig.cockpit.update(vehicle.state, cruise, 0);
  world.update(0, vehicle.state);
  initialPreparation = prepare();
  await initialPreparation;
  ui.ready();
  function simulate(fixed: number) {
    world.clock?.advance(fixed, true);
    const selection = chooseInput(
      input.read(),
      cruise,
      cruise ? cruiseInput(vehicle.state, road) : { throttle: 0, brake: 0, steer: 0 },
    );
    cruise = selection.cruise;
    vehicle.update(selection.input, fixed);
    const impact = vehicle.consumeImpact();
    if (impact > 0) {
      sound.impact(impact);
      rig.impact(impact);
    }
    scheduler.update(fixed, vehicle.state, false, eventVisuals.visible(rig.camera));
    eventVisuals.sync(scheduler.active);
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
          route: road.route.id,
          carSkin: car.userData.skin as RouteId,
          hour: world.clock?.hour ?? road.route.initialHour,
          restingStop: stops.active?.id ?? null,
          position: vehicle.state.position.toArray(),
          cameraPosition: rig.camera.position.toArray(),
          cruise,
          speed: vehicle.state.speed,
          heading: vehicle.state.heading,
          offset: road.nearest(vehicle.state.position).offset,
          distance: vehicle.state.distance,
          roadLength: road.length,
          graphicsPending,
          switching,
          cachedRoutes: [...scenes.keys()],
          sceneCacheLimit,
          interpolation,
          event: scheduler.active && {
            kind: scheduler.active.kind,
            age: scheduler.active.age,
            anchor: scheduler.active.anchorDistance,
          },
          remaining: scheduler.remaining,
          fps: frames.length / (frames.reduce((a, b) => a + b, 0) / 1000),
          frameMs: frameTimings(),
          calls: renderer.info.render.calls,
          staticBatches: world.staticBatches,
          landscape: world.landscape,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          prefs: { ...prefs },
          input: input.read(),
          physics: {
            velocity: vehicle.state.velocity.toArray(),
            slip: vehicle.state.slip,
            pitch: vehicle.state.pitch,
            roll: vehicle.state.roll,
            impact: vehicle.state.impact,
            groundPitch: vehicle.state.groundPitch,
            groundRoll: vehicle.state.groundRoll,
            obstacles: world.physics.obstacleCount,
            activeObstacles: world.physics.activeCount,
          },
          lighting: {
            headlights: 2,
            streetlights: world.lighting.streetlights.map((l) => l.intensity),
          },
          cockpit: {
            ...rig.cockpit.readings,
            visible: rig.dashboard.visible,
            mirrorSize: [rig.cockpit.mirrorTarget.width, rig.cockpit.mirrorTarget.height],
          },
        }),
        force: (kind: EventKind) => {
          scheduler.force(kind, vehicle.state);
          eventVisuals.sync(scheduler.active);
        },
        stop: (id: string) => {
          const stop = road.route.stops.find((s) => s.id === id);
          if (stop) {
            vehicle.teleport(stop.fraction * road.length, stop.offset);
            effects.clear();
            cruise = false;
            rig.snap();
          }
        },
        visit: () => {
          if (scheduler.active) {
            const r = road.sample(
              scheduler.active.anchorDistance - (scheduler.active.interactive ? 0 : 120),
              scheduler.active.interactive ? 14 : 2.5,
            );
            vehicle.teleport(r.distance, scheduler.active.interactive ? 14 : 2.5);
            effects.clear();
            cruise = false;
            rig.snap();
          }
        },
        teleport: (distance: number, offset = 2.5) => {
          vehicle.teleport(distance, offset);
          effects.clear();
          rig.snap();
        },
        advance: (seconds: number) => {
          if (mode === 'driving')
            for (let i = 0; i < Math.min(seconds, 400) * 60; i++) simulate(1 / 60);
        },
        action,
      },
    });
  const shadowNear = createRoadSample();
  const shadowRotation = new T.Euler(0, 0, 0, 'YXZ'),
    shadowPlane = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
  let last = performance.now(),
    uiTime = 0;
  renderer.setAnimationLoop((now) => {
    frames.push(now - last);
    if (frames.length > 180) frames.shift();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (switching) return;
    if (pendingHour !== undefined) {
      world.clock?.setHour(pendingHour);
      pendingHour = undefined;
      scheduler.update(0, vehicle.state, false, eventVisuals.visible(rig.camera));
      eventVisuals.sync(scheduler.active);
    }
    if (mode !== 'paused') time += dt;
    if (mode === 'rest' && !document.hidden) world.clock?.advance(dt, true);
    if (mode === 'driving') interpolation = stepper.advance(dt, simulate);
    const state = vehicle.renderState(interpolation);
    car.position.copy(state.position);
    car.rotation.y = state.heading;
    contactShadow.position.copy(state.position);
    contactShadow.position.y =
      road.groundHeight(state.position, road.nearest(state.position, shadowNear)) + 0.022;
    contactShadow.quaternion
      .setFromEuler(
        shadowRotation.set(state.groundPitch ?? 0, state.heading, state.groundRoll ?? 0),
      )
      .multiply(shadowPlane);
    car.visible = prefs.camera !== 'cockpit' || mode === 'rest';
    effects.update(car, state, mode === 'driving' ? dt : 0);
    const restView = mode === 'rest' ? (stops.restView() ?? eventVisuals.restView(time)) : null;
    rig.update(state, prefs.camera, dt, restView);
    if (rig.dashboard.visible) rig.cockpit.update(state, cruise, mode === 'paused' ? 0 : dt);
    world.update(mode === 'paused' ? 0 : dt, state);
    world.prepareEnvironment(renderer);
    sound.update(mode === 'driving' ? state.speed : 0, time);
    eventVisuals.sync(scheduler.active);
    eventVisuals.update(time);
    uiTime += dt;
    if (uiTime > 0.1) {
      ui.update(state, cruise, prefs.camera);
      if (world.clock) {
        ui.updateTime(world.clock.hour);
        if (rig.dashboard.visible) rig.cockpit.updateClock(world.clock.hour);
      }
      uiTime = 0;
      const event = scheduler.active,
        near = event && event.position.distanceTo(state.position) < (event.interactive ? 110 : 150);
      const stop = stops.nearby(state);
      ui.hint(
        mode === 'driving'
          ? stop
            ? `${stop.title} · 可以歇一会儿`
            : near
              ? event.title
              : null
          : null,
        stops.canInteract(state) || scheduler.canInteract(state),
      );
      if (near && event !== notifiedEncounter) {
        if (event.kind === 'birds' || event.kind === 'dolphins') sound.cue(event.kind);
        notifiedEncounter = event;
      }
    }
    if (mode === 'driving' && !document.hidden)
      rig.cockpit.renderMirror(renderer, world.scene, state, dt);
    postFX.render(world.scene, rig.camera, mode === 'paused' ? 0 : dt);
  });
}
void boot().catch((error) => {
  document.querySelector('#app')!.innerHTML =
    '<section style="padding:10%;font-family:sans-serif;color:#253f35"><h1>暂时没能打开海岸</h1><p>请使用支持 WebGL 2 的浏览器，并开启硬件加速后刷新。</p></section>';
  console.error(error);
});
