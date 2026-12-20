import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Shuffle,
  Maximize2,
  GripVertical,
  CornerDownLeft,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  LayoutGrid,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Home,
  ChevronRight,
  Minimize2,
  Play,
  Pause,
  Grid,
  X,
  TrendingDown,
} from 'lucide-react';
import { DIGITAL_MODULES, AM_MODULES } from '../../data/modules';
import { DigitalLabProps, ConstellationScheme } from './types';
import { MathView } from '../../components/MathView';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';
import {
  IQModulationParams,
  IQPulseShape,
  DEFAULT_IQ_BITSTREAM,
  runIQSimulation,
  computeSnrErrorCurves,
  computeTheoreticalErrorRates,
  ErrorRatePoint,
} from './iqConstellationEngine';
import {
  getMarySymbolColor,
  getQamSymbolColor,
  colorWithAlpha,
} from './constellationPalette';

const DEFAULT_MODULE_35_PARAMS: IQModulationParams = {
  scheme: 'QPSK',
  carrierFreqHz: 24,
  symbolRateHz: 4,
  awgnEbN0Db: 14,
  rollOffAlpha: 0.35,
  phaseOffsetDeg: 0,
  showDecisionBoundaries: true,
  pulseShape: 'rc',
  streamSeed: 1,
  showPassbandEnvelope: true,
  showMappingLines: true,
  bitSequence: DEFAULT_IQ_BITSTREAM,
};

type ConversionStage = 1 | 2 | 3 | 4 | 5;
type IQPlaybackState = 'playing' | 'paused';

function getSymbolColor(
  scheme: ConstellationScheme,
  index: number,
  isDark: boolean
): string {
  if (scheme === 'BPSK') return getMarySymbolColor(index, 2, isDark);
  if (scheme === 'QPSK') return getMarySymbolColor(index, 4, isDark);
  if (scheme === '8-PSK') return getMarySymbolColor(index, 8, isDark);
  const row = Math.floor(index / 4);
  const col = index % 4;
  return getQamSymbolColor(index, row, col, 16, 4, isDark);
}

function formatErrorRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '0';
  if (rate >= 0.01) return `${(rate * 100).toFixed(2)}%`;
  if (rate >= 1e-4) return rate.toExponential(2);
  return rate.toExponential(1);
}

function interpolateSimulatedRate(
  points: ErrorRatePoint[],
  snrDb: number,
  metric: 'ber' | 'ser'
): number {
  if (points.length === 0) return 0;
  if (snrDb <= points[0].snrDb) return points[0][metric];
  const last = points[points.length - 1];
  if (snrDb >= last.snrDb) return last[metric];

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (snrDb >= p0.snrDb && snrDb <= p1.snrDb) {
      const t = (snrDb - p0.snrDb) / (p1.snrDb - p0.snrDb);
      const v0 = p0[metric];
      const v1 = p1[metric];
      if (v0 > 0 && v1 > 0) {
        return Math.pow(10, Math.log10(v0) * (1 - t) + Math.log10(v1) * t);
      }
      return v0 * (1 - t) + v1 * t;
    }
  }
  return last[metric];
}

function generateRandomBitString(len = 24): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += Math.random() < 0.5 ? '0' : '1';
  }
  return out;
}

type IQWorkbenchTab = 'constellation_iq' | 'spectra_passband' | 'ber_ser';
type SpectrumScale = 'db' | 'linear';
type FocusedPlotId =
  | 'all'
  | 'constellation'
  | 'iq_waves'
  | 'baseband_spec'
  | 'passband_spec'
  | 'passband_wave'
  | 'ber_curve'
  | 'ser_curve';

interface IQCanvasCardProps {
  title: string;
  subtitle?: string;
  rightMeta?: string;
  isHighlighted?: boolean;
  highlightTag?: string;
  heightClass?: string;
  fillHeight?: boolean;
  ariaLabel: string;
  deps: unknown[];
  isGridVisible: boolean;
  onExpandPlot?: () => void;
  onRenderCanvas: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => void;
  footerLegend?: React.ReactNode;
}

const IQCanvasCard: React.FC<IQCanvasCardProps> = ({
  title,
  subtitle,
  rightMeta,
  isHighlighted = false,
  highlightTag,
  heightClass = 'h-64',
  fillHeight = false,
  ariaLabel,
  deps,
  isGridVisible,
  onExpandPlot,
  onRenderCanvas,
  footerLegend,
}) => {
  const { isDark } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderFnRef = useRef(onRenderCanvas);
  renderFnRef.current = onRenderCanvas;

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

    const palette = getCanvasTheme(isDark);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    if (isGridVisible) {
      ctx.strokeStyle = palette.gridMinor;
      ctx.lineWidth = 1;
      const cols = 8;
      const rows = 4;
      for (let i = 1; i < cols; i++) {
        const x = (i / cols) * width;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let j = 1; j < rows; j++) {
        const y = (j / rows) * height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    }

    renderFnRef.current(ctx, width, height, palette, isDark);
    ctx.restore();
  }, [isDark, isGridVisible]);

  const prevDepsRef = useRef<unknown[] | null>(null);
  const prevPaintRef = useRef<typeof paint | null>(null);
  const prevTitleRef = useRef<string | null>(null);

  useEffect(() => {
    const prevDeps = prevDepsRef.current;
    const paintChanged = prevPaintRef.current !== paint;
    const titleChanged = prevTitleRef.current !== title;
    const depsChanged =
      !prevDeps ||
      prevDeps.length !== deps.length ||
      deps.some((val, i) => !Object.is(val, prevDeps[i]));

    if (paintChanged || titleChanged || depsChanged) {
      prevPaintRef.current = paint;
      prevTitleRef.current = title;
      prevDepsRef.current = deps;
      paint();
    }
  }, [paint, deps, title]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => paint());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paint]);

  return (
    <div
      className={`bg-white rounded-lg border p-2.5 sm:p-3 shadow-xs flex flex-col gap-1.5 min-w-0 transition-colors ${
        isHighlighted ? 'border-[#C85A32] ring-1 ring-[#C85A32]/25' : 'border-[#E6E4DD]'
      } ${fillHeight ? 'h-full min-h-0' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#E6E4DD] min-w-0 shrink-0">
        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <h2 className="text-[11.5px] font-mono font-bold uppercase tracking-wide text-[#1A1917] whitespace-nowrap shrink-0">
            {title}
          </h2>
          {subtitle && (
            <span className="text-[10.5px] font-mono text-[#75736E] truncate min-w-0 hidden sm:inline">
              {subtitle}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {highlightTag && (
            <span className="hidden xl:inline text-[10px] font-mono font-bold text-[#C85A32] whitespace-nowrap">
              {highlightTag}
            </span>
          )}
          {rightMeta && (
            <span className="text-[10.5px] font-mono text-[#585651] tabular-nums whitespace-nowrap">
              {rightMeta}
            </span>
          )}
          {onExpandPlot && (
            <button
              type="button"
              onClick={onExpandPlot}
              title={`Expand ${title} to full screen`}
              aria-label={`Expand ${title} to full screen`}
              className="p-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#585651] hover:text-[#C85A32] hover:border-[#C85A32]/40 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div
        className={`relative w-full ${
          fillHeight ? 'flex-1 min-h-[150px]' : heightClass
        } bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" aria-label={ariaLabel} />
      </div>

      {footerLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#585651] shrink-0 pt-0.5">
          {footerLegend}
        </div>
      )}
    </div>
  );
};

/**
 * Module 3.5 — I/Q Upconversion & Constellation Lab
 * Compact low-scroll simulator with quadrature upconversion equation,
 * power-calibrated AWGN scatter & EVM, FFT spectra, and persistent draggable
 * collapsible floating controls in full-screen mode.
 */
