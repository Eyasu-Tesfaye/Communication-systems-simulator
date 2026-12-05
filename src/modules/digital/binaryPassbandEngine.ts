/**
 * Mathematical & DSP Simulation Engine for Module 3.6:
 * Binary Passband Lab (BASK/OOK, BFSK, BPSK)
 */

export type BinaryPassbandScheme = 'bask' | 'bfsk' | 'bpsk';
export type WaveformPulseShape = 'rect' | 'rc';
export type WaveformViewMode = 'all' | BinaryPassbandScheme;
export type ControllerPosition = 'below' | 'top' | 'left' | 'right';
export type BinaryPassbandTab = 'waveforms' | 'detection' | 'ber';

export const DEFAULT_BITSTREAM = '10110010';
export const RC_ROLLOFF_ALPHA = 0.35;

/**
 * Sanitize an 8-to-16 bit binary string cleanly.
 */
export function sanitizeBinaryBits(raw: string, fallback = DEFAULT_BITSTREAM): string {
  const cleaned = raw.replace(/[^01]/g, '').slice(0, 16);
  if (cleaned.length >= 8) return cleaned;
  if (cleaned.length === 0) return fallback;
  return (cleaned + fallback).slice(0, 8);
}

/**
 * Generate a balanced pseudo-random bitstream of length 8..16
 * ensuring both 0s and 1s and transitions exist for clear waveform inspection.
 */
export function generateRandomBitstream(length = 8): string {
  const safeLen = Math.max(8, Math.min(16, length));
  for (let attempt = 0; attempt < 20; attempt++) {
    let bits = '';
    let ones = 0;
    let transitions = 0;
    for (let i = 0; i < safeLen; i++) {
      const bit = Math.random() < 0.5 ? '0' : '1';
      if (bit === '1') ones++;
      if (i > 0 && bit !== bits[i - 1]) transitions++;
      bits += bit;
    }
    if (ones >= 2 && ones <= safeLen - 2 && transitions >= 3) {
      return bits;
    }
  }
  return '1011001010010110'.slice(0, safeLen);
}

/**
 * High-accuracy complementary error function erfc(x)
 * (Numerical Recipes / Press et al. Chebyshev approximation, max error < 1.2e-7).
 */
