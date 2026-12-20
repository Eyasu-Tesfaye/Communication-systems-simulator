/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Numerical engine for the Central Limit Theorem (CLT) tab inside
 * Module 1 (Convolution & System Response).
 *
 * Strict scope: repeated self-convolution of the unit uniform rectangle
 * f_1(x) on [-1/2, 1/2] and comparison against the matching Gaussian N(0, n/12).
 */

export const CLT_MIN_N = 1;
export const CLT_MAX_N = 12;

// Symmetric fine grid covering the full support [-6, 6] of f_12 with margin.
export const CLT_X_MIN = -6.5;
export const CLT_X_MAX = 6.5;
export const CLT_DX = 0.005; // <= 0.01 as required
export const CLT_HALF_RECT_STEPS = Math.round(0.5 / CLT_DX); // 100 exact grid steps

export interface CltCurveData {
  n: number;
  values: Float64Array;
  gaussianValues: Float64Array;
  diffValues: Float64Array;
  area: number;
  mean: number;
  variance: number;
  theoreticalVariance: number;
  peak: number;
  peakAtX: number;
  maxAbsError: number;
  supportMin: number;
  supportMax: number;
  supportWidth: number;
  shapeLabel: 'Rectangle' | 'Triangle' | 'Bell-like' | 'Nearly Gaussian';
}

export interface CltDataset {
  x: Float64Array;
  dx: number;
  curves: CltCurveData[]; // index 0 => n = 1, ..., index 11 => n = 12
}

export interface CltVerificationCheck {
  id: string;
  label: string;
  passed: boolean;
  measured: string;
  expected: string;
}

export function getShapeLabel(
  n: number
): 'Rectangle' | 'Triangle' | 'Bell-like' | 'Nearly Gaussian' {
  if (n === 1) return 'Rectangle';
  if (n === 2) return 'Triangle';
  if (n <= 5) return 'Bell-like';
  return 'Nearly Gaussian';
}

function gaussianPdf(x: number, variance: number): number {
  const denom = Math.sqrt(2 * Math.PI * variance);
  return Math.exp((-0.5 * x * x) / variance) / denom;
}

function trapezoidalIntegral(
  x: Float64Array,
  y: Float64Array,
  dx: number
): number {
  let sum = 0;
  const last = y.length - 1;
  for (let i = 1; i < last; i++) {
    sum += y[i];
  }
  return (sum + 0.5 * (y[0] + y[last])) * dx;
}

function computeMomentsAndErrors(
  x: Float64Array,
  values: Float64Array,
  dx: number,
  n: number
): Omit<CltCurveData, 'n' | 'values'> {
  const len = x.length;
  const theoreticalVariance = n / 12;
  const gaussianValues = new Float64Array(len);
  const diffValues = new Float64Array(len);

  let areaSum = 0;
  let meanSum = 0;
  let peak = -Infinity;
  let peakAtX = 0;
  let maxAbsError = 0;
  let firstSupportIdx = -1;
  let lastSupportIdx = -1;

  for (let i = 0; i < len; i++) {
    const xi = x[i];
    const yi = values[i];
    const gi = gaussianPdf(xi, theoreticalVariance);
    const di = yi - gi;

    gaussianValues[i] = gi;
    diffValues[i] = di;

    const w = i === 0 || i === len - 1 ? 0.5 : 1;
    areaSum += w * yi;
    meanSum += w * xi * yi;

    if (yi > peak) {
      peak = yi;
      peakAtX = xi;
    }

    const absDiff = Math.abs(di);
    if (absDiff > maxAbsError) {
      maxAbsError = absDiff;
    }

    if (yi > 1e-6) {
      if (firstSupportIdx === -1) firstSupportIdx = i;
      lastSupportIdx = i;
    }
  }

  const area = areaSum * dx;
  const mean = meanSum * dx;

  let varSum = 0;
  for (let i = 0; i < len; i++) {
    const w = i === 0 || i === len - 1 ? 0.5 : 1;
    const dxMean = x[i] - mean;
    varSum += w * dxMean * dxMean * values[i];
  }
  const variance = varSum * dx;

  // For n = 1, the endpoints x = ±0.5 have value 0.5 (half-height at jump),
  // matching exact width 1.0 on [-0.5, 0.5].
  const supportMin =
    firstSupportIdx === -1 ? 0 : x[firstSupportIdx];
  const supportMax =
    lastSupportIdx === -1 ? 0 : x[lastSupportIdx];
  const supportWidth =
    firstSupportIdx === -1 ? 0 : supportMax - supportMin;

  return {
    gaussianValues,
    diffValues,
    area,
    mean,
    variance,
    theoreticalVariance,
    peak,
    peakAtX,
    maxAbsError,
    supportMin,
    supportMax,
    supportWidth,
    shapeLabel: getShapeLabel(n),
  };
}

