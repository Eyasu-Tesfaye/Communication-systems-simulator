/**
 * Shared TypeScript contracts, default parameter presets, and analytical
 * telemetry helpers for Module 3: Digital Modulation and Signal Conversion (3.1–3.6).
 */

export interface DigitalLabProps {
  onNavigateHome: () => void;
  onNavigateModule: (path: string) => void;
}

// ============================================================================
// 3.1 Sampling & Aliasing Lab
// ============================================================================
export type SamplingMode = 'ideal' | 'natural' | 'flat-top';
export type TestSignalType = 'sine' | 'multitone' | 'sinc-bandlimited';

export interface SamplingLabParams {
  signalType: TestSignalType;
  signalFreqHz: number; // f0 or bandwidth W (Hz)
  samplingRateHz: number; // fs (Hz)
  samplingMode: SamplingMode;
  dutyCyclePct: number; // Aperture pulse width tau / Ts (%) for natural & flat-top
  antiAliasingLpfEnabled: boolean;
  antiAliasingCutoffHz: number;
  showSpectralReplicas: boolean;
}

export const DEFAULT_SAMPLING_PARAMS: SamplingLabParams = {
  signalType: 'sine',
  signalFreqHz: 5.0,
  samplingRateHz: 14.0,
  samplingMode: 'ideal',
  dutyCyclePct: 30,
  antiAliasingLpfEnabled: false,
  antiAliasingCutoffHz: 6.0,
  showSpectralReplicas: true,
};

// ============================================================================
// 3.2 Analog Pulse Modulation Lab
// ============================================================================
export type PulseMessageShape = 'sine' | 'twotone' | 'triangle' | 'square';
export type PamPulseMode = 'narrow' | 'flat-top';
export type PamPolarityMode = 'bipolar' | 'unipolar';
export type PwmEdgeMode = 'trailing' | 'leading' | 'centered';

export interface AnalogPulseParams {
  messageShape: PulseMessageShape;
  messageFreqHz: number;
  messageAmpV: number;
  modulationSensitivity: number; // modulation index / depth μ (0.10 – 1.40)
  pulseRateHz: number; // fs = 1 / Tsamp (Hz)
  nominalPulseAmpV: number; // Constant amplitude A for PWM/PPM and reference scale for PAM (V)
  nominalDutyPct: number; // Nominal PWM duty τ0 / Ts (%)
  timingOffsetPct: number; // Frame timing / position offset φ0 (% of Ts)
  pamPulseMode: PamPulseMode;
  pamPolarity: PamPolarityMode;
  pwmEdgeMode: PwmEdgeMode;
  syncSampleClockOverlay: boolean;
  showPamEnvelope: boolean;
}

export const DEFAULT_ANALOG_PULSE_PARAMS: AnalogPulseParams = {
  messageShape: 'sine',
  messageFreqHz: 1.5,
  messageAmpV: 1.0,
  modulationSensitivity: 0.8,
  pulseRateHz: 12,
  nominalPulseAmpV: 1.2,
  nominalDutyPct: 45,
  timingOffsetPct: 0,
  pamPulseMode: 'flat-top',
  pamPolarity: 'bipolar',
  pwmEdgeMode: 'trailing',
  syncSampleClockOverlay: true,
  showPamEnvelope: true,
};

// ============================================================================
// 3.3 Quantization & PCM Lab
// ============================================================================
export type QuantizerLaw = 'uniform' | 'mu-law' | 'a-law';
export type QuantizerTreadMode = 'mid-rise' | 'mid-tread';

export interface QuantizationPcmParams {
  bitDepthNq: number; // n_q in bits (2..8)
  inputRangeV: number; // ±V_max
  signalAmpV: number;
  signalFreqHz: number;
  quantizerLaw: QuantizerLaw;
  treadMode: QuantizerTreadMode;
  compandingParam: number; // mu = 255 or A = 87.6
  sampleRateHz: number; // f_s
}

export const DEFAULT_QUANTIZATION_PCM_PARAMS: QuantizationPcmParams = {
  bitDepthNq: 3,
  inputRangeV: 2.0,
  signalAmpV: 1.8,
  signalFreqHz: 2.0,
  quantizerLaw: 'uniform',
  treadMode: 'mid-tread',
  compandingParam: 255,
  sampleRateHz: 20,
};

// ============================================================================
// 3.4 Baseband Line Coding & Pulse Shaping Lab
// ============================================================================
export type PulseShapeType = 'rectangular' | 'raised-cosine' | 'sinc';

export type LineCodeFormat =
  | 'unipolar-nrz'
  | 'polar-nrz'
  | 'unipolar-rz'
  | 'bipolar-ami'
  | 'manchester';

export interface LineCodingParams {
  bitSequence: string; // Binary string e.g. '10110010'
  bitRateBps: number;
  amplitudeV: number;
  pulseShape: PulseShapeType;
  rollOffAlpha: number; // Raised-cosine roll-off alpha (0..1)
  highlightedCodes: Record<LineCodeFormat, boolean>;
}

export const DEFAULT_LINE_CODING_PARAMS: LineCodingParams = {
  bitSequence: '10110010',
  bitRateBps: 1000,
  amplitudeV: 1.0,
  pulseShape: 'rectangular',
  rollOffAlpha: 0.35,
  highlightedCodes: {
    'unipolar-nrz': true,
    'polar-nrz': true,
    'unipolar-rz': true,
    'bipolar-ami': true,
    'manchester': true,
  },
};

