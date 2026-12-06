import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Shuffle,
  Play,
  Pause,
  RotateCcw,
  Activity,
  Waves,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell } from './DigitalLabShell';
import { DigitalLabProps } from './types';
import { PlaybackState } from '../../components/SimulationToolbar';
import { useTheme, getCanvasTheme } from '../../context/ThemeContext';

// ============================================================================
// Module 3.4: Baseband Line Coding & Pulse Shaping Lab
// ============================================================================

type LineCodeId =
  | 'unipolar-nrz'
  | 'polar-nrz'
  | 'unipolar-rz'
  | 'bipolar-ami'
  | 'manchester';

type LabTab = 'line-coding' | 'pulse-shaping';
type SymbolScheme = 'polar-nrz' | 'unipolar-nrz' | 'bipolar-ami';
type VisibilityMode = 'both' | 'rect' | 'rc';

interface LineCodeMeta {
  id: LineCodeId;
  name: string;
  shortName: string;
  color: string;
  darkColor: string;
  levelsLabel: string;
  ruleSummary: string;
  dcTendency: string;
  bandwidthNote: string;
  timingRecovery: string;
}

const LINE_CODES: LineCodeMeta[] = [
  {
    id: 'unipolar-nrz',
    name: 'Unipolar NRZ',
    shortName: 'Uni NRZ',
    color: '#1e3a8a',
    darkColor: '#60A5FA',
    levelsLabel: '0, +A',
    ruleSummary: 'Bit 1 stays at +A for the full bit interval; bit 0 stays at 0.',
    dcTendency: 'Positive mean',
    bandwidthNote: 'Reference (first null at 1/Tb)',
    timingRecovery: 'Poor on long constant runs',
  },
  {
    id: 'polar-nrz',
    name: 'Polar NRZ',
    shortName: 'Polar NRZ',
    color: '#0f766e',
    darkColor: '#2DD4BF',
    levelsLabel: '−A, +A',
    ruleSummary: 'Bit 1 uses +A and bit 0 uses −A across the full bit interval.',
    dcTendency: 'Zero if bits are balanced',
    bandwidthNote: 'Similar to Unipolar NRZ',
    timingRecovery: 'Poor on long constant runs',
  },
  {
    id: 'unipolar-rz',
    name: 'Unipolar RZ',
    shortName: 'Uni RZ',
    color: '#6d28d9',
    darkColor: '#A78BFA',
    levelsLabel: '0, +A',
    ruleSummary: 'Bit 1 rises to +A for the first half-bit then returns to 0; bit 0 stays at 0.',
    dcTendency: 'Positive mean (lower than NRZ)',
    bandwidthNote: 'Generally broader (2× pulse rate)',
    timingRecovery: 'Transitions on 1s; weak on long 0s',
  },
  {
    id: 'bipolar-ami',
    name: 'Bipolar AMI',
    shortName: 'AMI',
    color: '#b45309',
    darkColor: '#FBBF24',
    levelsLabel: '−A, 0, +A',
    ruleSummary: 'Bit 0 uses 0 voltage; successive 1s alternate between +A and −A.',
    dcTendency: 'Low DC content',
    bandwidthNote: 'Pulse-shape dependent (~1/Tb)',
    timingRecovery: 'Weak on long zero runs',
  },
  {
    id: 'manchester',
    name: 'Manchester',
    shortName: 'Manchester',
    color: '#C85A32',
    darkColor: '#E2734A',
    levelsLabel: '−A, +A',
    ruleSummary: 'Mid-bit transition every bit: 1 = +A to −A (high-to-low); 0 = −A to +A (low-to-high).',
    dcTendency: 'Zero within each bit',
    bandwidthNote: 'Generally broader (mid-bit transitions)',
    timingRecovery: 'Guaranteed mid-bit transition',
  },
];

const BIT_PRESETS = [
  { id: 'slide', shortLabel: 'Slide (01101001)', label: 'Slide Example (01101001)', bits: [0, 1, 1, 0, 1, 0, 0, 1] },
  { id: 'zeros', shortLabel: 'Zeros (10000001)', label: 'Long Zero Run (10000001)', bits: [1, 0, 0, 0, 0, 0, 0, 1] },
  { id: 'ones', shortLabel: 'Ones (11111111)', label: 'All Ones (11111111)', bits: [1, 1, 1, 1, 1, 1, 1, 1] },
  { id: 'alt', shortLabel: 'Alt (10101010)', label: 'Alternating (10101010)', bits: [1, 0, 1, 0, 1, 0, 1, 0] },
];

const DEFAULT_BITS = [0, 1, 1, 0, 1, 0, 0, 1];

// ============================================================================
// Pure Signal Encoding & Pulse Shaping Math
// ============================================================================

function encodeHalfBitLevels(bits: number[], code: LineCodeId, amplitude: number): number[] {
  const levels: number[] = [];
  let amiPolarity = 1;

  for (const bit of bits) {
    switch (code) {
      case 'unipolar-nrz':
        levels.push(bit ? amplitude : 0, bit ? amplitude : 0);
        break;
      case 'polar-nrz':
        levels.push(bit ? amplitude : -amplitude, bit ? amplitude : -amplitude);
        break;
      case 'unipolar-rz':
        levels.push(bit ? amplitude : 0, 0);
        break;
      case 'bipolar-ami':
        if (bit === 1) {
          const val = amiPolarity * amplitude;
          amiPolarity *= -1;
          levels.push(val, val);
        } else {
          levels.push(0, 0);
        }
        break;
      case 'manchester':
        if (bit === 1) {
          levels.push(amplitude, -amplitude);
        } else {
          levels.push(-amplitude, amplitude);
        }
        break;
    }
  }
  return levels;
}

interface LineCodeMetrics {
  codeId: LineCodeId;
  dcMean: number;
  transitions: number;
  maxFlatRunTb: number;
  clockStatus: 'Strong' | 'Moderate' | 'Weak';
}

function computeLineCodeMetrics(
  bits: number[],
  code: LineCodeId,
  amplitude: number
): LineCodeMetrics {
  const halfLevels = encodeHalfBitLevels(bits, code, amplitude);
  if (halfLevels.length === 0) {
    return { codeId: code, dcMean: 0, transitions: 0, maxFlatRunTb: 0, clockStatus: 'Weak' };
  }

  let sum = 0;
  let transitions = 0;
  let currentRun = 1;
  let maxRunHalves = 1;

  for (let i = 0; i < halfLevels.length; i++) {
    const v = halfLevels[i];
    sum += v;
    if (i > 0) {
      if (Math.abs(v - halfLevels[i - 1]) > 1e-9) {
        transitions += 1;
        currentRun = 1;
      } else {
        currentRun += 1;
        if (currentRun > maxRunHalves) maxRunHalves = currentRun;
      }
    }
  }

  const maxFlatRunTb = maxRunHalves * 0.5;
  let clockStatus: 'Strong' | 'Moderate' | 'Weak' = 'Strong';
  if (maxFlatRunTb >= 3) clockStatus = 'Weak';
  else if (maxFlatRunTb >= 1.5) clockStatus = 'Moderate';

  return {
    codeId: code,
    dcMean: sum / halfLevels.length,
    transitions,
    maxFlatRunTb,
    clockStatus,
  };
}

function sinc(z: number): number {
  if (Math.abs(z) < 1e-9) return 1;
  return Math.sin(Math.PI * z) / (Math.PI * z);
}

function rectSpectrumMag(fT: number): number {
  return Math.abs(sinc(fT));
}

function raisedCosinePulse(u: number, alpha: number): number {
  const s = sinc(u);
  if (alpha <= 1e-6) return s;
  const denom = 1 - Math.pow(2 * alpha * u, 2);
  if (Math.abs(denom) < 1e-6) {
    return (Math.PI / 4) * sinc(1 / (2 * alpha));
  }
  return (s * Math.cos(Math.PI * alpha * u)) / denom;
}

