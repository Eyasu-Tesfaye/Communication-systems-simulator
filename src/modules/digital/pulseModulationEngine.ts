import { AnalogPulseParams, PulseMessageShape } from './types';

/**
 * Pure TypeScript Signal Generation & Telemetry Engine for Module 3.2:
 * Analog Pulse Modulation (PAM, PWM, PPM).
 */

export interface PulseSlotTelemetry {
  index: number;
  sampleTimeSec: number; // n * Ts
  frameStartSec: number; // n * Ts + offset
  frameEndSec: number;
  messageValueV: number; // x[n] = m(n * Ts)
  modulationDrive: number; // μ * m(n * Ts)
  // PAM
  pamAmplitudeV: number;
  pamStartSec: number;
  pamEndSec: number;
  pamClipped: boolean;
  // PWM
  pwmDutyCycle: number; // clamped [0, 1]
  pwmRawDutyCycle: number; // unclamped
  pwmStartSec: number;
  pwmEndSec: number;
  pwmNominalStartSec: number;
  pwmNominalEndSec: number;
  pwmSaturatedHigh: boolean;
  pwmSaturatedLow: boolean;
  // PPM
  ppmStartSec: number;
  ppmEndSec: number;
  ppmNominalCenterSec: number;
  ppmActualCenterSec: number;
  ppmShiftMs: number;
  ppmSaturated: boolean;
}

export interface PulseModulationResult {
  windowStartSec: number;
  windowDurationSec: number;
  tsampSec: number;
  tsampMs: number;
  samplesPerCycle: number;
  slots: PulseSlotTelemetry[];
  pamMinAmpV: number;
  pamMaxAmpV: number;
  pamClipCount: number;
  pwmMinDutyPct: number;
  pwmMaxDutyPct: number;
  pwmSaturatedHighCount: number;
  pwmSaturatedLowCount: number;
  ppmMaxShiftMs: number;
  ppmSaturatedCount: number;
  isAnyOverModulated: boolean;
}

/**
 * Evaluate continuous baseband modulating message m(t) at time t (seconds).
 */
export function evaluatePulseMessage(
  shape: PulseMessageShape,
  ampV: number,
  freqHz: number,
  tSec: number
): number {
  const omega = 2 * Math.PI * freqHz * tSec;
  switch (shape) {
    case 'sine':
      return ampV * Math.sin(omega);
    case 'twotone':
      // Composite 2-tone signal normalized so peak stays near ampV
      return ampV * (0.65 * Math.sin(omega) + 0.35 * Math.sin(2 * omega));
    case 'triangle': {
      const phase = ((freqHz * tSec) % 1 + 1) % 1;
      // Odd-symmetric triangle starting at 0, +1 at 0.25, -1 at 0.75
      if (phase < 0.25) return ampV * (4 * phase);
      if (phase < 0.75) return ampV * (2 - 4 * phase);
      return ampV * (4 * phase - 4);
    }
    case 'square': {
      const s = Math.sin(omega);
      return s >= 0 ? ampV : -ampV;
    }
    default:
      return ampV * Math.sin(omega);
  }
}

/**
 * Compute continuous PAM envelope value at time t for visual envelope tracking.
 */
export function evaluatePamEnvelope(params: AnalogPulseParams, tSec: number): number {
  const m = evaluatePulseMessage(params.messageShape, params.messageAmpV, params.messageFreqHz, tSec);
  const drive = params.modulationSensitivity * m;
  if (params.pamPolarity === 'unipolar') {
    return params.nominalPulseAmpV * (1 + drive);
  }
  return params.nominalPulseAmpV * drive;
}

/**
 * Compute synchronized PAM, PWM, and PPM pulse trains over [windowStartSec, windowStartSec + windowDurationSec].
 */
