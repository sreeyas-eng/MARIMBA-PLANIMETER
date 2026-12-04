(function (global) {
  "use strict";

  const MPP = (global.MPP = global.MPP || {});

  // C major pentatonic frequencies across two octaves for marimba resonance
  const PENTATONIC_HZ = [
    261.63, 293.66, 329.63, 392.0, 440.0,
    523.25, 587.33, 659.25, 783.99, 880.0,
    1046.5
  ];

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.unlocked = false;
    }

    ensureContext() {
      if (this.muted) {
        return null;
      }
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) {
          return null;
        }
        try {
          this.ctx = new AudioCtx();
        } catch (_err) {
          return null;
        }
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      if (!this.muted) {
        this.ensureContext();
        this.playButtonClick();
      }
      return this.muted;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      if (!this.muted) {
        this.ensureContext();
      }
      return this.muted;
    }

    playButtonClick() {
      this.playTone(659.25, 0.055, "triangle", 0.04, 0);
      this.playTone(987.77, 0.07, "sine", 0.03, 0.02);
    }

    playTraceStart() {
      this.playTone(523.25, 0.12, "triangle", 0.055, 0);
      this.playTone(783.99, 0.16, "sine", 0.045, 0.035);
    }

    playTideShift(phase) {
      if (phase === "FLOOD") {
        this.playTone(293.66, 0.16, "sine", 0.045, 0);
        this.playTone(392.0, 0.22, "triangle", 0.05, 0.06);
        this.playTone(523.25, 0.26, "sine", 0.04, 0.12);
      } else {
        this.playTone(523.25, 0.16, "sine", 0.045, 0);
        this.playTone(392.0, 0.22, "triangle", 0.05, 0.06);
        this.playTone(293.66, 0.26, "sine", 0.04, 0.12);
      }
    }

    playTone(freq, duration, type, gainPeak, delaySec) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const start = ctx.currentTime + (delaySec || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak || 0.08, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + (duration || 0.18));

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + (duration || 0.18) + 0.02);
    }

    playStep(gridX, isTracing) {
      const idx = Math.abs(Math.round(gridX)) % PENTATONIC_HZ.length;
      const baseFreq = PENTATONIC_HZ[idx];
      this.playTone(baseFreq, isTracing ? 0.16 : 0.1, "triangle", isTracing ? 0.075 : 0.04, 0);
      if (isTracing) {
        // Subtle marimba overtone
        this.playTone(baseFreq * 2, 0.09, "sine", 0.025, 0);
      }
    }

    playCapture(isExactMatch) {
      if (isExactMatch) {
        this.playTone(523.25, 0.28, "triangle", 0.1, 0);
        this.playTone(659.25, 0.3, "triangle", 0.09, 0.055);
        this.playTone(783.99, 0.34, "sine", 0.09, 0.11);
        this.playTone(1046.5, 0.42, "sine", 0.1, 0.165);
      } else {
        this.playTone(392.0, 0.2, "triangle", 0.07, 0);
        this.playTone(523.25, 0.24, "sine", 0.06, 0.05);
      }
    }

    playTraceBreak() {
      this.playTone(146.83, 0.22, "sawtooth", 0.08, 0);
      this.playTone(110.0, 0.28, "triangle", 0.09, 0.04);
    }

    playInvalid() {
      this.playTone(164.81, 0.09, "square", 0.04, 0);
      this.playTone(130.81, 0.12, "triangle", 0.045, 0.045);
    }

    playBeat(isAccent) {
      this.playTone(isAccent ? 220 : 165, 0.055, "sine", isAccent ? 0.028 : 0.016, 0);
    }

    playOffBeatCue(isWarning) {
      if (isWarning) {
        this.playTone(660, 0.07, "triangle", 0.04, 0);
      } else {
        this.playTone(196, 0.14, "sawtooth", 0.06, 0);
        this.playTone(293.66, 0.12, "triangle", 0.045, 0.03);
      }
    }

    playHazardHit() {
      this.playTone(130.81, 0.25, "sawtooth", 0.095, 0);
      this.playTone(98.0, 0.32, "triangle", 0.09, 0.05);
    }

    playLevelClear() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => {
        this.playTone(f, 0.35, "triangle", 0.08, i * 0.07);
      });
    }

    playVictoryFanfare() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
      notes.forEach((f, i) => {
        this.playTone(f, 0.48, "triangle", 0.085, i * 0.075);
      });
      this.playTone(523.25, 0.65, "sine", 0.06, 0.25);
      this.playTone(1046.5, 0.72, "sine", 0.065, 0.38);
    }

    playGameOver() {
      const notes = [392.0, 329.63, 293.66, 220.0, 146.83];
      notes.forEach((f, i) => {
        this.playTone(f, 0.28, "triangle", 0.07, i * 0.09);
      });
    }
  }

  MPP.AudioEngine = AudioEngine;
})(window);
