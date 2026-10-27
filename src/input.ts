import type { DriveInput } from './driving';
export class Input {
  private keys = new Set<string>();
  private pointers = new Map<number, string>();
  constructor(onAction: (key: string) => void) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) onAction('escape');
        return;
      }
      if ((e.target as HTMLElement).matches('input,select,textarea,button')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key))
        e.preventDefault();
      const key = e.key.toLowerCase();
      this.keys.add(key);
      if (!e.repeat) onAction(key);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.clear());
    document.querySelectorAll<HTMLElement>('[data-drive]').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, el.dataset.drive!);
        el.classList.add('held');
      });
      const release = (e: PointerEvent) => {
        this.pointers.delete(e.pointerId);
        el.classList.remove('held');
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    });
  }
  read(): DriveInput {
    const held = (...keys: string[]) =>
      keys.some((k) => this.keys.has(k) || [...this.pointers.values()].includes(k));
    return {
      throttle: +held('w', 'arrowup'),
      brake: +held('s', 'arrowdown'),
      steer: +held('d', 'arrowright') - +held('a', 'arrowleft'),
    };
  }
  clear() {
    this.keys.clear();
    this.pointers.clear();
    document.querySelectorAll('.held').forEach((el) => el.classList.remove('held'));
  }
}
