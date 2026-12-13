/**
 * Responsive, Theme-Aware SVG Plot Components for Module 3.1 (Sampling & Aliasing)
 * Uses proportional viewBoxes (w-full h-auto block) so plots fill their cards cleanly
 * with zero vertical letterboxing and readable phone typography.
 */

import React, { useMemo, useRef, useCallback } from 'react';
import { useTheme, getCanvasTheme } from '../../../context/ThemeContext';
import {
  NyquistSimulationData,
  SpectrumSimulationData,
  PracticalSimulationData,
  SpectrumToneStem,
  FilterCurvePoint,
  TIME_WINDOW_MS,
  evalNyquistMessage,
  evalIdealLpfReconstructed,
  NyquistMessageMode,
} from './samplingMathEngine';

/* ============================================================================
 * 1. TAB 1: TIME-DOMAIN SAMPLING & IDEAL LPF RECONSTRUCTION PLOT
 * ==========================================================================*/
interface SamplingTimeDomainPlotProps {
  sim: NyquistSimulationData;
  messageMode: NyquistMessageMode;
  f0Khz: number;
  f2Khz: number;
  cursorMs: number;
  onSeekMs: (tMs: number) => void;
  isGridVisible: boolean;
}

export const SamplingTimeDomainPlot: React.FC<SamplingTimeDomainPlotProps> = ({
  sim,
  messageMode,
  f0Khz,
  f2Khz,
  cursorMs,
  onSeekMs,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const SVG_W = 480;
  const SVG_H = 212;
  const PAD_L = 38;
  const PAD_R = 12;
  const PAD_T = 24;
  const PAD_B = 30;
  const plotW = SVG_W - PAD_L - PAD_R;
  const plotH = SVG_H - PAD_T - PAD_B;
  const centerY = PAD_T + plotH / 2;
  const yMax = 1.18;

  const mapX = useCallback(
    (tMs: number) => PAD_L + (Math.max(0, Math.min(TIME_WINDOW_MS, tMs)) / TIME_WINDOW_MS) * plotW,
    [plotW]
  );
  const mapY = useCallback(
    (v: number) => centerY - (Math.max(-yMax, Math.min(yMax, v)) / yMax) * (plotH / 2),
    [centerY, plotH]
  );

  const { origPath, recPath } = useMemo(() => {
    const o = sim.curves
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.tMs).toFixed(1)} ${mapY(p.original).toFixed(1)}`)
      .join(' ');
    const r = sim.curves
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${mapX(p.tMs).toFixed(1)} ${mapY(p.reconstructed).toFixed(1)}`
      )
      .join(' ');
    return { origPath: o, recPath: r };
  }, [sim.curves, mapX, mapY]);

  const scrubAtClientX = useCallback(
    (clientX: number) => {
      if (!svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
      const clamped = Math.max(PAD_L, Math.min(SVG_W - PAD_R, svgX));
      const newT = ((clamped - PAD_L) / plotW) * TIME_WINDOW_MS;
      onSeekMs(parseFloat(newT.toFixed(3)));
    },
    [onSeekMs, plotW]
  );

  const clampedCursor = Math.max(0, Math.min(TIME_WINDOW_MS, cursorMs));
  const cursorX = mapX(clampedCursor);
  const curOrig = evalNyquistMessage(clampedCursor, messageMode, f0Khz, f2Khz);
  const curRec = evalIdealLpfReconstructed(clampedCursor, messageMode, f0Khz, f2Khz, sim.fsKhz);
  const recColor = sim.anyAliasing ? palette.red : palette.emerald;

  const PILL_W = 210;
  const pillX = Math.max(PAD_L + PILL_W / 2, Math.min(SVG_W - PAD_R - PILL_W / 2, cursorX));
  const timeTicks = [0, 0.25, 0.5, 0.75, 1.0];

  const statusText =
    sim.regime === 'undersampled'
      ? `Aliasing · f_alias = ${sim.primaryAlias.aliasFreqKhz.toFixed(1)} kHz`
      : sim.regime === 'nyquist'
      ? 'Nyquist Boundary (fs = 2W)'
      : 'Exact LPF Reconstruction';

  return (
    <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-2.5 sm:p-3.5 shadow-2xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3 className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
            x(t), Sample Stems x[n], and Ideal LPF Reconstruction (Cutoff fs/2)
          </h3>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
              sim.regime === 'undersampled'
                ? 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
                : sim.regime === 'nyquist'
                ? 'bg-[#FFFBEB] dark:bg-amber-950/40 text-[#B45309] dark:text-amber-300 border-[#D97706]/35'
                : 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
            }`}
          >
            {statusText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded-full" style={{ backgroundColor: palette.blue }} />
            <span className="text-[#585651] dark:text-[#C0BBB0]">x(t)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: palette.terracotta }} />
            <span className="text-[#585651] dark:text-[#C0BBB0]">x[n]</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="w-3 h-0.5 border-b-2 border-dashed"
              style={{ borderColor: recColor }}
            />
            <span className="text-[#585651] dark:text-[#C0BBB0]">Ideal LPF Rec</span>
          </span>
        </div>
      </div>

      <div className="relative w-full bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none cursor-crosshair touch-pan-y"
          onPointerDown={(e) => {
            draggingRef.current = true;
            scrubAtClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) scrubAtClientX(e.clientX);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerLeave={() => {
            draggingRef.current = false;
          }}
          role="img"
          aria-label="Time-domain sampling and ideal LPF reconstruction plot"
        >
          {isGridVisible &&
            [-1, -0.5, 0, 0.5, 1].map((v) => (
              <line
                key={`hg-${v}`}
                x1={PAD_L}
                y1={mapY(v)}
                x2={SVG_W - PAD_R}
                y2={mapY(v)}
                stroke={v === 0 ? palette.axisMuted : palette.gridMinor}
                strokeWidth={v === 0 ? '1.1' : '0.8'}
                strokeDasharray={v === 0 ? undefined : '3 3'}
              />
            ))}

          {isGridVisible &&
            timeTicks.map((t) => (
              <line
                key={`vg-${t}`}
                x1={mapX(t)}
                y1={PAD_T}
                x2={mapX(t)}
                y2={SVG_H - PAD_B}
                stroke={palette.gridMinor}
                strokeWidth="0.8"
              />
            ))}

          {/* Plot box */}
          <rect
            x={PAD_L}
            y={PAD_T}
            width={plotW}
            height={plotH}
            fill="none"
            stroke={palette.gridMajor}
            strokeWidth="1.1"
          />

          {/* Continuous x(t) */}
          <path
            d={origPath}
            fill="none"
            stroke={palette.blue}
            strokeWidth="2.0"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.88"
          />

          {/* Reconstructed signal from ideal LPF (cutoff fs/2) */}
          <path
            d={recPath}
            fill="none"
            stroke={recColor}
            strokeWidth="2.3"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Sample stems x[n] */}
          {sim.stems.map((s) => {
            const x = mapX(s.tMs);
            const y = mapY(s.value);
            return (
              <g key={`stem-${s.n}`}>
                <line
                  x1={x}
                  y1={centerY}
                  x2={x}
                  y2={y}
                  stroke={palette.terracotta}
                  strokeWidth="1.8"
                />
                <circle
                  cx={x}
                  cy={y}
                  r="3.8"
                  fill={palette.terracotta}
                  stroke={palette.halo}
                  strokeWidth="1.4"
                />
              </g>
            );
          })}

          {/* Scrubbable Time Cursor */}
          <line
            x1={cursorX}
            y1={PAD_T - 4}
            x2={cursorX}
            y2={SVG_H - PAD_B}
            stroke={palette.terracotta}
            strokeWidth="1.5"
            opacity="0.75"
          />
          <circle
            cx={cursorX}
            cy={mapY(curOrig)}
            r="3.8"
            fill={palette.blue}
            stroke={palette.halo}
            strokeWidth="1.3"
          />
          <circle
            cx={cursorX}
            cy={mapY(curRec)}
            r="3.8"
            fill={recColor}
            stroke={palette.halo}
            strokeWidth="1.3"
          />

          <g>
            <rect
              x={pillX - PILL_W / 2}
              y={4}
              width={PILL_W}
              height={19}
              rx="4"
              fill={isDark ? '#2A2723' : '#1A1917'}
            />
            <text
              x={pillX}
              y={16.5}
              textAnchor="middle"
              className="text-[9.5px] font-mono font-bold fill-white"
            >
              {`t=${clampedCursor.toFixed(2)}ms · x=${curOrig.toFixed(2)} · rec=${curRec.toFixed(2)}`}
            </text>
          </g>

          {/* Y-Axis Ticks */}
          {[-1, 0, 1].map((v) => (
            <text
              key={`yt-${v}`}
              x={PAD_L - 5}
              y={mapY(v) + 3.5}
              textAnchor="end"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)}
            </text>
          ))}

          {/* X-Axis Ticks */}
          {timeTicks.map((t) => (
            <text
              key={`xt-${t}`}
              x={mapX(t)}
              y={SVG_H - PAD_B + 13}
              textAnchor="middle"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {t.toFixed(2)}
            </text>
          ))}

          <text
            x={SVG_W - PAD_R}
            y={SVG_H - 3}
            textAnchor="end"
            fill={palette.inkSecondary}
            className="text-[10.5px] font-mono font-bold"
          >
            Time t [ms] →
          </text>
        </svg>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. TAB 2: FREQUENCY-DOMAIN SPECTRAL REPLICAS & ALIASING OVERLAP PLOT
 * ==========================================================================*/
interface SamplingSpectrumReplicaPlotProps {
  sim: SpectrumSimulationData;
  isGridVisible: boolean;
}

export const SamplingSpectrumReplicaPlot: React.FC<SamplingSpectrumReplicaPlotProps> = ({
  sim,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);

  const SVG_W = 480;
  const SVG_H = 202;
  const PAD_L = 36;
  const PAD_R = 12;
  const PAD_T = 22;
  const PAD_B = 30;
  const plotW = SVG_W - PAD_L - PAD_R;
  const plotH = SVG_H - PAD_T - PAD_B;
  const baseY = PAD_T + plotH;
  const yMax = 1.24;

  const mapX = useCallback(
    (fKhz: number) => PAD_L + ((fKhz + sim.maxFreqKhz) / (2 * sim.maxFreqKhz)) * plotW,
    [sim.maxFreqKhz, plotW]
  );
  const mapY = useCallback(
    (v: number) => baseY - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH,
    [baseY, plotH]
  );

  const freqTicks = useMemo(() => {
    const maxF = sim.maxFreqKhz;
    const step = maxF <= 16 ? 4 : maxF <= 28 ? 6 : maxF <= 40 ? 10 : 12;
    const arr: number[] = [0];
    for (let f = step; f <= maxF; f += step) {
      arr.unshift(-f);
      arr.push(f);
    }
    return arr;
  }, [sim.maxFreqKhz]);

  const { overlapAreaPath, totalSumPath } = useMemo(() => {
    let sumD = '';
    for (let i = 0; i < sim.composite.length; i++) {
      const p = sim.composite[i];
      const x = mapX(p.freqKhz).toFixed(1);
      const y = mapY(p.totalSum).toFixed(1);
      sumD += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
    }

    let ovD = '';
    if (sim.isAliasing) {
      const ovPts = sim.composite;
      const topStr = ovPts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(p.freqKhz).toFixed(1)} ${mapY(p.overlapHeight).toFixed(1)}`)
        .join(' ');
      ovD = `${topStr} L ${mapX(sim.maxFreqKhz).toFixed(1)} ${baseY.toFixed(1)} L ${mapX(-sim.maxFreqKhz).toFixed(1)} ${baseY.toFixed(1)} Z`;
    }

    return { overlapAreaPath: ovD, totalSumPath: sumD };
  }, [sim.composite, sim.isAliasing, sim.maxFreqKhz, mapX, mapY, baseY]);

  const guardStart = sim.wKhz;
  const guardEnd = sim.nearestReplicaLowerEdgeKhz;
  const hasGuardBand = !sim.isAliasing && guardEnd - guardStart > 0.05;

  return (
    <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-2.5 sm:p-3.5 shadow-2xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
            Sampled Spectrum Xs(f) = fs ∑ X(f − m fs) for m = −2 .. +2
          </h3>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
              sim.isAliasing
                ? 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
                : 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
            }`}
          >
            {sim.isAliasing ? 'Aliasing (Copies Overlap)' : 'No aliasing'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5" style={{ backgroundColor: palette.blue }} />
            <span className="text-[#585651] dark:text-[#C0BBB0]">X(f)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5" style={{ backgroundColor: palette.terracotta }} />
            <span className="text-[#585651] dark:text-[#C0BBB0]">Replicas</span>
          </span>
          {sim.isAliasing ? (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]/35 border border-[#DC2626]" />
              <span className="text-[#DC2626] dark:text-red-400 font-semibold">Overlap</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]/25 border border-[#059669]" />
              <span className="text-[#059669] dark:text-emerald-400 font-semibold">Guard Band</span>
            </span>
          )}
        </div>
      </div>

      <div className="relative w-full bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] overflow-hidden">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Sampled spectrum replicas and aliasing overlap plot"
        >
          {/* Grid */}
          {isGridVisible &&
            freqTicks.map((f) => (
              <line
                key={`sg-${f}`}
                x1={mapX(f)}
                y1={PAD_T}
                x2={mapX(f)}
                y2={baseY}
                stroke={f === 0 ? palette.axisMuted : palette.gridMinor}
                strokeWidth={f === 0 ? '1.1' : '0.8'}
                strokeDasharray={f === 0 ? undefined : '2 2'}
              />
            ))}
          {isGridVisible &&
            [0.5, 1.0].map((v) => (
              <line
                key={`sh-${v}`}
                x1={PAD_L}
                y1={mapY(v)}
                x2={SVG_W - PAD_R}
                y2={mapY(v)}
                stroke={palette.gridMinor}
                strokeWidth="0.8"
                strokeDasharray="3 3"
              />
            ))}

          {/* Guard Band Regions when fs > 2W */}
          {hasGuardBand && (
            <g>
              {[
                [guardStart, guardEnd],
                [-guardEnd, -guardStart],
              ].map(([f1, f2], idx) => (
                <rect
                  key={`gb-${idx}`}
                  x={mapX(f1)}
                  y={PAD_T + 8}
                  width={Math.max(2, mapX(f2) - mapX(f1))}
                  height={plotH - 8}
                  fill={palette.emerald}
                  fillOpacity="0.13"
                />
              ))}

              {/* Guard band dimension bracket on positive side */}
              <line
                x1={mapX(guardStart)}
                y1={mapY(0.32)}
                x2={mapX(guardEnd)}
                y2={mapY(0.32)}
                stroke={palette.emerald}
                strokeWidth="1.6"
              />
              <line
                x1={mapX(guardStart)}
                y1={mapY(0.32) - 4}
                x2={mapX(guardStart)}
                y2={mapY(0.32) + 4}
                stroke={palette.emerald}
                strokeWidth="1.4"
              />
              <line
                x1={mapX(guardEnd)}
                y1={mapY(0.32) - 4}
                x2={mapX(guardEnd)}
                y2={mapY(0.32) + 4}
                stroke={palette.emerald}
                strokeWidth="1.4"
              />
              <text
                x={(mapX(guardStart) + mapX(guardEnd)) / 2}
                y={mapY(0.32) - 8}
                textAnchor="middle"
                fill={palette.emerald}
                className="text-[9.5px] font-mono font-bold"
              >
                Guard
              </text>
            </g>
          )}

          {/* Ideal LPF passband ±fs/2 dashed markers */}
          {[-sim.fsKhz / 2, sim.fsKhz / 2].map((edge) => (
            <line
              key={`nyq-${edge}`}
              x1={mapX(edge)}
              y1={PAD_T}
              x2={mapX(edge)}
              y2={baseY}
              stroke={palette.emerald}
              strokeWidth="1.1"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          ))}
          <text
            x={mapX(sim.fsKhz / 2)}
            y={PAD_T - 6}
            textAnchor="middle"
            fill={palette.emerald}
            className="text-[9.5px] font-mono font-bold"
          >
            +fs/2
          </text>
          <text
            x={mapX(-sim.fsKhz / 2)}
            y={PAD_T - 6}
            textAnchor="middle"
            fill={palette.emerald}
            className="text-[9.5px] font-mono font-bold"
          >
            −fs/2
          </text>

          {/* Individual Triangular Replicas m = -2..2 */}
          {sim.replicas.map((rep) => {
            if (rep.points.length < 2) return null;
            const isBase = rep.m === 0;
            const d = rep.points
              .map(
                (p, idx) =>
                  `${idx === 0 ? 'M' : 'L'} ${mapX(p.freqKhz).toFixed(1)} ${mapY(p.val).toFixed(1)}`
              )
              .join(' ');
            const area = `${d} L ${mapX(rep.points[rep.points.length - 1].freqKhz).toFixed(1)} ${baseY.toFixed(1)} L ${mapX(rep.points[0].freqKhz).toFixed(1)} ${baseY.toFixed(1)} Z`;
            const color = isBase ? palette.blue : palette.terracotta;
            return (
              <g key={`rep-${rep.m}`}>
                <path d={area} fill={color} fillOpacity={isBase ? '0.14' : '0.09'} />
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={isBase ? '2.2' : '1.7'}
                  strokeDasharray={isBase ? undefined : '4 2'}
                />
                {Math.abs(rep.centerKhz) <= sim.maxFreqKhz - 0.5 && (
                  <text
                    x={mapX(rep.centerKhz)}
                    y={mapY(1.0) - 6}
                    textAnchor="middle"
                    fill={color}
                    className="text-[9.5px] font-mono font-bold"
                  >
                    {rep.m === 0 ? '0' : rep.m === 1 ? '+fs' : rep.m === -1 ? '−fs' : `${rep.m}fs`}
                  </text>
                )}
              </g>
            );
          })}

          {/* Overlap Shading & Summed Distorted Envelope when Aliasing */}
          {sim.isAliasing && overlapAreaPath && (
            <>
              <path d={overlapAreaPath} fill={palette.red} fillOpacity="0.42" />
              <path
                d={totalSumPath}
                fill="none"
                stroke={palette.red}
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
              <text
                x={mapX(Math.max(0.2, (sim.nearestReplicaLowerEdgeKhz + sim.wKhz) / 2))}
                y={PAD_T + 14}
                textAnchor="middle"
                fill={palette.red}
                className="text-[9.5px] font-mono font-bold"
              >
                Overlap!
              </text>
            </>
          )}

          {/* Nearest Replica Lower Edge Marker (fs - W) */}
          <circle
            cx={mapX(sim.nearestReplicaLowerEdgeKhz)}
            cy={baseY}
            r="3.2"
            fill={sim.isAliasing ? palette.red : palette.emerald}
          />

          {/* Axes */}
          <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={baseY} stroke={palette.ink} strokeWidth="1.1" />
          <line
            x1={PAD_L}
            y1={baseY}
            x2={SVG_W - PAD_R}
            y2={baseY}
            stroke={palette.ink}
            strokeWidth="1.2"
          />

          {[0, 0.5, 1.0].map((v) => (
            <text
              key={`yt-${v}`}
              x={PAD_L - 5}
              y={mapY(v) + 3.5}
              textAnchor="end"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {v.toFixed(1)}
            </text>
          ))}

          {freqTicks.map((f) => (
            <text
              key={`xt-${f}`}
              x={mapX(f)}
              y={baseY + 13}
              textAnchor="middle"
              fill={f === 0 ? palette.ink : palette.inkMuted}
              className={`text-[11px] font-mono ${f === 0 ? 'font-bold' : ''}`}
            >
              {f}
            </text>
          ))}

          <text
            x={SVG_W - PAD_R}
            y={SVG_H - 3}
            textAnchor="end"
            fill={palette.inkSecondary}
            className="text-[10.5px] font-mono font-bold"
          >
            Frequency f [kHz] →
          </text>
        </svg>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. TAB 3 TOP: IDEAL vs NATURAL vs FLAT-TOP PRACTICAL SAMPLING PLOT
 * ==========================================================================*/
interface PracticalSamplingPlotProps {
  sim: PracticalSimulationData;
  isGridVisible: boolean;
}

export const PracticalSamplingPlot: React.FC<PracticalSamplingPlotProps> = ({
  sim,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);

  const SVG_W = 480;
  const SVG_H = 190;
  const PAD_L = 38;
  const PAD_R = 12;
  const PAD_T = 18;
  const PAD_B = 30;
  const plotW = SVG_W - PAD_L - PAD_R;
  const plotH = SVG_H - PAD_T - PAD_B;
  const centerY = PAD_T + plotH / 2;
  const yMax = 1.18;

  const mapX = useCallback(
    (tMs: number) => PAD_L + (Math.max(0, Math.min(TIME_WINDOW_MS, tMs)) / TIME_WINDOW_MS) * plotW,
    [plotW]
  );
  const mapY = useCallback(
    (v: number) => centerY - (Math.max(-yMax, Math.min(yMax, v)) / yMax) * (plotH / 2),
    [centerY, plotH]
  );

  const continuousPath = useMemo(() => {
    return sim.waveformPoints
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${mapX(p.tMs).toFixed(1)} ${mapY(p.continuous).toFixed(1)}`
      )
      .join(' ');
  }, [sim.waveformPoints, mapX, mapY]);

  const sampledPolygons = useMemo(() => {
    if (sim.samplingType === 'ideal') return [];
    const pulses: { outlinePath: string; areaPath: string }[] = [];
    const maxN = Math.floor(TIME_WINDOW_MS / sim.tsMs + 1e-6);

    for (let n = 0; n <= maxN; n++) {
      const tStart = n * sim.tsMs;
      const tEnd = Math.min(TIME_WINDOW_MS, tStart + sim.pulseWidthMs);
      if (tStart >= TIME_WINDOW_MS) break;
      const pts = sim.waveformPoints.filter((p) => p.tMs >= tStart - 1e-6 && p.tMs <= tEnd + 1e-6);
      if (pts.length === 0) continue;

      const x0 = mapX(tStart).toFixed(1);
      const x1 = mapX(tEnd).toFixed(1);
      const topPts = pts
        .map((p) => `L ${mapX(p.tMs).toFixed(1)} ${mapY(p.sampled).toFixed(1)}`)
        .join(' ');
      const outlinePath = `M ${x0} ${centerY.toFixed(1)} ${topPts} L ${x1} ${centerY.toFixed(1)}`;
      const areaPath = `${outlinePath} Z`;
      pulses.push({ outlinePath, areaPath });
    }
    return pulses;
  }, [sim.waveformPoints, sim.samplingType, sim.tsMs, sim.pulseWidthMs, mapX, mapY, centerY]);

  const modeLabel =
    sim.samplingType === 'ideal'
      ? 'Ideal Sampling (Weighted Impulses)'
      : sim.samplingType === 'natural'
      ? `Natural Sampling (Follows x(t), τ = ${sim.pulseWidthPct}% Ts)`
      : `Flat-Top Sample-and-Hold (Holds x(n Ts), τ = ${sim.pulseWidthPct}% Ts)`;

  const timeTicks = [0, 0.25, 0.5, 0.75, 1.0];

  return (
    <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-2.5 sm:p-3.5 shadow-2xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">
            {modeLabel}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <span
              className="w-3 h-0.5 border-b-2 border-dashed"
              style={{ borderColor: palette.blue }}
            />
            <span className="text-[#585651] dark:text-[#C0BBB0]">x(t)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-1.5 rounded-xs" style={{ backgroundColor: palette.terracotta }} />
            <span className="text-[#585651] dark:text-[#C0BBB0]">Sampled Waveform</span>
          </span>
        </div>
      </div>

      <div className="relative w-full bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] overflow-hidden">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={modeLabel}
        >
          {isGridVisible &&
            [-1, -0.5, 0, 0.5, 1].map((v) => (
              <line
                key={`phg-${v}`}
                x1={PAD_L}
                y1={mapY(v)}
                x2={SVG_W - PAD_R}
                y2={mapY(v)}
                stroke={v === 0 ? palette.axisMuted : palette.gridMinor}
                strokeWidth={v === 0 ? '1.1' : '0.8'}
                strokeDasharray={v === 0 ? undefined : '3 3'}
              />
            ))}
          {isGridVisible &&
            timeTicks.map((t) => (
              <line
                key={`pvg-${t}`}
                x1={mapX(t)}
                y1={PAD_T}
                x2={mapX(t)}
                y2={SVG_H - PAD_B}
                stroke={palette.gridMinor}
                strokeWidth="0.8"
              />
            ))}

          <rect
            x={PAD_L}
            y={PAD_T}
            width={plotW}
            height={plotH}
            fill="none"
            stroke={palette.gridMajor}
            strokeWidth="1.1"
          />

          {/* Reference continuous x(t) */}
          <path
            d={continuousPath}
            fill="none"
            stroke={palette.blue}
            strokeWidth="1.8"
            strokeDasharray="5 3"
            opacity="0.85"
          />

          {/* Natural or Flat-top pulses */}
          {sim.samplingType !== 'ideal' &&
            sampledPolygons.map((poly, idx) => (
              <g key={`pulse-${idx}`}>
                <path d={poly.areaPath} fill={palette.terracotta} fillOpacity="0.26" />
                <path
                  d={poly.outlinePath}
                  fill="none"
                  stroke={palette.terracotta}
                  strokeWidth="2.0"
                  strokeLinejoin="round"
                />
              </g>
            ))}

          {/* Ideal weighted impulses */}
          {sim.samplingType === 'ideal' &&
            sim.stems.map((s) => {
              const x = mapX(s.tMs);
              const y = mapY(s.value);
              const dir = s.value >= 0 ? 1 : -1;
              const tipY = y;
              return (
                <g key={`imp-${s.n}`}>
                  <line
                    x1={x}
                    y1={centerY}
                    x2={x}
                    y2={tipY}
                    stroke={palette.terracotta}
                    strokeWidth="2.1"
                  />
                  {/* Impulse arrowhead */}
                  <polygon
                    points={`${x},${tipY} ${x - 3.5},${tipY + dir * 6} ${x + 3.5},${tipY + dir * 6}`}
                    fill={palette.terracotta}
                  />
                </g>
              );
            })}

          {[-1, 0, 1].map((v) => (
            <text
              key={`pyt-${v}`}
              x={PAD_L - 5}
              y={mapY(v) + 3.5}
              textAnchor="end"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)}
            </text>
          ))}

          {timeTicks.map((t) => (
            <text
              key={`pxt-${t}`}
              x={mapX(t)}
              y={SVG_H - PAD_B + 13}
              textAnchor="middle"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {t.toFixed(2)}
            </text>
          ))}

          <text
            x={SVG_W - PAD_R}
            y={SVG_H - 3}
            textAnchor="end"
            fill={palette.inkSecondary}
            className="text-[10.5px] font-mono font-bold"
          >
            Time t [ms] →
          </text>
        </svg>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. TAB 3 ANTI-ALIAS DEMO SPECTRUM PLOT (Before & After Sampling)
 * ==========================================================================*/
