import { ConstellationScheme, IQConstellationParams, getConstellationBitsPerSymbol } from './types';

export type IQPulseShape = 'rc' | 'rrc' | 'rect';

export interface IQModulationParams extends IQConstellationParams {
  pulseShape: IQPulseShape;
  streamSeed: number;
  showPassbandEnvelope: boolean;
  showMappingLines?: boolean;
  bitSequence: string;
}

export const DEFAULT_IQ_BITSTREAM = '000001011010110111101100';

export interface ParsedBitGroup {
  groupIndex: number;
  startBit: number;
  endBit: number;
  rawBits: string;
  mappedBits: string;
  isPadded: boolean;
  point: ConstellationPoint;
}

export interface ConstellationPoint {
  i: number;
  q: number;
  bits: string;
  index: number;
}

export interface ReceivedScatterPoint {
  i: number;
  q: number;
  txIndex: number;
  rxIndex: number;
  isError: boolean;
  txBits: string;
}

export interface SpectrumBin {
  freqHz: number;
  linear: number;
  db: number;
}

export interface IQSimulationResult {
  constellation: ConstellationPoint[];
  bitsPerSymbol: number;
  constellationSize: number;
  bitRateBps: number;
  nyquistBwHz: number;
  passbandBwHz: number;
  spectralEfficiency: number;
  displayedBitStream: string;
  bitGroups: ParsedBitGroup[];
  displayedSymbols: Array<{ index: number; i: number; q: number; bits: string; centerTime: number }>;
  t: Float64Array;
  iWave: Float64Array;
  qWave: Float64Array;
  sClean: Float64Array;
  sNoisy: Float64Array;
  envelope: Float64Array;
  windowDuration: number;
  signalRms: number;
  noiseSigma: number;
  iqNoiseSigma: number;
  empiricalEvmPct: number;
  theoreticalEvmPct: number;
  empiricalSerPct: number;
  empiricalBerPct: number;
  awgnOnlyEvmPct: number;
  awgnOnlySerPct: number;
  awgnOnlyBerPct: number;
  scatterPoints: ReceivedScatterPoint[];
  basebandSpectrum: SpectrumBin[];
  passbandSpectrum: SpectrumBin[];
  basebandMaxFreqHz: number;
  passbandMaxFreqHz: number;
}

export interface ErrorRatePoint {
  snrDb: number;
  ber: number;
  ser: number;
}

export interface SnrErrorCurveData {
  scheme: ConstellationScheme;
  bitsPerSymbol: number;
  phaseOffsetDeg: number;
  theoretical: ErrorRatePoint[];
  simulated: ErrorRatePoint[];
  trialsPerPoint: number;
}

/**
 * Deterministic PRNG (Mulberry32) so waveforms and scatter clouds are reproducible
 * and never flicker when unrelated UI state changes.
 */
function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussianPair(rng: () => number): [number, number] {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const mag = Math.sqrt(-2.0 * Math.log(u1));
  const ang = 2.0 * Math.PI * u2;
  return [mag * Math.cos(ang), mag * Math.sin(ang)];
}

/**
 * Unit-average-energy (Es = 1) Gray-coded constellations.
 */
export function getConstellationPoints(scheme: ConstellationScheme): ConstellationPoint[] {
  if (scheme === 'BPSK') {
    return [
      { index: 0, i: -1, q: 0, bits: '0' },
      { index: 1, i: 1, q: 0, bits: '1' },
    ];
  }

  if (scheme === 'QPSK') {
    const s = Math.SQRT1_2;
    return [
      { index: 0, i: s, q: s, bits: '00' },
      { index: 1, i: -s, q: s, bits: '01' },
      { index: 2, i: -s, q: -s, bits: '11' },
      { index: 3, i: s, q: -s, bits: '10' },
    ];
  }

  if (scheme === '8-PSK') {
    const grayLabels = ['000', '001', '011', '010', '110', '111', '101', '100'];
    return grayLabels.map((bits, idx) => {
      const ang = (idx * Math.PI) / 4;
      return {
        index: idx,
        i: Math.cos(ang),
        q: Math.sin(ang),
        bits,
      };
    });
  }

  // 16-QAM with Gray-coded I & Q axes, normalized by 1/sqrt(10) so E[I^2 + Q^2] = 1.0
  const norm = 1 / Math.sqrt(10);
  const gray2 = ['00', '01', '11', '10'];
  const levels = [-3, -1, 1, 3];
  const pts: ConstellationPoint[] = [];
  let idx = 0;
  for (let qi = 0; qi < 4; qi++) {
    for (let ii = 0; ii < 4; ii++) {
      pts.push({
        index: idx,
        i: levels[ii] * norm,
        q: levels[qi] * norm,
        bits: `${gray2[ii]}${gray2[qi]}`,
      });
      idx++;
    }
  }
  return pts;
}

