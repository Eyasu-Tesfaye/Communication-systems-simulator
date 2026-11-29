/**
 * SSB-SC Noise Performance, AWGN Channel, Bandpass/LPF Filtering, SNR & Figure of Merit Engine
 *
 * Implements:
 * - Deterministic seeded Gaussian white noise generation via Box-Muller transform (E[w(t)] = 0, Sw(f) = N0/2)
 * - AWGN channel model: r(t) = alpha * s(t) + w(t)
 * - Frequency-domain Receiver Bandpass Filter (BPF) of configurable width BT around fc (USB: [fc, fc+BT], LSB: [fc-BT, fc])
 * - Coherent Product Detection + Baseband Low-Pass Filter (bandwidth W)
 * - Exact Pre-Detection SNR, Post-Detection SNR, and Figure of Merit (FOM) calculations
 * - Chapter 4, Slide 34 DSB-SC vs. SSB-SC comparative numerical calculations
 */

import {
  fft,
  ifft,
  computeHilbertTransform,
  SsbParams,
  SidebandMode,
  MessageShape,
} from './ssbMathEngine';

export interface SsbNoiseParams {
  txPowerMw: number; // Nominal received/transmitted power before alpha scaling (0.1 to 10.0 mW, default 1.0)
  channelAlpha: number; // Channel attenuation factor alpha (0.20 to 1.00, default 1.0)
  noisePsdLog10: number; // log10(N0) in W/Hz (-13.0 to -6.5, default -7.7 for visible waveform demo)
  messageBandwidthKhz: number; // W in kHz (1.0 to 10.0, default 5.0)
  receiverBandwidthKhz: number; // BT in kHz (0.5 to 25.0, default 5.0)
  lockRxBandwidthToW: boolean; // Keep BT = W automatically when W changes
  noiseSeed: number; // Seed for reproducible Gaussian noise realization
}

export const DEFAULT_SSB_NOISE_PARAMS: SsbNoiseParams = {
  txPowerMw: 1.0,
  channelAlpha: 1.0,
  noisePsdLog10: -7.7, // N0 ≈ 2.0e-8 W/Hz -> ~10 dB SNR at 1 mW, 5 kHz so AWGN is clearly visible
  messageBandwidthKhz: 5.0,
  receiverBandwidthKhz: 5.0,
  lockRxBandwidthToW: false,
  noiseSeed: 1,
};

export const CH4_SLIDE34_DEFAULTS = {
  prMw: 1.0, // 1 mW
  n0Exponent: -12, // 10^-12 W/Hz
  n0Mantissa: 1.0,
  wKhz: 5.0, // 5 kHz
};

export interface NoiseMetrics {
  txPowerW: number;
  receivedPowerW: number; // PR = alpha^2 * Ptx
  n0WPerHz: number; // N0 (W/Hz)
  singleSidedPsd: number; // N0
  twoSidedPsd: number; // N0 / 2
  wHz: number; // W (Hz)
  btHz: number; // BT (Hz)
  bwRatio: number; // BT / W
  ifNoisePowerW: number; // Pn = N0 * BT
  ifNoisePowerMatchedSsbW: number; // N0 * W
  ifNoisePowerDsbW: number; // 2 * N0 * W
  snrPreLinear: number; // PR / (N0 * BT)
  snrPreDb: number;
  snrPreMatchedSsbLinear: number; // PR / (N0 * W)
  snrPreMatchedSsbDb: number;
  snrPreDsbLinear: number; // PR / (2 * N0 * W)
  snrPreDsbDb: number;
  outputSignalPowerW: number; // Ps,out
  outputNoisePowerW: number; // Pn,out
  snrPostLinear: number; // Ps,out / Pn,out
  snrPostDb: number;
  snrRefLinear: number; // PR / (N0 * W)
  snrRefDb: number;
  fomIdeal: number; // 1.0
  fomIdealDb: number; // 0.0 dB
  fomEffective: number; // Accounts for narrowband clipping if BT < W
  fomEffectiveDb: number;
  noiseRegime: 'clean' | 'low' | 'medium' | 'high';
  dsbPreSnrAdvantageDb: number; // 10*log10(2*BT/W) -> +3.01 dB when BT = W
}