function raisedCosineSpectrumMag(fT: number, alpha: number): number {
  const af = Math.abs(fT);
  const f1 = (1 - alpha) / 2;
  const f2 = (1 + alpha) / 2;
  if (af <= f1 + 1e-9) return 1;
  if (alpha <= 1e-6 || af >= f2 - 1e-9) return 0;
  return 0.5 * (1 + Math.cos((Math.PI / alpha) * (af - f1)));
}

function bitsToSymbolAmplitudes(
  bits: number[],
  scheme: SymbolScheme,
  amplitude: number
): number[] {
  let amiPolarity = 1;
  return bits.map((b) => {
    if (scheme === 'polar-nrz') return b ? amplitude : -amplitude;
    if (scheme === 'unipolar-nrz') return b ? amplitude : 0;
    if (b === 1) {
      const val = amiPolarity * amplitude;
      amiPolarity *= -1;
      return val;
    }
    return 0;
  });
}

function evaluateCompositePulseShaped(
  u: number,
  symbols: number[],
  pulseType: 'rect' | 'rc',
  alpha: number
): number {
  let sum = 0;
  for (let k = 0; k < symbols.length; k++) {
    const dt = u - (k + 0.5);
    if (pulseType === 'rect') {
      if (Math.abs(dt) < 0.5) sum += symbols[k];
    } else {
      sum += symbols[k] * raisedCosinePulse(dt, alpha);
    }
  }
  return sum;
}

const CHART_LEFT = 64;
const CHART_RIGHT = 744;
const CHART_WIDTH = CHART_RIGHT - CHART_LEFT;
const ROW_HEIGHT = 60;
const ROW_GAP = 12;
const TOP_PAD = 10;

function buildStepPath(
  halfLevels: number[],
  amplitude: number,
  yCenter: number,
  yScale: number
): string {
  if (halfLevels.length === 0) return '';
  const nBits = halfLevels.length / 2;
  const stepX = CHART_WIDTH / (nBits * 2);

  const valToY = (v: number) => yCenter - (amplitude > 0 ? v / amplitude : 0) * yScale;

  let d = `M ${CHART_LEFT} ${valToY(halfLevels[0]).toFixed(2)}`;
  for (let i = 0; i < halfLevels.length; i++) {
    const xEnd = CHART_LEFT + (i + 1) * stepX;
    const y = valToY(halfLevels[i]);
    d += ` L ${xEnd.toFixed(2)} ${y.toFixed(2)}`;
    if (i + 1 < halfLevels.length && Math.abs(halfLevels[i + 1] - halfLevels[i]) > 1e-9) {
      d += ` L ${xEnd.toFixed(2)} ${valToY(halfLevels[i + 1]).toFixed(2)}`;
    }
  }
  return d;
}

// ============================================================================
// Tab 1: Synchronized Line Coding Waveforms Lab
// ============================================================================

