/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Central Limit Theorem tab for Module 1 (Convolution & System Response).
 * Strict scope: repeated self-convolution of a unit rectangle f_1 on [-1/2, 1/2]
 * compared against the matching Gaussian N(0, n/12).
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  StepForward,
  StepBack,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { MathView } from '../../components/MathView';
import { useTheme, getCanvasTheme } from '../../context/ThemeContext';
import {
  CLT_MIN_N,
  CLT_MAX_N,
  buildCltDataset,
  runCltVerificationChecks,
  type CltCurveData,
} from './cltEngine';

// Single KaTeX formula kept in a string constant so JSX never parses curly braces.
const LATEX_COMPACT_SUMMARY = 'f_n = f_{n-1} * f_1, \\qquad \\text{variance} = \\frac{n}{12}';

const MEET_THRESHOLD = 0.02;
const FIXED_X_HALF = 6;
const FIXED_Y_MAX = 1.6;

// Responsive SVG geometry (scales smoothly via viewBox with no horizontal scroll on phone).
const MAIN_W = 680;
const MAIN_H = 290;
const MAIN_PAD = { top: 28, right: 20, bottom: 38, left: 50 };
const MAIN_PW = MAIN_W - MAIN_PAD.left - MAIN_PAD.right;
const MAIN_PH = MAIN_H - MAIN_PAD.top - MAIN_PAD.bottom;

const DIFF_W = 680;
const DIFF_H = 148;
const DIFF_PAD = { top: 22, right: 20, bottom: 30, left: 50 };
const DIFF_PW = DIFF_W - DIFF_PAD.left - DIFF_PAD.right;
const DIFF_PH = DIFF_H - DIFF_PAD.top - DIFF_PAD.bottom;

const N_INTEGERS = Array.from(
  { length: CLT_MAX_N - CLT_MIN_N + 1 },
  (_, i) => CLT_MIN_N + i
);

function getXTicks(xHalf: number): number[] {
  if (xHalf <= 2.1) return [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
  if (xHalf <= 3.1) return [-3, -1.5, 0, 1.5, 3];
  if (xHalf <= 4.1) return [-4, -2, 0, 2, 4];
  if (xHalf <= 5.1) return [-5, -2.5, 0, 2.5, 5];
  return [-6, -4, -2, 0, 2, 4, 6];
}

function formatTickX(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function buildNiceYTicks(yMax: number): number[] {
  const step = yMax > 1.2 ? 0.5 : yMax > 0.7 ? 0.25 : 0.2;
  const ticks: number[] = [0];
  for (let v = step; v <= yMax + 1e-6; v += step) {
    if (v <= yMax * 0.99) {
      ticks.push(Math.round(v * 100) / 100);
    }
  }
  return ticks;
}

function buildSampledPath(
  x: Float64Array,
  y: Float64Array,
  xHalf: number,
  xToSvg: (val: number) => number,
  yToSvg: (val: number) => number,
  stride: number
): string {
  const parts: string[] = [];
  const len = x.length;
  for (let i = 0; i < len; i += stride) {
    const xi = x[i];
    if (xi < -xHalf - 1e-6 || xi > xHalf + 1e-6) continue;
    const clampedX = Math.max(-xHalf, Math.min(xHalf, xi));
    parts.push(
      `${parts.length === 0 ? 'M' : 'L'} ${xToSvg(clampedX).toFixed(1)} ${yToSvg(y[i]).toFixed(1)}`
    );
  }
  return parts.join(' ');
}

function buildRectPath(
  xHalf: number,
  xToSvg: (val: number) => number,
  yToSvg: (val: number) => number
): string {
  return [
    `M ${xToSvg(-xHalf).toFixed(1)} ${yToSvg(0).toFixed(1)}`,
    `L ${xToSvg(-0.5).toFixed(1)} ${yToSvg(0).toFixed(1)}`,
    `L ${xToSvg(-0.5).toFixed(1)} ${yToSvg(1).toFixed(1)}`,
    `L ${xToSvg(0.5).toFixed(1)} ${yToSvg(1).toFixed(1)}`,
    `L ${xToSvg(0.5).toFixed(1)} ${yToSvg(0).toFixed(1)}`,
    `L ${xToSvg(xHalf).toFixed(1)} ${yToSvg(0).toFixed(1)}`,
  ].join(' ');
}

function buildCurvePath(
  curve: CltCurveData,
  x: Float64Array,
  xHalf: number,
  xToSvg: (val: number) => number,
  yToSvg: (val: number) => number,
  stride: number
): string {
  if (curve.n === 1) {
    return buildRectPath(xHalf, xToSvg, yToSvg);
  }
  return buildSampledPath(x, curve.values, xHalf, xToSvg, yToSvg, stride);
}

/**
 * Sharp-edge difference path for n = 1 so the jump discontinuities at x = ±0.5
 * render cleanly instead of angling across one grid step.
 */
function buildF1DiffPath(
  x: Float64Array,
  diffValues: Float64Array,
  gaussianValues: Float64Array,
  xHalf: number,
  xToSvg: (val: number) => number,
  yToSvg: (val: number) => number
): string {
  const parts: string[] = [];
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    if (xi < -xHalf - 1e-6 || xi > xHalf + 1e-6) continue;
    if (Math.abs(xi + 0.5) < 1e-6) {
      parts.push(`L ${xToSvg(-0.5).toFixed(1)} ${yToSvg(-gaussianValues[i]).toFixed(1)}`);
      parts.push(`L ${xToSvg(-0.5).toFixed(1)} ${yToSvg(1 - gaussianValues[i]).toFixed(1)}`);
    } else if (Math.abs(xi - 0.5) < 1e-6) {
      parts.push(`L ${xToSvg(0.5).toFixed(1)} ${yToSvg(1 - gaussianValues[i]).toFixed(1)}`);
      parts.push(`L ${xToSvg(0.5).toFixed(1)} ${yToSvg(-gaussianValues[i]).toFixed(1)}`);
    } else {
      parts.push(
        `${parts.length === 0 ? 'M' : 'L'} ${xToSvg(xi).toFixed(1)} ${yToSvg(diffValues[i]).toFixed(1)}`
      );
    }
  }
  return parts.join(' ');
}

function getShapeBadgeClass(label: CltCurveData['shapeLabel']): string {
  if (label === 'Rectangle') {
    return 'bg-[#FBF4F0] text-[#C85A32] border-[#C85A32]/30';
  }
  if (label === 'Triangle') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60';
  }
  if (label === 'Bell-like') {
    return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60';
  }
  return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60';
}