export interface AwgnSimulationResult {
  sampleCount: number;
  fs: number;
  df: number;
  timeSteps: Float64Array;
  mClean: Float64Array;
  sTransmitted: Float64Array; // s(t)
  sAttenuated: Float64Array; // alpha * s(t)
  wNoise: Float64Array; // w(t) wideband AWGN
  rReceived: Float64Array; // r(t) = alpha * s(t) + w(t)
  rBandpass: Float64Array; // BPF output of r(t) over BT
  mRecoveredNoisy: Float64Array; // Coherent demod + LPF output
  mRecoveredClean: Float64Array; // Noise-free alpha * m(t) reference (with any BPF clipping)
  // Frequency spectra [0 .. maxFreqHz]
  maxFreqHz: number;
  simWHz: number;
  simBTHz: number;
  bpfLowHz: number;
  bpfHighHz: number;
  freqs: Float64Array;
  sSpectrumMag: Float64Array;
  rSpectrumMag: Float64Array;
  noiseFloorMag: Float64Array;
  // Measured numerical statistics from generated arrays
  measuredNoiseMean: number;
  measuredNoiseStd: number;
  measuredIfSignalPower: number;
  measuredIfNoisePower: number;
  measuredPreSnrDb: number;
  measuredPostRmse: number;
  measuredPostSnrDb: number;
  measuredCorrelation: number;
}

export interface ComparisonNumbers {
  prW: number;
  prMw: number;
  n0WPerHz: number;
  wHz: number;
  wKhz: number;
  dsb: {
    rfBandwidthHz: number;
    rfBandwidthKhz: number;
    ifNoisePowerW: number;
    preSnrLinear: number;
    preSnrDb: number;
    outSignalPowerW: number;
    outSignalPowerMw: number;
    outNoisePowerW: number;
    postSnrLinear: number;
    postSnrDb: number;
    fom: number;
  };
  ssb: {
    rfBandwidthHz: number;
    rfBandwidthKhz: number;
    ifNoisePowerW: number;
    preSnrLinear: number;
    preSnrDb: number;
    outSignalPowerW: number;
    outSignalPowerMw: number;
    outNoisePowerW: number;
    postSnrLinear: number;
    postSnrDb: number;
    fom: number;
  };
  preSnrAdvantageDb: number;
}

export function formatSci(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 0.01 && abs < 10000) {
    return val.toFixed(digits);
  }
  const exp = Math.floor(Math.log10(abs));
  const mant = val / Math.pow(10, exp);
  return `${mant.toFixed(digits)} × 10^${exp}`;
}

export function formatEngineeringPower(watts: number): string {
  if (!Number.isFinite(watts) || watts === 0) return '0 W';
  const abs = Math.abs(watts);
  if (abs >= 1) return `${watts.toFixed(3)} W`;
  if (abs >= 1e-3) return `${(watts * 1e3).toFixed(3)} mW`;
  if (abs >= 1e-6) return `${(watts * 1e6).toFixed(3)} μW`;
  if (abs >= 1e-9) return `${(watts * 1e9).toFixed(2)} nW`;
  return `${formatSci(watts, 2)} W`;
}

