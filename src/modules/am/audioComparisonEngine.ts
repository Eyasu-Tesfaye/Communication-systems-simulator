/**
 * Audio Demodulation Comparison Engine (Module 2.7)
 * Real sample-rate TypeScript DSP & Web Audio API playback for:
 *   1. CAM (Conventional AM / DSB-FC + Envelope Detection)
 *   2. DSB-SC (Double-Sideband Suppressed Carrier + Coherent Product Detection)
 *   3. SSB (Single-Sideband USB/LSB via FFT Hilbert Transform + Coherent Detection)
 *   4. VSB (Vestigial Sideband via Nyquist Asymmetric FFT Filter + Coherent Detection)
 *   5. FM (Frequency Modulation + Complex Baseband Quadrature Discriminator)
 *   6. PM (Phase Modulation + Complex Baseband Unwrapped Phase Demodulator)
 *
 * All schemes share identical baseband conditioning, normalized RF channel power,
 * AWGN noise injection, receiver LO frequency offset (Δf), and LO phase error (Δθ).
 */

import { decodeAudioBlob, DecodedAudioInfo } from './dsbscAudioEngine';

export type ComparisonSourceType = 'voice' | 'melody' | 'chord' | 'tone' | 'mic' | 'upload';
export type SchemeId = 'cam' | 'dsb-sc' | 'ssb' | 'vsb' | 'fm' | 'pm';
export type SsbSidebandMode = 'usb' | 'lsb';

export interface SharedChannelParams {
  noiseLevel: number;    // 0.00 to 0.50 (channel AWGN standard deviation)
  freqOffsetHz: number;  // -250 to +250 Hz receiver LO Δf
  phaseErrorDeg: number; // -180 to +180 deg receiver LO Δθ
  volume: number;        // 0.0 to 1.0 master output volume
}

export interface SchemeParamsMap {
  cam: { modIndex: number };                 // μ: 0.2 to 1.8 (>1 causes overmodulation distortion)
  'dsb-sc': { lpfCutoffHz: number };         // Demodulator audio LPF cutoff: 1200 to 4000 Hz
  ssb: { sideband: SsbSidebandMode };        // 'usb' | 'lsb'
  vsb: { vestigeRatio: number };             // fv / W: 0.05 to 0.50
  fm: { deviationHz: number };               // Peak Δf_dev: 400 to 2800 Hz
  pm: { sensitivityRad: number };            // kp: 0.4 to 4.2 rad
}

export interface SchemeProcessResult {
  id: SchemeId;
  demodSamples: Float32Array;
  waveformPreview: Float32Array;      // 256 points from active audio window
  referencePreview: Float32Array;     // 256 points aligned from clean baseband
  spectrumDb: Float32Array;           // 128 bins covering 0 .. 4000 Hz (normalized 0..1)
  refSpectrumDb: Float32Array;        // 128 bins of clean baseband spectrum (0..1)
  nrmsePct: number;
  correlationPct: number;
  estimatedSnrDb: number;
  qualityScore: number;               // 0..100 composite audio fidelity metric for ranking
  qualityTier: string;                // Human-readable quality tier
  statusLabel: string;
  statusTone: 'nominal' | 'warn' | 'alert';
}

export interface PreparedBaseband {
  samples: Float32Array;
  hilbert: Float32Array;
  awgn: Float32Array;
  sampleRate: number;
  durationSec: number;
  activeMask: Uint8Array;
  waveformPreview: Float32Array;
  spectrumDb: Float32Array;
}

const DSP_SAMPLE_RATE = 24000;
const BASEBAND_BW_HZ = 3200;
const CARRIER_FC_HZ = 5600; // Cleanly satisfies 5600 + 3200 + 2800 < 12000 Hz Nyquist

export const DEFAULT_SHARED_CHANNEL: SharedChannelParams = {
  noiseLevel: 0.02,
  freqOffsetHz: 0,
  phaseErrorDeg: 0,
  volume: 0.8,
};

export const DEFAULT_SCHEME_PARAMS: SchemeParamsMap = {
  cam: { modIndex: 0.8 },
  'dsb-sc': { lpfCutoffHz: 3200 },
  ssb: { sideband: 'usb' },
  vsb: { vestigeRatio: 0.25 },
  fm: { deviationHz: 1600 },
  pm: { sensitivityRad: 1.6 },
};

