export type SfxKind =
  | 'dice'
  | 'nat20'
  | 'nat1'
  | 'hit'
  | 'heal'
  | 'yourTurn'
  | 'alert'
  | 'coin';

/**
 * V27: Zero-dependency offline Web Audio API combat & tabletop SFX synthesizer.
 * Plays gentle, crisp tactile feedback (dice roll, NAT 20 fanfare, NAT 1 thud,
 * turn-start chime, heal sparkle, coin clink, trap/provocation alert).
 */
class SfxAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private unlockBound = false;

  private bindUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    this.bindUnlock();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      // Never schedule oscillators on a suspended AudioContext (prevents queued audio blast on first user click!)
      if (this.ctx.state !== 'running') {
        void this.ctx.resume().catch(() => {});
        return null;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    ctx: AudioContext,
    freq: number,
    startOffset: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    endFreq?: number
  ): void {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public play(kind: SfxKind): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      if (kind === 'dice') {
        this.playTone(ctx, 320, 0, 0.045, 0.06, 'triangle', 190);
        this.playTone(ctx, 410, 0.05, 0.045, 0.05, 'triangle', 260);
        this.playTone(ctx, 510, 0.1, 0.06, 0.06, 'triangle', 340);
      } else if (kind === 'nat20') {
        this.playTone(ctx, 523.25, 0, 0.16, 0.11, 'triangle');
        this.playTone(ctx, 659.25, 0.09, 0.18, 0.11, 'triangle');
        this.playTone(ctx, 783.99, 0.18, 0.22, 0.12, 'triangle');
        this.playTone(ctx, 1046.5, 0.28, 0.42, 0.14, 'sine');
      } else if (kind === 'nat1') {
        this.playTone(ctx, 220, 0, 0.18, 0.11, 'sawtooth', 165);
        this.playTone(ctx, 155, 0.15, 0.34, 0.1, 'triangle', 98);
      } else if (kind === 'hit') {
        this.playTone(ctx, 170, 0, 0.11, 0.12, 'sawtooth', 55);
      } else if (kind === 'heal') {
        this.playTone(ctx, 587.33, 0, 0.16, 0.08, 'sine');
        this.playTone(ctx, 880, 0.1, 0.28, 0.09, 'sine');
      } else if (kind === 'yourTurn') {
        this.playTone(ctx, 659.25, 0, 0.15, 0.09, 'sine');
        this.playTone(ctx, 987.77, 0.12, 0.28, 0.1, 'sine');
      } else if (kind === 'alert') {
        this.playTone(ctx, 740, 0, 0.11, 0.09, 'square');
        this.playTone(ctx, 554.37, 0.12, 0.16, 0.09, 'square');
      } else if (kind === 'coin') {
        this.playTone(ctx, 1318.5, 0, 0.09, 0.07, 'sine');
        this.playTone(ctx, 1760, 0.07, 0.18, 0.08, 'sine');
      }
    } catch {
      // Ignore audio errors
    }
  }
}

export const sfxAudioEngine = new SfxAudioEngine();