export function calculateNoiseMetrics(noiseParams: SsbNoiseParams): NoiseMetrics {
  const txPowerW = Math.max(1e-6, noiseParams.txPowerMw * 1e-3);
  const alpha = Math.max(0.05, Math.min(1.0, noiseParams.channelAlpha));
  const receivedPowerW = alpha * alpha * txPowerW;

  const n0WPerHz = Math.pow(10, noiseParams.noisePsdLog10);
  const wHz = Math.max(100, noiseParams.messageBandwidthKhz * 1e3);
  const btHz = Math.max(100, noiseParams.receiverBandwidthKhz * 1e3);
  const bwRatio = btHz / wHz;

  const ifNoisePowerW = n0WPerHz * btHz;
  const ifNoisePowerMatchedSsbW = n0WPerHz * wHz;
  const ifNoisePowerDsbW = 2 * n0WPerHz * wHz;

  const snrPreLinear = receivedPowerW / Math.max(1e-30, ifNoisePowerW);
  const snrPreDb = 10 * Math.log10(Math.max(1e-12, snrPreLinear));

  const snrPreMatchedSsbLinear = receivedPowerW / Math.max(1e-30, ifNoisePowerMatchedSsbW);
  const snrPreMatchedSsbDb = 10 * Math.log10(Math.max(1e-12, snrPreMatchedSsbLinear));

  const snrPreDsbLinear = receivedPowerW / Math.max(1e-30, ifNoisePowerDsbW);
  const snrPreDsbDb = 10 * Math.log10(Math.max(1e-12, snrPreDsbLinear));

  // Ideal coherent detector followed by LPF of bandwidth W
  const passFraction = Math.min(1.0, bwRatio);
  const outputSignalPowerW = receivedPowerW * passFraction;
  const outputNoisePowerW = n0WPerHz * Math.min(btHz, wHz);

  const snrPostLinear = outputSignalPowerW / Math.max(1e-30, outputNoisePowerW);
  const snrPostDb = 10 * Math.log10(Math.max(1e-12, snrPostLinear));

  const snrRefLinear = receivedPowerW / Math.max(1e-30, n0WPerHz * wHz);
  const snrRefDb = 10 * Math.log10(Math.max(1e-12, snrRefLinear));

  const fomIdeal = 1.0;
  const fomIdealDb = 0.0;
  const fomEffective = snrPostLinear / Math.max(1e-30, snrRefLinear);
  const fomEffectiveDb = 10 * Math.log10(Math.max(1e-12, fomEffective));

  let noiseRegime: 'clean' | 'low' | 'medium' | 'high' = 'clean';
  if (snrPreDb >= 28) noiseRegime = 'clean';
  else if (snrPreDb >= 16) noiseRegime = 'low';
  else if (snrPreDb >= 6) noiseRegime = 'medium';
  else noiseRegime = 'high';

  const dsbPreSnrAdvantageDb = 10 * Math.log10(2 * bwRatio);

  return {
    txPowerW,
    receivedPowerW,
    n0WPerHz,
    singleSidedPsd: n0WPerHz,
    twoSidedPsd: n0WPerHz / 2,
    wHz,
    btHz,
    bwRatio,
    ifNoisePowerW,
    ifNoisePowerMatchedSsbW,
    ifNoisePowerDsbW,
    snrPreLinear,
    snrPreDb,
    snrPreMatchedSsbLinear,
    snrPreMatchedSsbDb,
    snrPreDsbLinear,
    snrPreDsbDb,
    outputSignalPowerW,
    outputNoisePowerW,
    snrPostLinear,
    snrPostDb,
    snrRefLinear,
    snrRefDb,
    fomIdeal,
    fomIdealDb,
    fomEffective,
    fomEffectiveDb,
    noiseRegime,
    dsbPreSnrAdvantageDb,
  };
}

export function calculateDsbVsSsbComparison(
  prMw: number,
  n0WPerHz: number,
  wKhz: number
): ComparisonNumbers {
  const safePrMw = Math.max(1e-4, prMw);
  const prW = safePrMw * 1e-3;
  const safeN0 = Math.max(1e-18, n0WPerHz);
  const safeWKhz = Math.max(0.1, wKhz);
  const wHz = safeWKhz * 1e3;

  const dsbIfNoise = 2 * safeN0 * wHz;
  const dsbPreLinear = prW / dsbIfNoise;
  const dsbPreDb = 10 * Math.log10(Math.max(1e-12, dsbPreLinear));
  const dsbOutSigW = 2 * prW;
  const dsbOutNoiseW = 2 * safeN0 * wHz;
  const dsbPostLinear = dsbOutSigW / dsbOutNoiseW;
  const dsbPostDb = 10 * Math.log10(Math.max(1e-12, dsbPostLinear));

  const ssbIfNoise = safeN0 * wHz;
  const ssbPreLinear = prW / ssbIfNoise;
  const ssbPreDb = 10 * Math.log10(Math.max(1e-12, ssbPreLinear));
  const ssbOutSigW = prW;
  const ssbOutNoiseW = safeN0 * wHz;
  const ssbPostLinear = ssbOutSigW / ssbOutNoiseW;
  const ssbPostDb = 10 * Math.log10(Math.max(1e-12, ssbPostLinear));

  return {
    prW,
    prMw: safePrMw,
    n0WPerHz: safeN0,
    wHz,
    wKhz: safeWKhz,
    dsb: {
      rfBandwidthHz: 2 * wHz,
      rfBandwidthKhz: 2 * safeWKhz,
      ifNoisePowerW: dsbIfNoise,
      preSnrLinear: dsbPreLinear,
      preSnrDb: dsbPreDb,
      outSignalPowerW: dsbOutSigW,
      outSignalPowerMw: 2 * safePrMw,
      outNoisePowerW: dsbOutNoiseW,
      postSnrLinear: dsbPostLinear,
      postSnrDb: dsbPostDb,
      fom: 1.0,
    },
    ssb: {
      rfBandwidthHz: wHz,
      rfBandwidthKhz: safeWKhz,
      ifNoisePowerW: ssbIfNoise,
      preSnrLinear: ssbPreLinear,
      preSnrDb: ssbPreDb,
      outSignalPowerW: ssbOutSigW,
      outSignalPowerMw: safePrMw,
      outNoisePowerW: ssbOutNoiseW,
      postSnrLinear: ssbPostLinear,
      postSnrDb: ssbPostDb,
      fom: 1.0,
    },
    preSnrAdvantageDb: ssbPreDb - dsbPreDb,
  };
}