// ============================================================================
// 1. RADIX-2 FFT / IFFT UTILITIES (ZERO-DEPENDENCY STRICT TYPESCRIPT)
// ============================================================================

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function fftInPlace(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const idxEven = i + j;
        const idxOdd = idxEven + half;
        const oRe = re[idxOdd];
        const oIm = im[idxOdd];
        const tRe = oRe * wRe - oIm * wIm;
        const tIm = oRe * wIm + oIm * wRe;

        re[idxOdd] = re[idxEven] - tRe;
        im[idxOdd] = im[idxEven] - tIm;
        re[idxEven] += tRe;
        im[idxEven] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Compute exact Hilbert transform m̂(t) and gently bandlimit m(t) to [25 Hz, 3200 Hz]
 * so all 6 modulation schemes operate on an alias-free baseband spectrum.
 */
function conditionBasebandAndHilbert(
  raw: Float32Array,
  sampleRate: number
): { clean: Float32Array; hilbert: Float32Array } {
  const len = raw.length;
  const nFft = nextPow2(len);
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);

  for (let i = 0; i < len; i++) re[i] = raw[i];
  fftInPlace(re, im, false);

  const df = sampleRate / nFft;
  const minFreq = 25;
  const maxFreq = BASEBAND_BW_HZ;
  const roll = 250;

  // Apply zero-phase bandpass mask to re/im symmetrically
  for (let k = 0; k < nFft; k++) {
    const freq = k <= nFft / 2 ? k * df : (nFft - k) * df;
    let gain = 1.0;
    if (freq < minFreq) {
      gain = 0;
    } else if (freq > maxFreq + roll) {
      gain = 0;
    } else if (freq > maxFreq) {
      const u = (freq - maxFreq) / roll;
      gain = 0.5 * (1 + Math.cos(Math.PI * u));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  // Save conditioned spectrum for Hilbert transform
  const hRe = new Float64Array(nFft);
  const hIm = new Float64Array(nFft);
  // H_hilbert(f) = -j * sgn(f) => multiply (a + jb) by (-j sgn) => (b*sgn, -a*sgn)
  for (let k = 1; k < nFft; k++) {
    if (k < nFft / 2) {
      hRe[k] = im[k];
      hIm[k] = -re[k];
    } else if (k > nFft / 2) {
      hRe[k] = -im[k];
      hIm[k] = re[k];
    }
  }

  fftInPlace(re, im, true);
  fftInPlace(hRe, hIm, true);

  const clean = new Float32Array(len);
  const hilbert = new Float32Array(len);

  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(re[i]);
    if (a > peak) peak = a;
  }
  const norm = peak > 1e-5 ? 0.92 / peak : 1.0;

  for (let i = 0; i < len; i++) {
    clean[i] = re[i] * norm;
    hilbert[i] = hRe[i] * norm;
  }

  return { clean, hilbert };
}

// ============================================================================
// 2. ZERO-PHASE BUTTERWORTH & DC-BLOCKING FILTERS (FAST O(N))
// ============================================================================

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designLowpassBiquad(cutoffHz: number, sampleRate: number, q: number): BiquadCoeffs {
  const fc = Math.max(40, Math.min(sampleRate * 0.45, cutoffHz));
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const a0 = 1 + alpha;
  const b1 = (1 - cosW0) / a0;
  return {
    b0: b1 * 0.5,
    b1,
    b2: b1 * 0.5,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function runBiquadForward(data: Float64Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x0 = data[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    data[i] = y0;
  }
}

function runBiquadBackward(data: Float64Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = data.length - 1; i >= 0; i--) {
    const x0 = data[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    data[i] = y0;
  }
}

/**
 * Zero-phase 4th-order Butterworth-like LPF (forward + backward 2nd-order cascade).
 */
function zeroPhaseLowpassInPlace(data: Float64Array, cutoffHz: number, sampleRate: number): void {
  const c1 = designLowpassBiquad(cutoffHz, sampleRate, 0.70710678);
  runBiquadForward(data, c1);
  runBiquadBackward(data, c1);
}

/**
 * First-order high-pass DC blocker (cutoff ~22 Hz) to eliminate carrier pedestal
 * or FM/PM constant discriminator offsets without distorting speech/music.
 */
function dcBlockInPlace(data: Float64Array, cutoffHz: number, sampleRate: number): void {
  const r = Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  let prevX = data[0] ?? 0;
  let prevY = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = x - prevX + r * prevY;
    prevX = x;
    prevY = y;
    data[i] = y;
  }
}

// ============================================================================
// 3. BUILT-IN SOURCES & PREVIEW SPECTRUM COMPUTATION
// ============================================================================

function synthesizeBuiltInSource(
  sourceType: ComparisonSourceType,
  sampleRate: number
): { samples: Float32Array; durationSec: number } {
  const durationSec = sourceType === 'melody' || sourceType === 'chord' ? 4.4 : 4.0;
  const totalSamples = Math.max(1024, Math.floor(sampleRate * durationSec));
  const buf = new Float32Array(totalSamples);

  if (sourceType === 'tone') {
    const pings = [0.1, 1.05, 2.0, 2.95];
    const pingDur = 0.6;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      let val = 0;
      for (const start of pings) {
        const dt = t - start;
        if (dt >= 0 && dt < pingDur) {
          const env = Math.min(1, dt / 0.012) * Math.exp(-dt * 4.5) * Math.min(1, (pingDur - dt) / 0.03);
          val +=
            env *
            (0.75 * Math.sin(2 * Math.PI * 440 * dt) +
              0.24 * Math.sin(2 * Math.PI * 880 * dt) +
              0.08 * Math.sin(2 * Math.PI * 1320 * dt));
        }
      }
      buf[i] = val;
    }
  } else if (sourceType === 'chord') {
    const chords = [
      { start: 0.06, dur: 0.96, freqs: [261.63, 329.63, 392.0, 523.25] },
      { start: 1.12, dur: 0.96, freqs: [174.61, 261.63, 349.23, 440.0] },
      { start: 2.18, dur: 0.96, freqs: [196.0, 293.66, 392.0, 493.88] },
      { start: 3.24, dur: 1.02, freqs: [261.63, 329.63, 392.0, 523.25] },
    ];
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      let val = 0;
      for (const ch of chords) {
        const dt = t - ch.start;
        if (dt >= 0 && dt < ch.dur) {
          ch.freqs.forEach((f, idx) => {
            const ndt = dt - idx * 0.04;
            if (ndt > 0) {
              const env = Math.min(1, ndt / 0.015) * Math.exp(-ndt * 2.0) * Math.min(1, (ch.dur - dt) / 0.05);
              val += env * (0.76 * Math.sin(2 * Math.PI * f * ndt) + 0.2 * Math.sin(4 * Math.PI * f * ndt));
            }
          });
        }
      }
      buf[i] = val;
    }
  } else if (sourceType === 'melody') {
    const notes = [
      { freq: 329.63, start: 0.06, dur: 0.24 },
      { freq: 329.63, start: 0.33, dur: 0.24 },
      { freq: 349.23, start: 0.60, dur: 0.24 },
      { freq: 392.0, start: 0.87, dur: 0.24 },
      { freq: 392.0, start: 1.14, dur: 0.24 },
      { freq: 349.23, start: 1.41, dur: 0.24 },
      { freq: 329.63, start: 1.68, dur: 0.24 },
      { freq: 293.66, start: 1.95, dur: 0.24 },
      { freq: 261.63, start: 2.22, dur: 0.24 },
      { freq: 261.63, start: 2.49, dur: 0.24 },
      { freq: 293.66, start: 2.76, dur: 0.24 },
      { freq: 329.63, start: 3.03, dur: 0.24 },
      { freq: 329.63, start: 3.30, dur: 0.35 },
      { freq: 293.66, start: 3.69, dur: 0.16 },
      { freq: 293.66, start: 3.88, dur: 0.44 },
    ];
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      let val = 0;
      for (const n of notes) {
        const dt = t - n.start;
        if (dt >= 0 && dt < n.dur) {
          const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 4.1) * Math.min(1, (n.dur - dt) / 0.025);
          val +=
            env *
            (Math.sin(2 * Math.PI * n.freq * dt) +
              0.42 * Math.sin(2 * Math.PI * 2 * n.freq * dt) +
              0.16 * Math.sin(2 * Math.PI * 3 * n.freq * dt) * Math.exp(-dt * 3));
        }
      }
      buf[i] = val;
    }
  } else {
    // 'voice' (Default): Rosenberg glottal pulse train + 3 vocal formants ("Ah — Ee — Oh — Oo")
    const syllables = [
      { start: 0.1, dur: 0.68, f0Start: 138, f0End: 162, f1: 730, bw1: 75, f2: 1090, bw2: 95, f3: 1850, bw3: 130 },
      { start: 1.0, dur: 0.68, f0Start: 158, f0End: 174, f1: 310, bw1: 60, f2: 1880, bw2: 110, f3: 2050, bw3: 140 },
      { start: 1.9, dur: 0.68, f0Start: 162, f0End: 144, f1: 480, bw1: 70, f2: 840, bw2: 85, f3: 1820, bw3: 130 },
      { start: 2.8, dur: 0.84, f0Start: 144, f0End: 116, f1: 340, bw1: 65, f2: 880, bw2: 85, f3: 1780, bw3: 130 },
    ];
    let y1a = 0, y2a = 0, y1b = 0, y2b = 0, y1c = 0, y2c = 0;
    let glottalPhase = 0;
    let prevGlottal = 0;
    let rng = 987651;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      let activeSyl: (typeof syllables)[number] | null = null;
      for (const s of syllables) {
        if (t >= s.start && t < s.start + s.dur) {
          activeSyl = s;
          break;
        }
      }
      if (!activeSyl) {
        y1a *= 0.99; y2a *= 0.99;
        y1b *= 0.99; y2b *= 0.99;
        y1c *= 0.99; y2c *= 0.99;
        buf[i] = 0.55 * y1a + 0.38 * y1b + 0.18 * y1c;
        continue;
      }
      const dt = t - activeSyl.start;
      const u = dt / activeSyl.dur;
      const f0 = activeSyl.f0Start + (activeSyl.f0End - activeSyl.f0Start) * u + 2.1 * Math.sin(2 * Math.PI * 5.2 * dt);
      glottalPhase = (glottalPhase + f0 / sampleRate) % 1;
      const tp = 0.42;
      const tn = 0.18;
      let glottal = 0;
      if (glottalPhase < tp) glottal = 0.5 * (1 - Math.cos((Math.PI * glottalPhase) / tp));
      else if (glottalPhase < tp + tn) glottal = Math.cos((Math.PI * (glottalPhase - tp)) / (2 * tn));
      const deriv = glottal - prevGlottal;
      prevGlottal = glottal;

      rng = (rng * 1664525 + 1013904223) >>> 0;
      const white = (rng / 4294967296) * 2 - 1;
      const voiceEnv = Math.min(1, dt / 0.03) * Math.min(1, (activeSyl.dur - dt) / 0.05);
      const exc = (deriv * 2.4 + white * Math.exp(-dt * 24) * 0.04) * voiceEnv;

      const stepRes = (x: number, f: number, bw: number, y1: number, y2: number) => {
        const r = Math.exp((-Math.PI * bw) / sampleRate);
        const a1 = -2 * r * Math.cos((2 * Math.PI * f) / sampleRate);
        const a2 = r * r;
        return [(1 - r) * x - a1 * y1 - a2 * y2, y1] as const;
      };
      [y1a, y2a] = stepRes(exc, activeSyl.f1, activeSyl.bw1, y1a, y2a);
      [y1b, y2b] = stepRes(exc, activeSyl.f2, activeSyl.bw2, y1b, y2b);
      [y1c, y2c] = stepRes(exc, activeSyl.f3, activeSyl.bw3, y1c, y2c);
      buf[i] = 0.65 * y1a + 0.48 * y1b + 0.2 * y1c;
    }
  }

  return { samples: buf, durationSec };
}