export function parseBitstreamSymbols(
  bitSequence: string,
  scheme: ConstellationScheme
): ParsedBitGroup[] {
  const cleaned = bitSequence.replace(/[^01]/g, '');
  const safeBits = cleaned.length > 0 ? cleaned : '0';
  const k = getConstellationBitsPerSymbol(scheme);
  const constellation = getConstellationPoints(scheme);
  const byBits = new Map<string, ConstellationPoint>();
  for (const pt of constellation) {
    byBits.set(pt.bits, pt);
  }

  const groups: ParsedBitGroup[] = [];
  let groupIndex = 0;
  for (let pos = 0; pos < safeBits.length; pos += k) {
    const rawBits = safeBits.slice(pos, pos + k);
    const isPadded = rawBits.length < k;
    const mappedBits = isPadded ? rawBits.padEnd(k, '0') : rawBits;
    const point = byBits.get(mappedBits) ?? constellation[0];
    groups.push({
      groupIndex,
      startBit: pos,
      endBit: pos + rawBits.length,
      rawBits,
      mappedBits,
      isPadded,
      point,
    });
    groupIndex++;
  }
  return groups;
}

export function classifyIQPoint(
  iVal: number,
  qVal: number,
  constellation: ConstellationPoint[]
): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let idx = 0; idx < constellation.length; idx++) {
    const di = iVal - constellation[idx].i;
    const dq = qVal - constellation[idx].q;
    const d2 = di * di + dq * dq;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

/**
 * Evaluates normalized pulse-shaping kernel p(tau * Ts) where tau = (t - n*Ts) / Ts.
 */
export function evalPulseShape(tau: number, pulseShape: IQPulseShape, alpha: number): number {
  if (pulseShape === 'rect') {
    return tau >= -0.5 && tau < 0.5 ? 1.0 : 0.0;
  }

  const absTau = Math.abs(tau);
  if (absTau > 4.2) return 0.0;

  if (pulseShape === 'rc') {
    if (absTau < 1e-6) return 1.0;
    const a2t = 2 * alpha * tau;
    const denom = 1 - a2t * a2t;
    const sincVal = Math.sin(Math.PI * tau) / (Math.PI * tau);
    if (Math.abs(denom) < 1e-5 && alpha > 1e-4) {
      return (Math.PI / 4) * (Math.sin(Math.PI / (2 * alpha)) / (Math.PI / (2 * alpha)));
    }
    return sincVal * (Math.cos(Math.PI * alpha * tau) / denom);
  }

  // Root-Raised Cosine (RRC), peak-normalized so p(0) = 1.0
  const normAtZero = 1 - alpha + (4 * alpha) / Math.PI;
  if (absTau < 1e-6) return 1.0;

  if (alpha > 1e-4 && Math.abs(4 * alpha * absTau - 1) < 1e-5) {
    const term =
      (alpha / Math.SQRT2) *
      ((1 + 2 / Math.PI) * Math.sin(Math.PI / (4 * alpha)) +
        (1 - 2 / Math.PI) * Math.cos(Math.PI / (4 * alpha)));
    return term / normAtZero;
  }

  const num =
    Math.sin(Math.PI * tau * (1 - alpha)) + 4 * alpha * tau * Math.cos(Math.PI * tau * (1 + alpha));
  const den = Math.PI * tau * (1 - Math.pow(4 * alpha * tau, 2));
  return num / den / normAtZero;
}

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT.
 */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(ang);
    const wStepIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

export function runIQSimulation(
  params: IQModulationParams,
  animTimeSec = 0
): IQSimulationResult {
  const constellation = getConstellationPoints(params.scheme);
  const bitsPerSymbol = getConstellationBitsPerSymbol(params.scheme);
  const constellationSize = constellation.length;
  const Rs = Math.max(0.5, params.symbolRateHz);
  const Ts = 1 / Rs;
  const fc = params.carrierFreqHz;
  const alpha = params.pulseShape === 'rect' ? 0 : params.rollOffAlpha;
  const snrDb = params.awgnEbN0Db;

  const bitRateBps = bitsPerSymbol * Rs;
  const nyquistBwHz = Rs;
  const passbandBwHz = params.pulseShape === 'rect' ? Rs * 2 : Rs * (1 + alpha);
  const spectralEfficiency = bitsPerSymbol / (1 + (params.pulseShape === 'rect' ? 1.0 : alpha));

  // Parse user-editable bitstream into modulation symbol groups
  const bitGroups = parseBitstreamSymbols(params.bitSequence, params.scheme);
  const streamLen = 256;
  const symStreamIndices = new Int32Array(streamLen);
  for (let i = 0; i < streamLen; i++) {
    symStreamIndices[i] = bitGroups[i % bitGroups.length].point.index;
  }

  // Smooth scrolling index offset during live playback
  const totalSymShift = animTimeSec * Rs;
  const symIntegerShift = Math.floor(totalSymShift);
  const symFracShift = totalSymShift - symIntegerShift;

  const getSymAt = (k: number): ConstellationPoint => {
    const idx = ((k + symIntegerShift) % streamLen + streamLen) % streamLen;
    return constellation[symStreamIndices[idx]];
  };

  // Display window: 6 symbol periods cleanly centered
  const numDisplaySymbols = 6;
  const windowDuration = numDisplaySymbols * Ts;
  const numSamples = Math.min(2200, Math.max(960, Math.ceil(windowDuration * fc * 14)));

  const t = new Float64Array(numSamples);
  const iWave = new Float64Array(numSamples);
  const qWave = new Float64Array(numSamples);
  const sClean = new Float64Array(numSamples);
  const sNoisy = new Float64Array(numSamples);
  const envelope = new Float64Array(numSamples);

  const padSym = 5;
  for (let n = 0; n < numSamples; n++) {
    const ti = (n / (numSamples - 1)) * windowDuration;
    t[n] = ti;
    const symTime = ti / Ts + symFracShift;

    let iVal = 0;
    let qVal = 0;
    const kStart = Math.floor(symTime) - padSym;
    const kEnd = Math.ceil(symTime) + padSym;
    for (let k = kStart; k <= kEnd; k++) {
      const pVal = evalPulseShape(symTime - (k + 0.5), params.pulseShape, alpha);
      if (pVal !== 0) {
        const pt = getSymAt(k);
        iVal += pt.i * pVal;
        qVal += pt.q * pVal;
      }
    }

    iWave[n] = iVal;
    qWave[n] = qVal;
    envelope[n] = Math.hypot(iVal, qVal);

    const carrierPhase = 2 * Math.PI * fc * (ti + animTimeSec);
    sClean[n] = iVal * Math.cos(carrierPhase) - qVal * Math.sin(carrierPhase);
  }

  // Exact power-to-amplitude AWGN scaling on passband s(t):
  // noiseSigma = signalRms * 10^(-SNR_dB / 20)
  let sumSq = 0;
  for (let n = 0; n < numSamples; n++) {
    sumSq += sClean[n] * sClean[n];
  }
  const signalRms = Math.sqrt(sumSq / numSamples);
  const noiseSigma = signalRms * Math.pow(10, -snrDb / 20);

  const timeNoiseRng = createSeededRng(params.streamSeed * 104729 + 17);
  for (let n = 0; n < numSamples; n += 2) {
    const [z1, z2] = nextGaussianPair(timeNoiseRng);
    sNoisy[n] = sClean[n] + noiseSigma * z1;
    if (n + 1 < numSamples) {
      sNoisy[n + 1] = sClean[n + 1] + noiseSigma * z2;
    }
  }

  const displayedSymbols = Array.from({ length: numDisplaySymbols }, (_, k) => {
    const pt = getSymAt(k);
    return {
      index: k,
      i: pt.i,
      q: pt.q,
      bits: pt.bits,
      centerTime: ((k + 0.5 - symFracShift) * Ts + windowDuration) % windowDuration,
    };
  });
  const displayedBitStream = Array.from({ length: numDisplaySymbols }, (_, k) => getSymAt(k).bits).join(' ');

  // 2D Complex Constellation Scatter Cloud (140 received symbols)
  // Unit-energy constellation has iqRms = 1.0, so 2D vector noise RMS = 1.0 * 10^(-SNR_dB/20)
  // Split equally across orthogonal I & Q components => per-axis sigma = iqNoiseSigma / sqrt(2)
  const iqRms = 1.0;
  const iqNoiseSigma = iqRms * Math.pow(10, -snrDb / 20);
  const perAxisSigma = iqNoiseSigma * Math.SQRT1_2;
  const phiRad = (params.phaseOffsetDeg * Math.PI) / 180;
  const cosP = Math.cos(phiRad);
  const sinP = Math.sin(phiRad);

  const scatterCount = 144;
  const scatterPoints: ReceivedScatterPoint[] = [];
  const scatterRng = createSeededRng(params.streamSeed * 32452843 + 911);
  let errSumSq = 0;
  let awgnErrSumSq = 0;
  let symErrors = 0;
  let awgnOnlySymErrors = 0;
  let bitErrors = 0;
  let awgnOnlyBitErrors = 0;

  for (let k = 0; k < scatterCount; k++) {
    const txPt = constellation[symStreamIndices[k % streamLen]];
    const [zI, zQ] = nextGaussianPair(scatterRng);
    const noiseI = perAxisSigma * zI;
    const noiseQ = perAxisSigma * zQ;

    const rotI = txPt.i * cosP - txPt.q * sinP;
    const rotQ = txPt.i * sinP + txPt.q * cosP;
    const rxI = rotI + noiseI;
    const rxQ = rotQ + noiseQ;

    const rxIndex = classifyIQPoint(rxI, rxQ, constellation);
    const isError = rxIndex !== txPt.index;
    if (isError) {
      symErrors++;
      bitErrors += hammingDistance(txPt.bits, constellation[rxIndex].bits);
    }

    const awgnOnlyRxIndex = classifyIQPoint(txPt.i + noiseI, txPt.q + noiseQ, constellation);
    if (awgnOnlyRxIndex !== txPt.index) {
      awgnOnlySymErrors++;
      awgnOnlyBitErrors += hammingDistance(txPt.bits, constellation[awgnOnlyRxIndex].bits);
    }

    const ei = rxI - txPt.i;
    const eq = rxQ - txPt.q;
    errSumSq += ei * ei + eq * eq;
    awgnErrSumSq += noiseI * noiseI + noiseQ * noiseQ;

    scatterPoints.push({
      i: rxI,
      q: rxQ,
      txIndex: txPt.index,
      rxIndex,
      isError,
      txBits: txPt.bits,
    });
  }

  const totalScatterBits = scatterCount * bitsPerSymbol;
  const empiricalEvmPct = 100 * Math.sqrt(errSumSq / scatterCount);
  const theoreticalEvmPct = 100 * Math.pow(10, -snrDb / 20);
  const empiricalSerPct = (symErrors / scatterCount) * 100;
  const empiricalBerPct = (bitErrors / totalScatterBits) * 100;
  const awgnOnlyEvmPct = 100 * Math.sqrt(awgnErrSumSq / scatterCount);
  const awgnOnlySerPct = (awgnOnlySymErrors / scatterCount) * 100;
  const awgnOnlyBerPct = (awgnOnlyBitErrors / totalScatterBits) * 100;

  // High-resolution 2048-point FFT for Baseband & Passband Spectra
  const nFft = 2048;
  const fsFft = 256; // Hz (Nyquist = 128 Hz, Δf = 0.125 Hz)
  const bbRe = new Float64Array(nFft);
  const bbIm = new Float64Array(nFft);
  const pbRe = new Float64Array(nFft);
  const pbIm = new Float64Array(nFft);
  const sFftClean = new Float64Array(nFft);
  const hannWin = new Float64Array(nFft);

  for (let n = 0; n < nFft; n++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (nFft - 1)));
    hannWin[n] = w;
    const tn = n / fsFft;
    const symTime = tn / Ts;
    let iVal = 0;
    let qVal = 0;
    const kStart = Math.floor(symTime) - 4;
    const kEnd = Math.ceil(symTime) + 4;
    for (let k = kStart; k <= kEnd; k++) {
      const pVal = evalPulseShape(symTime - (k + 0.5), params.pulseShape, alpha);
      if (pVal !== 0) {
        const pt = constellation[symStreamIndices[((k % streamLen) + streamLen) % streamLen]];
        iVal += pt.i * pVal;
        qVal += pt.q * pVal;
      }
    }
    bbRe[n] = iVal * w;
    bbIm[n] = qVal * w;
    const phase = 2 * Math.PI * fc * tn;
    sFftClean[n] = iVal * Math.cos(phase) - qVal * Math.sin(phase);
  }

  // Exact passband AWGN scaling on FFT signal
  let fftSumSq = 0;
  for (let n = 0; n < nFft; n++) fftSumSq += sFftClean[n] * sFftClean[n];
  const fftSigRms = Math.sqrt(fftSumSq / nFft);
  const fftNoiseSigma = fftSigRms * Math.pow(10, -snrDb / 20);
  const fftNoiseRng = createSeededRng(params.streamSeed * 49979687 + 53);
  for (let n = 0; n < nFft; n += 2) {
    const [z1, z2] = nextGaussianPair(fftNoiseRng);
    pbRe[n] = (sFftClean[n] + fftNoiseSigma * z1) * hannWin[n];
    if (n + 1 < nFft) {
      pbRe[n + 1] = (sFftClean[n + 1] + fftNoiseSigma * z2) * hannWin[n + 1];
    }
  }

  fftRadix2(bbRe, bbIm);
  fftRadix2(pbRe, pbIm);

  const df = fsFft / nFft; // 0.125 Hz
  const basebandMaxFreqHz = Math.max(18, Math.ceil(Rs * 2.2));
  const maxBbBin = Math.min(nFft / 2 - 1, Math.ceil(basebandMaxFreqHz / df));

  let bbPeak = 1e-9;
  const rawBb: Array<{ freqHz: number; mag: number }> = [];
  for (let b = -maxBbBin; b <= maxBbBin; b++) {
    const binIdx = (b + nFft) % nFft;
    const mag = Math.hypot(bbRe[binIdx], bbIm[binIdx]);
    if (mag > bbPeak) bbPeak = mag;
    rawBb.push({ freqHz: b * df, mag });
  }
  const basebandSpectrum: SpectrumBin[] = rawBb.map((item) => {
    const lin = item.mag / bbPeak;
    return {
      freqHz: item.freqHz,
      linear: lin,
      db: Math.max(-50, 20 * Math.log10(Math.max(1e-4, lin))),
    };
  });

  const passbandMaxFreqHz = Math.max(56, fc + Rs * 2.5);
  const maxPbBin = Math.min(nFft / 2 - 1, Math.ceil(passbandMaxFreqHz / df));

  // Normalize passband spectrum to clean signal peak so noise floor rises realistically at low SNR
  let pbPeak = 1e-9;
  const rawPb: Array<{ freqHz: number; mag: number }> = [];
  for (let b = 0; b <= maxPbBin; b++) {
    const mag = Math.hypot(pbRe[b], pbIm[b]);
    if (mag > pbPeak) pbPeak = mag;
    rawPb.push({ freqHz: b * df, mag });
  }
  const passbandSpectrum: SpectrumBin[] = rawPb.map((item) => {
    const lin = item.mag / pbPeak;
    return {
      freqHz: item.freqHz,
      linear: lin,
      db: Math.max(-50, 20 * Math.log10(Math.max(1e-4, lin))),
    };
  });

  return {
    constellation,
    bitsPerSymbol,
    constellationSize,
    bitRateBps,
    nyquistBwHz,
    passbandBwHz,
    spectralEfficiency,
    displayedBitStream,
    bitGroups,
    displayedSymbols,
    t,
    iWave,
    qWave,
    sClean,
    sNoisy,
    envelope,
    windowDuration,
    signalRms,
    noiseSigma,
    iqNoiseSigma,
    empiricalEvmPct,
    theoreticalEvmPct,
    empiricalSerPct,
    empiricalBerPct,
    awgnOnlyEvmPct,
    awgnOnlySerPct,
    awgnOnlyBerPct,
    scatterPoints,
    basebandSpectrum,
    passbandSpectrum,
    basebandMaxFreqHz,
    passbandMaxFreqHz,
  };
}