// Deterministic Mulberry32 PRNG for reproducible Gaussian realizations
function createSeededRng(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateStandardGaussianVector(n: number, seed: number): Float64Array {
  const rng = createSeededRng(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    const mag = Math.sqrt(-2.0 * Math.log(u1));
    out[i] = mag * Math.cos(2 * Math.PI * u2);
    if (i + 1 < n) {
      out[i + 1] = mag * Math.sin(2 * Math.PI * u2);
    }
  }
  // Enforce exact zero mean and unit variance across finite sample vector
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= n;
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    out[i] -= mean;
    varSum += out[i] * out[i];
  }
  const std = Math.sqrt(varSum / n) || 1;
  for (let i = 0; i < n; i++) out[i] /= std;
  return out;
}

function evaluateMessageBandwidthSim(shape: MessageShape, fm: number): number {
  if (shape === 'single_tone') return fm;
  if (shape === 'two_tone') return 2 * fm;
  return Math.max(fm + 1, Math.round(2.5 * fm));
}

function applyBandpassFilterFft(
  signal: Float64Array,
  lowHz: number,
  highHz: number,
  df: number
): Float64Array {
  const n = signal.length;
  const complexInput = Array.from(signal, (v) => ({ re: v, im: 0 }));
  const spec = fft(complexInput);
  const half = n >> 1;

  for (let k = 0; k < n; k++) {
    const absBin = k <= half ? k : n - k;
    const f = absBin * df;
    // Smooth 1 Hz transition edges are not needed on exact integer-Hz bins,
    // use clean brick-wall IF bandpass filter on [lowHz, highHz]
    const inBand = f >= lowHz && f <= highHz;
    if (!inBand) {
      spec[k] = { re: 0, im: 0 };
    }
  }

  const outTime = ifft(spec);
  const res = new Float64Array(n);
  for (let i = 0; i < n; i++) res[i] = outTime[i].re;
  return res;
}

function applyBasebandLpfFft(
  signal: Float64Array,
  cutoffHz: number,
  df: number
): Float64Array {
  const n = signal.length;
  const complexInput = Array.from(signal, (v) => ({ re: v, im: 0 }));
  const spec = fft(complexInput);
  const half = n >> 1;

  for (let k = 0; k < n; k++) {
    const absBin = k <= half ? k : n - k;
    const f = absBin * df;
    if (f > cutoffHz) {
      spec[k] = { re: 0, im: 0 };
    }
  }

  const outTime = ifft(spec);
  const res = new Float64Array(n);
  for (let i = 0; i < n; i++) res[i] = outTime[i].re;
  return res;
}