export function erfcExact(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

/**
 * Standard Gaussian tail Q-function: Q(x) = 0.5 * erfc(x / sqrt(2))
 */
export function qFunc(x: number): number {
  return 0.5 * erfcExact(x / Math.SQRT2);
}

/**
 * Theoretical coherent BER curves under equal average bit energy E_b:
 * - BPSK (antipodal, d_min = 2*sqrt(E_b)):      P_b = Q(sqrt(2*E_b/N_0)) = 0.5*erfc(sqrt(E_b/N_0))
 * - Coherent BFSK (orthogonal, d_min = sqrt(2E_b)): P_b = Q(sqrt(E_b/N_0))
 * - Coherent BASK/OOK (on-off, d_min = sqrt(2E_b)): P_b = Q(sqrt(E_b/N_0))
 */
export function theoreticalBerBpsk(ebN0Db: number): number {
  const lin = Math.pow(10, ebN0Db / 10);
  return 0.5 * erfcExact(Math.sqrt(lin));
}

export function theoreticalBerBfskCoherent(ebN0Db: number): number {
  const lin = Math.pow(10, ebN0Db / 10);
  return qFunc(Math.sqrt(lin));
}

export function theoreticalBerOookCoherent(ebN0Db: number, thresholdFracOfA = 0.5): number {
  const lin = Math.pow(10, ebN0Db / 10);
  // With bit 0 at 0 and bit 1 at A = sqrt(2*E_b), noise std sigma = A / (2 * sqrt(E_b/N_0))
  // P(err|0) = Q(gamma / sigma) = Q(2 * f * sqrt(E_b/N_0))
  // P(err|1) = Q((A - gamma) / sigma) = Q(2 * (1 - f) * sqrt(E_b/N_0))
  const sqrtSnr = Math.sqrt(lin);
  const f = Math.max(0.02, Math.min(0.98, thresholdFracOfA));
  return 0.5 * qFunc(2 * f * sqrtSnr) + 0.5 * qFunc(2 * (1 - f) * sqrtSnr);
}

/**
 * Normalized sinc(x) = sin(pi*x) / (pi*x)
 */
export function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/**
 * Time-domain raised cosine pulse p_RC(u; alpha), where u = t / T_b.
 */
export function raisedCosinePulse(u: number, alpha = RC_ROLLOFF_ALPHA): number {
  if (Math.abs(u) < 1e-8) return 1;
  const denom = 1 - Math.pow(2 * alpha * u, 2);
  if (Math.abs(denom) < 1e-6) {
    return (Math.PI / 4) * sinc(1 / (2 * alpha));
  }
  return sinc(u) * (Math.cos(Math.PI * alpha * u) / denom);
}

/**
 * Frequency-domain raised cosine pulse magnitude |G_RC(f * T_b; alpha)| in [0, 1].
 */
export function raisedCosineFreqMag(fNorm: number, alpha = RC_ROLLOFF_ALPHA): number {
  const af = Math.abs(fNorm);
  const fPass = (1 - alpha) / 2;
  const fStop = (1 + alpha) / 2;
  if (af <= fPass) return 1;
  if (af >= fStop) return 0;
  return 0.5 * (1 + Math.cos((Math.PI / alpha) * (af - fPass)));
}

/**
 * Standard Box-Muller Gaussian N(0, 1) sample.
 */
export function randNormal(): number {
  let u1 = 0;
  let u2 = 0;
  while (u1 <= 1e-12) u1 = Math.random();
  while (u2 <= 1e-12) u2 = Math.random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// ============================================================================
// Sub-Tab 1: Synchronized Waveforms & Passband Spectra
// ============================================================================

export interface PassbandWaveformResult {
  bits: number[];
  tBit: Float64Array; // Normalized time in bit periods [0, N]
  basebandNrz: Float64Array; // 0 or 1 step waveform
  bask: Float64Array;
  bfsk: Float64Array;
  bpsk: Float64Array;
  baskEnv: Float64Array;
  bfskEnv: Float64Array;
  bpskEnv: Float64Array;
  phaseReversalBitIndices: number[]; // Indices k in 1..N-1 where b[k] !== b[k-1]
  f0CyclesPerBit: number;
  f1CyclesPerBit: number;
  maxAmp: number;
}

export function computePassbandWaveforms(
  bitString: string,
  carrierAmpV: number,
  carrierCyclesPerBit: number,
  bfskDeltaFOverRb: number,
  pulseShape: WaveformPulseShape
): PassbandWaveformResult {
  const clean = sanitizeBinaryBits(bitString);
  const bits = clean.split('').map((c) => (c === '1' ? 1 : 0));
  const nBits = bits.length;

  const samplesPerBit = 96;
  const totalSamples = nBits * samplesPerBit;

  const tBit = new Float64Array(totalSamples + 1);
  const basebandNrz = new Float64Array(totalSamples + 1);
  const bask = new Float64Array(totalSamples + 1);
  const bfsk = new Float64Array(totalSamples + 1);
  const bpsk = new Float64Array(totalSamples + 1);
  const baskEnv = new Float64Array(totalSamples + 1);
  const bfskEnv = new Float64Array(totalSamples + 1);
  const bpskEnv = new Float64Array(totalSamples + 1);

  const phaseReversalBitIndices: number[] = [];
  for (let k = 1; k < nBits; k++) {
    if (bits[k] !== bits[k - 1]) {
      phaseReversalBitIndices.push(k);
    }
  }

  // Tone frequencies in cycles per bit (f_c / R_b ± Δf / R_b)
  const f0 = Math.max(0.5, carrierCyclesPerBit - bfskDeltaFOverRb);
  const f1 = carrierCyclesPerBit + bfskDeltaFOverRb;

  const dt = 1 / samplesPerBit;
  let bfskPhase = 0;

  // Pad bit wings cleanly for Raised Cosine convolution so edges stay natural
  const getPaddedBit = (idx: number): number => {
    if (idx < 0) return bits[0];
    if (idx >= nBits) return bits[nBits - 1];
    return bits[idx];
  };

  for (let i = 0; i <= totalSamples; i++) {
    const t = i * dt; // in units of T_b
    const bitIdx = Math.min(nBits - 1, Math.floor(t));
    const b = bits[bitIdx];

    tBit[i] = t;
    basebandNrz[i] = b;

    const carrierCos = Math.cos(2 * Math.PI * carrierCyclesPerBit * t);

    if (pulseShape === 'rect') {
      const baskG = b; // 1 for bit 1, 0 for bit 0
      const bpskG = 1 - 2 * b; // +1 for bit 0, -1 for bit 1

      baskEnv[i] = carrierAmpV * baskG;
      bpskEnv[i] = carrierAmpV * Math.abs(bpskG);
      bfskEnv[i] = carrierAmpV;

      bask[i] = carrierAmpV * baskG * carrierCos;
      bpsk[i] = carrierAmpV * bpskG * carrierCos;

      // Exact BFSK: s(t) = A cos(2π f_b t) with smooth continuous phase tracking across bit intervals
      if (i > 0) {
        const prevBitIdx = Math.min(nBits - 1, Math.floor((i - 1) * dt));
        const instF = bits[prevBitIdx] === 1 ? f1 : f0;
        bfskPhase += 2 * Math.PI * instF * dt;
      }
      bfsk[i] = carrierAmpV * Math.cos(bfskPhase);
    } else {
      // Raised Cosine (alpha = 0.35) pulse shaping: zero-ISI at bit centers k + 0.5
      let baskBase = 0;
      let bpskBase = 0;
      const kCenter = Math.floor(t);
      const span = 4;
      for (let k = kCenter - span; k <= kCenter + span; k++) {
        const bk = getPaddedBit(k);
        const p = raisedCosinePulse(t - (k + 0.5), RC_ROLLOFF_ALPHA);
        baskBase += bk * p;
        bpskBase += (1 - 2 * bk) * p;
      }

      baskEnv[i] = carrierAmpV * Math.max(0, baskBase);
      bpskEnv[i] = carrierAmpV * Math.abs(bpskBase);
      bfskEnv[i] = carrierAmpV;

      bask[i] = carrierAmpV * baskBase * carrierCos;
      bpsk[i] = carrierAmpV * bpskBase * carrierCos;

      // Smooth RC-shaped instantaneous frequency for constant-envelope BFSK
      if (i > 0) {
        // Use symmetric RC-filtered polar data: bit 1 -> +1 (+Δf), bit 0 -> -1 (-Δf)
        const polarFreqDev = -bpskBase; // +1 for bit 1, -1 for bit 0
        const instF = Math.max(0.5, carrierCyclesPerBit + bfskDeltaFOverRb * polarFreqDev);
        bfskPhase += 2 * Math.PI * instF * dt;
      }
      bfsk[i] = carrierAmpV * Math.cos(bfskPhase);
    }
  }

  return {
    bits,
    tBit,
    basebandNrz,
    bask,
    bfsk,
    bpsk,
    baskEnv,
    bfskEnv,
    bpskEnv,
    phaseReversalBitIndices,
    f0CyclesPerBit: f0,
    f1CyclesPerBit: f1,
    maxAmp: carrierAmpV * (pulseShape === 'rc' ? 1.25 : 1.08),
  };
}

export interface PassbandSpectrumResult {
  freqOffsetRb: Float64Array; // (f - f_c) / R_b
  baskMag: Float64Array;
  bfskMag: Float64Array;
  bpskMag: Float64Array;
  baskCarrierImpulseAmp: number; // Discrete carrier spectral line height at f = f_c
  bpskCarrierImpulseAmp: number; // 0 for balanced bits (small residual if imbalanced)
  bfskToneImpulseAmp: number; // Tone spikes at f_0 and f_1 for rectangular FSK
  fSpanRb: number; // Half-span in units of R_b
  bwBaskBpskRb: number; // Occupied passband BW in multiples of R_b
  bwBfskRb: number; // Occupied passband BW in multiples of R_b
  orthogonalityIndex: number; // 2 * Δf * T_b
  bitBalanceRatio: number; // fraction of 1s in bitstream
}

export function computePassbandSpectra(
  bitString: string,
  carrierAmpV: number,
  bfskDeltaFOverRb: number,
  pulseShape: WaveformPulseShape
): PassbandSpectrumResult {
  const clean = sanitizeBinaryBits(bitString);
  const bits: number[] = clean.split('').map((c) => (c === '1' ? 1 : 0));
  const ones = bits.reduce<number>((acc, b) => acc + b, 0);
  const p1 = ones / bits.length;
  const p0 = 1 - p1;

  const fSpanRb = Math.max(4.5, bfskDeltaFOverRb + 3.0);
  const numBins = 420;
  const freqOffsetRb = new Float64Array(numBins + 1);
  const baskMag = new Float64Array(numBins + 1);
  const bfskMag = new Float64Array(numBins + 1);
  const bpskMag = new Float64Array(numBins + 1);

  const pulseMag = (dfRb: number): number => {
    if (pulseShape === 'rect') {
      return Math.abs(sinc(dfRb));
    }
    return raisedCosineFreqMag(dfRb, RC_ROLLOFF_ALPHA);
  };

  // Scale relative to carrier amplitude A (normalized cleanly to [0, 1] for curve shape, scaled by A/2)
  // Passband BPSK continuous magnitude envelope: (A/2) * |G(f - fc)|
  // Passband BASK/OOK continuous magnitude envelope: (A/4) * |G(f - fc)| + discrete carrier line at fc
  // Passband BFSK dual-lobe magnitude envelope: lobes centered at f0 = fc - Δf and f1 = fc + Δf
  const scale = carrierAmpV / 2;

  for (let i = 0; i <= numBins; i++) {
    const df = -fSpanRb + (i / numBins) * (2 * fSpanRb);
    freqOffsetRb[i] = df;

    const gCenter = pulseMag(df);
    const gLower = pulseMag(df + bfskDeltaFOverRb);
    const gUpper = pulseMag(df - bfskDeltaFOverRb);

    // BPSK continuous magnitude spectrum |S_BPSK(f)| (unit variance polar modulation)
    bpskMag[i] = scale * gCenter;

    // BASK/OOK continuous magnitude spectrum |S_BASK(f)| (half the continuous amplitude of BPSK + discrete carrier line)
    baskMag[i] = scale * 0.58 * gCenter;

    // BFSK dual spectral lobes at f_c - Δf and f_c + Δf
    bfskMag[i] = scale * 0.78 * Math.sqrt(p0 * gLower * gLower + p1 * gUpper * gUpper) * Math.SQRT2;
  }

  // Discrete spectral line amplitudes
  const baskCarrierImpulseAmp = scale * (0.45 + 0.55 * p1) * 1.15;
  // Balanced BPSK completely suppresses carrier; slight residual only if bits are imbalanced
  const bpskCarrierImpulseAmp = Math.abs(p0 - p1) < 0.01 ? 0 : scale * Math.abs(p0 - p1) * 0.35;
  const bfskToneImpulseAmp = pulseShape === 'rect' ? scale * 0.42 : 0;

  const baseBw = pulseShape === 'rect' ? 2.0 : 1 + RC_ROLLOFF_ALPHA; // 2*Rb (null-to-null) vs (1+α)*Rb
  const bwBaskBpskRb = baseBw;
  const bwBfskRb = 2 * bfskDeltaFOverRb + baseBw;

  return {
    freqOffsetRb,
    baskMag,
    bfskMag,
    bpskMag,
    baskCarrierImpulseAmp,
    bpskCarrierImpulseAmp,
    bfskToneImpulseAmp,
    fSpanRb,
    bwBaskBpskRb,
    bwBfskRb,
    orthogonalityIndex: 2 * bfskDeltaFOverRb,
    bitBalanceRatio: p1,
  };
}

// ============================================================================
// Sub-Tab 2: Coherent / Threshold Detection & AWGN Constellation
// ============================================================================

export interface AwgnScatterSample {
  id: number;
  bit: 0 | 1;
  detectedBit: 0 | 1;
  x: number; // I-axis (or Tone f0 axis for BFSK)
  y: number; // Q-axis (or Tone f1 axis for BFSK)
  decisionStat: number; // Scalar statistic compared to threshold
  isError: boolean;
}

export interface SequenceDetectionItem {
  bitIndex: number;
  txBit: 0 | 1;
  rxBit: 0 | 1;
  decisionStat: number; // z_k or y_k
  threshold: number;
  isError: boolean;
}

export interface DetectionAnalytics {
  ebN0Linear: number;
  eb: number;
  n0: number;
  noiseVariance: number; // sigma^2 = N_0 / 2
  noiseSigma: number; // sigma = sqrt(N_0 / 2)
  ookAmpA: number; // A = sqrt(2*E_b) for equal average bit energy E_b
  thresholdValue: number; // gamma for OOK, 0 for BPSK/BFSK
  dMin: number; // Minimum Euclidean distance
  theoreticalBer: number;
}

/**
 * Compute normalized signal-space parameters (with average bit energy E_b = 1.0):
 * - BPSK: ideal points at (+sqrt(E_b), 0) [bit 0] and (-sqrt(E_b), 0) [bit 1], d_min = 2*sqrt(E_b) = 2.0
 * - BASK/OOK: ideal points at (0, 0) [bit 0] and (+A, 0) [bit 1] where A = sqrt(2*E_b) = 1.4142, d_min = A = sqrt(2*E_b)
 * - BFSK: ideal points at (sqrt(E_b), 0) [bit 0] and (0, sqrt(E_b)) [bit 1], d_min = sqrt(2*E_b) = 1.4142
 * Noise per orthogonal dimension: sigma^2 = N_0 / 2 = E_b / (2 * (E_b/N_0))
 */
export function computeDetectionAnalytics(
  scheme: BinaryPassbandScheme,
  ebN0Db: number,
  ookThresholdOffsetFrac: number // offset relative to A, in [-0.35, +0.35], so gamma = (0.5 + offset)*A
): DetectionAnalytics {
  const eb = 1.0;
  const ebN0Linear = Math.pow(10, ebN0Db / 10);
  const n0 = eb / ebN0Linear;
  const noiseVariance = n0 / 2;
  const noiseSigma = Math.sqrt(noiseVariance);
  const ookAmpA = Math.sqrt(2 * eb); // A = sqrt(2*E_b) for equal average bit energy

  if (scheme === 'bask') {
    const frac = Math.max(0.1, Math.min(0.9, 0.5 + ookThresholdOffsetFrac));
    const thresholdValue = frac * ookAmpA;
    return {
      ebN0Linear,
      eb,
      n0,
      noiseVariance,
      noiseSigma,
      ookAmpA,
      thresholdValue,
      dMin: ookAmpA,
      theoreticalBer: theoreticalBerOookCoherent(ebN0Db, frac),
    };
  }

  if (scheme === 'bpsk') {
    return {
      ebN0Linear,
      eb,
      n0,
      noiseVariance,
      noiseSigma,
      ookAmpA,
      thresholdValue: 0,
      dMin: 2 * Math.sqrt(eb),
      theoreticalBer: theoreticalBerBpsk(ebN0Db),
    };
  }

  // BFSK
  return {
    ebN0Linear,
    eb,
    n0,
    noiseVariance,
    noiseSigma,
    ookAmpA,
    thresholdValue: 0,
    dMin: Math.sqrt(2 * eb),
    theoreticalBer: theoreticalBerBfskCoherent(ebN0Db),
  };
}

/**
 * Generate a burst of noisy AWGN constellation samples.
 * Each sample carries raw standard normal noise (n0, n1) so if we only want burst accumulation,
 * we generate fresh samples at the current E_b/N_0 and classify them cleanly.
 */
export interface RawNoiseSample {
  id: number;
  bit: 0 | 1;
  n1: number; // N(0,1) along primary axis
  n2: number; // N(0,1) along orthogonal axis
}

export function createRawNoiseBurst(count: number, startId = 0): RawNoiseSample[] {
  const out: RawNoiseSample[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: startId + i,
      bit: Math.random() < 0.5 ? 0 : 1,
      n1: randNormal(),
      n2: randNormal(),
    });
  }
  return out;
}