export const Module3_5_IQConstellation: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[4];
  const prevDigital = DIGITAL_MODULES[3];
  const nextDigital = DIGITAL_MODULES[5];
  const lastAmModule = AM_MODULES[AM_MODULES.length - 1];
  const [params, setParams] = useState<IQModulationParams>(DEFAULT_MODULE_35_PARAMS);
  const [activeTab, setActiveTab] = useState<IQWorkbenchTab>('constellation_iq');
  const [spectrumScale, setSpectrumScale] = useState<SpectrumScale>('db');
  const [playbackState, setPlaybackState] = useState<IQPlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [focusedPlot, setFocusedPlot] = useState<FocusedPlotId>('all');
  const [animTimeSec, setAnimTimeSec] = useState<number>(0);

  // Synced Controls Collapse & Fullscreen Floating Panel State
  const [isFsControlsOpen, setIsFsControlsOpen] = useState<boolean>(false);
  const [fsPanelPos, setFsPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [isControlsCollapsed, setIsControlsCollapsed] = useState<boolean>(false);
  const [isDraggingPanel, setIsDraggingPanel] = useState<boolean>(false);
  const [isNoiseSweepActive, setIsNoiseSweepActive] = useState<boolean>(false);
  const [bitstreamDraft, setBitstreamDraft] = useState<string>(DEFAULT_IQ_BITSTREAM);
  const [activeGroupIdx, setActiveGroupIdx] = useState<number>(0);
  const [conversionStage, setConversionStage] = useState<ConversionStage>(2);
  const [isBitstreamStepsVisible, setIsBitstreamStepsVisible] = useState<boolean>(false);
  const fsPanelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    hasMoved: boolean;
  } | null>(null);

  const lastRafRef = useRef<number>(0);
  const sweepRafLastRef = useRef<number>(0);

  // Live streaming animation loop when Play is active in SimulationToolbar
  useEffect(() => {
    if (playbackState !== 'playing') {
      lastRafRef.current = 0;
      return;
    }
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

    let frameId = 0;
    const tick = (now: number) => {
      if (!lastRafRef.current) lastRafRef.current = now;
      const dt = Math.min(0.05, (now - lastRafRef.current) / 1000);
      lastRafRef.current = now;
      setAnimTimeSec((prev) => (prev + dt * 0.65 * speedMult) % 1000);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playbackState, speed]);

  // Smooth "Noise Sweep / Boundary Stress" demo loop: steps SNR (dB) down smoothly
  useEffect(() => {
    if (!isNoiseSweepActive) {
      sweepRafLastRef.current = 0;
      return;
    }

    let frameId = 0;
    const stepSweep = (now: number) => {
      if (!sweepRafLastRef.current) sweepRafLastRef.current = now;
      const dt = Math.min(0.05, (now - sweepRafLastRef.current) / 1000);
      sweepRafLastRef.current = now;

      setParams((prev) => {
        if (prev.awgnEbN0Db <= -4) return prev;
        const nextSnr = Math.max(-4, prev.awgnEbN0Db - dt * 2.4);
        return { ...prev, awgnEbN0Db: nextSnr };
      });
      frameId = requestAnimationFrame(stepSweep);
    };
    frameId = requestAnimationFrame(stepSweep);
    return () => cancelAnimationFrame(frameId);
  }, [isNoiseSweepActive]);

  useEffect(() => {
    if (isNoiseSweepActive && params.awgnEbN0Db <= -4) {
      setIsNoiseSweepActive(false);
    }
  }, [isNoiseSweepActive, params.awgnEbN0Db]);

  // Escape exits fullscreen mode cleanly
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
        setFocusedPlot('all');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Keep remembered drag coordinates clamped inside viewport when resizing or toggling collapse
  const clampPanelCoords = useCallback((x: number, y: number, width: number, height: number) => {
    const margin = 10;
    const maxX = Math.max(margin, window.innerWidth - width - margin);
    const maxY = Math.max(margin, window.innerHeight - height - margin);
    return {
      x: Math.min(Math.max(margin, x), maxX),
      y: Math.min(Math.max(margin, y), maxY),
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen || !isFsControlsOpen || fsPanelPos === null) return;

    const reClamp = () => {
      const el = fsPanelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setFsPanelPos((prev) => {
        if (!prev) return prev;
        const clamped = clampPanelCoords(prev.x, prev.y, rect.width, rect.height);
        if (Math.abs(clamped.x - prev.x) < 0.5 && Math.abs(clamped.y - prev.y) < 0.5) {
          return prev;
        }
        return clamped;
      });
    };

    window.addEventListener('resize', reClamp);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && fsPanelRef.current) {
      observer = new ResizeObserver(reClamp);
      observer.observe(fsPanelRef.current);
    }
    return () => {
      window.removeEventListener('resize', reClamp);
      if (observer) observer.disconnect();
    };
  }, [isFullscreen, isFsControlsOpen, fsPanelPos, isControlsCollapsed, clampPanelCoords]);

  const handlePanelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Never hijack clicks on interactive buttons/inputs (even inside the drag header)
    if (
      target.closest('button, input, select, textarea, a, label, [role="button"], [role="slider"]')
    ) {
      return;
    }

    const el = fsPanelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const floatWidth = isControlsCollapsed ? Math.min(rect.width, 320) : Math.min(rect.width, 700);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: floatWidth,
      height: rect.height,
      hasMoved: false,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
    e.stopPropagation();
  };

  const handlePanelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.hasMoved) {
      if (Math.hypot(dx, dy) < 3) return;
      drag.hasMoved = true;
      setIsDraggingPanel(true);
    }

    setFsPanelPos(clampPanelCoords(drag.originX + dx, drag.originY + dy, drag.width, drag.height));
    e.stopPropagation();
  };

  const handlePanelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    dragStateRef.current = null;
    setIsDraggingPanel(false);
  };

  const handleSnapPanel = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setFsPanelPos(null);
    setIsDraggingPanel(false);
  };

  const handleOpenPlotFullscreen = (plotId: FocusedPlotId) => {
    setFocusedPlot(plotId);
    setIsFullscreen(true);
  };

  const handleToggleFullscreen = (next: boolean) => {
    setIsFullscreen(next);
    if (!next) {
      setFocusedPlot('all');
    }
  };

  const sim = useMemo(() => runIQSimulation(params, animTimeSec), [params, animTimeSec]);
  const errorCurves = useMemo(
    () => computeSnrErrorCurves(params.scheme, params.streamSeed, params.phaseOffsetDeg, 2000),
    [params.scheme, params.streamSeed, params.phaseOffsetDeg]
  );
  const liveTheoRates = useMemo(
    () => computeTheoreticalErrorRates(params.scheme, params.awgnEbN0Db),
    [params.scheme, params.awgnEbN0Db]
  );
  const liveSimBerCurve = useMemo(
    () => interpolateSimulatedRate(errorCurves.simulated, params.awgnEbN0Db, 'ber'),
    [errorCurves.simulated, params.awgnEbN0Db]
  );
  const liveSimSerCurve = useMemo(
    () => interpolateSimulatedRate(errorCurves.simulated, params.awgnEbN0Db, 'ser'),
    [errorCurves.simulated, params.awgnEbN0Db]
  );

  const safeGroupIdx = Math.min(activeGroupIdx, Math.max(0, sim.bitGroups.length - 1));
  const activeGroup = sim.bitGroups[safeGroupIdx] ?? sim.bitGroups[0];

  const noiseAmpRatio = sim.signalRms > 0 ? sim.noiseSigma / sim.signalRms : 0;
  const isHighAwgn = params.awgnEbN0Db < 7 || sim.awgnOnlySerPct >= 5;
  const hasPhaseImpairment = !isHighAwgn && params.phaseOffsetDeg !== 0 && sim.empiricalSerPct >= 5;

  const handleToggleNoiseSweep = () => {
    if (isNoiseSweepActive) {
      setIsNoiseSweepActive(false);
      return;
    }
    setParams((p) => (p.awgnEbN0Db < 10 ? { ...p, awgnEbN0Db: 26 } : p));
    setIsNoiseSweepActive(true);
  };

  const handleRandomizeBits = () => {
    const nextBits = generateRandomBitString(24);
    setBitstreamDraft(nextBits);
    setParams((p) => ({
      ...p,
      bitSequence: nextBits,
      streamSeed: p.streamSeed + 1,
    }));
  };

  const handleBitstreamInputChange = (rawValue: string) => {
    const cleaned = rawValue.replace(/[^01]/g, '').slice(0, 32);
    setBitstreamDraft(cleaned);
    if (cleaned.length > 0) {
      setParams((p) => ({ ...p, bitSequence: cleaned }));
    }
  };

  const handleBitstreamBlur = () => {
    if (bitstreamDraft.length === 0) {
      const fallback = params.bitSequence || DEFAULT_IQ_BITSTREAM;
      setBitstreamDraft(fallback);
      setParams((p) => ({ ...p, bitSequence: fallback }));
    }
  };

  const handleToggleBitAt = (bitPos: number, groupIdx: number) => {
    const current = params.bitSequence.replace(/[^01]/g, '') || DEFAULT_IQ_BITSTREAM;
    if (bitPos < 0 || bitPos >= current.length) return;
    const flipped =
      current.slice(0, bitPos) +
      (current[bitPos] === '1' ? '0' : '1') +
      current.slice(bitPos + 1);
    setBitstreamDraft(flipped);
    setParams((p) => ({ ...p, bitSequence: flipped }));
    setActiveGroupIdx(groupIdx);
  };

  const handleSelectStage = (stage: ConversionStage) => {
    setConversionStage(stage);
    if (stage <= 3) {
      setActiveTab('constellation_iq');
    } else {
      setActiveTab('spectra_passband');
    }
  };

  const handleStepConversion = () => {
    const nextStage: ConversionStage =
      conversionStage === 5 ? 1 : ((conversionStage + 1) as ConversionStage);
    handleSelectStage(nextStage);
  };

  const handleJumpToPassband = () => {
    setActiveTab('spectra_passband');
    setConversionStage((prev) => (prev === 4 || prev === 5 ? prev : 5));
  };

  const handleJumpToConstellation = () => {
    setActiveTab('constellation_iq');
    setConversionStage((prev) => (prev <= 3 ? prev : 2));
  };

  const handleReset = () => {
    setIsNoiseSweepActive(false);
    setIsControlsCollapsed(false);
    setActiveTab('constellation_iq');
    setParams(DEFAULT_MODULE_35_PARAMS);
    setBitstreamDraft(DEFAULT_IQ_BITSTREAM);
    setActiveGroupIdx(0);
    setConversionStage(2);
    setIsBitstreamStepsVisible(false);
    setPlaybackState('paused');
    setAnimTimeSec(0);
  };

  const handleResetPlayback = () => {
    setPlaybackState('paused');
    setAnimTimeSec(0);
  };

  const showRollOffControl = params.pulseShape !== 'rect';
  const showMappingLines = params.showMappingLines !== false;
  const isConstellationView = activeTab === 'constellation_iq';
  const isPassbandView = activeTab === 'spectra_passband';
  const isBerSerView = activeTab === 'ber_ser';
  const isFsConstellationView =
    focusedPlot === 'constellation' || (focusedPlot === 'all' && activeTab === 'constellation_iq');
  const isFsSpectrumView =
    focusedPlot === 'baseband_spec' ||
    focusedPlot === 'passband_spec' ||
    (focusedPlot === 'all' && activeTab === 'spectra_passband');
  const isFsBerSerView =
    focusedPlot === 'ber_curve' ||
    focusedPlot === 'ser_curve' ||
    (focusedPlot === 'all' && activeTab === 'ber_ser');

  const fsVisibleSliderCount = isFsBerSerView
    ? 2
    : 3 + (showRollOffControl ? 1 : 0) + (isFsConstellationView ? 1 : 0);
  const fsSliderGridCols =
    fsVisibleSliderCount === 5
      ? 'sm:grid-cols-5'
      : fsVisibleSliderCount === 4
      ? 'sm:grid-cols-4'
      : fsVisibleSliderCount === 2
      ? 'sm:grid-cols-2'
      : 'sm:grid-cols-3';

  const pulseLabel =
    params.pulseShape === 'rc'
      ? `RC (α=${params.rollOffAlpha.toFixed(2)})`
      : params.pulseShape === 'rrc'
      ? `RRC (α=${params.rollOffAlpha.toFixed(2)})`
      : 'Rectangular';

  const stageDetailText = (() => {
    if (!activeGroup) return '';
    const iStr = `${activeGroup.point.i >= 0 ? '+' : ''}${activeGroup.point.i.toFixed(3)}`;
    const qStr = `${activeGroup.point.q >= 0 ? '+' : ''}${activeGroup.point.q.toFixed(3)}`;
    const deg = ((Math.atan2(activeGroup.point.q, activeGroup.point.i) * 180) / Math.PI).toFixed(0);
    switch (conversionStage) {
      case 1:
        return `Stage 1 · Group #${safeGroupIdx + 1}: "${activeGroup.mappedBits}" (${sim.bitsPerSymbol}b/sym)`;
      case 2:
        return `Stage 2 · "${activeGroup.mappedBits}" → I = ${iStr}, Q = ${qStr}, ∠${deg}°`;
      case 3:
        return `Stage 3 · "${activeGroup.mappedBits}" → (${iStr}, ${qStr}) · ${pulseLabel} shaping`;
      case 4:
        return `Stage 4 · (${iStr}, ${qStr}) mixed @ f_c + AWGN (σ_n = ${sim.noiseSigma.toFixed(3)} V)`;
      case 5:
        return `Stage 5 · Passband s(t) = I(t)cos(2πf_ct) − Q(t)sin(2πf_ct)`;
    }
  })();

  // --------------------------------------------------------------------------
  // Left Control Sidebar (Compact SIGNAL PARAMETERS)
  // --------------------------------------------------------------------------
  const controlSidebar = (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
          Signal Parameters
        </div>
        <div className="grid grid-cols-2 gap-1 bg-[#FAF9F6] p-0.5 rounded-md border border-[#E6E4DD]">
          {(['BPSK', 'QPSK', '8-PSK', '16-QAM'] as ConstellationScheme[]).map((scheme) => (
            <button
              key={scheme}
              type="button"
              onClick={() => setParams((p) => ({ ...p, scheme }))}
              className={`py-1 px-2 rounded text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                params.scheme === scheme
                  ? 'bg-[#C85A32] text-white font-bold shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {scheme}
            </button>
          ))}
        </div>
      </div>

      {/* Hideable Bitstream & Step-by-Step Conversion Flow */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E] whitespace-nowrap">
            Bitstream &amp; Steps
          </span>
          <button
            type="button"
            onClick={() => setIsBitstreamStepsVisible((v) => !v)}
            aria-expanded={isBitstreamStepsVisible}
            aria-controls="iq-bitstream-steps-panel"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono font-semibold text-[#1A1917] cursor-pointer whitespace-nowrap transition-colors"
          >
            {isBitstreamStepsVisible ? (
              <>
                <ChevronUp className="w-3 h-3 text-[#C85A32]" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3 h-3 text-[#C85A32]" />
                <span>Show</span>
              </>
            )}
          </button>
        </div>

        {isBitstreamStepsVisible && (
          <div id="iq-bitstream-steps-panel" className="space-y-2">
            {/* Editable Bitstream & Symbol Selector */}
            <div
              className={`space-y-1.5 rounded-md transition-colors ${
                conversionStage === 1 ? 'bg-[#FBF4F0]/60 p-1.5 -mx-1.5 border border-[#C85A32]/40' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <label
                  htmlFor="iq-bitstream-input"
                  className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E] whitespace-nowrap"
                >
                  Bitstream ({sim.bitsPerSymbol}b/sym)
                </label>
                <span className="text-[10px] font-mono text-[#75736E] tabular-nums whitespace-nowrap">
                  {bitstreamDraft.length || 0}b · {sim.bitGroups.length} sym
                </span>
              </div>

              <input
                id="iq-bitstream-input"
                type="text"
                inputMode="numeric"
                spellCheck={false}
                value={bitstreamDraft}
                onChange={(e) => handleBitstreamInputChange(e.target.value)}
                onBlur={handleBitstreamBlur}
                placeholder="Type 0/1 bits..."
                aria-label="Editable binary bitstream"
                className="w-full px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[11px] font-mono font-semibold text-[#1A1917] tracking-wider focus:outline-none focus:border-[#C85A32] tabular-nums"
              />

              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveGroupIdx((idx) =>
                        idx <= 0 ? Math.max(0, sim.bitGroups.length - 1) : idx - 1
                      )
                    }
                    title="Previous bit group"
                    aria-label="Previous bit group"
                    className="px-1.5 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer"
                  >
                    ‹
                  </button>
                  <span className="text-[10px] font-mono text-[#585651] tabular-nums whitespace-nowrap">
                    Sym #{safeGroupIdx + 1}/{sim.bitGroups.length}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveGroupIdx((idx) => (idx + 1) % Math.max(1, sim.bitGroups.length))
                    }
                    title="Next bit group"
                    aria-label="Next bit group"
                    className="px-1.5 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer"
                  >
                    ›
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRandomizeBits}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono font-semibold text-[#C85A32] cursor-pointer whitespace-nowrap"
                >
                  <Shuffle className="w-2.5 h-2.5" />
                  <span>Random</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {sim.bitGroups.map((group) => {
                  const isSelectedGroup = group.groupIndex === safeGroupIdx;
                  return (
                    <div
                      key={`${group.groupIndex}-${group.startBit}`}
                      onClick={() => setActiveGroupIdx(group.groupIndex)}
                      title={`Sym #${group.groupIndex + 1}: "${group.mappedBits}" → (${group.point.i.toFixed(2)}, ${group.point.q.toFixed(2)})`}
                      className={`inline-flex items-center gap-0.5 px-0.5 py-0.5 rounded border cursor-pointer transition-colors ${
                        isSelectedGroup
                          ? 'border-[#C85A32] bg-[#FBF4F0] shadow-2xs'
                          : 'border-[#E6E4DD] bg-[#FAF9F6] hover:border-[#C85A32]/40'
                      }`}
                    >
                      {group.rawBits.split('').map((bitChar, offset) => {
                        const globalBitIdx = group.startBit + offset;
                        return (
                          <button
                            key={globalBitIdx}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleBitAt(globalBitIdx, group.groupIndex);
                            }}
                            aria-label={`Toggle bit ${globalBitIdx + 1} (currently ${bitChar})`}
                            className={`w-3.5 h-3.5 rounded text-[9.5px] font-mono font-bold leading-none flex items-center justify-center cursor-pointer transition-colors ${
                              isSelectedGroup
                                ? bitChar === '1'
                                  ? 'bg-[#C85A32] text-white'
                                  : 'bg-white text-[#C85A32] border border-[#C85A32]/40'
                                : bitChar === '1'
                                ? 'bg-[#1A1917] text-white'
                                : 'bg-white text-[#585651] border border-[#E6E4DD]'
                            }`}
                          >
                            {bitChar}
                          </button>
                        );
                      })}
                      {group.isPadded && (
                        <span className="text-[9px] font-mono text-[#8A8882] px-0.5" title="Zero-padded tail">
                          ·0
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Step-by-Step Conversion Flow */}
            <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
                  Conversion Flow
                </span>
                <button
                  type="button"
                  onClick={handleStepConversion}
                  title="Advance to next conversion stage (1 → 2 → 3 → 4 → 5 → 1)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#C85A32]/40 bg-[#FBF4F0] hover:bg-[#C85A32] text-[#C85A32] hover:text-white text-[10px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Step →</span>
                  <span className="opacity-80">({conversionStage}/5)</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 1, label: '1. Bits' },
                    { id: 2, label: '2. Map (I, Q)' },
                    { id: 3, label: '3. Pulse Shaping' },
                    { id: 4, label: '4. Upconvert + AWGN' },
                    { id: 5, label: '5. Passband s(t)' },
                  ] as Array<{ id: ConversionStage; label: string }>
                ).map((stage) => {
                  const isCurrent = conversionStage === stage.id;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => handleSelectStage(stage.id)}
                      aria-pressed={isCurrent}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                        isCurrent
                          ? 'bg-[#C85A32] text-white font-bold shadow-2xs'
                          : 'bg-[#FAF9F6] border border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                      }`}
                    >
                      {stage.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-1.5 rounded bg-[#FAF9F6] border border-[#E6E4DD] space-y-1 text-[10px] font-mono">
                <div className="text-[#1A1917] leading-snug break-words">{stageDetailText}</div>
                <div className="flex justify-end">
                  {activeTab === 'constellation_iq' ? (
                    <button
                      type="button"
                      onClick={handleJumpToPassband}
                      className="font-semibold text-[#C85A32] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      View Passband s(t) →
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleJumpToConstellation}
                      className="font-semibold text-[#C85A32] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      ← View Constellation &amp; I/Q
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pulse Shaping (hidden on BER/SER curves where AWGN theory is pulse-shape invariant) */}
      {!isBerSerView && (
        <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
          <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
            Pulse Shaping
          </div>
          <div className="grid grid-cols-3 gap-1 bg-[#FAF9F6] p-0.5 rounded-md border border-[#E6E4DD]">
            {(
              [
                { id: 'rc', label: 'RC' },
                { id: 'rrc', label: 'RRC' },
                { id: 'rect', label: 'Rect' },
              ] as Array<{ id: IQPulseShape; label: string }>
            ).map((shape) => (
              <button
                key={shape.id}
                type="button"
                onClick={() => setParams((p) => ({ ...p, pulseShape: shape.id }))}
                className={`py-1 px-1 rounded text-[10.5px] font-mono transition-colors cursor-pointer ${
                  params.pulseShape === shape.id
                    ? 'bg-white text-[#C85A32] border border-[#E6E4DD] font-bold shadow-2xs'
                    : 'text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {shape.label}
              </button>
            ))}
          </div>

          {showRollOffControl && (
            <div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
                <label htmlFor="iq-alpha" className="text-[#585651] whitespace-nowrap">
                  Roll-Off (α)
                </label>
                <span className="font-bold text-[#C85A32] tabular-nums whitespace-nowrap shrink-0">
                  {params.rollOffAlpha.toFixed(2)}
                </span>
              </div>
              <input
                id="iq-alpha"
                type="range"
                min={0.0}
                max={1.0}
                step={0.05}
                value={params.rollOffAlpha}
                onChange={(e) =>
                  setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))
                }
                className="w-full accent-[#C85A32] cursor-pointer"
              />
            </div>
          )}
        </div>
      )}

      {/* Carrier & Symbol Clock (hidden on BER/SER curves) */}
      {!isBerSerView && (
        <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
              <label htmlFor="iq-fc" className="text-[#585651] whitespace-nowrap">
                Carrier Freq (f_c)
              </label>
              <span className="font-bold text-[#1A1917] tabular-nums whitespace-nowrap shrink-0">
                {params.carrierFreqHz} Hz
              </span>
            </div>
            <input
              id="iq-fc"
              type="range"
              min={8}
              max={48}
              step={1}
              value={params.carrierFreqHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, carrierFreqHz: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-[#C85A32] cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
              <label htmlFor="iq-rs" className="text-[#585651] whitespace-nowrap">
                Symbol Rate (R_s)
              </label>
              <span className="font-bold text-[#0284C7] tabular-nums whitespace-nowrap shrink-0">
                {params.symbolRateHz.toFixed(1)} sym/s
              </span>
            </div>
            <input
              id="iq-rs"
              type="range"
              min={1.0}
              max={10.0}
              step={0.5}
              value={params.symbolRateHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, symbolRateHz: parseFloat(e.target.value) }))
              }
              className="w-full accent-[#0284C7] cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* AWGN Channel & Active-Mode Display Options */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
            <label htmlFor="iq-snr" className="text-[#585651] whitespace-nowrap">
              Channel SNR
            </label>
            <span
              className={`font-bold tabular-nums whitespace-nowrap shrink-0 ${
                params.awgnEbN0Db < 7 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {params.awgnEbN0Db.toFixed(1)} dB
            </span>
          </div>
          <input
            id="iq-snr"
            type="range"
            min={-4}
            max={30}
            step={0.1}
            value={params.awgnEbN0Db}
            onChange={(e) => {
              setIsNoiseSweepActive(false);
              setParams((p) => ({ ...p, awgnEbN0Db: parseFloat(e.target.value) }));
            }}
            className="w-full accent-[#059669] cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-[#75736E] tabular-nums">
            <span>σ_n = σ_s·10^(-SNR/20)</span>
            <span className="font-semibold text-[#1A1917]">{sim.noiseSigma.toFixed(3)} V</span>
          </div>
        </div>

        {(isConstellationView || isBerSerView) && (
          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
              <label htmlFor="iq-phi" className="text-[#585651] whitespace-nowrap">
                Phase Offset (Δφ)
              </label>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-bold text-[#D97706] tabular-nums whitespace-nowrap">
                  {params.phaseOffsetDeg > 0 ? `+${params.phaseOffsetDeg}` : params.phaseOffsetDeg}°
                </span>
                {params.phaseOffsetDeg !== 0 && (
                  <button
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, phaseOffsetDeg: 0 }))}
                    className="text-[10px] font-mono text-[#C85A32] hover:underline cursor-pointer"
                  >
                    0°
                  </button>
                )}
              </div>
            </div>
            <input
              id="iq-phi"
              type="range"
              min={-45}
              max={45}
              step={1}
              value={params.phaseOffsetDeg}
              onChange={(e) =>
                setParams((p) => ({ ...p, phaseOffsetDeg: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-[#D97706] cursor-pointer"
            />
          </div>
        )}

        {isConstellationView && (
          <>
            <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none pt-0.5">
              <span>Decision Boundaries</span>
              <input
                type="checkbox"
                checked={params.showDecisionBoundaries}
                onChange={(e) =>
                  setParams((p) => ({ ...p, showDecisionBoundaries: e.target.checked }))
                }
                className="accent-[#C85A32]"
              />
            </label>

            <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
              <span>Mapping Lines</span>
              <input
                type="checkbox"
                checked={showMappingLines}
                onChange={(e) =>
                  setParams((p) => ({ ...p, showMappingLines: e.target.checked }))
                }
                className="accent-[#C85A32]"
              />
            </label>
          </>
        )}

        {isBerSerView && (
          <div className="pt-1 border-t border-[#E6E4DD] space-y-1.5 text-[10.5px] font-mono">
            <div className="flex items-center justify-between text-[#585651]">
              <span>MC Trials / SNR</span>
              <span className="font-bold text-[#1A1917] tabular-nums">
                {errorCurves.trialsPerPoint.toLocaleString()} sym
              </span>
            </div>
            <div className="flex items-center justify-between text-[#585651]">
              <span>Noise Scale</span>
              <span className="font-semibold text-[#1A1917] tabular-nums">
                10^(-SNR/20)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setParams((p) => ({ ...p, streamSeed: p.streamSeed + 1 }))}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10.5px] font-mono font-semibold text-[#C85A32] cursor-pointer transition-colors"
            >
              <Shuffle className="w-3 h-3" />
              <span>Resample Noise Realization</span>
            </button>
          </div>
        )}

        {isPassbandView && (
          <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none pt-0.5">
            <span>Passband Envelope</span>
            <input
              type="checkbox"
              checked={params.showPassbandEnvelope}
              onChange={(e) =>
                setParams((p) => ({ ...p, showPassbandEnvelope: e.target.checked }))
              }
              className="accent-[#0284C7]"
            />
          </label>
        )}
      </div>
    </div>
  );

  // --------------------------------------------------------------------------
  // Canvas 1: Live 2D I/Q Constellation Scatter Plot with Decision Boundaries
  // --------------------------------------------------------------------------
  const renderConstellationCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => {
    const pad = 30;
    const avail = Math.max(90, Math.min(w, h) - pad * 2);
    const maxCoord = 1.66;
    const scale = avail / (2 * maxCoord);
    const cx = w / 2;
    const cy = h / 2;
    const toPx = (iVal: number, qVal: number) => ({
      x: cx + iVal * scale,
      y: cy - qVal * scale,
    });

    const boxLeft = cx - maxCoord * scale;
    const boxRight = cx + maxCoord * scale;
    const boxTop = cy - maxCoord * scale;
    const boxBottom = cy + maxCoord * scale;

    if (params.showDecisionBoundaries) {
      ctx.save();
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1.05;
      ctx.setLineDash([4, 4]);

      if (params.scheme === 'BPSK') {
        ctx.beginPath();
        ctx.moveTo(cx, boxTop);
        ctx.lineTo(cx, boxBottom);
        ctx.stroke();
      } else if (params.scheme === 'QPSK') {
        ctx.beginPath();
        ctx.moveTo(cx, boxTop);
        ctx.lineTo(cx, boxBottom);
        ctx.moveTo(boxLeft, cy);
        ctx.lineTo(boxRight, cy);
        ctx.stroke();
      } else if (params.scheme === '8-PSK') {
        for (let m = 0; m < 8; m++) {
          const ang = ((2 * m + 1) * Math.PI) / 8;
          const pEnd = toPx(Math.cos(ang) * maxCoord, Math.sin(ang) * maxCoord);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(pEnd.x, pEnd.y);
          ctx.stroke();
        }
      } else {
        const thr = 2 / Math.sqrt(10);
        for (const v of [-thr, 0, thr]) {
          const px = cx + v * scale;
          const py = cy - v * scale;
          ctx.beginPath();
          ctx.moveTo(px, boxTop);
          ctx.lineTo(px, boxBottom);
          ctx.moveTo(boxLeft, py);
          ctx.lineTo(boxRight, py);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Orthogonal I/Q axes
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(boxLeft, cy);
    ctx.lineTo(boxRight, cy);
    ctx.moveTo(cx, boxTop);
    ctx.lineTo(cx, boxBottom);
    ctx.stroke();

    // Small ±1 tick marks on axes (numerical labels sit cleanly outside the frame)
    ctx.beginPath();
    ctx.moveTo(cx + scale, cy - 3);
    ctx.lineTo(cx + scale, cy + 3);
    ctx.moveTo(cx - scale, cy - 3);
    ctx.lineTo(cx - scale, cy + 3);
    ctx.moveTo(cx - 3, cy - scale);
    ctx.lineTo(cx + 3, cy - scale);
    ctx.moveTo(cx - 3, cy + scale);
    ctx.lineTo(cx + 3, cy + scale);
    ctx.stroke();

    // Unit-energy circle (Es = 1)
    ctx.strokeStyle = palette.gridMajor;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, 1.0 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Perimeter ±1 scale labels outside constellation clutter zone
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('+1', cx + scale, boxBottom + 12);
    ctx.fillText('−1', cx - scale, boxBottom + 12);
    ctx.textAlign = 'right';
    ctx.fillText('+1', boxLeft - 5, cy - scale + 3);
    ctx.fillText('−1', boxLeft - 5, cy + scale + 3);

    // Axis end labels (I, Q) placed cleanly outside the active scatter box
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('I', boxRight + 5, cy + 3);
    ctx.textAlign = 'center';
    ctx.fillText('Q', cx, boxTop - 6);

    // Build distinct accessible per-symbol colors shared across ideal dots & AWGN scatter clouds
    const symbolColors = sim.constellation.map((pt) =>
      getSymbolColor(params.scheme, pt.index, isDark)
    );
    const activeSymIndex = activeGroup ? activeGroup.point.index : -1;
    const activeRefPt = activeGroup ? activeGroup.point : null;
    const activeColor = activeSymIndex >= 0 ? symbolColors[activeSymIndex] : palette.emerald;

    // Scatter points & optional active-symbol mapping tethers clipped cleanly to square plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(boxLeft, boxTop, boxRight - boxLeft, boxBottom - boxTop);
    ctx.clip();

    // Optional dashed mapping tethers from the active ideal point to its AWGN received samples
    if (showMappingLines && activeRefPt) {
      const refPx = toPx(activeRefPt.i, activeRefPt.q);
      ctx.save();
      for (const sp of sim.scatterPoints) {
        if (sp.txIndex !== activeRefPt.index) continue;
        const pt = toPx(sp.i, sp.q);
        ctx.strokeStyle = sp.isError
          ? colorWithAlpha(palette.red, 0.58)
          : colorWithAlpha(activeColor, 0.34);
        ctx.lineWidth = sp.isError ? 1.05 : 0.9;
        ctx.setLineDash(sp.isError ? [3.5, 2.5] : [2.5, 3]);
        ctx.beginPath();
        ctx.moveTo(refPx.x, refPx.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Pass 1: Correctly decoded scatter samples tinted to their transmitted symbol color
    for (const sp of sim.scatterPoints) {
      if (sp.isError) continue;
      const pt = toPx(sp.i, sp.q);
      const symColor = symbolColors[sp.txIndex] ?? palette.blue;
      const isActiveSample = sp.txIndex === activeSymIndex;
      ctx.fillStyle = colorWithAlpha(symColor, isActiveSample ? 0.72 : 0.44);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isActiveSample ? 2.8 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 2: Misclassified samples on top — preserve origin symbol color core + red outer ring & cross
    for (const sp of sim.scatterPoints) {
      if (!sp.isError) continue;
      const pt = toPx(sp.i, sp.q);
      const symColor = symbolColors[sp.txIndex] ?? palette.blue;

      // Subtle halo behind outer ring for contrast on dense clouds
      ctx.strokeStyle = palette.halo;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.3, 0, Math.PI * 2);
      ctx.stroke();

      // Transmitted symbol color core so origin cluster remains identifiable
      ctx.fillStyle = colorWithAlpha(symColor, 0.92);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.6, 0, Math.PI * 2);
      ctx.fill();

      // High-contrast error outer ring
      ctx.strokeStyle = palette.red;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.3, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle diagonal cross marker for color-blind accessibility
      const cr = 5.4;
      ctx.strokeStyle = colorWithAlpha(palette.red, 0.92);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(pt.x - cr * 0.65, pt.y - cr * 0.65);
      ctx.lineTo(pt.x - cr * 0.25, pt.y - cr * 0.25);
      ctx.moveTo(pt.x + cr * 0.65, pt.y - cr * 0.65);
      ctx.lineTo(pt.x + cr * 0.25, pt.y - cr * 0.25);
      ctx.moveTo(pt.x - cr * 0.65, pt.y + cr * 0.65);
      ctx.lineTo(pt.x - cr * 0.25, pt.y + cr * 0.25);
      ctx.moveTo(pt.x + cr * 0.65, pt.y + cr * 0.65);
      ctx.lineTo(pt.x + cr * 0.25, pt.y + cr * 0.25);
      ctx.stroke();
    }
    ctx.restore();

    // Ideal reference constellation dots + active symbol phasor vector & highlight ring
    for (const refPt of sim.constellation) {
      const p = toPx(refPt.i, refPt.q);
      const symColor = symbolColors[refPt.index] ?? palette.terracotta;
      const isActiveSymbol = refPt.index === activeSymIndex;

      if (isActiveSymbol) {
        if (showMappingLines || conversionStage === 2) {
          ctx.save();
          ctx.strokeStyle = symColor;
          ctx.lineWidth = conversionStage === 2 ? 1.85 : 1.5;
          ctx.setLineDash([4.5, 3]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.setLineDash([]);

          const vecLen = Math.hypot(p.x - cx, p.y - cy);
          if (vecLen > 14) {
            const ang = Math.atan2(p.y - cy, p.x - cx);
            const tipX = p.x - Math.cos(ang) * 10;
            const tipY = p.y - Math.sin(ang) * 10;
            ctx.fillStyle = symColor;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - 6.5 * Math.cos(ang - 0.45), tipY - 6.5 * Math.sin(ang - 0.45));
            ctx.lineTo(tipX - 6.5 * Math.cos(ang + 0.45), tipY - 6.5 * Math.sin(ang + 0.45));
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // Crisp double outer highlight ring for active ideal symbol
        ctx.save();
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9.0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = symColor;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9.0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Halo backdrop so ideal point pops cleanly above its matching scatter cloud
      ctx.fillStyle = palette.halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isActiveSymbol ? 6.4 : 5.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = symColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isActiveSymbol ? 4.8 : 4.0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle high-contrast outline for sharp symbol definition
      ctx.strokeStyle = isDark ? 'rgba(243,241,234,0.65)' : 'rgba(26,25,23,0.45)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Draw bit labels last with clean outward offsets & canvas-matched text halo
    // so they never collide with scatter dots, axes, or decision boundaries.
    const textHaloColor = isDark ? '#141311' : '#FAF9F6';
    ctx.font =
      params.scheme === '16-QAM'
        ? 'bold 9px "JetBrains Mono", monospace'
        : 'bold 9.5px "JetBrains Mono", monospace';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;

    for (const refPt of sim.constellation) {
      const p = toPx(refPt.i, refPt.q);
      const symColor = symbolColors[refPt.index] ?? palette.ink;
      const isActiveSymbol = refPt.index === activeSymIndex;
      let dx = 0;
      let dy = -12;
      let align: CanvasTextAlign = 'center';

      if (params.scheme === 'BPSK') {
        dx = refPt.i >= 0 ? 15 : -15;
        dy = -13;
      } else if (params.scheme === 'QPSK') {
        dx = Math.sign(refPt.i) * 16;
        dy = refPt.q >= 0 ? -13 : 19;
      } else if (params.scheme === '8-PSK') {
        if (Math.abs(refPt.q) < 0.2) {
          dx = refPt.i >= 0 ? 18 : -18;
          dy = -12;
        } else if (Math.abs(refPt.i) < 0.2) {
          dx = 16;
          dy = refPt.q >= 0 ? -13 : 17;
        } else {
          dx = Math.sign(refPt.i) * 17;
          dy = refPt.q >= 0 ? -13 : 19;
        }
      } else {
        const isOuterI = Math.abs(refPt.i) > 0.6;
        const isOuterQ = Math.abs(refPt.q) > 0.6;

        if (isOuterQ) {
          dx = isOuterI ? Math.sign(refPt.i) * 10 : 0;
          dy = refPt.q > 0 ? -13 : 19;
        } else if (isOuterI) {
          dx = refPt.i > 0 ? 11 : -11;
          align = refPt.i > 0 ? 'left' : 'right';
          dy = 3;
        } else {
          dx = 0;
          dy = refPt.q > 0 ? -11 : 17;
        }
      }

      const lx = p.x + dx;
      const ly = p.y + dy;
      ctx.textAlign = align;
      ctx.strokeStyle = textHaloColor;
      ctx.strokeText(refPt.bits, lx, ly);
      ctx.fillStyle = palette.ink;
      ctx.fillText(refPt.bits, lx, ly);

      // Matching subtle color underline beneath each bit label (extra crisp for active symbol)
      const labelW = ctx.measureText(refPt.bits).width;
      const ulStart =
        align === 'center' ? lx - labelW / 2 : align === 'right' ? lx - labelW : lx;
      ctx.strokeStyle = symColor;
      ctx.lineWidth = isActiveSymbol ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(ulStart, ly + 2.5);
      ctx.lineTo(ulStart + labelW, ly + 2.5);
      ctx.stroke();
      ctx.lineWidth = 3.5;
    }
  };

  // --------------------------------------------------------------------------
  // Canvas 2: Synchronized Baseband I(t) & Q(t) Waveforms
  // --------------------------------------------------------------------------
  const renderIQWaveformsCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette
  ) => {
    const padL = 44;
    const padR = 14;
    const padT = 22;
    const padB = 20;
    const plotW = Math.max(80, w - padL - padR);
    const totalH = Math.max(96, h - padT - padB);
    const gap = 12;
    const laneH = (totalH - gap) / 2;

    const iMidY = padT + laneH / 2;
    const qMidY = padT + laneH + gap + laneH / 2;
    const maxAmp = 1.45;
    const yScale = (laneH * 0.43) / maxAmp;
    const tToX = (ti: number) => padL + (ti / sim.windowDuration) * plotW;

    const drawLaneFrame = (top: number, midY: number, label: string, color: string) => {
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, top, plotW, laneH);

      ctx.strokeStyle = palette.axisMuted;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(label, padL + 6, top + 12);

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('+1.0', padL - 5, midY - 1.0 * yScale + 3);
      ctx.fillText('0', padL - 5, midY + 3);
      ctx.fillText('−1.0', padL - 5, midY + 1.0 * yScale + 3);
    };

    drawLaneFrame(padT, iMidY, 'I(t) In-Phase', palette.terracotta);
    drawLaneFrame(padT + laneH + gap, qMidY, 'Q(t) Quadrature', palette.blue);

    const Ts = 1 / params.symbolRateHz;
    const symFrac = (animTimeSec * params.symbolRateHz) % 1;

    // Subtle slot tint for the currently selected active bit group when visible in the 6-symbol window
    if (safeGroupIdx < 6 && animTimeSec === 0) {
      const x0 = tToX(safeGroupIdx * Ts);
      const x1 = tToX((safeGroupIdx + 1) * Ts);
      ctx.fillStyle = palette.terracottaSoft;
      ctx.fillRect(x0, padT, x1 - x0, laneH);
      ctx.fillRect(x0, padT + laneH + gap, x1 - x0, laneH);
    }

    ctx.save();
    ctx.strokeStyle = palette.axisMuted;
    ctx.setLineDash([3, 3]);
    for (let k = 0; k <= 6; k++) {
      const tk = (k - symFrac) * Ts;
      if (tk >= 0 && tk <= sim.windowDuration) {
        const x = tToX(tk);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + laneH);
        ctx.moveTo(x, padT + laneH + gap);
        ctx.lineTo(x, padT + totalH);
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (const sym of sim.displayedSymbols) {
      if (sym.centerTime > 0.04 * sim.windowDuration && sym.centerTime < 0.96 * sim.windowDuration) {
        const isHighlightedSym = animTimeSec === 0 && sym.index === safeGroupIdx;
        ctx.fillStyle = isHighlightedSym ? palette.terracotta : palette.ink;
        ctx.fillText(sym.bits, tToX(sym.centerTime), 14);
      }
    }

    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let idx = 0; idx < sim.t.length; idx++) {
      const x = tToX(sim.t[idx]);
      const y = iMidY - Math.max(-maxAmp, Math.min(maxAmp, sim.iWave[idx])) * yScale;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = palette.blue;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let idx = 0; idx < sim.t.length; idx++) {
      const x = tToX(sim.t[idx]);
      const y = qMidY - Math.max(-maxAmp, Math.min(maxAmp, sim.qWave[idx])) * yScale;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    for (const sym of sim.displayedSymbols) {
      if (sym.centerTime >= 0 && sym.centerTime <= sim.windowDuration) {
        const sx = tToX(sym.centerTime);
        const iy = iMidY - sym.i * yScale;
        const qy = qMidY - sym.q * yScale;

        ctx.fillStyle = palette.terracotta;
        ctx.beginPath();
        ctx.arc(sx, iy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.blue;
        ctx.beginPath();
        ctx.arc(sx, qy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0.00 s', padL, h - 5);
    ctx.textAlign = 'center';
    ctx.fillText(`6 Symbols (T_s = ${(1000 / params.symbolRateHz).toFixed(0)} ms)`, padL + plotW / 2, h - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`${sim.windowDuration.toFixed(2)} s`, w - padR, h - 5);
  };

  // --------------------------------------------------------------------------
  // Canvas 3: Baseband Two-Sided Spectrum |S_BB(f)|
  // --------------------------------------------------------------------------
  const renderBasebandSpectrumCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette
  ) => {
    const padL = 44;
    const padR = 14;
    const padT = 18;
    const padB = 22;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(60, h - padT - padB);
    const baseY = h - padB;
    const maxF = sim.basebandMaxFreqHz;
    const fToX = (f: number) => padL + ((f + maxF) / (2 * maxF)) * plotW;

    const halfBw = sim.passbandBwHz / 2;
    const shadeX0 = Math.max(padL, fToX(-halfBw));
    const shadeX1 = Math.min(w - padR, fToX(halfBw));
    ctx.fillStyle = palette.terracottaSoft;
    ctx.fillRect(shadeX0, padT, shadeX1 - shadeX0, plotH);

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.moveTo(fToX(0), padT);
    ctx.lineTo(fToX(0), baseY);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = palette.terracotta;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(shadeX0, padT);
    ctx.lineTo(shadeX0, baseY);
    ctx.moveTo(shadeX1, padT);
    ctx.lineTo(shadeX1, baseY);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = palette.blue;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    sim.basebandSpectrum.forEach((bin, idx) => {
      const x = fToX(bin.freqHz);
      const normY =
        spectrumScale === 'db' ? Math.max(0, Math.min(1, (bin.db + 50) / 50)) : Math.min(1, bin.linear);
      const y = baseY - normY * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(spectrumScale === 'db' ? '0 dB' : '1.0', padL - 5, padT + 6);
    ctx.fillText(spectrumScale === 'db' ? '−25' : '0.5', padL - 5, padT + plotH / 2 + 3);
    ctx.fillText(spectrumScale === 'db' ? '−50' : '0.0', padL - 5, baseY);

    ctx.textAlign = 'center';
    ctx.fillText(`−${maxF} Hz`, padL + 12, h - 5);
    ctx.fillText('0 Hz', fToX(0), h - 5);
    ctx.fillText(`+${maxF} Hz`, w - padR - 14, h - 5);

    ctx.fillStyle = palette.terracotta;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`±B_T/2 = ±${halfBw.toFixed(2)} Hz`, w - padR - 2, padT + 10);
  };

  // --------------------------------------------------------------------------
  // Canvas 4: Upconverted Passband Spectrum |S(f)|
  // --------------------------------------------------------------------------
  const renderPassbandSpectrumCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette
  ) => {
    const padL = 44;
    const padR = 14;
    const padT = 18;
    const padB = 22;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(60, h - padT - padB);
    const baseY = h - padB;
    const maxF = sim.passbandMaxFreqHz;
    const fToX = (f: number) => padL + (f / maxF) * plotW;

    const halfBw = sim.passbandBwHz / 2;
    const shadeX0 = Math.max(padL, fToX(params.carrierFreqHz - halfBw));
    const shadeX1 = Math.min(w - padR, fToX(params.carrierFreqHz + halfBw));
    ctx.fillStyle = palette.terracottaSoft;
    ctx.fillRect(shadeX0, padT, Math.max(2, shadeX1 - shadeX0), plotH);

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = palette.terracotta;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(fToX(params.carrierFreqHz), padT);
    ctx.lineTo(fToX(params.carrierFreqHz), baseY);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    sim.passbandSpectrum.forEach((bin, idx) => {
      const x = fToX(bin.freqHz);
      const normY =
        spectrumScale === 'db'
          ? Math.max(0, Math.min(1, (bin.db + 50) / 50))
          : Math.min(1.05, bin.linear);
      const y = baseY - Math.min(1, normY) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(spectrumScale === 'db' ? '0 dB' : '1.0', padL - 5, padT + 6);
    ctx.fillText(spectrumScale === 'db' ? '−25' : '0.5', padL - 5, padT + plotH / 2 + 3);
    ctx.fillText(spectrumScale === 'db' ? '−50' : '0.0', padL - 5, baseY);

    ctx.textAlign = 'left';
    ctx.fillText('0 Hz', padL, h - 5);
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.terracotta;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText(`f_c = ${params.carrierFreqHz} Hz`, fToX(params.carrierFreqHz), h - 5);
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxF.toFixed(0)} Hz`, w - padR, h - 5);

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText(`B_T = ${sim.passbandBwHz.toFixed(2)} Hz`, w - padR - 2, padT + 10);
  };

  // --------------------------------------------------------------------------
  // Canvas 5: Upconverted Passband Signal s(t) + AWGN
  // --------------------------------------------------------------------------
  const renderPassbandWaveformCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette
  ) => {
    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 20;
    const plotW = Math.max(80, w - padL - padR);
    const midY = padT + (h - padT - padB) / 2;
    const maxY = Math.max(1.6, 1.35 + sim.noiseSigma * 2.4);
    const yScale = ((h - padT - padB) * 0.44) / maxY;
    const tToX = (ti: number) => padL + (ti / sim.windowDuration) * plotW;

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.moveTo(padL, midY);
    ctx.lineTo(w - padR, midY);
    ctx.stroke();

    const Ts = 1 / params.symbolRateHz;
    const symFrac = (animTimeSec * params.symbolRateHz) % 1;
    ctx.save();
    ctx.strokeStyle = palette.gridMajor;
    ctx.setLineDash([3, 3]);
    for (let k = 0; k <= 6; k++) {
      const tk = (k - symFrac) * Ts;
      if (tk >= 0 && tk <= sim.windowDuration) {
        const x = tToX(tk);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, h - padB);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (params.awgnEbN0Db < 18 || conversionStage === 4) {
      ctx.strokeStyle = palette.blue;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < sim.t.length; i++) {
        const x = tToX(sim.t[i]);
        const y = midY - sim.sClean[i] * yScale;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    for (let i = 0; i < sim.t.length; i++) {
      const x = tToX(sim.t[i]);
      const clampedVal = Math.max(-maxY, Math.min(maxY, sim.sNoisy[i]));
      const y = midY - clampedVal * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    if (params.showPassbandEnvelope) {
      ctx.save();
      ctx.strokeStyle = palette.emerald;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      for (const sign of [1, -1]) {
        ctx.beginPath();
        for (let i = 0; i < sim.t.length; i++) {
          const x = tToX(sim.t[i]);
          const y = midY - sign * sim.envelope[i] * yScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`+${maxY.toFixed(1)}`, padL - 5, padT + 8);
    ctx.fillText('0.0', padL - 5, midY + 3);
    ctx.fillText(`−${maxY.toFixed(1)}`, padL - 5, h - padB - 2);

    ctx.textAlign = 'left';
    ctx.fillText('0.00 s', padL, h - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`${sim.windowDuration.toFixed(2)} s`, w - padR, h - 5);
  };

  // --------------------------------------------------------------------------
  // Canvas 6 & 7: Semi-Log BER vs. SNR & SER vs. SNR Performance Curves
  // --------------------------------------------------------------------------
  const renderErrorRateCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: CanvasThemePalette,
    isDark: boolean,
    metric: 'ber' | 'ser'
  ) => {
    const padL = 50;
    const padR = 16;
    const padT = 22;
    const padB = 34;
    const plotW = Math.max(90, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);
    const minSnr = -4;
    const maxSnr = 30;
    const minExp = -5; // 10^-5
    const maxExp = 0;  // 10^0 = 1

    const xOf = (snr: number) => padL + ((snr - minSnr) / (maxSnr - minSnr)) * plotW;
    const yOfRate = (rate: number) => {
      const clamped = Math.max(Math.pow(10, minExp), Math.min(1, rate));
      const logVal = Math.log10(clamped);
      return padT + ((maxExp - logVal) / (maxExp - minExp)) * plotH;
    };

    const theoColor = metric === 'ber' ? palette.blue : palette.terracotta;
    const simColor = metric === 'ber' ? palette.terracotta : palette.emerald;
    const markerSnr = Math.max(minSnr, Math.min(maxSnr, params.awgnEbN0Db));
    const cursorColor = markerSnr < 7 ? palette.red : palette.emerald;

    // Decade horizontal grid lines & minor sub-decade lines
    const superDigits = ['⁰', '¹', '²', '³', '⁴', '⁵'];
    ctx.lineWidth = 1;
    for (let exp = minExp; exp <= maxExp; exp++) {
      const y = yOfRate(Math.pow(10, exp));
      ctx.strokeStyle = exp === maxExp || exp === minExp ? palette.axisMuted : palette.gridMajor;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();

      // Minor log ticks (2x, 5x) within each decade
      if (exp < maxExp) {
        ctx.strokeStyle = palette.gridMinor;
        for (const mult of [2, 5]) {
          const ym = yOfRate(mult * Math.pow(10, exp));
          ctx.beginPath();
          ctx.moveTo(padL, ym);
          ctx.lineTo(w - padR, ym);
          ctx.stroke();
        }
      }

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      const label = exp === 0 ? '10⁰' : `10⁻${superDigits[-exp]}`;
      ctx.fillText(label, padL - 6, y + 3);
    }

    // Vertical SNR gridlines & ticks
    for (let snr = -4; snr <= 30; snr += 4) {
      const x = xOf(snr);
      ctx.strokeStyle = snr === 0 ? palette.axisMuted : palette.gridMinor;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${snr}`, x, padT + plotH + 14);
    }
    // Endpoint label 30 dB
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('30', xOf(30), padT + plotH + 14);

    // Axis frame
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + plotH);
    ctx.lineTo(w - padR, padT + plotH);
    ctx.stroke();

    // Axis titles
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Channel SNR (dB)', padL + plotW / 2, h - 5);

    ctx.save();
    ctx.translate(12, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText(metric === 'ber' ? 'BER (log₁₀)' : 'SER (log₁₀)', 0, 0);
    ctx.restore();

    // Live vertical SNR crosshair line
    const cursorX = xOf(markerSnr);
    ctx.save();
    ctx.strokeStyle = colorWithAlpha(cursorColor, 0.55);
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cursorX, padT);
    ctx.lineTo(cursorX, padT + plotH);
    ctx.stroke();
    ctx.restore();

    // Clip curves to plot box
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // 1. Theoretical Curve (solid smooth line)
    const minPlotRate = Math.pow(10, minExp);
    ctx.strokeStyle = theoColor;
    ctx.lineWidth = 2.25;
    ctx.beginPath();
    let theoStarted = false;
    for (const pt of errorCurves.theoretical) {
      const val = pt[metric];
      if (val < minPlotRate * 0.65) {
        if (theoStarted) {
          // Extend smoothly to bottom edge before breaking
          ctx.lineTo(xOf(pt.snrDb), padT + plotH);
          theoStarted = false;
        }
        continue;
      }
      const x = xOf(pt.snrDb);
      const y = yOfRate(val);
      if (!theoStarted) {
        ctx.moveTo(x, y);
        theoStarted = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // 2. Simulated Curve (dashed polyline + circle markers for non-zero points)
    const simPointsVisible = errorCurves.simulated.filter((pt) => pt[metric] >= minPlotRate);
    if (simPointsVisible.length > 0) {
      ctx.save();
      ctx.strokeStyle = simColor;
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      simPointsVisible.forEach((pt, idx) => {
        const x = xOf(pt.snrDb);
        const y = yOfRate(pt[metric]);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();

      for (const pt of simPointsVisible) {
        const x = xOf(pt.snrDb);
        const y = yOfRate(pt[metric]);
        ctx.fillStyle = palette.halo;
        ctx.beginPath();
        ctx.arc(x, y, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = simColor;
        ctx.beginPath();
        ctx.arc(x, y, 2.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Live Theoretical Marker (diamond) at current Channel SNR
    const theoLiveVal = liveTheoRates[metric];
    if (theoLiveVal >= minPlotRate) {
      const ty = yOfRate(theoLiveVal);
      const r = 5.2;
      ctx.fillStyle = palette.halo;
      ctx.beginPath();
      ctx.moveTo(cursorX, ty - r - 1.4);
      ctx.lineTo(cursorX + r + 1.4, ty);
      ctx.lineTo(cursorX, ty + r + 1.4);
      ctx.lineTo(cursorX - r - 1.4, ty);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = theoColor;
      ctx.beginPath();
      ctx.moveTo(cursorX, ty - r);
      ctx.lineTo(cursorX + r, ty);
      ctx.lineTo(cursorX, ty + r);
      ctx.lineTo(cursorX - r, ty);
      ctx.closePath();
      ctx.fill();
    } else {
      // Bottom-axis indicator when theoretical rate drops below 10^-5
      const by = padT + plotH;
      ctx.fillStyle = theoColor;
      ctx.beginPath();
      ctx.moveTo(cursorX, by);
      ctx.lineTo(cursorX - 4.5, by - 7);
      ctx.lineTo(cursorX + 4.5, by - 7);
      ctx.closePath();
      ctx.fill();
    }

    // 4. Live Simulated Marker (ringed dot) synced to current Channel SNR
    const simLiveVal = metric === 'ber' ? liveSimBerCurve : liveSimSerCurve;
    if (simLiveVal >= minPlotRate) {
      const sy = yOfRate(simLiveVal);
      ctx.strokeStyle = palette.halo;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(cursorX, sy, 5.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = simColor;
      ctx.beginPath();
      ctx.arc(cursorX, sy, 4.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isDark ? '#F3F1EA' : '#1A1917';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    } else {
      // Clean bottom-axis arrow indicating 0 simulated errors (<10^-5) at high SNR
      const by = padT + plotH - 1;
      ctx.fillStyle = simColor;
      ctx.beginPath();
      ctx.moveTo(cursorX + (theoLiveVal < minPlotRate ? 10 : 0), by);
      ctx.lineTo(cursorX + (theoLiveVal < minPlotRate ? 5.5 : -4.5), by - 6.5);
      ctx.lineTo(cursorX + (theoLiveVal < minPlotRate ? 14.5 : 4.5), by - 6.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Subtle inline top header annotation (clean, zero watermark)
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = cursorColor;
    ctx.fillText(`SNR = ${markerSnr.toFixed(1)} dB`, padL + 6, padT - 7);

    if (params.phaseOffsetDeg !== 0) {
      ctx.fillStyle = palette.amber;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText(
        `Δφ = ${params.phaseOffsetDeg > 0 ? `+${params.phaseOffsetDeg}` : params.phaseOffsetDeg}° (sim)`,
        padL + 92,
        padT - 7
      );
    }

    // Crisp right-aligned live numeric summary above plot frame
    ctx.textAlign = 'right';
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = palette.inkSecondary;
    ctx.fillText(
      `Theo ${formatErrorRate(theoLiveVal)} · Sim ${formatErrorRate(simLiveVal)}`,
      w - padR,
      padT - 7
    );
  };

  // --------------------------------------------------------------------------
  // Compact KPI Cards
  // --------------------------------------------------------------------------
  const renderChainAndKpis = () => (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
      <div className="bg-white border border-[#E6E4DD] rounded-lg px-2 py-1 min-w-0">
        <div className="text-[9px] font-mono uppercase tracking-wider text-[#75736E] truncate">
          Spectral Efficiency
        </div>
        <div className="flex items-baseline gap-x-1 font-mono tabular-nums whitespace-nowrap">
          <span className="text-[12.5px] font-bold text-[#059669]">
            η = {sim.spectralEfficiency.toFixed(2)}
          </span>
          <span className="text-[10px] font-semibold text-[#585651]">bps/Hz</span>
        </div>
        <div className="text-[9.5px] font-mono text-[#75736E] tabular-nums whitespace-nowrap truncate">
          {params.scheme} · {sim.bitsPerSymbol} b/sym · M={sim.constellationSize}
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-2 py-1 min-w-0">
        <div className="text-[9px] font-mono uppercase tracking-wider text-[#75736E] truncate">
          Channel SNR
        </div>
        <div className="flex items-baseline gap-x-1 font-mono tabular-nums whitespace-nowrap">
          <span
            className={`text-[12.5px] font-bold ${
              params.awgnEbN0Db < 7 ? 'text-[#DC2626]' : 'text-[#1A1917]'
            }`}
          >
            {params.awgnEbN0Db.toFixed(1)}
          </span>
          <span className="text-[10px] font-semibold text-[#585651]">dB</span>
        </div>
        <div className="text-[9.5px] font-mono text-[#75736E] tabular-nums whitespace-nowrap truncate">
          σ_n / σ_s = {noiseAmpRatio.toFixed(3)}
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-2 py-1 min-w-0">
        <div className="text-[9px] font-mono uppercase tracking-wider text-[#75736E] truncate">
          Symbol / Bit Rate
        </div>
        <div className="flex items-baseline gap-x-1 font-mono tabular-nums whitespace-nowrap">
          <span className="text-[12px] font-bold text-[#C85A32]">
            {params.symbolRateHz.toFixed(1)} sym/s
          </span>
          <span className="text-[#A8A69E]" aria-hidden="true">·</span>
          <span className="text-[12px] font-bold text-[#1A1917]">
            {sim.bitRateBps.toFixed(0)} bps
          </span>
        </div>
        <div className="text-[9.5px] font-mono text-[#75736E] tabular-nums whitespace-nowrap truncate">
          B_T {sim.passbandBwHz.toFixed(1)} Hz · f_c {params.carrierFreqHz} Hz
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-2 py-1 min-w-0">
        <div className="text-[9px] font-mono uppercase tracking-wider text-[#75736E] truncate">
          {isBerSerView ? 'BER / SER (Live)' : 'SER / EVM'}
        </div>
        <div className="flex items-baseline gap-x-1 font-mono tabular-nums whitespace-nowrap">
          {isBerSerView ? (
            <>
              <span
                className={`text-[12px] font-bold ${
                  liveSimBerCurve > 0.01 ? 'text-[#D97706]' : 'text-[#2563EB]'
                }`}
              >
                {formatErrorRate(liveSimBerCurve)} BER
              </span>
              <span className="text-[#A8A69E]" aria-hidden="true">·</span>
              <span className="text-[12px] font-bold text-[#1A1917]">
                {formatErrorRate(liveSimSerCurve)} SER
              </span>
            </>
          ) : (
            <>
              <span
                className={`text-[12px] font-bold ${
                  sim.empiricalSerPct > 2 ? 'text-[#D97706]' : 'text-[#0284C7]'
                }`}
              >
                {sim.empiricalSerPct.toFixed(1)}% SER
              </span>
              <span className="text-[#A8A69E]" aria-hidden="true">·</span>
              <span className="text-[12px] font-bold text-[#1A1917]">
                {sim.empiricalEvmPct.toFixed(1)}% EVM
              </span>
            </>
          )}
        </div>
        <div className="text-[9.5px] font-mono text-[#75736E] tabular-nums whitespace-nowrap truncate">
          {isBerSerView
            ? `Theo ${formatErrorRate(liveTheoRates.ber)} · ${formatErrorRate(liveTheoRates.ser)}`
            : `Theo EVM ${sim.theoreticalEvmPct.toFixed(1)}%`}
        </div>
      </div>
    </div>
  );

  // Shared plot legends (concise & watermark-free)
  const constellationLegend = (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="inline-flex items-center gap-1 text-[#1A1917] font-semibold">
        <span className="inline-flex -space-x-0.5" aria-hidden="true">
          <span className="w-2 h-2 rounded-full bg-[#C85A32]" />
          <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
          <span className="w-2 h-2 rounded-full bg-[#059669]" />
        </span>
        <span>Symbol Colors</span>
      </span>
      <span className="text-[#059669] font-semibold">◎ Active</span>
      <span className="text-[#DC2626] font-semibold">⊗ Error</span>
      <span className="text-[#585651]">- - Boundaries</span>
      {showMappingLines && <span className="text-[#585651]">┄ Map Lines</span>}
    </div>
  );

  const berCurveLegend = (
    <div className="flex flex-wrap items-center justify-between w-full gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[#2563EB] font-semibold">— Theoretical BER</span>
        <span className="text-[#C85A32] font-semibold">●- Simulated (AWGN)</span>
      </div>
      <span className="tabular-nums text-[#585651]">
        {params.scheme} · {errorCurves.trialsPerPoint.toLocaleString()} sym/pt
      </span>
    </div>
  );

  const serCurveLegend = (
    <div className="flex flex-wrap items-center justify-between w-full gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[#C85A32] font-semibold">— Theoretical SER</span>
        <span className="text-[#059669] font-semibold">●- Simulated (AWGN)</span>
      </div>
      <span className="tabular-nums text-[#585651]">
        {params.scheme} · 10^(-SNR/20)
      </span>
    </div>
  );

  const iqWavesLegend = (
    <div className="flex flex-wrap items-center justify-between w-full gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[#C85A32] font-semibold">— I(t) In-Phase</span>
        <span className="text-[#2563EB] font-semibold">— Q(t) Quadrature</span>
      </div>
      <span className="tabular-nums text-[#585651]">● Symbol Samples (k·T_s)</span>
    </div>
  );

  const basebandSpecLegend = (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[#2563EB] font-semibold">— |S_BB(f)|</span>
      <span className="text-[#C85A32]">- - ±R_s(1+α)/2</span>
    </div>
  );

  const passbandSpecLegend = (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[#C85A32] font-semibold">— |S(f)| + AWGN</span>
      <span className="text-[#585651]">B_T = R_s(1+α)</span>
    </div>
  );

  const passbandWaveLegend = (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[#C85A32] font-semibold">— s(t) + n(t)</span>
      {params.showPassbandEnvelope && (
        <span className="text-[#059669] font-semibold">- - Envelope ±√(I²+Q²)</span>
      )}
      {(params.awgnEbN0Db < 18 || conversionStage === 4) && (
        <span className="text-[#2563EB]">— Clean Ref</span>
      )}
    </div>
  );

  // --------------------------------------------------------------------------
  // Normal Split-Workspace View (Fits Graph & Results Above the Fold Without Scrolling)
  // --------------------------------------------------------------------------
  const normalWorkbenchContent = (
    <div className="space-y-1.5">
      {renderChainAndKpis()}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="I/Q Lab View Mode"
            className="inline-flex items-center gap-1 p-0.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'constellation_iq'}
              onClick={() => setActiveTab('constellation_iq')}
              className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'constellation_iq'
                  ? 'bg-white text-[#C85A32] shadow-2xs border border-[#E6E4DD]'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Constellation &amp; I/Q
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'spectra_passband'}
              onClick={() => setActiveTab('spectra_passband')}
              className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'spectra_passband'
                  ? 'bg-white text-[#C85A32] shadow-2xs border border-[#E6E4DD]'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Spectra &amp; Passband
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ber_ser'}
              onClick={() => setActiveTab('ber_ser')}
              className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'ber_ser'
                  ? 'bg-white text-[#C85A32] shadow-2xs border border-[#E6E4DD]'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              BER / SER Curves
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleNoiseSweep}
            aria-pressed={isNoiseSweepActive}
            title="Step SNR (dB) down live to watch constellation scatter cross decision boundaries"
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              isNoiseSweepActive
                ? 'bg-[#DC2626] border-[#DC2626] text-white shadow-xs'
                : 'bg-white border-[#E6E4DD] text-[#1A1917] hover:border-[#C85A32]/50 hover:text-[#C85A32]'
            }`}
          >
            <TrendingDown className="w-3.5 h-3.5" />
            <span>{isNoiseSweepActive ? 'Stop Sweep' : 'Noise Sweep'}</span>
          </button>
        </div>

        {activeTab === 'spectra_passband' && (
          <div className="inline-flex items-center gap-1 p-0.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded-md text-[11px] font-mono">
            <span className="px-1.5 text-[#75736E]">Scale:</span>
            <button
              type="button"
              onClick={() => setSpectrumScale('db')}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors whitespace-nowrap ${
                spectrumScale === 'db'
                  ? 'bg-[#1A1917] text-white font-semibold'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              dB (−50..0)
            </button>
            <button
              type="button"
              onClick={() => setSpectrumScale('linear')}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors whitespace-nowrap ${
                spectrumScale === 'linear'
                  ? 'bg-[#1A1917] text-white font-semibold'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Linear
            </button>
          </div>
        )}
      </div>

      {activeTab === 'constellation_iq' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-5 min-w-0">
            <IQCanvasCard
              title="2D I/Q Constellation"
              rightMeta={params.phaseOffsetDeg !== 0 ? `Δφ=${params.phaseOffsetDeg}°` : undefined}
              isHighlighted={conversionStage === 2}
              highlightTag={conversionStage === 2 ? 'Stage 2 · Mapped (I,Q)' : undefined}
              heightClass={
                isControlsCollapsed
                  ? 'h-[350px] sm:h-[400px]'
                  : 'h-[296px] sm:h-[330px]'
              }
              ariaLabel="2D I/Q Constellation scatter diagram with decision boundaries"
              deps={[
                sim,
                params.scheme,
                params.showDecisionBoundaries,
                showMappingLines,
                params.phaseOffsetDeg,
                isControlsCollapsed,
                safeGroupIdx,
                conversionStage,
              ]}
              isGridVisible={isGridVisible}
              onExpandPlot={() => handleOpenPlotFullscreen('constellation')}
              onRenderCanvas={renderConstellationCanvas}
              footerLegend={constellationLegend}
            />
          </div>

          <div className="lg:col-span-7 min-w-0">
            <IQCanvasCard
              title="Baseband I(t) & Q(t)"
              subtitle={pulseLabel}
              isHighlighted={conversionStage === 3}
              highlightTag={conversionStage === 3 ? 'Stage 3 · Pulse Shaped' : undefined}
              heightClass={
                isControlsCollapsed
                  ? 'h-[350px] sm:h-[400px]'
                  : 'h-[296px] sm:h-[330px]'
              }
              ariaLabel="Baseband in-phase I(t) and quadrature Q(t) waveforms"
              deps={[
                sim,
                params.symbolRateHz,
                animTimeSec,
                isControlsCollapsed,
                safeGroupIdx,
                conversionStage,
              ]}
              isGridVisible={isGridVisible}
              onExpandPlot={() => handleOpenPlotFullscreen('iq_waves')}
              onRenderCanvas={renderIQWaveformsCanvas}
              footerLegend={iqWavesLegend}
            />
          </div>
        </div>
      ) : activeTab === 'ber_ser' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <IQCanvasCard
            title="BER vs. SNR (dB)"
            subtitle="Bit Error Rate"
            heightClass={
              isControlsCollapsed
                ? 'h-[350px] sm:h-[400px]'
                : 'h-[296px] sm:h-[330px]'
            }
            ariaLabel="Bit Error Rate versus Channel SNR semi-log plot comparing theoretical and simulated AWGN curves"
            deps={[
              errorCurves,
              params.awgnEbN0Db,
              params.phaseOffsetDeg,
              liveTheoRates,
              liveSimBerCurve,
              isControlsCollapsed,
            ]}
            isGridVisible={isGridVisible}
            onExpandPlot={() => handleOpenPlotFullscreen('ber_curve')}
            onRenderCanvas={(ctx, w, h, palette, isDark) =>
              renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ber')
            }
            footerLegend={berCurveLegend}
          />

          <IQCanvasCard
            title="SER vs. SNR (dB)"
            subtitle="Symbol Error Rate"
            heightClass={
              isControlsCollapsed
                ? 'h-[350px] sm:h-[400px]'
                : 'h-[296px] sm:h-[330px]'
            }
            ariaLabel="Symbol Error Rate versus Channel SNR semi-log plot comparing theoretical and simulated AWGN curves"
            deps={[
              errorCurves,
              params.awgnEbN0Db,
              params.phaseOffsetDeg,
              liveTheoRates,
              liveSimSerCurve,
              isControlsCollapsed,
            ]}
            isGridVisible={isGridVisible}
            onExpandPlot={() => handleOpenPlotFullscreen('ser_curve')}
            onRenderCanvas={(ctx, w, h, palette, isDark) =>
              renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ser')
            }
            footerLegend={serCurveLegend}
          />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <IQCanvasCard
              title="Baseband Spectrum |S_BB(f)|"
              subtitle={pulseLabel}
              heightClass={isControlsCollapsed ? 'h-48 sm:h-52' : 'h-40 sm:h-44'}
              ariaLabel="Two-sided baseband signal magnitude spectrum"
              deps={[sim, spectrumScale, isControlsCollapsed]}
              isGridVisible={isGridVisible}
              onExpandPlot={() => handleOpenPlotFullscreen('baseband_spec')}
              onRenderCanvas={renderBasebandSpectrumCanvas}
              footerLegend={basebandSpecLegend}
            />

            <IQCanvasCard
              title="Passband Spectrum |S(f)|"
              subtitle="Upconverted Carrier Band"
              isHighlighted={conversionStage === 5}
              highlightTag={conversionStage === 5 ? 'Stage 5 · @ f_c' : undefined}
              heightClass={isControlsCollapsed ? 'h-48 sm:h-52' : 'h-40 sm:h-44'}
              ariaLabel="Upconverted passband signal magnitude spectrum"
              deps={[sim, spectrumScale, params.carrierFreqHz, isControlsCollapsed, conversionStage]}
              isGridVisible={isGridVisible}
              onExpandPlot={() => handleOpenPlotFullscreen('passband_spec')}
              onRenderCanvas={renderPassbandSpectrumCanvas}
              footerLegend={passbandSpecLegend}
            />
          </div>

          <IQCanvasCard
            title="Passband Signal s(t) + AWGN"
            subtitle="Re{[I(t) + jQ(t)]e^(j2πfct)} + n(t)"
            isHighlighted={conversionStage === 4 || conversionStage === 5}
            highlightTag={
              conversionStage === 4
                ? 'Stage 4 · + AWGN'
                : conversionStage === 5
                ? 'Stage 5 · Passband s(t)'
                : undefined
            }
            heightClass={isControlsCollapsed ? 'h-48 sm:h-52' : 'h-40 sm:h-44'}
            ariaLabel="Upconverted passband signal waveform with AWGN"
            deps={[
              sim,
              params.showPassbandEnvelope,
              params.awgnEbN0Db,
              animTimeSec,
              isControlsCollapsed,
              conversionStage,
            ]}
            isGridVisible={isGridVisible}
            onExpandPlot={() => handleOpenPlotFullscreen('passband_wave')}
            onRenderCanvas={renderPassbandWaveformCanvas}
            footerLegend={passbandWaveLegend}
          />
        </div>
      )}
    </div>
  );

  // --------------------------------------------------------------------------
  // Full-Screen Mode: Unobstructed Plots & Legends + Top-Bar Controls Toggle
  // --------------------------------------------------------------------------
  const floatingPanelStyle: React.CSSProperties | undefined =
    fsPanelPos !== null
      ? {
          left: `${fsPanelPos.x}px`,
          top: `${fsPanelPos.y}px`,
          margin: 0,
        }
      : undefined;

  const fullscreenControlsPanel = isFsControlsOpen ? (
    <div
      ref={fsPanelRef}
      style={floatingPanelStyle}
      onPointerDown={handlePanelPointerDown}
      onPointerMove={handlePanelPointerMove}
      onPointerUp={handlePanelPointerUp}
      onPointerCancel={handlePanelPointerUp}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`${
        fsPanelPos !== null
          ? `fixed z-60 ${isControlsCollapsed ? 'w-auto max-w-[92vw]' : 'w-[min(94vw,700px)]'} shadow-xl`
          : 'w-full shrink-0 shadow-xs'
      } bg-white/95 backdrop-blur-md border border-[#E6E4DD] rounded-lg px-3 py-1.5 transition-shadow ${
        isDraggingPanel ? 'ring-2 ring-[#C85A32]/50 shadow-2xl select-none cursor-grabbing' : ''
      }`}
    >
      <div className="space-y-1.5">
        {/* Drag Handle Header */}
        <div
          data-drag-handle="true"
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            handleSnapPanel(e);
          }}
          title="Drag to move anywhere (double-click to dock back)"
          className={`touch-none select-none flex items-center justify-between gap-3 ${
            isDraggingPanel ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#1A1917] whitespace-nowrap min-w-0">
            <GripVertical className="w-3.5 h-3.5 text-[#8A8882] shrink-0" />
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32] shrink-0" />
            <span>Lab Controls</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {fsPanelPos !== null && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={handleSnapPanel}
                title="Dock controls back to top"
                className="px-1.5 py-0.5 rounded bg-[#FAF9F6] border border-[#E6E4DD] text-[#585651] hover:text-[#C85A32] cursor-pointer flex items-center gap-0.5 text-[10px] font-mono font-semibold"
              >
                <CornerDownLeft className="w-2.5 h-2.5" />
                <span>Dock</span>
              </button>
            )}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setIsControlsCollapsed((v) => !v)}
              aria-expanded={!isControlsCollapsed}
              className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono font-semibold text-[#1A1917] flex items-center gap-1 cursor-pointer"
            >
              {isControlsCollapsed ? (
                <>
                  <ChevronDown className="w-3 h-3 text-[#C85A32]" />
                  <span>Expand</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3 h-3 text-[#C85A32]" />
                  <span>Collapse</span>
                </>
              )}
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setIsFsControlsOpen(false)}
              aria-label="Close controls"
              title="Close controls (expand graphs)"
              className="p-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[#585651] hover:text-[#1A1917] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>

        {!isControlsCollapsed && (
          <div className="pt-1.5 border-t border-[#E6E4DD] space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['BPSK', 'QPSK', '8-PSK', '16-QAM'] as ConstellationScheme[]).map((scheme) => (
                  <button
                    key={scheme}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, scheme }))}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors whitespace-nowrap ${
                      params.scheme === scheme
                        ? 'bg-[#C85A32] text-white font-bold'
                        : 'bg-[#FAF9F6] border border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                    }`}
                  >
                    {scheme}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                {!isFsBerSerView &&
                  (['rc', 'rrc', 'rect'] as IQPulseShape[]).map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, pulseShape: shape }))}
                      className={`px-2 py-0.5 rounded border cursor-pointer uppercase whitespace-nowrap ${
                        params.pulseShape === shape
                          ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                          : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                      }`}
                    >
                      {shape}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={
                    isFsBerSerView
                      ? () => setParams((p) => ({ ...p, streamSeed: p.streamSeed + 1 }))
                      : handleRandomizeBits
                  }
                  className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#C85A32] hover:bg-white font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>{isFsBerSerView ? 'Resample' : 'New Bits'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
                {isFsSpectrumView && (
                  <button
                    type="button"
                    onClick={() => setSpectrumScale((s) => (s === 'db' ? 'linear' : 'db'))}
                    className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#1A1917] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Scale: {spectrumScale === 'db' ? 'dB' : 'Lin'}
                  </button>
                )}
              </div>
            </div>

            <div className={`grid grid-cols-2 ${fsSliderGridCols} gap-2.5 text-[11px] font-mono`}>
              {!isFsBerSerView && showRollOffControl && (
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#585651]">Roll-Off (α)</span>
                    <span className="font-bold text-[#C85A32] tabular-nums">
                      {params.rollOffAlpha.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={params.rollOffAlpha}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))
                    }
                    aria-label="Roll-Off Alpha"
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                </div>
              )}

              {!isFsBerSerView && (
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#585651]">Carrier (f_c)</span>
                    <span className="font-bold text-[#1A1917] tabular-nums">
                      {params.carrierFreqHz} Hz
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={48}
                    step={1}
                    value={params.carrierFreqHz}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, carrierFreqHz: parseInt(e.target.value, 10) }))
                    }
                    aria-label="Carrier Frequency"
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between mb-0.5">
                  <span className="text-[#585651]">SNR (dB)</span>
                  <span
                    className={`font-bold tabular-nums ${
                      params.awgnEbN0Db < 7 ? 'text-[#DC2626]' : 'text-[#059669]'
                    }`}
                  >
                    {params.awgnEbN0Db.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={30}
                  step={0.1}
                  value={params.awgnEbN0Db}
                  onChange={(e) => {
                    setIsNoiseSweepActive(false);
                    setParams((p) => ({ ...p, awgnEbN0Db: parseFloat(e.target.value) }));
                  }}
                  aria-label="Channel SNR in dB"
                  className="w-full accent-[#059669] cursor-pointer"
                />
              </div>

              {!isFsBerSerView && (
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#585651]">Sym Rate</span>
                    <span className="font-bold text-[#0284C7] tabular-nums">
                      {params.symbolRateHz.toFixed(1)}/s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={0.5}
                    value={params.symbolRateHz}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, symbolRateHz: parseFloat(e.target.value) }))
                    }
                    aria-label="Symbol Rate"
                    className="w-full accent-[#0284C7] cursor-pointer"
                  />
                </div>
              )}

              {(isFsConstellationView || isFsBerSerView) && (
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#585651]">Phase (Δφ)</span>
                    <span className="font-bold text-[#D97706] tabular-nums">
                      {params.phaseOffsetDeg > 0 ? `+${params.phaseOffsetDeg}` : params.phaseOffsetDeg}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={params.phaseOffsetDeg}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, phaseOffsetDeg: parseInt(e.target.value, 10) }))
                    }
                    aria-label="Carrier Phase Offset"
                    className="w-full accent-[#D97706] cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  ) : null;

  const fullscreenWorkbenchContent = (
    <div className="h-full min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Always-Visible Top Strip: View Switcher + Euler Equation + Single Concise Live Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Fullscreen View Switcher"
            className="inline-flex items-center gap-1 p-0.5 bg-white border border-[#E6E4DD] rounded-lg shadow-2xs"
          >
            <button
              type="button"
              onClick={() => {
                setFocusedPlot('all');
                setActiveTab('constellation_iq');
              }}
              className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                focusedPlot === 'all' && activeTab === 'constellation_iq'
                  ? 'bg-[#C85A32] text-white'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Constellation &amp; I/Q
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusedPlot('all');
                setActiveTab('spectra_passband');
              }}
              className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                focusedPlot === 'all' && activeTab === 'spectra_passband'
                  ? 'bg-[#C85A32] text-white'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Spectra &amp; Passband
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusedPlot('all');
                setActiveTab('ber_ser');
              }}
              className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                focusedPlot === 'all' && activeTab === 'ber_ser'
                  ? 'bg-[#C85A32] text-white'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              BER / SER Curves
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleNoiseSweep}
            aria-pressed={isNoiseSweepActive}
            title="Step SNR (dB) down live to stress decision boundaries"
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer shadow-2xs whitespace-nowrap ${
              isNoiseSweepActive
                ? 'bg-[#DC2626] border-[#DC2626] text-white'
                : 'bg-white border-[#E6E4DD] text-[#1A1917] hover:border-[#C85A32]/50 hover:text-[#C85A32]'
            }`}
          >
            <TrendingDown className="w-3.5 h-3.5" />
            <span>{isNoiseSweepActive ? 'Stop Sweep' : 'Noise Sweep'}</span>
          </button>

          {focusedPlot !== 'all' && (
            <button
              type="button"
              onClick={() => setFocusedPlot('all')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#E6E4DD] text-xs font-mono font-semibold text-[#1A1917] hover:border-[#C85A32]/50 cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Split View</span>
            </button>
          )}
        </div>

        {/* Single Source of Truth Live Results Readout + Brief Euler Equation */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1 rounded-lg bg-white border border-[#E6E4DD] text-[11px] font-mono text-[#1A1917] shadow-2xs tabular-nums">
          <span className="hidden 2xl:inline-flex items-center pr-2.5 border-r border-[#E6E4DD] text-[11.5px]">
            <MathView math="s(t) = \operatorname{Re}\{[I(t)+jQ(t)]e^{j2\pi f_c t}\}" />
          </span>
          <strong className="text-[#C85A32]">{params.scheme}</strong>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">SNR </span>
            <strong className={params.awgnEbN0Db < 7 ? 'text-[#DC2626]' : 'text-[#059669]'}>
              {params.awgnEbN0Db.toFixed(1)} dB
            </strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">EVM </span>
            <strong className="text-[#0284C7]">{sim.empiricalEvmPct.toFixed(1)}%</strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">BER </span>
            <strong className="text-[#2563EB]">
              {isFsBerSerView
                ? formatErrorRate(liveSimBerCurve)
                : `${sim.empiricalBerPct.toFixed(1)}%`}
            </strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">SER </span>
            <strong className={sim.empiricalSerPct > 2 ? 'text-[#D97706]' : 'text-[#1A1917]'}>
              {isFsBerSerView
                ? formatErrorRate(liveSimSerCurve)
                : `${sim.empiricalSerPct.toFixed(1)}%`}
            </strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">η </span>
            <strong className="text-[#059669]">{sim.spectralEfficiency.toFixed(2)} bps/Hz</strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">f_c </span>
            <strong>{params.carrierFreqHz} Hz</strong>
          </span>
          <span className="text-[#D4D1C8]" aria-hidden="true">·</span>
          <span>
            <span className="text-[#75736E]">R_s </span>
            <strong>{params.symbolRateHz.toFixed(1)} sym/s</strong>
          </span>
        </div>
      </div>

      {/* Controls panel (docked above plot stage by default so collapsing/closing immediately expands plots; drags freely into floating mode) */}
      {fullscreenControlsPanel}

      {/* Fullscreen Plot Stage (flex-1 dynamically expands into freed height when controls collapse or close) */}
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {focusedPlot === 'constellation' ? (
          <IQCanvasCard
            title="2D I/Q Constellation"
            rightMeta={params.phaseOffsetDeg !== 0 ? `Δφ=${params.phaseOffsetDeg}°` : undefined}
            fillHeight={true}
            ariaLabel="Fullscreen 2D I/Q Constellation scatter diagram"
            deps={[sim, params.scheme, params.showDecisionBoundaries, showMappingLines, params.phaseOffsetDeg, isFsControlsOpen, isControlsCollapsed, safeGroupIdx, conversionStage]}
            isGridVisible={isGridVisible}
            onRenderCanvas={renderConstellationCanvas}
            footerLegend={constellationLegend}
          />
        ) : focusedPlot === 'iq_waves' ? (
          <IQCanvasCard
            title="Baseband I(t) & Q(t)"
            subtitle={pulseLabel}
            fillHeight={true}
            ariaLabel="Fullscreen Baseband I(t) and Q(t) waveforms"
            deps={[sim, params.symbolRateHz, animTimeSec, isFsControlsOpen, isControlsCollapsed, safeGroupIdx, conversionStage]}
            isGridVisible={isGridVisible}
            onRenderCanvas={renderIQWaveformsCanvas}
            footerLegend={iqWavesLegend}
          />
        ) : focusedPlot === 'baseband_spec' ? (
          <IQCanvasCard
            title="Baseband Spectrum |S_BB(f)|"
            subtitle={pulseLabel}
            fillHeight={true}
            ariaLabel="Fullscreen Baseband spectrum"
            deps={[sim, spectrumScale, isFsControlsOpen, isControlsCollapsed]}
            isGridVisible={isGridVisible}
            onRenderCanvas={renderBasebandSpectrumCanvas}
            footerLegend={basebandSpecLegend}
          />
        ) : focusedPlot === 'passband_spec' ? (
          <IQCanvasCard
            title="Passband Spectrum |S(f)|"
            subtitle="Upconverted Carrier Band"
            fillHeight={true}
            ariaLabel="Fullscreen Passband spectrum"
            deps={[sim, spectrumScale, params.carrierFreqHz, isFsControlsOpen, isControlsCollapsed, conversionStage]}
            isGridVisible={isGridVisible}
            onRenderCanvas={renderPassbandSpectrumCanvas}
            footerLegend={passbandSpecLegend}
          />
        ) : focusedPlot === 'passband_wave' ? (
          <IQCanvasCard
            title="Passband Signal s(t) + AWGN"
            subtitle="Re{[I(t) + jQ(t)]e^(j2πfct)} + n(t)"
            fillHeight={true}
            ariaLabel="Fullscreen Upconverted passband signal waveform"
            deps={[sim, params.showPassbandEnvelope, params.awgnEbN0Db, animTimeSec, isFsControlsOpen, isControlsCollapsed, conversionStage]}
            isGridVisible={isGridVisible}
            onRenderCanvas={renderPassbandWaveformCanvas}
            footerLegend={passbandWaveLegend}
          />
        ) : focusedPlot === 'ber_curve' ? (
          <IQCanvasCard
            title="BER vs. SNR (dB)"
            subtitle="Bit Error Rate"
            fillHeight={true}
            ariaLabel="Fullscreen BER versus SNR semi-log plot"
            deps={[errorCurves, params.awgnEbN0Db, params.phaseOffsetDeg, liveTheoRates, liveSimBerCurve, isFsControlsOpen, isControlsCollapsed]}
            isGridVisible={isGridVisible}
            onRenderCanvas={(ctx, w, h, palette, isDark) =>
              renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ber')
            }
            footerLegend={berCurveLegend}
          />
        ) : focusedPlot === 'ser_curve' ? (
          <IQCanvasCard
            title="SER vs. SNR (dB)"
            subtitle="Symbol Error Rate"
            fillHeight={true}
            ariaLabel="Fullscreen SER versus SNR semi-log plot"
            deps={[errorCurves, params.awgnEbN0Db, params.phaseOffsetDeg, liveTheoRates, liveSimSerCurve, isFsControlsOpen, isControlsCollapsed]}
            isGridVisible={isGridVisible}
            onRenderCanvas={(ctx, w, h, palette, isDark) =>
              renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ser')
            }
            footerLegend={serCurveLegend}
          />
        ) : activeTab === 'constellation_iq' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0">
            <div className="lg:col-span-5 min-w-0 min-h-0 h-full">
              <IQCanvasCard
                title="2D I/Q Constellation"
                rightMeta={params.phaseOffsetDeg !== 0 ? `Δφ=${params.phaseOffsetDeg}°` : undefined}
                fillHeight={true}
                ariaLabel="Fullscreen 2D I/Q Constellation scatter diagram"
                deps={[sim, params.scheme, params.showDecisionBoundaries, showMappingLines, params.phaseOffsetDeg, isFsControlsOpen, isControlsCollapsed, safeGroupIdx, conversionStage]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('constellation')}
                onRenderCanvas={renderConstellationCanvas}
                footerLegend={constellationLegend}
              />
            </div>
            <div className="lg:col-span-7 min-w-0 min-h-0 h-full">
              <IQCanvasCard
                title="Baseband I(t) & Q(t)"
                subtitle={pulseLabel}
                fillHeight={true}
                ariaLabel="Fullscreen Baseband I(t) and Q(t) waveforms"
                deps={[sim, params.symbolRateHz, animTimeSec, isFsControlsOpen, isControlsCollapsed, safeGroupIdx, conversionStage]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('iq_waves')}
                onRenderCanvas={renderIQWaveformsCanvas}
                footerLegend={iqWavesLegend}
              />
            </div>
          </div>
        ) : activeTab === 'ber_ser' ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 flex-1 min-h-0">
            <div className="min-w-0 min-h-0 h-full">
              <IQCanvasCard
                title="BER vs. SNR (dB)"
                subtitle="Bit Error Rate"
                fillHeight={true}
                ariaLabel="Fullscreen BER versus SNR semi-log plot"
                deps={[errorCurves, params.awgnEbN0Db, params.phaseOffsetDeg, liveTheoRates, liveSimBerCurve, isFsControlsOpen, isControlsCollapsed]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('ber_curve')}
                onRenderCanvas={(ctx, w, h, palette, isDark) =>
                  renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ber')
                }
                footerLegend={berCurveLegend}
              />
            </div>
            <div className="min-w-0 min-h-0 h-full">
              <IQCanvasCard
                title="SER vs. SNR (dB)"
                subtitle="Symbol Error Rate"
                fillHeight={true}
                ariaLabel="Fullscreen SER versus SNR semi-log plot"
                deps={[errorCurves, params.awgnEbN0Db, params.phaseOffsetDeg, liveTheoRates, liveSimSerCurve, isFsControlsOpen, isControlsCollapsed]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('ser_curve')}
                onRenderCanvas={(ctx, w, h, palette, isDark) =>
                  renderErrorRateCanvas(ctx, w, h, palette, isDark, 'ser')
                }
                footerLegend={serCurveLegend}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-rows-2 gap-2.5 flex-1 min-h-0">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-h-0">
              <IQCanvasCard
                title="Baseband Spectrum |S_BB(f)|"
                subtitle={pulseLabel}
                fillHeight={true}
                ariaLabel="Fullscreen Baseband spectrum"
                deps={[sim, spectrumScale, isFsControlsOpen, isControlsCollapsed]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('baseband_spec')}
                onRenderCanvas={renderBasebandSpectrumCanvas}
                footerLegend={basebandSpecLegend}
              />
              <IQCanvasCard
                title="Passband Spectrum |S(f)|"
                subtitle="Upconverted Carrier Band"
                fillHeight={true}
                ariaLabel="Fullscreen Passband spectrum"
                deps={[sim, spectrumScale, params.carrierFreqHz, isFsControlsOpen, isControlsCollapsed, conversionStage]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('passband_spec')}
                onRenderCanvas={renderPassbandSpectrumCanvas}
                footerLegend={passbandSpecLegend}
              />
            </div>
            <div className="min-h-0">
              <IQCanvasCard
                title="Passband Signal s(t) + AWGN"
                subtitle="Re{[I(t) + jQ(t)]e^(j2πfct)} + n(t)"
                fillHeight={true}
                ariaLabel="Fullscreen Passband s(t) waveform"
                deps={[sim, params.showPassbandEnvelope, params.awgnEbN0Db, animTimeSec, isFsControlsOpen, isControlsCollapsed, conversionStage]}
                isGridVisible={isGridVisible}
                onExpandPlot={() => setFocusedPlot('passband_wave')}
                onRenderCanvas={renderPassbandWaveformCanvas}
                footerLegend={passbandWaveLegend}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const statusToneClasses =
    isHighAwgn || hasPhaseImpairment ? 'text-[#D97706]' : 'text-[#059669]';
  const statusLabel = isHighAwgn
    ? 'High AWGN Dispersion'
    : hasPhaseImpairment
    ? `Phase Offset (Δφ=${params.phaseOffsetDeg > 0 ? `+${params.phaseOffsetDeg}` : params.phaseOffsetDeg}°)`
    : 'Nominal';

  // Single compact transport/workspace bar + equation strip
  const unifiedTransportBar = (
    <div
      className="bg-white rounded-lg border border-[#E6E4DD] px-2 py-1 shadow-xs flex flex-wrap items-center justify-between gap-1.5"
      role="toolbar"
      aria-label="Simulation playback, equation, and view controls"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {isControlsCollapsed && (
          <button
            type="button"
            onClick={() => setIsControlsCollapsed(false)}
            aria-expanded={false}
            aria-label="Expand Lab 3.5 Controls"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[11px] font-mono font-semibold text-[#1A1917] cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3 h-3 text-[#C85A32]" />
            <span>Expand</span>
            <ChevronDown className="w-3 h-3 text-[#C85A32]" />
          </button>
        )}

        <div className="inline-flex items-center rounded border border-[#E6E4DD] bg-[#FAF9F6] p-0.5">
          <button
            type="button"
            onClick={() => setPlaybackState('playing')}
            aria-pressed={playbackState === 'playing'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              playbackState === 'playing'
                ? 'bg-[#C85A32] text-white'
                : 'text-[#1A1917] hover:bg-white'
            }`}
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{playbackState === 'paused' ? 'Resume' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={() => setPlaybackState('paused')}
            aria-pressed={playbackState === 'paused'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              playbackState === 'paused'
                ? 'bg-[#1A1917] text-white'
                : 'text-[#1A1917] hover:bg-white'
            }`}
          >
            <Pause className="w-3 h-3 fill-current" />
            <span>Pause</span>
          </button>
          <button
            type="button"
            onClick={handleResetPlayback}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold text-[#585651] hover:text-[#1A1917] hover:bg-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="inline-flex items-center gap-0.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded p-0.5">
          <span className="text-[9.5px] font-mono text-[#75736E] px-1 uppercase font-semibold">
            Speed
          </span>
          {['0.25×', '0.5×', '1×', '2×', '4×'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              aria-pressed={speed === s}
              className={`px-1.5 py-0.5 text-[10.5px] font-mono rounded transition-colors cursor-pointer ${
                speed === s
                  ? 'bg-[#1A1917] text-white font-semibold'
                  : 'text-[#65635E] hover:text-[#1A1917] hover:bg-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="px-2 py-0.5 rounded bg-[#FAF9F6] border border-[#E6E4DD] text-[10.5px] text-[#1A1917] max-w-full overflow-x-auto">
          <MathView math="s(t) = I(t)\cos(2\pi f_c t) - Q(t)\sin(2\pi f_c t)" />
        </div>

        <button
          type="button"
          onClick={() => setIsGridVisible((v) => !v)}
          aria-pressed={isGridVisible}
          aria-label={isGridVisible ? 'Hide background grid' : 'Show background grid'}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
            isGridVisible
              ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-semibold'
              : 'bg-white border-[#E6E4DD] text-[#65635E] hover:text-[#1A1917]'
          }`}
        >
          <Grid className="w-3 h-3" />
          <span className="hidden sm:inline">Grid</span>
        </button>

        <button
          type="button"
          onClick={() => handleToggleFullscreen(!isFullscreen)}
          aria-label="Expand visualization to fullscreen"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border bg-white border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#FAF9F6] transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
          <span className="hidden sm:inline">Fullscreen</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-1.5">
      {/* Compact Breadcrumb + Header Bar (zero boxed end text below workspace) */}
      <div>
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-[11px] font-mono text-[#75736E] mb-0.5 flex-wrap"
        >
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1 hover:text-[#1A1917] transition-colors cursor-pointer"
          >
            <Home className="w-3 h-3" />
            <span>Signal Lab</span>
          </button>
          <ChevronRight className="w-3 h-3 text-[#A8A69E]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onNavigateModule(DIGITAL_MODULES[0].path)}
            className="hover:text-[#1A1917] transition-colors cursor-pointer"
          >
            Module 3 · Digital Modulation
          </button>
          <ChevronRight className="w-3 h-3 text-[#A8A69E]" aria-hidden="true" />
          <span className="text-[#1A1917] font-semibold">
            {subTopic.moduleNumber} {subTopic.shortName}
          </span>
        </nav>

        <div className="pb-1.5 border-b border-[#E6E4DD] flex flex-col md:flex-row md:items-center justify-between gap-1.5">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] px-2 py-0.5 rounded border border-[#C85A32]/25">
                MODULE {subTopic.moduleNumber}
              </span>
              <span className="text-xs text-[#75736E] font-medium font-mono">{subTopic.tag}</span>
              <span className="text-xs text-[#A8A69E]" aria-hidden="true">·</span>
              <span className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${statusToneClasses}`}>
                {isHighAwgn || hasPhaseImpairment ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{statusLabel}</span>
              </span>
            </div>

            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1A1917]">
              {subTopic.name}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {prevDigital ? (
              <button
                type="button"
                onClick={() => onNavigateModule(prevDigital.path)}
                className="px-2.5 py-1 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                title={`Previous: ${prevDigital.name}`}
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Prev: {prevDigital.moduleNumber}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateModule(lastAmModule.path)}
                className="px-2.5 py-1 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Prev: {lastAmModule.moduleNumber} {lastAmModule.shortName}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigateModule(nextDigital.path)}
              className="px-2.5 py-1 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
              title={`Next: ${nextDigital.name}`}
            >
              <span>Next: {nextDigital.moduleNumber}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Split-Workspace Layout: Collapsing controls dynamically expands graph container to full width & taller view */}
      {isControlsCollapsed ? (
        <div className="w-full min-w-0 space-y-1.5">
          {unifiedTransportBar}
          {normalWorkbenchContent}
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-3 items-start">
          <aside className="w-full lg:w-[288px] xl:w-[304px] shrink-0 lg:sticky lg:top-3">
            <div className="bg-white rounded-lg border border-[#E6E4DD] p-2.5 shadow-xs space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-[#E6E4DD]">
                <span className="text-xs font-mono uppercase tracking-wider text-[#1A1917] font-bold flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
                  <span>Lab {subTopic.moduleNumber} Controls</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsControlsCollapsed(true)}
                    aria-expanded={true}
                    aria-label="Collapse controls and expand graph"
                    title="Collapse controls and expand graph"
                    className="px-1.5 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10px] font-mono font-semibold text-[#585651] hover:text-[#1A1917] flex items-center gap-0.5 cursor-pointer"
                  >
                    <ChevronUp className="w-3 h-3 text-[#C85A32]" />
                    <span>Collapse</span>
                  </button>
                </div>
              </div>

              {controlSidebar}
            </div>
          </aside>

          <div className="flex-1 w-full min-w-0 space-y-1.5">
            {unifiedTransportBar}
            {normalWorkbenchContent}
          </div>
        </div>
      )}

      {/* Fullscreen Visualization Modal */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col p-3 sm:p-4 overflow-hidden">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] shrink-0 whitespace-nowrap overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono font-bold text-[#C85A32]">
                MODULE {subTopic.moduleNumber}
              </span>
              <span className="text-sm font-bold text-[#1A1917]">{subTopic.name}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={
                  playbackState === 'playing'
                    ? () => setPlaybackState('paused')
                    : () => setPlaybackState('playing')
                }
                className="px-2.5 py-1 bg-white border border-[#E6E4DD] rounded text-xs font-semibold text-[#1A1917] hover:bg-[#FAF9F6] flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                {playbackState === 'playing' ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{playbackState === 'playing' ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsGridVisible((v) => !v)}
                className={`px-2 py-1 rounded text-xs font-medium border flex items-center gap-1 cursor-pointer shadow-2xs transition-colors ${
                  isGridVisible
                    ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-semibold'
                    : 'bg-white border-[#E6E4DD] text-[#65635E] hover:text-[#1A1917]'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isFsControlsOpen) {
                    setIsFsControlsOpen(false);
                  } else {
                    setIsControlsCollapsed(false);
                    setIsFsControlsOpen(true);
                  }
                }}
                aria-expanded={isFsControlsOpen}
                className={`px-2.5 py-1 rounded text-xs font-semibold border flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors ${
                  isFsControlsOpen
                    ? 'bg-[#C85A32] border-[#C85A32] text-white'
                    : 'bg-white border-[#E6E4DD] text-[#1A1917] hover:border-[#C85A32]/50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Controls</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleFullscreen(false)}
                className="px-2.5 py-1 bg-[#1A1917] text-white rounded text-xs font-semibold hover:bg-[#2C2A26] flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 mt-2 overflow-hidden">
            {fullscreenWorkbenchContent}
          </div>
        </div>
      )}
    </div>
  );
};

export default Module3_5_IQConstellation;
