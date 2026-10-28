import type { CameraMode, Quality } from '../config';
import type { VehicleState } from '../driving/driving';
import { Road } from '../world/road';
import { REGION_LABELS, ROUTES } from '../world/routes';
import { clockText } from '../world/day-night';
import { Gauge, Camera, RotateCcw, Settings, Pause } from 'lucide';
export type AppMode = 'start' | 'driving' | 'paused' | 'rest';
export interface Preferences {
  environment: number;
  engine: number;
  quality: Quality;
  camera: CameraMode;
  events: boolean;
}
export function preferences(): Preferences {
  const defaults: Preferences = {
    environment: 0.45,
    engine: 0.25,
    quality: 'eco',
    camera: 'chase',
    events: true,
  };
  try {
    const saved = JSON.parse(localStorage.getItem('sunset-coast.preferences') ?? '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults;
    return {
      environment:
        typeof saved.environment === 'number'
          ? Math.max(0, Math.min(1, saved.environment))
          : defaults.environment,
      engine:
        typeof saved.engine === 'number' ? Math.max(0, Math.min(1, saved.engine)) : defaults.engine,
      quality:
        saved.quality === 'eco' || saved.quality === 'standard' ? saved.quality : defaults.quality,
      camera: saved.camera === 'cockpit' ? 'cockpit' : 'chase',
      events: typeof saved.events === 'boolean' ? saved.events : true,
    };
  } catch {
    return defaults;
  }
}
export function savePreferences(p: Preferences) {
  try {
    localStorage.setItem('sunset-coast.preferences', JSON.stringify(p));
  } catch {
    /* Session preferences still work when storage is unavailable. */
  }
}
/** Render a Lucide icon node (array of [tag, attrs]) to inline SVG child markup. */
const iconMarkup = (node: typeof Gauge) =>
  node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('');
const icons = {
  cruise: iconMarkup(Gauge),
  camera: iconMarkup(Camera),
  reset: iconMarkup(RotateCcw),
  settings: iconMarkup(Settings),
  pause: iconMarkup(Pause),
};
const svg = (name: keyof typeof icons) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
export class UI {
  readonly map = document.createElement('canvas');
  private readonly mapBackground = document.createElement('canvas');
  private mapContext: CanvasRenderingContext2D;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private readonly hud: Record<string, HTMLElement>;
  private readonly settingsPanel: HTMLElement;
  private returnFocus: HTMLElement | null = null;
  private readonly backgroundInert = new Map<HTMLElement, boolean>();
  private lastCruise?: boolean;
  private lastCamera?: CameraMode;
  private lastMapX = NaN;
  private lastMapY = NaN;
  private mapScale = 0.19;
  private mapCenterX = 0;
  private mapCenterZ = 0;
  constructor(
    public road: Road,
    prefs: Preferences,
    action: (name: string) => void,
    setting: (key: keyof Preferences, value: number | string | boolean) => void,
  ) {
    const route = road.route;
    const picker = `<div class="route-picker" role="group" aria-label="选择漫游路线">${Object.values(
      ROUTES,
    )
      .map(
        (r) =>
          `<button data-action="route-${r.id}" aria-pressed="${r.id === route.id}"><strong>${r.name}</strong><small>${r.id === 'coast' ? '海风 · 灯塔 · 固定黄昏' : '树林 · 缓坡 · 日夜流转'}</small></button>`,
      )
      .join('')}</div>`;
    document.querySelector('#app')!.innerHTML = `
      <div class="film" aria-hidden="true"></div>
      <header class="topbar"><a class="brand" href="#" aria-label="慢岸 Sunset Coast"><span class="brand-mark">≈</span><span>慢岸<small>SUNSET COAST</small></span></a><div class="location"><span class="sun-symbol">☀</span><div><span id="location-name">${route.name}</span><small>${route.dynamicTime ? '08:00 · 湖畔清晨' : '18:42 · 晴 · 24°C'}</small></div><span class="live-dot"></span></div></header>
      <section id="welcome" class="welcome"><span class="eyebrow">A LITTLE ESCAPE, JUST FOR YOU</span><h1>慢一点，<br/>也没关系。</h1><p>${route.description}</p><button class="primary" data-action="start" disabled aria-busy="true">${route.id === 'lake' ? '正在准备湖风…' : '正在准备海风…'}</button>${picker}<div class="start-note">没有终点，只有沿途的风景。</div></section>
      <aside class="route-card"><div class="route-heading"><span id="route-name">${route.name}</span><span class="tiny" id="route-code">${route.code}</span></div><div id="route-map"></div><div class="route-footer"><span id="region">${REGION_LABELS[road.region(0)]}</span><span id="route-length">${(road.length / 1000).toFixed(1)} km 环线</span></div></aside>
      <div class="speed-panel"><div class="speed-value"><span id="speed">00</span><span class="speed-unit">km/h</span></div><div class="drive-status"><span id="gear">N</span><span id="drive-label">准备出发</span><span class="status-dot"></span></div><div class="journey">这段旅程 <span id="distance">0.00</span> km</div></div>
      <div class="drive-ui"><div id="event-hint" class="event-hint" hidden><span id="event-label"></span><button data-action="interact" id="interact" hidden>歇一会儿 <kbd>E</kbd></button></div><nav class="toolbar" aria-label="驾驶控制">
        <button data-action="cruise" id="cruise-btn" aria-label="自动巡航" title="自动巡航 (P)">${svg('cruise')}<span>自动巡航</span><kbd>P</kbd></button>
        <button data-action="camera" id="camera-btn" aria-label="切换视角" title="切换视角 (C)">${svg('camera')}<span>切换视角</span></button>
        <span class="divider"></span><button data-action="reset" aria-label="返回公路" title="返回公路 (R)">${svg('reset')}</button><button data-action="settings" aria-label="声音与画面" title="声音与画面">${svg('settings')}</button><button data-action="pause" aria-label="暂停驾驶" title="暂停 (Esc)">${svg('pause')}</button>
      </nav><div class="keyboard-help"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 或方向键驾驶 <span>·</span> 随时开启巡航，看看风景</div></div>
      <div class="touch-controls"><div class="touch-steer"><button data-drive="a" aria-label="向左转向">‹</button><button data-drive="d" aria-label="向右转向">›</button></div><div class="touch-pedals"><button data-drive="s" aria-label="刹车与倒车">刹车<small>停稳后倒车</small></button><button data-drive="w" class="accelerator" aria-label="加速">油门</button></div></div>
      <div class="portrait-note">横过来，让海岸更宽一点 ↻</div><div id="toast" role="status" class="toast" hidden></div>
      <section id="pause-panel" class="modal-wrap" hidden><div class="modal"><span class="eyebrow">TAKE YOUR TIME</span><h2>在这里，停一会儿。</h2><p>${route.id === 'lake' ? '湖水和树林都在，旅程随时继续。' : '海风还在，旅程随时继续。'}</p><button class="primary" data-action="resume">继续驾驶 <span>→</span></button><button class="text-button" data-action="settings">声音与画面</button><button class="text-button" data-action="choose-route">更换路线</button></div></section>
      <section id="rest-panel" class="rest-panel" hidden><span class="eyebrow">${route.id === 'lake' ? 'A MOMENT BY THE LAKE' : 'A MOMENT BY THE SEA'}</span><h2 id="rest-title">把时间交给海风。</h2><p>不用赶路。想出发的时候，再出发。</p><button class="primary" data-action="leave-rest">继续驾驶 <span>→</span></button><button id="rest-settings" class="text-button" data-action="settings" ${route.dynamicTime ? '' : 'hidden'}>声音与画面</button></section>
      <section id="settings-panel" class="modal-wrap" hidden><div class="modal settings"><button class="close" data-action="close-settings" aria-label="关闭设置">×</button><span class="eyebrow">MAKE YOURSELF AT HOME</span><h2>调到舒服就好。</h2><label><span id="environment-label">${route.id === 'lake' ? '湖风与环境声' : '海风与环境声'}</span> <input id="environment" aria-label="海风与环境声音量" type="range" min="0" max="1" step="0.05" value="${prefs.environment}"/></label><label>车辆声音 <input id="engine" aria-label="车辆声音音量" type="range" min="0" max="1" step="0.05" value="${prefs.engine}"/></label><label>画面质量 <select id="quality"><option value="standard">标准 · 更细腻</option><option value="eco">省电 · 更轻盈</option></select></label><label>沿途偶遇 <input id="events" type="checkbox" ${prefs.events ? 'checked' : ''}/></label><div class="time-settings" ${route.dynamicTime ? '' : 'hidden'}><label>湖畔时间 <output id="lake-time">08:00</output><input id="lake-time-range" aria-label="湖畔时间" type="range" min="0" max="23.99" step="0.25" value="8" ${route.dynamicTime ? '' : 'disabled'}/></label><div class="time-presets">${[
        [6, '清晨'],
        [14, '午后'],
        [18, '日落'],
        [22, '夜晚'],
      ]
        .map(
          ([h, label]) =>
            `<button data-action="time-${h}" ${route.dynamicTime ? '' : 'disabled'}>${label}</button>`,
        )
        .join(
          '',
        )}</div><p>30 分钟走过一昼夜，选定时刻后继续流逝。</p></div><p class="settings-footnote">偏好会保存在这台设备上。</p></div></section>
      <footer class="signature">放空一会儿。 <span>STAY A LITTLE LONGER</span></footer>`;
    document.querySelectorAll<HTMLElement>('[data-action]').forEach((el) =>
      el.addEventListener('click', () => {
        action(el.dataset.action!);
      }),
    );
    document
      .querySelector('#lake-time-range')
      ?.addEventListener('input', (e) => action(`time-${(e.target as HTMLInputElement).value}`));
    document.querySelector('.brand')!.addEventListener('click', (e) => {
      e.preventDefault();
      action('pause');
    });
    (document.querySelector('#quality') as HTMLSelectElement).value = prefs.quality;
    for (const key of ['environment', 'engine', 'quality', 'events'] as const) {
      document.querySelector(`#${key}`)!.addEventListener('input', (e) => {
        const target = e.target as HTMLInputElement;
        setting(
          key,
          key === 'events'
            ? target.checked
            : key === 'quality'
              ? target.value
              : Number(target.value),
        );
      });
    }
    this.hud = Object.fromEntries(
      ['speed', 'gear', 'drive-label', 'distance', 'cruise-btn', 'camera-btn', 'region'].map(
        (id) => [id, document.querySelector<HTMLElement>(`#${id}`)!],
      ),
    );
    this.settingsPanel = document.querySelector<HTMLElement>('#settings-panel')!;
    this.settingsPanel.setAttribute('role', 'dialog');
    this.settingsPanel.setAttribute('aria-modal', 'true');
    this.settingsPanel.setAttribute('aria-label', '声音与画面设置');
    this.settingsPanel.tabIndex = -1;
    this.settingsPanel.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const controls = this.settingsControls();
      const first = controls[0],
        last = controls.at(-1);
      if (!first || !last) {
        event.preventDefault();
        this.settingsPanel.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (
        (!event.shiftKey && document.activeElement === last) ||
        !this.settingsPanel.contains(document.activeElement)
      ) {
        event.preventDefault();
        first.focus();
      }
    });
    this.map.width = 280;
    this.map.height = 210;
    this.mapBackground.width = this.map.width;
    this.mapBackground.height = this.map.height;
    this.mapContext = this.map.getContext('2d')!;
    document.querySelector('#route-map')!.append(this.map);
    this.drawRoute();
  }
  private drawRoute() {
    const road = this.road,
      route = road.route;
    this.lastMapX = this.lastMapY = NaN;
    const xs = road.points.map((p) => p.x),
      zs = road.points.map((p) => p.z);
    this.mapCenterX = (Math.min(...xs) + Math.max(...xs)) / 2;
    this.mapCenterZ = (Math.min(...zs) + Math.max(...zs)) / 2;
    this.mapScale = Math.min(
      240 / (Math.max(...xs) - Math.min(...xs)),
      175 / (Math.max(...zs) - Math.min(...zs)),
    );
    this.map.setAttribute('aria-label', `${route.name}路线和当前位置`);
    const path = new Path2D();
    road.points.forEach((p, i) => {
      const [x, y] = this.mapPoint(p.x, p.z);
      if (!i) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
    const ctx = this.mapBackground.getContext('2d')!;
    ctx.clearRect(0, 0, this.map.width, this.map.height);
    ctx.fillStyle = 'rgba(139,165,133,.11)';
    ctx.fill(path);
    ctx.strokeStyle = 'rgba(240,226,191,.24)';
    ctx.lineWidth = 5;
    ctx.stroke(path);
    ctx.strokeStyle = '#d9cfab';
    ctx.lineWidth = 1.3;
    ctx.stroke(path);
  }
  ready() {
    const start = document.querySelector<HTMLButtonElement>('[data-action="start"]')!;
    start.disabled = false;
    start.removeAttribute('aria-busy');
    start.innerHTML = '开始驾驶 <span>↗</span>';
  }
  switching(active: boolean, name = this.road.route.name) {
    const start = document.querySelector<HTMLButtonElement>('[data-action="start"]')!;
    document.body.dataset.switching = String(active);
    document
      .querySelectorAll<HTMLButtonElement>('.route-picker button')
      .forEach((button) => (button.disabled = active));
    if (active) {
      start.disabled = true;
      start.setAttribute('aria-busy', 'true');
      start.textContent = `正在前往${name}…`;
    } else this.ready();
  }
  setRoute(road: Road) {
    this.road = road;
    const route = road.route;
    const text = (selector: string, value: string) => {
      document.querySelector(selector)!.textContent = value;
    };
    text('#location-name', route.name);
    text('#route-name', route.name);
    text('#route-code', route.code);
    text('#route-length', `${(road.length / 1000).toFixed(1)} km 环线`);
    text('#welcome p', route.description);
    text('#region', REGION_LABELS[road.region(0)]);
    text(
      '#pause-panel p',
      route.id === 'lake' ? '湖水和树林都在，旅程随时继续。' : '海风还在，旅程随时继续。',
    );
    text(
      '#rest-panel .eyebrow',
      route.id === 'lake' ? 'A MOMENT BY THE LAKE' : 'A MOMENT BY THE SEA',
    );
    text('#environment-label', route.id === 'lake' ? '湖风与环境声' : '海风与环境声');
    document.querySelector<HTMLElement>('#rest-settings')!.hidden = !route.dynamicTime;
    document.querySelector<HTMLElement>('.time-settings')!.hidden = !route.dynamicTime;
    document
      .querySelectorAll<HTMLInputElement | HTMLButtonElement>(
        '.time-settings input, .time-settings button',
      )
      .forEach((control) => (control.disabled = !route.dynamicTime));
    document
      .querySelectorAll<HTMLButtonElement>('.route-picker button')
      .forEach((button) =>
        button.setAttribute('aria-pressed', String(button.dataset.action === `route-${route.id}`)),
      );
    if (route.dynamicTime) this.updateTime(route.initialHour);
    else {
      text('.sun-symbol', '☀');
      text('.location small', '18:42 · 晴 · 24°C');
    }
    this.hint(null);
    this.drawRoute();
    this.lastCruise = undefined;
  }
  updateTime(hour: number) {
    const symbol = document.querySelector('.sun-symbol');
    if (symbol) symbol.textContent = hour >= 6 && hour < 19 ? '☀' : '☾';
    const label = document.querySelector('#lake-time');
    if (label) label.textContent = clockText(hour);
    const location = document.querySelector('.location small');
    if (location) location.textContent = `${clockText(hour)} · 湖畔漫游`;
    const slider = document.querySelector<HTMLInputElement>('#lake-time-range');
    if (slider && document.activeElement !== slider) slider.value = String(hour);
  }
  private mapPoint(x: number, z: number) {
    return [
      140 + (x - this.mapCenterX) * this.mapScale,
      105 + (z - this.mapCenterZ) * this.mapScale,
    ];
  }
  mode(mode: AppMode) {
    document.body.dataset.mode = mode;
    document.querySelector<HTMLElement>('#welcome')!.hidden = mode !== 'start';
    document.querySelector<HTMLElement>('#pause-panel')!.hidden = mode !== 'paused';
    document.querySelector<HTMLElement>('#rest-panel')!.hidden = mode !== 'rest';
  }
  focusMode(mode: AppMode, preferred: Element | null = null) {
    const available = (node: Element | null): node is HTMLElement =>
      node instanceof HTMLElement &&
      node.isConnected &&
      node.tabIndex >= 0 &&
      !node.closest('[hidden], [inert]') &&
      !node.hasAttribute('disabled');
    const action =
      mode === 'start'
        ? 'start'
        : mode === 'rest'
          ? 'leave-rest'
          : mode === 'paused'
            ? 'resume'
            : 'pause';
    const target = available(preferred)
      ? preferred
      : document.querySelector<HTMLElement>(`[data-action="${action}"]`);
    if (available(target)) target.focus({ preventScroll: true });
  }
  update(state: VehicleState, cruise: boolean, camera: CameraMode) {
    if (camera !== this.lastCamera) {
      document.body.dataset.camera = camera;
      this.hud['camera-btn'].setAttribute('aria-pressed', String(camera === 'cockpit'));
      this.lastCamera = camera;
    }
    this.text(
      'speed',
      Math.round(Math.abs(state.speed) * 3.6)
        .toString()
        .padStart(2, '0'),
    );
    this.text('gear', state.speed < -0.1 ? 'R' : state.speed > 0.1 ? 'D' : 'N');
    this.text('drive-label', cruise ? '自在巡航中' : '随心驾驶');
    this.text('distance', (state.distance / 1000).toFixed(2));
    if (cruise !== this.lastCruise) {
      this.hud['cruise-btn'].classList.toggle('active', cruise);
      this.hud['cruise-btn'].setAttribute('aria-pressed', String(cruise));
      this.lastCruise = cruise;
    }
    this.text('region', REGION_LABELS[this.road.region(state.roadDistance)]);
    const [x, y] = this.mapPoint(state.position.x, state.position.z);
    if (Math.abs(x - this.lastMapX) < 0.1 && Math.abs(y - this.lastMapY) < 0.1) return;
    this.lastMapX = x;
    this.lastMapY = y;
    const ctx = this.mapContext;
    ctx.clearRect(0, 0, 280, 210);
    ctx.drawImage(this.mapBackground, 0, 0);
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244,208,140,.2)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe4aa';
    ctx.fill();
  }
  settings(show: boolean) {
    if (show === !this.settingsPanel.hidden) return;
    this.settingsPanel.hidden = !show;
    if (show) {
      this.returnFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const background = Array.from(document.querySelector<HTMLElement>('#app')!.children);
      const world = document.querySelector<HTMLElement>('#world');
      if (world) background.push(world);
      for (const node of background) {
        if (!(node instanceof HTMLElement) || node === this.settingsPanel) continue;
        this.backgroundInert.set(node, node.inert);
        node.inert = true;
      }
      (this.settingsControls()[0] ?? this.settingsPanel).focus();
    } else {
      for (const [node, inert] of this.backgroundInert) node.inert = inert;
      this.backgroundInert.clear();
      if (this.returnFocus?.isConnected) this.returnFocus.focus();
      this.returnFocus = null;
    }
  }
  private settingsControls() {
    return Array.from(
      this.settingsPanel.querySelectorAll<HTMLElement>(
        'button, input, select, a[href], [tabindex]',
      ),
    ).filter(
      (element) => !element.hidden && element.tabIndex >= 0 && !element.hasAttribute('disabled'),
    );
  }
  private text(id: string, value: string) {
    if (this.hud[id].textContent !== value) this.hud[id].textContent = value;
  }
  hint(text: string | null, interactive = false) {
    document.querySelector<HTMLElement>('#event-hint')!.hidden = !text;
    document.querySelector('#event-label')!.textContent = text ?? '';
    document.querySelector<HTMLElement>('#interact')!.hidden = !interactive;
  }
  toast(message: string) {
    const el = document.querySelector<HTMLElement>('#toast')!;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }
}