function resampleLinear(src: Float32Array, srcRate: number, dstRate: number, maxSec: number): Float32Array {
  const maxSrcSamples = Math.min(src.length, Math.floor(srcRate * maxSec));
  const dur = maxSrcSamples / srcRate;
  const dstLen = Math.max(1024, Math.floor(dur * dstRate));
  const dst = new Float32Array(dstLen);
  const ratio = (maxSrcSamples - 1) / Math.max(1, dstLen - 1);
  for (let i = 0; i < dstLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(maxSrcSamples - 1, i0 + 1);
    const frac = pos - i0;
    dst[i] = src[i0] * (1 - frac) + src[i1] * frac;
  }
  return dst;
}

function generateDeterministicAwgn(len: number): Float32Array {
  const noise = new Float32Array(len);
  let state = 13374219;
  for (let i = 0; i < len; i += 2) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const u1 = Math.max(1e-7, state / 4294967296);
    state = (state * 1664525 + 1013904223) >>> 0;
    const u2 = state / 4294967296;
    const r = Math.sqrt(-2 * Math.log(u1));
    const th = 2 * Math.PI * u2;
    noise[i] = r * Math.cos(th);
    if (i + 1 < len) noise[i + 1] = r * Math.sin(th);
  }
  return noise;
}

function findActivePreviewSlice(samples: Float32Array, sampleRate: number): { startIdx: number; windowLen: number } {
  const windowLen = Math.min(samples.length, Math.floor(sampleRate * 0.045));
  const scanLimit = Math.max(1, samples.length - windowLen);
  const hop = Math.max(1, Math.floor(sampleRate * 0.04));
  let bestStart = Math.min(Math.floor(sampleRate * 0.14), scanLimit - 1);
  let bestEnergy = -1;

  for (let s = 0; s < scanLimit; s += hop) {
    let e = 0;
    for (let j = 0; j < windowLen; j += 8) {
      const v = samples[s + j];
      e += v * v;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = s;
    }
  }
  return { startIdx: bestStart, windowLen };
}