const LineCodingLab: React.FC<{
  bits: number[];
  onToggleBit: (index: number) => void;
  amplitude: number;
  sweepTime: number | null;
  selectedCode: LineCodeId;
  onSelectCode: (id: LineCodeId) => void;
  showMidBitGuides: boolean;
  onToggleMidBitGuides: (next: boolean) => void;
  isGridVisible: boolean;
}> = ({
  bits,
  onToggleBit,
  amplitude,
  sweepTime,
  selectedCode,
  onSelectCode,
  showMidBitGuides,
  onToggleMidBitGuides,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = useMemo(() => getCanvasTheme(isDark), [isDark]);
  const [hoveredBit, setHoveredBit] = useState<number | null>(null);

  const nBits = bits.length;
  const bitWidth = CHART_WIDTH / nBits;

  const waveforms = useMemo(() => {
    return LINE_CODES.map((meta) => ({
      meta,
      traceColor: isDark ? meta.darkColor : meta.color,
      halfLevels: encodeHalfBitLevels(bits, meta.id, amplitude),
      metrics: computeLineCodeMetrics(bits, meta.id, amplitude),
    }));
  }, [bits, amplitude, isDark]);

  const activeTime =
    sweepTime !== null ? sweepTime : hoveredBit !== null ? hoveredBit + 0.5 : null;
  const activeBitIndex =
    activeTime !== null ? Math.min(nBits - 1, Math.max(0, Math.floor(activeTime))) : null;
  const activeHalfIndex =
    activeTime !== null
      ? Math.min(nBits * 2 - 1, Math.max(0, Math.floor(activeTime * 2)))
      : null;

  const totalSvgHeight =
    TOP_PAD + LINE_CODES.length * ROW_HEIGHT + (LINE_CODES.length - 1) * ROW_GAP + 28;
  const activeEntry = waveforms.find((w) => w.meta.id === selectedCode) ?? waveforms[0];
  const activeMeta = activeEntry.meta;
  const activeMetrics = activeEntry.metrics;

  return (
    <div className="space-y-4">
      {/* Main Waveform Stack Container */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-[#E6E4DD]">
          <div className="min-w-0">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
              Synchronized Line-Coded Waveforms (5 Formats)
            </h2>
            <p className="text-[11px] font-mono text-[#75736E] mt-0.5">
              Click any bit header to flip 0 / 1, or click a waveform lane to inspect its metrics.
            </p>
          </div>
          <label className="flex items-center gap-2 text-[11px] font-mono text-[#585651] cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={showMidBitGuides}
              onChange={(e) => onToggleMidBitGuides(e.target.checked)}
              className="accent-[#C85A32] rounded"
            />
            <span>Mid-bit (Tb/2) guides</span>
          </label>
        </div>

        <div className="w-full overflow-x-auto">
          <div className="min-w-[640px] bg-[#FAF9F6] rounded-md border border-[#E6E4DD] p-2.5">
            {/* Interactive Bit Strip aligned directly over waveform bit slots */}
            <div
              className="grid items-center mb-1.5"
              style={{
                paddingLeft: `${(CHART_LEFT / 780) * 100}%`,
                paddingRight: `${((780 - CHART_RIGHT) / 780) * 100}%`,
                gridTemplateColumns: `repeat(${nBits}, minmax(0, 1fr))`,
              }}
            >
              {bits.map((bit, idx) => {
                const isActive = activeBitIndex === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onToggleBit(idx)}
                    onMouseEnter={() => setHoveredBit(idx)}
                    onMouseLeave={() => setHoveredBit(null)}
                    title={`Bit ${idx}: ${bit} (click to flip)`}
                    className={`mx-0.5 py-1 rounded border text-center font-mono text-xs font-bold transition-colors cursor-pointer ${
                      bit === 1
                        ? isActive
                          ? 'bg-[#C85A32] text-white border-[#C85A32]'
                          : 'bg-[#FBF4F0] text-[#C85A32] border-[#C85A32]/35 hover:bg-[#C85A32]/15'
                        : isActive
                        ? 'bg-[#1A1917] text-white border-[#1A1917]'
                        : 'bg-white text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
                    }`}
                  >
                    {bit}
                  </button>
                );
              })}
            </div>

            <svg
              viewBox={`0 0 780 ${totalSvgHeight}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label="Synchronized multi-format baseband line coding waveforms"
            >
              {/* Active bit column highlight */}
              {activeBitIndex !== null && (
                <rect
                  x={CHART_LEFT + activeBitIndex * bitWidth}
                  y={0}
                  width={bitWidth}
                  height={totalSvgHeight - 24}
                  fill={isDark ? 'rgba(226, 115, 74, 0.12)' : 'rgba(200, 90, 50, 0.08)'}
                />
              )}

              {/* Bit boundary vertical gridlines & Tb ticks */}
              {Array.from({ length: nBits + 1 }).map((_, i) => {
                const x = CHART_LEFT + i * bitWidth;
                return (
                  <g key={`grid-${i}`}>
                    {isGridVisible && (
                      <line
                        x1={x}
                        y1={TOP_PAD}
                        x2={x}
                        y2={totalSvgHeight - 24}
                        stroke={palette.gridMajor}
                        strokeWidth={1}
                      />
                    )}
                    <text
                      x={x}
                      y={totalSvgHeight - 8}
                      textAnchor="middle"
                      fill={palette.inkMuted}
                      className="font-mono text-[10.5px]"
                    >
                      {i}
                    </text>
                  </g>
                );
              })}

              {/* Mid-bit (Tb/2) guides */}
              {isGridVisible &&
                showMidBitGuides &&
                Array.from({ length: nBits }).map((_, i) => (
                  <line
                    key={`mid-${i}`}
                    x1={CHART_LEFT + (i + 0.5) * bitWidth}
                    y1={TOP_PAD}
                    x2={CHART_LEFT + (i + 0.5) * bitWidth}
                    y2={totalSvgHeight - 24}
                    stroke={palette.gridMinor}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                ))}

              {/* 5 Waveform Lanes */}
              {waveforms.map(({ meta, traceColor, halfLevels }, rowIdx) => {
                const rowTop = TOP_PAD + rowIdx * (ROW_HEIGHT + ROW_GAP);
                const yCenter = rowTop + ROW_HEIGHT / 2;
                const yScale = ROW_HEIGHT * 0.36;
                const isSelected = meta.id === selectedCode;
                const pathD = buildStepPath(halfLevels, amplitude, yCenter, yScale);

                const cursorVoltage =
                  activeHalfIndex !== null ? halfLevels[activeHalfIndex] : null;
                const cursorY =
                  cursorVoltage !== null
                    ? yCenter - (amplitude > 0 ? cursorVoltage / amplitude : 0) * yScale
                    : null;

                return (
                  <g
                    key={meta.id}
                    onClick={() => onSelectCode(meta.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={2}
                      y={rowTop - 3}
                      width={776}
                      height={ROW_HEIGHT + 6}
                      rx={4}
                      fill={
                        isSelected
                          ? isDark
                            ? 'rgba(255,255,255,0.04)'
                            : 'rgba(255,255,255,0.75)'
                          : 'transparent'
                      }
                      stroke={isSelected ? palette.gridMajor : 'transparent'}
                      strokeWidth={1}
                    />
                    <rect
                      x={4}
                      y={rowTop + 4}
                      width={3}
                      height={ROW_HEIGHT - 8}
                      rx={1.5}
                      fill={traceColor}
                      opacity={isSelected ? 1 : 0.65}
                    />
                    <text
                      x={12}
                      y={yCenter - 5}
                      fill={isSelected ? palette.ink : palette.inkSecondary}
                      className="font-mono text-[10.5px] font-bold"
                    >
                      {meta.shortName}
                    </text>
                    <text
                      x={12}
                      y={yCenter + 9}
                      fill={palette.inkMuted}
                      className="font-mono text-[9.5px]"
                    >
                      {meta.levelsLabel}
                    </text>

                    {/* +A, 0, -A reference rails */}
                    <line
                      x1={CHART_LEFT}
                      y1={yCenter - yScale}
                      x2={CHART_RIGHT}
                      y2={yCenter - yScale}
                      stroke={palette.gridMinor}
                      strokeWidth={1}
                    />
                    <line
                      x1={CHART_LEFT}
                      y1={yCenter}
                      x2={CHART_RIGHT}
                      y2={yCenter}
                      stroke={palette.axisMuted}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                    />
                    <line
                      x1={CHART_LEFT}
                      y1={yCenter + yScale}
                      x2={CHART_RIGHT}
                      y2={yCenter + yScale}
                      stroke={palette.gridMinor}
                      strokeWidth={1}
                    />

                    <text
                      x={CHART_LEFT - 6}
                      y={yCenter - yScale + 3}
                      textAnchor="end"
                      fill={palette.inkMuted}
                      className="font-mono text-[8.5px]"
                    >
                      +A
                    </text>
                    <text
                      x={CHART_LEFT - 6}
                      y={yCenter + 3}
                      textAnchor="end"
                      fill={palette.inkMuted}
                      className="font-mono text-[8.5px]"
                    >
                      0
                    </text>
                    <text
                      x={CHART_LEFT - 6}
                      y={yCenter + yScale + 3}
                      textAnchor="end"
                      fill={palette.inkMuted}
                      className="font-mono text-[8.5px]"
                    >
                      −A
                    </text>

                    <path
                      d={pathD}
                      fill="none"
                      stroke={traceColor}
                      strokeWidth={isSelected ? 2.6 : 1.9}
                      strokeLinejoin="miter"
                      opacity={isSelected ? 1 : 0.85}
                    />

                    {activeTime !== null && cursorY !== null && cursorVoltage !== null && (
                      <g>
                        <circle
                          cx={CHART_LEFT + activeTime * bitWidth}
                          cy={cursorY}
                          r={3.5}
                          fill={traceColor}
                          stroke={palette.halo}
                          strokeWidth={1.5}
                        />
                        <text
                          x={CHART_RIGHT + 6}
                          y={yCenter + 3}
                          fill={palette.ink}
                          className="font-mono text-[10px] font-semibold"
                        >
                          {cursorVoltage > 0
                            ? `+${cursorVoltage.toFixed(1)}`
                            : cursorVoltage.toFixed(1)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Vertical sweep / hover cursor */}
              {activeTime !== null && (
                <line
                  x1={CHART_LEFT + activeTime * bitWidth}
                  y1={TOP_PAD}
                  x2={CHART_LEFT + activeTime * bitWidth}
                  y2={totalSvgHeight - 24}
                  stroke={palette.ink}
                  strokeWidth={1.25}
                  strokeDasharray="4 2"
                />
              )}

              <text
                x={(CHART_LEFT + CHART_RIGHT) / 2}
                y={totalSvgHeight - 6}
                textAnchor="middle"
                fill={palette.inkMuted}
                className="font-mono text-[10px] font-medium"
              >
                Bit intervals (Tb)
              </text>
            </svg>
          </div>
        </div>
      </div>

      {/* Selected Code Telemetry + Live Bitstream Comparison Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-5 bg-white rounded-lg border border-[#E6E4DD] p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: activeEntry.traceColor }}
                />
                <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
                  {activeMeta.name}
                </h3>
              </div>
              <span className="font-mono text-[11px] text-[#75736E]">
                Levels: {activeMeta.levelsLabel}
              </span>
            </div>
            <p className="text-xs text-[#585651] leading-relaxed mb-3">{activeMeta.ruleSummary}</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[#E6E4DD] text-xs">
            <div className="p-2 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
              <div className="text-[10.5px] font-mono text-[#75736E]">Measured DC Mean</div>
              <div className="font-mono font-bold text-[#1A1917] text-sm mt-0.5 tabular-nums">
                {activeMetrics.dcMean >= 0 ? '+' : ''}
                {activeMetrics.dcMean.toFixed(2)} V
              </div>
            </div>
            <div className="p-2 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
              <div className="text-[10.5px] font-mono text-[#75736E]">Level Transitions</div>
              <div className="font-mono font-bold text-[#1A1917] text-sm mt-0.5 tabular-nums">
                {activeMetrics.transitions}
              </div>
            </div>
            <div className="p-2 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
              <div className="text-[10.5px] font-mono text-[#75736E]">Longest Constant Run</div>
              <div className="font-mono font-bold text-[#1A1917] text-sm mt-0.5 tabular-nums">
                {activeMetrics.maxFlatRunTb.toFixed(1)} Tb
              </div>
            </div>
            <div className="p-2 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
              <div className="text-[10.5px] font-mono text-[#75736E]">Timing Recovery</div>
              <div className="font-semibold text-xs mt-1">
                {activeMetrics.clockStatus === 'Strong' && (
                  <span className="text-[#059669]">Strong (Self-clocking)</span>
                )}
                {activeMetrics.clockStatus === 'Moderate' && (
                  <span className="text-[#D97706]">Moderate</span>
                )}
                {activeMetrics.clockStatus === 'Weak' && (
                  <span className="text-[#DC2626]">Weak (Long run)</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 bg-white rounded-lg border border-[#E6E4DD] p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#E6E4DD]">
              <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
                Live Bitstream Metrics ({bits.join('')})
              </h3>
              <span className="text-[11px] font-mono text-[#75736E]">Click row to highlight</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E4DD] text-[#75736E] font-mono text-[10.5px] text-left">
                    <th className="py-1.5 pr-2 font-semibold">Line Code</th>
                    <th className="py-1.5 px-2 font-semibold text-right">DC (V)</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Edges</th>
                    <th className="py-1.5 pl-2 font-semibold text-right">Max Run</th>
                  </tr>
                </thead>
                <tbody>
                  {waveforms.map(({ meta, traceColor, metrics }) => {
                    const isSelected = meta.id === selectedCode;
                    return (
                      <tr
                        key={meta.id}
                        onClick={() => onSelectCode(meta.id)}
                        className={`border-b border-[#E6E4DD]/60 last:border-0 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#FBF4F0] font-semibold'
                            : 'hover:bg-[#FAF9F6]'
                        }`}
                      >
                        <td className="py-2 pr-2 text-[#1A1917] whitespace-nowrap font-mono text-[11px]">
                          <span
                            className="inline-block w-2 h-2 mr-2 rounded-sm align-middle"
                            style={{ backgroundColor: traceColor }}
                          />
                          {meta.shortName}
                        </td>
                        <td className="py-2 px-2 font-mono text-right text-[#585651] tabular-nums">
                          {metrics.dcMean >= 0 ? '+' : ''}
                          {metrics.dcMean.toFixed(2)}
                        </td>
                        <td className="py-2 px-2 font-mono text-right text-[#585651] tabular-nums">
                          {metrics.transitions}
                        </td>
                        <td className="py-2 pl-2 font-mono text-right text-[#585651] tabular-nums">
                          {metrics.maxFlatRunTb.toFixed(1)} Tb
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-[#75736E] mt-2.5 leading-snug">
            Tip: Try the <strong className="text-[#1A1917]">Long Zero Run (10000001)</strong> preset to see how Unipolar NRZ, Unipolar RZ, and AMI lose transitions while Manchester keeps a mid-bit clock edge.
          </p>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Tab 2: Pulse Shaping & Bandwidth Lab
// ============================================================================

const PulseShapingLab: React.FC<{
  bits: number[];
  onToggleBit: (index: number) => void;
  amplitude: number;
  alpha: number;
  onChangeAlpha: (alpha: number) => void;
  scheme: SymbolScheme;
  onChangeScheme: (scheme: SymbolScheme) => void;
  visibility: VisibilityMode;
  onChangeVisibility: (mode: VisibilityMode) => void;
  isGridVisible: boolean;
}> = ({
  bits,
  onToggleBit,
  amplitude,
  alpha,
  onChangeAlpha,
  scheme,
  onChangeScheme,
  visibility,
  onChangeVisibility,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = useMemo(() => getCanvasTheme(isDark), [isDark]);

  const rectStroke = isDark ? '#60A5FA' : '#1e3a8a';
  const rcStroke = isDark ? '#E2734A' : '#C85A32';
  const rcAccent = isDark ? '#FBBF24' : '#B54E28';

  const symbols = useMemo(
    () => bitsToSymbolAmplitudes(bits, scheme, amplitude),
    [bits, scheme, amplitude]
  );

  const timeCurve = useMemo(() => {
    const w = 440;
    const h = 172;
    const left = 36;
    const right = 424;
    const top = 16;
    const bottom = 140;
    const yZero = 114;
    const yOne = 28;

    const toX = (u: number) => left + ((u + 3) / 6) * (right - left);
    const toY = (val: number) => yZero - val * (yZero - yOne);

    const rectPts = [
      `${toX(-3).toFixed(1)},${toY(0).toFixed(1)}`,
      `${toX(-0.5).toFixed(1)},${toY(0).toFixed(1)}`,
      `${toX(-0.5).toFixed(1)},${toY(1).toFixed(1)}`,
      `${toX(0.5).toFixed(1)},${toY(1).toFixed(1)}`,
      `${toX(0.5).toFixed(1)},${toY(0).toFixed(1)}`,
      `${toX(3).toFixed(1)},${toY(0).toFixed(1)}`,
    ].join(' ');

    const rcPts: string[] = [];
    for (let i = 0; i <= 220; i++) {
      const u = -3 + (i / 220) * 6;
      rcPts.push(`${toX(u).toFixed(1)},${toY(raisedCosinePulse(u, alpha)).toFixed(1)}`);
    }

    const zeroTicks = [-3, -2, -1, 0, 1, 2, 3].map((u) => ({ u, x: toX(u) }));
    return {
      w,
      h,
      left,
      right,
      top,
      bottom,
      yZero,
      yOne,
      rectPts,
      rcPts: rcPts.join(' '),
      zeroTicks,
      toX,
      toY,
    };
  }, [alpha]);

  const freqCurve = useMemo(() => {
    const w = 440;
    const h = 172;
    const left = 36;
    const right = 424;
    const top = 16;
    const bottom = 140;
    const yZero = 132;
    const yPeak = 28;

    const toX = (fT: number) => left + ((fT + 2.2) / 4.4) * (right - left);
    const toY = (val: number) => yZero - val * (yZero - yPeak);

    const rectPts: string[] = [];
    const rcPts: string[] = [];
    for (let i = 0; i <= 260; i++) {
      const fT = -2.2 + (i / 260) * 4.4;
      rectPts.push(`${toX(fT).toFixed(1)},${toY(rectSpectrumMag(fT)).toFixed(1)}`);
      rcPts.push(`${toX(fT).toFixed(1)},${toY(raisedCosineSpectrumMag(fT, alpha)).toFixed(1)}`);
    }

    const cutoffFT = (1 + alpha) / 2;
    const fTicks = [-2, -1, 0, 1, 2].map((f) => ({ f, x: toX(f) }));

    return {
      w,
      h,
      left,
      right,
      top,
      bottom,
      yZero,
      yPeak,
      rectPts: rectPts.join(' '),
      rcPts: rcPts.join(' '),
      cutoffFT,
      xCutPos: toX(cutoffFT),
      xCutNeg: toX(-cutoffFT),
      fTicks,
    };
  }, [alpha]);

  const compositeCurve = useMemo(() => {
    const n = bits.length;
    const w = 900;
    const h = 176;
    const left = 46;
    const right = 882;
    const yCenter = 88;
    const yScale = 52;

    const toX = (u: number) => left + (u / n) * (right - left);
    const toY = (v: number) => yCenter - (amplitude > 0 ? v / amplitude : 0) * yScale;

    const rectPts: string[] = [];
    const rcPts: string[] = [];
    const steps = n * 48;

    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * n;
      rectPts.push(
        `${toX(u).toFixed(1)},${toY(evaluateCompositePulseShaped(u, symbols, 'rect', alpha)).toFixed(1)}`
      );
      rcPts.push(
        `${toX(u).toFixed(1)},${toY(evaluateCompositePulseShaped(u, symbols, 'rc', alpha)).toFixed(1)}`
      );
    }

    const sampleDots = symbols.map((sym, k) => ({
      k,
      x: toX(k + 0.5),
      y: toY(sym),
    }));

    return {
      w,
      h,
      left,
      right,
      yCenter,
      yScale,
      n,
      rectPts: rectPts.join(' '),
      rcPts: rcPts.join(' '),
      sampleDots,
      toX,
    };
  }, [bits.length, symbols, amplitude, alpha]);

  const rcBandwidthNormalized = ((1 + alpha) / 2).toFixed(3);
  const rcBandwidthPct = Math.round(((1 + alpha) / 2) * 100);

  return (
    <div className="space-y-4">
      {/* Pulse Shaping Inline Parameter Bar */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-4">
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="alpha-slider" className="font-semibold text-[#1A1917]">
                Raised-Cosine Roll-off (α)
              </label>
              <span className="font-mono font-bold text-[#C85A32] tabular-nums">
                α = {alpha.toFixed(2)}
              </span>
            </div>
            <input
              id="alpha-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => onChangeAlpha(parseFloat(e.target.value))}
              className="w-full cursor-pointer accent-[#C85A32]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#75736E] mt-0.5">
              <span>0.00 (sinc)</span>
              <span>0.35 (slide)</span>
              <span>1.00 (100% excess)</span>
            </div>
          </div>

          <div className="md:col-span-3">
            <div className="text-[11px] font-semibold text-[#1A1917] mb-1.5">
              Baseband Symbol Mapping
            </div>
            <div className="flex items-center gap-1 bg-[#FAF9F6] border border-[#E6E4DD] p-1 rounded-md">
              {(
                [
                  { id: 'polar-nrz', label: 'Polar ±A' },
                  { id: 'unipolar-nrz', label: 'Uni 0/+A' },
                  { id: 'bipolar-ami', label: 'AMI 0/±A' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeScheme(opt.id)}
                  className={`flex-1 py-1 px-1.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap cursor-pointer ${
                    scheme === opt.id
                      ? 'bg-white text-[#1A1917] font-bold shadow-2xs border border-[#E6E4DD]'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-3">
            <div className="text-[11px] font-semibold text-[#1A1917] mb-1.5">Display Mode</div>
            <div className="flex items-center gap-1 bg-[#FAF9F6] border border-[#E6E4DD] p-1 rounded-md">
              {(
                [
                  { id: 'both', label: 'Compare' },
                  { id: 'rect', label: 'Rect' },
                  { id: 'rc', label: 'Raised-Cos' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeVisibility(opt.id)}
                  className={`flex-1 py-1 px-1.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap cursor-pointer ${
                    visibility === opt.id
                      ? 'bg-[#C85A32] text-white font-bold shadow-2xs'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2 md:text-right border-t md:border-t-0 md:border-l border-[#E6E4DD] pt-2 md:pt-0 md:pl-4">
            <div className="text-[10.5px] font-mono text-[#75736E]">RC Cutoff Bandwidth</div>
            <div className="font-mono text-sm font-bold text-[#C85A32] tabular-nums">
              {rcBandwidthNormalized} / T
            </div>
            <div className="text-[10.5px] font-mono text-[#585651]">
              {rcBandwidthPct}% of rect main lobe
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side Single Pulse Time Domain & Magnitude Spectrum */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Time Domain Single Pulse */}
        <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD]">
            <div>
              <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
                Single Pulse: Time Domain g(t/T)
              </h3>
              <p className="text-[11px] font-mono text-[#75736E]">
                Zero crossings at integer t/T prevent inter-symbol interference.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
              {visibility !== 'rc' && (
                <span className="flex items-center gap-1.5 text-[#585651]">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: rectStroke }}
                  />
                  Rect
                </span>
              )}
              {visibility !== 'rect' && (
                <span className="flex items-center gap-1.5 text-[#585651]">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: rcStroke }}
                  />
                  Raised-Cos
                </span>
              )}
            </div>
          </div>

          <div className="bg-[#FAF9F6] rounded-md border border-[#E6E4DD] p-2">
            <svg viewBox={`0 0 ${timeCurve.w} ${timeCurve.h}`} className="w-full h-auto block select-none">
              {timeCurve.zeroTicks.map((t) => (
                <g key={`utick-${t.u}`}>
                  {isGridVisible && (
                    <line
                      x1={t.x}
                      y1={timeCurve.top}
                      x2={t.x}
                      y2={timeCurve.bottom}
                      stroke={t.u === 0 ? palette.gridMajor : palette.gridMinor}
                      strokeWidth={1}
                    />
                  )}
                  <text
                    x={t.x}
                    y={timeCurve.bottom + 14}
                    textAnchor="middle"
                    fill={palette.inkMuted}
                    className="font-mono text-[10px]"
                  >
                    {t.u}
                  </text>
                </g>
              ))}
              <line
                x1={timeCurve.left}
                y1={timeCurve.yZero}
                x2={timeCurve.right}
                y2={timeCurve.yZero}
                stroke={palette.axisMuted}
                strokeWidth={1}
              />
              <text
                x={timeCurve.left - 6}
                y={timeCurve.yZero + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                0
              </text>
              <text
                x={timeCurve.left - 6}
                y={timeCurve.yOne + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                1
              </text>
              <line
                x1={timeCurve.left}
                y1={timeCurve.yOne}
                x2={timeCurve.right}
                y2={timeCurve.yOne}
                stroke={palette.gridMinor}
                strokeWidth={1}
                strokeDasharray="3 3"
              />

              {visibility !== 'rc' && (
                <polyline
                  points={timeCurve.rectPts}
                  fill="none"
                  stroke={rectStroke}
                  strokeWidth={2}
                  strokeDasharray={visibility === 'both' ? '5 3' : undefined}
                />
              )}
              {visibility !== 'rect' && (
                <>
                  <polyline
                    points={timeCurve.rcPts}
                    fill="none"
                    stroke={rcStroke}
                    strokeWidth={2.4}
                  />
                  {[-2, -1, 0, 1, 2].map((u) => (
                    <circle
                      key={`zdot-${u}`}
                      cx={timeCurve.toX(u)}
                      cy={timeCurve.toY(u === 0 ? 1 : 0)}
                      r={3}
                      fill={rcStroke}
                      stroke={palette.halo}
                      strokeWidth={1.2}
                    />
                  ))}
                </>
              )}
              <text
                x={(timeCurve.left + timeCurve.right) / 2}
                y={timeCurve.h - 2}
                textAnchor="middle"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                Normalized time (t / T)
              </text>
            </svg>
          </div>
        </div>

        {/* Magnitude Spectrum */}
        <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD]">
            <div>
              <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
                Magnitude Spectrum |G(f)| / T
              </h3>
              <p className="text-[11px] font-mono text-[#75736E]">
                Rect has |sinc(fT)| sidelobes; RC is zero for |fT| &gt; {freqCurve.cutoffFT.toFixed(2)}.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
              {visibility !== 'rc' && (
                <span className="flex items-center gap-1.5 text-[#585651]">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: rectStroke }}
                  />
                  T|sinc(fT)|
                </span>
              )}
              {visibility !== 'rect' && (
                <span className="flex items-center gap-1.5 text-[#585651]">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: rcStroke }}
                  />
                  G_RC(f)
                </span>
              )}
            </div>
          </div>

          <div className="bg-[#FAF9F6] rounded-md border border-[#E6E4DD] p-2">
            <svg viewBox={`0 0 ${freqCurve.w} ${freqCurve.h}`} className="w-full h-auto block select-none">
              {freqCurve.fTicks.map((t) => (
                <g key={`ftick-${t.f}`}>
                  {isGridVisible && (
                    <line
                      x1={t.x}
                      y1={freqCurve.top}
                      x2={t.x}
                      y2={freqCurve.bottom}
                      stroke={t.f === 0 ? palette.gridMajor : palette.gridMinor}
                      strokeWidth={1}
                    />
                  )}
                  <text
                    x={t.x}
                    y={freqCurve.bottom + 14}
                    textAnchor="middle"
                    fill={palette.inkMuted}
                    className="font-mono text-[10px]"
                  >
                    {t.f}
                  </text>
                </g>
              ))}

              {visibility !== 'rect' && (
                <>
                  <line
                    x1={freqCurve.xCutPos}
                    y1={freqCurve.top + 4}
                    x2={freqCurve.xCutPos}
                    y2={freqCurve.yZero}
                    stroke={rcAccent}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={freqCurve.xCutNeg}
                    y1={freqCurve.top + 4}
                    x2={freqCurve.xCutNeg}
                    y2={freqCurve.yZero}
                    stroke={rcAccent}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={freqCurve.xCutPos + 4}
                    y={freqCurve.top + 14}
                    fill={rcStroke}
                    className="font-mono text-[9.5px] font-semibold"
                  >
                    +{freqCurve.cutoffFT.toFixed(2)}
                  </text>
                </>
              )}

              <line
                x1={freqCurve.left}
                y1={freqCurve.yZero}
                x2={freqCurve.right}
                y2={freqCurve.yZero}
                stroke={palette.axisMuted}
                strokeWidth={1}
              />
              <text
                x={freqCurve.left - 6}
                y={freqCurve.yZero + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                0
              </text>
              <text
                x={freqCurve.left - 6}
                y={freqCurve.yPeak + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                T
              </text>

              {visibility !== 'rc' && (
                <polyline
                  points={freqCurve.rectPts}
                  fill="none"
                  stroke={rectStroke}
                  strokeWidth={2}
                  strokeDasharray={visibility === 'both' ? '5 3' : undefined}
                />
              )}
              {visibility !== 'rect' && (
                <polyline
                  points={freqCurve.rcPts}
                  fill="none"
                  stroke={rcStroke}
                  strokeWidth={2.4}
                />
              )}

              <text
                x={(freqCurve.left + freqCurve.right) / 2}
                y={freqCurve.h - 2}
                textAnchor="middle"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                Normalized frequency (fT)
              </text>
            </svg>
          </div>
        </div>
      </div>

      {/* Composite Pulse-Shaped Baseband Waveform */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-[#E6E4DD]">
          <div>
            <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
              Pulse-Shaped Baseband Signal: x_BB(t) = Σ a_k g(t − kT)
            </h3>
            <p className="text-[11px] font-mono text-[#75736E]">
              Click any bit chip to flip it. Terracotta dots mark symbol centers (k + 0.5)T where raised-cosine pulses achieve zero ISI.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
            {visibility !== 'rc' && (
              <span className="flex items-center gap-1.5 text-[#585651]">
                <span
                  className="w-3 h-0.5 inline-block"
                  style={{ backgroundColor: rectStroke }}
                />
                Rectangular
              </span>
            )}
            {visibility !== 'rect' && (
              <span className="flex items-center gap-1.5 text-[#585651]">
                <span
                  className="w-3 h-0.5 inline-block"
                  style={{ backgroundColor: rcStroke }}
                />
                Raised-Cosine (α={alpha.toFixed(2)})
              </span>
            )}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <div className="min-w-[640px] bg-[#FAF9F6] rounded-md border border-[#E6E4DD] p-2.5">
            <div
              className="grid items-center mb-1.5"
              style={{
                paddingLeft: `${(compositeCurve.left / compositeCurve.w) * 100}%`,
                paddingRight: `${((compositeCurve.w - compositeCurve.right) / compositeCurve.w) * 100}%`,
                gridTemplateColumns: `repeat(${bits.length}, minmax(0, 1fr))`,
              }}
            >
              {bits.map((bit, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onToggleBit(idx)}
                  className={`mx-0.5 py-1 rounded border text-center font-mono text-xs font-bold transition-colors cursor-pointer ${
                    bit === 1
                      ? 'bg-[#FBF4F0] text-[#C85A32] border-[#C85A32]/35 hover:bg-[#C85A32]/15'
                      : 'bg-white text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
                  }`}
                >
                  {bit}{' '}
                  <span className="text-[10px] font-normal text-[#75736E]">
                    ({symbols[idx] > 0 ? `+${symbols[idx].toFixed(1)}` : symbols[idx].toFixed(1)})
                  </span>
                </button>
              ))}
            </div>

            <svg viewBox={`0 0 ${compositeCurve.w} ${compositeCurve.h}`} className="w-full h-auto block select-none">
              {Array.from({ length: compositeCurve.n + 1 }).map((_, i) => {
                const x = compositeCurve.toX(i);
                return (
                  <g key={`cgrid-${i}`}>
                    {isGridVisible && (
                      <line
                        x1={x}
                        y1={14}
                        x2={x}
                        y2={compositeCurve.h - 22}
                        stroke={palette.gridMajor}
                        strokeWidth={1}
                      />
                    )}
                    <text
                      x={x}
                      y={compositeCurve.h - 8}
                      textAnchor="middle"
                      fill={palette.inkMuted}
                      className="font-mono text-[10px]"
                    >
                      {i}T
                    </text>
                  </g>
                );
              })}

              <line
                x1={compositeCurve.left}
                y1={compositeCurve.yCenter - compositeCurve.yScale}
                x2={compositeCurve.right}
                y2={compositeCurve.yCenter - compositeCurve.yScale}
                stroke={palette.gridMinor}
                strokeWidth={1}
              />
              <line
                x1={compositeCurve.left}
                y1={compositeCurve.yCenter}
                x2={compositeCurve.right}
                y2={compositeCurve.yCenter}
                stroke={palette.axisMuted}
                strokeWidth={1}
                strokeDasharray="3 2"
              />
              <line
                x1={compositeCurve.left}
                y1={compositeCurve.yCenter + compositeCurve.yScale}
                x2={compositeCurve.right}
                y2={compositeCurve.yCenter + compositeCurve.yScale}
                stroke={palette.gridMinor}
                strokeWidth={1}
              />

              <text
                x={compositeCurve.left - 8}
                y={compositeCurve.yCenter - compositeCurve.yScale + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                +A
              </text>
              <text
                x={compositeCurve.left - 8}
                y={compositeCurve.yCenter + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                0
              </text>
              <text
                x={compositeCurve.left - 8}
                y={compositeCurve.yCenter + compositeCurve.yScale + 3}
                textAnchor="end"
                fill={palette.inkMuted}
                className="font-mono text-[10px]"
              >
                −A
              </text>

              {visibility !== 'rc' && (
                <polyline
                  points={compositeCurve.rectPts}
                  fill="none"
                  stroke={rectStroke}
                  strokeWidth={1.8}
                  strokeDasharray={visibility === 'both' ? '5 3' : undefined}
                />
              )}
              {visibility !== 'rect' && (
                <>
                  <polyline
                    points={compositeCurve.rcPts}
                    fill="none"
                    stroke={rcStroke}
                    strokeWidth={2.4}
                  />
                  {compositeCurve.sampleDots.map((dot) => (
                    <circle
                      key={`sdot-${dot.k}`}
                      cx={dot.x}
                      cy={dot.y}
                      r={3.5}
                      fill={rcStroke}
                      stroke={palette.halo}
                      strokeWidth={1.4}
                    />
                  ))}
                </>
              )}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Qualitative Performance Summary & Bandwidth Relations Section
// ============================================================================

const ComparisonSummary: React.FC<{ isDark: boolean }> = ({ isDark }) => (
  <section
    aria-label="Line Codes Performance Summary and Key Formulas"
    className="bg-white rounded-lg border border-[#E6E4DD] p-4 sm:p-5 shadow-xs"
  >
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div className="xl:col-span-8">
        <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] mb-1">
          Line Codes: Qualitative Performance Summary
        </h3>
        <p className="text-xs text-[#75736E] mb-3">
          Comparison at equal bit rate. Line codes trade off DC suppression, occupied bandwidth, and clock synchronization.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#E6E4DD] text-[#585651] font-mono text-[11px] text-left">
                <th className="py-2 pr-3 font-semibold">Line Code</th>
                <th className="py-2 px-3 font-semibold">DC Tendency</th>
                <th className="py-2 px-3 font-semibold">Bandwidth</th>
                <th className="py-2 pl-3 font-semibold">Timing Recovery</th>
              </tr>
            </thead>
            <tbody>
              {LINE_CODES.map((code) => (
                <tr key={code.id} className="border-b border-[#E6E4DD]/60 last:border-0">
                  <td className="py-2 pr-3 font-medium text-[#1A1917] whitespace-nowrap">
                    <span
                      className="inline-block w-2 h-2 mr-2 rounded-sm align-middle"
                      style={{ backgroundColor: isDark ? code.darkColor : code.color }}
                    />
                    {code.name}
                  </td>
                  <td className="py-2 px-3 text-[#585651]">{code.dcTendency}</td>
                  <td className="py-2 px-3 text-[#585651]">{code.bandwidthNote}</td>
                  <td className="py-2 pl-3 text-[#585651]">{code.timingRecovery}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-[#E6E4DD] pt-4 xl:pt-0 xl:pl-5 flex flex-col justify-between">
        <div>
          <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] mb-2.5">
            Pulse Shaping &amp; Bandwidth Relations
          </h3>
          <div className="space-y-2 text-xs">
            <div className="bg-[#FAF9F6] border border-[#E6E4DD] rounded px-3 py-2 font-mono text-[11px] text-[#1A1917]">
              x_BB(t) = Σ a_k · g(t − kT)
            </div>
            <div className="bg-[#FAF9F6] border border-[#E6E4DD] rounded px-3 py-2 font-mono text-[11px] text-[#1A1917]">
              |G_rect(f)| = T · |sinc(fT)|
            </div>
            <div className="bg-[#FAF9F6] border border-[#E6E4DD] rounded px-3 py-2 font-mono text-[11px] text-[#1A1917]">
              G_RC(f) = 0 for |f| &gt; (1 + α) / (2T)
            </div>
          </div>
        </div>
        <p className="text-[11px] text-[#75736E] mt-3 leading-relaxed">
          Rectangular pulses have sharp time edges and infinite sinc sidelobes; raised-cosine shaping trades wider time duration for strictly limited spectral bandwidth controlled by roll-off α.
        </p>
      </div>
    </div>
  </section>
);

// ============================================================================
// Module 3.4 — Baseband Line Coding & Pulse Shaping Lab (Main Shell Export)
// ============================================================================

export const Module3_4_LineCoding: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[3];
  const { isDark } = useTheme();

  // Core simulation state
  const [activeTab, setActiveTab] = useState<LabTab>('line-coding');
  const [bits, setBits] = useState<number[]>(DEFAULT_BITS);
  const [bitInput, setBitInput] = useState<string>(DEFAULT_BITS.join(''));
  const [amplitude, setAmplitude] = useState<number>(1.0);
  const [selectedCode, setSelectedCode] = useState<LineCodeId>('manchester');
  const [showMidBitGuides, setShowMidBitGuides] = useState<boolean>(true);

  // Pulse shaping tab state
  const [alpha, setAlpha] = useState<number>(0.35);
  const [scheme, setScheme] = useState<SymbolScheme>('polar-nrz');
  const [visibility, setVisibility] = useState<VisibilityMode>('both');

  // Sweep & DigitalLabShell toolbar state
  const [isSweeping, setIsSweeping] = useState<boolean>(false);
  const [sweepTime, setSweepTime] = useState<number | null>(null);
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const speedRef = useRef<number>(1);
  speedRef.current =
    speed === '0.25×'
      ? 0.25
      : speed === '0.5×'
      ? 0.5
      : speed === '2×'
      ? 2
      : speed === '4×'
      ? 4
      : 1;

  useEffect(() => {
    setBitInput(bits.join(''));
  }, [bits]);

  useEffect(() => {
    if (!isSweeping) return;
    let frameId: number;
    let lastTimestamp: number | null = null;

    const tick = (ts: number) => {
      if (lastTimestamp === null) lastTimestamp = ts;
      const dt = Math.min(0.05, (ts - lastTimestamp) / 1000);
      lastTimestamp = ts;

      setSweepTime((prev) => {
        const next = (prev === null ? 0 : prev) + dt * 1.4 * speedRef.current;
        return next >= bits.length ? 0 : next;
      });

      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isSweeping, bits.length]);

  const activeMeta = useMemo(
    () => LINE_CODES.find((c) => c.id === selectedCode) ?? LINE_CODES[0],
    [selectedCode]
  );

  const activeMetrics = useMemo(
    () => computeLineCodeMetrics(bits, selectedCode, amplitude),
    [bits, selectedCode, amplitude]
  );

  const rcBandwidthNormalized = ((1 + alpha) / 2).toFixed(3);
  const rcBandwidthPct = Math.round(((1 + alpha) / 2) * 100);

  const handleToggleBit = (index: number) => {
    setBits((prev) => prev.map((b, i) => (i === index ? (b === 1 ? 0 : 1) : b)));
  };

  const handleBitInputChange = (raw: string) => {
    const cleaned = raw.replace(/[^01]/g, '').slice(0, 12);
    setBitInput(cleaned);
    if (cleaned.length >= 2) {
      setBits(cleaned.split('').map((c) => (c === '1' ? 1 : 0)));
      if (sweepTime !== null && sweepTime >= cleaned.length) setSweepTime(0);
    }
  };

  const handleSelectPreset = (presetBits: number[]) => {
    setBits([...presetBits]);
    if (sweepTime !== null && sweepTime >= presetBits.length) setSweepTime(0);
  };

  const handleRandomize = () => {
    setBits(Array.from({ length: bits.length }, () => (Math.random() > 0.5 ? 1 : 0)));
  };

  const handleReset = () => {
    setBits([...DEFAULT_BITS]);
    setBitInput(DEFAULT_BITS.join(''));
    setAmplitude(1.0);
    setSelectedCode('manchester');
    setShowMidBitGuides(true);
    setAlpha(0.35);
    setScheme('polar-nrz');
    setVisibility('both');
    setIsSweeping(false);
    setSweepTime(null);
  };

  const handlePlaySweep = () => {
    if (activeTab !== 'line-coding') {
      setActiveTab('line-coding');
    }
    if (sweepTime === null) setSweepTime(0);
    setIsSweeping(true);
  };

  const handlePauseSweep = () => {
    setIsSweeping(false);
  };

  const handleResetSweep = () => {
    setIsSweeping(false);
    setSweepTime(null);
  };

  const playbackState: PlaybackState = isSweeping ? 'playing' : 'paused';

  const statusLabel =
    activeTab === 'line-coding'
      ? `${activeMeta.shortName} · DC ${activeMetrics.dcMean >= 0 ? '+' : ''}${activeMetrics.dcMean.toFixed(2)}V · ${activeMetrics.transitions} edges · ${activeMetrics.clockStatus} clock`
      : `RC α=${alpha.toFixed(2)} · Cutoff ${rcBandwidthNormalized}/T (${rcBandwidthPct}%)`;

  const statusTone =
    activeTab === 'line-coding' && activeMetrics.clockStatus === 'Weak'
      ? 'warning'
      : 'nominal';

  const statusIcon =
    statusTone === 'warning' ? (
      <AlertTriangle className="w-3.5 h-3.5" />
    ) : (
      <CheckCircle2 className="w-3.5 h-3.5" />
    );

  // ==========================================================================
  // Left Control Sidebar (Consistent with Modules 3.1 - 3.6)
  // ==========================================================================
  const controlSidebar = (
    <div className="space-y-3">
      {/* 01. Input Bitstream & Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-[#1A1917]">01. Input Bitstream</span>
          <button
            type="button"
            onClick={handleRandomize}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#C85A32] hover:underline cursor-pointer"
          >
            <Shuffle className="w-3 h-3" />
            <span>Random</span>
          </button>
        </div>

        <input
          id="bitstream-input"
          type="text"
          value={bitInput}
          onChange={(e) => handleBitInputChange(e.target.value)}
          placeholder="01101001"
          maxLength={12}
          aria-label="Binary bitstream input"
          className="w-full px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs font-bold tracking-widest text-[#1A1917] focus:outline-none focus:border-[#C85A32]"
        />

        <div className="grid grid-cols-2 gap-1">
          {BIT_PRESETS.map((preset) => {
            const isActive = bits.join('') === preset.bits.join('');
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.bits)}
                title={preset.label}
                className={`py-1 px-1.5 rounded text-[10px] font-mono border transition-colors cursor-pointer truncate ${
                  isActive
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* 02. Amplitude & Sweep Controls */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Signal Amplitude &amp; Sweep</div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="amp-slider" className="text-[#585651] font-medium">
              Amplitude (A)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {amplitude.toFixed(1)} V
            </span>
          </div>
          <input
            id="amp-slider"
            type="range"
            min={0.5}
            max={3.0}
            step={0.5}
            value={amplitude}
            onChange={(e) => setAmplitude(parseFloat(e.target.value))}
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        {activeTab === 'line-coding' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => (isSweeping ? handlePauseSweep() : handlePlaySweep())}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono font-bold rounded border transition-colors cursor-pointer ${
                isSweeping
                  ? 'bg-[#1A1917] text-white border-[#1A1917]'
                  : 'bg-[#C85A32] text-white border-[#C85A32] hover:bg-[#B54E28]'
              }`}
            >
              {isSweeping ? (
                <>
                  <Pause className="w-3 h-3" />
                  <span>Pause Sweep</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" />
                  <span>Play Sweep</span>
                </>
              )}
            </button>
            {sweepTime !== null && (
              <button
                type="button"
                onClick={handleResetSweep}
                className="px-2 py-1.5 text-[11px] font-mono text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] bg-[#FAF9F6] rounded cursor-pointer"
                title="Clear sweep cursor"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* 03. Context-Specific Lab Controls */}
      {activeTab === 'line-coding' ? (
        <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
          <div className="text-[11px] font-bold text-[#1A1917]">03. Active Line Code</div>
          <div className="grid grid-cols-2 gap-1">
            {LINE_CODES.map((code) => {
              const isSel = code.id === selectedCode;
              return (
                <button
                  key={code.id}
                  type="button"
                  onClick={() => setSelectedCode(code.id)}
                  className={`py-1 px-1.5 rounded text-[10.5px] font-mono border text-left flex items-center gap-1.5 transition-colors cursor-pointer truncate ${
                    isSel
                      ? 'bg-[#FBF4F0] border-[#C85A32]/50 text-[#1A1917] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: isDark ? code.darkColor : code.color }}
                  />
                  <span className="truncate">{code.shortName}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
          <div className="text-[11px] font-bold text-[#1A1917]">03. Pulse Shaping Settings</div>
          <div>
            <div className="flex justify-between text-[11px] mb-0.5">
              <label htmlFor="sidebar-alpha" className="text-[#585651] font-medium">
                Roll-off (α)
              </label>
              <span className="font-mono font-bold text-[#C85A32] tabular-nums">
                {alpha.toFixed(2)}
              </span>
            </div>
            <input
              id="sidebar-alpha"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(parseFloat(e.target.value))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'polar-nrz', label: 'Polar' },
                { id: 'unipolar-nrz', label: 'Uni' },
                { id: 'bipolar-ami', label: 'AMI' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScheme(opt.id)}
                className={`py-1 px-1 rounded text-[10px] font-mono border cursor-pointer ${
                  scheme === opt.id
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Telemetry Readouts */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Bitstream:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">{bits.length} bits</span>
        </div>
        {activeTab === 'line-coding' ? (
          <>
            <div className="flex justify-between">
              <span className="text-[#75736E]">DC Mean:</span>
              <span className="font-bold text-[#1A1917] tabular-nums">
                {activeMetrics.dcMean >= 0 ? '+' : ''}
                {activeMetrics.dcMean.toFixed(2)} V
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Transitions:</span>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {activeMetrics.transitions} edges
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Max Flat Run:</span>
              <span className="font-bold text-[#1A1917] tabular-nums">
                {activeMetrics.maxFlatRunTb.toFixed(1)} Tb
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex justify-between">
              <span className="text-[#75736E]">RC Bandwidth:</span>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {rcBandwidthNormalized} / T
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">vs Rect Lobe:</span>
              <span className="font-bold text-[#1A1917] tabular-nums">{rcBandwidthPct}%</span>
            </div>
          </>
        )}
      </div>
    </div>
  );

  // ==========================================================================
  // Main Workbench Content (Tabs + Active Simulation + Qualitative Summary)
  // ==========================================================================
  const workbenchContent = (
    <div className="space-y-4">
      {/* Simulation Mode Tab Switcher */}
      <div
        role="tablist"
        aria-label="Line coding and pulse shaping simulation sections"
        className="bg-white rounded-lg border border-[#E6E4DD] p-1.5 shadow-xs flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'line-coding'}
            onClick={() => setActiveTab('line-coding')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'line-coding'
                ? 'bg-[#C85A32] text-white font-bold shadow-2xs'
                : 'bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>1. Line Coding Waveforms</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pulse-shaping'}
            onClick={() => {
              setActiveTab('pulse-shaping');
              setIsSweeping(false);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'pulse-shaping'
                ? 'bg-[#C85A32] text-white font-bold shadow-2xs'
                : 'bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD]'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            <span>2. Pulse Shaping &amp; Bandwidth</span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-[#75736E] px-2 hidden sm:inline tabular-nums">
          Bits: {bits.join('')} · A = {amplitude.toFixed(1)} V
        </span>
      </div>

      {/* Active Tab Simulation Content */}
      {activeTab === 'line-coding' ? (
        <LineCodingLab
          bits={bits}
          onToggleBit={handleToggleBit}
          amplitude={amplitude}
          sweepTime={sweepTime}
          selectedCode={selectedCode}
          onSelectCode={setSelectedCode}
          showMidBitGuides={showMidBitGuides}
          onToggleMidBitGuides={setShowMidBitGuides}
          isGridVisible={isGridVisible}
        />
      ) : (
        <PulseShapingLab
          bits={bits}
          onToggleBit={handleToggleBit}
          amplitude={amplitude}
          alpha={alpha}
          onChangeAlpha={setAlpha}
          scheme={scheme}
          onChangeScheme={setScheme}
          visibility={visibility}
          onChangeVisibility={setVisibility}
          isGridVisible={isGridVisible}
        />
      )}

      {/* Qualitative Performance Summary & Bandwidth Relations */}
      <ComparisonSummary isDark={isDark} />
    </div>
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={statusLabel}
      statusTone={statusTone}
      statusIcon={statusIcon}
      onNavigateHome={onNavigateHome}
      onNavigateModule={onNavigateModule}
      onResetParameters={handleReset}
      controlSidebar={controlSidebar}
      workbenchContent={workbenchContent}
      playbackState={playbackState}
      onPlay={handlePlaySweep}
      onPause={handlePauseSweep}
      onResetPlayback={handleResetSweep}
      speed={speed}
      onSpeedChange={setSpeed}
      isGridVisible={isGridVisible}
      onToggleGrid={() => setIsGridVisible((v) => !v)}
      isFullscreen={isFullscreen}
      onToggleFullscreen={setIsFullscreen}
      isLiveSimulationReady={activeTab === 'line-coding'}
      toolbarTitle="3.4 Baseband Line Coding & Pulse Shaping"
      toolbarMeta={`Bits=${bits.join('')} · A=${amplitude.toFixed(1)}V · ${
        activeTab === 'line-coding' ? activeMeta.shortName : `α=${alpha.toFixed(2)}`
      }`}
      analyticalFormulaLabel="Raised-Cosine Impulse Response & Spectral Bandwidth"
      analyticalFormula={
        'g_{RC}(t) = \\operatorname{sinc}\\!\\left(\\frac{t}{T}\\right)\\frac{\\cos(\\pi \\alpha t / T)}{1 - (2\\alpha t / T)^2}, \\quad B_{RC} = \\frac{1 + \\alpha}{2T}'
      }
      keyPrinciples={[
        {
          title: 'Line Coding Trade-offs',
          body: 'Unipolar NRZ carries a positive DC bias and fails clock recovery on constant runs; Bipolar AMI removes DC on alternating 1s, while Manchester guarantees a mid-bit transition on every bit.',
        },
        {
          title: 'Zero-ISI Nyquist Pulse Shaping',
          body: 'Raised-cosine pulses cross zero at integer symbol intervals (t = ±kT) for zero ISI while confining occupied bandwidth strictly within |f| ≤ (1 + α)/(2T).',
        },
      ]}
    />
  );
};

export default Module3_4_LineCoding;