interface ErrorColorTier {
  chipBg: string;
  chipBorder: string;
  chipText: string;
  barHexLight: string;
  barHexDark: string;
}

function getErrorColorTier(err: number): ErrorColorTier {
  if (err >= 0.08) {
    return {
      chipBg: 'bg-red-50 dark:bg-red-950/45',
      chipBorder: 'border-red-300 dark:border-red-800/70',
      chipText: 'text-red-700 dark:text-red-300',
      barHexLight: '#DC2626',
      barHexDark: '#F87171',
    };
  }
  if (err >= 0.04) {
    return {
      chipBg: 'bg-orange-50 dark:bg-orange-950/45',
      chipBorder: 'border-orange-300 dark:border-orange-800/70',
      chipText: 'text-orange-700 dark:text-orange-300',
      barHexLight: '#EA580C',
      barHexDark: '#FB923C',
    };
  }
  if (err >= MEET_THRESHOLD) {
    return {
      chipBg: 'bg-amber-50 dark:bg-amber-950/45',
      chipBorder: 'border-amber-300 dark:border-amber-800/70',
      chipText: 'text-amber-800 dark:text-amber-300',
      barHexLight: '#D97706',
      barHexDark: '#FBBF24',
    };
  }
  if (err >= 0.01) {
    return {
      chipBg: 'bg-lime-50 dark:bg-lime-950/45',
      chipBorder: 'border-lime-300 dark:border-lime-800/70',
      chipText: 'text-lime-800 dark:text-lime-300',
      barHexLight: '#65A30D',
      barHexDark: '#A3E635',
    };
  }
  return {
    chipBg: 'bg-emerald-50 dark:bg-emerald-950/45',
    chipBorder: 'border-emerald-300 dark:border-emerald-800/70',
    chipText: 'text-emerald-700 dark:text-emerald-300',
    barHexLight: '#059669',
    barHexDark: '#34D399',
  };
}