function extractWaveformPreview(samples: Float32Array, startIdx: number, windowLen: number, points = 256): Float32Array {
  const out = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const idx = Math.min(samples.length - 1, startIdx + Math.floor((i / points) * windowLen));
    out[i] = samples[idx] ?? 0;
  }
  return out;
}

/**
 * Compute averaged baseband magnitude spectrum (0..4000 Hz, 128 normalized dB bins).
 */
function computeCompactSpectrum(samples: Float32Array, sampleRate: number, bins = 128): Float32Array {
  const nFft = 2048;
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const powerAccum = new Float64Array(nFft / 2);

  // Average up to 6 Hann-windowed frames across the active region
  const hop = Math.max(nFft, Math.floor((samples.length - nFft) / 6));
  let frames = 0;
  for (let start = 0; start + nFft <= samples.length && frames < 6; start += hop) {
    for (let i = 0; i < nFft; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (nFft - 1)));
      re[i] = samples[start + i] * w;
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k < nFft / 2; k++) {
      powerAccum[k] += re[k] * re[k] + im[k] * im[k];
    }
    frames++;
  }

  const out = new Float32Array(bins);
  if (frames === 0) return out;

  const maxBinFreq = 4000;
  const df = sampleRate / nFft;
  const maxK = Math.min(nFft / 2 - 1, Math.floor(maxBinFreq / df));
  const minDb = -65;

  for (let b = 0; b < bins; b++) {
    const k0 = Math.floor((b / bins) * maxK);
    const k1 = Math.max(k0 + 1, Math.floor(((b + 1) / bins) * maxK));
    let sum = 0;
    for (let k = k0; k < k1; k++) {
      sum += powerAccum[k] / frames;
    }
    const mag = Math.sqrt(sum / Math.max(1, k1 - k0)) / (nFft * 0.25);
    const db = 20 * Math.log10(Math.max(1e-5, mag));
    out[b] = Math.max(0, Math.min(1, (db - minDb) / -minDb));
  }
  return out;
}

export function prepareBasebandSource(
  sourceType: ComparisonSourceType,
  sampled: DecodedAudioInfo | null
): PreparedBaseband {
  const sampleRate = DSP_SAMPLE_RATE;
  const useSampled = (sourceType === 'mic' || sourceType === 'upload') && sampled && sampled.samples.length > 0;

  let raw: Float32Array;
  let durationSec: number;
  if (useSampled && sampled) {
    raw = resampleLinear(sampled.samples, sampled.sampleRate, sampleRate, 5.0);
    durationSec = raw.length / sampleRate;
  } else {
    const builtIn = synthesizeBuiltInSource(sourceType, sampleRate);
    raw = builtIn.samples;
    durationSec = builtIn.durationSec;
  }

  const { clean, hilbert } = conditionBasebandAndHilbert(raw, sampleRate);
  const awgn = generateDeterministicAwgn(clean.length);

  // Active mask identifies samples where message carries audible energy (for accurate metrics)
  const activeMask = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i++) {
    if (Math.abs(clean[i]) > 0.03) activeMask[i] = 1;
  }

  const { startIdx, windowLen } = findActivePreviewSlice(clean, sampleRate);
  const waveformPreview = extractWaveformPreview(clean, startIdx, windowLen);
  const spectrumDb = computeCompactSpectrum(clean, sampleRate);

  return {
    samples: clean,
    hilbert,
    awgn,
    sampleRate,
    durationSec,
    activeMask,
    waveformPreview,
    spectrumDb,
  };
}

// ============================================================================
// 4. ACCURATE 6-SCHEME MODULATION -> CHANNEL -> DEMODULATION DSP
// ============================================================================

function computeRms(arr: Float64Array | Float32Array): number {
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i];
  return Math.sqrt(sum / Math.max(1, arr.length));
}

function computeComparisonMetrics(
  ref: Float32Array,
  demod: Float32Array,
  activeMask: Uint8Array
): { nrmsePct: number; correlationPct: number; estimatedSnrDb: number } {
  // Trim 20ms edges to avoid filter boundary transients
  const pad = Math.min(480, Math.floor(ref.length * 0.05));
  let sumRefSq = 0;
  let sumErrSq = 0;
  let sumDemodSq = 0;
  let dot = 0;
  let count = 0;

  for (let i = pad; i < ref.length - pad; i++) {
    if (activeMask[i] === 0 && i % 2 === 1) continue;
    const r = ref[i];
    const d = demod[i];
    sumRefSq += r * r;
    sumDemodSq += d * d;
    const diff = d - r;
    sumErrSq += diff * diff;
    dot += r * d;
    count++;
  }

  if (count === 0 || sumRefSq < 1e-8) {
    return { nrmsePct: 100, correlationPct: 0, estimatedSnrDb: -20 };
  }

  const nrmse = Math.sqrt(sumErrSq / sumRefSq);
  const nrmsePct = Math.min(200, nrmse * 100);
  const denom = Math.sqrt(sumRefSq * sumDemodSq);
  const corr = denom > 1e-8 ? dot / denom : 0;
  const correlationPct = Math.max(-100, Math.min(100, corr * 100));
  const snrDb = 10 * Math.log10(Math.max(1e-4, sumRefSq) / Math.max(1e-6, sumErrSq));

  return {
    nrmsePct,
    correlationPct,
    estimatedSnrDb: Math.max(-25, Math.min(50, snrDb)),
  };
}