/**
 * Counts differing bits between two equal-length binary label strings.
 */
function hammingDistance(a: string, b: string): number {
  let d = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) d++;
  }
  return d;
}

/**
 * High-precision complementary error function erfc(x) for x >= 0.
 * Uses the confluent Taylor series for moderate x and Laplace's continued
 * fraction (modified Lentz) for large x so tails remain accurate down to ~1e-15.
 */
function erfcExact(x: number): number {
  if (x < 0) return 2 - erfcExact(-x);
  if (x === 0) return 1;

  if (x < 2.2) {
    const x2 = x * x;
    let term = x;
    let sum = x;
    for (let n = 1; n <= 40; n++) {
      term *= (2 * x2) / (2 * n + 1);
      sum += term;
      if (Math.abs(term) <= 1e-15 * Math.abs(sum)) break;
    }
    const erfVal = (2 / Math.sqrt(Math.PI)) * Math.exp(-x2) * sum;
    return Math.max(0, 1 - erfVal);
  }

  // Modified Lentz algorithm for erfc(x) = exp(-x^2)/sqrt(pi) * [1/(x + 0.5/(x + 1/(x + 1.5/...)))]
  const tiny = 1e-30;
  let f = x;
  let c = f;
  let d = 0;
  for (let n = 1; n <= 60; n++) {
    const a = n * 0.5;
    d = x + a * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = x + a / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-13) break;
  }
  return Math.exp(-x * x) / (Math.sqrt(Math.PI) * f);
}