export function projectScatterSamples(
  rawSamples: RawNoiseSample[],
  scheme: BinaryPassbandScheme,
  analytics: DetectionAnalytics
): AwgnScatterSample[] {
  const { noiseSigma, ookAmpA, thresholdValue, eb } = analytics;
  const sqrtEb = Math.sqrt(eb);

  return rawSamples.map((s) => {
    if (scheme === 'bask') {
      const idealX = s.bit === 1 ? ookAmpA : 0;
      const x = idealX + noiseSigma * s.n1;
      const y = noiseSigma * s.n2;
      const detectedBit: 0 | 1 = x >= thresholdValue ? 1 : 0;
      return {
        id: s.id,
        bit: s.bit,
        detectedBit,
        x,
        y,
        decisionStat: x,
        isError: detectedBit !== s.bit,
      };
    }

    if (scheme === 'bpsk') {
      // Prompt convention: y = (1 - 2b)*sqrt(E_b) + n -> bit 0 at +sqrt(E_b), bit 1 at -sqrt(E_b)
      const idealX = (1 - 2 * s.bit) * sqrtEb;
      const x = idealX + noiseSigma * s.n1;
      const y = noiseSigma * s.n2;
      const detectedBit: 0 | 1 = x < 0 ? 1 : 0;
      return {
        id: s.id,
        bit: s.bit,
        detectedBit,
        x,
        y,
        decisionStat: x,
        isError: detectedBit !== s.bit,
      };
    }

    // BFSK orthogonal 2D: bit 0 -> (sqrt(E_b), 0), bit 1 -> (0, sqrt(E_b))
    const idealX = s.bit === 0 ? sqrtEb : 0;
    const idealY = s.bit === 1 ? sqrtEb : 0;
    const x = idealX + noiseSigma * s.n1;
    const y = idealY + noiseSigma * s.n2;
    const decisionStat = y - x; // > 0 => bit 1 (closer to tone f1), <= 0 => bit 0 (closer to tone f0)
    const detectedBit: 0 | 1 = decisionStat > 0 ? 1 : 0;
    return {
      id: s.id,
      bit: s.bit,
      detectedBit,
      x,
      y,
      decisionStat,
      isError: detectedBit !== s.bit,
    };
  });
}