function computeAudioQuality(
  ref: Float32Array,
  demod: Float32Array,
  activeMask: Uint8Array,
  refSpec: Float32Array,
  demodSpec: Float32Array,
  estimatedSnrDb: number
): { qualityScore: number; qualityTier: string } {
  const pad = Math.min(480, Math.floor(ref.length * 0.05));
  let sumRef = 0;
  let sumDemod = 0;
  let count = 0;
  for (let i = pad; i < ref.length - pad; i++) {
    if (activeMask[i] === 0 && i % 2 === 1) continue;
    sumRef += ref[i] * ref[i];
    sumDemod += demod[i] * demod[i];
    count++;
  }
  const rmsRef = Math.sqrt(sumRef / Math.max(1, count));
  const rmsDemod = Math.sqrt(sumDemod / Math.max(1, count));

  // Penalize signal dropouts (e.g. DSB-SC quadrature null) and noise blowup
  let energyBalance = 1.0;
  if (rmsRef > 1e-4) {
    const ratio = rmsDemod / rmsRef;
    if (ratio < 0.2) {
      energyBalance = Math.max(0.02, ratio / 0.2);
    } else if (ratio > 1.8) {
      energyBalance = Math.max(0.25, 1.8 / ratio);
    }
  }

  // Spectral magnitude envelope similarity (preserves phase-dispersed SSB intelligibility)
  let specErrSq = 0;
  const bins = Math.min(refSpec.length, demodSpec.length);
  for (let b = 0; b < bins; b++) {
    const diff = demodSpec[b] - refSpec[b];
    specErrSq += diff * diff;
  }
  const specRmse = Math.sqrt(specErrSq / Math.max(1, bins));
  const specSim = Math.max(0, Math.min(1, 1 - specRmse * 2.4));

  // Waveform SNR normalized (-12 dB -> 0, +32 dB -> 1)
  const snrNorm = Math.max(0, Math.min(1, (estimatedSnrDb + 12) / 44));

  const rawScore = energyBalance * (0.58 * snrNorm + 0.42 * specSim) * 100;
  const qualityScore = Math.max(0, Math.min(100, rawScore));

  let qualityTier = 'Poor';
  if (energyBalance < 0.15) qualityTier = 'Signal Null';
  else if (qualityScore >= 82) qualityTier = 'Reference';
  else if (qualityScore >= 65) qualityTier = 'Clear';
  else if (qualityScore >= 45) qualityTier = 'Fair';
  else if (qualityScore >= 25) qualityTier = 'Degraded';

  return { qualityScore, qualityTier };
}

export function rankSchemeResults(
  results: Record<SchemeId, SchemeProcessResult>
): {
  orderedIds: SchemeId[];
  rankByScheme: Record<SchemeId, number>;
} {
  const ids: SchemeId[] = ['cam', 'dsb-sc', 'ssb', 'vsb', 'fm', 'pm'];
  const orderedIds = [...ids].sort((a, b) => {
    const diff = results[b].qualityScore - results[a].qualityScore;
    if (Math.abs(diff) > 0.05) return diff;
    return results[b].estimatedSnrDb - results[a].estimatedSnrDb;
  });
  const rankByScheme = {} as Record<SchemeId, number>;
  orderedIds.forEach((id, idx) => {
    rankByScheme[id] = idx + 1;
  });
  return { orderedIds, rankByScheme };
}

function finalizeAudioOutput(raw: Float64Array, sampleRate: number): Float32Array {
  const len = raw.length;
  const out = new Float32Array(len);
  const fadeSamples = Math.min(160, Math.floor(sampleRate * 0.006));
  for (let i = 0; i < len; i++) {
    let v = raw[i];
    // Smooth saturation above 0.92 to protect ears on loud noise / threshold spikes
    if (Math.abs(v) > 0.92) {
      v = Math.sign(v) * (0.92 + 0.06 * Math.tanh((Math.abs(v) - 0.92) / 0.25));
    }
    if (i < fadeSamples) v *= i / fadeSamples;
    else if (i >= len - fadeSamples) v *= (len - 1 - i) / fadeSamples;
    out[i] = Math.max(-0.98, Math.min(0.98, v));
  }
  return out;
}

