// Procedural AAA-style tactical sound engine using Web Audio API (no external audio files required)

export type ShotSoundType = 'ar' | 'smg' | 'shotgun' | 'sniper' | 'enemy' | 'lmg' | 'pistol' | 'magnum' | 'dmr';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private brownBuf: AudioBuffer | null = null;
  private volume = 0.8;
  private muted = false;
  private ambStarted = false;
  private ambTimer = 0;
  private listenerYaw = 0;

  public init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      this.ctx = ctx;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.16;

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 1;
      this.sfxBus.connect(this.master);

      this.ambBus = ctx.createGain();
      this.ambBus.gain.value = 0.55;
      this.ambBus.connect(this.master);

      // Synthesized outdoor reverb impulse response
      const len = Math.floor(ctx.sampleRate * 1.7);
      const imp = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = imp.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / ctx.sampleRate;
          // early reflections + smooth decaying tail
          const early = t < 0.09 ? (Math.sin(t * 900 + ch) * 0.5 + 0.5) * Math.exp(-t * 35) * 1.5 : 0;
          d[i] = ((Math.random() * 2 - 1) * Math.exp(-t * 3.6) + early * (Math.random() * 2 - 1)) * 0.5;
        }
      }
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = imp;
      const revGain = ctx.createGain();
      revGain.gain.value = 0.34;
      this.reverb.connect(revGain);
      revGain.connect(this.sfxBus);

      // White noise buffer
      const nlen = ctx.sampleRate * 2;
      this.noiseBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
      const nd = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;

      // Brown noise buffer
      this.brownBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
      const bd = this.brownBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < nlen; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        bd[i] = last * 3.5;
      }

      this.startAmbience();
    } catch {
      // Audio unsupported — fail silently
    }
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    this.setVolume(this.volume);
  }

  public isMuted() {
    return this.muted;
  }

  public resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  public setListenerYaw(yaw: number) {
    this.listenerYaw = yaw;
  }

  private panFor(worldAngleRad: number): number {
    // worldAngle = atan2(dx, dz) from player to source; listenerYaw = Three camera yaw (forward -Z)
    // right vector is (cos(yaw), -sin(yaw)); dot = sin(wa)*cos(yaw) - cos(wa)*sin(yaw) = sin(wa - yaw)
    const rel = worldAngleRad - this.listenerYaw;
    return Math.max(-0.95, Math.min(0.95, Math.sin(rel)));
  }

  private route(node: AudioNode, pan: number, reverbAmt: number, toAmb = false) {
    if (!this.ctx || !this.sfxBus) return;
    let tail: AudioNode = node;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(p);
      tail = p;
    }
    tail.connect(toAmb && this.ambBus ? this.ambBus : this.sfxBus);
    if (reverbAmt > 0 && this.reverb) {
      const g = this.ctx.createGain();
      g.gain.value = reverbAmt;
      tail.connect(g);
      g.connect(this.reverb);
    }
  }

  private noise(dur: number, opts: { type?: BiquadFilterType; freq?: number; freqEnd?: number; q?: number; gain?: number; pan?: number; rev?: number; delay?: number; brown?: boolean; attack?: number }) {
    if (!this.ctx || !this.noiseBuf || !this.brownBuf) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + (opts.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = opts.brown ? this.brownBuf : this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.type || 'bandpass';
    filter.frequency.setValueAtTime(opts.freq ?? 1200, t);
    if (opts.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t + dur);
    }
    filter.Q.value = opts.q ?? 0.8;

    const g = ctx.createGain();
    const peak = opts.gain ?? 0.5;
    const atk = opts.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(g);
    this.route(g, opts.pan ?? 0, opts.rev ?? 0);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.05);
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType = 'sine', gain = 0.4, delay = 0, rev = 0, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(15, endFreq), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    this.route(g, pan, rev);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  public shot(kind: ShotSoundType, dist = 0, worldAngle = 0) {
    if (!this.ctx) return;
    const isPlayer = kind !== 'enemy' && kind !== 'lmg';
    const pan = isPlayer ? (Math.random() - 0.5) * 0.06 : this.panFor(worldAngle);
    const att = isPlayer ? 1 : Math.max(0.05, 1 / (1 + dist * 0.045));
    const lpDrop = isPlayer ? 1 : Math.max(0.22, 1 - dist / 130);

    if (kind === 'ar') {
      this.noise(0.11, { type: 'lowpass', freq: 4200, freqEnd: 900, gain: 0.85, rev: 0.8 });
      this.noise(0.06, { type: 'bandpass', freq: 1900, q: 1.2, gain: 0.65, rev: 0.5 });
      this.tone(155, 42, 0.11, 'sine', 0.75);
      this.tone(900, 280, 0.025, 'triangle', 0.25);
      // city slapback echoes
      this.noise(0.18, { type: 'lowpass', freq: 1100, gain: 0.2, delay: 0.21, rev: 0.5 });
      this.noise(0.22, { type: 'lowpass', freq: 750, gain: 0.11, delay: 0.44, rev: 0.5 });
    } else if (kind === 'smg') {
      this.noise(0.08, { type: 'lowpass', freq: 3800, freqEnd: 1100, gain: 0.62, rev: 0.55 });
      this.tone(180, 65, 0.075, 'sine', 0.55);
      this.noise(0.14, { type: 'lowpass', freq: 900, gain: 0.12, delay: 0.22 });
    } else if (kind === 'pistol') {
      this.noise(0.07, { type: 'lowpass', freq: 5200, freqEnd: 1300, gain: 0.55, rev: 0.45 });
      this.noise(0.03, { type: 'highpass', freq: 2400, gain: 0.4 });
      this.tone(210, 80, 0.06, 'sine', 0.42);
      this.noise(0.12, { type: 'lowpass', freq: 900, gain: 0.1, delay: 0.17 });
    } else if (kind === 'magnum') {
      this.noise(0.22, { type: 'lowpass', freq: 5200, freqEnd: 500, gain: 1.0, rev: 1.0 });
      this.noise(0.05, { type: 'highpass', freq: 2000, gain: 0.7 });
      this.tone(135, 34, 0.24, 'sine', 0.95);
      this.noise(0.3, { type: 'lowpass', freq: 900, gain: 0.3, delay: 0.24, rev: 0.7 });
    } else if (kind === 'dmr') {
      this.noise(0.18, { type: 'lowpass', freq: 5600, freqEnd: 700, gain: 0.95, rev: 1.1 });
      this.noise(0.05, { type: 'highpass', freq: 2000, gain: 0.6 });
      this.tone(150, 38, 0.2, 'sine', 0.9);
      this.noise(0.3, { type: 'lowpass', freq: 1000, gain: 0.3, delay: 0.26, rev: 0.9 });
      this.noise(0.4, { type: 'lowpass', freq: 650, gain: 0.18, delay: 0.55, rev: 0.8 });
    } else if (kind === 'shotgun') {
      this.noise(0.28, { type: 'lowpass', freq: 2900, freqEnd: 320, gain: 1.1, rev: 1.2 });
      this.noise(0.1, { type: 'bandpass', freq: 1500, q: 0.7, gain: 0.8 });
      this.tone(115, 30, 0.26, 'sine', 1.05);
      this.noise(0.32, { type: 'lowpass', freq: 850, gain: 0.34, delay: 0.26, rev: 0.7 });
      this.noise(0.38, { type: 'lowpass', freq: 600, gain: 0.2, delay: 0.55, rev: 0.6 });
      // pump action clack
      this.noise(0.035, { type: 'bandpass', freq: 2900, q: 5, gain: 0.22, delay: 0.34 });
      this.noise(0.045, { type: 'bandpass', freq: 2200, q: 5, gain: 0.28, delay: 0.44 });
    } else if (kind === 'sniper') {
      this.noise(0.42, { type: 'lowpass', freq: 6200, freqEnd: 400, gain: 1.25, rev: 1.6 });
      this.noise(0.07, { type: 'highpass', freq: 1800, gain: 0.9 });
      this.tone(130, 26, 0.38, 'sine', 1.2);
      this.noise(0.45, { type: 'lowpass', freq: 1100, gain: 0.42, delay: 0.34, rev: 1.2 });
      this.noise(0.55, { type: 'lowpass', freq: 720, gain: 0.28, delay: 0.72, rev: 1.0 });
      // bolt cycle
      this.noise(0.04, { type: 'bandpass', freq: 3300, q: 6, gain: 0.28, delay: 0.55 });
      this.noise(0.06, { type: 'bandpass', freq: 2500, q: 6, gain: 0.3, delay: 0.68 });
    } else {
      // enemy rifle / LMG with distance attenuation & stereo position
      const cutoff = 3400 * lpDrop;
      this.noise(0.12, { type: 'lowpass', freq: cutoff, freqEnd: Math.max(220, cutoff * 0.25), gain: 0.52 * att, pan, rev: 0.7 });
      this.tone(kind === 'lmg' ? 115 : 145, 48, 0.1, 'sine', 0.42 * att, 0, 0.2, pan);
      if (dist < 55) {
        this.noise(0.2, { type: 'lowpass', freq: 700 * lpDrop, gain: 0.14 * att, delay: 0.18, pan, rev: 0.5 });
      }
    }
  }

  public dryFire() {
    this.noise(0.025, { type: 'bandpass', freq: 3600, q: 6, gain: 0.25 });
    this.tone(1400, 700, 0.02, 'square', 0.06);
  }

  public reload(stage: 'start' | 'out' | 'in' | 'bolt') {
    if (stage === 'start' || stage === 'out') {
      this.noise(0.05, { type: 'bandpass', freq: 2100, q: 4, gain: 0.28 });
      this.noise(0.06, { type: 'bandpass', freq: 3100, q: 5, gain: 0.22, delay: 0.09 });
      this.tone(420, 180, 0.05, 'triangle', 0.12, 0.04);
    } else if (stage === 'in') {
      this.noise(0.06, { type: 'bandpass', freq: 1500, q: 2.5, gain: 0.38 });
      this.tone(240, 95, 0.08, 'sine', 0.35);
      this.noise(0.035, { type: 'bandpass', freq: 3800, q: 5, gain: 0.24, delay: 0.06 });
    } else {
      this.noise(0.045, { type: 'bandpass', freq: 3600, q: 5, gain: 0.32 });
      this.noise(0.06, { type: 'bandpass', freq: 2700, q: 4, gain: 0.36, delay: 0.11 });
      this.tone(700, 320, 0.04, 'triangle', 0.15, 0.11);
    }
  }

  public hit(headshot: boolean, kill: boolean) {
    if (headshot) {
      this.tone(3150, 2900, 0.09, 'triangle', 0.24);
      this.tone(4650, 4200, 0.06, 'sine', 0.14);
      this.noise(0.05, { type: 'bandpass', freq: 2800, q: 2, gain: 0.22 });
    } else {
      this.noise(0.03, { type: 'bandpass', freq: 2300, q: 3, gain: 0.28 });
      this.tone(1800, 1100, 0.03, 'triangle', 0.15);
    }
    if (kill) {
      this.tone(210, 70, 0.13, 'sine', 0.32, 0.015);
      this.tone(880, 660, 0.09, 'triangle', 0.12, 0.03);
    }
  }

  public impact(surface: string, dist: number, worldAngle: number) {
    const pan = this.panFor(worldAngle);
    const att = Math.max(0.06, 1 / (1 + dist * 0.12));
    if (surface === 'metal') {
      this.tone(2400 + Math.random() * 800, 1300, 0.07, 'triangle', 0.14 * att, 0, 0.3, pan);
      this.noise(0.05, { type: 'highpass', freq: 3000, gain: 0.18 * att, pan });
    } else {
      this.noise(0.07, { type: 'bandpass', freq: surface === 'flesh' ? 600 : 1600, q: 1.2, gain: 0.2 * att, pan });
    }
  }

  public footstep(sprint: boolean, crouch: boolean) {
    if (crouch) return;
    const g = sprint ? 0.22 : 0.13;
    const f = 480 + Math.random() * 260;
    this.noise(0.085, { type: 'bandpass', freq: f, q: 1.1, gain: g });
    this.noise(0.055, { type: 'highpass', freq: 2600, gain: g * 0.35, delay: 0.01 });
    this.tone(95, 45, 0.06, 'sine', g * 0.9);
  }

  public shellDrop() {
    if (Math.random() > 0.4) return;
    const f = 4300 + Math.random() * 1200;
    this.tone(f, f * 0.92, 0.045, 'sine', 0.03, 0.35);
  }

  public explosion(dist = 0, worldAngle = 0) {
    const pan = dist > 1 ? this.panFor(worldAngle) * 0.7 : 0;
    const att = Math.max(0.1, 1 / (1 + dist * 0.022));
    this.tone(98, 22, 1.35, 'sine', 1.2 * att, 0, 0.4, pan);
    this.tone(65, 18, 1.8, 'triangle', 0.7 * att, 0.05, 0.3, pan);
    this.noise(1.9, { type: 'lowpass', freq: 1800, freqEnd: 110, gain: 1.3 * att, attack: 0.01, rev: 1.5, pan });
    this.noise(2.6, { type: 'lowpass', freq: 420, gain: 0.8 * att, attack: 0.08, rev: 1.0, pan, brown: true });
    for (let i = 0; i < 5; i++) {
      this.noise(0.08, { type: 'bandpass', freq: 900 + Math.random() * 1500, q: 2, gain: 0.2 * att, delay: 0.15 + Math.random() * 1.1, pan });
    }
  }

  public jetFlyby() {
    if (!this.ctx || !this.noiseBuf) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 4.2;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(2200, t + 1.8);
    lp.frequency.exponentialRampToValueAtTime(200, t + dur);
    lp.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.85, t + 1.7);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(lp);
    lp.connect(g);
    this.route(g, -0.5, 0.8);
    if (ctx.createStereoPanner) {
      // Disconnect and route through panner for sweep
      g.disconnect();
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(-0.85, t);
      panner.pan.linearRampToValueAtTime(0.85, t + dur);
      g.connect(panner);
      panner.connect(this.sfxBus!);
      panner.connect(this.reverb!);
    }
    src.start(t);
    src.stop(t + dur + 0.1);
    this.tone(110, 48, 3.2, 'sawtooth', 0.16, 0.2);
  }

  public whistle(delay = 0) {
    this.tone(1650, 380, 1.05, 'sine', 0.09, delay);
    this.tone(1680, 390, 1.05, 'triangle', 0.04, delay);
  }

  public bounce(dist = 1, worldAngle = 0) {
    const att = Math.max(0.1, 1 / (1 + dist * 0.2));
    this.tone(2800, 2100, 0.06, 'triangle', 0.22 * att, 0, 0.4, this.panFor(worldAngle));
    this.tone(4100, 3600, 0.04, 'sine', 0.12 * att, 0.01, 0.2, this.panFor(worldAngle));
  }

  public melee(hit: boolean) {
    this.noise(0.16, { type: 'bandpass', freq: 900, freqEnd: 260, q: 1.4, gain: 0.42 });
    if (hit) {
      this.tone(140, 38, 0.2, 'sine', 0.85);
      this.noise(0.12, { type: 'lowpass', freq: 1200, gain: 0.6 });
    }
  }

  public hurt() {
    this.tone(110, 40, 0.16, 'sine', 0.5);
    this.noise(0.1, { type: 'lowpass', freq: 700, gain: 0.35 });
  }

  public pickup(type: 'ammo' | 'armor' | 'health') {
    if (type === 'armor') {
      this.noise(0.08, { type: 'bandpass', freq: 1900, q: 3, gain: 0.3 });
      this.tone(320, 520, 0.1, 'triangle', 0.15, 0.06);
    } else if (type === 'ammo') {
      this.noise(0.04, { type: 'bandpass', freq: 2900, q: 4, gain: 0.24 });
      this.tone(620, 920, 0.07, 'triangle', 0.13, 0.04);
    } else {
      this.tone(520, 1040, 0.18, 'sine', 0.16);
    }
  }

  public grenadeThrow() {
    this.noise(0.22, { type: 'bandpass', freq: 1200, freqEnd: 450, gain: 0.25 });
  }

  public radioBeep(count = 2) {
    for (let i = 0; i < count; i++) {
      this.tone(i % 2 === 0 ? 1180 : 1480, i % 2 === 0 ? 1180 : 1480, 0.085, 'sine', 0.13, i * 0.12);
    }
    this.noise(0.16, { type: 'bandpass', freq: 2400, q: 2, gain: 0.1, delay: count * 0.12 });
  }

  public levelComplete() {
    this.radioBeep(3);
    const notes = [220, 277.18, 329.63, 440];
    notes.forEach((n, i) => this.tone(n, n * 1.005, 0.65, 'sawtooth', 0.045, 0.25 + i * 0.11, 0.5));
  }

  public heartbeat() {
    this.tone(62, 38, 0.12, 'sine', 0.42);
    this.tone(56, 34, 0.13, 'sine', 0.32, 0.19);
  }

  public uiClick() {
    this.init();
    this.noise(0.022, { type: 'bandpass', freq: 2800, q: 3, gain: 0.16 });
  }

  public startAmbience() {
    if (this.ambStarted || !this.ctx || !this.brownBuf || !this.ambBus) return;
    this.ambStarted = true;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.value = 0.26;
    // Wind gust LFO
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);
    lfo.start();

    src.connect(lp);
    lp.connect(g);
    g.connect(this.ambBus);
    src.start();
  }

  public update(dt: number, inCombat: boolean) {
    if (!this.ctx || this.muted) return;
    this.ambTimer -= dt;
    if (this.ambTimer <= 0) {
      this.ambTimer = 11 + Math.random() * 18;
      // Distant artillery rumble + faint far-off gunfire ambience
      const pan = (Math.random() * 2 - 1) * 0.8;
      this.tone(58, 26, 2.2, 'sine', 0.12, 0, 0.9, pan);
      this.noise(1.8, { type: 'lowpass', freq: 220, gain: 0.1, brown: true, rev: 0.8, pan });
      if (!inCombat && Math.random() < 0.65) {
        for (let i = 0; i < 4 + Math.floor(Math.random() * 5); i++) {
          this.noise(0.06, { type: 'lowpass', freq: 520, gain: 0.035, delay: i * (0.11 + Math.random() * 0.09), pan });
        }
      }
    }
  }
}

export const sound = new SoundEngine();
