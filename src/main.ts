import * as T from 'three';
import { Road } from './road';
import { Vehicle, FixedStepper, chooseInput, cruiseInput } from './driving';
import { carModel } from './models';
import { Input } from './input';
import { World } from './world';
import { CameraRig } from './camera';
import { Ambience } from './audio';
import { UI, preferences, savePreferences, type AppMode } from './ui';
import './style.css';

function boot() {
  const road = new Road(), vehicle = new Vehicle(road), world = new World(road), rig = new CameraRig(), sound = new Ambience(), prefs = preferences();
  const renderer = new T.WebGLRenderer({ canvas: document.querySelector<HTMLCanvasElement>('#world')!, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = T.SRGBColorSpace; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const car = carModel(); world.scene.add(car, rig.camera);
  let mode: AppMode = 'start', cruise = false, settingsReturn: AppMode = 'paused', time = 0;
  const stepper = new FixedStepper();
  const ui = new UI(road, prefs, action, (key, value) => {
    Object.assign(prefs, { [key]: value }); savePreferences(prefs); sound.volumes(prefs.environment, prefs.engine); if (key === 'quality') resize();
  });
  const input = new Input(key => {
    if (key === 'escape') { if (!document.querySelector<HTMLElement>('#settings-panel')!.hidden) action('close-settings'); else action('pause'); }
    if (mode !== 'driving') return;
    const mapping: Record<string, string> = { p: 'cruise', c: 'camera', r: 'reset', e: 'interact' }; if (mapping[key]) action(mapping[key]);
  });
  function setMode(next: AppMode) { mode = next; input.clear(); stepper.clear(); ui.mode(mode); }
  async function resumeAudio() { sound.volumes(prefs.environment, prefs.engine); if (!await sound.start(rig.camera)) ui.toast('声音暂不可用，你仍可以继续驾驶'); }
  function action(name: string) {
    if (name === 'start' || name === 'resume') { setMode('driving'); void resumeAudio(); }
    if (name === 'pause') { if (mode === 'driving') { setMode('paused'); sound.suspend(); } else if (mode === 'paused') { setMode('driving'); void resumeAudio(); } }
    if (name === 'cruise' && mode === 'driving') { cruise = !cruise; ui.toast(cruise ? '巡航已开启，交给海岸线吧' : '方向盘交还给你'); }
    if (name === 'camera') { prefs.camera = prefs.camera === 'chase' ? 'cockpit' : 'chase'; rig.snap(); savePreferences(prefs); }
    if (name === 'reset') { vehicle.reset(); cruise = false; rig.snap(); ui.toast('已回到公路，慢慢出发'); }
    if (name === 'settings') { settingsReturn = mode; if (mode === 'driving') setMode('paused'); sound.suspend(); ui.settings(true); }
    if (name === 'close-settings') { ui.settings(false); setMode(settingsReturn); if (mode === 'driving' || mode === 'rest') void resumeAudio(); }
  }
  function resize() { const eco = prefs.quality === 'eco'; renderer.setPixelRatio(Math.min(devicePixelRatio, eco ? 1 : 1.6)); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = !eco; world.quality(prefs.quality); rig.camera.aspect = innerWidth / innerHeight; rig.camera.updateProjectionMatrix(); }
  window.addEventListener('resize', resize);
  const loseFocus = () => { if (mode === 'driving') { setMode('paused'); sound.suspend(); } };
  window.addEventListener('blur', loseFocus); document.addEventListener('visibilitychange', () => { if (document.hidden) loseFocus(); });
  resize(); ui.mode(mode);
  let last = performance.now(), uiTime = 0;
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (mode !== 'paused') time += dt;
    if (mode === 'driving') stepper.advance(dt, fixed => { const selection = chooseInput(input.read(), cruise, cruise ? cruiseInput(vehicle.state, road) : { throttle: 0, brake: 0, steer: 0 }); cruise = selection.cruise; vehicle.update(selection.input, fixed); });
    const state = vehicle.state; car.position.copy(state.position); car.rotation.y = state.heading; car.visible = prefs.camera !== 'cockpit';
    for (const wheel of car.userData.wheels as T.Mesh[]) wheel.rotation.x = state.distance / 0.38;
    rig.update(state, prefs.camera, dt); world.update(mode === 'paused' ? 0 : dt, state.position); sound.update(mode === 'driving' ? state.speed : 0, time);
    uiTime += dt; if (uiTime > 0.1) { ui.update(state, cruise, prefs.camera); uiTime = 0; }
    renderer.render(world.scene, rig.camera);
  });
}
try { boot(); } catch (error) { document.querySelector('#app')!.innerHTML = '<section style="padding:10%;font-family:sans-serif;color:#253f35"><h1>暂时没能打开海岸</h1><p>请使用支持 WebGL 2 的浏览器，并开启硬件加速后刷新。</p></section>'; console.error(error); }
