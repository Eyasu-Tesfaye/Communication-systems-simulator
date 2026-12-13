/**
 * Tab Sections & KaTeX Formula Cards for Module 3.1 — Sampling & Aliasing Lab
 *
 * Strictly scoped to class slides:
 * 1. Sampling & Nyquist (time domain): x[n] = x(n Ts), fs >= 2W, ideal LPF reconstruction, f_alias = |f0 - fs|
 * 2. Spectrum & Aliasing (frequency domain): triangular X(f) + replicas at m*fs (m=-2..2), overlap / guard band
 * 3. Practical Sampling: Ideal, Natural, Flat-top (sample-and-hold), Anti-alias LPF demo + 5-block diagram
 */

import React from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  ArrowDown,
  Sliders,
} from 'lucide-react';
import { MathView } from '../../../components/MathView';
import { useTheme, getCanvasTheme } from '../../../context/ThemeContext';
import {
  SamplingLabConfig,
  NyquistSimulationData,
  SpectrumSimulationData,
  PracticalSimulationData,
  PracticalSamplingType,
  SamplingVerificationCheck,
} from './samplingMathEngine';
import {
  SamplingTimeDomainPlot,
  SamplingSpectrumReplicaPlot,
  PracticalSamplingPlot,
  AntiAliasSpectrumPlot,
} from './SamplingPlotCanvas';

const TEX = {
  xnDef: 'x[n] = x(n T_s), \\qquad f_s = \\frac{1}{T_s}',
  nyquistCond: 'f_s \\ge 2W',
  fAliasFormula: 'f_{\\text{alias}} = |f_0 - f_s|',
  fAliasGeneral: 'f_{\\text{alias}} = |f_0 - m f_s|',
  xsSumEq: 'X_s(f) = f_s \\sum_{m=-\\infty}^{\\infty} X(f - m f_s)',
  noOverlapEq: 'f_s - W \\ge W \\implies f_s \\ge 2W',
  guardBandSym: 'f_s - 2W',
  fsHalfSym: 'f_s / 2',
  fsOver2W: 'f_s / (2W)',
  twoW: '2W',
  W: 'W',
  fc: 'f_c',
  fs: 'f_s',
  Ts: 'T_s',
  tauSym: '\\tau',
  idealEq: 'x_s(t) = \\sum_{n=-\\infty}^{\\infty} x(n T_s)\\,\\delta(t - n T_s)',
  antiAliasEq: 'W < f_c < \\frac{f_s}{2}',
};

/* ============================================================================
 * TAB 1: SAMPLING & NYQUIST (TIME DOMAIN)
 * ==========================================================================*/
interface Tab1Props {
  config: SamplingLabConfig;
  sim: NyquistSimulationData;
  cursorMs: number;
  onSeekMs: (tMs: number) => void;
  isGridVisible: boolean;
}

