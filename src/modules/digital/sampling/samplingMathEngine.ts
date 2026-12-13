/**
 * Mathematical Engine for Module 3.1 — Sampling & Aliasing Lab
 *
 * Strictly scoped to class slides concepts:
 * - Uniform sampling: x[n] = x(n Ts), fs = 1 / Ts
 * - Nyquist condition: fs >= 2W (W = one-sided bandwidth)
 * - Spectral replication: Xs(f) = fs * sum_{m=-inf}^{inf} X(f - m fs)
 * - Undersampling (fs < 2W), Nyquist (fs = 2W), Oversampling (fs > 2W)
 * - Alias frequency f_alias = |f0 - m fs| (worked example: 3 kHz @ 8 kHz vs 5 kHz -> 2 kHz)
 * - Ideal, Natural, and Flat-top (sample-and-hold) sampling
 * - Anti-alias lowpass filter with practical transition band
 */

export type SamplingTabId = 'nyquist' | 'spectrum' | 'practical';
export type NyquistMessageMode = 'one_tone' | 'two_tone';
export type PracticalSamplingType = 'ideal' | 'natural' | 'flat-top';
export type NyquistRegime = 'undersampled' | 'nyquist' | 'oversampled';

export interface SamplingLabConfig {
  // Tab 1: Sampling & Nyquist (kHz, time window 0..1.0 ms)
  messageMode: NyquistMessageMode;
  f0Khz: number;
  f2Khz: number;
  fsKhz: number;

  // Tab 2: Spectrum & Aliasing (kHz)
  bandwidthWKhz: number;
  spectrumFsKhz: number;

  // Tab 3: Practical Sampling & Anti-Alias Demo
  practicalType: PracticalSamplingType;
  pulseWidthPct: number; // % of Ts (10..85)
  practicalMsgKhz: number;
  practicalFsKhz: number;
  unwantedFreqKhz: number;
  antiAliasEnabled: boolean;
  antiAliasCutoffKhz: number;
}

export const DEFAULT_SAMPLING_CONFIG: SamplingLabConfig = {
  // Tab 1 starts on the class worked example: 3 kHz @ 8 kHz
  messageMode: 'one_tone',
  f0Khz: 3.0,
  f2Khz: 1.5,
  fsKhz: 8.0,

  // Tab 2 defaults to slight oversampling with visible guard band
  bandwidthWKhz: 3.5,
  spectrumFsKhz: 9.0,

  // Tab 3 defaults to Flat-top / Ideal with Anti-Alias demo ready
  practicalType: 'flat-top',
  pulseWidthPct: 35,
  practicalMsgKhz: 2.0,
  practicalFsKhz: 8.0,
  unwantedFreqKhz: 6.5,
  antiAliasEnabled: false,
  antiAliasCutoffKhz: 3.2,
};

export const TIME_WINDOW_MS = 1.0; // 1.0 ms observation window (kHz * ms = cycles)

export interface AliasResult {
  originalFreqKhz: number;
  aliasFreqKhz: number;
  mNearest: number;
  isAliased: boolean;
}

export function computeAliasFrequency(freqKhz: number, fsKhz: number): AliasResult {
  const safeFs = Math.max(0.5, fsKhz);
  const mNearest = Math.round(freqKhz / safeFs);
  const aliasFreqKhz = Math.abs(freqKhz - mNearest * safeFs);
  const isAliased = freqKhz > safeFs / 2 + 1e-6;
  return {
    originalFreqKhz: freqKhz,
    aliasFreqKhz,
    mNearest,
    isAliased,
  };
}

export function evalNyquistMessage(
  tMs: number,
  mode: NyquistMessageMode,
  f0Khz: number,
  f2Khz: number
): number {
  if (mode === 'one_tone') {
    return Math.cos(2 * Math.PI * f0Khz * tMs);
  }
  return 0.65 * Math.cos(2 * Math.PI * f0Khz * tMs) + 0.35 * Math.cos(2 * Math.PI * f2Khz * tMs);
}

export function evalIdealLpfReconstructed(
  tMs: number,
  mode: NyquistMessageMode,
  f0Khz: number,
  f2Khz: number,
  fsKhz: number
): number {
  const a0 = computeAliasFrequency(f0Khz, fsKhz);
  if (mode === 'one_tone') {
    return Math.cos(2 * Math.PI * a0.aliasFreqKhz * tMs);
  }
  const a2 = computeAliasFrequency(f2Khz, fsKhz);
  return (
    0.65 * Math.cos(2 * Math.PI * a0.aliasFreqKhz * tMs) +
    0.35 * Math.cos(2 * Math.PI * a2.aliasFreqKhz * tMs)
  );
}

