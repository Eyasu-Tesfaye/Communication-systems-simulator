/**
 * Mathematical & DSP Simulation Engine for Module 3.8:
 * QPSK & M-QAM Lab (Chapter 5, Slides 64–69)
 */

import { QamOrder, QpskQamParams, QpskQamScheme, qFunction } from './types';

export interface QamConstellationPoint {
  index: number;
  bits: string;
  row: number;
  col: number;
  rawI: number; // Integer coordinate e.g. ±1, ±3, ±5, ±7
  rawQ: number;
  iCoord: number; // Normalized so E[|a_k|^2] = 1
  qCoord: number;
}

export interface QamGroupedSymbol {
  symbolPos: number;
  tStart: number;
  tEnd: number;
  bits: string;
  point: QamConstellationPoint;
}

export interface QamNoisySample {
  symbolPos: number;
  idealIndex: number;
  detectedIndex: number;
  isError: boolean;
  iVal: number;
  qVal: number;
  txI: number;
  txQ: number;
}

export interface QamSpectrumSample {
  freqHz: number;
  magnitude: number;
  db: number;
}

export interface QamEbN0CurvePoint {
  ebN0Db: number;
  ser: number;
  ber: number;
}

export interface QamEbN0Curve {
  id: string;
  orderM: QamOrder;
  label: string;
  isActive: boolean;
  isDashedRef?: boolean;
  colorKey: 'QPSK' | '16-QAM' | '64-QAM' | 'gray' | 'binary';
  points: QamEbN0CurvePoint[];
}

export interface QamSimulationResult {
  scheme: QpskQamScheme;
  orderM: QamOrder;
  bitsPerSymbol: number; // m = log2(M)
  gridSide: number; // sqrt(M): 2 for QPSK, 4 for 16-QAM, 8 for 64-QAM
  normFactorLabel: string; // e.g. '√2', '√10', '√42'
  normDivisor: number;
  paddedBits: string;
  rawBitCount: number;
  symbolRateHz: number;
  bitRateBps: number; // R_b = m * R_s
  bandwidthHz: number; // B = (1 + α) * R_s
  spectralEfficiency: number; // η = R_b / B
  dMin: number; // sqrt(6 * E_s / (M - 1)) with E_s = 1
  qpskRefDMin: number; // sqrt(2) at E_s = 1
  paprDb: number; // Peak-to-average power ratio (dB) of constellation points
  avgEnergy: number; // E[|a_k|^2] = 1.000
  snrDb: number; // E_s / N_0 (dB)
  ebN0Db: number; // E_b / N_0 (dB)
  numRealizations: number;
  displayedScatterCount: number;
  symbolErrorCount: number;
  bitErrorCount: number;
  theoreticalSer: number;
  theoreticalBerApprox: number;
  qpskRefSer: number;
  empiricalSer: number;
  empiricalBer: number;
  decisionAxisCoords: number[]; // Normalized decision boundaries along I and Q
  constellation: QamConstellationPoint[];
  qpskRefConstellation: QamConstellationPoint[];
  groupedSymbols: QamGroupedSymbol[];
  tSec: number[];
  waveI: number[];
  waveQ: number[];
  passbandWave: number[];
  spectrum: QamSpectrumSample[];
  noisyScatter: QamNoisySample[];
  ebN0Curves: QamEbN0Curve[];
  noiseSigmaPerDim: number;
}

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