// ============================================================================
// 3.5 I/Q Upconversion & Constellation Lab
// ============================================================================
export type ConstellationScheme = 'BPSK' | 'QPSK' | '8-PSK' | '16-QAM';

export interface IQConstellationParams {
  scheme: ConstellationScheme;
  carrierFreqHz: number; // f_c (normalized / scaled for lab plot)
  symbolRateHz: number; // R_s
  awgnEbN0Db: number; // E_b/N_0 in dB
  rollOffAlpha: number; // Excess bandwidth factor alpha
  phaseOffsetDeg: number;
  showDecisionBoundaries: boolean;
}

export const DEFAULT_IQ_CONSTELLATION_PARAMS: IQConstellationParams = {
  scheme: 'QPSK',
  carrierFreqHz: 24,
  symbolRateHz: 4,
  awgnEbN0Db: 14,
  rollOffAlpha: 0.35,
  phaseOffsetDeg: 0,
  showDecisionBoundaries: true,
};

// ============================================================================
// 3.6 Binary Passband Lab
// ============================================================================
export type DetectionArchitecture = 'coherent' | 'noncoherent';

export interface BinaryPassbandParams {
  bitSequence: string;
  carrierFreqHz: number;
  bitRateBps: number;
  bfskToneSpacingHz: number; // Δf
  ebN0Db: number; // SNR / Eb/N0 in dB
  detectionMode: DetectionArchitecture;
  showNoiseOverlay: boolean;
}

export const DEFAULT_BINARY_PASSBAND_PARAMS: BinaryPassbandParams = {
  bitSequence: '10110100',
  carrierFreqHz: 16,
  bitRateBps: 2,
  bfskToneSpacingHz: 4,
  ebN0Db: 10,
  detectionMode: 'coherent',
  showNoiseOverlay: true,
};

// ============================================================================
// 3.7 M-ASK, M-FSK & M-PSK Lab
// ============================================================================
export type MaryScheme = 'M-ASK' | 'M-FSK' | 'M-PSK';
export type MaryOrder = 2 | 4 | 8 | 16;

export interface MaryPassbandParams {
  scheme: MaryScheme;
  orderM: MaryOrder;
  symbolRateHz: number; // R_s (baud)
  carrierFreqHz: number; // f_c (Hz)
  fskToneHalfStepHz: number; // Δf (tone spacing = 2*Δf)
  rollOffAlpha: number; // Raised-cosine roll-off α (0..1)
  bitSequence: string;
  snrDb: number; // E_s/N_0 or E_b/N_0 in dB
  pskPhaseOffsetDeg: number; // θ_0 in degrees
  noiseSeed: number;
}

export const DEFAULT_MARY_PASSBAND_PARAMS: MaryPassbandParams = {
  scheme: 'M-PSK',
  orderM: 8,
  symbolRateHz: 2,
  carrierFreqHz: 12,
  fskToneHalfStepHz: 1.5,
  rollOffAlpha: 0.35,
  bitSequence: '101100111000',
  snrDb: 14,
  pskPhaseOffsetDeg: 0,
  noiseSeed: 1,
};

// ============================================================================
// 3.8 QPSK & M-QAM Lab
// ============================================================================
export type QpskQamScheme = 'QPSK' | 'M-QAM';
export type QamOrder = 4 | 16 | 64;

export interface QpskQamParams {
  scheme: QpskQamScheme;
  qamOrder: QamOrder; // 16 or 64 when M-QAM; 4 when QPSK
  grayCoded: boolean;
  symbolRateHz: number; // R_s (baud)
  carrierFreqHz: number; // f_c (Hz)
  rollOffAlpha: number; // Raised-cosine roll-off α (0..1)
  bitSequence: string;
  snrDb: number; // SNR / E_s/N_0 (dB)
  equalEsComparison: boolean;
  noiseSeed: number;
}

export const DEFAULT_QPSK_QAM_PARAMS: QpskQamParams = {
  scheme: 'M-QAM',
  qamOrder: 16,
  grayCoded: true,
  symbolRateHz: 2,
  carrierFreqHz: 12,
  rollOffAlpha: 0.35,
  bitSequence: '1011001011100101',
  snrDb: 16,
  equalEsComparison: true,
  noiseSeed: 1,
};

// ============================================================================
// Lightweight Analytical Helpers for Readouts
// ============================================================================
export function sanitizeBitString(raw: string, fallback = '10110010', maxLen = 16): string {
  const cleaned = raw.replace(/[^01]/g, '').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function generatePrbsString(length = 10): string {
  // Deterministic LFSR-style pseudo-random bit helper seeded cleanly
  let lfsr = 0b101101;
  let out = '';
  for (let i = 0; i < length; i++) {
    const bit = ((lfsr >> 5) ^ (lfsr >> 2)) & 1;
    out += String(lfsr & 1);
    lfsr = ((lfsr << 1) | bit) & 0x3f;
  }
  return out;
}

export function getConstellationBitsPerSymbol(scheme: ConstellationScheme): number {
  switch (scheme) {
    case 'BPSK':
      return 1;
    case 'QPSK':
      return 2;
    case '8-PSK':
      return 3;
    case '16-QAM':
      return 4;
  }
}

export function erfcApprox(x: number): number {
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
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

export function qFunction(x: number): number {
  return 0.5 * erfcApprox(x / Math.SQRT2);
}
