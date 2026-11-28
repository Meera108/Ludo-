class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private introMasterGain: GainNode | null = null;
  private introOscs: OscillatorNode[] = [];
  private introCancelled = false;

  public setEnabled(val: boolean) {
    this.enabled = val;
    if (!val) {
      this.stopJungleIntro();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx?.state === 'running';
  }

  public stopJungleIntro() {
    this.introCancelled = true;
    if (!this.ctx || !this.introMasterGain) return;
    const now = this.ctx.currentTime;
    try {
      this.introMasterGain.gain.cancelScheduledValues(now);
      this.introMasterGain.gain.setValueAtTime(
        Math.max(0.0001, this.introMasterGain.gain.value),
        now,
      );
      this.introMasterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    } catch {
      // Ignore audio ramp edge cases
    }
    const oscsToStop = this.introOscs;
    this.introOscs = [];
    this.introMasterGain = null;
    window.setTimeout(() => {
      oscsToStop.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // Already stopped
        }
      });
    }, 180);
  }

  private scheduleJungleNodes(ctx: AudioContext, durationMs: number) {
    if (this.introCancelled || !this.enabled || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const totalSec = Math.max(1.2, durationMs / 1000);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.7, now + 0.25);
    master.gain.setValueAtTime(0.7, Math.max(now + 0.3, now + totalSec - 0.55));
    master.gain.exponentialRampToValueAtTime(0.001, now + totalSec);
    master.connect(ctx.destination);
    this.introMasterGain = master;

    const trackedOscs: OscillatorNode[] = [];

    // 1. Warm Emerald Forest Pad (D3 + A3)
    [146.83, 220.0].forEach((freq) => {
      const pad = ctx.createOscillator();
      const padFilter = ctx.createBiquadFilter();
      const padGain = ctx.createGain();

      pad.type = 'triangle';
      pad.frequency.setValueAtTime(freq, now);
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(520, now);
      padFilter.frequency.linearRampToValueAtTime(920, now + totalSec * 0.5);
      padFilter.frequency.linearRampToValueAtTime(420, now + totalSec);

      padGain.gain.setValueAtTime(0.001, now);
      padGain.gain.linearRampToValueAtTime(0.075, now + 0.45);
      padGain.gain.linearRampToValueAtTime(0.001, now + totalSec);

      pad.connect(padFilter);
      padFilter.connect(padGain);
      padGain.connect(master);
      pad.start(now);
      pad.stop(now + totalSec + 0.05);
      trackedOscs.push(pad);
    });

    // 2. Tribal Conga / Hand Drum Heartbeat
    for (let t = 0.08; t < totalSec - 0.35; t += 0.52) {
      const drum = ctx.createOscillator();
      const drumGain = ctx.createGain();
      const startT = now + t;
      const isAccent = Math.round(t / 0.52) % 2 === 0;
      drum.type = 'sine';
      drum.frequency.setValueAtTime(isAccent ? 128 : 108, startT);
      drum.frequency.exponentialRampToValueAtTime(52, startT + 0.16);
      drumGain.gain.setValueAtTime(isAccent ? 0.16 : 0.1, startT);
      drumGain.gain.exponentialRampToValueAtTime(0.001, startT + 0.19);
      drum.connect(drumGain);
      drumGain.connect(master);
      drum.start(startT);
      drum.stop(startT + 0.21);
      trackedOscs.push(drum);
    }

    // 3. Tropical Marimba / Kalimba Motif (D minor pentatonic)
    const motif = [
      { t: 0.15, f: 293.66 }, // D4
      { t: 0.42, f: 349.23 }, // F4
      { t: 0.68, f: 440.0 },  // A4
      { t: 0.96, f: 523.25 }, // C5
      { t: 1.24, f: 587.33 }, // D5
      { t: 1.58, f: 440.0 },  // A4
      { t: 1.92, f: 523.25 }, // C5
      { t: 2.24, f: 698.46 }, // F5
      { t: 2.62, f: 587.33 }, // D5
      { t: 3.02, f: 880.0 },  // A5 shimmer
    ];
    motif.forEach(({ t, f }) => {
      if (t >= totalSec - 0.3) return;
      const startT = now + t;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, startT);
      gain.gain.setValueAtTime(0.001, startT);
      gain.gain.linearRampToValueAtTime(0.12, startT + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, startT + 0.38);
      osc.connect(gain);
      gain.connect(master);
      osc.start(startT);
      osc.stop(startT + 0.4);
      trackedOscs.push(osc);
    });

    // 4. Exotic Canopy Bird Chirps
    [0.75, 2.05].forEach((offset, idx) => {
      if (offset >= totalSec - 0.45) return;
      const startT = now + offset;
      const chirp = ctx.createOscillator();
      const chirpGain = ctx.createGain();
      chirp.type = 'sine';
      const base = idx === 0 ? 1550 : 1820;
      chirp.frequency.setValueAtTime(base, startT);
      chirp.frequency.exponentialRampToValueAtTime(base * 1.42, startT + 0.07);
      chirp.frequency.exponentialRampToValueAtTime(base * 1.12, startT + 0.14);
      chirp.frequency.exponentialRampToValueAtTime(base * 1.48, startT + 0.21);
      chirpGain.gain.setValueAtTime(0.001, startT);
      chirpGain.gain.linearRampToValueAtTime(0.045, startT + 0.03);
      chirpGain.gain.exponentialRampToValueAtTime(0.001, startT + 0.24);
      chirp.connect(chirpGain);
      chirpGain.connect(master);
      chirp.start(startT);
      chirp.stop(startT + 0.26);
      trackedOscs.push(chirp);
    });

    this.introOscs = trackedOscs;
  }

  public playJungleIntro(durationMs = 3800): boolean {
    if (!this.enabled) return false;
    this.stopJungleIntro();
    this.introCancelled = false;
    this.unlock();
    if (!this.ctx) return false;

    const ctx = this.ctx;
    if (ctx.state === 'running') {
      this.scheduleJungleNodes(ctx, durationMs);
      return true;
    }

    const calledAt = performance.now();
    ctx
      .resume()
      .then(() => {
        if (this.introCancelled || this.introMasterGain) return;
        const remaining = durationMs - (performance.now() - calledAt);
        if (remaining > 600) {
          this.scheduleJungleNodes(ctx, remaining);
        }
      })
      .catch(() => {});

    return false;
  }

  public playDiceRoll() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    // Wooden rattle clicks
    [0, 0.06, 0.13, 0.21].forEach((offset, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240 + i * 35, now + offset);
      osc.frequency.exponentialRampToValueAtTime(110, now + offset + 0.045);
      gain.gain.setValueAtTime(0.09, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.055);
    });
  }

  public playTokenMove(stepIndex = 0) {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const baseFreq = 380 + (stepIndex % 6) * 42;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.055);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playCapture() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.22);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playHomeReached() {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const t = now + idx * 0.06;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}

export const soundEngine = new SoundEngine();
