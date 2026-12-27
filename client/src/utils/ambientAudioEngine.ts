import type { AmbientAudioPresetId } from '@dnd-vtt/shared';

/**
 * Lightweight zero-dependency Web Audio API procedural soundscape generator
 * for offline/local-first D&D 5e ambient atmosphere (Tavern, Dungeon, Rain, Forest, Battle).
 */
class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private stopFns: Array<() => void> = [];
  private activePreset: AmbientAudioPresetId = 'none';
  private unlockCleanup: (() => void) | null = null;

  private armAutoplayUnlock(ctx: AudioContext): void {
    if (ctx.state !== 'suspended' || this.unlockCleanup) return;
    const tryResume = () => {
      if (this.ctx === ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      this.clearAutoplayUnlock();
    };
    window.addEventListener('pointerdown', tryResume, { once: true, passive: true });
    window.addEventListener('keydown', tryResume, { once: true, passive: true });
    this.unlockCleanup = () => {
      window.removeEventListener('pointerdown', tryResume);
      window.removeEventListener('keydown', tryResume);
      this.unlockCleanup = null;
    };
  }

  private clearAutoplayUnlock(): void {
    if (this.unlockCleanup) {
      this.unlockCleanup();
    }
  }

  public sync(presetId: AmbientAudioPresetId, playing: boolean, volume: number, muted: boolean): void {
    if (!playing || muted || presetId === 'none') {
      this.stop();
      return;
    }
    const targetVol = Math.max(0.02, Math.min(0.8, volume || 0.35)) * 0.35;
    if (this.activePreset === presetId && this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.15);
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
        this.armAutoplayUnlock(this.ctx);
      }
      return;
    }

    this.stop();
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = targetVol;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      this.activePreset = presetId;

      if (presetId === 'rain' || presetId === 'forest' || presetId === 'tavern') {
        // Filtered procedural noise buffer
        const bufSize = ctx.sampleRate * 2;
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        let b0 = 0;
        for (let i = 0; i < bufSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.96 * b0 + white * 0.04;
          data[i] = presetId === 'rain' ? white * 0.25 + b0 * 0.75 : b0 * 1.4;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = presetId === 'rain' ? 'bandpass' : 'lowpass';
        filter.frequency.value = presetId === 'rain' ? 950 : presetId === 'tavern' ? 320 : 520;
        src.connect(filter);
        filter.connect(master);
        src.start();
        this.stopFns.push(() => {
          try {
            src.stop();
          } catch {
            // ignore
          }
        });

        if (presetId === 'tavern') {
          // Warm hearth low drone
          const osc = ctx.createOscillator();
          const oscGain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = 110;
          oscGain.gain.value = 0.08;
          osc.connect(oscGain);
          oscGain.connect(master);
          osc.start();
          this.stopFns.push(() => {
            try {
              osc.stop();
            } catch {
              // ignore
            }
          });
        }
      } else if (presetId === 'dungeon') {
        // Deep resonant subterranean drone
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.value = 55;
        osc2.type = 'triangle';
        osc2.frequency.value = 82.4;
        g1.gain.value = 0.22;
        osc1.connect(g1);
        osc2.connect(g1);
        g1.connect(master);
        osc1.start();
        osc2.start();
        this.stopFns.push(() => {
          try {
            osc1.stop();
            osc2.stop();
          } catch {
            // ignore
          }
        });
      } else if (presetId === 'battle') {
        // Low rhythmic war-drum pulse
        const timer = window.setInterval(() => {
          if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
          const now = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(92, now);
          osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
          g.gain.setValueAtTime(0.45, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
          osc.connect(g);
          g.connect(this.masterGain);
          osc.start(now);
          osc.stop(now + 0.3);
        }, 650);
        this.stopFns.push(() => window.clearInterval(timer));
      }

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
        this.armAutoplayUnlock(ctx);
      }
    } catch {
      this.stop();
    }
  }

  public stop(): void {
    this.clearAutoplayUnlock();
    for (const fn of this.stopFns) fn();
    this.stopFns = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
    this.activePreset = 'none';
  }
}

export const ambientAudioEngine = new AmbientAudioEngine();