export function processSchemeAudio<K extends SchemeId>(
  scheme: K,
  baseband: PreparedBaseband,
  channel: SharedChannelParams,
  schemeParam: SchemeParamsMap[K]
): SchemeProcessResult {
  const { samples: m, hilbert: mHat, awgn, sampleRate } = baseband;
  const len = m.length;
  const fc = CARRIER_FC_HZ;
  const wc = 2 * Math.PI * fc;
  const thetaRad = (channel.phaseErrorDeg * Math.PI) / 180;
  const wRx = 2 * Math.PI * (fc + channel.freqOffsetHz);
  // Fixed RF channel RMS reference = 0.7071 (matching unit-amplitude cosine carrier power = 0.5)
  const targetTxRms = 0.70710678;
  const sigmaNoise = channel.noiseLevel * 0.75;

  const demod = new Float64Array(len);
  let statusLabel = 'Clean Recovery';
  let statusTone: 'nominal' | 'warn' | 'alert' = 'nominal';

  if (scheme === 'cam') {
    const mu = (schemeParam as SchemeParamsMap['cam']).modIndex;
    const rfClean = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      rfClean[i] = (1 + mu * m[i]) * Math.cos(wc * t);
    }
    const txRms = Math.max(1e-5, computeRms(rfClean));
    const txScale = targetTxRms / txRms;

    // Complex baseband I/Q envelope extraction around fc (exact ideal bandpass + diode envelope |z|)
    const envI = new Float64Array(len);
    const envQ = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const rx = rfClean[i] * txScale + awgn[i] * sigmaNoise;
      const ph = wc * t;
      envI[i] = 2 * rx * Math.cos(ph);
      envQ[i] = -2 * rx * Math.sin(ph);
    }
    zeroPhaseLowpassInPlace(envI, 3600, sampleRate);
    zeroPhaseLowpassInPlace(envQ, 3600, sampleRate);

    for (let i = 0; i < len; i++) {
      const mag = Math.hypot(envI[i], envQ[i]);
      demod[i] = mag / (txScale * Math.max(0.05, mu));
    }
    dcBlockInPlace(demod, 22, sampleRate);
    zeroPhaseLowpassInPlace(demod, 3400, sampleRate);

    if (mu > 1.01) {
      statusLabel = `Overmodulated (μ=${mu.toFixed(2)} > 1)`;
      statusTone = 'alert';
    } else if (channel.noiseLevel > 0.22) {
      statusLabel = 'Carrier Noise Floor';
      statusTone = 'warn';
    } else {
      statusLabel = 'Envelope Tracked';
      statusTone = 'nominal';
    }
  } else if (scheme === 'dsb-sc') {
    const rfClean = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      rfClean[i] = m[i] * Math.cos(wc * t);
    }
    const txRms = Math.max(1e-5, computeRms(rfClean));
    const txScale = targetTxRms / txRms;

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const rx = rfClean[i] * txScale + awgn[i] * sigmaNoise;
      demod[i] = (2 * rx * Math.cos(wRx * t + thetaRad)) / txScale;
    }
    const cutoff = (schemeParam as SchemeParamsMap['dsb-sc']).lpfCutoffHz;
    zeroPhaseLowpassInPlace(demod, cutoff, sampleRate);
    dcBlockInPlace(demod, 20, sampleRate);

    const cosTheta = Math.cos(thetaRad);
    if (Math.abs(channel.freqOffsetHz) > 8) {
      statusLabel = `LO Detune (Δf=${channel.freqOffsetHz > 0 ? '+' : ''}${channel.freqOffsetHz} Hz)`;
      statusTone = 'warn';
    } else if (Math.abs(cosTheta) < 0.2) {
      statusLabel = `Quadrature Null (cos Δθ=${cosTheta.toFixed(2)})`;
      statusTone = 'alert';
    } else if (cosTheta < 0) {
      statusLabel = `Inverted Phase (cos Δθ=${cosTheta.toFixed(2)})`;
      statusTone = 'warn';
    } else if (Math.abs(channel.phaseErrorDeg) > 15) {
      statusLabel = `Attenuated (${Math.round(cosTheta * 100)}% gain)`;
      statusTone = 'warn';
    }
  } else if (scheme === 'ssb') {
    const mode = (schemeParam as SchemeParamsMap['ssb']).sideband;
    const sign = mode === 'usb' ? -1 : 1; // USB: cos - sin*Hilbert, LSB: cos + sin*Hilbert
    const rfClean = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const ang = wc * t;
      rfClean[i] = m[i] * Math.cos(ang) + sign * mHat[i] * Math.sin(ang);
    }
    const txRms = Math.max(1e-5, computeRms(rfClean));
    const txScale = targetTxRms / txRms;

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const rx = rfClean[i] * txScale + awgn[i] * sigmaNoise;
      demod[i] = (2 * rx * Math.cos(wRx * t + thetaRad)) / txScale;
    }
    zeroPhaseLowpassInPlace(demod, 3400, sampleRate);
    dcBlockInPlace(demod, 20, sampleRate);

    if (Math.abs(channel.freqOffsetHz) > 8) {
      statusLabel = `Pitch Shifted (${channel.freqOffsetHz > 0 ? '+' : ''}${channel.freqOffsetHz} Hz)`;
      statusTone = 'warn';
    } else if (Math.abs(channel.phaseErrorDeg) > 20) {
      statusLabel = `Phase Dispersed (Δθ=${channel.phaseErrorDeg}°)`;
      statusTone = 'warn';
    } else {
      statusLabel = `${mode.toUpperCase()} Coherent`;
      statusTone = 'nominal';
    }
  } else if (scheme === 'vsb') {
    const vestigeRatio = (schemeParam as SchemeParamsMap['vsb']).vestigeRatio;
    const fv = Math.max(120, vestigeRatio * BASEBAND_BW_HZ);

    // Generate DSB-SC and apply Nyquist asymmetric vestigial filter in FFT domain
    const nFft = nextPow2(len);
    const re = new Float64Array(nFft);
    const im = new Float64Array(nFft);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      re[i] = m[i] * Math.cos(wc * t);
    }
    fftInPlace(re, im, false);

    const df = sampleRate / nFft;
    for (let k = 0; k < nFft; k++) {
      const freq = k <= nFft / 2 ? k * df : (nFft - k) * df;
      let h = 0;
      if (freq >= fc - fv && freq <= fc + BASEBAND_BW_HZ + 250) {
        if (freq <= fc + fv) {
          // Symmetric Nyquist vestigial roll-off: H(fc + d) + H(fc - d) = 1
          h = 0.5 * (1 + Math.sin((Math.PI * (freq - fc)) / (2 * fv)));
        } else if (freq <= fc + BASEBAND_BW_HZ) {
          h = 1.0;
        } else {
          const u = (freq - (fc + BASEBAND_BW_HZ)) / 250;
          h = 0.5 * (1 + Math.cos(Math.PI * u));
        }
      }
      re[k] *= h;
      im[k] *= h;
    }
    fftInPlace(re, im, true);

    const rfClean = new Float64Array(len);
    for (let i = 0; i < len; i++) rfClean[i] = re[i];
    const txRms = Math.max(1e-5, computeRms(rfClean));
    const txScale = targetTxRms / txRms;

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const rx = rfClean[i] * txScale + awgn[i] * sigmaNoise;
      // Factor 4 compensates for half-sideband VSB filter amplitude (0.5 at carrier)
      demod[i] = (4 * rx * Math.cos(wRx * t + thetaRad)) / txScale;
    }
    zeroPhaseLowpassInPlace(demod, 3400, sampleRate);
    dcBlockInPlace(demod, 20, sampleRate);

    if (Math.abs(channel.freqOffsetHz) > 8) {
      statusLabel = `LO Offset Distortion`;
      statusTone = 'warn';
    } else if (Math.abs(channel.phaseErrorDeg) > 25) {
      statusLabel = `Quadrature Vestige Leak`;
      statusTone = Math.abs(channel.phaseErrorDeg) > 70 ? 'alert' : 'warn';
    } else {
      statusLabel = `Nyquist Vestige (${Math.round(vestigeRatio * 100)}%)`;
      statusTone = 'nominal';
    }
  } else if (scheme === 'fm') {
    const devHz = (schemeParam as SchemeParamsMap['fm']).deviationHz;
    const dt = 1 / sampleRate;
    const zI = new Float64Array(len);
    const zQ = new Float64Array(len);

    let phaseInt = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      if (i > 0) {
        phaseInt += 2 * Math.PI * devHz * 0.5 * (m[i] + m[i - 1]) * dt;
      }
      const tx = Math.cos(wc * t + phaseInt);
      const rx = tx + awgn[i] * sigmaNoise;
      const rxAngle = wRx * t + thetaRad;
      zI[i] = 2 * rx * Math.cos(rxAngle);
      zQ[i] = -2 * rx * Math.sin(rxAngle);
    }

    // Complex IF filter centered at RX baseband: Carson-like IF passband
    const ifCutoff = Math.min(fc - 700, devHz + BASEBAND_BW_HZ + 300);
    zeroPhaseLowpassInPlace(zI, ifCutoff, sampleRate);
    zeroPhaseLowpassInPlace(zQ, ifCutoff, sampleRate);

    // Polar frequency discriminator: f_hat[n] = (fs / 2π) * arg(z[n] * conj(z[n-1]))
    const scaleInv = sampleRate / (2 * Math.PI * Math.max(100, devHz));
    let clickCount = 0;
    for (let i = 1; i < len; i++) {
      const aRe = zI[i];
      const aIm = zQ[i];
      const bRe = zI[i - 1];
      const bIm = zQ[i - 1];
      const prodRe = aRe * bRe + aIm * bIm;
      const prodIm = aIm * bRe - aRe * bIm;
      const dPhi = Math.atan2(prodIm, prodRe);
      if (Math.abs(dPhi) > Math.PI * 0.72) clickCount++;
      demod[i] = dPhi * scaleInv;
    }
    demod[0] = demod[1] ?? 0;

    dcBlockInPlace(demod, 24, sampleRate);
    zeroPhaseLowpassInPlace(demod, 3400, sampleRate);

    if (clickCount > 12 || channel.noiseLevel > 0.34) {
      statusLabel = 'FM Threshold Clicks';
      statusTone = 'alert';
    } else if (channel.noiseLevel > 0.08) {
      statusLabel = 'FM Quieting Active';
      statusTone = 'nominal';
    } else {
      statusLabel = `Δf = ${devHz} Hz`;
      statusTone = 'nominal';
    }
  } else {
    // 'pm': Phase Modulation with Complex Baseband Unwrapped Phase Demodulation
    const kp = (schemeParam as SchemeParamsMap['pm']).sensitivityRad;
    const zI = new Float64Array(len);
    const zQ = new Float64Array(len);

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const tx = Math.cos(wc * t + kp * m[i]);
      const rx = tx + awgn[i] * sigmaNoise;
      const rxAngle = wRx * t + thetaRad;
      zI[i] = 2 * rx * Math.cos(rxAngle);
      zQ[i] = -2 * rx * Math.sin(rxAngle);
    }

    const ifCutoff = Math.min(fc - 700, BASEBAND_BW_HZ * (1 + 0.85 * kp));
    zeroPhaseLowpassInPlace(zI, ifCutoff, sampleRate);
    zeroPhaseLowpassInPlace(zQ, ifCutoff, sampleRate);

    let prevWrapped = Math.atan2(zQ[0], zI[0]);
    let unwrapped = prevWrapped;
    let wrapErrors = 0;
    demod[0] = unwrapped / Math.max(0.1, kp);

    for (let i = 1; i < len; i++) {
      const w = Math.atan2(zQ[i], zI[i]);
      let diff = w - prevWrapped;
      while (diff > Math.PI) {
        diff -= 2 * Math.PI;
        wrapErrors++;
      }
      while (diff < -Math.PI) {
        diff += 2 * Math.PI;
        wrapErrors++;
      }
      unwrapped += diff;
      prevWrapped = w;
      demod[i] = unwrapped / Math.max(0.1, kp);
    }

    // DC-block absorbs constant Δθ and turns small constant Δf slope into steady offset
    dcBlockInPlace(demod, 24, sampleRate);
    zeroPhaseLowpassInPlace(demod, 3400, sampleRate);

    if (kp > 3.1 || wrapErrors > 20) {
      statusLabel = kp > 3.1 ? 'Phase Wrapping (kp > π)' : 'Cycle-Slip Threshold';
      statusTone = 'alert';
    } else if (Math.abs(channel.freqOffsetHz) > 40) {
      statusLabel = 'LO Ramp Offset';
      statusTone = 'warn';
    } else {
      statusLabel = `kp = ${kp.toFixed(1)} rad`;
      statusTone = 'nominal';
    }
  }

  const finalSamples = finalizeAudioOutput(demod, sampleRate);
  const { startIdx, windowLen } = findActivePreviewSlice(m, sampleRate);
  const waveformPreview = extractWaveformPreview(finalSamples, startIdx, windowLen);
  const spectrumDb = computeCompactSpectrum(finalSamples, sampleRate);
  const metrics = computeComparisonMetrics(m, finalSamples, baseband.activeMask);
  const quality = computeAudioQuality(
    m,
    finalSamples,
    baseband.activeMask,
    baseband.spectrumDb,
    spectrumDb,
    metrics.estimatedSnrDb
  );

  return {
    id: scheme,
    demodSamples: finalSamples,
    waveformPreview,
    referencePreview: baseband.waveformPreview,
    spectrumDb,
    refSpectrumDb: baseband.spectrumDb,
    nrmsePct: metrics.nrmsePct,
    correlationPct: metrics.correlationPct,
    estimatedSnrDb: metrics.estimatedSnrDb,
    qualityScore: quality.qualityScore,
    qualityTier: quality.qualityTier,
    statusLabel,
    statusTone,
  };
}