/**
 * Gaussian Q-function Q(x) = 0.5 * erfc(x / sqrt(2)).
 */
function qFunc(x: number): number {
  return 0.5 * erfcExact(x * Math.SQRT1_2);
}

/**
 * Craig's exact formula for the probability that AWGN pushes a unit-energy
 * carrier phase beyond angle alpha (in radians, 0 < alpha < pi) on one side:
 *   T(alpha) = P(phi in [alpha, pi]) = (1 / 2pi) * integral_0^(pi - alpha) exp(-gamma_s * sin^2(alpha) / sin^2(theta)) d(theta)
 */
function craigPhaseTail(gammaS: number, alphaRad: number): number {
  const upper = Math.PI - alphaRad;
  const steps = 96;
  const dTheta = upper / steps;
  const s2 = Math.sin(alphaRad) * Math.sin(alphaRad);
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const theta = (i + 0.5) * dTheta;
    const st = Math.sin(theta);
    const exponent = -(gammaS * s2) / (st * st);
    if (exponent > -700) {
      sum += Math.exp(exponent);
    }
  }
  return (sum * dTheta) / (2 * Math.PI);
}

/**
 * Exact theoretical AWGN BER and SER for unit-average-energy (Es = 1)
 * constellations parameterized by Channel SNR (Es/N0) in dB:
 *   sigma_iq = 10^(-SNR_dB / 20), per-axis sigma = sigma_iq / sqrt(2).
 */