/**
 * Convolves a continuous density g on the uniform grid with the unit rectangle
 * f_1 on [-1/2, 1/2]:
 *   (g * f_1)(x_i) = \int_{x_i - 0.5}^{x_i + 0.5} g(u) du
 * Evaluated using the composite trapezoidal rule via an O(N) prefix sum.
 */
function convolveWithUnitRect(
  prev: Float64Array,
  dx: number,
  halfM: number
): Float64Array {
  const len = prev.length;
  const prefix = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) {
    prefix[i + 1] = prefix[i] + prev[i];
  }

  const next = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const a = i - halfM;
    const b = i + halfM;

    const aClamped = a < 0 ? 0 : a;
    const bClamped = b >= len ? len - 1 : b;

    if (bClamped <= aClamped) {
      next[i] = 0;
      continue;
    }

    // Sum from aClamped to bClamped inclusive, subtracting half of boundary terms.
    const innerSum = prefix[bClamped + 1] - prefix[aClamped];
    const leftVal = a >= 0 ? prev[a] : 0;
    const rightVal = b < len ? prev[b] : 0;
    const integral = (innerSum - 0.5 * (leftVal + rightVal)) * dx;
    next[i] = integral > 0 ? integral : 0;
  }

  return next;
}

/**
 * Precomputes f_1 through f_12 on the fine grid dx = 0.005.
 */
export function buildCltDataset(): CltDataset {
  const numPoints = Math.round((CLT_X_MAX - CLT_X_MIN) / CLT_DX) + 1;
  const x = new Float64Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    // Round to avoid floating-point drift at exact grid coordinates (-0.5, 0, +0.5, etc.)
    x[i] = Math.round((CLT_X_MIN + i * CLT_DX) * 1e6) / 1e6;
  }

  const curves: CltCurveData[] = [];

  // f_1(x): uniform rectangle on [-0.5, 0.5], height 1, half-weight 0.5 at exact endpoints.
  const f1 = new Float64Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    const absX = Math.abs(x[i]);
    if (absX < 0.5 - 1e-9) {
      f1[i] = 1;
    } else if (Math.abs(absX - 0.5) <= 1e-9) {
      f1[i] = 0.5;
    } else {
      f1[i] = 0;
    }
  }

  curves.push({
    n: 1,
    values: f1,
    ...computeMomentsAndErrors(x, f1, CLT_DX, 1),
  });

  // f_2(x) = (f_1 * f_1)(x): exact continuous integral of the unit rectangle with itself
  // avoids the endpoint half-sample rounding of convolving two discontinuous step edges.
  const f2 = new Float64Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    const val = 1 - Math.abs(x[i]);
    f2[i] = val > 0 ? val : 0;
  }

  curves.push({
    n: 2,
    values: f2,
    ...computeMomentsAndErrors(x, f2, CLT_DX, 2),
  });

  // f_3 .. f_12: repeated numerical convolution f_n = f_{n-1} * f_1 on dx = 0.005
  let prev: Float64Array = f2;
  for (let n = 3; n <= CLT_MAX_N; n++) {
    const next = convolveWithUnitRect(prev, CLT_DX, CLT_HALF_RECT_STEPS);
    curves.push({
      n,
      values: next,
      ...computeMomentsAndErrors(x, next, CLT_DX, n),
    });
    prev = next;
  }

  return { x, dx: CLT_DX, curves };
}

/**
 * Fixed-value verification checks (independent of the user's slider position).
 */