// ============================================================================
// 5. EXCLUSIVE SINGLE-PLAYBACK WEB AUDIO ENGINE + MICROPHONE CAPTURE
// ============================================================================

export type ActivePlaybackTarget = 'original' | SchemeId | null;

export class AudioComparisonPlayer {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeTarget: ActivePlaybackTarget = null;
  private onEndedCallback: (() => void) | null = null;

  // Microphone recording state
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micRecorder: MediaRecorder | null = null;
  private micChunks: BlobPart[] = [];
  private micScratch: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  private micResolve: ((info: DecodedAudioInfo) => void) | null = null;
  private micReject: ((err: Error) => void) | null = null;
  private micStartMs = 0;

  private ensureContext(): AudioContext {
    if (!this.audioCtx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    if (!this.masterGain) {
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.value = 0.8;
      this.masterGain.connect(this.audioCtx.destination);
    }
    return this.audioCtx;
  }

  public setVolume(volume: number): void {
    if (!this.audioCtx || !this.masterGain) return;
    const safe = Math.max(0, Math.min(1, volume));
    this.masterGain.gain.setTargetAtTime(safe, this.audioCtx.currentTime, 0.015);
  }

  public playSamples(
    target: Exclude<ActivePlaybackTarget, null>,
    samples: Float32Array,
    sampleRate: number,
    volume: number,
    loop = true,
    onEnded?: () => void
  ): void {
    this.stop();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(this.masterGain);

    this.masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);
    this.activeSource = src;
    this.activeTarget = target;
    this.onEndedCallback = onEnded ?? null;

    src.onended = () => {
      if (this.activeSource === src) {
        this.activeSource = null;
        this.activeTarget = null;
        this.onEndedCallback?.();
      }
    };

    src.start(0);
  }