export function computeTheoreticalErrorRates(
  scheme: ConstellationScheme,
  snrDb: number
): { ber: number; ser: number } {
  const gammaS = Math.pow(10, snrDb / 10);

  if (scheme === 'BPSK') {
    const pb = qFunc(Math.sqrt(2 * gammaS));
    return { ber: pb, ser: pb };
  }

  if (scheme === 'QPSK') {
    const p = qFunc(Math.sqrt(gammaS));
    const ser = 2 * p - p * p;
    return { ber: p, ser };
  }

  if (scheme === '8-PSK') {
    const t1 = craigPhaseTail(gammaS, Math.PI / 8);
    const t3 = craigPhaseTail(gammaS, (3 * Math.PI) / 8);
    const ser = Math.min(1, 2 * t1);
    // Exact Gray-coded 8-PSK bit error probability across all 8 angular sectors
    const ber = Math.min(0.5, (2 / 3) * (t1 + t3));
    return { ber, ser };
  }

  // 16-QAM (Es = 1, levels ±1/sqrt(10), ±3/sqrt(10), Gray-coded I & Q)
  const k = Math.sqrt(gammaS / 5);
  const q1 = qFunc(k);
  const q3 = qFunc(3 * k);
  const q5 = qFunc(5 * k);
  const pPam4 = 1.5 * q1;
  const ser = Math.min(1, 1 - (1 - pPam4) * (1 - pPam4));
  const ber = Math.min(0.5, Math.max(0, 0.25 * (3 * q1 + 2 * q3 - q5)));
  return { ber, ser };
}