/**
 * Project sequence noise realizations for the active bitstream b[k] into matched-filter decision stats.
 */
export function evaluateSequenceDetection(
  bitString: string,
  seqNoise: Array<{ n1: number; n2: number }>,
  scheme: BinaryPassbandScheme,
  analytics: DetectionAnalytics
): SequenceDetectionItem[] {
  const clean = sanitizeBinaryBits(bitString);
  const { noiseSigma, ookAmpA, thresholdValue, eb } = analytics;
  const sqrtEb = Math.sqrt(eb);

  return clean.split('').map((ch, idx) => {
    const txBit: 0 | 1 = ch === '1' ? 1 : 0;
    const n = seqNoise[idx] ?? { n1: 0, n2: 0 };

    if (scheme === 'bask') {
      const z = (txBit === 1 ? ookAmpA : 0) + noiseSigma * n.n1;
      const rxBit: 0 | 1 = z >= thresholdValue ? 1 : 0;
      return {
        bitIndex: idx,
        txBit,
        rxBit,
        decisionStat: z,
        threshold: thresholdValue,
        isError: rxBit !== txBit,
      };
    }

    if (scheme === 'bpsk') {
      const y = (1 - 2 * txBit) * sqrtEb + noiseSigma * n.n1;
      const rxBit: 0 | 1 = y < 0 ? 1 : 0;
      return {
        bitIndex: idx,
        txBit,
        rxBit,
        decisionStat: y,
        threshold: 0,
        isError: rxBit !== txBit,
      };
    }

    // BFSK: z_k = y_1 - y_0
    const y0 = (txBit === 0 ? sqrtEb : 0) + noiseSigma * n.n1;
    const y1 = (txBit === 1 ? sqrtEb : 0) + noiseSigma * n.n2;
    const z = y1 - y0;
    const rxBit: 0 | 1 = z > 0 ? 1 : 0;
    return {
      bitIndex: idx,
      txBit,
      rxBit,
      decisionStat: z,
      threshold: 0,
      isError: rxBit !== txBit,
    };
  });
}