export function computePulseModulationWindow(
  params: AnalogPulseParams,
  windowStartSec: number,
  windowDurationSec: number = 1.0
): PulseModulationResult {
  const fs = Math.max(1, params.pulseRateHz);
  const tsampSec = 1 / fs;
  const tsampMs = tsampSec * 1000;
  const samplesPerCycle = fs / Math.max(0.1, params.messageFreqHz);

  const offsetFrac = params.timingOffsetPct / 100;
  const offsetSec = offsetFrac * tsampSec;

  const nominalDuty = Math.max(0.05, Math.min(0.95, params.nominalDutyPct / 100));
  const pamWidthFrac =
    params.pamPulseMode === 'narrow' ? 0.13 : Math.min(0.86, Math.max(0.45, nominalDuty));
  const pamWidthSec = pamWidthFrac * tsampSec;

  const ppmWidthFrac = 0.14;
  const ppmWidthSec = ppmWidthFrac * tsampSec;
  const ppmNominalCenterFrac = 0.5 + offsetFrac; // [0.25, 0.75] when offset in [-25%, +25%]

  const kPwm = 0.42;
  const kPpm = 0.34;

  const windowEndSec = windowStartSec + windowDurationSec;
  const nStart = Math.floor((windowStartSec - tsampSec) / tsampSec) - 1;
  const nEnd = Math.ceil((windowEndSec + tsampSec) / tsampSec) + 1;

  const slots: PulseSlotTelemetry[] = [];

  let pamMinAmpV = Infinity;
  let pamMaxAmpV = -Infinity;
  let pamClipCount = 0;

  let pwmMinDutyPct = Infinity;
  let pwmMaxDutyPct = -Infinity;
  let pwmSaturatedHighCount = 0;
  let pwmSaturatedLowCount = 0;

  let ppmMaxShiftMs = 0;
  let ppmSaturatedCount = 0;

  for (let n = nStart; n <= nEnd; n++) {
    const sampleTimeSec = n * tsampSec;
    const frameStartSec = sampleTimeSec + offsetSec;
    const frameEndSec = frameStartSec + tsampSec;

    // Only include slots that overlap the visible window (plus 1 margin)
    if (frameEndSec < windowStartSec - tsampSec * 0.5 || frameStartSec > windowEndSec + tsampSec * 0.5) {
      continue;
    }

    const messageValueV = evaluatePulseMessage(
      params.messageShape,
      params.messageAmpV,
      params.messageFreqHz,
      sampleTimeSec
    );
    const modulationDrive = params.modulationSensitivity * messageValueV;

    // 1. PAM: Continuous amplitude tracking x[n] with fixed pulse timing
    let pamAmplitudeV: number;
    let pamClipped = false;
    if (params.pamPolarity === 'unipolar') {
      const rawFactor = 1 + modulationDrive;
      if (rawFactor < 0) {
        pamClipped = true;
        pamAmplitudeV = 0;
      } else {
        pamAmplitudeV = params.nominalPulseAmpV * rawFactor;
      }
    } else {
      pamAmplitudeV = params.nominalPulseAmpV * modulationDrive;
    }

    const pamStartSec =
      params.pamPulseMode === 'narrow'
        ? frameStartSec
        : frameStartSec;
    const pamEndSec = pamStartSec + pamWidthSec;

    // 2. PWM: Constant amplitude, width varies linearly with modulationDrive
    const pwmRawDutyCycle = nominalDuty + kPwm * modulationDrive;
    const pwmSaturatedHigh = pwmRawDutyCycle >= 0.999;
    const pwmSaturatedLow = pwmRawDutyCycle <= 0.001;
    const pwmDutyCycle = Math.max(0.02, Math.min(1.0, pwmRawDutyCycle));
    const pwmWidthSec = pwmDutyCycle * tsampSec;
    const nominalWidthSec = nominalDuty * tsampSec;

    let pwmStartSec = frameStartSec;
    let pwmEndSec = frameStartSec + pwmWidthSec;
    let pwmNominalStartSec = frameStartSec;
    let pwmNominalEndSec = frameStartSec + nominalWidthSec;

    if (params.pwmEdgeMode === 'leading') {
      pwmEndSec = frameEndSec;
      pwmStartSec = frameEndSec - pwmWidthSec;
      pwmNominalEndSec = frameEndSec;
      pwmNominalStartSec = frameEndSec - nominalWidthSec;
    } else if (params.pwmEdgeMode === 'centered') {
      const mid = frameStartSec + tsampSec * 0.5;
      pwmStartSec = mid - pwmWidthSec * 0.5;
      pwmEndSec = mid + pwmWidthSec * 0.5;
      pwmNominalStartSec = mid - nominalWidthSec * 0.5;
      pwmNominalEndSec = mid + nominalWidthSec * 0.5;
    }

    // 3. PPM: Constant amplitude, constant narrow width, position varies with modulationDrive
    const ppmNominalCenterSec = sampleTimeSec + ppmNominalCenterFrac * tsampSec;
    const rawCenterSec = ppmNominalCenterSec + kPpm * modulationDrive * tsampSec;
    const minCenterSec = frameStartSec + ppmWidthSec * 0.5 + tsampSec * 0.01;
    const maxCenterSec = frameEndSec - ppmWidthSec * 0.5 - tsampSec * 0.01;
    const ppmSaturated = rawCenterSec < minCenterSec || rawCenterSec > maxCenterSec;
    const ppmActualCenterSec = Math.max(minCenterSec, Math.min(maxCenterSec, rawCenterSec));
    const ppmStartSec = ppmActualCenterSec - ppmWidthSec * 0.5;
    const ppmEndSec = ppmActualCenterSec + ppmWidthSec * 0.5;
    const ppmShiftMs = (ppmActualCenterSec - ppmNominalCenterSec) * 1000;

    // Accumulate stats only for slots whose sampling instant falls inside the active window
    if (sampleTimeSec >= windowStartSec - 1e-6 && sampleTimeSec <= windowEndSec + 1e-6) {
      pamMinAmpV = Math.min(pamMinAmpV, pamAmplitudeV);
      pamMaxAmpV = Math.max(pamMaxAmpV, pamAmplitudeV);
      if (pamClipped) pamClipCount++;

      const dutyPct = (pwmSaturatedLow ? 0 : pwmDutyCycle) * 100;
      pwmMinDutyPct = Math.min(pwmMinDutyPct, dutyPct);
      pwmMaxDutyPct = Math.max(pwmMaxDutyPct, dutyPct);
      if (pwmSaturatedHigh) pwmSaturatedHighCount++;
      if (pwmSaturatedLow) pwmSaturatedLowCount++;

      ppmMaxShiftMs = Math.max(ppmMaxShiftMs, Math.abs(ppmShiftMs));
      if (ppmSaturated) ppmSaturatedCount++;
    }

    slots.push({
      index: n,
      sampleTimeSec,
      frameStartSec,
      frameEndSec,
      messageValueV,
      modulationDrive,
      pamAmplitudeV,
      pamStartSec,
      pamEndSec,
      pamClipped,
      pwmDutyCycle: pwmSaturatedLow ? 0 : pwmDutyCycle,
      pwmRawDutyCycle,
      pwmStartSec,
      pwmEndSec,
      pwmNominalStartSec,
      pwmNominalEndSec,
      pwmSaturatedHigh,
      pwmSaturatedLow,
      ppmStartSec,
      ppmEndSec,
      ppmNominalCenterSec,
      ppmActualCenterSec,
      ppmShiftMs,
      ppmSaturated,
    });
  }

  if (pamMinAmpV === Infinity) {
    pamMinAmpV = 0;
    pamMaxAmpV = 0;
  }
  if (pwmMinDutyPct === Infinity) {
    pwmMinDutyPct = params.nominalDutyPct;
    pwmMaxDutyPct = params.nominalDutyPct;
  }

  const isAnyOverModulated =
    pamClipCount > 0 ||
    pwmSaturatedHighCount > 0 ||
    pwmSaturatedLowCount > 0 ||
    ppmSaturatedCount > 0;

  return {
    windowStartSec,
    windowDurationSec,
    tsampSec,
    tsampMs,
    samplesPerCycle,
    slots,
    pamMinAmpV,
    pamMaxAmpV,
    pamClipCount,
    pwmMinDutyPct,
    pwmMaxDutyPct,
    pwmSaturatedHighCount,
    pwmSaturatedLowCount,
    ppmMaxShiftMs,
    ppmSaturatedCount,
    isAnyOverModulated,
  };
}