export function simulateSsbAwgnChannel(
  ssbParams: SsbParams,
  noiseParams: SsbNoiseParams
): AwgnSimulationResult {
  // Grid: N = 1024 over T = 1.0 s -> fs = 1024 Hz, df = 1.0 Hz
  const N = 1024;
  const T = 1.0;
  const fs = N / T; // 1024 Hz
  const df = 1 / T; // 1.0 Hz
  const dt = T / N;
  const nyquist = fs / 2; // 512 Hz

  const Am = ssbParams.messageAmp;
  const fm = Math.round(ssbParams.messageFreq * 2) / 2;
  const Ac = ssbParams.carrierAmp;
  const fc = ssbParams.carrierFreq;
  const sideband = ssbParams.sideband;
  const alpha = Math.max(0.05, Math.min(1.0, noiseParams.channelAlpha));

  const timeSteps = new Float64Array(N);
  const mArr = new Array<number>(N);
  const seedOffset = ((ssbParams.seed - 1) * 0.45) % (2 * Math.PI);

  const f1Pulse = Math.max(1, Math.round(fm * 0.5));
  const f2Pulse = Math.max(1, Math.round(fm));
  const f3Pulse = Math.max(f2Pulse + 1, Math.round(2.5 * fm));

  for (let k = 0; k < N; k++) {
    const t = k * dt;
    timeSteps[k] = t;
    if (ssbParams.messageShape === 'single_tone') {
      mArr[k] = Am * Math.cos(2 * Math.PI * fm * t);
    } else if (ssbParams.messageShape === 'two_tone') {
      mArr[k] =
        Am *
        (0.65 * Math.cos(2 * Math.PI * fm * t) +
          0.35 * Math.cos(2 * Math.PI * (2 * fm) * t + seedOffset));
    } else {
      mArr[k] =
        Am *
        (0.5 * Math.cos(2 * Math.PI * f1Pulse * t + seedOffset * 0.5) +
          0.35 * Math.cos(2 * Math.PI * f2Pulse * t) +
          0.25 * Math.sin(2 * Math.PI * f3Pulse * t + seedOffset));
    }
  }

  const mHatArr = computeHilbertTransform(mArr);
  const mClean = Float64Array.from(mArr);
  const sTransmitted = new Float64Array(N);
  const sAttenuated = new Float64Array(N);

  let sSqSum = 0;
  for (let k = 0; k < N; k++) {
    const t = timeSteps[k];
    const cosC = Math.cos(2 * Math.PI * fc * t);
    const sinC = Math.sin(2 * Math.PI * fc * t);
    const m = mArr[k];
    const mH = mHatArr[k];
    const sVal =
      sideband === 'usb'
        ? (Ac / 2) * (m * cosC - mH * sinC)
        : (Ac / 2) * (m * cosC + mH * sinC);
    sTransmitted[k] = sVal;
    sAttenuated[k] = alpha * sVal;
    sSqSum += sVal * sVal;
  }

  // Average unattenuated SSB power in simulation voltage^2 units
  const sPowerSim = Math.max(1e-9, sSqSum / N);

  // Scale numerical AWGN so that in-band noise power inside simulation bandwidth simW equals
  // sPowerSim * (N0 * W / P_tx). Then P_R_sim / P_n_IF_sim === P_R / (N0 * BT) === SNR_pre!
  const metrics = calculateNoiseMetrics(noiseParams);
  const simWHz = evaluateMessageBandwidthSim(ssbParams.messageShape, fm);
  const simBTHz = Math.max(0.5, simWHz * metrics.bwRatio);

  // Since single-sided white noise spans [0, nyquist], total wideband variance across [0, nyquist]
  // needed to place (N0_sim * simW) inside bandwidth simW is:
  // sigma_w^2 = (sPowerSim * (metrics.ifNoisePowerMatchedSsbW / metrics.txPowerW)) * (nyquist / simWHz)
  const targetInBandNoiseSim =
    sPowerSim * (metrics.ifNoisePowerMatchedSsbW / metrics.txPowerW);
  const totalNoiseVarianceSim = targetInBandNoiseSim * (nyquist / Math.max(0.5, simWHz));
  const noiseStdSim = Math.sqrt(Math.max(0, totalNoiseVarianceSim));

  const zGaussian = generateStandardGaussianVector(N, noiseParams.noiseSeed);
  const wNoise = new Float64Array(N);
  const rReceived = new Float64Array(N);

  let wMean = 0;
  let wSq = 0;
  for (let k = 0; k < N; k++) {
    const wVal = zGaussian[k] * noiseStdSim;
    wNoise[k] = wVal;
    rReceived[k] = sAttenuated[k] + wVal;
    wMean += wVal;
    wSq += wVal * wVal;
  }
  wMean /= N;
  const measuredNoiseStd = Math.sqrt(Math.max(0, wSq / N - wMean * wMean));

  // Receiver Bandpass Filter [fc + 0.25, fc + simBTHz + 0.25] for USB,
  // or [fc - simBTHz - 0.25, fc - 0.25] for LSB (always preserves integer-Hz tone when BT >= W)
  const bpfLowHz =
    sideband === 'usb'
      ? fc + 0.25
      : Math.max(0.5, fc - simBTHz - 0.25);
  const bpfHighHz =
    sideband === 'usb'
      ? fc + simBTHz + 0.25
      : Math.max(1.0, fc - 0.25);

  const sIfFiltered = applyBandpassFilterFft(sAttenuated, bpfLowHz, bpfHighHz, df);
  const wIfFiltered = applyBandpassFilterFft(wNoise, bpfLowHz, bpfHighHz, df);
  const rBandpass = new Float64Array(N);
  let ifSigPow = 0;
  let ifNoisePow = 0;
  for (let k = 0; k < N; k++) {
    rBandpass[k] = sIfFiltered[k] + wIfFiltered[k];
    ifSigPow += sIfFiltered[k] * sIfFiltered[k];
    ifNoisePow += wIfFiltered[k] * wIfFiltered[k];
  }
  ifSigPow /= N;
  ifNoisePow /= N;
  const measuredPreSnrDb = 10 * Math.log10(Math.max(1e-12, ifSigPow / Math.max(1e-18, ifNoisePow)));

  // Coherent Product Detector + Baseband LPF (cutoff = simWHz + 0.25)
  const safeAc = Math.max(0.1, Ac);
  const prodNoisy = new Float64Array(N);
  const prodClean = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const lo = 2 * Math.cos(2 * Math.PI * fc * timeSteps[k]);
    prodNoisy[k] = (rBandpass[k] * lo * 2) / safeAc;
    prodClean[k] = (sIfFiltered[k] * lo * 2) / safeAc;
  }

  const lpfCutHz = simWHz + 0.25;
  const mRecoveredNoisy = applyBasebandLpfFft(prodNoisy, lpfCutHz, df);
  const mRecoveredClean = applyBasebandLpfFft(prodClean, lpfCutHz, df);

  // Measure post-detection error & SNR vs alpha * m(t)
  let errSqSum = 0;
  let cleanSigSqSum = 0;
  let cleanMean = 0;
  let recMean = 0;
  for (let k = 0; k < N; k++) {
    cleanMean += alpha * mClean[k];
    recMean += mRecoveredNoisy[k];
  }
  cleanMean /= N;
  recMean /= N;

  let cov = 0;
  let cleanVar = 0;
  let recVar = 0;
  for (let k = 0; k < N; k++) {
    const target = alpha * mClean[k];
    const diff = mRecoveredNoisy[k] - target;
    errSqSum += diff * diff;
    cleanSigSqSum += target * target;

    const dc = target - cleanMean;
    const dr = mRecoveredNoisy[k] - recMean;
    cov += dc * dr;
    cleanVar += dc * dc;
    recVar += dr * dr;
  }
  const measuredPostRmse = Math.sqrt(errSqSum / N);
  const measuredPostSnrDb =
    10 * Math.log10(Math.max(1e-12, cleanSigSqSum / Math.max(1e-18, errSqSum)));
  const measuredCorrelation =
    cleanVar > 1e-12 && recVar > 1e-12 ? cov / Math.sqrt(cleanVar * recVar) : 0;

  // Single-sided FFT Magnitude Spectra up to maxFreqHz
  const maxFreqHz = Math.min(nyquist, Math.max(48, fc + Math.max(simWHz, simBTHz) * 2 + 12));
  const numBins = Math.min(N >> 1, Math.floor(maxFreqHz / df)) + 1;
  const sSpec = fft(Array.from(sAttenuated, (v) => ({ re: v, im: 0 })));
  const rSpec = fft(Array.from(rReceived, (v) => ({ re: v, im: 0 })));

  const freqs = new Float64Array(numBins);
  const sSpectrumMag = new Float64Array(numBins);
  const rSpectrumMag = new Float64Array(numBins);
  const noiseFloorMag = new Float64Array(numBins);

  // Expected single-sided white noise RMS magnitude per 1 Hz FFT bin: sqrt(2 * sigma_w^2 / (N/2)) = 2 * noiseStdSim / sqrt(N)
  const expectedWhiteBinMag = (2 * noiseStdSim) / Math.sqrt(N);

  for (let k = 0; k < numBins; k++) {
    freqs[k] = k * df;
    const scale = k === 0 ? 1 / N : 2 / N;
    sSpectrumMag[k] = Math.hypot(sSpec[k].re, sSpec[k].im) * scale;
    rSpectrumMag[k] = Math.hypot(rSpec[k].re, rSpec[k].im) * scale;
    noiseFloorMag[k] = k === 0 ? expectedWhiteBinMag * 0.5 : expectedWhiteBinMag;
  }

  return {
    sampleCount: N,
    fs,
    df,
    timeSteps,
    mClean,
    sTransmitted,
    sAttenuated,
    wNoise,
    rReceived,
    rBandpass,
    mRecoveredNoisy,
    mRecoveredClean,
    maxFreqHz,
    simWHz,
    simBTHz,
    bpfLowHz,
    bpfHighHz,
    freqs,
    sSpectrumMag,
    rSpectrumMag,
    noiseFloorMag,
    measuredNoiseMean: wMean,
    measuredNoiseStd,
    measuredIfSignalPower: ifSigPow,
    measuredIfNoisePower: ifNoisePow,
    measuredPreSnrDb,
    measuredPostRmse,
    measuredPostSnrDb,
    measuredCorrelation,
  };
}

