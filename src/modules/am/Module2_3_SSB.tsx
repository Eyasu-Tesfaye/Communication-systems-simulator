/**
 * MODULE 2.3 — SINGLE SIDEBAND SUPPRESSED CARRIER (SSB-SC)
 * Harmonized with Module 2.2 (DSB-SC) Design Language:
 * - Compact Module Header with Prev/Next navigation & live receiver status
 * - Mode Switcher: 01. Signal Oscilloscope / 02. Audio Sound Lab
 * - 8/4 Asymmetric Split with High-DPI 60fps Oscilloscope & Dual-Spectrum Canvas
 * - Five Sequential Signal Processing Stages:
 *   01. m(t) — Message Signal
 *   02. c(t) — Carrier Signal
 *   03. s(t) — SSB-SC Modulated Signal (with real USB / LSB selection)
 *   04. LO crx(t) — Local Oscillator / Coherent Recovery
 *   05. LPF m̂(t) — Low-Pass Filter / Recovered Message Signal
 * - Fullscreen Immersive Lab View with DraggableFullscreenControls
 * - Lower 3-Card Analytical Formulation, Key Principles & Curricular Topics + AM/DSB-SC/SSB Comparison
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  SlidersHorizontal,
  BookOpen,
  Layers,
  Info,
  CheckCircle2,
  Radio,
  Zap,
  Activity,
  RotateCcw,
  AlertTriangle,
  Lock,
  Unlock,
  Minimize2,
  Play,
  Pause,
  Grid,
  AudioLines,
  Scale,
} from 'lucide-react';
import { AM_MODULES, AMSubTopic } from '../../data/modules';
import { ModuleGlyph } from '../../components/ModuleGlyphs';
import { MathView } from '../../components/MathView';
import { SimulationToolbar, PlaybackState } from '../../components/SimulationToolbar';
import { DraggableFullscreenControls } from '../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme } from '../../context/ThemeContext';
import {
  SsbParams,
  DEFAULT_SSB_PARAMS,
  MessageShape,
  SidebandMode,
  SsbWindowResult,
  simulateSsbWindow,
  evaluateSsbLpfMagnitude,
} from './ssb/ssbMathEngine';
import { SsbAudioLab } from './ssb/SsbAudioLab';
import { SsbNoiseAnalysisSection } from './ssb/SsbNoiseAnalysisSection';

interface Module2_3_SSBProps {
  onNavigateHome: () => void;
  onNavigateModule: (path: string) => void;
}

type StageId = 1 | 2 | 3 | 4 | 5;

const STAGE_ITEMS: Array<{ id: StageId; shortLabel: string; fullTitle: string }> = [
  { id: 1, shortLabel: '01 m(t)', fullTitle: '01. m(t) — Message Signal' },
  { id: 2, shortLabel: '02 c(t)', fullTitle: '02. c(t) — Carrier Signal' },
  { id: 3, shortLabel: '03 s(t)', fullTitle: '03. s(t) — SSB-SC Modulated Signal' },
  { id: 4, shortLabel: '04 LO crx(t)', fullTitle: '04. LO crx(t) — Local Oscillator / Coherent Recovery' },
  { id: 5, shortLabel: '05 LPF m̂(t)', fullTitle: '05. LPF m̂(t) — Low-Pass Filter / Recovered Message Signal' },
];

/**
 * Reusable High-DPI Canvas Renderer with zero-overhead 60fps live frame subscription
 */
interface HighDpiCanvasProps {
  heightClass?: string;
  renderCanvas: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  deps: unknown[];
  ariaLabel: string;
  registerLivePainter?: (painter: () => void) => () => void;
}

const HighDpiCanvas: React.FC<HighDpiCanvasProps> = ({
  heightClass = 'h-40',
  renderCanvas,
  deps,
  ariaLabel,
  registerLivePainter,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderCanvasRef = useRef(renderCanvas);
  renderCanvasRef.current = renderCanvas;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    renderCanvasRef.current(ctx, width, height);
    ctx.restore();
  }, []);

  useEffect(() => {
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint, ...deps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => paint());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paint]);

  useEffect(() => {
    if (!registerLivePainter) return;
    return registerLivePainter(paint);
  }, [registerLivePainter, paint]);

  return (
    <div className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" aria-label={ariaLabel} />
    </div>
  );
};

