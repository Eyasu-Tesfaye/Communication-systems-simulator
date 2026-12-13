/**
 * Mathematical & DSP Simulation Engine for Module 3.7:
 * M-ASK, M-FSK & M-PSK Lab (Chapter 5, Slides 58–64)
 */

import { MaryOrder, MaryPassbandParams, MaryScheme, qFunction } from './types';

export interface MarySymbolPoint {
  index: number;
  bits: string;
  levelOrIndex: number; // 0 .. M-1
  iCoord: number; // Normalized I coordinate (or amplitude a_i for M-ASK)
  qCoord: number; // Normalized Q coordinate
  freqHz: number; // Tone frequency for M-FSK (else f_c)
  phaseRad: number; // Carrier phase for M-PSK
  energyValue: number; // |a_i|^2
}

export interface MaryGroupedSymbol {
  symbolPos: number;
  tStart: number;
  tEnd: number;
  bits: string;
  point: MarySymbolPoint;
}

export interface MaryNoisySample {
  symbolPos: number;
  idealIndex: number;
  detectedIndex: number;
  isError: boolean;
  iVal: number;
  qVal: number;
  txI: number;
  txQ: number;
  toneBinEnergies?: number[]; // Normalized matched-filter envelope metrics for M-FSK
}

export interface MarySpectrumSample {
  freqHz: number;
  magnitude: number; // Normalized linear [0..1]
  db: number; // -60 .. 0 dB
}

export interface MarySimulationResult {
  scheme: MaryScheme;
  orderM: MaryOrder;
  bitsPerSymbol: number; // m = log2(M)
  paddedBits: string;
  rawBitCount: number;
  symbolRateHz: number; // R_s
  bitRateBps: number; // R_b = m * R_s
  bandwidthHz: number; // B
  spectralEfficiency: number; // η = R_b / B (bps/Hz)
  carrierFreqHz: number;
  toneSpacingHz: number; // 2 * Δf for M-FSK
  avgAmplitudeEnergy: number; // E[a_k^2] for M-ASK (or E_s)
  dMin: number; // Minimum Euclidean distance (normalized)
  askThresholds: number[]; // Decision thresholds for M-ASK
  theoreticalSer: number;
  empiricalSer: number;
  empiricalBer: number;
  constellation: MarySymbolPoint[];
  groupedSymbols: MaryGroupedSymbol[];
  tSec: number[];
  basebandI: number[];
  basebandQ: number[];
  passbandWave: number[];
  spectrum: MarySpectrumSample[];
  noisyScatter: MaryNoisySample[];
  snrLinear: number;
  noiseSigmaPerDim: number;
}