/**
 * Generates smooth theoretical curves (0.5 dB step) and deterministic AWGN-scaled
 * simulated BER/SER curves (2 dB step) across Channel SNR ∈ [-4, 30] dB.
 * Driven strictly by the module's AWGN scaling: 10^(-SNR_dB / 20).
 */
export function computeSnrErrorCurves(
  scheme: ConstellationScheme,
  streamSeed: number,
  phaseOffsetDeg = 0,
  trialsPerPoint = 2000
): SnrErrorCurveData {
  const constellation = getConstellationPoints(scheme);
  const bitsPerSymbol = getConstellationBitsPerSymbol(scheme);
  const m = constellation.length;

  // Precompute Hamming distance lookup table between all pairs of constellation symbols
  const hamming = new Uint8Array(m * m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      hamming[i * m + j] = hammingDistance(constellation[i].bits, constellation[j].bits);
    }
  }

  // Smooth theoretical curves across [-4, 30] dB
  const theoretical: ErrorRatePoint[] = [];
  for (let snrDb = -4; snrDb <= 30.001; snrDb += 0.5) {
    const roundedSnr = Math.round(snrDb * 10) / 10;
    const { ber, ser } = computeTheoreticalErrorRates(scheme, roundedSnr);
    theoretical.push({ snrDb: roundedSnr, ber, ser });
  }

  // Deterministic AWGN-scaled Monte Carlo simulation across [-4, 30] dB (2 dB steps)
  const phiRad = (phaseOffsetDeg * Math.PI) / 180;
  const cosP = Math.cos(phiRad);
  const sinP = Math.sin(phiRad);

  // Pre-generate unit Gaussian noise pairs once per seed so the simulated curve is
  // smooth across SNR steps (common random numbers variance reduction).
  const rng = createSeededRng(streamSeed * 73856093 + m * 19349663 + 421);
  const txIndices = new Uint8Array(trialsPerPoint);
  const zI = new Float64Array(trialsPerPoint);
  const zQ = new Float64Array(trialsPerPoint);
  for (let k = 0; k < trialsPerPoint; k++) {
    txIndices[k] = k % m;
    const [g1, g2] = nextGaussianPair(rng);
    zI[k] = g1;
    zQ[k] = g2;
  }

  // Fast closed-form classifiers matching classifyIQPoint exactly for unit-energy constellations
  const qamThr = 2 / Math.sqrt(10);
  const simulated: ErrorRatePoint[] = [];
  const totalBits = trialsPerPoint * bitsPerSymbol;

  for (let snrDb = -4; snrDb <= 30; snrDb += 2) {
    const iqNoiseSigma = Math.pow(10, -snrDb / 20);
    const perAxisSigma = iqNoiseSigma * Math.SQRT1_2;
    let symErrors = 0;
    let bitErrors = 0;

    for (let k = 0; k < trialsPerPoint; k++) {
      const txIdx = txIndices[k];
      const txPt = constellation[txIdx];
      const rotI = txPt.i * cosP - txPt.q * sinP;
      const rotQ = txPt.i * sinP + txPt.q * cosP;
      const rxI = rotI + perAxisSigma * zI[k];
      const rxQ = rotQ + perAxisSigma * zQ[k];

      let rxIdx: number;
      if (scheme === 'BPSK') {
        rxIdx = rxI >= 0 ? 1 : 0;
      } else if (scheme === 'QPSK') {
        if (rxI >= 0) {
          rxIdx = rxQ >= 0 ? 0 : 3;
        } else {
          rxIdx = rxQ >= 0 ? 1 : 2;
        }
      } else if (scheme === '8-PSK') {
        let ang = Math.atan2(rxQ, rxI);
        if (ang < 0) ang += 2 * Math.PI;
        rxIdx = Math.floor((ang + Math.PI / 8) / (Math.PI / 4)) % 8;
      } else {
        const ii = rxI < -qamThr ? 0 : rxI < 0 ? 1 : rxI < qamThr ? 2 : 3;
        const qi = rxQ < -qamThr ? 0 : rxQ < 0 ? 1 : rxQ < qamThr ? 2 : 3;
        rxIdx = qi * 4 + ii;
      }

      if (rxIdx !== txIdx) {
        symErrors++;
        bitErrors += hamming[txIdx * m + rxIdx];
      }
    }

    simulated.push({
      snrDb,
      ber: bitErrors / totalBits,
      ser: symErrors / trialsPerPoint,
    });
  }

  return {
    scheme,
    bitsPerSymbol,
    phaseOffsetDeg,
    theoretical,
    simulated,
    trialsPerPoint,
  };
}