export interface TimeSampleStem {
  n: number;
  tMs: number;
  value: number;
}

export interface TimeCurvePoint {
  tMs: number;
  original: number;
  reconstructed: number;
}

export interface NyquistSimulationData {
  tsMs: number;
  fsKhz: number;
  samplesPerSec: number;
  wKhz: number;
  nyquistRateKhz: number;
  oversamplingRatio: number;
  reconstructionRmse: number;
  regime: NyquistRegime;
  primaryAlias: AliasResult;
  secondAlias: AliasResult | null;
  anyAliasing: boolean;
  curves: TimeCurvePoint[];
  stems: TimeSampleStem[];
}

export function generateNyquistSimulation(config: SamplingLabConfig): NyquistSimulationData {
  const fsKhz = Math.max(2.0, config.fsKhz);
  const f0Khz = Math.max(0.5, config.f0Khz);
  const f2Khz = Math.max(0.5, config.f2Khz);
  const wKhz = config.messageMode === 'two_tone' ? Math.max(f0Khz, f2Khz) : f0Khz;
  const nyquistRateKhz = 2 * wKhz;
  const tsMs = 1 / fsKhz;

  let regime: NyquistRegime = 'oversampled';
  if (Math.abs(fsKhz - nyquistRateKhz) < 1e-4) {
    regime = 'nyquist';
  } else if (fsKhz < nyquistRateKhz) {
    regime = 'undersampled';
  }

  const primaryAlias = computeAliasFrequency(f0Khz, fsKhz);
  const secondAlias =
    config.messageMode === 'two_tone' ? computeAliasFrequency(f2Khz, fsKhz) : null;
  const anyAliasing = primaryAlias.isAliased || (secondAlias ? secondAlias.isAliased : false);

  const numPts = 360;
  const curves: TimeCurvePoint[] = [];
  let sumSqErr = 0;
  for (let i = 0; i <= numPts; i++) {
    const tMs = (i / numPts) * TIME_WINDOW_MS;
    const original = evalNyquistMessage(tMs, config.messageMode, f0Khz, f2Khz);
    const reconstructed = evalIdealLpfReconstructed(tMs, config.messageMode, f0Khz, f2Khz, fsKhz);
    const diff = original - reconstructed;
    sumSqErr += diff * diff;
    curves.push({
      tMs,
      original,
      reconstructed,
    });
  }
  const reconstructionRmse = Math.sqrt(sumSqErr / curves.length);
  const samplesPerSec = Math.round(fsKhz * 1000);
  const oversamplingRatio = nyquistRateKhz > 0 ? fsKhz / nyquistRateKhz : 1;

  const stems: TimeSampleStem[] = [];
  const maxN = Math.floor(TIME_WINDOW_MS / tsMs + 1e-6);
  for (let n = 0; n <= maxN; n++) {
    const tMs = n * tsMs;
    if (tMs <= TIME_WINDOW_MS + 1e-6) {
      stems.push({
        n,
        tMs,
        value: evalNyquistMessage(tMs, config.messageMode, f0Khz, f2Khz),
      });
    }
  }

  return {
    tsMs,
    fsKhz,
    samplesPerSec,
    wKhz,
    nyquistRateKhz,
    oversamplingRatio,
    reconstructionRmse,
    regime,
    primaryAlias,
    secondAlias,
    anyAliasing,
    curves,
    stems,
  };
}

/* ============================================================================
 * TAB 2: SPECTRUM & ALIASING (Triangular X(f) + Replicas at m*fs, m=-2..2)
 * ==========================================================================*/
export interface ReplicaCurvePoint {
  freqKhz: number;
  baseband: number;
  replicasOnly: number;
  totalSum: number;
  overlapHeight: number;
}

export interface IndividualReplica {
  m: number;
  centerKhz: number;
  points: { freqKhz: number; val: number }[];
}

export interface SpectrumSimulationData {
  wKhz: number;
  fsKhz: number;
  nyquistRateKhz: number;
  nearestReplicaLowerEdgeKhz: number;
  guardBandKhz: number;
  overlapWidthKhz: number;
  isAliasing: boolean;
  regime: NyquistRegime;
  maxFreqKhz: number;
  replicas: IndividualReplica[];
  composite: ReplicaCurvePoint[];
}