export function runCltVerificationChecks(
  dataset: CltDataset
): CltVerificationCheck[] {
  const c1 = dataset.curves[0];
  const c2 = dataset.curves[1];
  const c12 = dataset.curves[11];

  // Check 1: n = 1 is a rectangle of height 1 and width 1
  const f1Center = c1.values[Math.round((0 - CLT_X_MIN) / CLT_DX)];
  const f1Width = c1.supportWidth;
  const f1InteriorOk =
    Math.abs(f1Center - 1) < 1e-6 &&
    Math.abs(c1.values[Math.round((-0.25 - CLT_X_MIN) / CLT_DX)] - 1) < 1e-6 &&
    Math.abs(c1.values[Math.round((0.25 - CLT_X_MIN) / CLT_DX)] - 1) < 1e-6 &&
    Math.abs(c1.values[Math.round((-0.55 - CLT_X_MIN) / CLT_DX)]) < 1e-6 &&
    Math.abs(c1.values[Math.round((0.55 - CLT_X_MIN) / CLT_DX)]) < 1e-6;
  const check1Pass = f1InteriorOk && Math.abs(f1Width - 1) < 0.02;

  // Check 2: n = 2 is a triangle with peak 1 at x = 0 and base width 2
  const f2BaseWidth = c2.supportWidth + 2 * CLT_DX; // exact zero crossings at ±1.0
  const check2Pass =
    Math.abs(c2.peak - 1) < 1e-4 &&
    Math.abs(c2.peakAtX) < 1e-4 &&
    Math.abs(f2BaseWidth - 2) < 0.02;

  // Check 3: Area is 1 for every n from 1 to 12
  let maxAreaErr = 0;
  for (const curve of dataset.curves) {
    const areaErr = Math.abs(trapezoidalIntegral(dataset.x, curve.values, dataset.dx) - 1);
    if (areaErr > maxAreaErr) maxAreaErr = areaErr;
  }
  const check3Pass = maxAreaErr < 0.005;

  // Check 4: Measured variance equals n/12 within 1% for every n = 1..12
  let maxRelVarErr = 0;
  let worstN = 1;
  for (const curve of dataset.curves) {
    const relErr =
      Math.abs(curve.variance - curve.theoreticalVariance) /
      curve.theoreticalVariance;
    if (relErr > maxRelVarErr) {
      maxRelVarErr = relErr;
      worstN = curve.n;
    }
  }
  const check4Pass = maxRelVarErr < 0.01;

  // Check 5: max |f_12 - Gaussian| < 0.01
  const check5Pass = c12.maxAbsError < 0.01;

  return [
    {
      id: 'f1-rect',
      label: 'n = 1 is a rectangle (height 1, width 1)',
      passed: check1Pass,
      measured: `h = ${c1.peak.toFixed(4)}, w = ${f1Width.toFixed(3)}`,
      expected: 'h = 1.000, w = 1.000',
    },
    {
      id: 'f2-tri',
      label: 'n = 2 is a triangle (peak 1 at x = 0, base width 2)',
      passed: check2Pass,
      measured: `peak = ${c2.peak.toFixed(4)} at x = ${c2.peakAtX.toFixed(3)}, base = ${f2BaseWidth.toFixed(3)}`,
      expected: 'peak = 1.000 at x = 0, base = 2.000',
    },
    {
      id: 'area-one',
      label: 'Area is 1 for every n = 1 to 12',
      passed: check3Pass,
      measured: `max |area - 1| = ${maxAreaErr.toFixed(5)}`,
      expected: 'area = 1.000 (tol < 0.005)',
    },
    {
      id: 'var-match',
      label: 'Measured variance equals n/12 within 1%',
      passed: check4Pass,
      measured: `max rel. err = ${(maxRelVarErr * 100).toFixed(3)}% (at n = ${worstN})`,
      expected: '< 1.000% for all n = 1..12',
    },
    {
      id: 'f12-gauss',
      label: 'max |f₁₂ - Gaussian| < 0.01',
      passed: check5Pass,
      measured: `${c12.maxAbsError.toFixed(5)}`,
      expected: '< 0.01000',
    },
  ];
}