// ============================================================================
// Sub-Tab 3: Monte Carlo BER Simulation for BPSK (and BFSK/OOK comparison)
// ============================================================================

export interface MonteCarloPoint {
  id: number;
  ebN0Db: number;
  totalBits: number;
  bpskErrors: number;
  bpskBer: number;
  bfskErrors: number;
  bfskBer: number;
  ookErrors: number;
  ookBer: number;
}

export function runMonteCarloBerPoint(
  ebN0Db: number,
  numBits = 10000,
  id = 1
): MonteCarloPoint {
  const snrLin = Math.pow(10, ebN0Db / 10);
  const sigma = Math.sqrt(1 / (2 * snrLin)); // E_b = 1, N_0/2 = 1 / (2 * snrLin)
  const ampOok = Math.SQRT2;
  const gammaOok = ampOok / 2;

  let bpskErrors = 0;
  let bfskErrors = 0;
  let ookErrors = 0;

  for (let i = 0; i < numBits; i++) {
    const b = Math.random() < 0.5 ? 0 : 1;
    const n1 = sigma * randNormal();
    const n2 = sigma * randNormal();

    // BPSK: y = (1 - 2b) + n1, decide 1 if y < 0
    const yBpsk = (1 - 2 * b) + n1;
    if ((yBpsk < 0 ? 1 : 0) !== b) bpskErrors++;

    // Coherent BFSK: y0 = (b==0 ? 1 : 0) + n1, y1 = (b==1 ? 1 : 0) + n2
    const y0 = (b === 0 ? 1 : 0) + n1;
    const y1 = (b === 1 ? 1 : 0) + n2;
    if ((y1 > y0 ? 1 : 0) !== b) bfskErrors++;

    // Coherent BASK/OOK: z = b * sqrt(2) + n1, decide 1 if z >= sqrt(2)/2
    const zOok = b * ampOok + n1;
    if ((zOok >= gammaOok ? 1 : 0) !== b) ookErrors++;
  }

  return {
    id,
    ebN0Db,
    totalBits: numBits,
    bpskErrors,
    bpskBer: bpskErrors / numBits,
    bfskErrors,
    bfskBer: bfskErrors / numBits,
    ookErrors,
    ookBer: ookErrors / numBits,
  };
}