function evalTriangularSpectrum(fKhz: number, wKhz: number): number {
  const absF = Math.abs(fKhz);
  if (absF >= wKhz) return 0;
  return 1 - absF / wKhz;
}

export function generateSpectrumSimulation(config: SamplingLabConfig): SpectrumSimulationData {
  const wKhz = Math.max(1.0, config.bandwidthWKhz);
  const fsKhz = Math.max(2.0, config.spectrumFsKhz);
  const nyquistRateKhz = 2 * wKhz;
  const nearestReplicaLowerEdgeKhz = fsKhz - wKhz;
  const guardBandKhz = fsKhz - 2 * wKhz;
  const isAliasing = fsKhz < nyquistRateKhz - 1e-6;
  const overlapWidthKhz = isAliasing ? Math.min(2 * wKhz, 2 * wKhz - fsKhz) : 0;

  let regime: NyquistRegime = 'oversampled';
  if (Math.abs(fsKhz - nyquistRateKhz) < 1e-4) regime = 'nyquist';
  else if (isAliasing) regime = 'undersampled';

  const rawMax = Math.max(12, 2 * fsKhz + wKhz + 1.5);
  const maxFreqKhz = Math.ceil(rawMax / 2) * 2;
  const numPts = 520;

  const composite: ReplicaCurvePoint[] = [];
  for (let i = 0; i <= numPts; i++) {
    const f = -maxFreqKhz + (2 * maxFreqKhz * i) / numPts;
    const base = evalTriangularSpectrum(f, wKhz);
    let repSum = 0;
    for (const m of [-2, -1, 1, 2]) {
      repSum += evalTriangularSpectrum(f - m * fsKhz, wKhz);
    }
    const overlapHeight = Math.min(base, repSum);
    composite.push({
      freqKhz: f,
      baseband: base,
      replicasOnly: repSum,
      totalSum: base + repSum,
      overlapHeight,
    });
  }

  const replicas: IndividualReplica[] = [-2, -1, 0, 1, 2].map((m) => {
    const center = m * fsKhz;
    const pts: { freqKhz: number; val: number }[] = [];
    const left = Math.max(-maxFreqKhz, center - wKhz);
    const right = Math.min(maxFreqKhz, center + wKhz);
    if (left <= right) {
      pts.push({ freqKhz: left, val: evalTriangularSpectrum(left - center, wKhz) });
      if (center >= -maxFreqKhz && center <= maxFreqKhz) {
        pts.push({ freqKhz: center, val: 1.0 });
      }
      pts.push({ freqKhz: right, val: evalTriangularSpectrum(right - center, wKhz) });
    }
    return { m, centerKhz: center, points: pts };
  });

  return {
    wKhz,
    fsKhz,
    nyquistRateKhz,
    nearestReplicaLowerEdgeKhz,
    guardBandKhz,
    overlapWidthKhz,
    isAliasing,
    regime,
    maxFreqKhz,
    replicas,
    composite,
  };
}

/* ============================================================================
 * TAB 3: PRACTICAL SAMPLING & ANTI-ALIAS LOWPASS FILTER DEMO
 * ==========================================================================*/
export interface PracticalWavePoint {
  tMs: number;
  continuous: number;
  sampled: number; // natural or flat-top waveform; 0 for ideal outside stem
}

export interface SpectrumToneStem {
  freqKhz: number;
  amplitude: number;
  kind: 'message' | 'unwanted' | 'aliased' | 'replica';
  label?: string;
}

export interface FilterCurvePoint {
  freqKhz: number;
  gain: number;
}

export interface PracticalSimulationData {
  samplingType: PracticalSamplingType;
  pulseWidthPct: number;
  tsMs: number;
  pulseWidthMs: number;
  msgFreqKhz: number;
  fsKhz: number;
  nyquistBoundaryKhz: number; // fs / 2
  unwantedFreqKhz: number;
  unwantedAlias: AliasResult;
  antiAliasEnabled: boolean;
  cutoffKhz: number;
  transitionStartKhz: number;
  transitionEndKhz: number;
  msgPassGain: number;
  unwantedStopGain: number;
  marginToNyquistKhz: number;
  waveformPoints: PracticalWavePoint[];
  stems: TimeSampleStem[];
  spectrumMaxFreqKhz: number;
  beforeStems: SpectrumToneStem[];
  afterStems: SpectrumToneStem[];
  filterCurve: FilterCurvePoint[];
}