export interface ComparisonSpectrumPoint {
  freqKhz: number;
  signalAmp: number;
  noiseAmp: number;
}

export function buildComparisonSpectrum(
  mode: 'dsbsc' | SidebandMode,
  wKhz: number,
  fcKhz = 100,
  prMw = 1.0,
  n0WPerHz = 1e-8
): {
  points: ComparisonSpectrumPoint[];
  fcKhz: number;
  wKhz: number;
  passLowKhz: number;
  passHighKhz: number;
  noiseLevelNorm: number;
} {
  // Visual normalized RF spectrum centered at fcKhz = 100 kHz over [fc - 2W, fc + 2W]
  const span = Math.max(4, wKhz * 2.2);
  const fMin = fcKhz - span;
  const fMax = fcKhz + span;
  const steps = 220;
  const points: ComparisonSpectrumPoint[] = [];

  // Normalized amplitude proportional to sqrt(PR / BW)
  const ampScale = Math.sqrt(Math.max(0.1, prMw));
  const noiseLevelNorm = Math.min(0.45, Math.max(0.04, 0.12 * Math.sqrt(n0WPerHz / 1e-8)));

  for (let i = 0; i <= steps; i++) {
    const f = fMin + (i / steps) * (fMax - fMin);
    const offset = f - fcKhz; // in [-span, +span]
    let sig = 0;

    // Smooth triangular/raised baseband spectral envelope inside [-W, 0] (LSB) and [0, +W] (USB)
    const inLsb = offset <= -0.05 && offset >= -wKhz;
    const inUsb = offset >= 0.05 && offset <= wKhz;

    if (inLsb && (mode === 'dsbsc' || mode === 'lsb')) {
      const u = Math.abs(offset) / wKhz;
      sig = ampScale * (0.85 * Math.sin(Math.PI * Math.pow(1 - u, 0.7)) + 0.15 * (1 - u));
    }
    if (inUsb && (mode === 'dsbsc' || mode === 'usb')) {
      const u = Math.abs(offset) / wKhz;
      sig = ampScale * (0.85 * Math.sin(Math.PI * Math.pow(1 - u, 0.7)) + 0.15 * (1 - u));
    }

    // Slight attenuation near carrier 0 offset (Hilbert/filter transition)
    if (Math.abs(offset) < 0.08 * wKhz) {
      sig *= Math.abs(offset) / (0.08 * wKhz);
    }

    points.push({
      freqKhz: f,
      signalAmp: sig,
      noiseAmp: noiseLevelNorm,
    });
  }

  const passLowKhz = mode === 'usb' ? fcKhz : fcKhz - wKhz;
  const passHighKhz = mode === 'lsb' ? fcKhz : fcKhz + wKhz;

  return {
    points,
    fcKhz,
    wKhz,
    passLowKhz,
    passHighKhz,
    noiseLevelNorm,
  };
}