export const SamplingNyquistSection: React.FC<Tab1Props> = ({
  config,
  sim,
  cursorMs,
  onSeekMs,
  isGridVisible,
}) => {
  const regimeBadge =
    sim.regime === 'undersampled'
      ? {
          label: 'Undersampled (fs < 2W)',
          cls: 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35',
          icon: <AlertTriangle className="w-4 h-4 shrink-0" />,
        }
      : sim.regime === 'nyquist'
      ? {
          label: 'Nyquist (fs = 2W)',
          cls: 'bg-[#FFFBEB] dark:bg-amber-950/40 text-[#B45309] dark:text-amber-300 border-[#D97706]/35',
          icon: <Activity className="w-4 h-4 shrink-0" />,
        }
      : {
          label: 'Oversampled (fs > 2W)',
          cls: 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35',
          icon: <CheckCircle2 className="w-4 h-4 shrink-0" />,
        };

  return (
    <div className="space-y-4">
      {/* Main Time-Domain Plot */}
      <SamplingTimeDomainPlot
        sim={sim}
        messageMode={config.messageMode}
        f0Khz={config.f0Khz}
        f2Khz={config.f2Khz}
        cursorMs={cursorMs}
        onSeekMs={onSeekMs}
        isGridVisible={isGridVisible}
      />

      {/* Readout Strip: Ts, fs, Nyquist Rate 2W, Status & Alias Frequency */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 shadow-2xs">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Sample Period (Ts)
          </div>
          <div className="mt-1 text-base sm:text-lg font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
            {sim.tsMs.toFixed(3)} ms
          </div>
          <div className="text-[10px] font-mono text-[#75736E] tabular-nums">
            <MathView math={TEX.fs} /> = {sim.fsKhz.toFixed(1)} kHz
          </div>
        </div>

        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 shadow-2xs">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Nyquist Rate (2W)
          </div>
          <div className="mt-1 text-base sm:text-lg font-mono font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
            {sim.nyquistRateKhz.toFixed(1)} kHz
          </div>
          <div className="text-[10px] font-mono text-[#75736E] tabular-nums">
            Bandwidth <MathView math={TEX.W} /> = {sim.wKhz.toFixed(1)} kHz
          </div>
        </div>

        <div className={`rounded-lg border p-3 shadow-2xs flex flex-col justify-between ${regimeBadge.cls}`}>
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-85">
            Sampling Status
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm font-mono font-bold">
            {regimeBadge.icon}
            <span>{regimeBadge.label}</span>
          </div>
        </div>

        <div
          className={`rounded-lg border p-3 shadow-2xs ${
            sim.anyAliasing
              ? 'bg-[#FEF2F2] dark:bg-red-950/35 border-[#EF4444]/35'
              : 'bg-white dark:bg-[#1A1917] border-[#E6E4DD] dark:border-[#2F2C27]'
          }`}
        >
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Alias Frequency
          </div>
          {sim.anyAliasing ? (
            <>
              <div className="mt-1 text-base sm:text-lg font-mono font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                {sim.primaryAlias.isAliased
                  ? `${sim.primaryAlias.aliasFreqKhz.toFixed(1)} kHz`
                  : sim.secondAlias
                  ? `${sim.secondAlias.aliasFreqKhz.toFixed(1)} kHz`
                  : '0.0 kHz'}
              </div>
              <div className="text-[10px] font-mono text-[#B91C1C] dark:text-red-300 tabular-nums">
                {sim.primaryAlias.mNearest === 1 ? (
                  <>
                    |<MathView math="f_0 - f_s" />| = |{config.f0Khz.toFixed(1)} − {sim.fsKhz.toFixed(1)}|
                  </>
                ) : (
                  <>Folds into [0, { (sim.fsKhz / 2).toFixed(1) }] kHz</>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 text-base sm:text-lg font-mono font-bold text-[#059669] dark:text-emerald-400">
                No Alias
              </div>
              <div className="text-[10px] font-mono text-[#75736E]">
                All tones ≤ {(sim.fsKhz / 2).toFixed(1)} kHz
              </div>
            </>
          )}
        </div>
      </div>

      {/* Reconstruction Error (Ideal LPF RMSE) + Data-Rate & Oversampling Readout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className={`rounded-lg border p-3.5 shadow-2xs ${
            sim.reconstructionRmse > 0.05
              ? 'bg-[#FEF2F2] dark:bg-red-950/35 border-[#EF4444]/35'
              : 'bg-white dark:bg-[#1A1917] border-[#E6E4DD] dark:border-[#2F2C27]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Ideal LPF Reconstruction Error (RMSE)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                sim.reconstructionRmse > 0.05
                  ? 'bg-white/70 dark:bg-red-950/60 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/40'
                  : 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
              }`}
            >
              {sim.reconstructionRmse > 0.05 ? 'High (Aliased)' : 'Low (Accurate)'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-lg sm:text-xl font-mono font-bold tabular-nums ${
                sim.reconstructionRmse > 0.05
                  ? 'text-[#DC2626] dark:text-red-400'
                  : 'text-[#059669] dark:text-emerald-400'
              }`}
            >
              {sim.reconstructionRmse.toFixed(3)}
            </span>
            <span className="text-[11px] font-mono text-[#75736E]">
              between x(t) &amp; LPF (<MathView math={TEX.fsHalfSym} />) output
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#585651] dark:text-[#C0BBB0] leading-snug">
            {sim.reconstructionRmse > 0.05
              ? 'Undersampling folds tones below fs/2, causing large reconstruction error.'
              : 'With fs ≥ 2W, the ideal LPF recovers x(t) with near-zero error.'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Sample Rate &amp; Oversampling Ratio
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold border bg-[#FAF9F6] dark:bg-[#141311] text-[#C85A32] border-[#E6E4DD] dark:border-[#2F2C27] tabular-nums">
              <MathView math={TEX.fsOver2W} /> = {sim.oversamplingRatio.toFixed(2)}×
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
            <span className="text-lg sm:text-xl font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
              {sim.samplesPerSec.toLocaleString()} samples/s
            </span>
            <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
              (2W = {(sim.nyquistRateKhz * 1000).toLocaleString()} samples/s)
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#585651] dark:text-[#C0BBB0] leading-snug">
            Oversampling eases practical anti-alias filter design and improves reconstruction, but raises data rate and processing load.
          </p>
        </div>
      </div>

      {/* KaTeX Formula Cards */}
      <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
          <BookOpen className="w-4 h-4 text-[#C85A32]" />
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
            Uniform Sampling &amp; Aliasing Formulas (KaTeX)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <div className="text-[10px] font-mono font-bold uppercase text-[#75736E] mb-1">
              Uniform Samples &amp; Nyquist Criterion
            </div>
            <MathView math={TEX.xnDef} displayMode={true} />
            <div className="text-center border-t border-[#E6E4DD] dark:border-[#2F2C27] pt-1 mt-1">
              <MathView math={TEX.nyquistCond} displayMode={true} />
            </div>
          </div>

          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <div className="text-[10px] font-mono font-bold uppercase text-[#75736E] mb-1">
              Apparent Alias Frequency (Worked Example)
            </div>
            <MathView math={TEX.fAliasFormula} displayMode={true} />
            <p className="text-[11px] text-[#585651] dark:text-[#C0BBB0] leading-snug mt-1">
              A 3 kHz sinusoid sampled at 8 kHz has no aliasing (8 ≥ 6 kHz), whereas at 5 kHz it aliases to |3 − 5| = 2 kHz.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * TAB 2: SPECTRUM & ALIASING (FREQUENCY DOMAIN)
 * ==========================================================================*/
interface Tab2Props {
  sim: SpectrumSimulationData;
  isGridVisible: boolean;
}

export const SpectrumAliasingSection: React.FC<Tab2Props> = ({ sim, isGridVisible }) => {
  return (
    <div className="space-y-4">
      {/* Main Triangular Spectrum & Replicas Plot */}
      <SamplingSpectrumReplicaPlot sim={sim} isGridVisible={isGridVisible} />

      {/* Readout Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 shadow-2xs">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Nearest Replica Lower Edge (fs − W)
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-lg font-mono font-bold tabular-nums ${
                sim.isAliasing
                  ? 'text-[#DC2626] dark:text-red-400'
                  : 'text-[#1A1917] dark:text-[#F3F1EA]'
              }`}
            >
              {sim.nearestReplicaLowerEdgeKhz.toFixed(1)} kHz
            </span>
            <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
              Baseband edge: +{sim.wKhz.toFixed(1)} kHz
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 shadow-2xs">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Guard Band (fs − 2W)
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-lg font-mono font-bold tabular-nums ${
                sim.guardBandKhz > 0
                  ? 'text-[#059669] dark:text-emerald-400'
                  : sim.guardBandKhz < 0
                  ? 'text-[#DC2626] dark:text-red-400'
                  : 'text-[#D97706] dark:text-amber-400'
              }`}
            >
              {sim.guardBandKhz >= 0
                ? `${sim.guardBandKhz.toFixed(1)} kHz`
                : `${sim.guardBandKhz.toFixed(1)} kHz`}
            </span>
            <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
              {sim.isAliasing
                ? `Overlap: ${sim.overlapWidthKhz.toFixed(1)} kHz`
                : sim.guardBandKhz === 0
                ? 'Zero guard band'
                : 'Clear separation'}
            </span>
          </div>
        </div>

        <div
          className={`rounded-lg border p-3 shadow-2xs flex items-center justify-between ${
            sim.isAliasing
              ? 'bg-[#FEF2F2] dark:bg-red-950/40 border-[#EF4444]/35 text-[#B91C1C] dark:text-red-300'
              : 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#10B981]/35 text-[#059669] dark:text-emerald-300'
          }`}
        >
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-85">
              Spectral Condition
            </div>
            <div className="mt-1 text-base font-mono font-bold">
              {sim.isAliasing ? 'Aliasing' : 'No aliasing'}
            </div>
          </div>
          {sim.isAliasing ? (
            <AlertTriangle className="w-6 h-6 shrink-0" />
          ) : (
            <CheckCircle2 className="w-6 h-6 shrink-0" />
          )}
        </div>
      </div>

      {/* KaTeX Spectral Replication & Non-Overlap Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-4 shadow-2xs space-y-2">
          <div className="flex items-center gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
            <BookOpen className="w-4 h-4 text-[#C85A32]" />
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
              Periodic Spectral Copies
            </h3>
          </div>
          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <MathView math={TEX.xsSumEq} displayMode={true} />
          </div>
          <p className="text-xs text-[#585651] dark:text-[#C0BBB0] leading-relaxed">
            Sampling in time at rate <MathView math={TEX.fs} /> replicates the baseband spectrum{' '}
            <MathView math="X(f)" /> at every integer multiple <MathView math="m f_s" />.
          </p>
        </div>

        <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-4 shadow-2xs space-y-2">
          <div className="flex items-center gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
            <Activity className="w-4 h-4 text-[#059669]" />
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
              Non-Overlapping Condition
            </h3>
          </div>
          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <MathView math={TEX.noOverlapEq} displayMode={true} />
          </div>
          <p className="text-xs text-[#585651] dark:text-[#C0BBB0] leading-relaxed">
            To avoid overlap, the lower edge of the first replica (<MathView math="f_s - W" />) must stay at or above <MathView math={TEX.W} />.
          </p>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * TAB 3: PRACTICAL SAMPLING & ANTI-ALIAS LOWPASS FILTER
 * ==========================================================================*/
interface Tab3Props {
  config: SamplingLabConfig;
  sim: PracticalSimulationData;
  isGridVisible: boolean;
  onUpdateConfig: (patch: Partial<SamplingLabConfig>) => void;
}

export const PracticalSamplingSection: React.FC<Tab3Props> = ({
  config,
  sim,
  isGridVisible,
  onUpdateConfig,
}) => {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);
  const blockBgHighlight = isDark ? '#2A1D18' : '#FBF4F0';
  const blockBgMuted = isDark ? '#141311' : '#FAF9F6';

  const samplingModes: { id: PracticalSamplingType; label: string; desc: string }[] = [
    { id: 'ideal', label: 'Ideal', desc: 'Weighted impulses' },
    { id: 'natural', label: 'Natural', desc: 'Follows x(t) in pulse' },
    { id: 'flat-top', label: 'Flat-top', desc: 'Holds x(n Ts) constant' },
  ];

  const isAliasedInBaseband =
    sim.afterStems.some((s) => s.kind === 'aliased' && s.amplitude > 0.12);

  return (
    <div className="space-y-4">
      {/* Inline Practical Sampling Type + Pulse Width Bar */}
      <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="grid grid-cols-3 gap-1.5 flex-1">
            {samplingModes.map((m) => {
              const active = config.practicalType === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateConfig({ practicalType: m.id })}
                  className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FBF4F0] dark:bg-[#C85A32]/20 border-[#C85A32] text-[#C85A32] dark:text-[#E2734A]'
                      : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white'
                  }`}
                >
                  <div className="text-xs font-mono font-bold">{m.label}</div>
                  <div className="text-[10px] opacity-85 truncate">{m.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="sm:w-56 space-y-1 bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] px-3 py-2">
            <div className="flex justify-between text-[11px] font-mono">
              <span className="text-[#585651] dark:text-[#C0BBB0]">Pulse Width (% Ts)</span>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {config.practicalType === 'ideal' ? 'τ → 0' : `${sim.pulseWidthPct}%`}
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={85}
              step={5}
              disabled={config.practicalType === 'ideal'}
              value={sim.pulseWidthPct}
              onChange={(e) => onUpdateConfig({ pulseWidthPct: parseInt(e.target.value, 10) })}
              className="w-full accent-[#C85A32] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              aria-label="Pulse width percentage of Ts"
            />
          </div>
        </div>
      </div>

      {/* Plot 1: Ideal / Natural / Flat-Top Waveform */}
      <PracticalSamplingPlot sim={sim} isGridVisible={isGridVisible} />

      {/* Anti-Alias Lowpass Filter Demo Card */}
      <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders className="w-4 h-4 text-[#C85A32] shrink-0" />
            <div>
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
                Anti-Alias Lowpass Filter Demo
              </h3>
              <p className="text-[11px] text-[#585651] dark:text-[#C0BBB0]">
                Input = Message ({sim.msgFreqKhz.toFixed(1)} kHz) + Unwanted Tone ({sim.unwantedFreqKhz.toFixed(1)} kHz &gt; fs/2 = {sim.nyquistBoundaryKhz.toFixed(1)} kHz)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateConfig({ antiAliasEnabled: !config.antiAliasEnabled })}
              className={`px-3 py-1.5 rounded-md text-xs font-mono font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                config.antiAliasEnabled
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/40'
              }`}
            >
              {config.antiAliasEnabled ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Anti-alias LPF: On</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Anti-alias LPF: Off</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Filter Cutoff Slider + Practical Transition Band Margin Note */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center bg-[#FAF9F6] dark:bg-[#141311] p-3 rounded-md border border-[#E6E4DD] dark:border-[#2F2C27]">
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-[#585651] dark:text-[#C0BBB0]">
                LPF Cutoff <MathView math={TEX.fc} />
              </span>
              <span className="font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
                {sim.cutoffKhz.toFixed(1)} kHz
              </span>
            </div>
            <input
              type="range"
              min={1.0}
              max={10.0}
              step={0.5}
              disabled={!config.antiAliasEnabled}
              value={sim.cutoffKhz}
              onChange={(e) => onUpdateConfig({ antiAliasCutoffKhz: parseFloat(e.target.value) })}
              className="w-full accent-[#059669] cursor-pointer disabled:opacity-45"
              aria-label="Anti-alias LPF cutoff frequency"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#75736E] tabular-nums">
              <span>Msg: {sim.msgFreqKhz.toFixed(1)} kHz</span>
              <span>fs/2: {sim.nyquistBoundaryKhz.toFixed(1)} kHz</span>
            </div>
          </div>

          <div className="text-[11px] text-[#585651] dark:text-[#C0BBB0] leading-snug space-y-1">
            <div className="font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
              Practical Transition Band Note
            </div>
            <p>
              Real filters need a transition band (shaded amber), so keep a margin between{' '}
              <MathView math={TEX.W} /> and <MathView math={TEX.fsHalfSym} /> so the message passes untouched while tones above <MathView math={TEX.fsHalfSym} /> are attenuated.
            </p>
          </div>
        </div>

        {/* Before & After Sampling Spectra */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <AntiAliasSpectrumPlot
            title="1. Spectrum Before Sampling"
            badgeText={
              config.antiAliasEnabled
                ? `LPF Active (fc = ${sim.cutoffKhz.toFixed(1)} kHz)`
                : 'LPF Off (Unwanted Tone Passes)'
            }
            badgeTone={config.antiAliasEnabled ? 'nominal' : 'neutral'}
            stems={sim.beforeStems}
            maxFreqKhz={sim.spectrumMaxFreqKhz}
            nyquistBoundaryKhz={sim.nyquistBoundaryKhz}
            signalBandWKhz={sim.msgFreqKhz + 0.5}
            filterCurve={sim.filterCurve}
            transitionStartKhz={sim.transitionStartKhz}
            transitionEndKhz={sim.transitionEndKhz}
            showFilterOverlay={config.antiAliasEnabled}
            isGridVisible={isGridVisible}
          />

          <AntiAliasSpectrumPlot
            title="2. Spectrum After Sampling"
            badgeText={
              isAliasedInBaseband
                ? `Aliased at f_alias = ${sim.unwantedAlias.aliasFreqKhz.toFixed(1)} kHz`
                : 'Unwanted Tone Removed'
            }
            badgeTone={isAliasedInBaseband ? 'alert' : 'nominal'}
            stems={sim.afterStems}
            maxFreqKhz={sim.spectrumMaxFreqKhz}
            nyquistBoundaryKhz={sim.nyquistBoundaryKhz}
            signalBandWKhz={sim.msgFreqKhz + 0.5}
            isGridVisible={isGridVisible}
          />
        </div>
      </div>

      {/* Block Diagram: Analog input -> Anti-alias lowpass filter -> Sample-and-hold -> Quantization -> Binary encoding */}
      <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
            Signal Conversion Chain (Module 3.1 Scope Highlighted)
          </h3>
          <span className="text-[11px] font-mono font-semibold text-[#C85A32]">
            First 3 Blocks = Module 3.1 Scope
          </span>
        </div>

        {/* Mobile Stacked Pipeline (<640px, zero horizontal scroll) */}
        <div className="sm:hidden flex flex-col items-stretch gap-1.5 text-center">
          <div className="rounded-md bg-[#FBF4F0] dark:bg-[#C85A32]/15 border border-[#C85A32] px-3 py-2">
            <div className="text-[10px] font-mono uppercase font-bold text-[#C85A32]">In Scope</div>
            <div className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
              1. Analog Input
            </div>
          </div>

          <div className="flex justify-center text-[#C85A32]">
            <ArrowDown className="w-4 h-4" />
          </div>

          <div className="rounded-md bg-[#FBF4F0] dark:bg-[#C85A32]/15 border border-[#C85A32] px-3 py-2">
            <div className="text-[10px] font-mono uppercase font-bold text-[#C85A32]">In Scope</div>
            <div className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
              2. Anti-Alias Lowpass Filter
            </div>
          </div>

          <div className="flex justify-center text-[#C85A32]">
            <ArrowDown className="w-4 h-4" />
          </div>

          <div className="rounded-md bg-[#FBF4F0] dark:bg-[#C85A32]/15 border border-[#C85A32] px-3 py-2">
            <div className="text-[10px] font-mono uppercase font-bold text-[#C85A32]">In Scope</div>
            <div className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
              3. Sample-and-Hold
            </div>
          </div>

          <div className="flex justify-center text-[#75736E]">
            <ArrowDown className="w-4 h-4" />
          </div>

          <div className="rounded-md bg-[#FAF9F6] dark:bg-[#141311] border border-dashed border-[#D1CFCE] dark:border-[#3D3933] px-3 py-2 opacity-70">
            <div className="text-xs font-mono font-semibold text-[#585651] dark:text-[#918C82]">
              4. Quantization
            </div>
          </div>

          <div className="flex justify-center text-[#75736E]">
            <ArrowDown className="w-4 h-4" />
          </div>

          <div className="rounded-md bg-[#FAF9F6] dark:bg-[#141311] border border-dashed border-[#D1CFCE] dark:border-[#3D3933] px-3 py-2 opacity-70">
            <div className="text-xs font-mono font-semibold text-[#585651] dark:text-[#918C82]">
              5. Binary Encoding
            </div>
          </div>
        </div>

        {/* Desktop & Tablet Responsive SVG Pipeline (>=640px) */}
        <div className="hidden sm:block w-full">
          <svg
            viewBox="0 0 760 118"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Analog to Digital Conversion Chain highlighting Analog Input, Anti-Alias Lowpass Filter, and Sample-and-Hold"
          >
            <defs>
              <marker
                id="sampChainArrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={palette.terracotta} />
              </marker>
              <marker
                id="sampChainMuted"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={palette.axisMuted} />
              </marker>
            </defs>

            {/* Module 3.1 Scope Highlight Enclosure */}
            <rect
              x="6"
              y="8"
              width="454"
              height="96"
              rx="8"
              fill={palette.terracotta}
              fillOpacity={isDark ? '0.10' : '0.06'}
              stroke={palette.terracotta}
              strokeWidth="1.2"
              strokeDasharray="5 3"
            />
            <text
              x="233"
              y="22"
              textAnchor="middle"
              fill={palette.terracotta}
              className="text-[10px] font-mono font-bold"
            >
              THIS MODULE&apos;S SCOPE (3.1)
            </text>

            {/* Block 1: Analog input */}
            <rect
              x="16"
              y="34"
              width="114"
              height="54"
              rx="6"
              fill={blockBgHighlight}
              stroke={palette.terracotta}
              strokeWidth="1.7"
            />
            <text
              x="73"
              y="57"
              textAnchor="middle"
              fill={palette.ink}
              className="text-[11px] font-mono font-bold"
            >
              Analog input
            </text>
            <text
              x="73"
              y="73"
              textAnchor="middle"
              fill={palette.inkSecondary}
              className="text-[9.5px] font-mono"
            >
              x(t)
            </text>

            <line
              x1="130"
              y1="61"
              x2="154"
              y2="61"
              stroke={palette.terracotta}
              strokeWidth="1.7"
              markerEnd="url(#sampChainArrow)"
            />

            {/* Block 2: Anti-alias lowpass filter */}
            <rect
              x="160"
              y="34"
              width="142"
              height="54"
              rx="6"
              fill={blockBgHighlight}
              stroke={palette.terracotta}
              strokeWidth="1.7"
            />
            <text
              x="231"
              y="55"
              textAnchor="middle"
              fill={palette.ink}
              className="text-[10.5px] font-mono font-bold"
            >
              Anti-alias LPF
            </text>
            <text
              x="231"
              y="71"
              textAnchor="middle"
              fill={palette.inkSecondary}
              className="text-[9.5px] font-mono"
            >
              Removes f &gt; fs/2
            </text>

            <line
              x1="302"
              y1="61"
              x2="326"
              y2="61"
              stroke={palette.terracotta}
              strokeWidth="1.7"
              markerEnd="url(#sampChainArrow)"
            />

            {/* Block 3: Sample-and-hold */}
            <rect
              x="332"
              y="34"
              width="118"
              height="54"
              rx="6"
              fill={blockBgHighlight}
              stroke={palette.terracotta}
              strokeWidth="1.7"
            />
            <text
              x="391"
              y="55"
              textAnchor="middle"
              fill={palette.ink}
              className="text-[10.5px] font-mono font-bold"
            >
              Sample-and-hold
            </text>
            <text
              x="391"
              y="71"
              textAnchor="middle"
              fill={palette.inkSecondary}
              className="text-[9.5px] font-mono"
            >
              x(n Ts) · Flat-top
            </text>

            <line
              x1="450"
              y1="61"
              x2="484"
              y2="61"
              stroke={palette.axisMuted}
              strokeWidth="1.5"
              strokeDasharray="3 2"
              markerEnd="url(#sampChainMuted)"
            />

            {/* Block 4: Quantization (muted) */}
            <rect
              x="490"
              y="34"
              width="114"
              height="54"
              rx="6"
              fill={blockBgMuted}
              stroke={palette.axisMuted}
              strokeWidth="1.3"
              strokeDasharray="4 3"
              opacity="0.8"
            />
            <text
              x="547"
              y="65"
              textAnchor="middle"
              fill={palette.inkMuted}
              className="text-[11px] font-mono font-semibold"
            >
              Quantization
            </text>

            <line
              x1="604"
              y1="61"
              x2="628"
              y2="61"
              stroke={palette.axisMuted}
              strokeWidth="1.5"
              strokeDasharray="3 2"
              markerEnd="url(#sampChainMuted)"
            />

            {/* Block 5: Binary encoding (muted) */}
            <rect
              x="634"
              y="34"
              width="116"
              height="54"
              rx="6"
              fill={blockBgMuted}
              stroke={palette.axisMuted}
              strokeWidth="1.3"
              strokeDasharray="4 3"
              opacity="0.8"
            />
            <text
              x="692"
              y="65"
              textAnchor="middle"
              fill={palette.inkMuted}
              className="text-[11px] font-mono font-semibold"
            >
              Binary encoding
            </text>
          </svg>
        </div>
      </div>

      {/* KaTeX Practical Sampling & Anti-Alias Card */}
      <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
          <BookOpen className="w-4 h-4 text-[#C85A32]" />
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
            Practical Sampling &amp; Anti-Aliasing Reference (KaTeX)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <div className="text-[10px] font-mono font-bold uppercase text-[#75736E] mb-1">
              Ideal Impulse Sampling
            </div>
            <MathView math={TEX.idealEq} displayMode={true} />
          </div>
          <div className="bg-[#FAF9F6] dark:bg-[#141311] border border-[#E6E4DD] dark:border-[#2F2C27] rounded-md px-3 py-2">
            <div className="text-[10px] font-mono font-bold uppercase text-[#75736E] mb-1">
              Anti-Alias Lowpass Filter Margin
            </div>
            <MathView math={TEX.antiAliasEq} displayMode={true} />
            <p className="text-[11px] text-[#585651] dark:text-[#C0BBB0] leading-snug mt-1">
              Keeps margin between <MathView math={TEX.W} /> and <MathView math={TEX.fsHalfSym} /> for a real filter&apos;s transition band.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * VERIFICATION CARD (Fixed Independent Self-Checks)
 * ==========================================================================*/
interface VerificationCardProps {
  checks: SamplingVerificationCheck[];
}

export const SamplingVerificationCard: React.FC<VerificationCardProps> = ({ checks }) => {
  const passedCount = checks.filter((c) => c.passed).length;
  const allPassed = passedCount === checks.length;

  return (
    <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-3.5 sm:p-4 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <div className="flex items-center gap-2 min-w-0">
          {allPassed ? (
            <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#DC2626] dark:text-red-400 shrink-0" />
          )}
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
            Verification (Fixed Test Cases)
          </h3>
        </div>
        <span
          className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
            allPassed
              ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
              : 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
          }`}
        >
          {passedCount} / {checks.length} Passed
        </span>
      </div>

      <div className="divide-y divide-[#E6E4DD] dark:divide-[#2F2C27]">
        {checks.map((chk) => (
          <div
            key={chk.id}
            className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <span className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
                  {chk.label}
                </span>
                <span
                  className={`sm:hidden px-2 py-0.5 rounded text-[10px] font-mono font-bold border shrink-0 ${
                    chk.passed
                      ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
                      : 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
                  }`}
                >
                  {chk.passed ? 'Pass' : 'Fail'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1 md:gap-4 text-[11px] font-mono">
                <div className="text-[#75736E]">
                  Expected:{' '}
                  <span className="text-[#585651] dark:text-[#C0BBB0] font-medium">
                    {chk.expected}
                  </span>
                </div>
                <div className="text-[#75736E]">
                  Measured:{' '}
                  <span
                    className={`font-semibold tabular-nums ${
                      chk.passed
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-[#DC2626] dark:text-red-400'
                    }`}
                  >
                    {chk.measured}
                  </span>
                </div>
              </div>
            </div>

            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold border shrink-0 ${
                chk.passed
                  ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
                  : 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
              }`}
            >
              {chk.passed ? 'Pass' : 'Fail'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
