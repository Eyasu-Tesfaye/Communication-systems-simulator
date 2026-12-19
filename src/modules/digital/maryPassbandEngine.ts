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

export interface MaryEbN0CurvePoint {
  ebN0Db: number;
  ser: number;
  ber: number;
}

export interface MaryEbN0Curve {
  orderM: MaryOrder;
  label: string;
  isActive: boolean;
  points: MaryEbN0CurvePoint[];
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
  snrDb: number; // E_s / N_0 (dB)
  ebN0Db: number; // E_b / N_0 = E_s / N_0 - 10*log10(m) (dB)
  numRealizations: number;
  displayedScatterCount: number;
  symbolErrorCount: number;
  bitErrorCount: number;
  theoreticalSer: number;
  theoreticalBer: number;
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
  ebN0Curves: MaryEbN0Curve[];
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

function popcount(x: number): number {
  let v = x;
  let c = 0;
  while (v > 0) {
    c += v & 1;
    v >>= 1;
  }
  return c;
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
 * Exact theoretical SER & BER for M-ASK, M-FSK, and M-PSK valid across ALL SNRs
 * including negative E_s/N_0 and E_b/N_0 values.
 */
export function computeMaryTheory(
  scheme: MaryScheme,
  orderM: MaryOrder,
  esN0Linear: number
): { ser: number; ber: number } {
  const m = Math.round(Math.log2(orderM));
  const gammaS = Math.max(0, esN0Linear);

  if (scheme === 'M-ASK') {
    // Unipolar M-ASK levels {0, 1, ..., M-1}, average energy E[a^2] = (M-1)*(2M-1)/6
    const avgEs = ((orderM - 1) * (2 * orderM - 1)) / 6;
    const sigma = Math.sqrt(Math.max(0.5, avgEs) / (2 * Math.max(gammaS, 1e-12)));
    const arg = 1 / (2 * sigma); // d_min / (2 * sigma), d_min = 1
    const ser = ((2 * (orderM - 1)) / orderM) * qFunction(arg);

    // Exact 1D Gray-coded bit error probability over all (tx, detected) pairs
    let bitErrSum = 0;
    for (let tx = 0; tx < orderM; tx++) {
      const txCode = grayCodeIndex(tx);
      for (let det = 0; det < orderM; det++) {
        if (det === tx) continue;
        const hamming = popcount(txCode ^ grayCodeIndex(det));
        const pLow = det === 0 ? 1.0 : qFunction((det - 0.5 - tx) / sigma);
        const pHigh = det === orderM - 1 ? 0.0 : qFunction((det + 0.5 - tx) / sigma);
        const prob = Math.max(0, pLow - pHigh);
        bitErrSum += prob * hamming;
      }
    }
    const ber = Math.min(0.5, bitErrSum / (orderM * m));
    return { ser: Math.min(1, Math.max(0, ser)), ber: Math.max(0, ber) };
  }

  if (scheme === 'M-PSK') {
    if (orderM === 2) {
      const p = qFunction(Math.sqrt(2 * gammaS));
      return { ser: p, ber: p };
    }
    if (orderM === 4) {
      // Exact QPSK SER & Gray-coded BER
      const pq = qFunction(Math.sqrt(gammaS));
      const ser = 1 - Math.pow(1 - pq, 2);
      const ber = pq;
      return { ser, ber };
    }
    // Craig's exact single-integral formula for M-PSK SER (exact at all SNRs including negative dB)
    const upper = ((orderM - 1) * Math.PI) / orderM;
    const panels = 56;
    const dTheta = upper / panels;
    const sinSqPiM = Math.pow(Math.sin(Math.PI / orderM), 2);
    let integral = 0;
    for (let i = 0; i < panels; i++) {
      const theta = (i + 0.5) * dTheta;
      const sinTheta = Math.sin(theta);
      const exponent = (-gammaS * sinSqPiM) / Math.max(sinTheta * sinTheta, 1e-12);
      if (exponent > -700) {
        integral += Math.exp(exponent);
      }
    }
    const ser = Math.min(1, Math.max(0, (integral * dTheta) / Math.PI));
    // Accurate Gray-coded BER approximation (bounded by random-guess 0.5 at very low SNR)
    const ber =
      gammaS < 1.5
        ? Math.min(0.5, (ser / m) * (1 + (0.5 * (1.5 - gammaS)) / 1.5))
        : Math.min(0.5, ser / m);
    return { ser, ber };
  }

  // Coherent orthogonal M-FSK: exact 1D numerical integral
  // P_c = ∫ φ(z) [1 - Q(z + sqrt(2*gammaS))]^(M-1) dz
  if (orderM === 2) {
    const p = qFunction(Math.sqrt(gammaS));
    return { ser: p, ber: p };
  }
  const shift = Math.sqrt(2 * gammaS);
  const zMin = -6;
  const zMax = 6;
  const panels = 48;
  const dz = (zMax - zMin) / panels;
  const invSqrt2Pi = 1 / Math.sqrt(2 * Math.PI);
  let pc = 0;
  for (let i = 0; i < panels; i++) {
    const z = zMin + (i + 0.5) * dz;
    const pdf = invSqrt2Pi * Math.exp(-0.5 * z * z);
    const cdf = 1 - qFunction(z + shift);
    pc += pdf * Math.pow(Math.max(0, Math.min(1, cdf)), orderM - 1);
  }
  const ser = Math.min(1, Math.max(0, 1 - pc * dz));
  // Exact coherent orthogonal M-FSK BER from SER: Pb = (M / (2*(M-1))) * Ps
  const ber = Math.min(0.5, (orderM / (2 * (orderM - 1))) * ser);
  return { ser, ber };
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
    for (let i = 0; i < orderM; i++) {
      const grayVal = grayCodeIndex(i);
      const fi = fc + (2 * i - orderM + 1) * deltaF;
      points.push({
        index: i,
        bits: toBinaryString(grayVal, m),
        levelOrIndex: i,
        iCoord: fi - fc,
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

  const avgAmplitudeEnergy =
    constellation.reduce((acc, p) => acc + p.energyValue, 0) / constellation.length;

  let dMin = 0;
  const askThresholds: number[] = [];
  if (params.scheme === 'M-ASK') {
    dMin = 1.0;
    for (let i = 0; i < orderM - 1; i++) {
      askThresholds.push(i + 0.5);
    }
  } else if (params.scheme === 'M-FSK') {
    dMin = Math.SQRT2;
  } else {
    dMin = orderM === 2 ? 2 : 2 * Math.sin(Math.PI / orderM);
  }

  const bitRateBps = m * rs;
  const toneSpacingHz = 2 * params.fskToneHalfStepHz;
  const bandwidthHz =
    params.scheme === 'M-FSK'
      ? Math.max(rs, (orderM - 1) * toneSpacingHz + (1 + params.rollOffAlpha) * rs)
      : (1 + params.rollOffAlpha) * rs;
  const spectralEfficiency = bitRateBps / bandwidthHz;

  const maxFreqNeeded =
    params.scheme === 'M-FSK'
      ? params.carrierFreqHz + (orderM - 1) * params.fskToneHalfStepHz + 2 * rs
      : params.carrierFreqHz + 2 * rs;
  const totalTime = numSymbols * ts;
  const nSamples = 1024;
  const dt = totalTime / nSamples;
  const fsSim = 1 / dt;
  const fftLen = maxFreqNeeded >= 0.38 * fsSim ? 2048 : 1024;

  const tSec: number[] = new Array(nSamples);
  const basebandI: number[] = new Array(nSamples);
  const basebandQ: number[] = new Array(nSamples);
  const passbandWave: number[] = new Array(nSamples);

  const evalWaveAt = (t: number): { iVal: number; qVal: number; sVal: number } => {
    if (params.scheme === 'M-FSK') {
      const symIdx = Math.min(numSymbols - 1, Math.max(0, Math.floor(t / ts)));
      const grp = groupedSymbols[symIdx];
      const localU = (t - grp.tStart) / ts;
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

  for (let i = 0; i < nSamples; i++) {
    const t = (i + 0.5) * (totalTime / nSamples);
    tSec[i] = t;
    const { iVal, qVal, sVal } = evalWaveAt(t);
    basebandI[i] = iVal;
    basebandQ[i] = qVal;
    passbandWave[i] = sVal;
  }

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

  // AWGN Monte-Carlo Simulation over realistic numRealizations (with O(1) ML detectors)
  const snrLinear = Math.pow(10, params.snrDb / 10);
  const ebN0Db = params.snrDb - 10 * Math.log10(m);
  const effectiveEs = params.scheme === 'M-ASK' ? Math.max(0.5, avgAmplitudeEnergy) : 1.0;
  const noiseSigmaPerDim = Math.sqrt(effectiveEs / (2 * snrLinear));

  const numRealizations = Math.max(100, Math.round(params.numRealizations || 10000));
  const maxDisplayedScatter = 1200;
  const displayStride = Math.max(1, Math.floor(numRealizations / maxDisplayedScatter));

  const rng = createRng(
    params.noiseSeed * 997 +
      orderM * 31 +
      Math.round((params.snrDb + 100) * 10) +
      (numRealizations % 7919)
  );

  // Precompute Hamming distance table for speed
  const bitCounts: number[] = constellation.map((c) => parseInt(c.bits, 2));
  const noisyScatter: MaryNoisySample[] = [];
  let symbolErrorCount = 0;
  let bitErrorCount = 0;

  const theta0 = (params.pskPhaseOffsetDeg * Math.PI) / 180;
  const twoPi = 2 * Math.PI;
  const phaseStep = twoPi / orderM;

  for (let k = 0; k < numRealizations; k++) {
    // Transmit equiprobable symbols so empirical BER/SER matches textbook Monte Carlo
    const txIdx = Math.floor(rng() * orderM);
    const tx = constellation[txIdx];
    const shouldKeep =
      noisyScatter.length < maxDisplayedScatter && (k % displayStride === 0 || k === numRealizations - 1);

    if (params.scheme === 'M-ASK') {
      const nI = nextGaussian(rng) * noiseSigmaPerDim;
      const yI = tx.iCoord + nI;
      const bestIdx = Math.max(0, Math.min(orderM - 1, Math.round(yI)));
      const isError = bestIdx !== txIdx;
      if (isError) {
        symbolErrorCount++;
        bitErrorCount += popcount(bitCounts[txIdx] ^ bitCounts[bestIdx]);
      }
      if (shouldKeep) {
        const nQ = nextGaussian(rng) * noiseSigmaPerDim;
        noisyScatter.push({
          symbolPos: k,
          idealIndex: txIdx,
          detectedIndex: bestIdx,
          isError,
          iVal: yI,
          qVal: Math.max(-1.05, Math.min(1.05, nQ * 0.22)),
          txI: tx.iCoord,
          txQ: 0,
        });
      }
    } else if (params.scheme === 'M-PSK') {
      const nI = nextGaussian(rng) * noiseSigmaPerDim;
      const nQ = nextGaussian(rng) * noiseSigmaPerDim;
      const yI = tx.iCoord + nI;
      const yQ = tx.qCoord + nQ;
      let relAngle = Math.atan2(yQ, yI) - theta0;
      if (relAngle < 0) relAngle += twoPi;
      if (relAngle < 0) relAngle += twoPi;
      const bestIdx = Math.round(relAngle / phaseStep) % orderM;
      const isError = bestIdx !== txIdx;
      if (isError) {
        symbolErrorCount++;
        bitErrorCount += popcount(bitCounts[txIdx] ^ bitCounts[bestIdx]);
      }
      if (shouldKeep) {
        noisyScatter.push({
          symbolPos: k,
          idealIndex: txIdx,
          detectedIndex: bestIdx,
          isError,
          iVal: yI,
          qVal: yQ,
          txI: tx.iCoord,
          txQ: tx.qCoord,
        });
      }
    } else {
      // M-FSK coherent correlator bank
      const correlators = shouldKeep ? new Array<number>(orderM) : undefined;
      let bestIdx = 0;
      let bestCorr = -Infinity;
      for (let j = 0; j < orderM; j++) {
        const val = (j === txIdx ? 1.0 : 0.0) + nextGaussian(rng) * noiseSigmaPerDim;
        if (correlators) correlators[j] = val;
        if (val > bestCorr) {
          bestCorr = val;
          bestIdx = j;
        }
      }
      const isError = bestIdx !== txIdx;
      if (isError) {
        symbolErrorCount++;
        bitErrorCount += popcount(bitCounts[txIdx] ^ bitCounts[bestIdx]);
      }
      if (shouldKeep) {
        const detPoint = constellation[bestIdx];
        noisyScatter.push({
          symbolPos: k,
          idealIndex: txIdx,
          detectedIndex: bestIdx,
          isError,
          iVal: detPoint.iCoord,
          qVal: bestCorr,
          txI: tx.iCoord,
          txQ: 1.0,
          toneBinEnergies: correlators,
        });
      }
    }
  }

  const { ser: theoreticalSer, ber: theoreticalBer } = computeMaryTheory(
    params.scheme,
    orderM,
    snrLinear
  );

  // Build Eb/N0 comparison curves across all valid orders for the active modulation family
  const ordersForFamily: MaryOrder[] =
    params.scheme === 'M-PSK' ? [2, 4, 8, 16] : [2, 4, 8];
  const ebN0Curves: MaryEbN0Curve[] = ordersForFamily.map((ord) => {
    const ordM = Math.round(Math.log2(ord));
    const points: MaryEbN0CurvePoint[] = [];
    for (let ebDb = -10; ebDb <= 22; ebDb += 0.5) {
      const esLin = ordM * Math.pow(10, ebDb / 10);
      const { ser, ber } = computeMaryTheory(params.scheme, ord, esLin);
      points.push({ ebN0Db: ebDb, ser, ber });
    }
    return {
      orderM: ord,
      label: `${ord}-${params.scheme.slice(2)}`,
      isActive: ord === orderM,
      points,
    };
  });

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
    snrDb: params.snrDb,
    ebN0Db,
    numRealizations,
    displayedScatterCount: noisyScatter.length,
    symbolErrorCount,
    bitErrorCount,
    theoreticalSer,
    theoreticalBer,
    empiricalSer: symbolErrorCount / numRealizations,
    empiricalBer: bitErrorCount / (numRealizations * m),
    constellation,
    groupedSymbols,
    tSec,
    basebandI,
    basebandQ,
    passbandWave,
    spectrum,
    noisyScatter,
    ebN0Curves,
    snrLinear,
    noiseSigmaPerDim,
  };
}
