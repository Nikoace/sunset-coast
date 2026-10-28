import * as T from 'three';
export class Ambience {
  private listener?: T.AudioListener;
  private wind?: T.Audio;
  private engine?: T.Audio;
  private oscillator?: OscillatorNode;
  private environmentVolume = 0.45;
  private engineVolume = 0.25;
  async start(camera: T.Camera) {
    try {
      if (!this.listener) {
        this.listener = new T.AudioListener();
        camera.add(this.listener);
        const ctx = this.listener.context,
          buffer = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate),
          data = buffer.getChannelData(0);
        let previous = 0;
        for (let i = 0; i < data.length; i++) {
          previous = (previous + (Math.random() * 2 - 1) * 0.025) / 1.025;
          data[i] = previous * 3;
        }
        this.wind = new T.Audio(this.listener);
        this.wind.setBuffer(buffer);
        this.wind.setLoop(true);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 500;
        this.wind.setFilter(filter);
        this.wind.setVolume(this.environmentVolume * 0.45);
        this.wind.play();
        this.engine = new T.Audio(this.listener);
        this.oscillator = ctx.createOscillator();
        this.oscillator.type = 'triangle';
        this.oscillator.frequency.value = 38;
        this.engine.setNodeSource(this.oscillator);
        this.engine.setVolume(0);
        this.oscillator.start();
      }
      await this.listener.context.resume();
      return true;
    } catch {
      return false;
    }
  }
  volumes(environment: number, engine: number) {
    this.environmentVolume = environment;
    this.engineVolume = engine;
  }
  update(speed: number, time: number) {
    if (!this.listener || !this.wind || !this.engine || !this.oscillator) return;
    const now = this.listener.context.currentTime;
    this.wind.gain.gain.setTargetAtTime(
      this.environmentVolume * (0.2 + Math.sin(time * 0.22) * 0.07 + Math.abs(speed) * 0.004),
      now,
      0.3,
    );
    this.engine.gain.gain.setTargetAtTime(
      this.engineVolume * (0.04 + Math.min(Math.abs(speed), 25) * 0.002),
      now,
      0.2,
    );
    this.oscillator.frequency.setTargetAtTime(34 + Math.abs(speed) * 3.2, now, 0.15);
  }
  cue(type: 'birds' | 'dolphins' | 'rest') {
    if (!this.listener) return;
    const ctx = this.listener.context;
    for (let i = 0; i < (type === 'birds' ? 3 : 1); i++) {
      const oscillator = ctx.createOscillator(),
        gain = ctx.createGain(),
        at = ctx.currentTime + i * 0.3;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(
        type === 'birds' ? 1600 : type === 'rest' ? 440 : 230,
        at,
      );
      oscillator.frequency.exponentialRampToValueAtTime(type === 'birds' ? 1000 : 100, at + 0.24);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(this.environmentVolume * 0.025, at + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      oscillator.connect(gain);
      gain.connect(this.listener.getInput());
      oscillator.start(at);
      oscillator.stop(at + 0.45);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    }
  }
  impact(strength: number) {
    if (!this.listener || strength < 0.08) return;
    const ctx = this.listener.context;
    if (ctx.state !== 'running') return;
    const oscillator = ctx.createOscillator(),
      gain = ctx.createGain(),
      at = ctx.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(95, at);
    oscillator.frequency.exponentialRampToValueAtTime(32, at + 0.15);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(this.engineVolume * Math.min(1, strength) * 0.32, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    oscillator.connect(gain);
    gain.connect(this.listener.getInput());
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  }
  suspend() {
    if (this.listener) void this.listener.context.suspend();
  }
}