export const Module2_3_SSB: React.FC<Module2_3_SSBProps> = ({
  onNavigateModule,
}) => {
  const { isDark } = useTheme();
  const isDarkRef = useRef<boolean>(isDark);
  isDarkRef.current = isDark;

  const subTopic: AMSubTopic = AM_MODULES[2]; // Module 2.3 SSB
  const prevMod = AM_MODULES[1]; // 2.2 DSB-SC
  const nextMod = AM_MODULES[3]; // 2.4 VSB

  // Simulation Parameters State
  const [params, setParams] = useState<SsbParams>(DEFAULT_SSB_PARAMS);

  // Playback & View Controls State
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [simSyncTick, setSimSyncTick] = useState<number>(0);

  // Top-level Workbench Tab ('oscilloscope' | 'audio')
  const [activeLabTab, setActiveLabTab] = useState<'oscilloscope' | 'audio'>('oscilloscope');

  // 5-Stage Display & Overlay Options
  const [activeStageFilter, setActiveStageFilter] = useState<StageId>(1);
  const [canvasViewMode, setCanvasViewMode] = useState<'oscilloscope' | 'spectrum'>('oscilloscope');
  const [showHilbertOverlay, setShowHilbertOverlay] = useState<boolean>(false);
  const [showAnalyticEnvelope, setShowAnalyticEnvelope] = useState<boolean>(true);
  const [showRemovedSidebandMarker, setShowRemovedSidebandMarker] = useState<boolean>(true);
  const [showCarrierRefOverlay, setShowCarrierRefOverlay] = useState<boolean>(true);
  const [showPreLpfOverlay, setShowPreLpfOverlay] = useState<boolean>(true);

  const handleSelectStage = (stage: StageId) => {
    setActiveStageFilter(stage);
    if (stage !== 3 && stage !== 5) {
      setCanvasViewMode('oscilloscope');
    }
  };

  const updateParams = useCallback((patch: Partial<SsbParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const canvasViewModeRef = useRef(canvasViewMode);
  canvasViewModeRef.current = canvasViewMode;

  const animTimeRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const paramsRef = useRef<SsbParams>(params);
  paramsRef.current = params;

  const livePaintersRef = useRef<Set<() => void>>(new Set());
  const registerLivePainter = useCallback((fn: () => void) => {
    livePaintersRef.current.add(fn);
    return () => {
      livePaintersRef.current.delete(fn);
    };
  }, []);

  const windowDuration = 1.0; // 1.0 second observation window
  const sim: SsbWindowResult = useMemo(
    () => simulateSsbWindow(params, animTimeRef.current, windowDuration),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params, simSyncTick]
  );

  const simRef = useRef<SsbWindowResult>(sim);
  simRef.current = sim;

  const handlePauseSimulation = useCallback(() => {
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  }, []);

  // Keyboard shortcuts: P = Play, H = Pause, Esc = Exit Fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setPlaybackState('playing');
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handlePauseSimulation();
      } else if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handlePauseSimulation]);

  // Lock body scroll in fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Zero-re-render 60fps Live Animation Loop
  useEffect(() => {
    if (playbackState === 'playing' && activeLabTab === 'oscilloscope') {
      const speedMult =
        speed === '0.25×'
          ? 0.25
          : speed === '0.5×'
          ? 0.5
          : speed === '2×'
          ? 2
          : speed === '4×'
          ? 4
          : 1;

      const loop = (timestamp: number) => {
        if (!lastTimeRef.current) lastTimeRef.current = timestamp;
        const dt = Math.min(0.05, (timestamp - lastTimeRef.current) / 1000);
        lastTimeRef.current = timestamp;
        animTimeRef.current = (animTimeRef.current + dt * 0.28 * speedMult) % 100;
        simRef.current = simulateSsbWindow(
          paramsRef.current,
          animTimeRef.current,
          windowDuration,
          simRef.current
        );
        if (canvasViewModeRef.current === 'oscilloscope') {
          livePaintersRef.current.forEach((paintFn) => paintFn());
        }
        animFrameRef.current = requestAnimationFrame(loop);
      };

      animFrameRef.current = requestAnimationFrame(loop);
    } else {
      lastTimeRef.current = 0;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [playbackState, speed, activeLabTab]);

  const handleResetSimulation = () => {
    animTimeRef.current = 0;
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  };

  const handleResetParameters = () => {
    animTimeRef.current = 0;
    setParams(DEFAULT_SSB_PARAMS);
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  };

  const applyPreset = (preset: 'coherent' | 'hilbert90') => {
    animTimeRef.current = 0;
    setSimSyncTick((t) => t + 1);
    if (preset === 'coherent') {
      setParams((p) => ({
        ...p,
        loPhaseDeg: 0,
        loFreqOffset: 0,
        lpfEnabled: true,
        lpfCutoff: 10,
      }));
    } else {
      setParams((p) => ({
        ...p,
        loPhaseDeg: 90,
        loFreqOffset: 0,
        lpfEnabled: true,
        lpfCutoff: 10,
      }));
    }
  };

  // Semantic receiver status classification for SSB-SC
  const lpfEnabled = params.lpfEnabled !== false;
  const isFreqSynced = Math.abs(params.loFreqOffset) < 0.05;
  const isPhaseSynced = Math.abs(params.loPhaseDeg) < 2;
  const isLocked = isFreqSynced && isPhaseSynced && lpfEnabled;
  const isHilbert90 = isFreqSynced && Math.abs(Math.abs(params.loPhaseDeg) - 90) <= 3;
  const isUsb = params.sideband === 'usb';
  const cosTheta = Math.cos((params.loPhaseDeg * Math.PI) / 180);
  const sinTheta = Math.sin((params.loPhaseDeg * Math.PI) / 180);

  const receiverStatusLabel = !isFreqSynced
    ? `LO Frequency Shift (Δf = ${params.loFreqOffset > 0 ? '+' : ''}${params.loFreqOffset.toFixed(1)} Hz)`
    : isHilbert90
    ? `Hilbert Quadrature Output (±m̂(t) at θ = ${params.loPhaseDeg}°)`
    : !isPhaseSynced
    ? `LO Phase Rotation (θ = ${params.loPhaseDeg}°)`
    : !lpfEnabled
    ? 'LPF Bypassed (2fc Ripple Leaking)'
    : `Synchronous Phase Lock (${params.sideband.toUpperCase()} · θ = 0°)`;

  // Plot a Float64Array inside a specific oscilloscope channel lane
  const plotLaneSeries = (
    ctx: CanvasRenderingContext2D,
    values: ArrayLike<number>,
    padL: number,
    plotW: number,
    laneTop: number,
    laneH: number,
    maxAmp: number,
    color: string,
    lineWidth = 1.85,
    dash: number[] = []
  ) => {
    const centerY = laneTop + laneH / 2;
    const yScale = (laneH / 2 - 4) / Math.max(0.1, maxAmp);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, laneTop, plotW, laneH);
    ctx.clip();

    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.lineJoin = 'round';
    ctx.beginPath();

    const n = values.length;
    const invNMinus1 = n > 1 ? 1 / (n - 1) : 1;
    for (let i = 0; i < n; i++) {
      const x = padL + i * invNMinus1 * plotW;
      const y = centerY - values[i] * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  // Unified Oscilloscope Canvas Drawer (Displays Active Stage 01..05)
  const drawUnifiedOscilloscope = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const activeSim = simRef.current;
    const activeTime = animTimeRef.current;
    const activeParams = paramsRef.current;
    const dark = isDarkRef.current;
    const ct = getCanvasTheme(dark);
    const skyColor = dark ? '#38BDF8' : '#0284C7';
    const violetColor = dark ? '#A78BFA' : '#7C3AED';
    const activeIsUsb = activeParams.sideband === 'usb';
    const activeLpf = activeParams.lpfEnabled !== false;

    const ssbPeakMax = Math.max(
      1.8,
      (activeParams.carrierAmp * activeParams.messageAmp) * 0.72
    );
    const row5MaxAmp = showPreLpfOverlay
      ? Math.max(2.5, activeParams.messageAmp * 2.2)
      : Math.max(2.0, activeParams.messageAmp * 1.45);

    interface ChannelSpec {
      id: StageId;
      chLabel: string;
      sigLabel: string;
      subLabel: string;
      color: string;
      maxAmp: number;
    }

    const allChannels: ChannelSpec[] = [
      {
        id: 1,
        chLabel: '01',
        sigLabel: 'm(t)',
        subLabel: `${activeParams.messageFreq.toFixed(1)}Hz · Am=${activeParams.messageAmp.toFixed(1)}V`,
        color: skyColor,
        maxAmp: Math.max(2.0, activeParams.messageAmp * 1.25),
      },
      {
        id: 2,
        chLabel: '02',
        sigLabel: 'c(t)',
        subLabel: `${activeParams.carrierFreq}Hz · Ac=${activeParams.carrierAmp.toFixed(1)}V`,
        color: dark ? '#94A3B8' : '#64748B',
        maxAmp: Math.max(2.0, activeParams.carrierAmp * 1.25),
      },
      {
        id: 3,
        chLabel: '03',
        sigLabel: activeIsUsb ? 's_USB(t)' : 's_LSB(t)',
        subLabel: `${activeIsUsb ? 'USB (fc+fm)' : 'LSB (fc−fm)'} · No Carrier`,
        color: activeIsUsb ? ct.terracotta : skyColor,
        maxAmp: ssbPeakMax,
      },
      {
        id: 4,
        chLabel: '04',
        sigLabel: 'crx(t)',
        subLabel: `θ=${activeParams.loPhaseDeg}° Δf=${activeParams.loFreqOffset.toFixed(1)}Hz`,
        color: ct.amber,
        maxAmp: 1.35,
      },
      {
        id: 5,
        chLabel: '05',
        sigLabel: 'm̂(t)',
        subLabel: activeLpf ? `v(t) + LPF ${activeParams.lpfCutoff}Hz` : 'v(t) · LPF Bypass',
        color: ct.emerald,
        maxAmp: row5MaxAmp,
      },
    ];

    const ch = allChannels.find((c) => c.id === activeStageFilter) || allChannels[0];
    const isCompact = w < 560;
    const padL = isCompact ? 86 : 138;
    const padR = 14;
    const padT = 6;
    const padB = 22;
    const plotW = Math.max(80, w - padL - padR);
    const bandH = Math.max(100, h - padT - padB);
    const bandTop = padT;
    const centerY = bandTop + bandH / 2;

    // 1. Lane background, gridlines, and 0V baseline
    ctx.fillStyle = ct.surface;
    ctx.fillRect(4, bandTop, w - 8, bandH);
    ctx.strokeStyle = ct.gridMajor;
    ctx.lineWidth = 1;
    ctx.strokeRect(4, bandTop, w - 8, bandH);

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      [-0.5, 0.5].forEach((frac) => {
        const y = centerY - frac * (bandH / 2);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      for (let i = 1; i < 8; i++) {
        const x = padL + (i / 8) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + bandH);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // 0V baseline
    ctx.strokeStyle = ct.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, centerY);
    ctx.lineTo(w - padR, centerY);
    ctx.stroke();

    // Main Y-axis divider
    ctx.strokeStyle = ct.axisMuted;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + bandH);
    ctx.stroke();

    // Left gutter metadata
    ctx.fillStyle = ch.color;
    ctx.fillRect(8, bandTop + 4, 3, Math.max(8, bandH - 8));

    ctx.textAlign = 'left';
    ctx.fillStyle = ch.color;
    ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`${ch.chLabel} ${ch.sigLabel}`, 16, !isCompact ? centerY - 5 : centerY + 3.5);

    if (!isCompact) {
      ctx.fillStyle = ct.inkMuted;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText(ch.subLabel, 16, centerY + 9);
    }

    // Y-axis ticks
    ctx.textAlign = 'right';
    ctx.fillStyle = ct.axisMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillText(`+${ch.maxAmp.toFixed(1)}`, padL - 5, bandTop + 12);
    ctx.fillText('0', padL - 5, centerY + 3);
    ctx.fillText(`-${ch.maxAmp.toFixed(1)}`, padL - 5, bandTop + bandH - 4);

    // Plot active stage waveforms & annotations
    const traceTop = bandTop + 2;
    const traceH = Math.max(16, bandH - 4);
    const badgeBg = dark ? 'rgba(26, 25, 23, 0.92)' : 'rgba(255, 255, 255, 0.9)';

    if (ch.id === 1) {
      if (showHilbertOverlay) {
        plotLaneSeries(ctx, activeSim.mHilbertValues, padL, plotW, traceTop, traceH, ch.maxAmp, ct.amber, 1.35, [5, 4]);
      }
      plotLaneSeries(ctx, activeSim.mValues, padL, plotW, traceTop, traceH, ch.maxAmp, ch.color, 2.0);

      const periodSec = 1 / Math.max(0.5, activeParams.messageFreq);
      if (periodSec <= 0.85 && bandH >= 80) {
        const pW = (periodSec / windowDuration) * plotW;
        const bY = bandTop + 16;
        ctx.save();
        ctx.strokeStyle = skyColor;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(padL + 6, bY - 4);
        ctx.lineTo(padL + 6, bY);
        ctx.lineTo(padL + 6 + pW, bY);
        ctx.lineTo(padL + 6 + pW, bY - 4);
        ctx.stroke();
        ctx.fillStyle = skyColor;
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`1 Cycle T = ${periodSec.toFixed(2)}s`, padL + 8, bY + 11);
        ctx.restore();
      }

      activeSim.zeroCrossings.forEach((tCross) => {
        const frac = (tCross - activeTime) / windowDuration;
        if (frac >= 0 && frac <= 1) {
          const x = padL + frac * plotW;
          ctx.fillStyle = ct.terracotta;
          ctx.beginPath();
          ctx.arc(x, centerY, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    } else if (ch.id === 2) {
      plotLaneSeries(ctx, activeSim.cValues, padL, plotW, traceTop, traceH, ch.maxAmp, ch.color, 1.35);
      ctx.save();
      ctx.fillStyle = badgeBg;
      ctx.strokeStyle = ct.gridMajor;
      ctx.lineWidth = 1;
      const badgeW = 205;
      ctx.fillRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.strokeRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.fillStyle = ct.ink;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${(activeParams.carrierFreq / activeParams.messageFreq).toFixed(1)}× faster than m(t) · ±${activeParams.carrierAmp.toFixed(1)}V`,
        w - padR - 10,
        bandTop + 18
      );
      ctx.restore();
    } else if (ch.id === 3) {
      if (showAnalyticEnvelope) {
        plotLaneSeries(ctx, activeSim.envPosValues, padL, plotW, traceTop, traceH, ch.maxAmp, dark ? '#94A3B8' : '#475569', 1.2, [5, 4]);
        plotLaneSeries(ctx, activeSim.envNegValues, padL, plotW, traceTop, traceH, ch.maxAmp, dark ? '#94A3B8' : '#475569', 1.2, [5, 4]);
      }
      plotLaneSeries(ctx, activeSim.sActiveValues, padL, plotW, traceTop, traceH, ch.maxAmp, ch.color, 1.65);

      const ssbFreqLabel =
        activeParams.messageShape === 'single_tone'
          ? `${activeIsUsb ? activeParams.carrierFreq + activeParams.messageFreq : activeParams.carrierFreq - activeParams.messageFreq}Hz`
          : `BW=${activeSim.messageBandwidthHz.toFixed(1)}Hz`;

      ctx.save();
      ctx.fillStyle = badgeBg;
      ctx.strokeStyle = ct.gridMajor;
      ctx.lineWidth = 1;
      const badgeW = 216;
      ctx.fillRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.strokeRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.fillStyle = ch.color;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${activeIsUsb ? 'USB (fc+fm)' : 'LSB (fc−fm)'} · ${ssbFreqLabel} · Carrier 0V`,
        w - padR - 10,
        bandTop + 18
      );
      ctx.restore();
    } else if (ch.id === 4) {
      if (showCarrierRefOverlay) {
        plotLaneSeries(ctx, activeSim.cRxRefValues, padL, plotW, traceTop, traceH, ch.maxAmp, ct.axisMuted, 1.15, [3, 3]);
      }
      plotLaneSeries(ctx, activeSim.cRxValues, padL, plotW, traceTop, traceH, ch.maxAmp, ch.color, 1.55);

      ctx.save();
      ctx.fillStyle = badgeBg;
      ctx.strokeStyle = ct.gridMajor;
      ctx.lineWidth = 1;
      const badgeW = 228;
      ctx.fillRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.strokeRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.fillStyle = Math.abs(activeParams.loFreqOffset) > 0.05 ? ct.terracotta : ct.amber;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      const fLoVal = Math.max(1, activeParams.carrierFreq + activeParams.loFreqOffset);
      ctx.fillText(
        `f_LO=${fLoVal.toFixed(1)}Hz · θ=${activeParams.loPhaseDeg}° · ${activeIsUsb ? 'USB' : 'LSB'} RX`,
        w - padR - 10,
        bandTop + 18
      );
      ctx.restore();
    } else if (ch.id === 5) {
      if (showPreLpfOverlay) {
        plotLaneSeries(
          ctx,
          activeSim.vValues,
          padL,
          plotW,
          traceTop,
          traceH,
          ch.maxAmp,
          dark ? 'rgba(167, 139, 250, 0.65)' : 'rgba(124, 58, 237, 0.58)',
          1.25
        );
      }
      plotLaneSeries(ctx, activeSim.mTargetValues, padL, plotW, traceTop, traceH, ch.maxAmp, ct.axisMuted, 1.4, [5, 4]);
      plotLaneSeries(ctx, activeSim.mHatValues, padL, plotW, traceTop, traceH, ch.maxAmp, ch.color, 2.2);

      ctx.save();
      ctx.fillStyle = badgeBg;
      ctx.strokeStyle = ct.gridMajor;
      ctx.lineWidth = 1;
      const badgeW = 224;
      ctx.fillRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.strokeRect(w - padR - badgeW - 4, bandTop + 6, badgeW, 18);
      ctx.fillStyle = activeLpf ? ct.emerald : violetColor;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        activeLpf
          ? `LPF Active (${activeParams.lpfCutoff}Hz) · r=${activeSim.correlation.toFixed(2)}`
          : 'LPF Bypassed · 2fc Ripple Leaking',
        w - padR - 10,
        bandTop + 18
      );
      ctx.restore();
    }

    // Bottom Synchronized Time Axis
    ctx.fillStyle = ct.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const numTimeTicks = isCompact ? 4 : 8;
    for (let i = 0; i <= numTimeTicks; i++) {
      const frac = i / numTimeTicks;
      const x = padL + frac * plotW;
      const tVal = activeTime + frac * windowDuration;
      ctx.strokeStyle = ct.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padT + bandH);
      ctx.lineTo(x, padT + bandH + 4);
      ctx.stroke();

      const alignedX = i === 0 ? x + 12 : i === numTimeTicks ? x - 14 : x;
      ctx.fillText(`${tVal.toFixed(2)}s`, alignedX, h - 5);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = ct.inkSecondary;
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillText('SYNC TIMEBASE →', 8, h - 5);
  };

  // Unified Stacked Dual-Spectrum Analyzer (TX |S_SSB(f)| Top + RX |V(f)| & LPF Bottom)
  const drawUnifiedSpectrum = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const activeSim = simRef.current;
    const activeParams = paramsRef.current;
    const dark = isDarkRef.current;
    const ct = getCanvasTheme(dark);
    const skyColor = dark ? '#38BDF8' : '#0284C7';
    const violetColor = dark ? '#A78BFA' : '#7C3AED';
    const activeIsUsb = activeParams.sideband === 'usb';
    const activeLpf = activeParams.lpfEnabled !== false;

    const padL = 56;
    const padR = 24;
    const gapY = 38;
    const padT = 26;
    const padB = 30;
    const panelH = Math.max(110, (h - padT - padB - gapY) / 2);
    const plotW = Math.max(80, w - padL - padR);

    // --- TOP PANEL: TX Spectrum |S_SSB(f)| ---
    const txTop = padT;
    const txBaseY = txTop + panelH;
    const maxTxFreq = Math.max(55, activeParams.carrierFreq + activeSim.messageBandwidthHz * 2 + 8);
    const maxTxAmp = Math.max(
      1.5,
      ...activeSim.txSpectrum.map((l) => l.amplitude * 1.35)
    );
    const txFreqToX = (f: number) => padL + (f / maxTxFreq) * plotW;

    ctx.fillStyle = ct.ink;
    ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `TX SPECTRUM |S_${activeIsUsb ? 'USB' : 'LSB'}(f)| — Carrier Suppressed (fc=${activeParams.carrierFreq}Hz) · ${
        activeIsUsb ? 'USB Retained / LSB Removed' : 'LSB Retained / USB Removed'
      }`,
      padL,
      txTop - 9
    );

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      [0.25, 0.5, 0.75, 1].forEach((r) => {
        const y = txBaseY - r * panelH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // Shaded active sideband region
    const sbStart = activeIsUsb
      ? activeParams.carrierFreq
      : Math.max(0, activeParams.carrierFreq - activeSim.messageBandwidthHz);
    const sbEnd = activeIsUsb
      ? activeParams.carrierFreq + activeSim.messageBandwidthHz
      : activeParams.carrierFreq;
    const sbX1 = txFreqToX(sbStart);
    const sbX2 = txFreqToX(sbEnd);
    ctx.fillStyle = activeIsUsb
      ? dark
        ? 'rgba(226, 115, 74, 0.12)'
        : 'rgba(200, 90, 50, 0.09)'
      : dark
      ? 'rgba(56, 189, 248, 0.12)'
      : 'rgba(2, 132, 199, 0.09)';
    ctx.fillRect(sbX1, txTop, Math.max(6, sbX2 - sbX1), panelH);

    ctx.strokeStyle = ct.axisMuted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, txTop);
    ctx.lineTo(padL, txBaseY);
    ctx.lineTo(w - padR, txBaseY);
    ctx.stroke();

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxTxAmp.toFixed(1)}V`, padL - 6, txTop + 6);
    ctx.fillText('0', padL - 6, txBaseY + 3);

    ctx.textAlign = 'center';
    for (let f = 0; f <= maxTxFreq; f += 10) {
      ctx.fillText(`${f}`, txFreqToX(f), txBaseY + 13);
    }

    // Suppressed carrier marker at fc (0V)
    const fcX = txFreqToX(activeParams.carrierFreq);
    ctx.save();
    ctx.strokeStyle = ct.inkMuted;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, txBaseY);
    ctx.lineTo(fcX, txTop + 14);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(fcX, txBaseY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = ct.surface;
    ctx.fill();
    ctx.strokeStyle = ct.terracotta;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = ct.inkMuted;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText(`fc=${activeParams.carrierFreq}Hz (0V Suppressed)`, fcX, txTop + 10);
    ctx.restore();

    // Plot active retained sideband & removed opposite sideband markers
    activeSim.txSpectrum.forEach((line) => {
      if (line.kind === 'carrier') return;
      const x = txFreqToX(line.freq);
      if (x < padL || x > w - padR) return;

      if (line.kind === 'removed_lsb' || line.kind === 'removed_usb') {
        if (!showRemovedSidebandMarker) return;
        ctx.save();
        const ghostH = panelH * 0.42;
        ctx.strokeStyle = ct.axisMuted;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, txBaseY);
        ctx.lineTo(x, txBaseY - ghostH);
        ctx.stroke();
        ctx.setLineDash([]);

        // Cross mark at baseline
        ctx.strokeStyle = ct.red;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x - 4, txBaseY - 4);
        ctx.lineTo(x + 4, txBaseY + 4);
        ctx.moveTo(x + 4, txBaseY - 4);
        ctx.lineTo(x - 4, txBaseY + 4);
        ctx.stroke();

        if (line.label) {
          ctx.fillStyle = ct.red;
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`× ${line.label} (${line.freq.toFixed(1)}Hz)`, x, txBaseY - ghostH - 6);
        }
        ctx.restore();
        return;
      }

      const stemH = (line.amplitude / maxTxAmp) * (panelH - 20);
      const topY = txBaseY - stemH;
      const color = line.kind === 'lsb' ? skyColor : ct.terracotta;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x, txBaseY);
      ctx.lineTo(x, topY);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, topY, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      if (line.label) {
        ctx.fillStyle = color;
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${line.label} (${line.freq.toFixed(1)}Hz)`, x, topY - 7);
      }
    });

    // --- BOTTOM PANEL: RX Demodulator Pre-LPF Spectrum |V(f)| & LPF |H(f)| ---
    const rxTop = txBaseY + gapY;
    const rxBaseY = rxTop + panelH;
    const maxRxFreq = Math.max(70, 2 * activeParams.carrierFreq + activeSim.messageBandwidthHz * 2 + 8);
    const maxRxAmp = Math.max(
      1.5,
      ...activeSim.rxPreFilterSpectrum.map((l) => l.amplitude * 1.25)
    );
    const rxFreqToX = (f: number) => padL + (f / maxRxFreq) * plotW;

    ctx.fillStyle = ct.ink;
    ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `RX DEMODULATOR SPECTRUM |V(f)| — Baseband vs ${
        activeIsUsb ? `2fc+fm=${(2 * activeParams.carrierFreq + activeParams.messageFreq).toFixed(0)}Hz` : `2fc−fm=${(2 * activeParams.carrierFreq - activeParams.messageFreq).toFixed(0)}Hz`
      } & LPF Passband`,
      padL,
      rxTop - 9
    );

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      [0.25, 0.5, 0.75, 1].forEach((r) => {
        const y = rxBaseY - r * panelH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    if (activeLpf) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, rxBaseY);
      for (let i = 0; i <= 160; i++) {
        const f = (i / 160) * maxRxFreq;
        const mag = evaluateSsbLpfMagnitude(f, activeParams.lpfCutoff);
        ctx.lineTo(rxFreqToX(f), rxBaseY - mag * (panelH - 12));
      }
      ctx.lineTo(w - padR, rxBaseY);
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(52, 211, 153, 0.12)' : 'rgba(5, 150, 105, 0.09)';
      ctx.fill();

      ctx.strokeStyle = ct.emerald;
      ctx.lineWidth = 1.75;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const f = (i / 160) * maxRxFreq;
        const mag = evaluateSsbLpfMagnitude(f, activeParams.lpfCutoff);
        const x = rxFreqToX(f);
        const y = rxBaseY - mag * (panelH - 12);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      const cutX = rxFreqToX(activeParams.lpfCutoff);
      ctx.fillStyle = ct.emerald;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`LPF fc=${activeParams.lpfCutoff}Hz`, Math.min(cutX + 4, w - padR - 80), rxTop + 10);
    }

    ctx.strokeStyle = ct.axisMuted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, rxTop);
    ctx.lineTo(padL, rxBaseY);
    ctx.lineTo(w - padR, rxBaseY);
    ctx.stroke();

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxRxAmp.toFixed(1)}V`, padL - 6, rxTop + 6);
    ctx.fillText('0', padL - 6, rxBaseY + 3);

    ctx.textAlign = 'center';
    const step = maxRxFreq > 80 ? 20 : 10;
    for (let f = 0; f <= maxRxFreq; f += step) {
      ctx.fillText(`${f}`, rxFreqToX(f), rxBaseY + 13);
    }
    ctx.fillStyle = ct.inkSecondary;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText('Frequency f (Hz)', padL + plotW / 2, h - 5);

    activeSim.rxPreFilterSpectrum.forEach((line) => {
      const x = rxFreqToX(line.freq);
      if (x < padL || x > w - padR) return;
      const stemH = (line.amplitude / maxRxAmp) * (panelH - 18);
      const topY = rxBaseY - stemH;
      const color = line.kind === 'baseband' ? ct.emerald : violetColor;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, rxBaseY);
      ctx.lineTo(x, topY);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, topY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      if (line.label) {
        ctx.fillStyle = color;
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(line.label, x, topY - 6);
      }
    });
  };

  const drawUnifiedCanvas = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (canvasViewModeRef.current === 'spectrum') {
      drawUnifiedSpectrum(ctx, w, h);
    } else {
      drawUnifiedOscilloscope(ctx, w, h);
    }
  };

  // Right Control Sidebar Content (Quick Presets + Active Stage Controls + Telemetry HUD)
  const renderControlsSidebar = () => (
    <div className="space-y-3">
      {/* Main Interactive Parameter Deck */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
          <span className="text-xs font-mono uppercase tracking-wider text-[#1A1917] font-bold flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Stage 0{activeStageFilter} Controls</span>
          </span>
          <button
            type="button"
            onClick={handleResetParameters}
            className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* Quick Presets */}
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1">
            Quick Presets
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('coherent')}
              className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                isLocked
                  ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-white'
              }`}
            >
              01. Coherent Lock
            </button>
            <button
              type="button"
              onClick={() => applyPreset('hilbert90')}
              className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                isHilbert90
                  ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-white'
              }`}
            >
              02. 90° Hilbert Shift
            </button>
          </div>
        </div>

        {/* STAGE 01: Message Signal m(t) */}
        {activeStageFilter === 1 && (
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A1917] flex items-center gap-1.5">
                <span className="font-mono text-[#0284C7]">01</span>
                <span>Message Signal m(t)</span>
              </span>
              <span className="text-[10px] font-mono text-[#0284C7] bg-[#F0F9FF] px-1.5 py-0.5 rounded border border-[#BAE6FD] tabular-nums">
                B = {sim.messageBandwidthHz.toFixed(1)} Hz
              </span>
            </div>

            {/* Waveform Shape Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'single_tone', label: 'Cosine', path: 'M 2 3 Q 7 3 9 9 T 16 15 T 23 9 T 28 3' },
                  { id: 'two_tone', label: '2-Tone', path: 'M 2 4 C 5 4 6 13 9 12 C 12 11 13 4 16 9 C 19 14 21 6 24 6 C 26 6 27 12 28 11' },
                  { id: 'bandlimited_pulse', label: 'Multi-Tone', path: 'M 2 11 Q 6 2 10 9 T 18 13 T 24 5 L 28 10' },
                ] as Array<{ id: MessageShape; label: string; path: string }>
              ).map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => updateParams({ messageShape: wf.id })}
                  className={`py-1.5 px-1 rounded text-[10.5px] font-mono border transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                    params.messageShape === wf.id
                      ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  <svg viewBox="0 0 30 18" className="w-7 h-3.5 overflow-visible" aria-hidden="true">
                    <line x1="1" y1="9" x2="29" y2="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
                    <path d={wf.path} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>{wf.label}</span>
                </button>
              ))}
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-fm" className="text-[#585651] font-medium">
                  Message Freq (f_m)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1.0}
                    max={5.0}
                    step={0.5}
                    value={params.messageFreq}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        updateParams({ messageFreq: Math.max(1.0, Math.min(5.0, val)) });
                      }
                    }}
                    className="w-12 text-right font-mono text-[11px] font-bold text-[#0284C7] bg-[#FAF9F6] border border-[#E6E4DD] rounded px-1 py-0.2 tabular-nums"
                    aria-label="Message frequency numeric input"
                  />
                  <span className="text-[10px] font-mono text-[#75736E]">Hz</span>
                </div>
              </div>
              <input
                id="ssb-fm"
                type="range"
                min="1.0"
                max="5.0"
                step="0.5"
                value={params.messageFreq}
                onChange={(e) => updateParams({ messageFreq: parseFloat(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] font-mono text-[#8A8882]">
                <span>1.0 Hz (Slower)</span>
                <span>5.0 Hz (Faster)</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-am" className="text-[#585651] font-medium">
                  Message Amp (A_m)
                </label>
                <span className="font-mono font-bold text-[#0284C7] tabular-nums">
                  ±{params.messageAmp.toFixed(1)} V
                </span>
              </div>
              <input
                id="ssb-am"
                type="range"
                min="0.5"
                max="2.5"
                step="0.1"
                value={params.messageAmp}
                onChange={(e) => updateParams({ messageAmp: parseFloat(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
            </div>

            <label className="flex items-start justify-between gap-2 p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] cursor-pointer select-none">
              <div>
                <div className="text-[11px] font-mono text-[#1A1917] font-semibold">Hilbert Transform m̂(t)</div>
                <div className="text-[10px] text-[#75736E]">Amber dashed 90° phase-shifted wave</div>
              </div>
              <input
                type="checkbox"
                checked={showHilbertOverlay}
                onChange={(e) => setShowHilbertOverlay(e.target.checked)}
                className="accent-[#D97706] rounded mt-0.5"
              />
            </label>
          </div>
        )}

        {/* STAGE 02: Carrier Signal c(t) */}
        {activeStageFilter === 2 && (
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A1917] flex items-center gap-1.5">
                <span className="font-mono text-[#C85A32]">02</span>
                <span>Carrier Signal c(t)</span>
              </span>
              <span className="text-[10px] font-mono text-[#C85A32] font-bold bg-[#FBF4F0] px-1.5 py-0.5 rounded border border-[#C85A32]/25 tabular-nums">
                {(params.carrierFreq / params.messageFreq).toFixed(1)}× faster
              </span>
            </div>

            <div className="p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-1">
              <div className="flex items-center justify-between text-[9.5px] font-mono text-[#75736E]">
                <span className="text-[#0284C7] font-semibold">Message ({params.messageFreq.toFixed(1)}Hz)</span>
                <span>vs</span>
                <span className="text-[#C85A32] font-semibold">Carrier ({params.carrierFreq}Hz)</span>
              </div>
              <svg viewBox="0 0 180 34" className="w-full h-8" aria-label="Message vs carrier frequency visual">
                <path
                  d="M 2 9 Q 24 2, 46 9 T 90 9 T 134 9 T 178 9"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="1.6"
                />
                <path
                  d={Array.from({ length: 72 }, (_, idx) => {
                    const x = 2 + (idx / 71) * 176;
                    const cycles = Math.max(6, Math.round(params.carrierFreq / 2.5));
                    const y = 24 - 6 * (params.carrierAmp / 3) * Math.cos((idx / 71) * Math.PI * 2 * cycles);
                    return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                  }).join(' ')}
                  fill="none"
                  stroke="#C85A32"
                  strokeWidth="1.25"
                />
              </svg>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-fc" className="text-[#585651] font-medium">
                  Carrier Freq (f_c)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={16}
                    max={36}
                    step={1}
                    value={params.carrierFreq}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        updateParams({ carrierFreq: Math.max(16, Math.min(36, val)) });
                      }
                    }}
                    className="w-12 text-right font-mono text-[11px] font-bold text-[#1A1917] bg-[#FAF9F6] border border-[#E6E4DD] rounded px-1 py-0.2 tabular-nums"
                    aria-label="Carrier frequency numeric input"
                  />
                  <span className="text-[10px] font-mono text-[#75736E]">Hz</span>
                </div>
              </div>
              <input
                id="ssb-fc"
                type="range"
                min="16"
                max="36"
                step="1"
                value={params.carrierFreq}
                onChange={(e) => updateParams({ carrierFreq: parseInt(e.target.value, 10) })}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-ac" className="text-[#585651] font-medium">
                  Carrier Amp (A_c)
                </label>
                <span className="font-mono font-bold text-[#1A1917] tabular-nums">
                  ±{params.carrierAmp.toFixed(1)} V
                </span>
              </div>
              <input
                id="ssb-ac"
                type="range"
                min="0.5"
                max="3.0"
                step="0.1"
                value={params.carrierAmp}
                onChange={(e) => updateParams({ carrierAmp: parseFloat(e.target.value) })}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* STAGE 03: SSB-SC Modulated Signal s(t) with USB / LSB Selection */}
        {activeStageFilter === 3 && (
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A1917] flex items-center gap-1.5">
                <span className="font-mono text-[#C85A32]">03</span>
                <span>SSB-SC Signal s(t)</span>
              </span>
              <span className="text-[10px] font-mono text-[#75736E] tabular-nums">
                Peak ±{((params.carrierAmp * params.messageAmp) / 2).toFixed(2)}V
              </span>
            </div>

            {/* USB / LSB Sideband Selection Switch */}
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1">
                Sideband Selection
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    {
                      id: 'usb',
                      title: 'USB',
                      sub: 'Upper Sideband',
                      freq: `fc + fm = ${(params.carrierFreq + params.messageFreq).toFixed(1)}Hz`,
                    },
                    {
                      id: 'lsb',
                      title: 'LSB',
                      sub: 'Lower Sideband',
                      freq: `fc − fm = ${(params.carrierFreq - params.messageFreq).toFixed(1)}Hz`,
                    },
                  ] as Array<{ id: SidebandMode; title: string; sub: string; freq: string }>
                ).map((opt) => {
                  const active = params.sideband === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateParams({ sideband: opt.id })}
                      aria-pressed={active}
                      className={`p-2 rounded border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1A1917] text-white border-[#1A1917]'
                          : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                        <span>{opt.title}</span>
                        <span className={`text-[9.5px] ${active ? 'text-[#E2734A]' : 'text-[#8A8882]'}`}>
                          {active ? 'ACTIVE' : 'SELECT'}
                        </span>
                      </div>
                      <div className={`text-[10px] font-sans ${active ? 'text-[#D6D3CB]' : 'text-[#75736E]'}`}>
                        {opt.sub}
                      </div>
                      <div className={`text-[9.5px] font-mono mt-0.5 tabular-nums ${active ? 'text-white/90' : 'text-[#8A8882]'}`}>
                        {opt.freq}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Visual Hartley Block Diagram */}
            <div className="p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] flex items-center justify-between text-[10px] font-mono">
              <span className="px-1.5 py-0.5 rounded bg-[#F0F9FF] border border-[#BAE6FD] text-[#0284C7] font-bold">
                m, m̂
              </span>
              <span className="text-[#75736E] font-bold">{isUsb ? '−' : '+'}</span>
              <span className="px-1.5 py-0.5 rounded bg-white border border-[#E6E4DD] text-[#585651] font-bold">
                {isUsb ? 'USB' : 'LSB'}
              </span>
              <span className="text-[#75736E] font-bold">=</span>
              <span className="px-1.5 py-0.5 rounded bg-[#FBF4F0] border border-[#C85A32]/30 text-[#C85A32] font-bold">
                s_{params.sideband.toUpperCase()}(t)
              </span>
            </div>

            {/* Time Wave vs Frequencies View Switcher */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setCanvasViewMode('oscilloscope')}
                className={`py-1.5 rounded border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                  canvasViewMode === 'oscilloscope'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                Time Wave s(t)
              </button>
              <button
                type="button"
                onClick={() => setCanvasViewMode('spectrum')}
                className={`py-1.5 rounded border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                  canvasViewMode === 'spectrum'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                Frequencies |S(f)|
              </button>
            </div>

            <div className="space-y-1.5 pt-0.5">
              <label className="flex items-start justify-between gap-2 p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] cursor-pointer select-none">
                <div>
                  <div className="text-[11px] font-mono text-[#1A1917] font-semibold">Analytic Envelope</div>
                  <div className="text-[10px] text-[#75736E]">Dashed outline tracing ±(Ac/2)|m + jm̂|</div>
                </div>
                <input
                  type="checkbox"
                  checked={showAnalyticEnvelope}
                  onChange={(e) => setShowAnalyticEnvelope(e.target.checked)}
                  className="accent-[#0284C7] rounded mt-0.5"
                />
              </label>

              <label className="flex items-start justify-between gap-2 p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] cursor-pointer select-none">
                <div>
                  <div className="text-[11px] font-mono text-[#1A1917] font-semibold">
                    Mark Removed {isUsb ? 'LSB' : 'USB'} in Spectrum
                  </div>
                  <div className="text-[10px] text-[#75736E]">Highlights eliminated sideband &amp; 0V carrier</div>
                </div>
                <input
                  type="checkbox"
                  checked={showRemovedSidebandMarker}
                  onChange={(e) => setShowRemovedSidebandMarker(e.target.checked)}
                  className="accent-[#C85A32] rounded mt-0.5"
                />
              </label>
            </div>

            <div className="p-2 bg-[#FAF9F6] rounded border border-[#E6E4DD] overflow-x-auto">
              <MathView
                math={
                  isUsb
                    ? 's_{\\text{USB}}(t) = \\frac{A_c}{2}[m(t)\\cos(2\\pi f_c t) - \\widehat{m}(t)\\sin(2\\pi f_c t)]'
                    : 's_{\\text{LSB}}(t) = \\frac{A_c}{2}[m(t)\\cos(2\\pi f_c t) + \\widehat{m}(t)\\sin(2\\pi f_c t)]'
                }
                displayMode={true}
              />
            </div>
          </div>
        )}

        {/* STAGE 04: Receiver Local Oscillator crx(t) */}
        {activeStageFilter === 4 && (
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A1917] flex items-center gap-1.5">
                <span className="font-mono text-[#D97706]">04</span>
                <span>Receiver LO crx(t)</span>
              </span>
              <span className="text-[10px] font-mono font-bold text-[#D97706] tabular-nums">
                cos θ={cosTheta.toFixed(2)} · sin θ={sinTheta.toFixed(2)}
              </span>
            </div>

            {/* Interactive SVG Phase Alignment Compass */}
            {(() => {
              const rad = (params.loPhaseDeg * Math.PI) / 180;
              const rxX = 36 + 24 * Math.cos(rad);
              const rxY = 36 - 24 * Math.sin(rad);
              const inPhasePct = Math.round(Math.abs(cosTheta) * 100);
              return (
                <div className="p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] flex items-center gap-3">
                  <svg viewBox="0 0 72 72" className="w-16 h-16 shrink-0" aria-label="SSB LO phase alignment compass">
                    <circle cx="36" cy="36" r="28" fill="#FFFFFF" stroke="#E6E4DD" strokeWidth="1.2" />
                    <line x1="8" y1="36" x2="64" y2="36" stroke="#F0EFEA" strokeWidth="1" />
                    <line x1="36" y1="8" x2="36" y2="64" stroke="#F0EFEA" strokeWidth="1" />
                    <line x1="36" y1="36" x2="60" y2="36" stroke="#94A3B8" strokeWidth="2" strokeDasharray="2 2" />
                    <circle cx="60" cy="36" r="2.5" fill="#94A3B8" />
                    <line
                      x1="36"
                      y1="36"
                      x2={rxX}
                      y2={rxY}
                      stroke={isLocked ? '#059669' : '#D97706'}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                    <circle cx={rxX} cy={rxY} r="3" fill={isLocked ? '#059669' : '#D97706'} />
                    <circle cx="36" cy="36" r="2.5" fill="#1A1917" />
                  </svg>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-[10px] font-mono text-[#75736E]">
                      TX (0°) vs LO ({params.loPhaseDeg}°) · {params.sideband.toUpperCase()}
                    </div>
                    <div className="h-2 w-full bg-[#E6E4DD] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          isLocked ? 'bg-[#059669]' : 'bg-[#D97706]'
                        }`}
                        style={{ width: `${inPhasePct}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono font-bold text-[#1A1917]">
                      {isHilbert90
                        ? 'Hilbert ±m̂(t) (No Null in SSB!)'
                        : `${inPhasePct}% In-Phase m(t)`}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-theta" className="text-[#585651] font-medium">
                  LO Phase Error (θ)
                </label>
                <span className="font-mono font-bold text-[#D97706] tabular-nums">
                  {params.loPhaseDeg > 0 ? `+${params.loPhaseDeg}` : params.loPhaseDeg}°
                </span>
              </div>
              <input
                id="ssb-theta"
                type="range"
                min="-180"
                max="180"
                step="5"
                value={params.loPhaseDeg}
                onChange={(e) => updateParams({ loPhaseDeg: parseInt(e.target.value, 10) })}
                className="w-full accent-[#D97706] cursor-pointer"
              />
              <div className="mt-1 flex flex-wrap gap-1">
                {[0, 45, 90, 180].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => updateParams({ loPhaseDeg: deg })}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      params.loPhaseDeg === deg
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                    }`}
                  >
                    {deg === 0 ? '0° Lock' : deg === 90 ? '90° Hilbert' : `${deg}°`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-df" className="text-[#585651] font-medium">
                  LO Freq Offset (Δf)
                </label>
                <span className="font-mono font-bold text-[#D97706] tabular-nums">
                  {params.loFreqOffset > 0 ? `+${params.loFreqOffset.toFixed(1)}` : params.loFreqOffset.toFixed(1)} Hz
                </span>
              </div>
              <input
                id="ssb-df"
                type="range"
                min="-4.0"
                max="4.0"
                step="0.5"
                value={params.loFreqOffset}
                onChange={(e) => updateParams({ loFreqOffset: parseFloat(e.target.value) })}
                className="w-full accent-[#D97706] cursor-pointer"
              />
            </div>

            <label className="flex items-center justify-between p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[11px] font-mono cursor-pointer select-none">
              <span className="text-[#585651] font-medium">Show TX Carrier Reference</span>
              <input
                type="checkbox"
                checked={showCarrierRefOverlay}
                onChange={(e) => setShowCarrierRefOverlay(e.target.checked)}
                className="accent-[#D97706] rounded"
              />
            </label>
          </div>
        )}

        {/* STAGE 05: LPF & Recovered Message Signal m̂(t) */}
        {activeStageFilter === 5 && (
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A1917] flex items-center gap-1.5">
                <span className="font-mono text-[#059669]">05</span>
                <span>LPF &amp; Recovered m̂(t)</span>
              </span>
              <label className="flex items-center gap-1 text-[11px] font-mono cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lpfEnabled}
                  onChange={(e) => updateParams({ lpfEnabled: e.target.checked })}
                  className="accent-[#059669] rounded"
                />
                <span className="text-[#585651] font-semibold">
                  {lpfEnabled ? 'LPF Active' : 'Bypassed'}
                </span>
              </label>
            </div>

            {/* Visual Low-Pass Filter Gate Card */}
            <div className="p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-1.5 text-[10px] font-mono">
              <div className="flex items-center justify-between">
                <span className="text-[#059669] font-semibold">
                  Message ({sim.messageBandwidthHz.toFixed(1)}Hz)
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    !lpfEnabled || params.lpfCutoff >= sim.messageBandwidthHz
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : 'bg-[#FEF2F2] text-[#DC2626]'
                  }`}
                >
                  {!lpfEnabled || params.lpfCutoff >= sim.messageBandwidthHz ? 'PASSES' : 'CUT OFF!'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#7C3AED] font-semibold">
                  {isUsb ? `2fc+fm (${2 * params.carrierFreq + params.messageFreq}Hz)` : `2fc−fm (${2 * params.carrierFreq - params.messageFreq}Hz)`}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-bold ${
                    lpfEnabled && params.lpfCutoff < 2 * params.carrierFreq * 0.7
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : 'bg-[#F5F3FF] text-[#7C3AED]'
                  }`}
                >
                  {lpfEnabled && params.lpfCutoff < 2 * params.carrierFreq * 0.7 ? 'FILTERED OUT' : 'LEAKING!'}
                </span>
              </div>
            </div>

            {lpfEnabled && (
              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <label htmlFor="ssb-lpf" className="text-[#585651] font-medium">
                    LPF Cutoff (f_cut)
                  </label>
                  <span className="font-mono font-bold text-[#059669] tabular-nums">
                    {params.lpfCutoff} Hz
                  </span>
                </div>
                <input
                  id="ssb-lpf"
                  type="range"
                  min="1"
                  max="40"
                  step="1"
                  value={params.lpfCutoff}
                  onChange={(e) => updateParams({ lpfCutoff: parseInt(e.target.value, 10) })}
                  className="w-full accent-[#059669] cursor-pointer"
                />
                <div className="flex justify-between text-[9.5px] font-mono text-[#8A8882]">
                  <span>Strict (1Hz)</span>
                  <span>Wide (40Hz)</span>
                </div>
              </div>
            )}

            <label className="flex items-start justify-between gap-2 p-2 rounded border border-[#E6E4DD] bg-[#FAF9F6] cursor-pointer select-none">
              <div>
                <div className="text-[11px] font-mono text-[#1A1917] font-semibold">Pre-LPF v(t) Ripple</div>
                <div className="text-[10px] text-[#75736E]">Purple wave shows product output before LPF</div>
              </div>
              <input
                type="checkbox"
                checked={showPreLpfOverlay}
                onChange={(e) => setShowPreLpfOverlay(e.target.checked)}
                className="accent-[#7C3AED] rounded mt-0.5"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setCanvasViewMode('oscilloscope')}
                className={`py-1.5 rounded border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                  canvasViewMode === 'oscilloscope'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                Recovered m̂(t)
              </button>
              <button
                type="button"
                onClick={() => setCanvasViewMode('spectrum')}
                className={`py-1.5 rounded border text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                  canvasViewMode === 'spectrum'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                LPF Spectrum
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact Live Analytical Metrics HUD */}
      <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3 shadow-xs">
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] mb-2 font-semibold flex items-center gap-1.5">
          <Zap className="w-3 h-3 text-[#C85A32]" />
          <span>SSB-SC Telemetry</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">SIDEBAND</div>
            <div className="font-bold text-[#C85A32]">
              {params.sideband.toUpperCase()} (0V fc)
            </div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">EFFICIENCY</div>
            <div className="font-bold text-[#059669]">100.0%</div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">BANDWIDTH</div>
            <div className="font-bold text-[#1A1917]">{sim.messageBandwidthHz.toFixed(1)} Hz</div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">RECOVERY RMSE</div>
            <div className="font-bold text-[#1A1917]">{sim.rmse.toFixed(3)} V</div>
          </div>
        </div>
      </div>
    </div>
  );

  // Fullscreen Sticky Bottom Horizontal Controls Bar (Draggable Anywhere)
  const renderFullscreenBottomControls = () => (
    <DraggableFullscreenControls
      variant="docked"
      className="bg-white border border-[#E6E4DD] rounded-lg px-3.5 py-2.5 shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Quick Presets */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset('coherent')}
            className={`px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isLocked
                ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
            }`}
          >
            01. Coherent Lock
          </button>
          <button
            type="button"
            onClick={() => applyPreset('hilbert90')}
            className={`px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isHilbert90
                ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
            }`}
          >
            02. 90° Hilbert
          </button>
        </div>

        {/* Center: Active Stage Controls */}
        <div className="flex flex-wrap items-center gap-4">
          {activeStageFilter === 1 && (
            <>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'single_tone', label: 'Cosine' },
                    { id: 'two_tone', label: '2-Tone' },
                    { id: 'bandlimited_pulse', label: 'Multi' },
                  ] as Array<{ id: MessageShape; label: string }>
                ).map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => updateParams({ messageShape: wf.id })}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                      params.messageShape === wf.id
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                    }`}
                  >
                    {wf.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#0284C7] whitespace-nowrap">
                  f_m: {params.messageFreq.toFixed(1)} Hz
                </span>
                <input
                  type="range"
                  min="1.0"
                  max="5.0"
                  step="0.5"
                  value={params.messageFreq}
                  onChange={(e) => updateParams({ messageFreq: parseFloat(e.target.value) })}
                  className="w-28 sm:w-36 accent-[#0284C7] cursor-pointer"
                  aria-label="Message frequency"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#0284C7] whitespace-nowrap">
                  A_m: {params.messageAmp.toFixed(1)} V
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.1"
                  value={params.messageAmp}
                  onChange={(e) => updateParams({ messageAmp: parseFloat(e.target.value) })}
                  className="w-28 sm:w-36 accent-[#0284C7] cursor-pointer"
                  aria-label="Message amplitude"
                />
              </div>
            </>
          )}

          {activeStageFilter === 2 && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#1A1917] whitespace-nowrap">
                  f_c: {params.carrierFreq} Hz
                </span>
                <input
                  type="range"
                  min="16"
                  max="36"
                  step="1"
                  value={params.carrierFreq}
                  onChange={(e) => updateParams({ carrierFreq: parseInt(e.target.value, 10) })}
                  className="w-32 sm:w-40 accent-[#C85A32] cursor-pointer"
                  aria-label="Carrier frequency"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#1A1917] whitespace-nowrap">
                  A_c: {params.carrierAmp.toFixed(1)} V
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="3.0"
                  step="0.1"
                  value={params.carrierAmp}
                  onChange={(e) => updateParams({ carrierAmp: parseFloat(e.target.value) })}
                  className="w-32 sm:w-40 accent-[#C85A32] cursor-pointer"
                  aria-label="Carrier amplitude"
                />
              </div>
              <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
                f_c/f_m = {(params.carrierFreq / params.messageFreq).toFixed(1)}×
              </span>
            </>
          )}

          {activeStageFilter === 3 && (
            <>
              <div className="flex items-center gap-1 bg-[#FAF9F6] p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono">
                {(['usb', 'lsb'] as SidebandMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateParams({ sideband: mode })}
                    className={`px-2.5 py-0.5 rounded cursor-pointer font-semibold ${
                      params.sideband === mode ? 'bg-[#1A1917] text-white' : 'text-[#585651]'
                    }`}
                  >
                    {mode.toUpperCase()}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-xs font-mono text-[#585651] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showAnalyticEnvelope}
                  onChange={(e) => setShowAnalyticEnvelope(e.target.checked)}
                  className="accent-[#0284C7] rounded"
                />
                <span>Envelope</span>
              </label>
              <div className="flex items-center gap-1 bg-[#FAF9F6] p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('oscilloscope')}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    canvasViewMode === 'oscilloscope' ? 'bg-[#1A1917] text-white font-semibold' : 'text-[#585651]'
                  }`}
                >
                  Time s(t)
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('spectrum')}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    canvasViewMode === 'spectrum' ? 'bg-[#1A1917] text-white font-semibold' : 'text-[#585651]'
                  }`}
                >
                  Spectrum |S(f)|
                </button>
              </div>
            </>
          )}

          {activeStageFilter === 4 && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#D97706] whitespace-nowrap">
                  θ: {params.loPhaseDeg > 0 ? `+${params.loPhaseDeg}` : params.loPhaseDeg}°
                </span>
                <input
                  type="range"
                  min="-180"
                  max="180"
                  step="5"
                  value={params.loPhaseDeg}
                  onChange={(e) => updateParams({ loPhaseDeg: parseInt(e.target.value, 10) })}
                  className="w-28 sm:w-36 accent-[#D97706] cursor-pointer"
                  aria-label="LO phase error"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#D97706] whitespace-nowrap">
                  Δf: {params.loFreqOffset > 0 ? `+${params.loFreqOffset.toFixed(1)}` : params.loFreqOffset.toFixed(1)}Hz
                </span>
                <input
                  type="range"
                  min="-4.0"
                  max="4.0"
                  step="0.5"
                  value={params.loFreqOffset}
                  onChange={(e) => updateParams({ loFreqOffset: parseFloat(e.target.value) })}
                  className="w-24 sm:w-32 accent-[#D97706] cursor-pointer"
                  aria-label="LO frequency offset"
                />
              </div>
              <label className="flex items-center gap-1.5 text-xs font-mono text-[#585651] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCarrierRefOverlay}
                  onChange={(e) => setShowCarrierRefOverlay(e.target.checked)}
                  className="accent-[#D97706] rounded"
                />
                <span>TX Ref</span>
              </label>
            </>
          )}

          {activeStageFilter === 5 && (
            <>
              <label className="flex items-center gap-1.5 text-xs font-mono text-[#059669] font-semibold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lpfEnabled}
                  onChange={(e) => updateParams({ lpfEnabled: e.target.checked })}
                  className="accent-[#059669] rounded"
                />
                <span>{lpfEnabled ? 'LPF Active' : 'LPF Bypassed'}</span>
              </label>
              {lpfEnabled && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-[#059669] whitespace-nowrap">
                    f_cut: {params.lpfCutoff} Hz
                  </span>
                  <input
                    type="range"
                    min="1"
                    max="40"
                    step="1"
                    value={params.lpfCutoff}
                    onChange={(e) => updateParams({ lpfCutoff: parseInt(e.target.value, 10) })}
                    className="w-28 sm:w-36 accent-[#059669] cursor-pointer"
                    aria-label="LPF cutoff frequency"
                  />
                </div>
              )}
              <div className="flex items-center gap-1 bg-[#FAF9F6] p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('oscilloscope')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    canvasViewMode === 'oscilloscope' ? 'bg-[#1A1917] text-white font-semibold' : 'text-[#585651]'
                  }`}
                >
                  Time m̂(t)
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('spectrum')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    canvasViewMode === 'spectrum' ? 'bg-[#1A1917] text-white font-semibold' : 'text-[#585651]'
                  }`}
                >
                  Spectrum |V(f)|
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right: Compact Telemetry & Reset */}
        <div className="flex items-center gap-2.5 text-[11px] font-mono">
          <span className="text-[#75736E] tabular-nums">
            RMSE: <strong className="text-[#1A1917]">{sim.rmse.toFixed(3)}V</strong>
          </span>
          <button
            type="button"
            onClick={handleResetParameters}
            className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#585651] hover:text-[#C85A32] cursor-pointer flex items-center gap-1"
            title="Reset parameters"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </DraggableFullscreenControls>
  );

  // Shared Oscilloscope & Spectrum View (Normal mode vs Fullscreen)
  const renderSimulationStages = (fullscreenMode: boolean) => (
    <div className={`flex flex-col gap-3 ${fullscreenMode ? 'flex-1 min-h-0' : ''}`}>
      {/* Normal View: Compact Toolbar + 5 Sequential Stage Selector Buttons */}
      {!fullscreenMode && (
        <div className="bg-white rounded-lg border border-[#E6E4DD] px-3.5 py-2.5 shadow-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <ModuleGlyph id="ssb" className="w-4 h-4" accent={true} />
              <span className="text-xs font-bold tracking-tight text-[#1A1917] uppercase font-mono">
                SSB-SC Signal Workbench
              </span>
              <span className="text-[11px] font-mono text-[#75736E]">
                fc={params.carrierFreq}Hz · fm={params.messageFreq.toFixed(1)}Hz · {params.sideband.toUpperCase()} · θ={params.loPhaseDeg}°
              </span>
            </div>

            <SimulationToolbar
              playbackState={playbackState}
              onPlay={() => setPlaybackState('playing')}
              onPause={handlePauseSimulation}
              onReset={handleResetSimulation}
              speed={speed}
              onSpeedChange={setSpeed}
              isGridVisible={isGridVisible}
              onToggleGrid={() => setIsGridVisible(!isGridVisible)}
              isFullscreen={false}
              onToggleFullscreen={() => setIsFullscreen(true)}
              isLiveSimulationReady={true}
            />
          </div>

          {/* 5 Sequential Stage Selector Buttons (Matching DSB-SC design language) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#F0EFEA] text-[11px] font-mono">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="SSB-SC signal processing stages">
              {STAGE_ITEMS.map((st, idx) => (
                <React.Fragment key={st.id}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeStageFilter === st.id}
                    title={st.fullTitle}
                    onClick={() => handleSelectStage(st.id)}
                    className={`px-2 py-1 rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      activeStageFilter === st.id
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
                    }`}
                  >
                    {st.shortLabel}
                  </button>
                  {idx < STAGE_ITEMS.length - 1 && (
                    <span className="text-[#A8A69E] hidden sm:inline">→</span>
                  )}
                </React.Fragment>
              ))}
            </div>

            {(!isFreqSynced || !isPhaseSynced || !lpfEnabled) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FBF4F0] border border-[#C85A32]/30 text-[#C85A32] font-semibold">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {!isFreqSynced
                    ? `Beat/Pitch Shift (Δf=${params.loFreqOffset > 0 ? '+' : ''}${params.loFreqOffset.toFixed(1)}Hz)`
                    : isHilbert90
                    ? 'Hilbert ±m̂(t) (θ = ±90°)'
                    : !isPhaseSynced
                    ? `Phase Shift (θ=${params.loPhaseDeg}°)`
                    : 'LPF Bypassed (2fc Leak)'}
                </span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* UNIFIED OSCILLOSCOPE / SPECTRUM CANVAS CARD */}
      <div
        className={`bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-4 shadow-xs flex flex-col gap-2.5 ${
          fullscreenMode ? 'flex-1 min-h-0' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono text-[#585651]">
            <span className="font-bold text-[#1A1917] uppercase tracking-wide flex items-center gap-1.5">
              {isLocked ? (
                <Lock className="w-3.5 h-3.5 text-[#059669]" />
              ) : (
                <Unlock className="w-3.5 h-3.5 text-[#D97706]" />
              )}
              <span>
                {canvasViewMode === 'spectrum'
                  ? `Frequency Spectrum |S_${params.sideband.toUpperCase()}(f)| & |V(f)|`
                  : STAGE_ITEMS[activeStageFilter - 1].fullTitle}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Stage 03 Inline USB / LSB Quick Switch */}
            {activeStageFilter === 3 && (
              <div
                className="flex items-center gap-1 bg-[#FAF9F6] p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono"
                role="group"
                aria-label="Select Upper or Lower Sideband"
              >
                <button
                  type="button"
                  onClick={() => updateParams({ sideband: 'usb' })}
                  className={`px-2.5 py-0.5 rounded cursor-pointer transition-colors ${
                    params.sideband === 'usb'
                      ? 'bg-[#1A1917] text-white font-semibold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  USB
                </button>
                <button
                  type="button"
                  onClick={() => updateParams({ sideband: 'lsb' })}
                  className={`px-2.5 py-0.5 rounded cursor-pointer transition-colors ${
                    params.sideband === 'lsb'
                      ? 'bg-[#1A1917] text-white font-semibold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  LSB
                </button>
              </div>
            )}

            {(activeStageFilter === 3 || activeStageFilter === 5) && (
              <div className="flex items-center gap-1 bg-[#FAF9F6] p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('oscilloscope')}
                  className={`px-2.5 py-0.5 rounded cursor-pointer transition-colors ${
                    canvasViewMode === 'oscilloscope'
                      ? 'bg-[#1A1917] text-white font-semibold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Time Trace
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasViewMode('spectrum')}
                  className={`px-2.5 py-0.5 rounded cursor-pointer transition-colors ${
                    canvasViewMode === 'spectrum'
                      ? 'bg-[#1A1917] text-white font-semibold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Spectrum
                </button>
              </div>
            )}
          </div>
        </div>

        {/* High-DPI Canvas */}
        <HighDpiCanvas
          heightClass={fullscreenMode ? 'flex-1 min-h-0' : 'h-[340px] sm:h-[380px]'}
          renderCanvas={drawUnifiedCanvas}
          deps={[
            sim,
            params,
            isGridVisible,
            showHilbertOverlay,
            showAnalyticEnvelope,
            showRemovedSidebandMarker,
            showCarrierRefOverlay,
            showPreLpfOverlay,
            activeStageFilter,
            canvasViewMode,
            isDark,
          ]}
          registerLivePainter={registerLivePainter}
          ariaLabel="SSB-SC active signal oscilloscope and spectrum canvas"
        />

        {/* Compact Legend & Live Readout Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-mono text-[#75736E] shrink-0">
          {canvasViewMode === 'oscilloscope' ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {activeStageFilter === 1 && (
                  <>
                    <span className="text-[#0284C7] font-semibold">— m(t) ({params.messageShape.replace('_', ' ')})</span>
                    {showHilbertOverlay && <span className="text-[#D97706]">- - m̂(t) Hilbert (90°)</span>}
                  </>
                )}
                {activeStageFilter === 2 && (
                  <span className="text-[#64748B] font-semibold">— c(t) ({params.carrierFreq} Hz)</span>
                )}
                {activeStageFilter === 3 && (
                  <>
                    <span className={`${isUsb ? 'text-[#C85A32]' : 'text-[#0284C7]'} font-semibold`}>
                      — s_{params.sideband.toUpperCase()}(t) ({isUsb ? 'Upper Sideband' : 'Lower Sideband'})
                    </span>
                    {showAnalyticEnvelope && <span className="text-[#585651]">- - Analytic Envelope</span>}
                  </>
                )}
                {activeStageFilter === 4 && (
                  <>
                    <span className="text-[#D97706] font-semibold">
                      — crx(t) (f_LO={Math.max(1, params.carrierFreq + params.loFreqOffset).toFixed(1)}Hz, θ={params.loPhaseDeg}°)
                    </span>
                    {showCarrierRefOverlay && <span className="text-[#75736E]">- - TX Ref</span>}
                  </>
                )}
                {activeStageFilter === 5 && (
                  <>
                    <span className="text-[#059669] font-semibold">— Recovered m̂(t)</span>
                    {showPreLpfOverlay && <span className="text-[#7C3AED]">— Pre-LPF v(t)</span>}
                    <span className="text-[#64748B]">- - Original m(t)</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-[#C85A32]">B_SSB = {sim.messageBandwidthHz.toFixed(1)} Hz</span>
                <span>
                  RMSE: <strong className="text-[#1A1917]">{sim.rmse.toFixed(3)} V</strong>
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {isUsb ? (
                  <span className="text-[#C85A32] font-semibold">
                    ● USB Retained ({(params.carrierFreq + params.messageFreq).toFixed(1)}Hz)
                  </span>
                ) : (
                  <span className="text-[#0284C7] font-semibold">
                    ● LSB Retained ({(params.carrierFreq - params.messageFreq).toFixed(1)}Hz)
                  </span>
                )}
                <span className="text-[#DC2626]">× {isUsb ? 'LSB' : 'USB'} Removed</span>
                <span className="text-[#059669] font-semibold">● Baseband &amp; LPF</span>
                <span className="text-[#7C3AED] font-semibold">
                  ● {isUsb ? '2fc + fm' : '2fc − fm'}
                </span>
              </div>
              <div className="tabular-nums">
                B_SSB = <strong className="text-[#1A1917]">{sim.messageBandwidthHz.toFixed(1)} Hz</strong> · Carrier = <strong className="text-[#C85A32]">0.00 V</strong>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Beginner Visual Guide Banner (Normal Mode only) */}
      {!fullscreenMode && (
        <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3 text-xs text-[#585651] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#C85A32]">
              {activeStageFilter === 1
                ? 'Beginner Guide · 01 Message Signal m(t)'
                : activeStageFilter === 2
                ? 'Beginner Guide · 02 Carrier Signal c(t)'
                : activeStageFilter === 3
                ? `Beginner Guide · 03 SSB-SC Modulated Wave s(t) (${params.sideband.toUpperCase()})`
                : activeStageFilter === 4
                ? 'Beginner Guide · 04 Receiver Local Oscillator crx(t)'
                : 'Beginner Guide · 05 Low-Pass Filter & Recovered Message m̂(t)'}
            </div>
            <p className="leading-snug text-[#484642]">
              {activeStageFilter === 1
                ? 'This baseband signal holds the information we want to transmit. Toggle the Hilbert Transform m̂(t) overlay to see the 90° phase-shifted partner used to cancel one sideband.'
                : activeStageFilter === 2
                ? 'The high-frequency carrier shifts the message up to radio frequencies. Unlike Conventional AM, SSB-SC suppresses this carrier completely so zero power is wasted.'
                : activeStageFilter === 3
                ? 'Switch between USB (fc + fm) and LSB (fc − fm) to observe how the Hartley phase combiner retains only one sideband—cutting transmission bandwidth by 50%. Check Spectrum to see the suppressed carrier and removed sideband!'
                : activeStageFilter === 4
                ? 'Coherent recovery mixes s(t) with a local oscillator at fc. Unlike DSB-SC, a 90° phase error does not null the output to zero—it rotates m(t) into its Hilbert transform ±m̂(t), while Δf shifts pitch.'
                : 'Multiplying at the receiver produces baseband m(t) plus a single high-frequency 2fc term. The Low-Pass Filter removes the 2fc ripple so only the clean recovered message m̂(t) remains.'}
            </p>
          </div>
          {activeStageFilter < 5 && (
            <button
              type="button"
              onClick={() => handleSelectStage((activeStageFilter + 1) as StageId)}
              className="px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-white hover:border-[#C85A32]/40 text-[11px] font-mono font-semibold text-[#1A1917] whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
            >
              <span>Next Stage 0{activeStageFilter + 1}</span>
              <ArrowRight className="w-3 h-3 text-[#C85A32]" />
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        {/* 1. Compact Module Header Bar with Next/Prev Navigation (Matches DSB-SC) */}
        <div className="pb-4 border-b border-[#E6E4DD] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] px-2 py-0.5 rounded border border-[#C85A32]/25">
                MODULE 2.3
              </span>
              <span className="text-xs text-[#75736E] font-medium font-mono">{subTopic.tag}</span>
              <span className="text-xs text-[#A8A69E]" aria-hidden="true">·</span>
              <span className="text-xs font-mono font-semibold text-[#1A1917]">
                {receiverStatusLabel}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
              {subTopic.name}
            </h1>
          </div>

          {/* Previous / Next Module Navigation */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateModule(prevMod.path)}
              className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
              title={`Previous: ${prevMod.name}`}
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Prev: {prevMod.shortName} ({prevMod.index})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule(nextMod.path)}
              className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
              title={`Next: ${nextMod.name}`}
            >
              <span>Next: {nextMod.shortName} ({nextMod.index})</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* SSB-SC Mode Switcher Tabs: Signal Oscilloscope vs Audio Sound Lab (Matches DSB-SC) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="SSB-SC lab mode"
            className="inline-flex items-center bg-[#F6F4EE] border border-[#E6E4DD] rounded-md p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeLabTab === 'oscilloscope'}
              onClick={() => setActiveLabTab('oscilloscope')}
              className={`px-3 py-1.5 rounded text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeLabTab === 'oscilloscope'
                  ? 'bg-white text-[#1A1917] border border-[#E6E4DD] shadow-2xs'
                  : 'text-[#65635E] hover:text-[#1A1917]'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>01. Signal Oscilloscope</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeLabTab === 'audio'}
              onClick={() => {
                handlePauseSimulation();
                setIsFullscreen(false);
                setActiveLabTab('audio');
              }}
              className={`px-3 py-1.5 rounded text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeLabTab === 'audio'
                  ? 'bg-white text-[#1A1917] border border-[#E6E4DD] shadow-2xs'
                  : 'text-[#65635E] hover:text-[#1A1917]'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>02. Audio Sound Lab</span>
            </button>
          </div>
        </div>

        {/* 2. Tab Content: Signal Oscilloscope OR Audio Sound Lab */}
        {activeLabTab === 'oscilloscope' ? (
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Panel: Active Signal Canvas */}
            <div className="lg:col-span-8">
              {renderSimulationStages(false)}
            </div>

            {/* Right Sidebar: Compact Sticky Stage-Specific Controls & Telemetry */}
            <div className="lg:col-span-4 lg:sticky lg:top-4">
              {renderControlsSidebar()}
            </div>
          </div>
        ) : (
          <SsbAudioLab
            sideband={params.sideband}
            onChangeSideband={(mode) => updateParams({ sideband: mode })}
            loPhaseDeg={params.loPhaseDeg}
            isFullscreen={isFullscreen}
            onToggleFullscreen={setIsFullscreen}
            onSwitchToOscilloscope={() => setActiveLabTab('oscilloscope')}
          />
        )}

        {/* SSB-SC NOISE PERFORMANCE & ANALYSIS (Sections 06, 07 & 08) */}
        <SsbNoiseAnalysisSection
          ssbParams={params}
          onChangeSideband={(mode) => updateParams({ sideband: mode })}
          isGridVisible={isGridVisible}
        />

        {/* 3. Lower Section: Analytical Formulation, Key Physical Principles & Curricular Topics (Matches DSB-SC) */}
        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Card 1: Analytical Formulation */}
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-3">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] flex items-center gap-1.5 font-semibold">
              <BookOpen className="w-3.5 h-3.5 text-[#585651]" />
              <span>Analytical Formulation</span>
            </div>

            <div>
              <div className="text-xs text-[#585651] mb-1 font-medium">
                1. Hilbert Phase-Shift Modulation (USB / LSB)
              </div>
              <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs font-semibold text-[#1A1917] overflow-x-auto">
                <MathView
                  math="s_{\text{SSB}}(t) = \frac{A_c}{2}\!\left[m(t)\cos(2\pi f_c t) \mp \widehat{m}(t)\sin(2\pi f_c t)\right]"
                  displayMode={true}
                />
              </div>
            </div>

            <div>
              <div className="text-xs text-[#585651] mb-1 font-medium">
                2. Coherent Product Demodulation &amp; LPF Recovery
              </div>
              <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs font-semibold text-[#1A1917] overflow-x-auto">
                <MathView
                  math="\hat{m}(t) = m(t)\cos(2\pi\Delta f t + \theta) \pm \widehat{m}(t)\sin(2\pi\Delta f t + \theta)"
                  displayMode={true}
                />
              </div>
            </div>
          </div>

          {/* Card 2: Key Physical Principles */}
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] flex items-center gap-1.5 font-semibold">
              <Activity className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Key Physical Principles</span>
            </div>

            <div className="p-3 bg-white rounded border border-[#E6E4DD] text-xs text-[#585651] leading-relaxed">
              <strong className="text-[#1A1917] block mb-0.5">50% Bandwidth &amp; Carrier Suppression</strong>
              Because a real message has Hermitian-symmetric spectrum, USB and LSB carry identical information. Suppressing the carrier and one sideband halves occupied RF bandwidth to <code className="font-mono text-[#1A1917]">B_SSB = B</code>.
            </div>

            <div className="p-3 bg-white rounded border border-[#E6E4DD] text-xs text-[#585651] leading-relaxed">
              <strong className="text-[#1A1917] block mb-0.5">No Quadrature Null — Hilbert Phase Rotation</strong>
              At <code className="font-mono text-[#1A1917]">θ = 90°</code>, SSB recovery outputs <code className="font-mono text-[#1A1917]">±m̂(t)</code> rather than vanishing to zero. However, any frequency offset <code className="font-mono text-[#1A1917]">Δf ≠ 0</code> shifts all audio harmonics linearly, causing pitch distortion.
            </div>
          </div>

          {/* Card 3: Curricular Topics */}
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] mb-3 flex items-center gap-1.5 font-semibold">
              <Layers className="w-3.5 h-3.5 text-[#585651]" />
              <span>Curricular Topics</span>
            </div>
            <ul className="space-y-2.5">
              {subTopic.topics.map((t, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-[#484642] leading-snug">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                  <span>{t}</span>
                </li>
              ))}
              <li className="flex items-start gap-2 text-xs text-[#484642] leading-snug">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                <span>Coherent Product Detection, LPF Recovery &amp; AM / DSB-SC / SSB Efficiency Comparison</span>
              </li>
            </ul>

            <div className="mt-4 pt-3 border-t border-[#E6E4DD] flex items-start gap-2 text-[11px] text-[#75736E]">
              <Info className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
              <span>
                Use hotkeys <kbd className="font-mono bg-white border border-[#E6E4DD] px-1 rounded">P</kbd> Play,{' '}
                <kbd className="font-mono bg-white border border-[#E6E4DD] px-1 rounded">H</kbd> Pause, and{' '}
                <kbd className="font-mono bg-white border border-[#E6E4DD] px-1 rounded">[</kbd> /{' '}
                <kbd className="font-mono bg-white border border-[#E6E4DD] px-1 rounded">]</kbd> to switch modules.
              </span>
            </div>
          </div>
        </div>

        {/* Live AM vs. DSB-SC vs. SSB-SC Bandwidth & Power Efficiency Comparison */}
        <div className="mt-6 bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] flex items-center gap-1.5 font-semibold">
              <Scale className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Bandwidth &amp; Power Efficiency Comparison (AM vs. DSB-SC vs. SSB-SC)</span>
            </div>
            <span className="text-[11px] font-mono text-[#059669] font-semibold">
              50% Bandwidth Saved · {sim.powerSavingsVsAmPct.toFixed(1)}% Power Saved vs. AM
            </span>
          </div>

          <div className="overflow-x-auto bg-white rounded border border-[#E6E4DD]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E6E4DD] bg-[#FAF9F6] font-mono text-[11px] uppercase text-[#585651]">
                  <th className="py-2 px-3">Scheme</th>
                  <th className="py-2 px-3">Bandwidth (B = {sim.messageBandwidthHz.toFixed(1)} Hz)</th>
                  <th className="py-2 px-3">Carrier</th>
                  <th className="py-2 px-3">Sidebands</th>
                  <th className="py-2 px-3">Efficiency (η)</th>
                  <th className="py-2 px-3">Avg Power</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E4DD] font-mono">
                <tr className="text-[#585651]">
                  <td className="py-2 px-3 font-bold text-[#1A1917]">Conventional AM (μ={params.amModIndex.toFixed(1)})</td>
                  <td className="py-2 px-3">2B = {(2 * sim.messageBandwidthHz).toFixed(1)} Hz</td>
                  <td className="py-2 px-3">Full Carrier</td>
                  <td className="py-2 px-3">USB + LSB</td>
                  <td className="py-2 px-3 text-[#C85A32] font-bold">{sim.amEfficiencyPct.toFixed(1)}% (max 33.3%)</td>
                  <td className="py-2 px-3 tabular-nums">{sim.amPower.toFixed(3)} W</td>
                </tr>
                <tr className="text-[#585651]">
                  <td className="py-2 px-3 font-bold text-[#0284C7]">DSB-SC</td>
                  <td className="py-2 px-3">2B = {(2 * sim.messageBandwidthHz).toFixed(1)} Hz</td>
                  <td className="py-2 px-3">Suppressed</td>
                  <td className="py-2 px-3">USB + LSB</td>
                  <td className="py-2 px-3 text-[#0284C7] font-bold">100% (50% redundant)</td>
                  <td className="py-2 px-3 tabular-nums">{sim.dsbPower.toFixed(3)} W</td>
                </tr>
                <tr className="bg-[#FBF4F0]/60 text-[#1A1917]">
                  <td className="py-2 px-3 font-bold text-[#C85A32]">SSB-SC ({params.sideband.toUpperCase()})</td>
                  <td className="py-2 px-3 font-bold text-[#059669]">B = {sim.messageBandwidthHz.toFixed(1)} Hz</td>
                  <td className="py-2 px-3 font-bold">Suppressed</td>
                  <td className="py-2 px-3 font-bold">Single ({params.sideband.toUpperCase()})</td>
                  <td className="py-2 px-3 font-bold text-[#059669]">100% (non-redundant)</td>
                  <td className="py-2 px-3 font-bold tabular-nums">{sim.ssbPower.toFixed(3)} W</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* FULLSCREEN IMMERSIVE LAB VIEW (Aligned with DSB-SC Fullscreen Layout) */}
      {isFullscreen && activeLabTab === 'oscilloscope' && (
        <div className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col p-4 sm:p-5 overflow-hidden">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E4DD] shrink-0 whitespace-nowrap overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 shrink-0">
                <Radio className="w-4 h-4 text-[#C85A32] shrink-0" />
                <span className="text-sm font-bold text-[#1A1917]">
                  <span className="hidden xl:inline">Module 2.3: </span>SSB-SC Lab
                </span>
              </div>

              {/* Mode Switcher inside Fullscreen Header */}
              <div className="inline-flex items-center bg-[#EFECE5] border border-[#E6E4DD] rounded p-0.5 gap-0.5 text-[11px] font-mono shrink-0">
                <button
                  type="button"
                  className="px-2 py-1 rounded font-semibold bg-white text-[#1A1917] border border-[#E6E4DD] shadow-2xs flex items-center gap-1 cursor-default"
                >
                  <Activity className="w-3 h-3 text-[#C85A32]" />
                  <span>01 Signal</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handlePauseSimulation();
                    setActiveLabTab('audio');
                  }}
                  className="px-2 py-1 rounded font-semibold text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <AudioLines className="w-3 h-3 text-[#C85A32]" />
                  <span>02 Audio</span>
                </button>
              </div>

              {/* Stage Dropdown */}
              <label className="flex items-center gap-1.5 bg-white border border-[#E6E4DD] rounded px-2 py-1 shadow-2xs shrink-0">
                <span className="text-[10px] font-mono uppercase font-semibold text-[#75736E]">
                  Trace
                </span>
                <select
                  aria-label="Select oscilloscope trace stage"
                  value={activeStageFilter}
                  onChange={(e) => handleSelectStage(Number(e.target.value) as StageId)}
                  className="bg-transparent text-[11px] font-mono font-semibold text-[#1A1917] focus:outline-none cursor-pointer"
                >
                  <option value={1}>01 m(t) — Message Signal</option>
                  <option value={2}>02 c(t) — Carrier Signal</option>
                  <option value={3}>03 s(t) — SSB-SC ({params.sideband.toUpperCase()})</option>
                  <option value={4}>04 LO crx(t) — Coherent Recovery</option>
                  <option value={5}>05 LPF m̂(t) — Recovered Signal</option>
                </select>
              </label>
            </div>

            {/* Player Controls right next to Exit Fullscreen */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (playbackState === 'playing') handlePauseSimulation();
                  else setPlaybackState('playing');
                }}
                className="px-2.5 py-1 bg-white border border-[#E6E4DD] rounded text-xs font-semibold text-[#1A1917] hover:bg-[#FAF9F6] flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
                title={playbackState === 'playing' ? 'Pause simulation (Hotkey: H)' : 'Play simulation (Hotkey: P)'}
              >
                {playbackState === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{playbackState === 'playing' ? 'Pause' : 'Play'}</span>
                <kbd className="hidden md:inline-block font-mono text-[9px] bg-[#FAF9F6] border border-[#E6E4DD] px-1 rounded text-[#75736E]">
                  {playbackState === 'playing' ? 'H' : 'P'}
                </kbd>
              </button>

              <button
                type="button"
                onClick={handleResetSimulation}
                className="p-1.5 bg-white border border-[#E6E4DD] rounded text-[#585651] hover:text-[#1A1917] cursor-pointer shadow-2xs shrink-0"
                title="Reset simulation"
                aria-label="Reset simulation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <label className="flex items-center gap-1 bg-white border border-[#E6E4DD] rounded px-2 py-1 shadow-2xs shrink-0">
                <span className="text-[10px] font-mono text-[#75736E] uppercase font-semibold">
                  Speed
                </span>
                <select
                  aria-label="Simulation playback speed"
                  value={speed}
                  onChange={(e) => setSpeed(e.target.value)}
                  className="bg-transparent text-[11px] font-mono font-semibold text-[#1A1917] focus:outline-none cursor-pointer"
                >
                  <option value="0.25×">0.25×</option>
                  <option value="0.5×">0.5×</option>
                  <option value="1×">1×</option>
                  <option value="2×">2×</option>
                  <option value="4×">4×</option>
                </select>
              </label>

              <button
                type="button"
                onClick={() => setIsGridVisible(!isGridVisible)}
                className={`px-2 py-1 rounded text-xs font-medium border flex items-center gap-1 cursor-pointer shadow-2xs transition-colors shrink-0 ${
                  isGridVisible
                    ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-semibold'
                    : 'bg-white border-[#E6E4DD] text-[#65635E] hover:text-[#1A1917]'
                }`}
                title={isGridVisible ? 'Hide grid' : 'Show grid'}
              >
                <Grid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>

              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="px-2.5 py-1 bg-[#1A1917] text-white rounded text-xs font-semibold hover:bg-[#2C2A26] flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
                title="Exit Fullscreen (Esc)"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 my-3 overflow-hidden flex flex-col">
            {renderSimulationStages(true)}
          </div>

          {renderFullscreenBottomControls()}
        </div>
      )}
    </div>
  );
};