/** Log-scaled bar length (0..100) so small errors near 0.005 remain visibly distinct. */
function getBarPercent(err: number): number {
  const minE = 0.003;
  const maxE = 0.7;
  const clamped = Math.max(minE, Math.min(maxE, err));
  const norm = (Math.log10(clamped) - Math.log10(minE)) / (Math.log10(maxE) - Math.log10(minE));
  return Math.round(10 + norm * 90);
}

export default function CentralLimitTheoremTab() {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);

  const [n, setN] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1.0);
  const [showGaussian, setShowGaussian] = useState(true);
  const [showEarlier, setShowEarlier] = useState(true);
  const [fixedRange, setFixedRange] = useState(false);
  const [verificationOpen, setVerificationOpen] = useState(false);

  const dataset = useMemo(() => buildCltDataset(), []);
  const verificationChecks = useMemo(
    () => runCltVerificationChecks(dataset),
    [dataset]
  );

  const allChecksPassed = verificationChecks.every((c) => c.passed);
  const activeCurve = dataset.curves[n - 1];

  // First n where max |f_n - Gaussian| drops below 0.02
  const meetN = useMemo(() => {
    const match = dataset.curves.find((c) => c.maxAbsError < MEET_THRESHOLD);
    return match ? match.n : CLT_MAX_N;
  }, [dataset]);

  // Auto-step playback
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.round(950 / speed);
    const timer = window.setInterval(() => {
      setN((prev) => {
        if (prev >= CLT_MAX_N) {
          setIsPlaying(false);
          return CLT_MAX_N;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed]);

  // Dynamic plot ranges
  const xHalf = fixedRange ? FIXED_X_HALF : Math.min(6.5, n / 2 + 1);
  const gaussianPeak = 1 / Math.sqrt(2 * Math.PI * (n / 12));
  const mainYMax = fixedRange
    ? FIXED_Y_MAX
    : Math.max(activeCurve.peak, gaussianPeak) * 1.15;

  const diffAbsMax = Math.max(1e-4, activeCurve.maxAbsError * 1.15);

  const xTicks = useMemo(() => getXTicks(xHalf), [xHalf]);
  const mainYTicks = useMemo(() => buildNiceYTicks(mainYMax), [mainYMax]);
  const stride = xHalf <= 2.5 ? 1 : 2;

  // Coordinate mappers
  const mainX = (val: number) =>
    MAIN_PAD.left + ((val + xHalf) / (2 * xHalf)) * MAIN_PW;
  const mainY = (val: number) =>
    MAIN_PAD.top +
    MAIN_PH -
    (Math.min(mainYMax, Math.max(0, val)) / mainYMax) * MAIN_PH;

  const diffX = (val: number) =>
    DIFF_PAD.left + ((val + xHalf) / (2 * xHalf)) * DIFF_PW;
  const diffY = (val: number) =>
    DIFF_PAD.top +
    DIFF_PH / 2 -
    (Math.max(-diffAbsMax, Math.min(diffAbsMax, val)) / diffAbsMax) *
      (DIFF_PH / 2);

  const mainCurvePath = useMemo(
    () => buildCurvePath(activeCurve, dataset.x, xHalf, mainX, mainY, stride),
    [activeCurve, dataset.x, xHalf, mainYMax, stride]
  );

  const mainAreaPath = useMemo(() => {
    const baseY = mainY(0).toFixed(1);
    return `${mainCurvePath} L ${mainX(xHalf).toFixed(1)} ${baseY} L ${mainX(-xHalf).toFixed(1)} ${baseY} Z`;
  }, [mainCurvePath, xHalf, mainYMax]);

  const gaussianPath = useMemo(
    () =>
      buildSampledPath(
        dataset.x,
        activeCurve.gaussianValues,
        xHalf,
        mainX,
        mainY,
        stride
      ),
    [activeCurve, dataset.x, xHalf, mainYMax, stride]
  );

  const earlierPaths = useMemo(() => {
    if (!showEarlier || n <= 1) return [];
    return dataset.curves.slice(0, n - 1).map((c) => ({
      n: c.n,
      d: buildCurvePath(c, dataset.x, xHalf, mainX, mainY, stride),
      opacity: 0.1 + 0.18 * (c.n / Math.max(1, n - 1)),
    }));
  }, [showEarlier, n, dataset, xHalf, mainYMax, stride]);

  const diffCurvePath = useMemo(() => {
    if (activeCurve.n === 1) {
      return buildF1DiffPath(
        dataset.x,
        activeCurve.diffValues,
        activeCurve.gaussianValues,
        xHalf,
        diffX,
        diffY
      );
    }
    return buildSampledPath(
      dataset.x,
      activeCurve.diffValues,
      xHalf,
      diffX,
      diffY,
      stride
    );
  }, [activeCurve, dataset.x, xHalf, diffAbsMax, stride]);

  const diffAreaPath = `${diffCurvePath} L ${diffX(xHalf).toFixed(1)} ${diffY(0).toFixed(1)} L ${diffX(-xHalf).toFixed(1)} ${diffY(0).toFixed(1)} Z`;

  const handleTogglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (n >= CLT_MAX_N) setN(CLT_MIN_N);
      setIsPlaying(true);
    }
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setN((prev) => Math.max(CLT_MIN_N, prev - 1));
  };

  const handleStep = () => {
    setIsPlaying(false);
    setN((prev) => Math.min(CLT_MAX_N, prev + 1));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setN(CLT_MIN_N);
  };

  const handleSelectN = (target: number) => {
    setIsPlaying(false);
    setN(target);
  };

  const mainStroke = isDark ? '#E2734A' : '#C85A32';
  const mainFill = isDark ? 'rgba(226, 115, 74, 0.14)' : 'rgba(200, 90, 50, 0.10)';
  const gaussStroke = isDark ? '#60A5FA' : '#2563EB';
  const earlierStroke = isDark ? '#9E988C' : '#8A8882';
  const diffStroke = isDark ? '#34D399' : '#059669';
  const diffFill = isDark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(5, 150, 105, 0.10)';

  const diffTickFormat = (val: number) => {
    if (val === 0) return '0';
    const decimals = diffAbsMax < 0.02 ? 4 : diffAbsMax < 0.1 ? 3 : 2;
    return `${val > 0 ? '+' : ''}${val.toFixed(decimals)}`;
  };

  return (
    <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 sm:p-6 shadow-xs space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#C85A32] shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold tracking-tight text-[#1A1917] uppercase font-mono">
            Central Limit Theorem — Repeated Rectangle Convolution
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm sm:text-base font-mono font-bold text-[#1A1917]">
            n = {n}
          </span>
          <span
            className={`text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded border ${getShapeBadgeClass(activeCurve.shapeLabel)}`}
          >
            {activeCurve.shapeLabel}
          </span>
        </div>
      </div>

      {/* 1. LARGE n SLIDER (KNOB) + PLAYBACK BUTTONS + "WHEN DO THEY MEET" STRIP */}
      <div className="p-4 sm:p-5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] space-y-4">
        {/* Prominent n readout + playback row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xl sm:text-2xl font-mono font-bold text-[#C85A32] leading-none">
              n = {n}
            </span>
            <span
              className={`text-xs font-mono font-semibold px-2.5 py-1 rounded border ${getShapeBadgeClass(activeCurve.shapeLabel)}`}
            >
              {activeCurve.shapeLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-mono text-xs font-semibold transition cursor-pointer ${
                isPlaying
                  ? 'bg-[#1A1917] text-white hover:bg-[#33322E]'
                  : 'bg-[#C85A32] text-white hover:bg-[#B54E28]'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrev}
              disabled={n <= CLT_MIN_N}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-[#1A1917] hover:bg-[#F3F2EC] disabled:opacity-40 disabled:cursor-not-allowed transition font-mono text-xs font-medium cursor-pointer"
            >
              <StepBack className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <button
              type="button"
              onClick={handleStep}
              disabled={n >= CLT_MAX_N}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-[#1A1917] hover:bg-[#F3F2EC] disabled:opacity-40 disabled:cursor-not-allowed transition font-mono text-xs font-medium cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" />
              <span>Step</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC] transition font-mono text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <div className="flex items-center pl-2 ml-0.5 border-l border-[#E6E4DD] gap-1">
              {[0.5, 1.0, 2.0].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeed(spd)}
                  className={`px-1.5 py-1 text-[10.5px] font-mono rounded cursor-pointer ${
                    speed === spd
                      ? 'bg-[#C85A32] text-white font-bold'
                      : 'bg-white text-[#585651] border border-[#E6E4DD] hover:bg-[#F3F2EC]'
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Large slider with tick + integer label for every 1..12 */}
        <div className="bg-white rounded-md border border-[#E6E4DD] px-4 pt-5 pb-3.5">
          <div className="relative">
            <input
              id="clt-large-n-slider"
              type="range"
              min={CLT_MIN_N}
              max={CLT_MAX_N}
              step={1}
              value={n}
              aria-label="Number of convolutions n"
              onChange={(e) => handleSelectN(parseInt(e.target.value, 10))}
              className="w-full h-3 bg-[#E6E4DD] rounded-full appearance-none cursor-pointer accent-[#C85A32] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C85A32]/50 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#C85A32] [&::-webkit-slider-thumb]:border-3 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:cursor-grab [&::-webkit-slider-thumb]:active:cursor-grabbing [&::-moz-range-thumb]:w-7 [&::-moz-range-thumb]:h-7 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#C85A32] [&::-moz-range-thumb]:border-3 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:shadow-md [&::-moz-range-thumb]:cursor-grab"
            />
            <div className="flex items-start justify-between px-[13px] mt-1.5 select-none">
              {N_INTEGERS.map((val) => {
                const isCurrent = val === n;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleSelectN(val)}
                    className="flex flex-col items-center gap-1 cursor-pointer group focus:outline-none"
                    aria-label={`Jump to n = ${val}`}
                  >
                    <span
                      className={`w-px transition-all ${
                        isCurrent
                          ? 'h-2.5 bg-[#C85A32] w-0.5'
                          : 'h-2 bg-[#8A8882]/60 group-hover:bg-[#1A1917]'
                      }`}
                    />
                    <span
                      className={`font-mono text-[11px] sm:text-xs leading-none transition-colors ${
                        isCurrent
                          ? 'text-[#C85A32] font-bold'
                          : 'text-[#585651] group-hover:text-[#1A1917]'
                      }`}
                    >
                      {val}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2. "WHEN DO THEY MEET" 12-CHIP STRIP */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold uppercase tracking-wider text-[#585651]">
              When do they meet?
            </span>
            <span className="text-[#75736E]">
              max |f<sub>n</sub> − Gaussian| · tap a chip to jump (meets &lt; {MEET_THRESHOLD.toFixed(2)} at n = {meetN})
            </span>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
            {dataset.curves.map((curve) => {
              const tier = getErrorColorTier(curve.maxAbsError);
              const isCurrent = curve.n === n;
              const isMeetPoint = curve.n === meetN;
              const barPct = getBarPercent(curve.maxAbsError);
              const barFill = isDark ? tier.barHexDark : tier.barHexLight;

              return (
                <button
                  key={curve.n}
                  type="button"
                  onClick={() => handleSelectN(curve.n)}
                  title={`n = ${curve.n}: max |f_${curve.n} - Gaussian| = ${curve.maxAbsError.toFixed(5)}`}
                  className={`relative flex flex-col items-center justify-between rounded-md border px-1 py-1.5 transition cursor-pointer ${tier.chipBg} ${
                    isCurrent
                      ? 'border-[#C85A32] ring-2 ring-[#C85A32]/50 shadow-xs'
                      : `${tier.chipBorder} hover:brightness-95 dark:hover:brightness-110`
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] font-bold leading-none ${
                      isCurrent ? 'text-[#C85A32]' : tier.chipText
                    }`}
                  >
                    {curve.n}
                  </span>

                  <svg
                    viewBox="0 0 100 10"
                    className="w-full h-2 my-1 block overflow-hidden rounded-full"
                    aria-hidden="true"
                  >
                    <rect
                      x={0}
                      y={0}
                      width={100}
                      height={10}
                      rx={5}
                      fill={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}
                    />
                    <rect
                      x={0}
                      y={0}
                      width={barPct}
                      height={10}
                      rx={5}
                      fill={barFill}
                    />
                  </svg>

                  <span className="font-mono text-[9.5px] leading-none text-[#484642]">
                    {curve.maxAbsError >= 0.1
                      ? curve.maxAbsError.toFixed(2)
                      : curve.maxAbsError.toFixed(3)}
                  </span>

                  {isMeetPoint && (
                    <span className="mt-1 px-1 py-0.5 rounded bg-emerald-600 text-white font-mono text-[8px] sm:text-[8.5px] font-bold leading-none whitespace-nowrap">
                      meets here
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Plot option toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-xs font-mono text-[#1A1917] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showGaussian}
              onChange={(e) => setShowGaussian(e.target.checked)}
              className="accent-[#2563EB] cursor-pointer"
            />
            <span>Gaussian overlay</span>
          </label>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-xs font-mono text-[#1A1917] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showEarlier}
              onChange={(e) => setShowEarlier(e.target.checked)}
              className="accent-[#C85A32] cursor-pointer"
            />
            <span>Earlier curves faded</span>
          </label>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-white border border-[#E6E4DD] text-xs font-mono text-[#1A1917] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={fixedRange}
              onChange={(e) => setFixedRange(e.target.checked)}
              className="accent-[#C85A32] cursor-pointer"
            />
            <span>Fixed range</span>
          </label>
        </div>
      </div>

      {/* 3. CLEANED-UP PLOTS */}
      <div className="space-y-3">
        {/* Main Plot: f_n(x) vs Gaussian N(0, n/12) */}
        <div className="rounded border border-[#E6E4DD] bg-[#FAF9F6] overflow-hidden">
          <div className="px-3 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold text-[#1A1917]">
              f<sub>{n}</sub>(x) vs. Gaussian N(0, {n}/12)
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 text-[#1A1917]">
                <span className="inline-block w-5 h-[3px] rounded-full bg-[#C85A32]" />
                f<sub>{n}</sub>(x)
              </span>
              {showGaussian && (
                <span className="inline-flex items-center gap-1.5 text-[#2563EB]">
                  <span className="inline-block w-5 border-t-[1.5px] border-dashed border-[#2563EB]" />
                  N(0, {n}/12)
                </span>
              )}
              {showEarlier && n > 1 && (
                <span className="inline-flex items-center gap-1.5 text-[#75736E]">
                  <span className="inline-block w-4 h-px bg-[#8A8882]/60" />
                  f<sub>1</sub>..f<sub>{n - 1}</sub>
                </span>
              )}
            </div>
          </div>
          <svg
            viewBox={`0 0 ${MAIN_W} ${MAIN_H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`Plot of f_${n}(x) compared with Gaussian N(0, ${n}/12)`}
          >
            <rect
              x={MAIN_PAD.left}
              y={MAIN_PAD.top}
              width={MAIN_PW}
              height={MAIN_PH}
              fill={palette.surface}
              stroke={palette.gridMajor}
              strokeWidth="1"
            />

            {/* Sparse vertical ticks */}
            {xTicks.map((t) => {
              const px = mainX(t);
              const isZero = t === 0;
              return (
                <g key={`mx-${t}`}>
                  {isZero && (
                    <line
                      x1={px}
                      y1={MAIN_PAD.top}
                      x2={px}
                      y2={MAIN_PAD.top + MAIN_PH}
                      stroke={palette.gridMajor}
                      strokeWidth="1"
                    />
                  )}
                  <line
                    x1={px}
                    y1={MAIN_PAD.top + MAIN_PH}
                    x2={px}
                    y2={MAIN_PAD.top + MAIN_PH + 4}
                    stroke={palette.axisMuted}
                    strokeWidth="1"
                  />
                  <text
                    x={px}
                    y={MAIN_PAD.top + MAIN_PH + 16}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontFamily="var(--font-mono)"
                    fill={isZero ? palette.ink : palette.inkMuted}
                    fontWeight={isZero ? 700 : 400}
                  >
                    {formatTickX(t)}
                  </text>
                </g>
              );
            })}

            {/* Minimal horizontal grid lines */}
            {mainYTicks.map((yVal) => {
              const py = mainY(yVal);
              const isZero = yVal === 0;
              return (
                <g key={`my-${yVal}`}>
                  <line
                    x1={MAIN_PAD.left}
                    y1={py}
                    x2={MAIN_PAD.left + MAIN_PW}
                    y2={py}
                    stroke={isZero ? palette.axis : palette.gridMinor}
                    strokeWidth={isZero ? 1.2 : 1}
                    strokeDasharray={isZero ? undefined : '3 4'}
                  />
                  <text
                    x={MAIN_PAD.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                    fill={palette.inkMuted}
                  >
                    {Number.isInteger(yVal) ? yVal.toFixed(1) : yVal.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {/* Earlier faded curves */}
            {earlierPaths.map((ep) => (
              <path
                key={`prev-${ep.n}`}
                d={ep.d}
                fill="none"
                stroke={earlierStroke}
                strokeWidth="1"
                strokeOpacity={ep.opacity}
              />
            ))}

            {/* Light shaded area under f_n */}
            <path d={mainAreaPath} fill={mainFill} />

            {/* Thick solid current f_n */}
            <path
              d={mainCurvePath}
              fill="none"
              stroke={mainStroke}
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Thinner dashed Gaussian overlay N(0, n/12) */}
            {showGaussian && (
              <path
                d={gaussianPath}
                fill="none"
                stroke={gaussStroke}
                strokeWidth="1.5"
                strokeDasharray="5 4"
                strokeLinejoin="round"
              />
            )}

            <text
              x={MAIN_PAD.left + MAIN_PW / 2}
              y={MAIN_H - 6}
              textAnchor="middle"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
              fill={palette.inkSecondary}
            >
              x {fixedRange ? '(fixed range [−6, 6])' : `(auto-zoom [−${xHalf.toFixed(1)}, +${xHalf.toFixed(1)}])`}
            </text>
            <text
              x={15}
              y={MAIN_PAD.top + MAIN_PH / 2}
              textAnchor="middle"
              fontSize="10.5"
              fontFamily="var(--font-mono)"
              fill={palette.inkSecondary}
              transform={`rotate(-90 15 ${MAIN_PAD.top + MAIN_PH / 2})`}
            >
              PDF
            </text>
            <text
              x={MAIN_PAD.left + 8}
              y={MAIN_PAD.top - 8}
              fontSize="10"
              fontFamily="var(--font-mono)"
              fill={palette.inkMuted}
            >
              f{n} peak = {activeCurve.peak.toFixed(4)} · N peak = {gaussianPeak.toFixed(4)}
            </text>
            <text
              x={MAIN_PAD.left + MAIN_PW - 6}
              y={MAIN_PAD.top - 8}
              textAnchor="end"
              fontSize="10"
              fontFamily="var(--font-mono)"
              fill={gaussStroke}
            >
              max |f{n} − N| = {activeCurve.maxAbsError.toFixed(4)}
            </text>
          </svg>
        </div>

        {/* Auto-scaled Difference Plot */}
        <div className="rounded border border-[#E6E4DD] bg-[#FAF9F6] overflow-hidden">
          <div className="px-3 pt-2 pb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold text-[#1A1917]">
              Difference: f<sub>{n}</sub>(x) − N(0, {n}/12)
            </span>
            <span className="text-[10.5px] text-[#75736E]">
              Auto-scaled y: ±{diffAbsMax.toFixed(diffAbsMax < 0.02 ? 4 : diffAbsMax < 0.1 ? 3 : 2)}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${DIFF_W} ${DIFF_H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`Difference plot f_${n}(x) minus Gaussian N(0, ${n}/12)`}
          >
            <rect
              x={DIFF_PAD.left}
              y={DIFF_PAD.top}
              width={DIFF_PW}
              height={DIFF_PH}
              fill={palette.surface}
              stroke={palette.gridMajor}
              strokeWidth="1"
            />

            {xTicks.map((t) => {
              const px = diffX(t);
              const isZero = t === 0;
              return (
                <g key={`dx-${t}`}>
                  {isZero && (
                    <line
                      x1={px}
                      y1={DIFF_PAD.top}
                      x2={px}
                      y2={DIFF_PAD.top + DIFF_PH}
                      stroke={palette.gridMajor}
                      strokeWidth="1"
                    />
                  )}
                  <text
                    x={px}
                    y={DIFF_PAD.top + DIFF_PH + 15}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                    fill={isZero ? palette.ink : palette.inkMuted}
                  >
                    {formatTickX(t)}
                  </text>
                </g>
              );
            })}

            {[-diffAbsMax, 0, diffAbsMax].map((yVal, idx) => {
              const py = diffY(yVal);
              const isZero = idx === 1;
              return (
                <g key={`dy-${idx}`}>
                  <line
                    x1={DIFF_PAD.left}
                    y1={py}
                    x2={DIFF_PAD.left + DIFF_PW}
                    y2={py}
                    stroke={isZero ? palette.axis : palette.gridMinor}
                    strokeWidth={isZero ? 1.15 : 1}
                    strokeDasharray={isZero ? undefined : '3 4'}
                  />
                  <text
                    x={DIFF_PAD.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    fontSize="9.5"
                    fontFamily="var(--font-mono)"
                    fill={palette.inkMuted}
                  >
                    {diffTickFormat(yVal)}
                  </text>
                </g>
              );
            })}

            <path d={diffAreaPath} fill={diffFill} />
            <path
              d={diffCurvePath}
              fill="none"
              stroke={diffStroke}
              strokeWidth="2"
              strokeLinejoin="round"
            />

            <text
              x={DIFF_PAD.left + DIFF_PW / 2}
              y={DIFF_H - 5}
              textAnchor="middle"
              fontSize="10"
              fontFamily="var(--font-mono)"
              fill={palette.inkSecondary}
            >
              x
            </text>
            <text
              x={DIFF_PAD.left + DIFF_PW - 6}
              y={DIFF_PAD.top - 7}
              textAnchor="end"
              fontSize="10"
              fontFamily="var(--font-mono)"
              fill={diffStroke}
            >
              Peak |error| = {activeCurve.maxAbsError.toFixed(5)}
            </text>
          </svg>
        </div>

        {/* 4. SINGLE COMPACT KATEX FORMULA LINE UNDER THE PLOT */}
        <div className="px-3 py-2 rounded bg-[#FAF9F6] border border-[#E6E4DD] text-center text-xs sm:text-sm overflow-x-auto">
          <MathView math={LATEX_COMPACT_SUMMARY} displayMode={false} />
        </div>
      </div>

      {/* SMALL LIVE READOUT */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono text-xs">
        <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
          <span className="text-[#585651] text-[10.5px] block mb-0.5">n</span>
          <span className="font-bold text-[#1A1917] text-sm">{n}</span>
        </div>

        <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
          <span className="text-[#585651] text-[10.5px] block mb-0.5">Area</span>
          <span className="font-bold text-[#059669] text-sm">
            {activeCurve.area.toFixed(5)}
          </span>
        </div>

        <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
          <span className="text-[#585651] text-[10.5px] block mb-0.5">Variance</span>
          <span className="font-bold text-[#2563EB] text-sm">
            {activeCurve.variance.toFixed(4)}
          </span>
          <span className="text-[10px] text-[#75736E] ml-1">
            ({activeCurve.theoreticalVariance.toFixed(4)})
          </span>
        </div>

        <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
          <span className="text-[#585651] text-[10.5px] block mb-0.5">Peak</span>
          <span className="font-bold text-[#1A1917] text-sm">
            {activeCurve.peak.toFixed(4)}
          </span>
        </div>

        <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E6E4DD] col-span-2 sm:col-span-1">
          <span className="text-[#585651] text-[10.5px] block mb-0.5">
            Max diff
          </span>
          <span className="font-bold text-[#059669] text-sm">
            {activeCurve.maxAbsError.toFixed(5)}
          </span>
        </div>
      </div>

      {/* COLLAPSED VERIFICATION SECTION (CLOSED BY DEFAULT) */}
      <div className="rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] overflow-hidden">
        <button
          type="button"
          onClick={() => setVerificationOpen((open) => !open)}
          aria-expanded={verificationOpen}
          className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F3F2EC] transition cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#585651] font-semibold">
            {verificationOpen ? (
              <ChevronDown className="w-4 h-4 text-[#75736E]" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#75736E]" />
            )}
            <ShieldCheck className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Verification</span>
          </div>
          <span
            className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded border ${
              allChecksPassed
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60'
            }`}
          >
            {verificationChecks.filter((c) => c.passed).length}/{verificationChecks.length}{' '}
            Passed
          </span>
        </button>

        {verificationOpen && (
          <div className="px-4 pb-4 pt-2 border-t border-[#E6E4DD] space-y-2.5">
            <p className="text-[11px] text-[#75736E]">
              Fixed checks run automatically on the Δx = {dataset.dx} grid (independent of the n slider).
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {verificationChecks.map((check) => (
                <li
                  key={check.id}
                  className="p-2.5 rounded bg-white border border-[#E6E4DD] space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-[#1A1917] leading-snug">
                      {check.label}
                    </span>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                        check.passed
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                          : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60'
                      }`}
                    >
                      {check.passed ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <XCircle className="w-3 h-3" />
                      )}
                      {check.passed ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono text-[#585651] space-y-0.5">
                    <div>
                      <span className="text-[#75736E]">Measured: </span>
                      <span className="text-[#1A1917]">{check.measured}</span>
                    </div>
                    <div>
                      <span className="text-[#75736E]">Expected: </span>
                      <span>{check.expected}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