function grayCode(n: number): number {
  return n ^ (n >> 1);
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

function toBin(n: number, bits: number): string {
  return n.toString(2).padStart(bits, '0');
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

/**
 * Exact theoretical SER and BER for square M-QAM (QPSK, 16-QAM, 64-QAM)
 * across ALL SNRs including negative dB, supporting both Gray and Binary mappings.
 */
export function computeSquareQamTheory(
  orderM: QamOrder,
  esN0Linear: number,
  grayCoded: boolean
): { ser: number; ber: number } {
  const gridSide = Math.round(Math.sqrt(orderM)); // 2, 4, or 8
  const axisBits = Math.round(Math.log2(gridSide)); // 1, 2, or 3
  const normDivisor = Math.sqrt((2 * (orderM - 1)) / 3);
  const gammaS = Math.max(0, esN0Linear);

  // Exact square M-QAM SER
  const pOneDim =
    2 * (1 - 1 / gridSide) * qFunction(Math.sqrt((3 * gammaS) / (orderM - 1)));
  const ser = Math.min(1, Math.max(0, 1 - Math.pow(1 - pOneDim, 2)));

  // Exact 1D PAM BER along one orthogonal axis (identical for I and Q)
  if (gammaS <= 1e-12) {
    return { ser: (orderM - 1) / orderM, ber: 0.5 };
  }
  const sigma = Math.sqrt(1 / (2 * gammaS));
  let bitErrSum = 0;
  for (let tx = 0; tx < gridSide; tx++) {
    const mu = -(gridSide - 1) + 2 * tx;
    const txNorm = mu / normDivisor;
    const txCode = grayCoded ? grayCode(tx) : tx;
    for (let det = 0; det < gridSide; det++) {
      if (det === tx) continue;
      const detCode = grayCoded ? grayCode(det) : det;
      const hamming = popcount(txCode ^ detCode);
      const bLow = (-(gridSide - 1) + 2 * det - 1) / normDivisor;
      const bHigh = (-(gridSide - 1) + 2 * det + 1) / normDivisor;
      const pLow = det === 0 ? 1.0 : qFunction((bLow - txNorm) / sigma);
      const pHigh = det === gridSide - 1 ? 0.0 : qFunction((bHigh - txNorm) / sigma);
      const prob = Math.max(0, pLow - pHigh);
      bitErrSum += prob * hamming;
    }
  }
  const ber = Math.min(0.5, Math.max(0, bitErrSum / (gridSide * axisBits)));
  return { ser, ber };
}

/**
 * Build square QPSK (4-QAM) or M-QAM (16-QAM, 64-QAM) constellation normalized to unit energy E[|a_k|^2] = 1.
 */
export function buildSquareQamConstellation(
  orderM: QamOrder,
  grayCoded: boolean
): {
  points: QamConstellationPoint[];
  gridSide: number;
  normDivisor: number;
  normFactorLabel: string;
  decisionAxisCoords: number[];
} {
  const gridSide = Math.round(Math.sqrt(orderM)); // 2, 4, or 8
  const axisBits = Math.round(Math.log2(gridSide)); // 1, 2, or 3
  const normSq = (2 * (orderM - 1)) / 3; // 2, 10, 42
  const normDivisor = Math.sqrt(normSq);
  const normFactorLabel = `√${normSq}`;

  const points: QamConstellationPoint[] = [];
  let idx = 0;
  for (let row = 0; row < gridSide; row++) {
    const rawQ = gridSide - 1 - 2 * row;
    const qCode = grayCoded ? grayCode(row) : row;
    for (let col = 0; col < gridSide; col++) {
      const rawI = -(gridSide - 1) + 2 * col;
      const iCode = grayCoded ? grayCode(col) : col;
      const bits = toBin(iCode, axisBits) + toBin(qCode, axisBits);
      points.push({
        index: idx++,
        bits,
        row,
        col,
        rawI,
        rawQ,
        iCoord: rawI / normDivisor,
        qCoord: rawQ / normDivisor,
      });
    }
  }

  const decisionAxisCoords: number[] = [];
  for (let b = -(gridSide - 2); b <= gridSide - 2; b += 2) {
    decisionAxisCoords.push(b / normDivisor);
  }

  return { points, gridSide, normDivisor, normFactorLabel, decisionAxisCoords };
}

export function runQpskQamSimulation(params: QpskQamParams): QamSimulationResult {
  const orderM: QamOrder =
    params.scheme === 'QPSK' ? 4 : params.qamOrder === 4 ? 16 : params.qamOrder;
  const m = Math.round(Math.log2(orderM)); // 2, 4, or 6
  const cleanBits = params.bitSequence.replace(/[^01]/g, '') || '1011001011100101';
  const rem = cleanBits.length % m;
  const paddedBits = rem === 0 ? cleanBits : cleanBits + '0'.repeat(m - rem);

  const { points: constellation, gridSide, normDivisor, normFactorLabel, decisionAxisCoords } =
    buildSquareQamConstellation(orderM, params.grayCoded);
  const { points: qpskRefConstellation } = buildSquareQamConstellation(4, true);

  const bitMap = new Map<string, QamConstellationPoint>();
  for (const pt of constellation) {
    bitMap.set(pt.bits, pt);
  }

  const rs = Math.max(0.5, params.symbolRateHz);
  const ts = 1 / rs;
  const numSymbols = Math.max(1, paddedBits.length / m);
  const groupedSymbols: QamGroupedSymbol[] = [];
  for (let s = 0; s < numSymbols; s++) {
    const chunk = paddedBits.slice(s * m, (s + 1) * m);
    const point = bitMap.get(chunk) ?? constellation[0];
    groupedSymbols.push({
      symbolPos: s,
      tStart: s * ts,
      tEnd: (s + 1) * ts,
      bits: chunk,
      point,
    });
  }

  const avgEnergy =
    constellation.reduce((acc, p) => acc + p.iCoord * p.iCoord + p.qCoord * p.qCoord, 0) /
    constellation.length;
  const peakEnergy = constellation.reduce(
    (mx, p) => Math.max(mx, p.iCoord * p.iCoord + p.qCoord * p.qCoord),
    0
  );
  const paprDb = 10 * Math.log10(Math.max(1, peakEnergy / avgEnergy));

  const dMin = Math.sqrt(6 / (orderM - 1));
  const qpskRefDMin = Math.SQRT2;

  const bitRateBps = m * rs;
  const bandwidthHz = (1 + params.rollOffAlpha) * rs;
  const spectralEfficiency = bitRateBps / bandwidthHz;

  const totalTime = numSymbols * ts;
  const nPlot = 1024;
  const tSec: number[] = new Array(nPlot);
  const waveI: number[] = new Array(nPlot);
  const waveQ: number[] = new Array(nPlot);
  const passbandWave: number[] = new Array(nPlot);

  const evalIQAt = (t: number): { iVal: number; qVal: number; sVal: number } => {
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
    return {
      iVal: sumI,
      qVal: sumQ,
      sVal: sumI * Math.cos(arg) - sumQ * Math.sin(arg),
    };
  };

  for (let i = 0; i < nPlot; i++) {
    const t = (i + 0.5) * (totalTime / nPlot);
    tSec[i] = t;
    const { iVal, qVal, sVal } = evalIQAt(t);
    waveI[i] = iVal;
    waveQ[i] = qVal;
    passbandWave[i] = sVal;
  }

  const fftN = params.carrierFreqHz + 3 * rs >= 0.35 * (nPlot / totalTime) ? 2048 : 1024;
  const fftDt = totalTime / fftN;
  const fftFs = 1 / fftDt;
  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);
  for (let i = 0; i < fftN; i++) {
    const t = i * fftDt;
    const { sVal } = evalIQAt(t);
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
    re[i] = sVal * hann;
  }
  fftRadix2(re, im);

  const maxFreq = Math.min(
    fftFs * 0.48,
    Math.max(params.carrierFreqHz + 4 * rs, params.carrierFreqHz * 1.8)
  );
  const halfBins = fftN >> 1;
  const rawSpec: Array<{ f: number; mag: number }> = [];
  let peakMag = 1e-12;
  for (let k = 0; k < halfBins; k++) {
    const f = (k * fftFs) / fftN;
    if (f > maxFreq) break;
    const mag = Math.hypot(re[k], im[k]);
    if (mag > peakMag) peakMag = mag;
    rawSpec.push({ f, mag });
  }
  const spectrum: QamSpectrumSample[] = rawSpec.map((item) => {
    const norm = item.mag / peakMag;
    return {
      freqHz: item.f,
      magnitude: norm,
      db: Math.max(-60, 20 * Math.log10(Math.max(norm, 1e-3))),
    };
  });

  // AWGN Monte-Carlo over realistic numRealizations using O(1) rectangular ML detector
  const snrLinear = Math.pow(10, params.snrDb / 10);
  const ebN0Db = params.snrDb - 10 * Math.log10(m);
  const noiseSigmaPerDim = Math.sqrt(1 / (2 * snrLinear));
  const numRealizations = Math.max(100, Math.round(params.numRealizations || 10000));
  const maxDisplayedScatter = 1280;
  const displayStride = Math.max(1, Math.floor(numRealizations / maxDisplayedScatter));

  const rng = createRng(
    params.noiseSeed * 997 +
      orderM * 41 +
      (params.grayCoded ? 7 : 0) +
      Math.round((params.snrDb + 100) * 10) +
      (numRealizations % 7919)
  );

  const bitIntegers = constellation.map((pt) => parseInt(pt.bits, 2));
  const noisyScatter: QamNoisySample[] = [];
  let symbolErrorCount = 0;
  let bitErrorCount = 0;
  const halfGridMinus1 = gridSide - 1;

  for (let k = 0; k < numRealizations; k++) {
    const txIdx = Math.floor(rng() * orderM);
    const tx = constellation[txIdx];
    const yI = tx.iCoord + nextGaussian(rng) * noiseSigmaPerDim;
    const yQ = tx.qCoord + nextGaussian(rng) * noiseSigmaPerDim;

    // O(1) square grid ML quantization along I and Q independently
    const rawCol = Math.round((yI * normDivisor + halfGridMinus1) * 0.5);
    const rawRow = Math.round((halfGridMinus1 - yQ * normDivisor) * 0.5);
    const detCol = rawCol < 0 ? 0 : rawCol > halfGridMinus1 ? halfGridMinus1 : rawCol;
    const detRow = rawRow < 0 ? 0 : rawRow > halfGridMinus1 ? halfGridMinus1 : rawRow;
    const detIdx = detRow * gridSide + detCol;

    const isError = detIdx !== txIdx;
    if (isError) {
      symbolErrorCount++;
      bitErrorCount += popcount(bitIntegers[txIdx] ^ bitIntegers[detIdx]);
    }

    if (
      noisyScatter.length < maxDisplayedScatter &&
      (k % displayStride === 0 || k === numRealizations - 1)
    ) {
      noisyScatter.push({
        symbolPos: k,
        idealIndex: txIdx,
        detectedIndex: detIdx,
        isError,
        iVal: yI,
        qVal: yQ,
        txI: tx.iCoord,
        txQ: tx.qCoord,
      });
    }
  }

  const { ser: theoreticalSer, ber: theoreticalBerApprox } = computeSquareQamTheory(
    orderM,
    snrLinear,
    params.grayCoded
  );
  const { ser: qpskRefSer } = computeSquareQamTheory(4, snrLinear, true);

  // Build Eb/N0 comparison curves across QPSK, 16-QAM, and 64-QAM
  const orders: Array<{ ord: QamOrder; key: 'QPSK' | '16-QAM' | '64-QAM'; label: string }> = [
    { ord: 4, key: 'QPSK', label: 'QPSK (M=4)' },
    { ord: 16, key: '16-QAM', label: '16-QAM' },
    { ord: 64, key: '64-QAM', label: '64-QAM' },
  ];

  const ebN0Curves: QamEbN0Curve[] = orders.map(({ ord, key, label }) => {
    const ordBits = Math.round(Math.log2(ord));
    const points: QamEbN0CurvePoint[] = [];
    for (let ebDb = -8; ebDb <= 26; ebDb += 0.5) {
      const esLin = ordBits * Math.pow(10, ebDb / 10);
      const { ser, ber } = computeSquareQamTheory(ord, esLin, params.grayCoded);
      points.push({ ebN0Db: ebDb, ser, ber });
    }
    return {
      id: `${key}-${params.grayCoded ? 'gray' : 'bin'}`,
      orderM: ord,
      label: params.grayCoded ? label : `${label} (Bin)`,
      isActive: ord === orderM,
      colorKey: key,
      points,
    };
  });

  // When Binary coding is selected, add dashed Gray reference curve for the active order
  if (!params.grayCoded) {
    const refPoints: QamEbN0CurvePoint[] = [];
    for (let ebDb = -8; ebDb <= 26; ebDb += 0.5) {
      const esLin = m * Math.pow(10, ebDb / 10);
      const { ser, ber } = computeSquareQamTheory(orderM, esLin, true);
      refPoints.push({ ebN0Db: ebDb, ser, ber });
    }
    ebN0Curves.push({
      id: `${orderM}-gray-ref`,
      orderM,
      label: `${orderM === 4 ? 'QPSK' : `${orderM}-QAM`} (Gray ref)`,
      isActive: false,
      isDashedRef: true,
      colorKey: 'gray',
      points: refPoints,
    });
  }

  return {
    scheme: params.scheme,
    orderM,
    bitsPerSymbol: m,
    gridSide,
    normFactorLabel,
    normDivisor,
    paddedBits,
    rawBitCount: cleanBits.length,
    symbolRateHz: rs,
    bitRateBps,
    bandwidthHz,
    spectralEfficiency,
    dMin,
    qpskRefDMin,
    paprDb,
    avgEnergy,
    snrDb: params.snrDb,
    ebN0Db,
    numRealizations,
    displayedScatterCount: noisyScatter.length,
    symbolErrorCount,
    bitErrorCount,
    theoreticalSer,
    theoreticalBerApprox,
    qpskRefSer,
    empiricalSer: symbolErrorCount / numRealizations,
    empiricalBer: bitErrorCount / (numRealizations * m),
    decisionAxisCoords,
    constellation,
    qpskRefConstellation,
    groupedSymbols,
    tSec,
    waveI,
    waveQ,
    passbandWave,
    spectrum,
    noisyScatter,
    ebN0Curves,
    noiseSigmaPerDim,
  };
}