// Deterministic seeded PRNG (Mulberry32) so plots stay crisp and reproducible per noiseSeed
function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rng: () => number): number {
  let u1 = rng();
  let u2 = rng();
  while (u1 <= 1e-12) u1 = rng();
  while (u2 <= 1e-12) u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function grayCodeIndex(idx: number): number {
  return idx ^ (idx >> 1);
}

function toBinaryString(val: number, width: number): string {
  return val.toString(2).padStart(width, '0');
}

function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function raisedCosinePulse(u: number, alpha: number): number {
  if (Math.abs(u) < 1e-8) return 1;
  const a = Math.max(0.01, Math.min(1, alpha));
  const denom = 1 - Math.pow(2 * a * u, 2);
  if (Math.abs(denom) < 1e-6) {
    return (Math.PI / 4) * sinc(1 / (2 * a));
  }
  return sinc(u) * (Math.cos(Math.PI * a * u) / denom);
}

/**
 * Clamp M to valid orders for each modulation scheme:
 * - M-ASK: 2, 4, 8
 * - M-FSK: 2, 4, 8
 * - M-PSK: 2, 4, 8, 16
 */
export function clampMaryOrder(scheme: MaryScheme, orderM: MaryOrder): MaryOrder {
  if (scheme === 'M-ASK' || scheme === 'M-FSK') {
    return orderM === 16 ? 8 : orderM;
  }
  return orderM;
}

/**
 * Generate ideal constellation / signal-space dictionary for M-ASK, M-FSK, or M-PSK.
 */
export function buildMaryConstellation(
  scheme: MaryScheme,
  orderM: MaryOrder,
  fc: number,
  deltaF: number,
  pskPhaseOffsetDeg: number
): MarySymbolPoint[] {
  const m = Math.round(Math.log2(orderM));
  const points: MarySymbolPoint[] = [];

  if (scheme === 'M-ASK') {
    // Unipolar multi-level amplitudes {0, 1, 2, ..., M-1} * A (A = 1 V unit step)
    // With Gray ordering mapped sequentially along the 1D amplitude axis so adjacent levels differ by 1 bit
    for (let i = 0; i < orderM; i++) {
      const grayVal = grayCodeIndex(i);
      const amplitude = i; // {0, A, 2A, ..., (M-1)A} with A = 1
      points.push({
        index: i,
        bits: toBinaryString(grayVal, m),
        levelOrIndex: i,
        iCoord: amplitude,
        qCoord: 0,
        freqHz: fc,
        phaseRad: 0,
        energyValue: amplitude * amplitude,
      });
    }
    return points;
  }

  if (scheme === 'M-FSK') {
    // Tone frequencies f_i = f_c + (2i - M + 1) * Δf, adjacent spacing = 2*Δf
    for (let i = 0; i < orderM; i++) {
      const grayVal = grayCodeIndex(i);
      const fi = fc + (2 * i - orderM + 1) * deltaF;
      points.push({
        index: i,
        bits: toBinaryString(grayVal, m),
        levelOrIndex: i,
        iCoord: fi - fc, // Frequency offset axis for visualization
        qCoord: 0,
        freqHz: fi,
        phaseRad: 0,
        energyValue: 1,
      });
    }
    return points;
  }

  // M-PSK: Unit circle a_i = exp(j * (theta0 + 2*pi*i / M))
  const theta0 = (pskPhaseOffsetDeg * Math.PI) / 180;
  for (let i = 0; i < orderM; i++) {
    const grayVal = grayCodeIndex(i);
    const phi = theta0 + (2 * Math.PI * i) / orderM;
    points.push({
      index: i,
      bits: toBinaryString(grayVal, m),
      levelOrIndex: i,
      iCoord: Math.cos(phi),
      qCoord: Math.sin(phi),
      freqHz: fc,
      phaseRad: phi,
      energyValue: 1,
    });
  }
  return points;
}

/**
 * In-place radix-2 Cooley-Tukey FFT on complex arrays (re, im of length N = 2^p).
 */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angleStep = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const ang = angleStep * k;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wr - im[i + k + half] * wi;
        const vIm = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
      }
    }
  }
}

