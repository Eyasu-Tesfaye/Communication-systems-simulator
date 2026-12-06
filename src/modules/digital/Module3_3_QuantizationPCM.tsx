import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  Grid,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell } from './DigitalLabShell';
import {
  DigitalLabProps,
  QuantizationPcmParams,
  DEFAULT_QUANTIZATION_PCM_PARAMS,
  QuantizerLaw,
  QuantizerTreadMode,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';
import { DraggableFullscreenControls } from '../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';

const WINDOW_DURATION_SEC = 1.0;

// ============================================================================
// Pure Mathematical Quantizer & Companding Engine
// ============================================================================

interface QuantizeSampleResult {
  xClipped: number;
  xQuantized: number;
  error: number;
  codeIndex: number;
  codeword: string;
  isOverloaded: boolean;
}

interface QuantizerBin {
  codeIndex: number;
  codeword: string;
  xLow: number;
  xHigh: number;
  xRec: number;
  stepWidth: number;
}

function compressNormalized(u: number, law: QuantizerLaw, compandingParam: number): number {
  const clamped = Math.max(-1, Math.min(1, u));
  const absU = Math.abs(clamped);
  const sign = clamped < 0 ? -1 : clamped > 0 ? 1 : 0;

  if (law === 'mu-law') {
    const mu = Math.max(1e-4, compandingParam);
    return sign * (Math.log(1 + mu * absU) / Math.log(1 + mu));
  }
  if (law === 'a-law') {
    const A = Math.max(1.0, compandingParam);
    if (A <= 1.0001) return clamped;
    const denom = 1 + Math.log(A);
    return sign * (absU < 1 / A ? (A * absU) / denom : (1 + Math.log(A * absU)) / denom);
  }
  return clamped;
}

function expandNormalized(y: number, law: QuantizerLaw, compandingParam: number): number {
  const clamped = Math.max(-1, Math.min(1, y));
  const absY = Math.abs(clamped);
  const sign = clamped < 0 ? -1 : clamped > 0 ? 1 : 0;

  if (law === 'mu-law') {
    const mu = Math.max(1e-4, compandingParam);
    return sign * ((Math.pow(1 + mu, absY) - 1) / mu);
  }
  if (law === 'a-law') {
    const A = Math.max(1.0, compandingParam);
    if (A <= 1.0001) return clamped;
    const denom = 1 + Math.log(A);
    return sign * (absY < 1 / denom ? (absY * denom) / A : Math.exp(absY * denom - 1) / A);
  }
  return clamped;
}

function quantizeNormalizedValue(
  y: number,
  levelsL: number,
  treadMode: QuantizerTreadMode
): { codeIndex: number; yQuantized: number } {
  const clamped = Math.max(-1, Math.min(1, y));
  const deltaNorm = 2 / levelsL;

  if (treadMode === 'mid-rise') {
    const codeIndex = Math.max(
      0,
      Math.min(levelsL - 1, Math.floor((clamped + 1) / deltaNorm))
    );
    const yQuantized = -1 + (codeIndex + 0.5) * deltaNorm;
    return { codeIndex, yQuantized };
  }

  // Mid-tread: zero is an exact reconstruction level at index L/2
  const halfL = levelsL / 2;
  const codeIndex = Math.max(
    0,
    Math.min(levelsL - 1, Math.round(clamped / deltaNorm) + halfL)
  );
  const yQuantized = (codeIndex - halfL) * deltaNorm;
  return { codeIndex, yQuantized };
}

function evaluateQuantizer(
  xRaw: number,
  vmax: number,
  bitDepthNq: number,
  law: QuantizerLaw,
  treadMode: QuantizerTreadMode,
  compandingParam: number
): QuantizeSampleResult {
  const levelsL = Math.pow(2, bitDepthNq);
  const isOverloaded = Math.abs(xRaw) > vmax;
  const xClipped = Math.max(-vmax, Math.min(vmax, xRaw));
  const u = xClipped / vmax;
  const compressed = compressNormalized(u, law, compandingParam);
  const { codeIndex, yQuantized } = quantizeNormalizedValue(compressed, levelsL, treadMode);
  const expanded = expandNormalized(yQuantized, law, compandingParam);
  const xQuantized = expanded * vmax;
  const codeword = codeIndex.toString(2).padStart(bitDepthNq, '0');

  return {
    xClipped,
    xQuantized,
    error: xQuantized - xRaw,
    codeIndex,
    codeword,
    isOverloaded,
  };
}

function buildQuantizerBins(
  vmax: number,
  bitDepthNq: number,
  law: QuantizerLaw,
  treadMode: QuantizerTreadMode,
  compandingParam: number
): QuantizerBin[] {
  const levelsL = Math.pow(2, bitDepthNq);
  const deltaNorm = 2 / levelsL;
  const halfL = levelsL / 2;
  const bins: QuantizerBin[] = [];

  for (let k = 0; k < levelsL; k++) {
    let tLowNorm: number;
    let tHighNorm: number;
    let yRecNorm: number;

    if (treadMode === 'mid-rise') {
      tLowNorm = -1 + k * deltaNorm;
      tHighNorm = -1 + (k + 1) * deltaNorm;
      yRecNorm = -1 + (k + 0.5) * deltaNorm;
    } else {
      tLowNorm = k === 0 ? -1 : (k - halfL - 0.5) * deltaNorm;
      tHighNorm = k === levelsL - 1 ? 1 : (k - halfL + 0.5) * deltaNorm;
      yRecNorm = (k - halfL) * deltaNorm;
    }

    const xLow = expandNormalized(tLowNorm, law, compandingParam) * vmax;
    const xHigh = expandNormalized(tHighNorm, law, compandingParam) * vmax;
    const xRec = expandNormalized(yRecNorm, law, compandingParam) * vmax;

    bins.push({
      codeIndex: k,
      codeword: k.toString(2).padStart(bitDepthNq, '0'),
      xLow,
      xHigh,
      xRec,
      stepWidth: Math.max(0, xHigh - xLow),
    });
  }

  return bins;
}

// ============================================================================
// Reusable High-DPI Interactive Canvas Container (Matches DigitalPlotCanvas)
// ============================================================================

interface QuantizerPlotCanvasProps {
  title: string;
  subtitle?: string;
  rightMeta?: string;
  heightClass?: string;
  ariaLabel: string;
  deps: unknown[];
  isGridVisible?: boolean;
  registerLivePainter?: (fn: () => void) => () => void;
  onPointerHover?: (
    normX: number | null,
    normY: number | null,
    canvasWidth?: number,
    canvasHeight?: number
  ) => void;
  onRenderCanvas: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => void;
  footerLegend?: React.ReactNode;
}

const QuantizerPlotCanvas: React.FC<QuantizerPlotCanvasProps> = ({
  title,
  subtitle,
  rightMeta,
  heightClass = 'h-64 sm:h-72',
  ariaLabel,
  deps,
  isGridVisible = true,
  registerLivePainter,
  onPointerHover,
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

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onPointerHover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onPointerHover(normX, normY, rect.width, rect.height);
  };

  const handlePointerLeave = () => {
    if (onPointerHover) onPointerHover(null, null);
  };

  return (
    <div className="bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-4 shadow-xs flex flex-col gap-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] truncate">
            {title}
          </h2>
          {subtitle && (
            <span className="text-[11px] font-mono text-[#75736E] truncate">{subtitle}</span>
          )}
        </div>
        {rightMeta && (
          <span className="text-[11px] font-mono text-[#585651] tabular-nums shrink-0">
            {rightMeta}
          </span>
        )}
      </div>

      <div
        className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}
      >
        <canvas
          ref={canvasRef}
          onPointerMove={onPointerHover ? handlePointerMove : undefined}
          onPointerLeave={onPointerHover ? handlePointerLeave : undefined}
          className={`absolute inset-0 w-full h-full block ${
            onPointerHover ? 'cursor-crosshair touch-none' : ''
          }`}
          aria-label={ariaLabel}
        />
      </div>

      {footerLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
          {footerLegend}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Module 3.3 — Quantization & PCM Lab
// ============================================================================

export const Module3_3_QuantizationPCM: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[2];
  const [params, setParams] = useState<QuantizationPcmParams>(DEFAULT_QUANTIZATION_PCM_PARAMS);
  const [showUniformRef, setShowUniformRef] = useState<boolean>(true);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Interactive inspection state
  const [hoveredWaveSampleIdx, setHoveredWaveSampleIdx] = useState<number | null>(null);
  const [hoveredTransferInputV, setHoveredTransferInputV] = useState<number | null>(null);
  const [selectedTableSampleIdx, setSelectedTableSampleIdx] = useState<number | null>(null);
  const [phaseDisplayTick, setPhaseDisplayTick] = useState<number>(0);

  // Live animation refs
  const animTimeRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const lastUiSyncTsRef = useRef<number>(0);
  const paramsRef = useRef<QuantizationPcmParams>(params);
  paramsRef.current = params;

  const livePaintersRef = useRef<Set<() => void>>(new Set());
  const registerLivePainter = useCallback((fn: () => void) => {
    livePaintersRef.current.add(fn);
    return () => {
      livePaintersRef.current.delete(fn);
    };
  }, []);

  // 60fps phase advancement when Playing
  useEffect(() => {
    if (playbackState === 'playing') {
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
        if (!lastFrameTsRef.current) lastFrameTsRef.current = timestamp;
        const dt = Math.min(0.05, (timestamp - lastFrameTsRef.current) / 1000);
        lastFrameTsRef.current = timestamp;

        animTimeRef.current = (animTimeRef.current + dt * 0.25 * speedMult) % 1000;
        livePaintersRef.current.forEach((paintFn) => paintFn());

        if (timestamp - lastUiSyncTsRef.current >= 90) {
          lastUiSyncTsRef.current = timestamp;
          setPhaseDisplayTick((t) => t + 1);
        }

        animFrameRef.current = requestAnimationFrame(loop);
      };

      animFrameRef.current = requestAnimationFrame(loop);
    } else {
      lastFrameTsRef.current = 0;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [playbackState, speed]);

  // Exact quantizer bins & empirical SQNR metrics
  const quantizerAnalysis = useMemo(() => {
    const levelsL = Math.pow(2, params.bitDepthNq);
    const deltaV = (2 * params.inputRangeV) / levelsL;
    const bins = buildQuantizerBins(
      params.inputRangeV,
      params.bitDepthNq,
      params.quantizerLaw,
      params.treadMode,
      params.compandingParam
    );
    const uniformBins =
      params.quantizerLaw === 'uniform'
        ? bins
        : buildQuantizerBins(
            params.inputRangeV,
            params.bitDepthNq,
            'uniform',
            params.treadMode,
            255
          );

    // Step sizes across active quantizer
    const innerIndex = Math.floor(levelsL / 2);
    const minStepV = bins[innerIndex]?.stepWidth ?? deltaV;
    const maxStepV = bins[levelsL - 1]?.stepWidth ?? deltaV;

    // Dense 1024-point phase-averaged empirical SQNR evaluation over 1 sinusoid cycle
    const N_DENSE = 1024;
    let sumSigSq = 0;
    let sumErrSqActive = 0;
    let sumErrSqUniform = 0;
    let peakErrorV = 0;
    let overloadCount = 0;

    for (let i = 0; i < N_DENSE; i++) {
      const theta = (2 * Math.PI * i) / N_DENSE;
      const x = params.signalAmpV * Math.sin(theta);
      sumSigSq += x * x;

      const qAct = evaluateQuantizer(
        x,
        params.inputRangeV,
        params.bitDepthNq,
        params.quantizerLaw,
        params.treadMode,
        params.compandingParam
      );
      const errAct = qAct.xQuantized - x;
      sumErrSqActive += errAct * errAct;
      const absErr = Math.abs(errAct);
      if (absErr > peakErrorV) peakErrorV = absErr;
      if (qAct.isOverloaded) overloadCount++;

      if (params.quantizerLaw === 'uniform') {
        sumErrSqUniform += errAct * errAct;
      } else {
        const qUnif = evaluateQuantizer(
          x,
          params.inputRangeV,
          params.bitDepthNq,
          'uniform',
          params.treadMode,
          255
        );
        const errUnif = qUnif.xQuantized - x;
        sumErrSqUniform += errUnif * errUnif;
      }
    }

    const sigPower = sumSigSq / N_DENSE;
    const noisePowerActive = Math.max(1e-12, sumErrSqActive / N_DENSE);
    const noisePowerUniform = Math.max(1e-12, sumErrSqUniform / N_DENSE);

    const measuredSqnrDb = 10 * Math.log10(sigPower / noisePowerActive);
    const uniformMeasuredSqnrDb = 10 * Math.log10(sigPower / noisePowerUniform);
    const compandingGainDb = measuredSqnrDb - uniformMeasuredSqnrDb;

    const fullScaleSqnrDb = 6.02 * params.bitDepthNq + 1.76;
    const loadingRatio = Math.min(params.signalAmpV, params.inputRangeV) / params.inputRangeV;
    const theoreticalLoadedSqnrDb =
      fullScaleSqnrDb + 20 * Math.log10(Math.max(1e-4, loadingRatio));

    const rmsErrorV = Math.sqrt(sumErrSqActive / N_DENSE);
    const pcmBitRateBps = params.bitDepthNq * params.sampleRateHz;
    const bitDurationMs = 1000 / Math.max(1, pcmBitRateBps);
    const samplePeriodMs = 1000 / Math.max(1, params.sampleRateHz);
    const minChannelBwHz = pcmBitRateBps / 2;
    const isOverloaded = params.signalAmpV > params.inputRangeV;
    const overloadPct = (overloadCount / N_DENSE) * 100;

    return {
      levelsL,
      deltaV,
      minStepV,
      maxStepV,
      bins,
      uniformBins,
      fullScaleSqnrDb,
      theoreticalLoadedSqnrDb,
      measuredSqnrDb,
      uniformMeasuredSqnrDb,
      compandingGainDb,
      rmsErrorV,
      peakErrorV,
      pcmBitRateBps,
      bitDurationMs,
      samplePeriodMs,
      minChannelBwHz,
      isOverloaded,
      overloadPct,
    };
  }, [params]);

  // Sample sequence in the 1.0 s window (synchronized with animTimeRef)
  const sampleStream = useMemo(() => {
    const dt = 1 / params.sampleRateHz;
    const count = Math.floor(WINDOW_DURATION_SEC * params.sampleRateHz) + 1;
    const tOffset = animTimeRef.current;

    return Array.from({ length: count }, (_, n) => {
      const t = n * dt;
      const val = params.signalAmpV * Math.sin(2 * Math.PI * params.signalFreqHz * (t + tOffset));
      const q = evaluateQuantizer(
        val,
        params.inputRangeV,
        params.bitDepthNq,
        params.quantizerLaw,
        params.treadMode,
        params.compandingParam
      );
      return { n, t, val, ...q };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, phaseDisplayTick]);

  // Active highlighted sample (hover on waveform > table click/hover > sample #1)
  const activeSampleIdx =
    hoveredWaveSampleIdx !== null
      ? hoveredWaveSampleIdx
      : selectedTableSampleIdx !== null
      ? selectedTableSampleIdx
      : null;
  const highlightedSample =
    activeSampleIdx !== null && sampleStream[activeSampleIdx]
      ? sampleStream[activeSampleIdx]
      : sampleStream[1] ?? sampleStream[0];

  const handlePause = useCallback(() => {
    setPlaybackState('paused');
    setPhaseDisplayTick((t) => t + 1);
  }, []);

  const handleReset = useCallback(() => {
    animTimeRef.current = 0;
    setParams(DEFAULT_QUANTIZATION_PCM_PARAMS);
    setShowUniformRef(true);
    setHoveredWaveSampleIdx(null);
    setHoveredTransferInputV(null);
    setSelectedTableSampleIdx(null);
    setPlaybackState('paused');
    setPhaseDisplayTick((t) => t + 1);
  }, []);

  const handleResetPlayback = useCallback(() => {
    animTimeRef.current = 0;
    setPlaybackState('paused');
    setPhaseDisplayTick((t) => t + 1);
  }, []);

  const applyPreset = (preset: 'full-scale' | 'companded-low' | 'overload') => {
    animTimeRef.current = 0;
    setHoveredWaveSampleIdx(null);
    setHoveredTransferInputV(null);
    setSelectedTableSampleIdx(null);
    setPhaseDisplayTick((t) => t + 1);

    if (preset === 'full-scale') {
      setParams({
        ...DEFAULT_QUANTIZATION_PCM_PARAMS,
        bitDepthNq: 3,
        inputRangeV: 2.0,
        signalAmpV: 2.0,
        signalFreqHz: 2.0,
        quantizerLaw: 'uniform',
        treadMode: 'mid-tread',
        sampleRateHz: 20,
      });
    } else if (preset === 'companded-low') {
      setParams({
        ...DEFAULT_QUANTIZATION_PCM_PARAMS,
        bitDepthNq: 4,
        inputRangeV: 2.0,
        signalAmpV: 0.3,
        signalFreqHz: 2.0,
        quantizerLaw: 'mu-law',
        treadMode: 'mid-tread',
        compandingParam: 255,
        sampleRateHz: 20,
      });
    } else {
      setParams({
        ...DEFAULT_QUANTIZATION_PCM_PARAMS,
        bitDepthNq: 3,
        inputRangeV: 2.0,
        signalAmpV: 2.9,
        signalFreqHz: 2.0,
        quantizerLaw: 'uniform',
        treadMode: 'mid-tread',
        sampleRateHz: 20,
      });
    }
  };

  // ==========================================================================
  // Transfer Characteristic Painter Q(x)
  // ==========================================================================
  const renderTransferCurve = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      palette: CanvasThemePalette
    ) => {
      const p = paramsRef.current;
      const vmax = p.inputRangeV;
      const xSpan = Math.max(vmax, p.signalAmpV);
      const padL = 42;
      const padR = 20;
      const padT = 22;
      const padB = 26;
      const size = Math.min(w - padL - padR, h - padT - padB);
      const half = Math.max(40, size / 2);
      const ox = padL + (w - padL - padR) / 2;
      const oy = padT + (h - padT - padB) / 2;

      const mapX = (xVal: number) => ox + (xVal / xSpan) * half;
      const mapY = (yVal: number) => oy - (yVal / xSpan) * half;

      // Active input amplitude band [-Am, +Am]
      const ampLeft = mapX(-p.signalAmpV);
      const ampRight = mapX(p.signalAmpV);
      ctx.fillStyle = p.signalAmpV > vmax ? 'rgba(220, 38, 38, 0.08)' : 'rgba(37, 99, 235, 0.07)';
      ctx.fillRect(ampLeft, oy - half, ampRight - ampLeft, half * 2);

      // Highlight granular ±Vmax box if overloaded
      if (p.signalAmpV > vmax) {
        const vLeft = mapX(-vmax);
        const vRight = mapX(vmax);
        ctx.fillStyle = palette.surface;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(vLeft, oy - half, vRight - vLeft, half * 2);
        ctx.globalAlpha = 1;
      }

      // ±Vmax rail boundaries
      ctx.strokeStyle = p.signalAmpV > vmax ? palette.red : palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(-vmax), oy - half);
      ctx.lineTo(mapX(-vmax), oy + half);
      ctx.moveTo(mapX(vmax), oy - half);
      ctx.lineTo(mapX(vmax), oy + half);
      ctx.moveTo(ox - half, mapY(vmax));
      ctx.lineTo(ox + half, mapY(vmax));
      ctx.moveTo(ox - half, mapY(-vmax));
      ctx.lineTo(ox + half, mapY(-vmax));
      ctx.stroke();
      ctx.setLineDash([]);

      // Main X / Y axes
      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(ox - half, oy);
      ctx.lineTo(ox + half, oy);
      ctx.moveTo(ox, oy - half);
      ctx.lineTo(ox, oy + half);
      ctx.stroke();

      // Ideal y = x diagonal reference (clipped to ±Vmax rails as solid/dashed guide)
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mapX(-xSpan), mapY(-xSpan));
      ctx.lineTo(mapX(xSpan), mapY(xSpan));
      ctx.stroke();
      ctx.setLineDash([]);

      // Optional uniform staircase ghost overlay when companded
      const bins = buildQuantizerBins(
        vmax,
        p.bitDepthNq,
        p.quantizerLaw,
        p.treadMode,
        p.compandingParam
      );

      if (p.quantizerLaw !== 'uniform' && showUniformRef) {
        const uBins = buildQuantizerBins(vmax, p.bitDepthNq, 'uniform', p.treadMode, 255);
        ctx.strokeStyle = palette.slateBlue;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(mapX(-xSpan), mapY(uBins[0].xRec));
        for (let k = 0; k < uBins.length; k++) {
          const b = uBins[k];
          ctx.lineTo(mapX(b.xLow), mapY(b.xRec));
          ctx.lineTo(mapX(b.xHigh), mapY(b.xRec));
        }
        ctx.lineTo(mapX(xSpan), mapY(uBins[uBins.length - 1].xRec));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Decision-threshold tick marks on X axis (when L <= 32) to show companding bin density
      if (bins.length <= 32) {
        ctx.strokeStyle = palette.terracotta;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1;
        for (let k = 0; k < bins.length; k++) {
          const tx = mapX(bins[k].xLow);
          ctx.beginPath();
          ctx.moveTo(tx, oy - 3);
          ctx.lineTo(tx, oy + 3);
          ctx.stroke();
        }
        const txLast = mapX(bins[bins.length - 1].xHigh);
        ctx.beginPath();
        ctx.moveTo(txLast, oy - 3);
        ctx.lineTo(txLast, oy + 3);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Exact Active Quantizer Staircase Q(x)
      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      if (xSpan > vmax) {
        ctx.moveTo(mapX(-xSpan), mapY(bins[0].xRec));
        ctx.lineTo(mapX(-vmax), mapY(bins[0].xRec));
      } else {
        ctx.moveTo(mapX(bins[0].xLow), mapY(bins[0].xRec));
      }
      for (let k = 0; k < bins.length; k++) {
        const b = bins[k];
        ctx.lineTo(mapX(b.xLow), mapY(b.xRec));
        ctx.lineTo(mapX(b.xHigh), mapY(b.xRec));
      }
      if (xSpan > vmax) {
        ctx.lineTo(mapX(xSpan), mapY(bins[bins.length - 1].xRec));
      }
      ctx.stroke();

      // Axis ticks and labels
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`-${vmax.toFixed(1)}V`, mapX(-vmax), oy + half + 13);
      ctx.fillText(`+${vmax.toFixed(1)}V`, mapX(vmax), oy + half + 13);
      ctx.fillText('Input x (V)', ox, h - 4);

      ctx.textAlign = 'right';
      ctx.fillText(`+${vmax.toFixed(1)}`, ox - half - 5, mapY(vmax) + 3);
      ctx.fillText(`-${vmax.toFixed(1)}`, ox - half - 5, mapY(-vmax) + 3);
      ctx.fillText('Q(x)', ox - 5, oy - half + 9);

      // Origin indicator for Mid-Tread vs Mid-Rise
      ctx.fillStyle = p.treadMode === 'mid-tread' ? palette.emerald : palette.amber;
      ctx.beginPath();
      ctx.arc(ox, oy, 3, 0, Math.PI * 2);
      ctx.fill();

      // Interactive operating point: transfer hover takes priority, else live/hovered waveform sample
      let probeX: number | null = hoveredTransferInputV;
      let probeLabelPrefix = 'Probe';
      if (probeX === null) {
        const dt = 1 / p.sampleRateHz;
        const idx =
          hoveredWaveSampleIdx !== null
            ? hoveredWaveSampleIdx
            : selectedTableSampleIdx !== null
            ? selectedTableSampleIdx
            : 1;
        const t = idx * dt;
        probeX = p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + animTimeRef.current));
        probeLabelPrefix = `#${idx}`;
      }

      if (probeX !== null) {
        const qProbe = evaluateQuantizer(
          probeX,
          vmax,
          p.bitDepthNq,
          p.quantizerLaw,
          p.treadMode,
          p.compandingParam
        );
        const px = mapX(Math.max(-xSpan, Math.min(xSpan, probeX)));
        const pyQ = mapY(qProbe.xQuantized);
        const pyIdeal = mapY(Math.max(-xSpan, Math.min(xSpan, probeX)));

        // Crosshair guidelines
        ctx.strokeStyle = palette.axisMuted;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, oy);
        ctx.lineTo(px, pyQ);
        ctx.lineTo(ox, pyQ);
        ctx.stroke();
        ctx.setLineDash([]);

        // Error segment between y=x and Q(x)
        ctx.strokeStyle = qProbe.isOverloaded ? palette.red : palette.emerald;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(px, pyIdeal);
        ctx.lineTo(px, pyQ);
        ctx.stroke();

        // Operating point dot on staircase
        ctx.fillStyle = qProbe.isOverloaded ? palette.red : palette.terracotta;
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, pyQ, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Compact readout badge top-left
        const badgeText = `${probeLabelPrefix}: x=${probeX.toFixed(2)}V → Q=${qProbe.xQuantized.toFixed(
          2
        )}V (${qProbe.codeword})`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(badgeText).width + 12;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.fillRect(8, 6, tw, 18);
        ctx.strokeRect(8, 6, tw, 18);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(badgeText, 14, 18);
      }
    },
    [showUniformRef, hoveredTransferInputV, hoveredWaveSampleIdx, selectedTableSampleIdx]
  );

  // ==========================================================================
  // Quantized Waveform & Error e_q[n] Painter
  // ==========================================================================
  const renderWaveformAndError = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      palette: CanvasThemePalette
    ) => {
      const p = paramsRef.current;
      const tOffset = animTimeRef.current;
      const vmax = p.inputRangeV;
      const deltaV = (2 * vmax) / Math.pow(2, p.bitDepthNq);

      const padL = 44;
      const padR = 14;
      const padT = 22;
      const padB = 18;
      const plotW = Math.max(40, w - padL - padR);

      const availH = Math.max(80, h - padT - padB);
      const topH = availH * 0.6;
      const gapH = 14;
      const errH = availH - topH - gapH;
      const sigMid = padT + topH / 2;
      const errTop = padT + topH + gapH;
      const errMid = errTop + errH / 2;

      const sigMaxY = Math.max(vmax, p.signalAmpV) * 1.1;
      const scaleSigY = (topH / 2 - 4) / sigMaxY;

      // Compute samples inside 1.0 s window
      const dt = 1 / p.sampleRateHz;
      const nCount = Math.floor(WINDOW_DURATION_SEC * p.sampleRateHz) + 1;
      const samples = Array.from({ length: nCount }, (_, n) => {
        const t = n * dt;
        const val = p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + tOffset));
        const q = evaluateQuantizer(
          val,
          vmax,
          p.bitDepthNq,
          p.quantizerLaw,
          p.treadMode,
          p.compandingParam
        );
        return { n, t, val, ...q };
      });

      // Subtle quantization level lines when L <= 16
      const levelsL = Math.pow(2, p.bitDepthNq);
      if (levelsL <= 16) {
        const bins = buildQuantizerBins(
          vmax,
          p.bitDepthNq,
          p.quantizerLaw,
          p.treadMode,
          p.compandingParam
        );
        ctx.strokeStyle = palette.gridMinor;
        ctx.lineWidth = 0.8;
        for (const b of bins) {
          const ly = sigMid - b.xRec * scaleSigY;
          ctx.beginPath();
          ctx.moveTo(padL, ly);
          ctx.lineTo(w - padR, ly);
          ctx.stroke();
        }
      }

      // ±Vmax saturation rail lines
      const railTopY = sigMid - vmax * scaleSigY;
      const railBotY = sigMid + vmax * scaleSigY;
      ctx.strokeStyle = p.signalAmpV > vmax ? palette.red : palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, railTopY);
      ctx.lineTo(w - padR, railTopY);
      ctx.moveTo(padL, railBotY);
      ctx.lineTo(w - padR, railBotY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Zero axes for top & bottom sub-panels
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, sigMid);
      ctx.lineTo(w - padR, sigMid);
      ctx.moveTo(padL, errMid);
      ctx.lineTo(w - padR, errMid);
      ctx.stroke();

      // Continuous analog signal x(t)
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      for (let i = 0; i <= 220; i++) {
        const t = (i / 220) * WINDOW_DURATION_SEC;
        const val = p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + tOffset));
        const x = padL + (t / WINDOW_DURATION_SEC) * plotW;
        const y = sigMid - val * scaleSigY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Quantized ZOH staircase Q[x(nTs)]
      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let n = 0; n < samples.length; n++) {
        const s = samples[n];
        const x0 = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
        const x1 = Math.min(w - padR, padL + ((s.t + dt) / WINDOW_DURATION_SEC) * plotW);
        const qY = sigMid - s.xQuantized * scaleSigY;
        if (n === 0) ctx.moveTo(x0, qY);
        else ctx.lineTo(x0, qY);
        if (x1 > x0) ctx.lineTo(x1, qY);
      }
      ctx.stroke();

      // Sample markers & optional inline binary codewords
      const showAllCodewords = p.sampleRateHz <= 24 && p.bitDepthNq <= 5;
      for (let n = 0; n < samples.length; n++) {
        const s = samples[n];
        const sx = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
        const sy = sigMid - s.xQuantized * scaleSigY;
        const isHighlighted =
          hoveredWaveSampleIdx === n ||
          (hoveredWaveSampleIdx === null && selectedTableSampleIdx === n);

        ctx.fillStyle = s.isOverloaded ? palette.red : palette.terracotta;
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = isHighlighted ? 2 : 1;
        ctx.beginPath();
        ctx.arc(sx, sy, isHighlighted ? 4.5 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if ((showAllCodewords && n < samples.length - 1) || isHighlighted) {
          ctx.fillStyle = isHighlighted ? palette.ink : palette.inkSecondary;
          ctx.font = isHighlighted
            ? 'bold 9.5px "JetBrains Mono", monospace'
            : '8.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          const labelY = s.xQuantized >= 0 ? sy - 7 : sy + 12;
          ctx.fillText(s.codeword, sx, Math.max(padT + 8, Math.min(padT + topH - 2, labelY)));
        }
      }

      // Error subplot scaling
      const maxObservedErr = samples.reduce((acc, s) => Math.max(acc, Math.abs(s.error)), 0);
      const errScaleBound = Math.max(deltaV * 0.7, maxObservedErr * 1.15, 0.05);
      const scaleErrY = (errH / 2 - 3) / errScaleBound;

      // Dashed ±Δ/2 uniform granular error bounds
      const halfDeltaPx = (deltaV / 2) * scaleErrY;
      if (halfDeltaPx <= errH / 2) {
        ctx.strokeStyle = palette.emerald;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, errMid - halfDeltaPx);
        ctx.lineTo(w - padR, errMid - halfDeltaPx);
        ctx.moveTo(padL, errMid + halfDeltaPx);
        ctx.lineTo(w - padR, errMid + halfDeltaPx);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Sampled quantization error stems e_q[n] = Q[x] - x
      for (let n = 0; n < samples.length; n++) {
        const s = samples[n];
        const sx = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
        const ey = errMid - s.error * scaleErrY;
        const stemColor = s.isOverloaded
          ? palette.red
          : Math.abs(s.error) <= deltaV / 2 + 1e-6
          ? palette.emerald
          : palette.amber;

        ctx.strokeStyle = stemColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, errMid);
        ctx.lineTo(sx, ey);
        ctx.stroke();

        ctx.fillStyle = stemColor;
        ctx.beginPath();
        ctx.arc(sx, ey, hoveredWaveSampleIdx === n ? 3.8 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Active hover crosshair & HUD readout
      const inspectIdx =
        hoveredWaveSampleIdx !== null
          ? hoveredWaveSampleIdx
          : selectedTableSampleIdx !== null
          ? selectedTableSampleIdx
          : null;
      if (inspectIdx !== null && samples[inspectIdx]) {
        const s = samples[inspectIdx];
        const hx = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
        ctx.strokeStyle = palette.axis;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + availH);
        ctx.stroke();
        ctx.setLineDash([]);

        const hudText = `#${s.n} · x=${s.val.toFixed(2)}V · Q=${s.xQuantized.toFixed(
          2
        )}V · e=${s.error >= 0 ? '+' : ''}${s.error.toFixed(3)}V · ${s.codeword}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(hudText).width + 12;
        const bx = Math.min(w - padR - tw, Math.max(padL, hx - tw / 2));
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.fillRect(bx, 3, tw, 17);
        ctx.strokeRect(bx, 3, tw, 17);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(hudText, bx + 6, 14.5);
      } else {
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('Top: x(t) & Staircase Q[x]   ·   Bottom: Error e_q[n] = Q[x] - x', padL, 14);
      }

      // Left axis annotations
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`+${vmax.toFixed(1)}V`, padL - 4, railTopY + 3);
      ctx.fillText('0', padL - 4, sigMid + 3);
      ctx.fillText(`-${vmax.toFixed(1)}V`, padL - 4, railBotY + 3);
      ctx.fillText('e_q', padL - 4, errMid + 3);
      ctx.fillText(`±${(deltaV / 2).toFixed(2)}`, padL - 4, errMid - halfDeltaPx + 3);

      // Bottom time ticks
      ctx.textAlign = 'center';
      ctx.fillText('0.0s', padL, h - 4);
      ctx.fillText('0.5s', padL + plotW / 2, h - 4);
      ctx.fillText('1.0s', padL + plotW, h - 4);
    },
    [hoveredWaveSampleIdx, selectedTableSampleIdx]
  );

  // Pointer hover handlers mapping normalized canvas coordinates back to sample index / input V
  const handleTransferHover = useCallback(
    (normX: number | null, _normY: number | null, canvasWidth?: number, canvasHeight?: number) => {
      if (normX === null || !canvasWidth || !canvasHeight) {
        setHoveredTransferInputV(null);
        return;
      }
      const xSpan = Math.max(params.inputRangeV, params.signalAmpV);
      const padL = 42;
      const padR = 20;
      const padT = 22;
      const padB = 26;
      const size = Math.min(canvasWidth - padL - padR, canvasHeight - padT - padB);
      const half = Math.max(40, size / 2);
      const ox = padL + (canvasWidth - padL - padR) / 2;
      const px = normX * canvasWidth;
      const xVal = ((px - ox) / half) * xSpan;
      if (xVal >= -xSpan && xVal <= xSpan) {
        setHoveredTransferInputV(xVal);
      } else {
        setHoveredTransferInputV(null);
      }
    },
    [params.inputRangeV, params.signalAmpV]
  );

  const handleWaveformHover = useCallback(
    (normX: number | null, _normY: number | null, canvasWidth?: number) => {
      if (normX === null || !canvasWidth) {
        setHoveredWaveSampleIdx(null);
        return;
      }
      const padL = 44;
      const padR = 14;
      const plotW = Math.max(40, canvasWidth - padL - padR);
      const px = normX * canvasWidth;
      const tNorm = Math.max(0, Math.min(1, (px - padL) / plotW));
      const idx = Math.round(tNorm * params.sampleRateHz);
      setHoveredWaveSampleIdx(Math.max(0, Math.min(params.sampleRateHz, idx)));
    },
    [params.sampleRateHz]
  );

  // ==========================================================================
  // Sidebar Controls
  // ==========================================================================
  const controlSidebar = (
    <div className="space-y-3">
      {/* Quick Presets */}
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
          Lab Presets
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => applyPreset('full-scale')}
            className="px-1.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10.5px] font-semibold text-[#1A1917] text-center cursor-pointer truncate"
            title="Full-scale 3-bit uniform quantization (Am = Vmax)"
          >
            Full-Scale
          </button>
          <button
            type="button"
            onClick={() => applyPreset('companded-low')}
            className="px-1.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10.5px] font-semibold text-[#059669] text-center cursor-pointer truncate"
            title="Low-amplitude signal with μ-Law companding gain"
          >
            μ-Law Low
          </button>
          <button
            type="button"
            onClick={() => applyPreset('overload')}
            className="px-1.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[10.5px] font-semibold text-[#DC2626] text-center cursor-pointer truncate"
            title="Overload clipping distortion (Am > Vmax)"
          >
            Overload
          </button>
        </div>
      </div>

      {/* 01. Quantizer Resolution */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">01. Quantizer Resolution</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-nq" className="text-[#585651] font-medium">
              Bit Depth (n_q)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.bitDepthNq} bits ({quantizerAnalysis.levelsL} lvls)
            </span>
          </div>
          <input
            id="pcm-nq"
            type="range"
            min={2}
            max={8}
            step={1}
            value={params.bitDepthNq}
            onChange={(e) =>
              setParams((p) => ({ ...p, bitDepthNq: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-vmax" className="text-[#585651] font-medium">
              Input Range (±V_max)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              ±{params.inputRangeV.toFixed(1)} V
            </span>
          </div>
          <input
            id="pcm-vmax"
            type="range"
            min={1.0}
            max={5.0}
            step={0.5}
            value={params.inputRangeV}
            onChange={(e) =>
              setParams((p) => ({ ...p, inputRangeV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>
      </div>

      {/* 02. Uniform vs Companded & Tread Mode */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Companding &amp; Architecture</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'uniform', label: 'Uniform' },
              { id: 'mu-law', label: 'μ-Law' },
              { id: 'a-law', label: 'A-Law' },
            ] as Array<{ id: QuantizerLaw; label: string }>
          ).map((law) => (
            <button
              key={law.id}
              type="button"
              onClick={() =>
                setParams((p) => ({
                  ...p,
                  quantizerLaw: law.id,
                  compandingParam: law.id === 'a-law' ? 87.6 : 255,
                }))
              }
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                params.quantizerLaw === law.id
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {law.label}
            </button>
          ))}
        </div>

        {params.quantizerLaw !== 'uniform' && (
          <div className="space-y-1.5 pt-0.5">
            <div>
              <div className="flex justify-between text-[11px] mb-0.5">
                <label htmlFor="pcm-compand" className="text-[#585651] font-medium">
                  {params.quantizerLaw === 'mu-law' ? 'Compression (μ)' : 'Compression (A)'}
                </label>
                <span className="font-mono font-bold text-[#C85A32] tabular-nums">
                  {params.quantizerLaw === 'mu-law'
                    ? `μ = ${params.compandingParam.toFixed(0)}`
                    : `A = ${params.compandingParam.toFixed(1)}`}
                </span>
              </div>
              <input
                id="pcm-compand"
                type="range"
                min={params.quantizerLaw === 'mu-law' ? 5 : 2}
                max={params.quantizerLaw === 'mu-law' ? 255 : 100}
                step={params.quantizerLaw === 'mu-law' ? 5 : 0.2}
                value={params.compandingParam}
                onChange={(e) =>
                  setParams((p) => ({ ...p, compandingParam: parseFloat(e.target.value) }))
                }
                className="w-full accent-[#C85A32] cursor-pointer"
              />
            </div>

            <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
              <span>Overlay Uniform Q(x)</span>
              <input
                type="checkbox"
                checked={showUniformRef}
                onChange={(e) => setShowUniformRef(e.target.checked)}
                className="accent-[#3B6780]"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1">
          {(
            [
              { id: 'mid-tread', label: 'Mid-Tread' },
              { id: 'mid-rise', label: 'Mid-Rise' },
            ] as Array<{ id: QuantizerTreadMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, treadMode: mode.id }))}
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                params.treadMode === mode.id
                  ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* 03. Input Signal & PCM Sample Clock */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">03. Input &amp; PCM Sample Clock</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-amp" className="text-[#585651] font-medium">
              Signal Peak (A_m)
            </label>
            <span
              className={`font-mono font-bold tabular-nums ${
                quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#0284C7]'
              }`}
            >
              {params.signalAmpV.toFixed(1)} V
            </span>
          </div>
          <input
            id="pcm-amp"
            type="range"
            min={0.1}
            max={5.5}
            step={0.1}
            value={params.signalAmpV}
            onChange={(e) =>
              setParams((p) => ({ ...p, signalAmpV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-fm" className="text-[#585651] font-medium">
              Signal Freq (f_m)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.signalFreqHz.toFixed(1)} Hz
            </span>
          </div>
          <input
            id="pcm-fm"
            type="range"
            min={0.5}
            max={6.0}
            step={0.5}
            value={params.signalFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, signalFreqHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-fs" className="text-[#585651] font-medium">
              Sample Rate (f_s)
            </label>
            <span className="font-mono font-bold text-[#059669] tabular-nums">
              {params.sampleRateHz} Hz
            </span>
          </div>
          <input
            id="pcm-fs"
            type="range"
            min={8}
            max={64}
            step={2}
            value={params.sampleRateHz}
            onChange={(e) => {
              const nextFs = parseInt(e.target.value, 10);
              setParams((p) => ({ ...p, sampleRateHz: nextFs }));
              setHoveredWaveSampleIdx(null);
              setSelectedTableSampleIdx(null);
            }}
            className="w-full accent-[#059669] cursor-pointer"
          />
        </div>
      </div>

      {/* Live PCM Readouts */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">
            {params.quantizerLaw === 'uniform' ? 'Step Size Δ:' : 'Step Δ_min..Δ_max:'}
          </span>
          <span className="font-bold text-[#1A1917] tabular-nums">
            {params.quantizerLaw === 'uniform'
              ? `${quantizerAnalysis.deltaV.toFixed(3)} V`
              : `${quantizerAnalysis.minStepV.toFixed(3)}..${quantizerAnalysis.maxStepV.toFixed(2)} V`}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Measured SQNR:</span>
          <span
            className={`font-bold tabular-nums ${
              quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#059669]'
            }`}
          >
            {quantizerAnalysis.measuredSqnrDb.toFixed(2)} dB
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">PCM Bit Rate R_b:</span>
          <span className="font-bold text-[#C85A32] tabular-nums">
            {quantizerAnalysis.pcmBitRateBps} bps
          </span>
        </div>
      </div>
    </div>
  );

  // ==========================================================================
  // Shared Plots + KPI + Codeword Workbench
  // ==========================================================================
  const serialBitstreamSamples = sampleStream.slice(0, 8);

  const workbenchContent = (
    <div className="space-y-3">
      {/* KPI Readout Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">
            Levels &amp; Step Size
          </div>
          <div className="text-base font-mono font-bold text-[#1A1917] tabular-nums">
            {quantizerAnalysis.levelsL} levels
          </div>
          <div className="text-[10.5px] font-mono text-[#75736E] tabular-nums mt-0.5">
            {params.quantizerLaw === 'uniform'
              ? `Δ = ${quantizerAnalysis.deltaV.toFixed(3)} V (${params.treadMode})`
              : `Δ_0=${quantizerAnalysis.minStepV.toFixed(3)}V · Δ_∞=${quantizerAnalysis.maxStepV.toFixed(2)}V`}
          </div>
        </div>

        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">
            Measured SQNR
          </div>
          <div
            className={`text-base font-mono font-bold tabular-nums ${
              quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#059669]'
            }`}
          >
            {quantizerAnalysis.measuredSqnrDb.toFixed(2)} dB
          </div>
          <div className="text-[10.5px] font-mono text-[#75736E] tabular-nums mt-0.5">
            {params.quantizerLaw === 'uniform'
              ? `Theo: ${quantizerAnalysis.theoreticalLoadedSqnrDb.toFixed(1)} dB`
              : `vs Unif: ${
                  quantizerAnalysis.compandingGainDb >= 0 ? '+' : ''
                }${quantizerAnalysis.compandingGainDb.toFixed(1)} dB`}
          </div>
        </div>

        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">
            Quantization Error
          </div>
          <div
            className={`text-base font-mono font-bold tabular-nums ${
              quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#C85A32]'
            }`}
          >
            {quantizerAnalysis.rmsErrorV.toFixed(3)} V rms
          </div>
          <div className="text-[10.5px] font-mono text-[#75736E] tabular-nums mt-0.5">
            {quantizerAnalysis.isOverloaded
              ? `Clipped ${quantizerAnalysis.overloadPct.toFixed(0)}% · Peak ${quantizerAnalysis.peakErrorV.toFixed(2)}V`
              : `Peak |e_q| = ${quantizerAnalysis.peakErrorV.toFixed(3)} V`}
          </div>
        </div>

        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">
            PCM Bit Rate (R_b)
          </div>
          <div className="text-base font-mono font-bold text-[#0284C7] tabular-nums">
            {quantizerAnalysis.pcmBitRateBps} bps
          </div>
          <div className="text-[10.5px] font-mono text-[#75736E] tabular-nums mt-0.5">
            T_b={quantizerAnalysis.bitDurationMs.toFixed(1)}ms · B_min={quantizerAnalysis.minChannelBwHz}Hz
          </div>
        </div>
      </div>

      {/* Transfer Curve + Sampled Waveform & Error Plot */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <QuantizerPlotCanvas
          title="Quantizer Transfer Curve Q(x)"
          rightMeta={`${params.quantizerLaw} · ${params.treadMode}`}
          heightClass="h-64 sm:h-72"
          ariaLabel="Quantizer input-output transfer characteristic curve"
          deps={[
            params,
            showUniformRef,
            hoveredTransferInputV,
            hoveredWaveSampleIdx,
            selectedTableSampleIdx,
            phaseDisplayTick,
          ]}
          isGridVisible={isGridVisible}
          registerLivePainter={registerLivePainter}
          onPointerHover={handleTransferHover}
          onRenderCanvas={renderTransferCurve}
          footerLegend={
            <>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#C85A32] inline-block" /> Q(x) Staircase
                </span>
                {params.quantizerLaw !== 'uniform' && showUniformRef && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-[#3B6780] inline-block" /> Uniform Ref
                  </span>
                )}
              </span>
              <span>Hover to probe any x</span>
            </>
          }
        />

        <QuantizerPlotCanvas
          title="Quantized Waveform & Error e_q[n]"
          rightMeta={`±${params.inputRangeV.toFixed(1)}V Rail · fs=${params.sampleRateHz}Hz`}
          heightClass="h-64 sm:h-72"
          ariaLabel="Quantized signal and quantization error waveform"
          deps={[params, hoveredWaveSampleIdx, selectedTableSampleIdx, phaseDisplayTick]}
          isGridVisible={isGridVisible}
          registerLivePainter={registerLivePainter}
          onPointerHover={handleWaveformHover}
          onRenderCanvas={renderWaveformAndError}
          footerLegend={
            <>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#2563EB] inline-block" /> x(t)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#C85A32] inline-block" /> Q[x]
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#059669] inline-block" /> e_q[n] &amp; ±Δ/2
                </span>
              </span>
              <span>Hover sample to inspect</span>
            </>
          }
        />
      </div>

      {/* PCM Binary Codeword Stream & Bit-Rate Breakdown */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4DD] pb-1.5">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
            PCM Quantized Sample Codeword Stream
          </h2>
          <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
            R_b = {params.bitDepthNq} × {params.sampleRateHz} ={' '}
            <strong className="text-[#0284C7]">{quantizerAnalysis.pcmBitRateBps} bps</strong> (T_s=
            {quantizerAnalysis.samplePeriodMs.toFixed(1)} ms)
          </span>
        </div>

        {/* Serial Bitstream Banner */}
        <div className="p-2 bg-[#FAF9F6] rounded border border-[#E6E4DD] flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <span className="text-[#75736E] mr-1 font-semibold">Serial Stream:</span>
          {serialBitstreamSamples.map((row) => {
            const isActive = highlightedSample?.n === row.n;
            return (
              <button
                key={row.n}
                type="button"
                onClick={() =>
                  setSelectedTableSampleIdx((prev) => (prev === row.n ? null : row.n))
                }
                className={`px-1.5 py-0.5 rounded border transition-colors cursor-pointer tabular-nums ${
                  isActive
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-white border-[#E6E4DD] text-[#059669] hover:border-[#C85A32]/50'
                }`}
                title={`Sample #${row.n}: x=${row.val.toFixed(3)}V → Q=${row.xQuantized.toFixed(3)}V`}
              >
                {row.codeword}
              </button>
            );
          })}
          <span className="text-[#8A8882] ml-auto text-[10px]">
            {params.bitDepthNq}-bit/sample · click word to pin
          </span>
        </div>

        {/* Sample Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px] font-mono tabular-nums">
            <thead>
              <tr className="text-[#75736E] border-b border-[#E6E4DD]">
                <th className="py-1.5 pr-3">Sample n</th>
                <th className="py-1.5 pr-3">t (ms)</th>
                <th className="py-1.5 pr-3">x(nT_s)</th>
                <th className="py-1.5 pr-3">Level k</th>
                <th className="py-1.5 pr-3">Q[x]</th>
                <th className="py-1.5 pr-3">Error e_q</th>
                <th className="py-1.5 pr-3">PCM Codeword</th>
                <th className="py-1.5">Region</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E4DD]">
              {serialBitstreamSamples.map((row) => {
                const isActive = highlightedSample?.n === row.n;
                return (
                  <tr
                    key={row.n}
                    onMouseEnter={() => setSelectedTableSampleIdx(row.n)}
                    onMouseLeave={() => setSelectedTableSampleIdx(null)}
                    className={`transition-colors cursor-pointer ${
                      isActive ? 'bg-[#FBF4F0]' : 'hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <td className="py-1.5 pr-3 font-semibold text-[#1A1917]">#{row.n}</td>
                    <td className="py-1.5 pr-3 text-[#75736E]">
                      {(row.t * 1000).toFixed(1)}
                    </td>
                    <td className="py-1.5 pr-3 text-[#0284C7]">{row.val.toFixed(3)} V</td>
                    <td className="py-1.5 pr-3 text-[#585651]">{row.codeIndex}</td>
                    <td className="py-1.5 pr-3 text-[#C85A32]">{row.xQuantized.toFixed(3)} V</td>
                    <td
                      className={`py-1.5 pr-3 ${
                        row.isOverloaded ? 'text-[#DC2626] font-bold' : 'text-[#585651]'
                      }`}
                    >
                      {row.error >= 0 ? '+' : ''}
                      {row.error.toFixed(3)} V
                    </td>
                    <td className="py-1.5 pr-3 font-bold text-[#059669]">{row.codeword}</td>
                    <td className="py-1.5">
                      <span
                        className={`text-[10px] font-semibold ${
                          row.isOverloaded ? 'text-[#DC2626]' : 'text-[#059669]'
                        }`}
                      >
                        {row.isOverloaded ? 'Overload' : 'Granular'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  // ==========================================================================
  // Fullscreen Workbench with Draggable Floating Controls
  // ==========================================================================
  const fullscreenWorkbenchContent = (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="flex flex-col min-h-0">
          <QuantizerPlotCanvas
            title="Quantizer Transfer Curve Q(x)"
            rightMeta={`${params.quantizerLaw} · ${params.treadMode} · SQNR=${quantizerAnalysis.measuredSqnrDb.toFixed(
              1
            )}dB`}
            heightClass="h-64 lg:h-[calc(100vh-210px)]"
            ariaLabel="Quantizer input-output transfer characteristic curve"
            deps={[
              params,
              showUniformRef,
              hoveredTransferInputV,
              hoveredWaveSampleIdx,
              selectedTableSampleIdx,
              phaseDisplayTick,
            ]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onPointerHover={handleTransferHover}
            onRenderCanvas={renderTransferCurve}
          />
        </div>

        <div className="flex flex-col min-h-0">
          <QuantizerPlotCanvas
            title="Quantized Waveform & Error e_q[n]"
            rightMeta={`Rb=${quantizerAnalysis.pcmBitRateBps}bps · RMS e=${quantizerAnalysis.rmsErrorV.toFixed(
              3
            )}V`}
            heightClass="h-64 lg:h-[calc(100vh-210px)]"
            ariaLabel="Quantized signal and quantization error waveform"
            deps={[params, hoveredWaveSampleIdx, selectedTableSampleIdx, phaseDisplayTick]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onPointerHover={handleWaveformHover}
            onRenderCanvas={renderWaveformAndError}
          />
        </div>
      </div>

      <DraggableFullscreenControls
        variant="docked"
        className="bg-white/95 backdrop-blur-md border border-[#E6E4DD] rounded-lg px-3 py-2 shadow-md"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-mono">
          <label className="flex items-center gap-1.5">
            <span className="text-[#585651]">n_q</span>
            <input
              type="range"
              min={2}
              max={8}
              step={1}
              value={params.bitDepthNq}
              onChange={(e) =>
                setParams((p) => ({ ...p, bitDepthNq: parseInt(e.target.value, 10) }))
              }
              className="w-16 accent-[#C85A32] cursor-pointer"
            />
            <span className="font-bold text-[#C85A32] tabular-nums w-7">
              {params.bitDepthNq}b
            </span>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[#585651]">A_m</span>
            <input
              type="range"
              min={0.1}
              max={5.5}
              step={0.1}
              value={params.signalAmpV}
              onChange={(e) =>
                setParams((p) => ({ ...p, signalAmpV: parseFloat(e.target.value) }))
              }
              className="w-16 accent-[#0284C7] cursor-pointer"
            />
            <span className="font-bold text-[#0284C7] tabular-nums w-9">
              {params.signalAmpV.toFixed(1)}V
            </span>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[#585651]">f_s</span>
            <input
              type="range"
              min={8}
              max={64}
              step={2}
              value={params.sampleRateHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, sampleRateHz: parseInt(e.target.value, 10) }))
              }
              className="w-16 accent-[#059669] cursor-pointer"
            />
            <span className="font-bold text-[#059669] tabular-nums w-9">
              {params.sampleRateHz}Hz
            </span>
          </label>

          <div className="flex items-center gap-1">
            {(['uniform', 'mu-law', 'a-law'] as QuantizerLaw[]).map((law) => (
              <button
                key={law}
                type="button"
                onClick={() =>
                  setParams((p) => ({
                    ...p,
                    quantizerLaw: law,
                    compandingParam: law === 'a-law' ? 87.6 : 255,
                  }))
                }
                className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                  params.quantizerLaw === law
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                }`}
              >
                {law === 'uniform' ? 'Unif' : law === 'mu-law' ? 'μ-Law' : 'A-Law'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {(['mid-tread', 'mid-rise'] as QuantizerTreadMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setParams((p) => ({ ...p, treadMode: mode }))}
                className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                  params.treadMode === mode
                    ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                }`}
              >
                {mode === 'mid-tread' ? 'Tread' : 'Rise'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() =>
                playbackState === 'playing' ? handlePause() : setPlaybackState('playing')
              }
              className="px-2 py-1 bg-[#FAF9F6] border border-[#E6E4DD] rounded text-[11px] font-semibold text-[#1A1917] hover:bg-[#F3F2EC] flex items-center gap-1 cursor-pointer"
            >
              {playbackState === 'playing' ? (
                <Pause className="w-3 h-3" />
              ) : (
                <Play className="w-3 h-3" />
              )}
              <span>{playbackState === 'playing' ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsGridVisible((v) => !v)}
              className={`px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 cursor-pointer ${
                isGridVisible
                  ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-semibold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#65635E]'
              }`}
            >
              <Grid className="w-3 h-3" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="px-2 py-1 bg-[#FAF9F6] border border-[#E6E4DD] rounded text-[11px] font-semibold text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="px-2.5 py-1 bg-[#1A1917] text-white rounded text-[11px] font-semibold hover:bg-[#2C2A26] flex items-center gap-1 cursor-pointer"
            >
              <Minimize2 className="w-3 h-3" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      </DraggableFullscreenControls>
    </div>
  );

  // ==========================================================================
  // Dynamic Analytical Formula & Key Principles
  // ==========================================================================
  const analyticalFormula =
    params.quantizerLaw === 'mu-law'
      ? `F_{\\mu}(x) = V_{\\max}\\,\\operatorname{sgn}(x)\\frac{\\ln(1 + \\mu |x|/V_{\\max})}{\\ln(1 + \\mu)}, \\quad \\text{SQNR} = ${quantizerAnalysis.measuredSqnrDb.toFixed(
          1
        )}\\text{ dB}, \\quad R_b = n_q f_s`
      : params.quantizerLaw === 'a-law'
      ? `F_A(u) = \\begin{cases} \\frac{A|u|}{1 + \\ln A}, & |u| < \\frac{1}{A} \\\\ \\frac{1 + \\ln(A|u|)}{1 + \\ln A}, & \\frac{1}{A} \\le |u| \\le 1 \\end{cases}, \\quad R_b = n_q f_s`
      : `\\text{SQNR}_{\\text{dB}} = 6.02\\, n_q + 1.76 + 20\\log_{10}\\!\\left(\\frac{A_m}{V_{\\max}}\\right), \\quad \\Delta = \\frac{2V_{\\max}}{2^{n_q}}, \\quad R_b = n_q f_s`;

  const analyticalFormulaLabel =
    params.quantizerLaw === 'mu-law'
      ? `μ-Law Companding (μ = ${params.compandingParam.toFixed(0)}) & PCM Bit-Rate Law`
      : params.quantizerLaw === 'a-law'
      ? `A-Law Companding (A = ${params.compandingParam.toFixed(1)}) & PCM Bit-Rate Law`
      : `Uniform ${params.treadMode === 'mid-tread' ? 'Mid-Tread' : 'Mid-Rise'} SQNR & PCM Bit-Rate Law`;

  const dynamicPrinciples = [
    {
      title:
        params.quantizerLaw === 'uniform'
          ? `Uniform ${params.treadMode === 'mid-tread' ? 'Mid-Tread' : 'Mid-Rise'} Staircase`
          : `Companded (${params.quantizerLaw === 'mu-law' ? `μ=${params.compandingParam.toFixed(0)}` : `A=${params.compandingParam.toFixed(1)}`}) Bin Spacing`,
      body:
        params.quantizerLaw === 'uniform'
          ? `${
              params.treadMode === 'mid-tread'
                ? 'Mid-Tread places an exact reconstruction level at 0 V (dead-zone tread [-Δ/2, +Δ/2)), suppressing idle zero-crossing noise.'
                : 'Mid-Rise places a decision boundary at 0 V, reconstructing ±Δ/2 around zero with symmetric positive/negative levels.'
            } Step size Δ = ${quantizerAnalysis.deltaV.toFixed(3)} V.`
          : `Non-uniform companding concentrates narrow steps near 0 V (Δ_min = ${quantizerAnalysis.minStepV.toFixed(
              3
            )} V) and wider steps near ±V_max (Δ_max = ${quantizerAnalysis.maxStepV.toFixed(
              2
            )} V), giving ${
              quantizerAnalysis.compandingGainDb >= 0 ? '+' : ''
            }${quantizerAnalysis.compandingGainDb.toFixed(1)} dB SQNR vs. uniform at A_m = ${params.signalAmpV.toFixed(
              1
            )} V.`,
    },
    {
      title: 'Quantization Error & Overload Boundary',
      body: quantizerAnalysis.isOverloaded
        ? `Overload clipping active (${quantizerAnalysis.overloadPct.toFixed(
            0
          )}% of cycle exceeds ±${params.inputRangeV.toFixed(
            1
          )} V): peak error spikes to ${quantizerAnalysis.peakErrorV.toFixed(
            3
          )} V and measured SQNR drops to ${quantizerAnalysis.measuredSqnrDb.toFixed(1)} dB.`
        : `Inside the granular region (A_m ≤ V_max), uniform error stays bounded within ±Δ/2 = ±${(
            quantizerAnalysis.deltaV / 2
          ).toFixed(3)} V, producing R_b = ${params.bitDepthNq} × ${params.sampleRateHz} = ${
            quantizerAnalysis.pcmBitRateBps
          } bps.`,
    },
  ];

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={
        quantizerAnalysis.isOverloaded
          ? `Overload Clipping (A_m > V_max) · Meas SQNR = ${quantizerAnalysis.measuredSqnrDb.toFixed(
              1
            )} dB`
          : `Granular Region · Meas SQNR = ${quantizerAnalysis.measuredSqnrDb.toFixed(
              1
            )} dB (Theo ${quantizerAnalysis.theoreticalLoadedSqnrDb.toFixed(1)} dB)`
      }
      statusTone={quantizerAnalysis.isOverloaded ? 'alert' : 'nominal'}
      statusIcon={
        quantizerAnalysis.isOverloaded ? (
          <AlertTriangle className="w-3.5 h-3.5" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5" />
        )
      }
      onNavigateHome={onNavigateHome}
      onNavigateModule={onNavigateModule}
      onResetParameters={handleReset}
      controlSidebar={controlSidebar}
      workbenchContent={workbenchContent}
      fullscreenWorkbenchContent={fullscreenWorkbenchContent}
      playbackState={playbackState}
      onPlay={() => setPlaybackState('playing')}
      onPause={handlePause}
      onResetPlayback={handleResetPlayback}
      speed={speed}
      onSpeedChange={setSpeed}
      isGridVisible={isGridVisible}
      onToggleGrid={() => setIsGridVisible((v) => !v)}
      isFullscreen={isFullscreen}
      onToggleFullscreen={setIsFullscreen}
      hideFullscreenHeader={true}
      isLiveSimulationReady={true}
      analyticalFormulaLabel={analyticalFormulaLabel}
      analyticalFormula={analyticalFormula}
      keyPrinciples={dynamicPrinciples}
      toolbarMeta={`nq=${params.bitDepthNq}b · ${params.quantizerLaw} · SQNR=${quantizerAnalysis.measuredSqnrDb.toFixed(
        1
      )}dB · Rb=${quantizerAnalysis.pcmBitRateBps}bps`}
    />
  );
};

export default Module3_3_QuantizationPCM;