/**
 * 4th-order Butterworth-style practical LPF magnitude response |H(f)|
 * Exhibits a realistic smooth transition band around f_c.
 */
export function evalAntiAliasFilterGain(
  absFreqKhz: number,
  cutoffKhz: number,
  enabled: boolean
): number {
  if (!enabled) return 1.0;
  const fc = Math.max(0.5, cutoffKhz);
  const ratio = absFreqKhz / fc;
  return 1 / Math.sqrt(1 + Math.pow(ratio, 8));
}

export function generatePracticalSimulation(
  config: SamplingLabConfig
): PracticalSimulationData {
  const fsKhz = Math.max(5.0, config.practicalFsKhz);
  const nyquistBoundaryKhz = fsKhz / 2;
  const msgFreqKhz = Math.min(config.practicalMsgKhz, Math.max(1.0, nyquistBoundaryKhz - 0.5));
  const unwantedFreqKhz = Math.max(nyquistBoundaryKhz + 0.5, config.unwantedFreqKhz);
  const tsMs = 1 / fsKhz;
  const pulseWidthPct = Math.max(10, Math.min(85, config.pulseWidthPct));
  const pulseWidthMs = (pulseWidthPct / 100) * tsMs;

  const unwantedAlias = computeAliasFrequency(unwantedFreqKhz, fsKhz);
  const cutoffKhz = Math.max(1.0, config.antiAliasCutoffKhz);

  const msgPassGain = evalAntiAliasFilterGain(msgFreqKhz, cutoffKhz, config.antiAliasEnabled);
  const unwantedStopGain = evalAntiAliasFilterGain(
    unwantedFreqKhz,
    cutoffKhz,
    config.antiAliasEnabled
  );

  // Approx 90% to 10% gain transition band for 4th-order Butterworth:
  // |H| = 0.90 -> (f/fc)^8 ~ 0.234 -> f ~ 0.835 fc
  // |H| = 0.10 -> (f/fc)^8 ~ 99 -> f ~ 1.78 fc
  const transitionStartKhz = 0.83 * cutoffKhz;
  const transitionEndKhz = 1.65 * cutoffKhz;
  const marginToNyquistKhz = nyquistBoundaryKhz - (msgFreqKhz + 0.5);

  // Waveform points for Ideal / Natural / Flat-top display (message tone x(t) + subtle harmonic)
  const evalBaseSignal = (tMs: number) =>
    0.78 * Math.cos(2 * Math.PI * msgFreqKhz * tMs) +
    0.22 * Math.sin(2 * Math.PI * Math.max(0.5, msgFreqKhz * 0.5) * tMs);

  const numPts = 420;
  const waveformPoints: PracticalWavePoint[] = [];
  for (let i = 0; i <= numPts; i++) {
    const tMs = (i / numPts) * TIME_WINDOW_MS;
    const continuous = evalBaseSignal(tMs);
    const nIdx = Math.floor(tMs / tsMs + 1e-9);
    const tStart = nIdx * tsMs;
    const offsetInPeriod = tMs - tStart;

    let sampled = 0;
    if (offsetInPeriod >= -1e-9 && offsetInPeriod <= pulseWidthMs) {
      if (config.practicalType === 'natural') {
        sampled = continuous;
      } else if (config.practicalType === 'flat-top') {
        sampled = evalBaseSignal(tStart);
      }
    }

    waveformPoints.push({ tMs, continuous, sampled });
  }

  const stems: TimeSampleStem[] = [];
  const maxN = Math.floor(TIME_WINDOW_MS / tsMs + 1e-6);
  for (let n = 0; n <= maxN; n++) {
    const tMs = n * tsMs;
    if (tMs <= TIME_WINDOW_MS + 1e-6) {
      stems.push({ n, tMs, value: evalBaseSignal(tMs) });
    }
  }

  // Anti-alias spectrum before & after sampling
  const spectrumMaxFreqKhz = Math.ceil(Math.max(12, fsKhz + unwantedFreqKhz * 0.6) / 2) * 2;
  const unwantedRawAmp = 0.85;
  const msgRawAmp = 1.0;

  const beforeStems: SpectrumToneStem[] = [
    { freqKhz: -msgFreqKhz, amplitude: msgRawAmp, kind: 'message', label: `-${msgFreqKhz.toFixed(1)}` },
    { freqKhz: msgFreqKhz, amplitude: msgRawAmp, kind: 'message', label: `+${msgFreqKhz.toFixed(1)}` },
    {
      freqKhz: -unwantedFreqKhz,
      amplitude: unwantedRawAmp,
      kind: 'unwanted',
      label: `-${unwantedFreqKhz.toFixed(1)}`,
    },
    {
      freqKhz: unwantedFreqKhz,
      amplitude: unwantedRawAmp,
      kind: 'unwanted',
      label: `+${unwantedFreqKhz.toFixed(1)}`,
    },
  ];

  // After LPF & sampling: message copies at ±msg + m*fs, unwanted copies at ±unwanted + m*fs
  const msgPostAmp = msgRawAmp * msgPassGain;
  const unwantedPostAmp = unwantedRawAmp * unwantedStopGain;
  const afterStems: SpectrumToneStem[] = [];

  for (const m of [-2, -1, 0, 1, 2]) {
    for (const sign of [-1, 1]) {
      const fm = sign * msgFreqKhz + m * fsKhz;
      if (Math.abs(fm) <= spectrumMaxFreqKhz) {
        afterStems.push({
          freqKhz: fm,
          amplitude: msgPostAmp,
          kind: m === 0 ? 'message' : 'replica',
          label: m === 0 && sign > 0 ? `+${fm.toFixed(1)}` : undefined,
        });
      }

      if (unwantedPostAmp > 0.04) {
        const fu = sign * unwantedFreqKhz + m * fsKhz;
        if (Math.abs(fu) <= spectrumMaxFreqKhz) {
          const isInBaseband = Math.abs(fu) <= nyquistBoundaryKhz + 1e-6;
          afterStems.push({
            freqKhz: fu,
            amplitude: unwantedPostAmp,
            kind: isInBaseband ? 'aliased' : 'replica',
            label:
              isInBaseband && fu >= 0
                ? `f_alias=${fu.toFixed(1)}`
                : isInBaseband && fu < 0
                ? `${fu.toFixed(1)}`
                : undefined,
          });
        }
      }
    }
  }

  const filterCurve: FilterCurvePoint[] = [];
  const fPts = 240;
  for (let i = 0; i <= fPts; i++) {
    const f = -spectrumMaxFreqKhz + (2 * spectrumMaxFreqKhz * i) / fPts;
    filterCurve.push({
      freqKhz: f,
      gain: evalAntiAliasFilterGain(Math.abs(f), cutoffKhz, config.antiAliasEnabled),
    });
  }

  return {
    samplingType: config.practicalType,
    pulseWidthPct,
    tsMs,
    pulseWidthMs,
    msgFreqKhz,
    fsKhz,
    nyquistBoundaryKhz,
    unwantedFreqKhz,
    unwantedAlias,
    antiAliasEnabled: config.antiAliasEnabled,
    cutoffKhz,
    transitionStartKhz,
    transitionEndKhz,
    msgPassGain,
    unwantedStopGain,
    marginToNyquistKhz,
    waveformPoints,
    stems,
    spectrumMaxFreqKhz,
    beforeStems,
    afterStems,
    filterCurve,
  };
}