export function runMarySimulation(params: MaryPassbandParams): MarySimulationResult {
  const orderM = clampMaryOrder(params.scheme, params.orderM);
  const m = Math.round(Math.log2(orderM));
  const cleanBits = params.bitSequence.replace(/[^01]/g, '') || '101100111000';
  const rem = cleanBits.length % m;
  const paddedBits = rem === 0 ? cleanBits : cleanBits + '0'.repeat(m - rem);

  const constellation = buildMaryConstellation(
    params.scheme,
    orderM,
    params.carrierFreqHz,
    params.fskToneHalfStepHz,
    params.pskPhaseOffsetDeg
  );

  // Map bits -> symbol point via constellation bit label lookup
  const bitToPoint = new Map<string, MarySymbolPoint>();
  for (const pt of constellation) {
    bitToPoint.set(pt.bits, pt);
  }

  const rs = Math.max(0.5, params.symbolRateHz);
  const ts = 1 / rs;
  const numSymbols = Math.max(1, paddedBits.length / m);
  const groupedSymbols: MaryGroupedSymbol[] = [];

  for (let s = 0; s < numSymbols; s++) {
    const chunk = paddedBits.slice(s * m, (s + 1) * m);
    const point = bitToPoint.get(chunk) ?? constellation[0];
    groupedSymbols.push({
      symbolPos: s,
      tStart: s * ts,
      tEnd: (s + 1) * ts,
      bits: chunk,
      point,
    });
  }

  // Average symbol energy & minimum distance metrics
  const avgAmplitudeEnergy =
    constellation.reduce((acc, p) => acc + p.energyValue, 0) / constellation.length;

  let dMin = 0;
  let askThresholds: number[] = [];
  if (params.scheme === 'M-ASK') {
    dMin = 1.0; // Step between adjacent levels {0, A, 2A, ...} with A = 1
    for (let i = 0; i < orderM - 1; i++) {
      askThresholds.push(i + 0.5);
    }
  } else if (params.scheme === 'M-FSK') {
    dMin = Math.SQRT2; // Normalized orthogonal E_s = 1 basis distance sqrt(2 * E_s)
  } else {
    dMin = orderM === 2 ? 2 : 2 * Math.sin(Math.PI / orderM);
  }

  // Rate, Bandwidth, Spectral Efficiency
  const bitRateBps = m * rs;
  const toneSpacingHz = 2 * params.fskToneHalfStepHz;
  const bandwidthHz =
    params.scheme === 'M-FSK'
      ? Math.max(rs, (orderM - 1) * toneSpacingHz + (1 + params.rollOffAlpha) * rs)
      : (1 + params.rollOffAlpha) * rs;
  const spectralEfficiency = bitRateBps / bandwidthHz;

  // Time-domain synthesis on a uniform grid capable of resolving fc + (M-1)*Δf cleanly
  const maxFreqNeeded =
    params.scheme === 'M-FSK'
      ? params.carrierFreqHz + (orderM - 1) * params.fskToneHalfStepHz + 2 * rs
      : params.carrierFreqHz + 2 * rs;
  const totalTime = numSymbols * ts;
  // Choose N = 1024 samples so FFT resolution & waveform smoothness are crisp without lag
  const nSamples = 1024;
  const dt = totalTime / nSamples;
  const fsSim = 1 / dt;
  // Ensure fc doesn't alias in our preview grid; if maxFreqNeeded >= 0.42 * fsSim, compute FFT on 2048 grid
  const fftLen = maxFreqNeeded >= 0.38 * fsSim ? 2048 : 1024;
  const nPlot = nSamples;

  const tSec: number[] = new Array(nPlot);
  const basebandI: number[] = new Array(nPlot);
  const basebandQ: number[] = new Array(nPlot);
  const passbandWave: number[] = new Array(nPlot);

  // Raised cosine shaping over all symbols (or smooth edge-tapered pulse envelope for M-FSK)
  const evalWaveAt = (t: number): { iVal: number; qVal: number; sVal: number } => {
    if (params.scheme === 'M-FSK') {
      const symIdx = Math.min(numSymbols - 1, Math.max(0, Math.floor(t / ts)));
      const grp = groupedSymbols[symIdx];
      const localU = (t - grp.tStart) / ts; // [0, 1]
      // Smooth Tukey-style edge taper controlled subtly by rollOffAlpha (keeps envelope near-constant A = 1)
      const edge = Math.max(0.03, Math.min(0.22, 0.04 + 0.14 * (1 - params.rollOffAlpha)));
      let env = 1.0;
      if (localU < edge) {
        env = 0.5 * (1 - Math.cos((Math.PI * localU) / edge));
      } else if (localU > 1 - edge) {
        env = 0.5 * (1 - Math.cos((Math.PI * (1 - localU)) / edge));
      }
      const instPhase = 2 * Math.PI * grp.point.freqHz * t;
      return {
        iVal: grp.point.freqHz - params.carrierFreqHz,
        qVal: env,
        sVal: env * Math.cos(instPhase),
      };
    }

    // M-ASK or M-PSK with raised-cosine pulse shaping g(t - k*Ts)
    let sumI = 0;
    let sumQ = 0;
    for (let k = 0; k < numSymbols; k++) {
      const center = (k + 0.5) * ts;
      const u = (t - center) / ts;
      if (Math.abs(u) <= 4.5) {
        const g = raisedCosinePulse(u, params.rollOffAlpha);
        sumI += groupedSymbols[k].point.iCoord * g;
        sumQ += groupedSymbols[k].point.qCoord * g;
      }
    }
    const arg = 2 * Math.PI * params.carrierFreqHz * t;
    const sVal =
      params.scheme === 'M-ASK'
        ? sumI * Math.cos(arg)
        : sumI * Math.cos(arg) - sumQ * Math.sin(arg);
    return { iVal: sumI, qVal: sumQ, sVal };
  };

  for (let i = 0; i < nPlot; i++) {
    const t = (i + 0.5) * (totalTime / nPlot);
    tSec[i] = t;
    const { iVal, qVal, sVal } = evalWaveAt(t);
    basebandI[i] = iVal;
    basebandQ[i] = qVal;
    passbandWave[i] = sVal;
  }

  // Compute magnitude spectrum via radix-2 FFT with Hann window on a clean uniform grid
  const fftN = fftLen;
  const fftDt = totalTime / fftN;
  const fftFs = 1 / fftDt;
  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  for (let i = 0; i < fftN; i++) {
    const t = i * fftDt;
    const { sVal } = evalWaveAt(t);
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
    re[i] = sVal * hann;
  }
  fftRadix2(re, im);

  const maxDisplayFreq = Math.min(
    fftFs * 0.48,
    Math.max(
      params.carrierFreqHz + Math.max(4 * rs, orderM * params.fskToneHalfStepHz + 2.5 * rs),
      params.carrierFreqHz * 1.8
    )
  );
  const halfBins = fftN >> 1;
  const rawMags: Array<{ f: number; mag: number }> = [];
  let peakMag = 1e-12;
  for (let k = 0; k < halfBins; k++) {
    const f = (k * fftFs) / fftN;
    if (f > maxDisplayFreq) break;
    const mag = Math.hypot(re[k], im[k]);
    if (mag > peakMag) peakMag = mag;
    rawMags.push({ f, mag });
  }
  const spectrum: MarySpectrumSample[] = rawMags.map((item) => {
    const norm = item.mag / peakMag;
    const db = Math.max(-60, 20 * Math.log10(Math.max(norm, 1e-3)));
    return { freqHz: item.f, magnitude: norm, db };
  });

  // AWGN Noise & Scatter Cloud Simulation (240 received symbols cycling through constellation)
  const snrLinear = Math.pow(10, params.snrDb / 10);
  // Treat snrDb as average symbol SNR E_s / N_0 so trade-offs with M are physically faithful:
  // Average symbol energy E_s:
  // - M-PSK / M-FSK: E_s = 1 => noise variance per real dim sigma^2 = N_0 / 2 = 1 / (2 * snrLinear)
  // - Unipolar M-ASK: avgAmplitudeEnergy = E[a_k^2], variance per real dim sigma^2 = avgAmplitudeEnergy / (2 * snrLinear)
  const effectiveEs = params.scheme === 'M-ASK' ? Math.max(0.5, avgAmplitudeEnergy) : 1.0;
  const noiseSigmaPerDim = Math.sqrt(effectiveEs / (2 * snrLinear));

  const rng = createRng(
    params.noiseSeed * 997 + orderM * 31 + Math.round(params.snrDb * 10)
  );
  const scatterCount = 240;
  const noisyScatter: MaryNoisySample[] = [];
  let symbolErrors = 0;
  let bitErrors = 0;

  for (let k = 0; k < scatterCount; k++) {
    const grp = groupedSymbols[k % groupedSymbols.length];
    const tx = grp.point;
    const nI = nextGaussian(rng) * noiseSigmaPerDim;
    const nQ = nextGaussian(rng) * noiseSigmaPerDim;

    if (params.scheme === 'M-ASK') {
      const yI = tx.iCoord + nI;
      // Nearest level detector in {0, 1, ..., M-1}
      let bestIdx = 0;
      let bestDist = Infinity;
      for (const c of constellation) {
        const d = Math.abs(yI - c.iCoord);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c.index;
        }
      }
      const isError = bestIdx !== tx.index;
      if (isError) {
        symbolErrors++;
        const detBits = constellation[bestIdx].bits;
        for (let b = 0; b < m; b++) {
          if (detBits[b] !== tx.bits[b]) bitErrors++;
        }
      }
      noisyScatter.push({
        symbolPos: k,
        idealIndex: tx.index,
        detectedIndex: bestIdx,
        isError,
        iVal: yI,
        qVal: nQ * 0.25, // slight vertical jitter purely for visual scatter clarity around 1D axis
        txI: tx.iCoord,
        txQ: 0,
      });
    } else if (params.scheme === 'M-PSK') {
      const yI = tx.iCoord + nI;
      const yQ = tx.qCoord + nQ;
      let bestIdx = 0;
      let bestDistSq = Infinity;
      for (const c of constellation) {
        const di = yI - c.iCoord;
        const dq = yQ - c.qCoord;
        const d2 = di * di + dq * dq;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = c.index;
        }
      }
      const isError = bestIdx !== tx.index;
      if (isError) {
        symbolErrors++;
        const detBits = constellation[bestIdx].bits;
        for (let b = 0; b < m; b++) {
          if (detBits[b] !== tx.bits[b]) bitErrors++;
        }
      }
      noisyScatter.push({
        symbolPos: k,
        idealIndex: tx.index,
        detectedIndex: bestIdx,
        isError,
        iVal: yI,
        qVal: yQ,
        txI: tx.iCoord,
        txQ: tx.qCoord,
      });
    } else {
      // M-FSK coherent correlator bank: r_j = delta_{j, tx} + n_j, n_j ~ N(0, sigma^2)
      const correlators: number[] = [];
      let bestIdx = 0;
      let bestCorr = -Infinity;
      for (let j = 0; j < orderM; j++) {
        const val = (j === tx.index ? 1.0 : 0.0) + nextGaussian(rng) * noiseSigmaPerDim;
        correlators.push(val);
        if (val > bestCorr) {
          bestCorr = val;
          bestIdx = j;
        }
      }
      const isError = bestIdx !== tx.index;
      if (isError) {
        symbolErrors++;
        const detBits = constellation[bestIdx].bits;
        for (let b = 0; b < m; b++) {
          if (detBits[b] !== tx.bits[b]) bitErrors++;
        }
      }
      const detPoint = constellation[bestIdx];
      noisyScatter.push({
        symbolPos: k,
        idealIndex: tx.index,
        detectedIndex: bestIdx,
        isError,
        iVal: detPoint.iCoord + nI * 0.25,
        qVal: bestCorr,
        txI: tx.iCoord,
        txQ: 1.0,
        toneBinEnergies: correlators,
      });
    }
  }

  // Theoretical SER formula for each scheme at current E_s/N_0 = snrLinear
  let theoreticalSer = 0;
  if (params.scheme === 'M-ASK') {
    // Unipolar M-ASK: spacing d_min = 1, E[a^2] = avgAmplitudeEnergy, sigma^2 = E[a^2] / (2*snrLinear)
    // arg = d_min / (2*sigma) = sqrt(snrLinear / (2 * avgAmplitudeEnergy))
    const arg = Math.sqrt(snrLinear / (2 * Math.max(0.5, avgAmplitudeEnergy)));
    theoreticalSer = ((2 * (orderM - 1)) / orderM) * qFunction(arg);
  } else if (params.scheme === 'M-PSK') {
    if (orderM === 2) {
      theoreticalSer = qFunction(Math.sqrt(2 * snrLinear));
    } else {
      theoreticalSer = Math.min(
        1,
        2 * qFunction(Math.sqrt(2 * snrLinear) * Math.sin(Math.PI / orderM))
      );
    }
  } else {
    // Coherent M-FSK union bound: (M - 1) * Q(sqrt(E_s / N_0))
    theoreticalSer = Math.min(1, (orderM - 1) * qFunction(Math.sqrt(snrLinear)));
  }

  return {
    scheme: params.scheme,
    orderM,
    bitsPerSymbol: m,
    paddedBits,
    rawBitCount: cleanBits.length,
    symbolRateHz: rs,
    bitRateBps,
    bandwidthHz,
    spectralEfficiency,
    carrierFreqHz: params.carrierFreqHz,
    toneSpacingHz,
    avgAmplitudeEnergy,
    dMin,
    askThresholds,
    theoreticalSer,
    empiricalSer: symbolErrors / scatterCount,
    empiricalBer: bitErrors / (scatterCount * m),
    constellation,
    groupedSymbols,
    tSec,
    basebandI,
    basebandQ,
    passbandWave,
    spectrum,
    noisyScatter,
    snrLinear,
    noiseSigmaPerDim,
  };
}
