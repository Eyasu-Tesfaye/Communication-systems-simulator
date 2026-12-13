import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  Grid,
  Minimize2,
  RotateCcw,
  Info,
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
import { MathView } from '../../components/MathView';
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
  onPointerClick?: (
    normX: number,
    normY: number,
    canvasWidth: number,
    canvasHeight: number
  ) => void;
  onRenderCanvas: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => void;
  footerLegend?: React.ReactNode;
  caption?: React.ReactNode;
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
  onPointerClick,
  onRenderCanvas,
  footerLegend,
  caption,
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

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onPointerClick) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onPointerClick(normX, normY, rect.width, rect.height);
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
          onClick={onPointerClick ? handleClick : undefined}
          className={`absolute inset-0 w-full h-full block ${
            onPointerHover || onPointerClick ? 'cursor-crosshair touch-none' : ''
          }`}
          aria-label={ariaLabel}
        />
      </div>

      {footerLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
          {footerLegend}
        </div>
      )}

      {caption && (
        <div className="text-[11px] text-[#585651] leading-snug pt-1 border-t border-[#E6E4DD]/70">
          {caption}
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
  const [channelCount, setChannelCount] = useState<number>(1);
  const [showUniformRef, setShowUniformRef] = useState<boolean>(true);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Interactive inspection state
  const [hoveredWaveSampleIdx, setHoveredWaveSampleIdx] = useState<number | null>(null);
  const [hoveredTransferInputV, setHoveredTransferInputV] = useState<number | null>(null);
  const [pinnedTransferInputV, setPinnedTransferInputV] = useState<number | null>(null);
  const [hoveredTableSampleIdx, setHoveredTableSampleIdx] = useState<number | null>(null);
  const [selectedTableSampleIdx, setSelectedTableSampleIdx] = useState<number | null>(0);
  const [lastChangeNote, setLastChangeNote] = useState<string>(
    'Adjust any quantizer, companding, or signal control to see how step size, SQNR, and PCM bit rate respond.'
  );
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

    // Count reconstruction levels inside the low-amplitude zone |x| <= 0.25 * Vmax
    const lowZoneThresholdV = 0.25 * params.inputRangeV;
    const lowZoneLevelsActive = bins.filter(
      (b) => Math.abs(b.xRec) <= lowZoneThresholdV + 1e-9
    ).length;
    const lowZoneLevelsUniform = uniformBins.filter(
      (b) => Math.abs(b.xRec) <= lowZoneThresholdV + 1e-9
    ).length;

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
    const maxGranularErrorV = deltaV / 2;
    const theoreticalUniformRmsErrorV = deltaV / Math.sqrt(12);
    const bitsPerFrame = params.bitDepthNq * channelCount;
    const pcmBitRateBps = params.sampleRateHz * bitsPerFrame;
    const pcmBitRateKbps = pcmBitRateBps / 1000;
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
      lowZoneThresholdV,
      lowZoneLevelsActive,
      lowZoneLevelsUniform,
      bins,
      uniformBins,
      sigPower,
      noisePowerActive,
      fullScaleSqnrDb,
      theoreticalLoadedSqnrDb,
      measuredSqnrDb,
      uniformMeasuredSqnrDb,
      compandingGainDb,
      rmsErrorV,
      peakErrorV,
      maxGranularErrorV,
      theoreticalUniformRmsErrorV,
      bitsPerFrame,
      pcmBitRateBps,
      pcmBitRateKbps,
      bitDurationMs,
      samplePeriodMs,
      minChannelBwHz,
      isOverloaded,
      overloadPct,
    };
  }, [params, channelCount]);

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

  // Active highlighted sample (waveform hover > table hover > pinned selection > sample #0)
  const activeSampleIdx =
    hoveredWaveSampleIdx !== null
      ? hoveredWaveSampleIdx
      : hoveredTableSampleIdx !== null
      ? hoveredTableSampleIdx
      : selectedTableSampleIdx !== null
      ? selectedTableSampleIdx
      : 0;
  const highlightedSample =
    sampleStream[activeSampleIdx] ?? sampleStream[0];

  const handlePause = useCallback(() => {
    setPlaybackState('paused');
    setPhaseDisplayTick((t) => t + 1);
  }, []);

  const handleReset = useCallback(() => {
    animTimeRef.current = 0;
    setParams(DEFAULT_QUANTIZATION_PCM_PARAMS);
    setChannelCount(1);
    setShowUniformRef(true);
    setHoveredWaveSampleIdx(null);
    setHoveredTransferInputV(null);
    setPinnedTransferInputV(null);
    setHoveredTableSampleIdx(null);
    setSelectedTableSampleIdx(0);
    setLastChangeNote(
      'Reset to 3-bit uniform mid-tread PCM. Hover the plots or select a sample to inspect quantization.'
    );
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
    setPinnedTransferInputV(null);
    setHoveredTableSampleIdx(null);
    setSelectedTableSampleIdx(0);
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
      setLastChangeNote(
        'Full-Scale preset: Am matches ±Vmax with uniform steps; peak utilization maximizes SQNR without clipping.'
      );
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
      setLastChangeNote(
        'μ-Law Low preset: A weak 0.3 V signal uses dense steps near 0 V, boosting SQNR far above uniform quantization.'
      );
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
      setLastChangeNote(
        'Overload preset: Signal peak (2.9 V) exceeds ±2.0 V rails, clipping peaks and dropping SQNR sharply.'
      );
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

      // Decision boundaries & reconstruction level guides (when L <= 32)
      if (bins.length <= 32) {
        // Subtle vertical dashed decision boundaries across plot area
        ctx.strokeStyle = palette.gridMajor;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([2, 3]);
        for (let k = 1; k < bins.length; k++) {
          const tx = mapX(bins[k].xLow);
          ctx.beginPath();
          ctx.moveTo(tx, oy - half);
          ctx.lineTo(tx, oy + half);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // X-axis decision-threshold ticks & Y-axis quantization-level ticks
        ctx.strokeStyle = palette.terracotta;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.1;
        for (let k = 0; k < bins.length; k++) {
          const tx = mapX(bins[k].xLow);
          ctx.beginPath();
          ctx.moveTo(tx, oy - 3.5);
          ctx.lineTo(tx, oy + 3.5);
          ctx.stroke();

          const ly = mapY(bins[k].xRec);
          ctx.beginPath();
          ctx.moveTo(ox - 3.5, ly);
          ctx.lineTo(ox + 3.5, ly);
          ctx.stroke();
        }
        const txLast = mapX(bins[bins.length - 1].xHigh);
        ctx.beginPath();
        ctx.moveTo(txLast, oy - 3.5);
        ctx.lineTo(txLast, oy + 3.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Active probe value (transfer hover > pinned probe > active waveform/table sample)
      let probeX: number | null = hoveredTransferInputV ?? pinnedTransferInputV;
      let probeLabelPrefix = pinnedTransferInputV !== null && hoveredTransferInputV === null ? 'Pinned' : 'Probe';
      if (probeX === null) {
        const dt = 1 / p.sampleRateHz;
        const idx =
          hoveredWaveSampleIdx !== null
            ? hoveredWaveSampleIdx
            : hoveredTableSampleIdx !== null
            ? hoveredTableSampleIdx
            : selectedTableSampleIdx !== null
            ? selectedTableSampleIdx
            : 0;
        const t = idx * dt;
        probeX = p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + animTimeRef.current));
        probeLabelPrefix = `#${idx}`;
      }

      const qProbe =
        probeX !== null
          ? evaluateQuantizer(
              probeX,
              vmax,
              p.bitDepthNq,
              p.quantizerLaw,
              p.treadMode,
              p.compandingParam
            )
          : null;

      // Highlight active quantization bin [xLow, xHigh) before staircase stroke
      if (qProbe) {
        const activeBin = bins[qProbe.codeIndex];
        if (activeBin) {
          const bx0 = mapX(activeBin.xLow);
          const bx1 = mapX(activeBin.xHigh);
          ctx.fillStyle = palette.terracottaSoft;
          ctx.fillRect(bx0, oy - half, Math.max(1.5, bx1 - bx0), half * 2);
        }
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

      // Clear origin callout for Mid-Tread (0 V level) vs Mid-Rise (0 V decision boundary)
      if (p.treadMode === 'mid-tread') {
        const zeroBin = bins[Math.floor(bins.length / 2)];
        if (zeroBin) {
          ctx.strokeStyle = palette.emerald;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(mapX(zeroBin.xLow), oy);
          ctx.lineTo(mapX(zeroBin.xHigh), oy);
          ctx.stroke();
        }
        ctx.fillStyle = palette.emerald;
        ctx.beginPath();
        ctx.arc(ox, oy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('0V tread', ox + 6, oy + 12);
      } else {
        const lowerZero = bins[bins.length / 2 - 1];
        const upperZero = bins[bins.length / 2];
        if (lowerZero && upperZero) {
          ctx.strokeStyle = palette.amber;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(ox, mapY(lowerZero.xRec));
          ctx.lineTo(ox, mapY(upperZero.xRec));
          ctx.stroke();
        }
        ctx.fillStyle = palette.halo;
        ctx.strokeStyle = palette.amber;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ox, oy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = palette.amber;
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('0V riser', ox + 6, oy + 12);
      }

      if (probeX !== null && qProbe) {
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

        // Active reconstruction level marker on Y-axis
        ctx.fillStyle = palette.terracotta;
        ctx.beginPath();
        ctx.arc(ox, pyQ, 3, 0, Math.PI * 2);
        ctx.fill();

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
    [
      showUniformRef,
      hoveredTransferInputV,
      pinnedTransferInputV,
      hoveredWaveSampleIdx,
      hoveredTableSampleIdx,
      selectedTableSampleIdx,
    ]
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
          (hoveredWaveSampleIdx === null &&
            (hoveredTableSampleIdx === n ||
              (hoveredTableSampleIdx === null && selectedTableSampleIdx === n)));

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
          : hoveredTableSampleIdx !== null
          ? hoveredTableSampleIdx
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
    [hoveredWaveSampleIdx, hoveredTableSampleIdx, selectedTableSampleIdx]
  );

  // ==========================================================================
  // Uniform vs. Companded Level Distribution Painter
  // ==========================================================================
  const renderLevelComparison = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      palette: CanvasThemePalette
    ) => {
      const p = paramsRef.current;
      const vmax = p.inputRangeV;
      const padL = 78;
      const padR = 16;
      const padT = 20;
      const padB = 26;
      const plotW = Math.max(60, w - padL - padR);
      const mapX = (v: number) => padL + ((v + vmax) / (2 * vmax)) * plotW;

      const uniformBins = buildQuantizerBins(vmax, p.bitDepthNq, 'uniform', p.treadMode, 255);
      const activeBins = buildQuantizerBins(
        vmax,
        p.bitDepthNq,
        p.quantizerLaw,
        p.treadMode,
        p.compandingParam
      );

      const bandH = Math.max(30, (h - padT - padB - 28) / 2);
      const row1Y = padT + 14;
      const row2Y = row1Y + bandH + 18;

      // Low-amplitude highlight zone [-0.25*Vmax, +0.25*Vmax]
      const lowLeft = mapX(-0.25 * vmax);
      const lowRight = mapX(0.25 * vmax);
      ctx.fillStyle = 'rgba(5, 150, 105, 0.09)';
      ctx.fillRect(lowLeft, row1Y - 6, lowRight - lowLeft, bandH * 2 + 30);
      ctx.strokeStyle = palette.emerald;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(lowLeft, row1Y - 6);
      ctx.lineTo(lowLeft, row2Y + bandH + 4);
      ctx.moveTo(lowRight, row1Y - 6);
      ctx.lineTo(lowRight, row2Y + bandH + 4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      ctx.fillStyle = palette.emerald;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Low-Amp Zone (±${(0.25 * vmax).toFixed(2)}V)`,
        (lowLeft + lowRight) / 2,
        row1Y - 10
      );

      // Helper to draw one quantizer ruler
      const drawRuler = (
        bins: QuantizerBin[],
        yTop: number,
        label: string,
        subLabel: string,
        accentColor: string,
        softFillA: string,
        softFillB: string
      ) => {
        ctx.fillStyle = palette.ink;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(label, padL - 8, yTop + bandH / 2 - 2);
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText(subLabel, padL - 8, yTop + bandH / 2 + 10);

        // Draw bin bands & decision boundaries
        for (let k = 0; k < bins.length; k++) {
          const b = bins[k];
          const x0 = mapX(b.xLow);
          const x1 = mapX(b.xHigh);
          if (bins.length <= 64) {
            ctx.fillStyle = k % 2 === 0 ? softFillA : softFillB;
            ctx.fillRect(x0, yTop, Math.max(0.8, x1 - x0), bandH);
          }

          // Decision boundary line
          ctx.strokeStyle = accentColor;
          ctx.globalAlpha = bins.length <= 32 ? 0.65 : 0.3;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x0, yTop);
          ctx.lineTo(x0, yTop + bandH);
          ctx.stroke();
          ctx.globalAlpha = 1;

          // Reconstruction level marker
          if (bins.length <= 32) {
            const rx = mapX(b.xRec);
            ctx.fillStyle = accentColor;
            ctx.beginPath();
            ctx.arc(rx, yTop + bandH / 2, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Outer border
        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.strokeRect(padL, yTop, plotW, bandH);
      };

      const lowUniformCount = uniformBins.filter(
        (b) => Math.abs(b.xRec) <= 0.25 * vmax + 1e-9
      ).length;
      const lowActiveCount = activeBins.filter(
        (b) => Math.abs(b.xRec) <= 0.25 * vmax + 1e-9
      ).length;

      drawRuler(
        uniformBins,
        row1Y,
        'Uniform',
        `${lowUniformCount}/${uniformBins.length} low`,
        palette.slateBlue,
        'rgba(59, 103, 128, 0.08)',
        'rgba(59, 103, 128, 0.02)'
      );

      const activeLawLabel =
        p.quantizerLaw === 'mu-law'
          ? `μ-Law (${p.compandingParam.toFixed(0)})`
          : p.quantizerLaw === 'a-law'
          ? `A-Law (${p.compandingParam.toFixed(1)})`
          : 'Uniform';

      drawRuler(
        activeBins,
        row2Y,
        activeLawLabel,
        `${lowActiveCount}/${activeBins.length} low`,
        palette.terracotta,
        'rgba(200, 90, 50, 0.14)',
        'rgba(200, 90, 50, 0.03)'
      );

      // Signal Peak Bracket [-Am, +Am]
      const clampedAmp = Math.min(vmax, p.signalAmpV);
      const ampL = mapX(-clampedAmp);
      const ampR = mapX(clampedAmp);
      const bracketY = row2Y + bandH + 8;
      ctx.strokeStyle = p.signalAmpV > vmax ? palette.red : palette.blue;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ampL, bracketY - 3);
      ctx.lineTo(ampL, bracketY);
      ctx.lineTo(ampR, bracketY);
      ctx.lineTo(ampR, bracketY - 3);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`-${vmax.toFixed(1)}V`, padL, h - 5);
      ctx.textAlign = 'center';
      ctx.fillText('0V', mapX(0), h - 5);
      ctx.fillStyle = p.signalAmpV > vmax ? palette.red : palette.blue;
      ctx.fillText(
        p.signalAmpV > vmax
          ? `Signal ±${p.signalAmpV.toFixed(1)}V (clipped at ±${vmax.toFixed(1)}V)`
          : `Active Signal Span ±${p.signalAmpV.toFixed(1)}V`,
        (ampL + ampR) / 2,
        bracketY + 11
      );
      ctx.fillStyle = palette.inkMuted;
      ctx.textAlign = 'right';
      ctx.fillText(`+${vmax.toFixed(1)}V`, padL + plotW, h - 5);
    },
    []
  );

  // ==========================================================================
  // 4-Stage Companding Signal Chain Painter: x(t) -> F(x) -> Q_u[y] -> F^-1
  // ==========================================================================
  const renderCompandingChain = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      palette: CanvasThemePalette
    ) => {
      const p = paramsRef.current;
      const tOffset = animTimeRef.current;
      const vmax = p.inputRangeV;
      const levelsL = Math.pow(2, p.bitDepthNq);

      const padL = 38;
      const padR = 14;
      const padT = 20;
      const padB = 20;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(50, h - padT - padB);
      const midY = padT + plotH / 2;
      const maxNorm = Math.max(1.0, p.signalAmpV / vmax) * 1.08;
      const scaleY = (plotH / 2 - 4) / maxNorm;

      // Normalized ±1.0 full-scale rails
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, midY - scaleY);
      ctx.lineTo(w - padR, midY - scaleY);
      ctx.moveTo(padL, midY + scaleY);
      ctx.lineTo(w - padR, midY + scaleY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Zero axis
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();

      const steps = 200;

      // 1) Original normalized signal u(t) = x(t)/Vmax
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * WINDOW_DURATION_SEC;
        const u = (p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + tOffset))) / vmax;
        const px = padL + (t / WINDOW_DURATION_SEC) * plotW;
        const py = midY - u * scaleY;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // 2) Compressed signal y(t) = F(u_clipped(t)) (when companded)
      if (p.quantizerLaw !== 'uniform') {
        ctx.strokeStyle = palette.amber;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * WINDOW_DURATION_SEC;
          const u =
            (p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + tOffset))) / vmax;
          const yComp = compressNormalized(u, p.quantizerLaw, p.compandingParam);
          const px = padL + (t / WINDOW_DURATION_SEC) * plotW;
          const py = midY - yComp * scaleY;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      // Sampled 3) Uniformly quantized compressed Q_u[y] & 4) Expanded output x_hat / Vmax
      const dt = 1 / p.sampleRateHz;
      const nCount = Math.floor(WINDOW_DURATION_SEC * p.sampleRateHz) + 1;
      const chainSamples = Array.from({ length: nCount }, (_, n) => {
        const t = n * dt;
        const u = (p.signalAmpV * Math.sin(2 * Math.PI * p.signalFreqHz * (t + tOffset))) / vmax;
        const yComp = compressNormalized(u, p.quantizerLaw, p.compandingParam);
        const { yQuantized } = quantizeNormalizedValue(yComp, levelsL, p.treadMode);
        const xExp = expandNormalized(yQuantized, p.quantizerLaw, p.compandingParam);
        return { t, yQuantized, xExp };
      });

      if (p.quantizerLaw !== 'uniform') {
        ctx.strokeStyle = palette.slateBlue;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        for (let n = 0; n < chainSamples.length; n++) {
          const s = chainSamples[n];
          const x0 = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
          const x1 = Math.min(w - padR, padL + ((s.t + dt) / WINDOW_DURATION_SEC) * plotW);
          const py = midY - s.yQuantized * scaleY;
          if (n === 0) ctx.moveTo(x0, py);
          else ctx.lineTo(x0, py);
          if (x1 > x0) ctx.lineTo(x1, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 4) Expanded recovered quantized signal x_hat(t)/Vmax
      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let n = 0; n < chainSamples.length; n++) {
        const s = chainSamples[n];
        const x0 = padL + (s.t / WINDOW_DURATION_SEC) * plotW;
        const x1 = Math.min(w - padR, padL + ((s.t + dt) / WINDOW_DURATION_SEC) * plotW);
        const py = midY - s.xExp * scaleY;
        if (n === 0) ctx.moveTo(x0, py);
        else ctx.lineTo(x0, py);
        if (x1 > x0) ctx.lineTo(x1, py);
      }
      ctx.stroke();

      // Axis labels & top note
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('+1.0', padL - 4, midY - scaleY + 3);
      ctx.fillText('0', padL - 4, midY + 3);
      ctx.fillText('-1.0', padL - 4, midY + scaleY + 3);

      ctx.textAlign = 'left';
      ctx.fillText(
        p.quantizerLaw === 'uniform'
          ? 'Identity F(u)=u (select μ-Law or A-Law to see compression boost)'
          : `Compressor boosts small |u|, quantizer steps y, expander F⁻¹ restores x̂`,
        padL,
        13
      );
      ctx.textAlign = 'center';
      ctx.fillText('0.0s', padL, h - 4);
      ctx.fillText('0.5s', padL + plotW / 2, h - 4);
      ctx.fillText('1.0s', padL + plotW, h - 4);
    },
    []
  );

  const mapTransferNormXToVoltage = useCallback(
    (normX: number, canvasWidth: number, canvasHeight: number) => {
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
      return xVal >= -xSpan && xVal <= xSpan ? xVal : null;
    },
    [params.inputRangeV, params.signalAmpV]
  );

  // Pointer hover & click handlers mapping normalized canvas coordinates back to sample index / input V
  const handleTransferHover = useCallback(
    (normX: number | null, _normY: number | null, canvasWidth?: number, canvasHeight?: number) => {
      if (normX === null || !canvasWidth || !canvasHeight) {
        setHoveredTransferInputV(null);
        return;
      }
      setHoveredTransferInputV(mapTransferNormXToVoltage(normX, canvasWidth, canvasHeight));
    },
    [mapTransferNormXToVoltage]
  );

  const handleTransferClick = useCallback(
    (normX: number, _normY: number, canvasWidth: number, canvasHeight: number) => {
      const xVal = mapTransferNormXToVoltage(normX, canvasWidth, canvasHeight);
      if (xVal === null) return;
      setPinnedTransferInputV((prev) =>
        prev !== null && Math.abs(prev - xVal) < 0.05 ? null : xVal
      );
    },
    [mapTransferNormXToVoltage]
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
            onChange={(e) => {
              const nextNq = parseInt(e.target.value, 10);
              setParams((p) => ({ ...p, bitDepthNq: nextNq }));
              setLastChangeNote(
                `Bit depth n_q = ${nextNq} gives L = ${Math.pow(
                  2,
                  nextNq
                )} levels: each +1 bit doubles levels, halves Δ, and adds ~6.02 dB ideal SQNR.`
              );
            }}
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
            onChange={(e) => {
              const nextVmax = parseFloat(e.target.value);
              setParams((p) => ({ ...p, inputRangeV: nextVmax }));
              setLastChangeNote(
                nextVmax < params.signalAmpV
                  ? `Range ±${nextVmax.toFixed(1)} V is below peak A_m = ${params.signalAmpV.toFixed(
                      1
                    )} V, causing overload clipping.`
                  : `Range ±${nextVmax.toFixed(
                      1
                    )} V widens quantizer span (Δ = ${(
                      (2 * nextVmax) /
                      Math.pow(2, params.bitDepthNq)
                    ).toFixed(3)} V) with no overload clipping.`
              );
            }}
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
              onClick={() => {
                setParams((p) => ({
                  ...p,
                  quantizerLaw: law.id,
                  compandingParam: law.id === 'a-law' ? 87.6 : 255,
                }));
                setLastChangeNote(
                  law.id === 'uniform'
                    ? 'Uniform quantization spaces all L levels equally (constant step Δ across ±V_max).'
                    : law.id === 'mu-law'
                    ? 'μ-Law uses smooth logarithmic compression (μ = 255), packing fine steps near 0 V to protect weak signals.'
                    : 'A-Law uses a linear segment near 0 V (|u| < 1/A) and logarithmic curve above (A = 87.6).'
                );
              }}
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
                onChange={(e) => {
                  const nextComp = parseFloat(e.target.value);
                  setParams((p) => ({ ...p, compandingParam: nextComp }));
                  setLastChangeNote(
                    `Higher ${
                      params.quantizerLaw === 'mu-law' ? 'μ' : 'A'
                    } increases curvature, shrinking step size near 0 V while widening outer steps near ±V_max.`
                  );
                }}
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
              onClick={() => {
                setParams((p) => ({ ...p, treadMode: mode.id }));
                setLastChangeNote(
                  mode.id === 'mid-tread'
                    ? 'Mid-Tread places a horizontal level at 0 V (dead-zone tread), eliminating chatter on zero-value signals.'
                    : 'Mid-Rise places a vertical decision threshold at 0 V, splitting ±Δ/2 symmetrically around zero.'
                );
              }}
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
            onChange={(e) => {
              const nextAmp = parseFloat(e.target.value);
              setParams((p) => ({ ...p, signalAmpV: nextAmp }));
              setLastChangeNote(
                nextAmp > params.inputRangeV
                  ? `Overload! A_m = ${nextAmp.toFixed(1)} V exceeds ±${params.inputRangeV.toFixed(
                      1
                    )} V, clipping outer peaks.`
                  : nextAmp < 0.35 * params.inputRangeV
                  ? `Low loading (A_m = ${nextAmp.toFixed(
                      1
                    )} V): signal uses fewer uniform levels; companding strongly improves SQNR here.`
                  : `Signal peak A_m = ${nextAmp.toFixed(1)} V operates cleanly inside the granular region.`
              );
            }}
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
            onChange={(e) => {
              const nextFm = parseFloat(e.target.value);
              setParams((p) => ({ ...p, signalFreqHz: nextFm }));
              setLastChangeNote(
                `Signal frequency f_m = ${nextFm.toFixed(1)} Hz (Nyquist rate 2f_m = ${(
                  2 * nextFm
                ).toFixed(1)} Hz vs. f_s = ${params.sampleRateHz} Hz).`
              );
            }}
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
              setHoveredTableSampleIdx(null);
              setSelectedTableSampleIdx(0);
              setLastChangeNote(
                `Sampling at f_s = ${nextFs} Hz raises PCM bit rate linearly to ${
                  nextFs * params.bitDepthNq * channelCount
                } bps.`
              );
            }}
            className="w-full accent-[#059669] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-channels" className="text-[#585651] font-medium">
              Channels (C)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {channelCount} {channelCount === 1 ? '(Mono)' : channelCount === 2 ? '(Stereo)' : 'ch'}
            </span>
          </div>
          <input
            id="pcm-channels"
            type="range"
            min={1}
            max={8}
            step={1}
            value={channelCount}
            onChange={(e) => {
              const nextC = parseInt(e.target.value, 10);
              setChannelCount(nextC);
              setLastChangeNote(
                `Multiplexing C = ${nextC} channel${nextC > 1 ? 's' : ''} scales PCM bit rate to R_b = f_s × n × C = ${
                  params.sampleRateHz * params.bitDepthNq * nextC
                } bps.`
              );
            }}
            className="w-full accent-[#1A1917] cursor-pointer"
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
            {quantizerAnalysis.pcmBitRateBps} bps ({quantizerAnalysis.pcmBitRateKbps.toFixed(3)} kbps)
          </span>
        </div>
      </div>
    </div>
  );

  // ==========================================================================
  // Shared Plots + KPI + Codeword Workbench
  // ==========================================================================
  const serialBitstreamSamples = sampleStream.slice(0, 8);

  // Live Transfer Curve inspection state (for display strip beneath Q(x))
  const activeTransferInputV =
    hoveredTransferInputV ??
    pinnedTransferInputV ??
    highlightedSample?.val ??
    0;
  const activeTransferResult = evaluateQuantizer(
    activeTransferInputV,
    params.inputRangeV,
    params.bitDepthNq,
    params.quantizerLaw,
    params.treadMode,
    params.compandingParam
  );
  const activeTransferBin = quantizerAnalysis.bins[activeTransferResult.codeIndex];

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
            {quantizerAnalysis.pcmBitRateKbps.toFixed(3)} kbps · {channelCount}ch · B_min=
            {quantizerAnalysis.minChannelBwHz}Hz
          </div>
        </div>
      </div>

      {/* Live Parameter Feedback Strip */}
      <div className="bg-[#FAF9F6] border border-[#E6E4DD] rounded-lg px-3 py-2 flex items-start gap-2 text-[11.5px] text-[#484642]">
        <Info className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
        <span className="leading-snug">{lastChangeNote}</span>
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
            pinnedTransferInputV,
            hoveredWaveSampleIdx,
            hoveredTableSampleIdx,
            selectedTableSampleIdx,
            phaseDisplayTick,
          ]}
          isGridVisible={isGridVisible}
          registerLivePainter={registerLivePainter}
          onPointerHover={handleTransferHover}
          onPointerClick={handleTransferClick}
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
                <span className="inline-flex items-center gap-1">
                  <span
                    className={`w-2 h-2 rounded-full inline-block ${
                      params.treadMode === 'mid-tread' ? 'bg-[#059669]' : 'bg-[#D97706]'
                    }`}
                  />
                  {params.treadMode === 'mid-tread' ? '0V Tread' : '0V Riser'}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {pinnedTransferInputV !== null && (
                  <button
                    type="button"
                    onClick={() => setPinnedTransferInputV(null)}
                    className="text-[#C85A32] hover:underline cursor-pointer font-semibold"
                  >
                    Clear Pin
                  </button>
                )}
                <span>Hover or click to pin x</span>
              </span>
            </>
          }
          caption={
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono bg-[#FAF9F6] px-2 py-1 rounded border border-[#E6E4DD] tabular-nums">
                <span>
                  <span className="text-[#75736E]">x=</span>
                  <strong className="text-[#0284C7]">{activeTransferInputV.toFixed(3)}V</strong>
                </span>
                <span>
                  <span className="text-[#75736E]">Q(x)=</span>
                  <strong className="text-[#C85A32]">
                    {activeTransferResult.xQuantized.toFixed(3)}V
                  </strong>
                </span>
                <span>
                  <span className="text-[#75736E]">k=</span>
                  <strong className="text-[#1A1917]">{activeTransferResult.codeIndex}</strong> (
                  <strong className="text-[#059669]">{activeTransferResult.codeword}</strong>)
                </span>
                {activeTransferBin && (
                  <span>
                    <span className="text-[#75736E]">Bin:</span> [{activeTransferBin.xLow.toFixed(2)},{' '}
                    {activeTransferBin.xHigh.toFixed(2)}) · Δ_k={activeTransferBin.stepWidth.toFixed(3)}V
                  </span>
                )}
              </div>
              <p>
                Vertical dashed lines mark <strong>decision boundaries</strong>; horizontal steps
                and Y-axis ticks mark <strong>quantization levels</strong>.{' '}
                {params.treadMode === 'mid-tread'
                  ? 'Mid-tread puts a flat level at 0 V (quiet idle zone).'
                  : 'Mid-rise puts a decision step at 0 V, splitting ±Δ/2 around zero.'}
              </p>
            </div>
          }
        />

        <QuantizerPlotCanvas
          title="Quantized Waveform & Error e_q[n]"
          rightMeta={`±${params.inputRangeV.toFixed(1)}V Rail · fs=${params.sampleRateHz}Hz`}
          heightClass="h-64 sm:h-72"
          ariaLabel="Quantized signal and quantization error waveform"
          deps={[
            params,
            hoveredWaveSampleIdx,
            hoveredTableSampleIdx,
            selectedTableSampleIdx,
            phaseDisplayTick,
          ]}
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
          caption={
            <p>
              Sample-and-hold stairsteps <strong className="font-mono">Q[x]</strong> track{' '}
              <strong className="font-mono">x(t)</strong>, while stem height shows{' '}
              <strong className="font-mono">e_q[n] = Q[x] − x</strong>. Granular error stays near
              ±Δ/2; peaks beyond ±V_max clip and spike error.
            </p>
          }
        />
      </div>

      {/* Uniform vs. Companded Quantization Comparison + 4-Stage Chain */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <QuantizerPlotCanvas
          title="Uniform vs. Companded Level Spacing"
          rightMeta={`Low Zone: ${quantizerAnalysis.lowZoneLevelsUniform} Unif vs ${quantizerAnalysis.lowZoneLevelsActive} Active`}
          heightClass="h-48 sm:h-52"
          ariaLabel="Comparison of uniform equal step spacing and non-uniform companded step spacing"
          deps={[params]}
          isGridVisible={false}
          onRenderCanvas={renderLevelComparison}
          footerLegend={
            <>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#3B6780] inline-block" /> Uniform (Δ={quantizerAnalysis.deltaV.toFixed(3)}V)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#C85A32] inline-block" /> Active (Δ_min={quantizerAnalysis.minStepV.toFixed(3)}V)
                </span>
              </span>
              <span>{quantizerAnalysis.levelsL} total levels</span>
            </>
          }
          caption={
            <p>
              <strong>Uniform</strong> spacing keeps Δ constant everywhere.{' '}
              <strong>μ-law</strong> (smooth log) and <strong>A-law</strong> (linear below{' '}
              <span className="font-mono">1/A</span>, log above) pack more levels inside the green
              low-amplitude band, cutting error on quiet signals.
            </p>
          }
        />

        <QuantizerPlotCanvas
          title="4-Stage Companding Signal Chain"
          rightMeta={
            params.quantizerLaw === 'uniform'
              ? 'x(t) → Q_u → x̂(t)'
              : `x(t) → F(x) → Q_u[y] → F⁻¹(Q)`
          }
          heightClass="h-48 sm:h-52"
          ariaLabel="Four stage companding chain showing original, compressed, quantized, and expanded signals"
          deps={[params, phaseDisplayTick]}
          isGridVisible={isGridVisible}
          registerLivePainter={registerLivePainter}
          onRenderCanvas={renderCompandingChain}
          footerLegend={
            <>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#2563EB] inline-block" /> Original x/Vmax
                </span>
                {params.quantizerLaw !== 'uniform' && (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-0.5 bg-[#D97706] inline-block" /> Compressed y=F(x)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-0.5 bg-[#3B6780] inline-block" /> Quantized Q_u[y]
                    </span>
                  </>
                )}
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#C85A32] inline-block" /> Expanded x̂/Vmax
                </span>
              </span>
            </>
          }
          caption={
            <p>
              Companding boosts small inputs in <strong className="font-mono">y = F(x)</strong> so
              they cross many uniform quantizer steps, then applies the exact inverse{' '}
              <strong className="font-mono">F⁻¹</strong> at the receiver to restore linearity.
            </p>
          }
        />
      </div>

      {/* Quantization Error & SQNR Analysis + PCM Bit-Rate Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Quantization Error & SQNR Breakdown */}
        <div className="lg:col-span-7 bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4DD] pb-1.5">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
              Quantization Error &amp; SQNR Analysis
            </h2>
            <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
              P_sig={quantizerAnalysis.sigPower.toFixed(3)} · P_noise=
              {quantizerAnalysis.noisePowerActive.toExponential(2)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div className="p-2.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-0.5">
              <div className="font-mono font-bold text-[#1A1917]">1. Quantization &amp; Max Error</div>
              <p className="text-[#585651] leading-snug">
                Error <span className="font-mono font-semibold">e_q = Q[x] − x</span> is the
                rounding gap. Ideal uniform max granular error is{' '}
                <span className="font-mono font-semibold text-[#059669]">
                  Δ/2 = {quantizerAnalysis.maxGranularErrorV.toFixed(3)} V
                </span>
                ; observed peak is{' '}
                <span
                  className={`font-mono font-semibold ${
                    quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#C85A32]'
                  }`}
                >
                  {quantizerAnalysis.peakErrorV.toFixed(3)} V
                </span>
                .
              </p>
            </div>

            <div className="p-2.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-0.5">
              <div className="font-mono font-bold text-[#1A1917]">2. RMS Quantization Error</div>
              <p className="text-[#585651] leading-snug">
                Measured RMS error is{' '}
                <span className="font-mono font-semibold text-[#C85A32]">
                  {quantizerAnalysis.rmsErrorV.toFixed(4)} V
                </span>
                . For uniformly distributed error in [−Δ/2, +Δ/2], theory predicts{' '}
                <span className="font-mono font-semibold text-[#1A1917]">
                  Δ/√12 = {quantizerAnalysis.theoreticalUniformRmsErrorV.toFixed(4)} V
                </span>
                .
              </p>
            </div>

            <div className="p-2.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-1">
              <div className="font-mono font-bold text-[#1A1917]">3. Measured SQNR</div>
              <div className="text-[#1A1917]">
                <MathView math="\text{SQNR} = 10\log_{10}\!\left(\frac{P_{\text{signal}}}{P_{\text{noise}}}\right)" />
              </div>
              <p className="text-[#585651] leading-snug">
                Computed directly from the actual quantized cycle:{' '}
                <strong
                  className={`font-mono ${
                    quantizerAnalysis.isOverloaded ? 'text-[#DC2626]' : 'text-[#059669]'
                  }`}
                >
                  {quantizerAnalysis.measuredSqnrDb.toFixed(2)} dB
                </strong>
                .
              </p>
            </div>

            <div className="p-2.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] space-y-1">
              <div className="font-mono font-bold text-[#1A1917]">4. Ideal Full-Scale Formula</div>
              <div className="text-[#1A1917]">
                <MathView math="\text{SQNR} \approx 6.02\,n + 1.76\text{ dB}" />
              </div>
              <p className="text-[#585651] leading-snug">
                At n = {params.bitDepthNq} bits, ideal full-scale is{' '}
                <strong className="font-mono text-[#1A1917]">
                  {quantizerAnalysis.fullScaleSqnrDb.toFixed(2)} dB
                </strong>{' '}
                (loading-adjusted:{' '}
                <span className="font-mono">
                  {quantizerAnalysis.theoreticalLoadedSqnrDb.toFixed(1)} dB
                </span>
                ).
              </p>
            </div>
          </div>

          <div className="p-2.5 rounded border border-[#E6E4DD] bg-[#FBF4F0]/60 text-[11px] text-[#484642] leading-snug space-y-1">
            <div className="font-mono font-bold text-[#1A1917]">
              Why Measured ≠ Theoretical &amp; Key Assumptions of 6.02n + 1.76 dB
            </div>
            <p>
              The <strong>6.02n + 1.76 dB</strong> rule assumes: (1) a{' '}
              <strong>uniform</strong> quantizer (companding changes noise power), (2) a{' '}
              <strong>full-scale sinusoid</strong> (A_m = V_max, crest factor 3 dB; smaller A_m
              drops SQNR by <span className="font-mono">20 log₁₀(A_m/V_max)</span>), and (3){' '}
              <strong>no overload</strong> with error uniformly spread across [−Δ/2, +Δ/2] (breaks
              down at low bit depth n_q, when clipping occurs, or at the top bin of 2^n mid-tread).
            </p>
          </div>
        </div>

        {/* Right: Step-by-Step PCM Bit-Rate Calculator */}
        <div className="lg:col-span-5 bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs flex flex-col justify-between gap-2.5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4DD] pb-1.5">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
                PCM Bit-Rate Calculator
              </h2>
              <span className="text-[11px] font-mono font-semibold text-[#0284C7] tabular-nums">
                R_b = f_s × n × C
              </span>
            </div>

            {/* Channel Count Control */}
            <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-[#585651] font-semibold">Channels (C)</span>
                <span className="font-bold text-[#1A1917] tabular-nums">
                  {channelCount} {channelCount === 1 ? 'Mono' : channelCount === 2 ? 'Stereo' : 'TDM Ch'}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[1, 2, 4, 6, 8].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setChannelCount(ch);
                      setLastChangeNote(
                        `Channel count C = ${ch} scales PCM bit rate to R_b = ${params.sampleRateHz} × ${params.bitDepthNq} × ${ch} = ${
                          params.sampleRateHz * params.bitDepthNq * ch
                        } bps.`
                      );
                    }}
                    className={`py-1 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                      channelCount === ch
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-white border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                    }`}
                  >
                    {ch}ch
                  </button>
                ))}
              </div>
            </div>

            {/* Step-by-step calculation */}
            <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1.5 text-[11px] font-mono tabular-nums">
              <div className="flex justify-between text-[#585651]">
                <span>1. Parameters:</span>
                <span className="text-[#1A1917]">
                  f_s={params.sampleRateHz}Hz, n={params.bitDepthNq}b, C={channelCount}
                </span>
              </div>
              <div className="flex justify-between text-[#585651]">
                <span>2. Bits / frame (n × C):</span>
                <span className="text-[#1A1917] font-semibold">
                  {params.bitDepthNq} × {channelCount} = {quantizerAnalysis.bitsPerFrame} bits
                </span>
              </div>
              <div className="flex justify-between text-[#585651] pt-1 border-t border-[#E6E4DD]">
                <span>3. R_b = f_s × n × C:</span>
                <span className="text-[#0284C7] font-bold">
                  {params.sampleRateHz} × {params.bitDepthNq} × {channelCount} ={' '}
                  {quantizerAnalysis.pcmBitRateBps} bps
                </span>
              </div>
              <div className="flex justify-between items-baseline pt-1">
                <span className="text-[#75736E]">Output Rate:</span>
                <span className="text-sm font-bold text-[#C85A32]">
                  {quantizerAnalysis.pcmBitRateBps} bps ({quantizerAnalysis.pcmBitRateKbps.toFixed(3)}{' '}
                  kbps)
                </span>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-[#585651] leading-snug pt-1 border-t border-[#E6E4DD]/70">
            Each bit lasts{' '}
            <strong className="font-mono text-[#1A1917]">
              T_b = {quantizerAnalysis.bitDurationMs.toFixed(2)} ms
            </strong>
            , requiring minimum Nyquist baseband bandwidth{' '}
            <strong className="font-mono text-[#1A1917]">
              B_min = R_b/2 = {quantizerAnalysis.minChannelBwHz} Hz
            </strong>
            .
          </div>
        </div>
      </div>

      {/* PCM Binary Codeword Stream & Sample Inspector */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4DD] pb-1.5">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
            PCM Quantized Sample Codeword Stream
          </h2>
          <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
            R_b = {params.sampleRateHz} × {params.bitDepthNq} × {channelCount} ={' '}
            <strong className="text-[#0284C7]">{quantizerAnalysis.pcmBitRateBps} bps</strong> (
            {quantizerAnalysis.pcmBitRateKbps.toFixed(3)} kbps · T_s=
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
            {params.bitDepthNq}-bit/sample · click word or row to inspect
          </span>
        </div>

        {/* Selected Sample & Binary Codeword Inspector */}
        {highlightedSample && (
          <div className="p-2.5 bg-[#FBF4F0]/70 rounded border border-[#C85A32]/25 grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums">
            <div>
              <div className="text-[9.5px] uppercase text-[#75736E]">
                Sample #{highlightedSample.n} ({(highlightedSample.t * 1000).toFixed(1)} ms)
              </div>
              <div className="font-bold text-[#0284C7]">
                x = {highlightedSample.val.toFixed(3)} V
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase text-[#75736E]">Quantization Level</div>
              <div className="font-bold text-[#C85A32]">
                Q[x] = {highlightedSample.xQuantized.toFixed(3)} V
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase text-[#75736E]">Decimal Index</div>
              <div className="font-bold text-[#1A1917]">
                k = {highlightedSample.codeIndex} / {quantizerAnalysis.levelsL - 1}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase text-[#75736E]">Binary Codeword</div>
              <div className="font-bold text-[#059669] tracking-wider">
                {highlightedSample.codeword}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase text-[#75736E]">Quantization Error</div>
              <div
                className={`font-bold ${
                  highlightedSample.isOverloaded ? 'text-[#DC2626]' : 'text-[#585651]'
                }`}
              >
                {highlightedSample.error >= 0 ? '+' : ''}
                {highlightedSample.error.toFixed(3)} V
              </div>
            </div>
          </div>
        )}

        {/* Sample Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px] font-mono tabular-nums">
            <thead>
              <tr className="text-[#75736E] border-b border-[#E6E4DD]">
                <th className="py-1.5 pr-3">Sample n</th>
                <th className="py-1.5 pr-3">t (ms)</th>
                <th className="py-1.5 pr-3">x(nT_s)</th>
                <th className="py-1.5 pr-3">Index k</th>
                <th className="py-1.5 pr-3">Level Q[x]</th>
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
                    onClick={() => setSelectedTableSampleIdx(row.n)}
                    onMouseEnter={() => setHoveredTableSampleIdx(row.n)}
                    onMouseLeave={() => setHoveredTableSampleIdx(null)}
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
              pinnedTransferInputV,
              hoveredWaveSampleIdx,
              hoveredTableSampleIdx,
              selectedTableSampleIdx,
              phaseDisplayTick,
            ]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onPointerHover={handleTransferHover}
            onPointerClick={handleTransferClick}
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
            deps={[
              params,
              hoveredWaveSampleIdx,
              hoveredTableSampleIdx,
              selectedTableSampleIdx,
              phaseDisplayTick,
            ]}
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
        )}\\text{ dB}, \\quad R_b = f_s n_q C`
      : params.quantizerLaw === 'a-law'
      ? `F_A(u) = \\begin{cases} \\frac{A|u|}{1 + \\ln A}, & |u| < \\frac{1}{A} \\\\ \\frac{1 + \\ln(A|u|)}{1 + \\ln A}, & \\frac{1}{A} \\le |u| \\le 1 \\end{cases}, \\quad R_b = f_s n_q C`
      : `\\text{SQNR}_{\\text{dB}} = 6.02\\, n_q + 1.76 + 20\\log_{10}\\!\\left(\\frac{A_m}{V_{\\max}}\\right), \\quad \\Delta = \\frac{2V_{\\max}}{2^{n_q}}, \\quad R_b = f_s n_q C`;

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
        : `Inside the granular region (A_m ≤ V_max), uniform error stays bounded near ±Δ/2 = ±${(
            quantizerAnalysis.deltaV / 2
          ).toFixed(3)} V, producing R_b = ${params.sampleRateHz} × ${params.bitDepthNq} × ${channelCount} = ${
            quantizerAnalysis.pcmBitRateBps
          } bps (${quantizerAnalysis.pcmBitRateKbps.toFixed(3)} kbps).`,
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
