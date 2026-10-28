/** Keep the last complete WebGL frame visible while the next scene compiles/uploads. */
export class SceneTransition {
  readonly frame = document.createElement('canvas');
  constructor(canvas: HTMLCanvasElement) {
    this.frame.className = 'scene-transition';
    this.frame.hidden = true;
    this.frame.setAttribute('aria-hidden', 'true');
    canvas.after(this.frame);
  }
  capture(canvas: HTMLCanvasElement) {
    this.frame.width = canvas.width;
    this.frame.height = canvas.height;
    try {
      const context = this.frame.getContext('2d');
      if (!context) throw new Error('Scene transition requires a 2D canvas');
      context.drawImage(canvas, 0, 0);
    } catch (error) {
      this.frame.hidden = true;
      throw error;
    }
    this.frame.style.transition = 'none';
    this.frame.style.opacity = '1';
    this.frame.hidden = false;
  }
  async reveal() {
    if (this.frame.hidden) return;
    this.frame.style.transition = 'opacity 220ms ease';
    this.frame.style.opacity = '0';
    await new Promise((resolve) => setTimeout(resolve, 240));
    this.frame.hidden = true;
  }
}