interface AntiAliasSpectrumPlotProps {
  title: string;
  badgeText: string;
  badgeTone: 'nominal' | 'alert' | 'neutral';
  stems: SpectrumToneStem[];
  maxFreqKhz: number;
  nyquistBoundaryKhz: number;
  signalBandWKhz: number;
  filterCurve?: FilterCurvePoint[];
  transitionStartKhz?: number;
  transitionEndKhz?: number;
  showFilterOverlay?: boolean;
  isGridVisible: boolean;
}

export const AntiAliasSpectrumPlot: React.FC<AntiAliasSpectrumPlotProps> = ({
  title,
  badgeText,
  badgeTone,
  stems,
  maxFreqKhz,
  nyquistBoundaryKhz,
  signalBandWKhz,
  filterCurve,
  transitionStartKhz,
  transitionEndKhz,
  showFilterOverlay = false,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const palette = getCanvasTheme(isDark);

  const SVG_W = 480;
  const SVG_H = 160;
  const PAD_L = 36;
  const PAD_R = 12;
  const PAD_T = 22;
  const PAD_B = 28;
  const plotW = SVG_W - PAD_L - PAD_R;
  const plotH = SVG_H - PAD_T - PAD_B;
  const baseY = PAD_T + plotH;
  const yMax = 1.15;

  const mapX = useCallback(
    (fKhz: number) => PAD_L + ((fKhz + maxFreqKhz) / (2 * maxFreqKhz)) * plotW,
    [maxFreqKhz, plotW]
  );
  const mapY = useCallback(
    (v: number) => baseY - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH,
    [baseY, plotH]
  );

  const filterPath = useMemo(() => {
    if (!showFilterOverlay || !filterCurve || filterCurve.length === 0) return '';
    return filterCurve
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${mapX(p.freqKhz).toFixed(1)} ${mapY(p.gain).toFixed(1)}`
      )
      .join(' ');
  }, [showFilterOverlay, filterCurve, mapX, mapY]);

  const freqTicks = useMemo(() => {
    const step = maxFreqKhz <= 14 ? 4 : 6;
    const arr: number[] = [0];
    for (let f = step; f <= maxFreqKhz; f += step) {
      arr.unshift(-f);
      arr.push(f);
    }
    return arr;
  }, [maxFreqKhz]);

  const badgeCls =
    badgeTone === 'alert'
      ? 'bg-[#FEF2F2] dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 border-[#EF4444]/35'
      : badgeTone === 'nominal'
      ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#059669] dark:text-emerald-300 border-[#10B981]/35'
      : 'bg-[#FAF9F6] dark:bg-[#24221F] text-[#585651] dark:text-[#C0BBB0] border-[#E6E4DD] dark:border-[#2F2C27]';

  return (
    <div className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-2.5 sm:p-3 shadow-2xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <h4 className="text-xs font-mono font-bold text-[#1A1917] dark:text-[#F3F1EA]">{title}</h4>
        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${badgeCls}`}>
          {badgeText}
        </span>
      </div>

      <div className="relative w-full bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] overflow-hidden">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={title}
        >
          {/* Signal Band [-W, +W] Highlight */}
          <rect
            x={mapX(-signalBandWKhz)}
            y={PAD_T}
            width={Math.max(4, mapX(signalBandWKhz) - mapX(-signalBandWKhz))}
            height={plotH}
            fill={palette.blue}
            fillOpacity="0.08"
          />

          {/* Transition Band shading when LPF is enabled */}
          {showFilterOverlay &&
            transitionStartKhz !== undefined &&
            transitionEndKhz !== undefined && (
              <>
                {[
                  [transitionStartKhz, Math.min(maxFreqKhz, transitionEndKhz)],
                  [-Math.min(maxFreqKhz, transitionEndKhz), -transitionStartKhz],
                ].map(([f1, f2], i) => (
                  <rect
                    key={`tb-${i}`}
                    x={mapX(f1)}
                    y={PAD_T}
                    width={Math.max(2, mapX(f2) - mapX(f1))}
                    height={plotH}
                    fill={palette.amber}
                    fillOpacity="0.14"
                  />
                ))}
              </>
            )}

          {/* Grid */}
          {isGridVisible &&
            freqTicks.map((f) => (
              <line
                key={`ag-${f}`}
                x1={mapX(f)}
                y1={PAD_T}
                x2={mapX(f)}
                y2={baseY}
                stroke={f === 0 ? palette.axisMuted : palette.gridMinor}
                strokeWidth={f === 0 ? '1.1' : '0.8'}
                strokeDasharray={f === 0 ? undefined : '2 2'}
              />
            ))}

          {/* ±fs/2 Nyquist Boundaries */}
          {[-nyquistBoundaryKhz, nyquistBoundaryKhz].map((edge) => (
            <g key={`nb-${edge}`}>
              <line
                x1={mapX(edge)}
                y1={PAD_T}
                x2={mapX(edge)}
                y2={baseY}
                stroke={palette.emerald}
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <text
                x={mapX(edge)}
                y={PAD_T - 6}
                textAnchor="middle"
                fill={palette.emerald}
                className="text-[9.5px] font-mono font-bold"
              >
                {edge > 0 ? `+fs/2 (${edge.toFixed(1)})` : `−fs/2`}
              </text>
            </g>
          ))}

          {/* Practical Anti-Alias LPF Curve |H(f)| */}
          {showFilterOverlay && filterPath && (
            <path
              d={filterPath}
              fill="none"
              stroke={palette.emerald}
              strokeWidth="2.0"
              strokeDasharray="5 3"
            />
          )}

          {/* Spectrum Stems */}
          {stems.map((st, idx) => {
            const x = mapX(st.freqKhz);
            const y = mapY(st.amplitude);
            const color =
              st.kind === 'message'
                ? palette.blue
                : st.kind === 'unwanted'
                ? palette.amber
                : st.kind === 'aliased'
                ? palette.red
                : palette.axisMuted;
            const opacity = st.kind === 'replica' ? 0.55 : 1.0;

            return (
              <g key={`st-${idx}`} opacity={opacity}>
                <line
                  x1={x}
                  y1={baseY}
                  x2={x}
                  y2={y}
                  stroke={color}
                  strokeWidth={st.kind === 'aliased' ? '2.6' : '2.2'}
                />
                <polygon
                  points={`${x},${y - 3} ${x - 3.5},${y + 3} ${x + 3.5},${y + 3}`}
                  fill={color}
                />
                {st.label && (
                  <text
                    x={x}
                    y={Math.max(PAD_T + 10, y - 6)}
                    textAnchor="middle"
                    fill={color}
                    className="text-[9.5px] font-mono font-bold"
                  >
                    {st.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Axes */}
          <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={baseY} stroke={palette.ink} strokeWidth="1.1" />
          <line
            x1={PAD_L}
            y1={baseY}
            x2={SVG_W - PAD_R}
            y2={baseY}
            stroke={palette.ink}
            strokeWidth="1.2"
          />

          {[0, 0.5, 1.0].map((v) => (
            <text
              key={`ayt-${v}`}
              x={PAD_L - 5}
              y={mapY(v) + 3.5}
              textAnchor="end"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {v.toFixed(1)}
            </text>
          ))}

          {freqTicks.map((f) => (
            <text
              key={`axt-${f}`}
              x={mapX(f)}
              y={baseY + 13}
              textAnchor="middle"
              fill={palette.inkMuted}
              className="text-[11px] font-mono"
            >
              {f}
            </text>
          ))}

          <text
            x={SVG_W - PAD_R}
            y={SVG_H - 3}
            textAnchor="end"
            fill={palette.inkSecondary}
            className="text-[10.5px] font-mono font-bold"
          >
            f [kHz] →
          </text>
        </svg>
      </div>
    </div>
  );
};
