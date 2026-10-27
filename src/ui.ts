import type { CameraMode, Quality } from './config';
import type { VehicleState } from './driving';
import { Road } from './road';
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
    quality: matchMedia('(pointer:coarse)').matches ? 'eco' : 'standard',
    camera: 'chase',
    events: true,
  };
  try {
    const saved = JSON.parse(localStorage.getItem('sunset-coast.preferences') ?? '{}');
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
const icons = {
  cruise: '<path d="M4 16a8 8 0 1 1 16 0M12 12l4-4M5 16h14"/><circle cx="12" cy="12" r="1"/>',
  camera:
    '<rect x="3" y="6" width="18" height="13" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M8 6l1-3h6l1 3"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
};
const svg = (name: keyof typeof icons) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
export class UI {
  readonly map = document.createElement('canvas');
  private mapContext: CanvasRenderingContext2D;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private path: Path2D;
  constructor(
    readonly road: Road,
    prefs: Preferences,
    action: (name: string) => void,
    setting: (key: keyof Preferences, value: number | string | boolean) => void,
  ) {
    document.querySelector('#app')!.innerHTML = `
      <div class="film" aria-hidden="true"></div>
      <header class="topbar"><a class="brand" href="#" aria-label="慢岸 Sunset Coast"><span class="brand-mark">≈</span><span>慢岸<small>SUNSET COAST</small></span></a><div class="location"><span class="sun-symbol">☀</span><div>黄昏海岸<small>18:42 · 晴 · 24°C</small></div><span class="live-dot"></span></div></header>
      <section id="welcome" class="welcome"><span class="eyebrow">A LITTLE ESCAPE, JUST FOR YOU</span><h1>慢一点，<br/>也没关系。</h1><p>沿着海岸，开一段没有目的地的旅程。<br/>把匆忙留在身后，让晚风陪你一会儿。</p><button class="primary" data-action="start" disabled aria-busy="true">正在准备海风…</button><div class="start-note">没有终点，只有沿途的风景。</div></section>
      <aside class="route-card"><div class="route-heading"><span>沿海漫游</span><span class="tiny">COASTLINE 01</span></div><div id="route-map"></div><div class="route-footer"><span id="region">海岸公路</span><span>${(road.length / 1000).toFixed(1)} km 环线</span></div></aside>
      <div class="speed-panel"><div class="speed-value"><span id="speed">00</span><span class="speed-unit">km/h</span></div><div class="drive-status"><span id="gear">N</span><span id="drive-label">准备出发</span><span class="status-dot"></span></div><div class="journey">这段旅程 <span id="distance">0.00</span> km</div></div>
      <div class="drive-ui"><div id="event-hint" class="event-hint" hidden><span id="event-label"></span><button data-action="interact" id="interact" hidden>歇一会儿 <kbd>E</kbd></button></div><nav class="toolbar" aria-label="驾驶控制">
        <button data-action="cruise" id="cruise-btn" aria-label="自动巡航" title="自动巡航 (P)">${svg('cruise')}<span>自动巡航</span><kbd>P</kbd></button>
        <button data-action="camera" id="camera-btn" aria-label="切换视角" title="切换视角 (C)">${svg('camera')}<span>切换视角</span></button>
        <span class="divider"></span><button data-action="reset" aria-label="返回公路" title="返回公路 (R)">${svg('reset')}</button><button data-action="settings" aria-label="声音与画面" title="声音与画面">${svg('settings')}</button><button data-action="pause" aria-label="暂停驾驶" title="暂停 (Esc)">${svg('pause')}</button>
      </nav><div class="keyboard-help"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 或方向键驾驶 <span>·</span> 随时开启巡航，看看风景</div></div>
      <div class="touch-controls"><div class="touch-steer"><button data-drive="a" aria-label="向左转向">‹</button><button data-drive="d" aria-label="向右转向">›</button></div><div class="touch-pedals"><button data-drive="s" aria-label="刹车与倒车">刹车<small>停稳后倒车</small></button><button data-drive="w" class="accelerator" aria-label="加速">油门</button></div></div>
      <div class="portrait-note">横过来，让海岸更宽一点 ↻</div><div id="toast" role="status" class="toast" hidden></div>
      <section id="pause-panel" class="modal-wrap" hidden><div class="modal"><span class="eyebrow">TAKE YOUR TIME</span><h2>在这里，停一会儿。</h2><p>海风还在，旅程随时继续。</p><button class="primary" data-action="resume">继续驾驶 <span>→</span></button><button class="text-button" data-action="settings">声音与画面</button></div></section>
      <section id="rest-panel" class="rest-panel" hidden><span class="eyebrow">A MOMENT BY THE SEA</span><h2 id="rest-title">把时间交给海风。</h2><p>不用赶路。想出发的时候，再出发。</p><button class="primary" data-action="leave-rest">继续驾驶 <span>→</span></button></section>
      <section id="settings-panel" class="modal-wrap" hidden><div class="modal settings"><button class="close" data-action="close-settings" aria-label="关闭设置">×</button><span class="eyebrow">MAKE YOURSELF AT HOME</span><h2>调到舒服就好。</h2><label>海风与环境声 <input id="environment" aria-label="海风与环境声音量" type="range" min="0" max="1" step="0.05" value="${prefs.environment}"/></label><label>车辆声音 <input id="engine" aria-label="车辆声音音量" type="range" min="0" max="1" step="0.05" value="${prefs.engine}"/></label><label>画面质量 <select id="quality"><option value="standard">标准 · 更细腻</option><option value="eco">省电 · 更轻盈</option></select></label><label>沿途偶遇 <input id="events" type="checkbox" ${prefs.events ? 'checked' : ''}/></label><p class="settings-footnote">偏好会保存在这台设备上。</p></div></section>
      <footer class="signature">放空一会儿。 <span>STAY A LITTLE LONGER</span></footer>`;
    document.querySelectorAll<HTMLElement>('[data-action]').forEach((el) =>
      el.addEventListener('click', () => {
        action(el.dataset.action!);
        el.blur();
      }),
    );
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
    this.map.width = 280;
    this.map.height = 210;
    this.map.setAttribute('aria-label', '环岛路线和当前位置');
    this.mapContext = this.map.getContext('2d')!;
    document.querySelector('#route-map')!.append(this.map);
    this.path = new Path2D();
    road.points.forEach((p, i) => {
      const [x, y] = this.mapPoint(p.x, p.z);
      if (!i) this.path.moveTo(x, y);
      else this.path.lineTo(x, y);
    });
    this.path.closePath();
  }
  ready() {
    const start = document.querySelector<HTMLButtonElement>('[data-action="start"]')!;
    start.disabled = false;
    start.removeAttribute('aria-busy');
    start.innerHTML = '开始驾驶 <span>↗</span>';
  }
  private mapPoint(x: number, z: number) {
    return [140 + x * 0.19, 105 + z * 0.19];
  }
  mode(mode: AppMode) {
    document.body.dataset.mode = mode;
    document.querySelector<HTMLElement>('#welcome')!.hidden = mode !== 'start';
    document.querySelector<HTMLElement>('#pause-panel')!.hidden = mode !== 'paused';
    document.querySelector<HTMLElement>('#rest-panel')!.hidden = mode !== 'rest';
  }
  update(state: VehicleState, cruise: boolean, camera: CameraMode) {
    document.querySelector('#speed')!.textContent = Math.round(Math.abs(state.speed) * 3.6)
      .toString()
      .padStart(2, '0');
    document.querySelector('#gear')!.textContent =
      state.speed < -0.1 ? 'R' : state.speed > 0.1 ? 'D' : 'N';
    document.querySelector('#drive-label')!.textContent = cruise ? '自在巡航中' : '随心驾驶';
    document.querySelector('#distance')!.textContent = (state.distance / 1000).toFixed(2);
    document.querySelector('#cruise-btn')!.classList.toggle('active', cruise);
    document.querySelector('#cruise-btn')!.setAttribute('aria-pressed', String(cruise));
    document
      .querySelector('#camera-btn')!
      .setAttribute('aria-pressed', String(camera === 'cockpit'));
    document.querySelector('#region')!.textContent = {
      coast: '海岸公路',
      lighthouse: '灯塔海湾',
      town: '晚风小镇',
      forest: '松林小径',
    }[this.road.region(state.roadDistance)];
    const ctx = this.mapContext;
    ctx.clearRect(0, 0, 280, 210);
    ctx.fillStyle = 'rgba(139,165,133,.11)';
    ctx.fill(this.path);
    ctx.strokeStyle = 'rgba(240,226,191,.24)';
    ctx.lineWidth = 5;
    ctx.stroke(this.path);
    ctx.strokeStyle = '#d9cfab';
    ctx.lineWidth = 1.3;
    ctx.stroke(this.path);
    const [x, y] = this.mapPoint(state.position.x, state.position.z);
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
    document.querySelector<HTMLElement>('#settings-panel')!.hidden = !show;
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