/**
 * Comparison Table Row Definitions (Chapter 5 Slide 57)
 */
export interface SchemeComparisonRow {
  id: BinaryPassbandScheme;
  name: string;
  signalChoice: string;
  envelopeType: string;
  bandwidthRect: string;
  bandwidthRc: string;
  mainAdvantage: string;
  mainChallenge: string;
}

export const SCHEME_COMPARISON_TABLE: SchemeComparisonRow[] = [
  {
    id: 'bask',
    name: 'BASK / OOK',
    signalChoice: 'Amplitude (0 or A)',
    envelopeType: 'Non-constant (ON/OFF)',
    bandwidthRect: '2R_b',
    bandwidthRc: '1.35R_b (α=0.35)',
    mainAdvantage: 'Simplest transmitter & low-cost envelope detection',
    mainChallenge: 'Vulnerable to fading & amplitude noise; discrete carrier power loss',
  },
  {
    id: 'bfsk',
    name: 'BFSK',
    signalChoice: 'Frequency (f_c ± Δf)',
    envelopeType: 'Constant envelope',
    bandwidthRect: '2Δf + 2R_b',
    bandwidthRc: '2Δf + 1.35R_b',
    mainAdvantage: 'Constant envelope (nonlinear PA friendly) & noncoherent option',
    mainChallenge: 'Wider passband bandwidth as Δf grows; 3 dB worse BER than BPSK',
  },
  {
    id: 'bpsk',
    name: 'BPSK',
    signalChoice: 'Phase (0° or 180°)',
    envelopeType: 'Constant (rect) / 180° flips',
    bandwidthRect: '2R_b',
    bandwidthRc: '1.35R_b (α=0.35)',
    mainAdvantage: 'Optimal binary AWGN BER (antipodal d_min = 2√E_b, +3 dB gain)',
    mainChallenge: 'Requires coherent carrier phase synchronization (180° ambiguity)',
  },
];