  public stop(): void {
    if (this.activeSource) {
      const src = this.activeSource;
      this.activeSource = null;
      this.activeTarget = null;
      this.onEndedCallback = null;
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    }
  }

  public getActiveTarget(): ActivePlaybackTarget {
    return this.activeTarget;
  }

  public async startMicRecording(): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }
    this.cancelMicRecording();
    this.stop();

    const ctx = this.ensureContext();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.micStream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micSource.connect(this.micAnalyser);
    this.micScratch = new Float32Array(new ArrayBuffer(this.micAnalyser.fftSize * 4));
    this.micChunks = [];
    this.micStartMs = performance.now();

    const recorder = new MediaRecorder(stream);
    this.micRecorder = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.micChunks.push(ev.data);
    };

    recorder.onstop = async () => {
      const resolve = this.micResolve;
      const reject = this.micReject;
      this.micResolve = null;
      this.micReject = null;

      const mimeType = recorder.mimeType || 'audio/webm';
      const chunks = this.micChunks;
      this.cleanupMic();

      if (!resolve) return;
      try {
        if (chunks.length === 0) throw new Error('No audio data captured.');
        const blob = new Blob(chunks, { type: mimeType });
        const decoded = await decodeAudioBlob(blob, 'My Voice (Mic)');
        resolve({ ...decoded, name: `Mic Recording (${decoded.durationSec.toFixed(1)}s)` });
      } catch (err) {
        reject?.(err instanceof Error ? err : new Error('Failed to decode microphone audio.'));
      }
    };

    recorder.start(100);
  }

  public stopMicRecording(): Promise<DecodedAudioInfo> {
    return new Promise((resolve, reject) => {
      if (!this.micRecorder || this.micRecorder.state === 'inactive') {
        this.cleanupMic();
        reject(new Error('Microphone is not recording.'));
        return;
      }
      this.micResolve = resolve;
      this.micReject = reject;
      try {
        this.micRecorder.stop();
      } catch (err) {
        this.cleanupMic();
        reject(err instanceof Error ? err : new Error('Could not stop recording.'));
      }
    });
  }

  public cancelMicRecording(): void {
    this.micResolve = null;
    this.micReject = null;
    if (this.micRecorder && this.micRecorder.state !== 'inactive') {
      try {
        this.micRecorder.stop();
      } catch {
        // Ignore
      }
    }
    this.cleanupMic();
  }

  private cleanupMic(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignore
      }
      this.micSource = null;
    }
    this.micAnalyser = null;
    this.micRecorder = null;
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  public readMicLevel(): { rms: number; elapsedSec: number } {
    const elapsedSec = this.micStartMs > 0 ? (performance.now() - this.micStartMs) / 1000 : 0;
    if (!this.micAnalyser) return { rms: 0, elapsedSec };
    this.micAnalyser.getFloatTimeDomainData(this.micScratch);
    let sumSq = 0;
    for (let i = 0; i < this.micScratch.length; i++) {
      sumSq += this.micScratch[i] * this.micScratch[i];
    }
    const rms = Math.min(1, Math.sqrt(sumSq / this.micScratch.length) * 3.5);
    return { rms, elapsedSec };
  }

  public dispose(): void {
    this.cancelMicRecording();
    this.stop();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.masterGain = null;
  }
}