/* ============================================================================
 * AUTOMATIC VERIFICATION SUITE (Fixed test inputs, independent of sliders)
 * ==========================================================================*/
export interface SamplingVerificationCheck {
  id: string;
  label: string;
  expected: string;
  measured: string;
  passed: boolean;
}

export function runSamplingVerificationChecks(): SamplingVerificationCheck[] {
  // 1. 3 kHz at fs = 8 kHz -> Oversampled, no alias
  const c1 = generateNyquistSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    messageMode: 'one_tone',
    f0Khz: 3.0,
    fsKhz: 8.0,
  });
  const pass1 =
    c1.regime === 'oversampled' && !c1.anyAliasing && c1.reconstructionRmse < 0.01;

  // 2. 3 kHz at fs = 5 kHz -> Undersampled, alias = |3 - 5| = 2 kHz
  const c2 = generateNyquistSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    messageMode: 'one_tone',
    f0Khz: 3.0,
    fsKhz: 5.0,
  });
  const pass2 =
    c2.regime === 'undersampled' &&
    c2.anyAliasing &&
    Math.abs(c2.primaryAlias.aliasFreqKhz - 2.0) < 1e-4 &&
    c2.reconstructionRmse > 0.5;

  // 3. fs = 2W -> Nyquist, replicas just touch (fs - W = W)
  const c3 = generateSpectrumSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    bandwidthWKhz: 3.5,
    spectrumFsKhz: 7.0,
  });
  const pass3 =
    c3.regime === 'nyquist' &&
    Math.abs(c3.nearestReplicaLowerEdgeKhz - c3.wKhz) < 1e-4 &&
    !c3.isAliasing;

  // 4. fs > 2W -> Guard band = fs - 2W is positive
  const c4 = generateSpectrumSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    bandwidthWKhz: 3.5,
    spectrumFsKhz: 9.0,
  });
  const pass4 =
    c4.guardBandKhz > 0 &&
    Math.abs(c4.guardBandKhz - 2.0) < 1e-4 &&
    !c4.isAliasing;

  // 5. Anti-alias LPF on removes unwanted tone; off shows alias
  const c5Off = generatePracticalSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    practicalFsKhz: 8.0,
    practicalMsgKhz: 2.0,
    unwantedFreqKhz: 6.5,
    antiAliasEnabled: false,
    antiAliasCutoffKhz: 3.2,
  });
  const c5On = generatePracticalSimulation({
    ...DEFAULT_SAMPLING_CONFIG,
    practicalFsKhz: 8.0,
    practicalMsgKhz: 2.0,
    unwantedFreqKhz: 6.5,
    antiAliasEnabled: true,
    antiAliasCutoffKhz: 3.2,
  });
  const offAliasStem = c5Off.afterStems.find((s) => s.kind === 'aliased' && s.freqKhz >= 0);
  const onAliasStem = c5On.afterStems.find(
    (s) => s.kind === 'aliased' && s.amplitude > 0.12
  );
  const pass5 = Boolean(
    offAliasStem &&
      Math.abs(offAliasStem.freqKhz - 1.5) < 1e-4 &&
      !onAliasStem &&
      c5On.unwantedStopGain < 0.1
  );

  return [
    {
      id: 'ex-8khz',
      label: '3 kHz at fs = 8 kHz',
      expected: 'Oversampled · No alias · RMSE ≈ 0',
      measured: `${
        c1.regime === 'oversampled' ? 'Oversampled' : c1.regime
      } · ${c1.anyAliasing ? `alias ${c1.primaryAlias.aliasFreqKhz.toFixed(1)} kHz` : 'No alias'} · RMSE ${c1.reconstructionRmse.toFixed(3)}`,
      passed: pass1,
    },
    {
      id: 'ex-5khz',
      label: '3 kHz at fs = 5 kHz',
      expected: 'Undersampled · f_alias = 2.0 kHz',
      measured: `${
        c2.regime === 'undersampled' ? 'Undersampled' : c2.regime
      } · f_alias = ${c2.primaryAlias.aliasFreqKhz.toFixed(1)} kHz · RMSE ${c2.reconstructionRmse.toFixed(3)}`,
      passed: pass2,
    },
    {
      id: 'nyquist-touch',
      label: 'fs = 2W (W = 3.5, fs = 7.0 kHz)',
      expected: 'Nyquist · fs − W = W (3.5 kHz)',
      measured: `${
        c3.regime === 'nyquist' ? 'Nyquist' : c3.regime
      } · fs − W = ${c3.nearestReplicaLowerEdgeKhz.toFixed(1)} kHz`,
      passed: pass3,
    },
    {
      id: 'guard-positive',
      label: 'fs > 2W (W = 3.5, fs = 9.0 kHz)',
      expected: 'Guard band = fs − 2W = +2.0 kHz (> 0)',
      measured: `Guard band = ${c4.guardBandKhz >= 0 ? '+' : ''}${c4.guardBandKhz.toFixed(1)} kHz`,
      passed: pass4,
    },
    {
      id: 'anti-alias-lpf',
      label: 'Anti-alias LPF (6.5 kHz @ fs = 8.0 kHz)',
      expected: 'Off: 1.5 kHz alias · On: tone removed',
      measured: `Off: ${
        offAliasStem ? `${offAliasStem.freqKhz.toFixed(1)} kHz alias` : 'none'
      } · On: |H| = ${c5On.unwantedStopGain.toFixed(2)}× (${
        onAliasStem ? 'leaks' : 'removed'
      })`,
      passed: pass5,
    },
  ];
}
