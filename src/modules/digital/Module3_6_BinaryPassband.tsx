import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Home,
  ChevronRight,
  Shuffle,
  RotateCcw,
  SlidersHorizontal,
  Play,
  BookOpen,
  BarChart3,
  Radio,
  Crosshair,
  Activity,
  Trash2,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabProps } from './types';
import { MathView } from '../../components/MathView';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';
import {
  BinaryPassbandScheme,
  BinaryPassbandTab,
  ControllerPosition,
  WaveformPulseShape,
  WaveformViewMode,
  DEFAULT_BITSTREAM,
  RC_ROLLOFF_ALPHA,
  RawNoiseSample,
  MonteCarloPoint,
  SCHEME_COMPARISON_TABLE,
  sanitizeBinaryBits,
  generateRandomBitstream,
  computePassbandWaveforms,
  computePassbandSpectra,
  computeDetectionAnalytics,
  createRawNoiseBurst,
  projectScatterSamples,
  evaluateSequenceDetection,
  theoreticalBerBpsk,
  theoreticalBerBfskCoherent,
  theoreticalBerOookCoherent,
  runMonteCarloBerPoint,
  randNormal,
} from './binaryPassbandEngine';
import {
  drawTimeDomainStack,
  drawPassbandSpectrum,
  drawDetectionConstellation,
  drawDecisionStatisticStrip,
  drawBerWaterfallChart,
  drawEnergyEfficiencyProofCanvas,
} from './binaryPassbandPlots';

// ============================================================================
// Reusable High-DPI Canvas Card (Supports Locked Side-by-Side Flex Heights,
// Full-Screen Expand/Collapse, and Direct Mouse/Touch Zoom & Pan when Expanded)
// ============================================================================

interface CanvasCameraTransform {
  scale: number;
  tx: number;
  ty: number;
}

const IDENTITY_TRANSFORM: CanvasCameraTransform = { scale: 1, tx: 0, ty: 0 };
const MAX_EXPANDED_ZOOM = 12;

function clampTransform(
  scale: number,
  tx: number,
  ty: number,
  width: number,
  height: number
): CanvasCameraTransform {
  const clampedScale = Math.min(MAX_EXPANDED_ZOOM, Math.max(1, scale));
  if (clampedScale <= 1.005 || width <= 0 || height <= 0) {
    return IDENTITY_TRANSFORM;
  }
  const minTx = width * (1 - clampedScale);
  const minTy = height * (1 - clampedScale);
  return {
    scale: clampedScale,
    tx: Math.min(0, Math.max(minTx, tx)),
    ty: Math.min(0, Math.max(minTy, ty)),
  };
}

interface PassbandPlotCardProps {
  title: string;
  subtitle?: string;
  rightMeta?: string;
  ariaLabel: string;
  deps: unknown[];
  isSideBySide: boolean;
  sideFlexClass: string;
  stackedHeightClass: string;
  onRenderCanvas: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => void;
  bottomSlot?: React.ReactNode;
  footerLegend?: React.ReactNode;
}

const PassbandPlotCard: React.FC<PassbandPlotCardProps> = ({
  title,
  subtitle,
  rightMeta,
  ariaLabel,
  deps,
  isSideBySide,
  sideFlexClass,
  stackedHeightClass,
  onRenderCanvas,
  bottomSlot,
  footerLegend,
}) => {
  const { isDark } = useTheme();
  const [isExpanded, setIsExpanded] = useState(false);
  const [transform, setTransform] = useState<CanvasCameraTransform>(IDENTITY_TRANSFORM);
  const [isPanning, setIsPanning] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const renderRef = useRef(onRenderCanvas);
  renderRef.current = onRenderCanvas;
  const transformRef = useRef<CanvasCameraTransform>(transform);
  transformRef.current = transform;

  const isZoomed = transform.scale > 1.005;

  const resetZoomPan = useCallback(() => {
    setTransform(IDENTITY_TRANSFORM);
  }, []);

  const handleExpand = useCallback(() => {
    setTransform(IDENTITY_TRANSFORM);
    setIsExpanded(true);
  }, []);

  const handleCollapse = useCallback(() => {
    setIsExpanded(false);
    setTransform(IDENTITY_TRANSFORM);
    setIsPanning(false);
  }, []);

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
    const cam = isExpanded
      ? clampTransform(
          transformRef.current.scale,
          transformRef.current.tx,
          transformRef.current.ty,
          width,
          height
        )
      : IDENTITY_TRANSFORM;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    if (cam.scale > 1.005) {
      ctx.translate(cam.tx, cam.ty);
      ctx.scale(cam.scale, cam.scale);
    }
    renderRef.current(ctx, width, height, palette, isDark);
    ctx.restore();
  }, [isDark, isExpanded]);

  useEffect(() => {
    paint();
    const rafId = window.requestAnimationFrame(() => paint());
    return () => window.cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint, isExpanded, transform, ...deps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => paint());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paint, isExpanded]);

  // Lock page scroll & handle Escape key while expanded
  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCollapse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isExpanded, handleCollapse]);

  // Direct wheel/trackpad & touch pinch/pan gestures active ONLY while expanded
  useEffect(() => {
    if (!isExpanded) return;
    const el = stageRef.current;
    if (!el) return;

    const touchState = {
      mode: 'none' as 'none' | 'pan' | 'pinch',
      startClientX: 0,
      startClientY: 0,
      startDist: 1,
      startMidX: 0,
      startMidY: 0,
      startTransform: IDENTITY_TRANSFORM,
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const clampedDelta = Math.max(-160, Math.min(160, e.deltaY));
      const sensitivity = e.ctrlKey ? 0.011 : 0.0022;
      const factor = Math.exp(-clampedDelta * sensitivity);

      setTransform((cur) => {
        const nextScale = Math.min(MAX_EXPANDED_ZOOM, Math.max(1, cur.scale * factor));
        const worldX = (mx - cur.tx) / cur.scale;
        const worldY = (my - cur.ty) / cur.scale;
        const nextTx = mx - worldX * nextScale;
        const nextTy = my - worldY * nextScale;
        return clampTransform(nextScale, nextTx, nextTy, rect.width, rect.height);
      });
    };

    const onTouchStart = (e: TouchEvent) => {
      const rect = el.getBoundingClientRect();
      if (e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
        touchState.mode = 'pinch';
        touchState.startDist = dist;
        touchState.startMidX = midX;
        touchState.startMidY = midY;
        touchState.startTransform = transformRef.current;
      } else if (e.touches.length === 1 && transformRef.current.scale > 1.005) {
        touchState.mode = 'pan';
        touchState.startClientX = e.touches[0].clientX;
        touchState.startClientY = e.touches[0].clientY;
        touchState.startTransform = transformRef.current;
      } else {
        touchState.mode = 'none';
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (touchState.mode === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const curMidX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const curMidY = (t0.clientY + t1.clientY) / 2 - rect.top;

        const st = touchState.startTransform;
        const nextScale = Math.min(
          MAX_EXPANDED_ZOOM,
          Math.max(1, st.scale * (dist / touchState.startDist))
        );
        const worldX = (touchState.startMidX - st.tx) / st.scale;
        const worldY = (touchState.startMidY - st.ty) / st.scale;
        const nextTx = curMidX - worldX * nextScale;
        const nextTy = curMidY - worldY * nextScale;

        setTransform(clampTransform(nextScale, nextTx, nextTy, rect.width, rect.height));
      } else if (touchState.mode === 'pan' && e.touches.length === 1) {
        e.preventDefault();
        const dx = e.touches[0].clientX - touchState.startClientX;
        const dy = e.touches[0].clientY - touchState.startClientY;
        const st = touchState.startTransform;
        setTransform(clampTransform(st.scale, st.tx + dx, st.ty + dy, rect.width, rect.height));
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 1 && transformRef.current.scale > 1.005) {
        touchState.mode = 'pan';
        touchState.startClientX = e.touches[0].clientX;
        touchState.startClientY = e.touches[0].clientY;
        touchState.startTransform = transformRef.current;
      } else {
        touchState.mode = 'none';
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isExpanded]);

  // Mouse drag-to-pan when expanded & zoomed
  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isExpanded || e.button !== 0 || transformRef.current.scale <= 1.005) return;
    const el = stageRef.current;
    if (!el) return;

    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startTransform = transformRef.current;
    setIsPanning(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      setTransform(
        clampTransform(
          startTransform.scale,
          startTransform.tx + dx,
          startTransform.ty + dy,
          rect.width,
          rect.height
        )
      );
    };

    const onMouseUp = () => {
      setIsPanning(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const renderCardContent = (expanded: boolean) => (
    <div
      className={
        expanded
          ? 'w-full h-full bg-white rounded-xl border border-[#E6E4DD] shadow-2xl p-4 sm:p-5 flex flex-col gap-2.5 overflow-hidden'
          : `bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-3.5 shadow-xs flex flex-col gap-2 min-w-0 ${
              isSideBySide ? `${sideFlexClass} lg:min-h-0 lg:overflow-hidden` : ''
            }`
      }
      onClick={expanded ? (e) => e.stopPropagation() : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2
            className={`${
              expanded ? 'text-sm' : 'text-xs'
            } font-mono font-bold tracking-wide text-[#1A1917] truncate`}
          >
            {title}
          </h2>
          {subtitle && (
            <span
              className={`text-[11px] font-mono text-[#75736E] truncate ${
                expanded ? 'hidden md:inline' : 'hidden sm:inline'
              }`}
            >
              {subtitle}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {rightMeta && (
            <span className="text-[11px] font-mono text-[#585651] tabular-nums shrink-0">
              {rightMeta}
            </span>
          )}
          {expanded && isZoomed && (
            <button
              type="button"
              onClick={resetZoomPan}
              title="Reset zoom and pan (or double-click diagram)"
              aria-label="Reset zoom and pan"
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold bg-[#FBF4F0] text-[#C85A32] border border-[#C85A32]/30 hover:bg-[#C85A32] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{transform.scale.toFixed(1)}× · Reset</span>
            </button>
          )}
          {expanded ? (
            <button
              type="button"
              onClick={handleCollapse}
              title="Collapse diagram"
              aria-label="Collapse diagram"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold bg-[#1A1917] text-white border border-[#1A1917] hover:bg-[#C85A32] hover:border-[#C85A32] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Collapse</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExpand}
              title="Expand diagram"
              aria-label="Expand diagram"
              className="p-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#585651] hover:text-[#C85A32] hover:border-[#C85A32]/40 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={expanded ? stageRef : undefined}
        onMouseDown={expanded ? handleStageMouseDown : undefined}
        onDoubleClick={expanded && isZoomed ? resetZoomPan : undefined}
        className={`relative w-full ${
          expanded
            ? `flex-1 min-h-0 select-none touch-none ${
                isPanning ? 'cursor-grabbing' : isZoomed ? 'cursor-grab' : 'cursor-default'
              }`
            : isSideBySide
            ? 'h-52 lg:flex-1 lg:min-h-[120px]'
            : stackedHeightClass
        } bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full block"
          aria-label={ariaLabel}
        />
      </div>

      {bottomSlot && <div className="shrink-0">{bottomSlot}</div>}

      {footerLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#585651] shrink-0 pt-0.5">
          {footerLegend}
        </div>
      )}

      {expanded && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#75736E] pt-1 border-t border-[#E6E4DD]/80 shrink-0">
          <span>Scroll or pinch to zoom · Drag to pan when zoomed · Double-click to reset</span>
          <span>Press Esc or click backdrop to collapse</span>
        </div>
      )}
    </div>
  );

  if (isExpanded && typeof document !== 'undefined') {
    return (
      <>
        <div
          className={`bg-[#FAF9F6]/70 rounded-lg border border-dashed border-[#D9D7CE] p-3 sm:p-3.5 flex flex-col items-center justify-center gap-2 text-center min-w-0 ${
            isSideBySide ? `${sideFlexClass} lg:min-h-0` : stackedHeightClass
          }`}
        >
          <span className="text-xs font-mono font-semibold text-[#75736E]">
            {title} — Expanded Full Screen
          </span>
          <button
            type="button"
            onClick={handleCollapse}
            title="Collapse diagram"
            aria-label="Collapse diagram"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold bg-white text-[#1A1917] border border-[#E6E4DD] hover:border-[#C85A32]/40 hover:text-[#C85A32] transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Collapse diagram</span>
          </button>
        </div>

        {createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${title} expanded view`}
            className="fixed inset-0 z-50 bg-[#1A1917]/55 backdrop-blur-[2px] p-3 sm:p-5 flex items-center justify-center"
            onClick={handleCollapse}
          >
            {renderCardContent(true)}
          </div>,
          document.body
        )}
      </>
    );
  }

  return renderCardContent(false);
};

// ============================================================================
// Formatting Helpers
// ============================================================================

function formatBer(val: number): string {
  if (val <= 0) return '0';
  if (val < 1e-4) return val.toExponential(2);
  return val.toFixed(5);
}

function createSequenceNoise(len = 16): Array<{ n1: number; n2: number }> {
  return Array.from({ length: len }, () => ({
    n1: randNormal(),
    n2: randNormal(),
  }));
}

// ============================================================================
// Main Module 3.6 Component
// ============================================================================

export const Module3_6_BinaryPassband: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[5];
  const prevDigital = DIGITAL_MODULES[4];
  const firstDigital = DIGITAL_MODULES[0];

  // Top-level navigation & 4-position layout switcher (defaulting to "Bars: Right")
  const [activeTab, setActiveTab] = useState<BinaryPassbandTab>('waveforms');
  const [controllerPos, setControllerPos] = useState<ControllerPosition>('right');

  // Shared Interactive Binary Bitstream (8 to 16 bits, default "10110010")
  const [bitstream, setBitstream] = useState<string>(DEFAULT_BITSTREAM);
  const [bitstreamInput, setBitstreamInput] = useState<string>(DEFAULT_BITSTREAM);

  // Sub-Tab 1 Controls: Waveforms & Passband Spectra
  const [viewMode, setViewMode] = useState<WaveformViewMode>('all');
  const [carrierAmpV, setCarrierAmpV] = useState<number>(2.0);
  const [carrierCyclesPerBit, setCarrierCyclesPerBit] = useState<number>(4);
  const [bfskDeltaFOverRb, setBfskDeltaFOverRb] = useState<number>(1.5);
  const [pulseShape, setPulseShape] = useState<WaveformPulseShape>('rect');

  // Sub-Tab 2 Controls: Detection & AWGN Constellation
  const [detScheme, setDetScheme] = useState<BinaryPassbandScheme>('bpsk');
  const [detEbN0Db, setDetEbN0Db] = useState<number>(7.0);
  const [ookThresholdOffset, setOokThresholdOffset] = useState<number>(0.0); // Offset from 0.5*A
  const [rawScatterBurst, setRawScatterBurst] = useState<RawNoiseSample[]>(() =>
    createRawNoiseBurst(200, 0)
  );
  const [seqNoise, setSeqNoise] = useState<Array<{ n1: number; n2: number }>>(() =>
    createSequenceNoise(16)
  );

  // Sub-Tab 3 Controls: Waterfall BER Curve & Monte Carlo
  const [berEbN0Db, setBerEbN0Db] = useState<number>(7.0);
  const [showBfskRef, setShowBfskRef] = useState<boolean>(true);
  const [showOokRef, setShowOokRef] = useState<boolean>(true);
  const [showGainBracket, setShowGainBracket] = useState<boolean>(true);
  const [monteCarloPoints, setMonteCarloPoints] = useState<MonteCarloPoint[]>([]);

  // --------------------------------------------------------------------------
  // Shared Bitstream Handlers (8 to 16 bits)
  // --------------------------------------------------------------------------
  const handleBitstreamChange = (raw: string) => {
    const cleaned = raw.replace(/[^01]/g, '').slice(0, 16);
    setBitstreamInput(cleaned);
    if (cleaned.length >= 8) {
      setBitstream(cleaned);
    }
  };

  const handleBitstreamBlur = () => {
    const valid = sanitizeBinaryBits(bitstreamInput, bitstream);
    setBitstreamInput(valid);
    setBitstream(valid);
  };

  const handleRandomizeBits = (targetLen?: number) => {
    const len = targetLen ?? Math.max(8, Math.min(16, bitstream.length));
    const next = generateRandomBitstream(len);
    setBitstream(next);
    setBitstreamInput(next);
    setSeqNoise(createSequenceNoise(16));
  };

  const handleToggleBit = (index: number) => {
    if (index < 0 || index >= bitstream.length) return;
    const flipped =
      bitstream.slice(0, index) +
      (bitstream[index] === '1' ? '0' : '1') +
      bitstream.slice(index + 1);
    setBitstream(flipped);
    setBitstreamInput(flipped);
  };

  // --------------------------------------------------------------------------
  // Sub-Tab 1 Derived Simulation Data
  // --------------------------------------------------------------------------
  const waveformData = useMemo(
    () =>
      computePassbandWaveforms(
        bitstream,
        carrierAmpV,
        carrierCyclesPerBit,
        bfskDeltaFOverRb,
        pulseShape
      ),
    [bitstream, carrierAmpV, carrierCyclesPerBit, bfskDeltaFOverRb, pulseShape]
  );

  const spectrumData = useMemo(
    () => computePassbandSpectra(bitstream, carrierAmpV, bfskDeltaFOverRb, pulseShape),
    [bitstream, carrierAmpV, bfskDeltaFOverRb, pulseShape]
  );

  // --------------------------------------------------------------------------
  // Sub-Tab 2 Derived Simulation Data
  // --------------------------------------------------------------------------
  const detAnalytics = useMemo(
    () => computeDetectionAnalytics(detScheme, detEbN0Db, ookThresholdOffset),
    [detScheme, detEbN0Db, ookThresholdOffset]
  );

  const scatterSamples = useMemo(
    () => projectScatterSamples(rawScatterBurst, detScheme, detAnalytics),
    [rawScatterBurst, detScheme, detAnalytics]
  );

  const scatterErrorCount = useMemo(
    () => scatterSamples.reduce((acc, s) => acc + (s.isError ? 1 : 0), 0),
    [scatterSamples]
  );

  const sequenceItems = useMemo(
    () => evaluateSequenceDetection(bitstream, seqNoise, detScheme, detAnalytics),
    [bitstream, seqNoise, detScheme, detAnalytics]
  );

  const sequenceErrorCount = useMemo(
    () => sequenceItems.reduce((acc, item) => acc + (item.isError ? 1 : 0), 0),
    [sequenceItems]
  );

  const handleTransmitBurst = () => {
    setRawScatterBurst((prev) => {
      const nextChunk = createRawNoiseBurst(200, prev.length);
      const combined = [...prev, ...nextChunk];
      return combined.length > 2000 ? combined.slice(combined.length - 2000) : combined;
    });
    setSeqNoise(createSequenceNoise(16));
  };

  const handleResetDetection = () => {
    setDetEbN0Db(7.0);
    setOokThresholdOffset(0.0);
    setRawScatterBurst(createRawNoiseBurst(200, 0));
    setSeqNoise(createSequenceNoise(16));
  };

  // --------------------------------------------------------------------------
  // Sub-Tab 3 Derived Simulation Data
  // --------------------------------------------------------------------------
  const berMetrics = useMemo(() => {
    const lin = Math.pow(10, berEbN0Db / 10);
    const argBpsk = Math.sqrt(2 * lin);
    const pbBpsk = theoreticalBerBpsk(berEbN0Db);
    const pbBfsk = theoreticalBerBfskCoherent(berEbN0Db);
    const pbOok = theoreticalBerOookCoherent(berEbN0Db, 0.5);
    const errorReductionRatio = pbBpsk > 0 ? pbBfsk / pbBpsk : 1;
    return { lin, argBpsk, pbBpsk, pbBfsk, pbOok, errorReductionRatio };
  }, [berEbN0Db]);

  const handleRunMonteCarlo = () => {
    const nextPt = runMonteCarloBerPoint(berEbN0Db, 10000, monteCarloPoints.length + 1);
    setMonteCarloPoints((prev) => [...prev.slice(-14), nextPt]);
  };

  const handleResetWaveforms = () => {
    setBitstream(DEFAULT_BITSTREAM);
    setBitstreamInput(DEFAULT_BITSTREAM);
    setViewMode('all');
    setCarrierAmpV(2.0);
    setCarrierCyclesPerBit(4);
    setBfskDeltaFOverRb(1.5);
    setPulseShape('rect');
  };

  const isSideBySide = controllerPos === 'left' || controllerPos === 'right';

  // --------------------------------------------------------------------------
  // Shared Bitstream Control Panel (used in Sub-Tab 1 & Sub-Tab 2)
  // --------------------------------------------------------------------------
  const sharedBitstreamCard = (
    <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Shared Binary Bitstream</span>
        </span>
        <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
          {bitstream.length} bits · Click any bit to flip
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="numeric"
          spellCheck={false}
          value={bitstreamInput}
          onChange={(e) => handleBitstreamChange(e.target.value)}
          onBlur={handleBitstreamBlur}
          placeholder="8–16 bits (e.g. 10110010)"
          aria-label="Editable 8 to 16 bit binary sequence"
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs font-bold tracking-[0.18em] text-[#1A1917] focus:outline-none focus:border-[#C85A32] tabular-nums"
        />
        <button
          type="button"
          onClick={() => handleRandomizeBits()}
          className="px-2.5 py-1.5 rounded-md border border-[#C85A32]/35 bg-[#FBF4F0] hover:bg-[#C85A32] text-[#C85A32] hover:text-white text-xs font-mono font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5" />
          <span>Randomize Bits</span>
        </button>
      </div>

      {bitstreamInput.length < 8 && (
        <p className="text-[11px] font-mono text-[#D97706]">
          Enter 8 to 16 binary digits (0 or 1); active simulation holds {bitstream.length} bits until 8+ digits are entered.
        </p>
      )}

      {/* Interactive Bit Toggle Strip + Quick Length Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center gap-1">
          {bitstream.split('').map((bitChar, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleToggleBit(idx)}
              aria-label={`Flip bit ${idx} (currently ${bitChar})`}
              className={`w-6 h-6 rounded font-mono text-[11px] font-bold transition-colors cursor-pointer border ${
                bitChar === '1'
                  ? 'bg-[#1A1917] text-white border-[#1A1917] hover:bg-[#C85A32] hover:border-[#C85A32]'
                  : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:border-[#C85A32] hover:text-[#1A1917]'
              }`}
            >
              {bitChar}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#75736E]">
          <span>Len:</span>
          {[8, 12, 16].map((len) => (
            <button
              key={len}
              type="button"
              onClick={() => handleRandomizeBits(len)}
              className={`px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                bitstream.length === len
                  ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {len}b
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  // ==========================================================================
  // SUB-TAB 1: Waveforms & Passband Spectra (BASK, BFSK, BPSK)
  // ==========================================================================
  const renderSubTab1 = () => {
    const graphsColumn = (
      <div
        className={
          isSideBySide ? 'flex flex-col gap-3 lg:h-full lg:overflow-hidden' : 'flex flex-col gap-4'
        }
      >
        <PassbandPlotCard
          title="Synchronized Time-Domain Waveform Stack"
          subtitle={
            viewMode === 'all'
              ? 'NRZ b[k] + BASK/OOK + BFSK + BPSK'
              : `Single Scheme Focus: ${viewMode.toUpperCase()}`
          }
          rightMeta={`A=${carrierAmpV.toFixed(1)}V · fc=${carrierCyclesPerBit}Rb · Δf=${bfskDeltaFOverRb.toFixed(1)}Rb`}
          ariaLabel="Synchronized time-domain waveforms for baseband NRZ, BASK/OOK, BFSK, and BPSK"
          deps={[waveformData, viewMode, carrierAmpV, pulseShape]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[58_1_0%]"
          stackedHeightClass={viewMode === 'all' ? 'h-[360px]' : 'h-[280px]'}
          onRenderCanvas={(ctx, w, h, palette) =>
            drawTimeDomainStack(ctx, w, h, palette, waveformData, viewMode, carrierAmpV, pulseShape)
          }
          footerLegend={
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#2563EB] inline-block" />
                  <span>BASK/OOK (ON/OFF)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#D97706] inline-block" />
                  <span>BFSK (Constant Env, f₀/f₁)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#059669] inline-block" />
                  <span>BPSK (180° Phase Reversals)</span>
                </span>
              </div>
              <span className="tabular-nums text-[#75736E]">
                Pulse: {pulseShape === 'rect' ? 'Rectangular' : `Raised Cosine (α=${RC_ROLLOFF_ALPHA})`}
              </span>
            </>
          }
        />

        <PassbandPlotCard
          title="Passband Magnitude Spectrum |S(f)|"
          subtitle="Centered around carrier f_c"
          rightMeta={`f₀=${waveformData.f0CyclesPerBit.toFixed(1)}Rb · f₁=${waveformData.f1CyclesPerBit.toFixed(1)}Rb`}
          ariaLabel="Passband magnitude spectrum centered around carrier frequency fc"
          deps={[spectrumData, viewMode, bfskDeltaFOverRb, pulseShape]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[42_1_0%]"
          stackedHeightClass="h-[245px]"
          onRenderCanvas={(ctx, w, h, palette) =>
            drawPassbandSpectrum(ctx, w, h, palette, spectrumData, viewMode, bfskDeltaFOverRb, pulseShape)
          }
          footerLegend={
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#2563EB]">BASK: Sinc + Discrete Carrier Line at f_c</span>
                <span className="text-[#059669]">BPSK: Suppressed Carrier</span>
                <span className="text-[#D97706]">BFSK: Dual Lobes at f_c ± Δf</span>
              </div>
            </>
          }
        />
      </div>
    );

    const viewAndParamsCard = (
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
          <span className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Modulation Controls</span>
          </span>
          <button
            type="button"
            onClick={handleResetWaveforms}
            className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* View Mode Selector: Compare All 3 vs Single Scheme Focus */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono font-semibold text-[#585651]">Display View Mode</div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'all'
                  ? 'bg-[#1A1917] text-white shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Compare All 3
            </button>
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'all' ? 'bpsk' : m))}
              className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode !== 'all'
                  ? 'bg-[#C85A32] text-white shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Single Scheme Focus
            </button>
          </div>

          {viewMode !== 'all' && (
            <div className="grid grid-cols-3 gap-1 pt-0.5">
              {(
                [
                  { id: 'bask', label: 'BASK / OOK' },
                  { id: 'bfsk', label: 'BFSK' },
                  { id: 'bpsk', label: 'BPSK' },
                ] as Array<{ id: BinaryPassbandScheme; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewMode(item.id)}
                  className={`py-1 px-2 rounded text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                    viewMode === item.id
                      ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sliders */}
        <div className="space-y-3 pt-2 border-t border-[#E6E4DD]">
          {/* Carrier Amplitude A */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="bp-amp" className="font-medium text-[#1A1917]">
                Carrier Amplitude (A)
              </label>
              <span className="font-mono font-bold text-[#C85A32] tabular-nums">
                {carrierAmpV.toFixed(1)} V
              </span>
            </div>
            <input
              id="bp-amp"
              type="range"
              min={0.5}
              max={5.0}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(parseFloat(e.target.value))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
              <span>0.5 V</span>
              <span>2.5 V</span>
              <span>5.0 V</span>
            </div>
          </div>

          {/* Carrier Cycles per Bit */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="bp-cycles" className="font-medium text-[#1A1917]">
                Carrier Cycles per Bit (f<sub>c</sub> / R<sub>b</sub>)
              </label>
              <span className="font-mono font-bold text-[#1A1917] tabular-nums">
                {carrierCyclesPerBit} cycles/bit
              </span>
            </div>
            <input
              id="bp-cycles"
              type="range"
              min={2}
              max={10}
              step={1}
              value={carrierCyclesPerBit}
              onChange={(e) => setCarrierCyclesPerBit(parseInt(e.target.value, 10))}
              className="w-full accent-[#1A1917] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
              <span>2 cyc/b</span>
              <span>6 cyc/b</span>
              <span>10 cyc/b</span>
            </div>
          </div>

          {/* BFSK Tone Offset Δf */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="bp-df" className="font-medium text-[#1A1917]">
                BFSK Tone Offset (Δf)
              </label>
              <span className="font-mono font-bold text-[#D97706] tabular-nums">
                {bfskDeltaFOverRb.toFixed(1)} × R<sub>b</sub>
              </span>
            </div>
            <input
              id="bp-df"
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              value={bfskDeltaFOverRb}
              onChange={(e) => setBfskDeltaFOverRb(parseFloat(e.target.value))}
              className="w-full accent-[#D97706] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
              <span>0.5 R_b (Coherent Min)</span>
              <span>1.5 R_b</span>
              <span>3.0 R_b (Wideband)</span>
            </div>
          </div>

          {/* Pulse Shape Toggle */}
          <div className="pt-1">
            <div className="text-[11px] font-mono font-semibold text-[#585651] mb-1.5">
              Baseband Pulse Shape g(t)
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
              <button
                type="button"
                onClick={() => setPulseShape('rect')}
                className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  pulseShape === 'rect'
                    ? 'bg-white text-[#1A1917] border border-[#E6E4DD] shadow-2xs'
                    : 'text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                Rectangular
              </button>
              <button
                type="button"
                onClick={() => setPulseShape('rc')}
                className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  pulseShape === 'rc'
                    ? 'bg-white text-[#C85A32] border border-[#C85A32]/40 shadow-2xs'
                    : 'text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                Raised Cosine α={RC_ROLLOFF_ALPHA}
              </button>
            </div>
          </div>
        </div>
      </div>
    );

    const equationsAndMetricsCard = (
      <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
        <div className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Analytical Waveforms &amp; Live Bandwidth</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">BASK / BPSK BW</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {spectrumData.bwBaskBpskRb.toFixed(2)} R<sub>b</sub>
            </div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">BFSK Occupied BW</div>
            <div className="font-bold text-[#D97706] tabular-nums mt-0.5">
              {spectrumData.bwBfskRb.toFixed(2)} R<sub>b</sub>
            </div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">BFSK Tones (f₀, f₁)</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {waveformData.f0CyclesPerBit.toFixed(1)} / {waveformData.f1CyclesPerBit.toFixed(1)} R<sub>b</sub>
            </div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Tone Sep (2Δf·T<sub>b</sub>)</div>
            <div className="font-bold text-[#059669] tabular-nums mt-0.5">
              {spectrumData.orthogonalityIndex.toFixed(2)}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="p-2 bg-white rounded border border-[#E6E4DD] overflow-x-auto">
            <MathView
              math="s_{\text{BASK}}(t) = b \cdot A \, g(t)\cos(2\pi f_c t)"
              displayMode={false}
            />
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD] overflow-x-auto">
            <MathView
              math="s_{\text{BFSK}}(t) = A \, g(t)\cos(2\pi f_b t), \quad f_0 = f_c - \Delta f,\; f_1 = f_c + \Delta f"
              displayMode={false}
            />
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD] overflow-x-auto">
            <MathView
              math="s_{\text{BPSK}}(t) = A(1 - 2b)\, g(t)\cos(2\pi f_c t)"
              displayMode={false}
            />
          </div>
        </div>
      </div>
    );

    const comparisonTableCard = (
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-mono font-bold text-[#1A1917]">
            Binary Passband Comparison (Ch. 5, Slide 57)
          </span>
          <span className="text-[10.5px] font-mono text-[#75736E]">
            {pulseShape === 'rect' ? 'Rectangular' : 'RC α=0.35'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-[#E6E4DD] text-[#75736E] font-mono">
                <th className="py-1.5 pr-2 font-semibold">Scheme</th>
                <th className="py-1.5 px-2 font-semibold">Signal Choice</th>
                <th className="py-1.5 px-2 font-semibold">Envelope</th>
                <th className="py-1.5 px-2 font-semibold">Occupied BW</th>
                <th className="py-1.5 px-2 font-semibold">Main Advantage</th>
                <th className="py-1.5 pl-2 font-semibold">Main Challenge</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E4DD] text-[#484642]">
              {SCHEME_COMPARISON_TABLE.map((row) => {
                const isFocused = viewMode === row.id;
                const liveBw =
                  row.id === 'bfsk'
                    ? `${spectrumData.bwBfskRb.toFixed(2)} R_b`
                    : `${spectrumData.bwBaskBpskRb.toFixed(2)} R_b`;
                return (
                  <tr
                    key={row.id}
                    className={isFocused ? 'bg-[#FBF4F0]/70' : 'hover:bg-[#FAF9F6]'}
                  >
                    <td className="py-2 pr-2 font-mono font-bold text-[#1A1917] whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">{row.signalChoice}</td>
                    <td className="py-2 px-2 whitespace-nowrap">{row.envelopeType}</td>
                    <td className="py-2 px-2 font-mono tabular-nums text-[#1A1917] whitespace-nowrap">
                      {liveBw}
                    </td>
                    <td className="py-2 px-2 min-w-[140px] leading-snug">{row.mainAdvantage}</td>
                    <td className="py-2 pl-2 min-w-[140px] leading-snug">{row.mainChallenge}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );

    const controlsStack = (
      <>
        {sharedBitstreamCard}
        {viewAndParamsCard}
        {equationsAndMetricsCard}
        {comparisonTableCard}
      </>
    );

    if (controllerPos === 'right') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,63fr)_minmax(0,37fr)] lg:overflow-hidden">
          <div className="order-1 min-w-0 lg:h-full lg:overflow-hidden">{graphsColumn}</div>
          <div className="order-2 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
        </div>
      );
    }

    if (controllerPos === 'left') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,37fr)_minmax(0,63fr)] lg:overflow-hidden">
          <div className="order-2 lg:order-1 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
          <div className="order-1 lg:order-2 min-w-0 lg:h-full lg:overflow-hidden">
            {graphsColumn}
          </div>
        </div>
      );
    }

    if (controllerPos === 'top') {
      return (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <div className="space-y-4">
              {sharedBitstreamCard}
              {viewAndParamsCard}
            </div>
            <div className="space-y-4">
              {equationsAndMetricsCard}
              {comparisonTableCard}
            </div>
          </div>
          {graphsColumn}
        </div>
      );
    }

    return (
      <div className="mt-4 space-y-5">
        {graphsColumn}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <div className="space-y-4">
            {sharedBitstreamCard}
            {viewAndParamsCard}
          </div>
          <div className="space-y-4">
            {equationsAndMetricsCard}
            {comparisonTableCard}
          </div>
        </div>
      </div>
    );
  };

  // ==========================================================================
  // SUB-TAB 2: Coherent / Threshold Detection & AWGN Constellation
  // ==========================================================================
  const renderSubTab2 = () => {
    const schemeTitle =
      detScheme === 'bask'
        ? 'BASK / OOK (1D Unipolar Threshold)'
        : detScheme === 'bpsk'
        ? 'BPSK (1D Antipodal Coherent)'
        : 'BFSK (2D Orthogonal Basis: Tone f₀ vs. f₁)';

    const empiricalRate =
      scatterSamples.length > 0 ? (scatterErrorCount / scatterSamples.length) * 100 : 0;

    const bitRecoveryStrip = (
      <div className="pt-1 border-t border-[#E6E4DD] overflow-x-auto">
        <div className="flex items-center justify-between gap-2 mb-1.5 text-[10.5px] font-mono">
          <span className="text-[#585651] font-semibold">
            Bit Recovery Strip (Tx b[k] vs. Detected b̂[k])
          </span>
          <span
            className={`font-bold tabular-nums ${
              sequenceErrorCount > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
            }`}
          >
            {sequenceErrorCount > 0
              ? `${sequenceErrorCount} / ${sequenceItems.length} Bit Error${sequenceErrorCount > 1 ? 's' : ''}`
              : `0 / ${sequenceItems.length} Errors (Clean Recovery)`}
          </span>
        </div>

        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${sequenceItems.length}, minmax(34px, 1fr))` }}
        >
          {sequenceItems.map((it) => (
            <div
              key={it.bitIndex}
              className={`rounded border px-1 py-1 text-center font-mono leading-tight ${
                it.isError
                  ? 'bg-[#FEF2F2] border-[#DC2626] text-[#DC2626]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#1A1917]'
              }`}
            >
              <div className="text-[9px] text-[#75736E]">b[{it.bitIndex}]={it.txBit}</div>
              <div className="text-[11px] font-bold">b̂={it.rxBit}</div>
              {it.isError && <div className="text-[8.5px] font-bold tracking-wider">ERR</div>}
            </div>
          ))}
        </div>
      </div>
    );

    const graphsColumn = (
      <div
        className={
          isSideBySide ? 'flex flex-col gap-3 lg:h-full lg:overflow-hidden' : 'flex flex-col gap-4'
        }
      >
        <PassbandPlotCard
          title="1D / 2D Signal-Space Constellation & AWGN Cloud"
          subtitle={schemeTitle}
          rightMeta={`N=${scatterSamples.length} · Errors=${scatterErrorCount} (${empiricalRate.toFixed(2)}%)`}
          ariaLabel="Interactive constellation and noisy AWGN sample scatter plot"
          deps={[detScheme, scatterSamples, detAnalytics]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[56_1_0%]"
          stackedHeightClass="h-[310px]"
          onRenderCanvas={(ctx, w, h, palette) =>
            drawDetectionConstellation(ctx, w, h, palette, detScheme, scatterSamples, detAnalytics)
          }
          footerLegend={
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B6780] inline-block" />
                  <span>Valid b=0</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full inline-block ${
                      detScheme === 'bask'
                        ? 'bg-[#2563EB]'
                        : detScheme === 'bpsk'
                        ? 'bg-[#059669]'
                        : 'bg-[#D97706]'
                    }`}
                  />
                  <span>Valid b=1</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#DC2626] font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626] inline-block" />
                  <span>Threshold-Crossing Error (×)</span>
                </span>
              </div>
              <span className="tabular-nums text-[#75736E]">
                σ = √(N₀/2) = {detAnalytics.noiseSigma.toFixed(3)}
              </span>
            </>
          }
        />

        <PassbandPlotCard
          title="Matched-Filter Decision Statistic & Bit Recovery"
          subtitle={
            detScheme === 'bask'
              ? 'Sampled z_k vs. threshold γ'
              : detScheme === 'bpsk'
              ? 'Sampled y_k vs. boundary y = 0'
              : 'Sampled z_k = y₁ − y₀ vs. 0'
          }
          rightMeta={`E_b/N_0 = ${detEbN0Db.toFixed(1)} dB`}
          ariaLabel="Matched-filter decision statistic per bit with transmitted and detected bit recovery strip"
          deps={[detScheme, sequenceItems, detAnalytics]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[44_1_0%]"
          stackedHeightClass="h-[225px]"
          onRenderCanvas={(ctx, w, h, palette) =>
            drawDecisionStatisticStrip(ctx, w, h, palette, detScheme, sequenceItems, detAnalytics)
          }
          bottomSlot={bitRecoveryStrip}
        />
      </div>
    );

    const detectionControlsCard = (
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
          <span className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Receiver &amp; AWGN Channel</span>
          </span>
          <button
            type="button"
            onClick={handleResetDetection}
            className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* Scheme Selector */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono font-semibold text-[#585651]">
            Modulation &amp; Detector Scheme
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
            {(
              [
                { id: 'bask', label: 'BASK / OOK' },
                { id: 'bpsk', label: 'BPSK' },
                { id: 'bfsk', label: 'BFSK' },
              ] as Array<{ id: BinaryPassbandScheme; label: string }>
            ).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setDetScheme(sc.id)}
                className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  detScheme === sc.id
                    ? 'bg-[#C85A32] text-white shadow-2xs'
                    : 'text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>

        {/* Eb/N0 Slider (0 to 14 dB) */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="det-ebn0" className="font-medium text-[#1A1917]">
              Bit Energy-to-Noise Ratio (E<sub>b</sub> / N<sub>0</sub>)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {detEbN0Db.toFixed(1)} dB
            </span>
          </div>
          <input
            id="det-ebn0"
            type="range"
            min={0}
            max={14}
            step={0.5}
            value={detEbN0Db}
            onChange={(e) => setDetEbN0Db(parseFloat(e.target.value))}
            className="w-full accent-[#C85A32] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
            <span>0 dB (Heavy AWGN)</span>
            <span>7 dB</span>
            <span>14 dB (Clean)</span>
          </div>
        </div>

        {/* Decision Threshold Offset Slider for BASK/OOK */}
        {detScheme === 'bask' && (
          <div className="pt-2 border-t border-[#E6E4DD]">
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="det-thresh" className="font-medium text-[#1A1917]">
                OOK Decision Threshold Offset (Δγ)
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-[#2563EB] tabular-nums">
                  γ = {(0.5 + ookThresholdOffset).toFixed(2)} A
                </span>
                {Math.abs(ookThresholdOffset) > 0.005 && (
                  <button
                    type="button"
                    onClick={() => setOokThresholdOffset(0)}
                    className="text-[10px] font-mono text-[#C85A32] hover:underline cursor-pointer"
                  >
                    A/2
                  </button>
                )}
              </div>
            </div>
            <input
              id="det-thresh"
              type="range"
              min={-0.35}
              max={0.35}
              step={0.01}
              value={ookThresholdOffset}
              onChange={(e) => setOokThresholdOffset(parseFloat(e.target.value))}
              className="w-full accent-[#2563EB] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
              <span>0.15 A (Biased to 1)</span>
              <span>0.50 A (Optimal)</span>
              <span>0.85 A (Biased to 0)</span>
            </div>
          </div>
        )}

        {/* Sample Burst Buttons */}
        <div className="pt-2 border-t border-[#E6E4DD] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTransmitBurst}
            className="flex-1 px-3 py-2 rounded-md bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-mono font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Transmit +200 Noisy Symbols</span>
          </button>
          <button
            type="button"
            onClick={handleResetDetection}
            className="px-3 py-2 rounded-md border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-xs font-mono font-semibold text-[#585651] hover:text-[#1A1917] transition-colors cursor-pointer whitespace-nowrap"
          >
            Reset
          </button>
        </div>
      </div>
    );

    const detectionReadoutsCard = (
      <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
        <div className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Live Detection Readouts &amp; Signal-Space Equations</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Min Distance (d<sub>min</sub>)</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {detAnalytics.dMin.toFixed(3)} √E<sub>b</sub>
            </div>
          </div>
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Noise Variance (σ² = N₀/2)</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {detAnalytics.noiseVariance.toFixed(4)} E<sub>b</sub>
            </div>
          </div>
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Empirical Bit Errors</div>
            <div
              className={`font-bold tabular-nums mt-0.5 ${
                scatterErrorCount > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {scatterErrorCount} / {scatterSamples.length} ({empiricalRate.toFixed(2)}%)
            </div>
          </div>
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Theoretical P<sub>b</sub></div>
            <div className="font-bold text-[#C85A32] tabular-nums mt-0.5">
              {formatBer(detAnalytics.theoreticalBer)}
            </div>
          </div>
        </div>

        {/* Analytical Equations via KaTeX */}
        <div className="space-y-2">
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs overflow-x-auto">
            <div className="text-[10.5px] font-mono text-[#75736E] mb-1">
              BASK / OOK Matched-Filter Statistic:
            </div>
            <MathView
              math="z = b A E_g + w, \quad \gamma_{\text{opt}} = \frac{A E_g}{2}, \quad w \sim \mathcal{N}\!\left(0,\frac{N_0}{2}E_g\right)"
              displayMode={false}
            />
          </div>

          <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs overflow-x-auto">
            <div className="text-[10.5px] font-mono text-[#75736E] mb-1">
              BPSK Antipodal Decision Variable:
            </div>
            <MathView
              math="y = (1 - 2b)\sqrt{E_b} + n, \quad n \sim \mathcal{N}\!\left(0,\frac{N_0}{2}\right), \quad y \gtrless 0"
              displayMode={false}
            />
          </div>

          <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs overflow-x-auto">
            <div className="text-[10.5px] font-mono text-[#75736E] mb-1">
              BFSK Orthogonal 2D Correlator Pair:
            </div>
            <MathView
              math="\mathbf{y} = \mathbf{s}_b + \mathbf{n}, \quad \mathbf{s}_0 = (\sqrt{E_b}, 0),\; \mathbf{s}_1 = (0, \sqrt{E_b}), \quad y_1 \gtrless y_0"
              displayMode={false}
            />
          </div>
        </div>
      </div>
    );

    const controlsStack = (
      <>
        {detectionControlsCard}
        {detectionReadoutsCard}
        {sharedBitstreamCard}
      </>
    );

    if (controllerPos === 'right') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,63fr)_minmax(0,37fr)] lg:overflow-hidden">
          <div className="order-1 min-w-0 lg:h-full lg:overflow-hidden">{graphsColumn}</div>
          <div className="order-2 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
        </div>
      );
    }

    if (controllerPos === 'left') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,37fr)_minmax(0,63fr)] lg:overflow-hidden">
          <div className="order-2 lg:order-1 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
          <div className="order-1 lg:order-2 min-w-0 lg:h-full lg:overflow-hidden">
            {graphsColumn}
          </div>
        </div>
      );
    }

    if (controllerPos === 'top') {
      return (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <div className="space-y-4">
              {detectionControlsCard}
              {sharedBitstreamCard}
            </div>
            {detectionReadoutsCard}
          </div>
          {graphsColumn}
        </div>
      );
    }

    return (
      <div className="mt-4 space-y-5">
        {graphsColumn}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <div className="space-y-4">
            {detectionControlsCard}
            {sharedBitstreamCard}
          </div>
          {detectionReadoutsCard}
        </div>
      </div>
    );
  };

  // ==========================================================================
  // SUB-TAB 3: BPSK Error Performance Curve P_b = Q(sqrt(2*Eb/N0))
  // ==========================================================================
  const renderSubTab3 = () => {
    const graphsColumn = (
      <div
        className={
          isSideBySide ? 'flex flex-col gap-3 lg:h-full lg:overflow-hidden' : 'flex flex-col gap-4'
        }
      >
        <PassbandPlotCard
          title="Semi-Logarithmic Waterfall BER Performance Chart"
          subtitle="Log₁₀ P_b (10⁻⁶ to 10⁰) vs. E_b/N_0 (0 to 12 dB)"
          rightMeta={`${monteCarloPoints.length} Monte Carlo point${monteCarloPoints.length === 1 ? '' : 's'}`}
          ariaLabel="Semi-logarithmic waterfall bit error rate chart comparing BPSK, Coherent BFSK, and Coherent BASK/OOK"
          deps={[berEbN0Db, showBfskRef, showOokRef, showGainBracket, monteCarloPoints]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[68_1_0%]"
          stackedHeightClass="h-[340px]"
          onRenderCanvas={(ctx, w, h, palette) =>
            drawBerWaterfallChart(
              ctx,
              w,
              h,
              palette,
              berEbN0Db,
              showBfskRef,
              showOokRef,
              showGainBracket,
              monteCarloPoints
            )
          }
          footerLegend={
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#C85A32]">
                  <span className="w-3.5 h-0.5 bg-[#C85A32] inline-block" />
                  <span>BPSK: Q(√(2E_b/N_0))</span>
                </span>
                {showBfskRef && (
                  <span className="inline-flex items-center gap-1.5 text-[#D97706]">
                    <span className="w-3.5 h-0.5 bg-[#D97706] inline-block" />
                    <span>Coherent BFSK: Q(√(E_b/N_0))</span>
                  </span>
                )}
                {showOokRef && (
                  <span className="inline-flex items-center gap-1.5 text-[#2563EB]">
                    <span className="w-3.5 border-t-2 border-dashed border-[#2563EB] inline-block" />
                    <span>Coherent OOK: Q(√(E_b/N_0))</span>
                  </span>
                )}
                {monteCarloPoints.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[#059669] font-semibold">
                    <span className="w-2 h-2 bg-[#059669] rotate-45 inline-block" />
                    <span>Monte Carlo (10k bits)</span>
                  </span>
                )}
              </div>
            </>
          }
        />

        <PassbandPlotCard
          title="Geometric Energy-Efficiency Proof (3.01 dB BPSK Advantage)"
          subtitle="Antipodal d_min = 2√E_b vs. Orthogonal / OOK d_min = √(2E_b)"
          rightMeta="10 log₁₀(4E_b / 2E_b) = +3.01 dB"
          ariaLabel="Signal-space Euclidean distance comparison proving BPSK 3 dB gain over BFSK and OOK"
          deps={[]}
          isSideBySide={isSideBySide}
          sideFlexClass="lg:flex-[32_1_0%]"
          stackedHeightClass="h-[160px]"
          onRenderCanvas={(ctx, w, h, palette) => drawEnergyEfficiencyProofCanvas(ctx, w, h, palette)}
        />
      </div>
    );

    const berControlsCard = (
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
          <span className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Operating SNR &amp; Monte Carlo Trial</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setBerEbN0Db(7.0);
              setShowBfskRef(true);
              setShowOokRef(true);
              setShowGainBracket(true);
              setMonteCarloPoints([]);
            }}
            className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* Eb/N0 Slider (0.0 to 12.0 dB, default 7.0 dB) */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="ber-ebn0" className="font-medium text-[#1A1917]">
              Operating E<sub>b</sub> / N<sub>0</sub> (dB)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {berEbN0Db.toFixed(1)} dB
            </span>
          </div>
          <input
            id="ber-ebn0"
            type="range"
            min={0}
            max={12}
            step={0.1}
            value={berEbN0Db}
            onChange={(e) => setBerEbN0Db(parseFloat(e.target.value))}
            className="w-full accent-[#C85A32] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-[#8A8882]">
            <span>0.0 dB</span>
            <span>6.0 dB</span>
            <span>7.0 dB (Default)</span>
            <span>12.0 dB</span>
          </div>
        </div>

        {/* Run 10,000-Bit Monte Carlo Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRunMonteCarlo}
            className="flex-1 px-3 py-2 rounded-md bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-mono font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run 10,000-Bit Monte Carlo Point</span>
          </button>
          {monteCarloPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setMonteCarloPoints([])}
              title="Clear Monte Carlo points"
              aria-label="Clear Monte Carlo points"
              className="px-2.5 py-2 rounded-md border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[#585651] hover:text-[#DC2626] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Reference Curve Toggles */}
        <div className="pt-2 border-t border-[#E6E4DD] space-y-2">
          <div className="text-[11px] font-mono font-semibold text-[#585651]">
            Reference Comparison Curves
          </div>
          <label className="flex items-center justify-between text-xs text-[#1A1917] cursor-pointer select-none">
            <span className="font-mono text-[11px]">Coherent BFSK · Q(√(E_b/N_0))</span>
            <input
              type="checkbox"
              checked={showBfskRef}
              onChange={(e) => setShowBfskRef(e.target.checked)}
              className="accent-[#D97706] cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[#1A1917] cursor-pointer select-none">
            <span className="font-mono text-[11px]">Coherent BASK/OOK · Q(√(E_b/N_0))</span>
            <input
              type="checkbox"
              checked={showOokRef}
              onChange={(e) => setShowOokRef(e.target.checked)}
              className="accent-[#2563EB] cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[#1A1917] cursor-pointer select-none">
            <span className="font-mono text-[11px]">Show 3.01 dB Energy Gain Bracket</span>
            <input
              type="checkbox"
              checked={showGainBracket}
              onChange={(e) => setShowGainBracket(e.target.checked)}
              className="accent-[#059669] cursor-pointer"
            />
          </label>
        </div>

        {/* Latest Monte Carlo Trial Log */}
        {monteCarloPoints.length > 0 && (
          <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
            <div className="text-[10.5px] font-mono font-semibold text-[#75736E]">
              Recent 10,000-Bit Monte Carlo Trials (BPSK)
            </div>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {[...monteCarloPoints].reverse().slice(0, 5).map((pt) => (
                <div
                  key={pt.id}
                  className="flex items-center justify-between px-2 py-1 rounded bg-[#FAF9F6] border border-[#E6E4DD] text-[10.5px] font-mono tabular-nums"
                >
                  <span className="font-bold text-[#1A1917]">{pt.ebN0Db.toFixed(1)} dB</span>
                  <span className="text-[#585651]">{pt.bpskErrors} / 10,000 err</span>
                  <span className="font-bold text-[#059669]">
                    {pt.bpskErrors === 0 ? '< 1.0e-4' : formatBer(pt.bpskBer)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );

    const analyticalReadoutCard = (
      <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
        <div className="text-xs font-mono font-bold text-[#1A1917] flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Live Analytical BER Readout</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Linear Ratio (E<sub>b</sub>/N<sub>0</sub>)</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {berMetrics.lin.toFixed(3)}×
            </div>
          </div>
          <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[#75736E]">Q-Arg √(2E<sub>b</sub>/N<sub>0</sub>)</div>
            <div className="font-bold text-[#1A1917] tabular-nums mt-0.5">
              {berMetrics.argBpsk.toFixed(4)}
            </div>
          </div>
        </div>

        {/* Exact Theoretical BPSK BER */}
        <div className="p-3 bg-white rounded border border-[#C85A32]/35 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="font-bold text-[#C85A32]">Exact Theoretical BPSK BER</span>
            <span className="text-[#75736E] tabular-nums">at {berEbN0Db.toFixed(1)} dB</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-mono font-bold text-[#1A1917] tabular-nums">
              {formatBer(berMetrics.pbBpsk)}
            </span>
            <span className="text-[11px] font-mono text-[#585651] tabular-nums">
              {(berMetrics.pbBpsk * 100).toFixed(4)}%
            </span>
          </div>
        </div>

        {/* Comparison BERs at Same Eb/N0 */}
        <div className="space-y-1.5 text-[11px] font-mono">
          <div className="flex items-center justify-between p-2 bg-white rounded border border-[#E6E4DD]">
            <span className="text-[#D97706] font-semibold">Coherent BFSK BER</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {formatBer(berMetrics.pbBfsk)}
            </span>
          </div>
          <div className="flex items-center justify-between p-2 bg-white rounded border border-[#E6E4DD]">
            <span className="text-[#2563EB] font-semibold">Coherent BASK / OOK BER</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {formatBer(berMetrics.pbOok)}
            </span>
          </div>
          <div className="flex items-center justify-between p-2 bg-[#FBF4F0] rounded border border-[#C85A32]/25">
            <span className="text-[#585651]">BPSK Error Reduction</span>
            <span className="font-bold text-[#C85A32] tabular-nums">
              {berMetrics.errorReductionRatio >= 1000
                ? `${berMetrics.errorReductionRatio.toExponential(1)}× fewer errors`
                : `${berMetrics.errorReductionRatio.toFixed(1)}× fewer errors`}
            </span>
          </div>
        </div>

        {/* KaTeX Formulation Box */}
        <div className="p-2.5 bg-white rounded border border-[#E6E4DD] space-y-2 text-xs overflow-x-auto">
          <MathView
            math="P_{b,\text{BPSK}} = Q\!\left(\sqrt{\frac{2E_b}{N_0}}\right) = \frac{1}{2}\,\text{erfc}\!\left(\sqrt{\frac{E_b}{N_0}}\right)"
            displayMode={true}
          />
          <MathView
            math="P_{b,\text{BFSK}} = P_{b,\text{OOK}} = Q\!\left(\sqrt{\frac{E_b}{N_0}}\right)"
            displayMode={true}
          />
          <p className="text-[11px] text-[#585651] leading-relaxed">
            BPSK maximizes Euclidean separation between binary symbols in AWGN with antipodal distance{' '}
            <MathView math="d_{\min} = 2\sqrt{E_b}" /> versus orthogonal BFSK and equal-average-energy OOK at{' '}
            <MathView math="d_{\min} = \sqrt{2E_b}" />, doubling <MathView math="d_{\min}^2" /> for an exact{' '}
            <strong className="text-[#1A1917]">3.01 dB</strong> energy efficiency advantage.
          </p>
        </div>
      </div>
    );

    const controlsStack = (
      <>
        {berControlsCard}
        {analyticalReadoutCard}
      </>
    );

    if (controllerPos === 'right') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,63fr)_minmax(0,37fr)] lg:overflow-hidden">
          <div className="order-1 min-w-0 lg:h-full lg:overflow-hidden">{graphsColumn}</div>
          <div className="order-2 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
        </div>
      );
    }

    if (controllerPos === 'left') {
      return (
        <div className="mt-4 flex flex-col gap-5 lg:h-[calc(100vh-235px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,37fr)_minmax(0,63fr)] lg:overflow-hidden">
          <div className="order-2 lg:order-1 min-w-0 space-y-3 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {controlsStack}
          </div>
          <div className="order-1 lg:order-2 min-w-0 lg:h-full lg:overflow-hidden">
            {graphsColumn}
          </div>
        </div>
      );
    }

    if (controllerPos === 'top') {
      return (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {berControlsCard}
            {analyticalReadoutCard}
          </div>
          {graphsColumn}
        </div>
      );
    }

    return (
      <div className="mt-4 space-y-5">
        {graphsColumn}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {berControlsCard}
          {analyticalReadoutCard}
        </div>
      </div>
    );
  };

  // ==========================================================================
  // Main Render: Breadcrumb, Module Header, 4-Position Switcher, 3 Sub-Tabs
  // ==========================================================================
  return (
    <div className="space-y-4">
      {/* Breadcrumb Trail */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-[11px] font-mono text-[#75736E] flex-wrap"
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
        <span className="text-[#1A1917] font-semibold">3.6 Binary Passband Lab</span>
      </nav>

      {/* Module Header Bar + 4-Position Layout Switcher + Prev/Next */}
      <div className="pb-4 border-b border-[#E6E4DD] flex flex-col xl:flex-row xl:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-[#75736E] flex-wrap">
            <span className="font-bold text-[#C85A32]">MODULE {subTopic.moduleNumber}</span>
            <span aria-hidden="true">·</span>
            <span>{subTopic.chapterRef}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-[#585651]">
              Bitstream: {bitstream} ({bitstream.length}b)
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
            Module 3.6 — Binary Passband Lab (BASK/OOK, BFSK, BPSK)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* 4-Position Layout Switcher (Default: Bars: Right) */}
          <div
            role="group"
            aria-label="Controls layout position"
            className="inline-flex rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6] text-xs font-semibold"
          >
            {(['below', 'top', 'left', 'right'] as ControllerPosition[]).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => setControllerPos(pos)}
                aria-pressed={controllerPos === pos}
                className={`px-2 py-1 rounded transition-colors cursor-pointer text-[11px] font-mono whitespace-nowrap ${
                  controllerPos === pos
                    ? 'bg-white shadow-2xs text-[#1A1917]'
                    : 'text-[#75736E] hover:text-[#1A1917]'
                }`}
              >
                {pos === 'below'
                  ? 'Bars: Below'
                  : pos === 'top'
                  ? 'Bars: Top'
                  : pos === 'left'
                  ? 'Bars: Left'
                  : 'Bars: Right'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigateModule(prevDigital.path)}
              className="px-2.5 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap"
              title={`Previous: ${prevDigital.name}`}
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Prev: {prevDigital.moduleNumber}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule(firstDigital.path)}
              className="px-2.5 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap"
              title={`Wrap to ${firstDigital.name}`}
            >
              <span>Next: 3.1</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 3 Focused Sub-Tabs Navigation Bar */}
      <div
        role="tablist"
        aria-label="Binary Passband Lab sections"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'waveforms'}
          onClick={() => setActiveTab('waveforms')}
          className={`px-3.5 py-2 rounded-md text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
            activeTab === 'waveforms'
              ? 'bg-white text-[#1A1917] border-[#C85A32]/40 shadow-2xs'
              : 'bg-transparent text-[#585651] border-transparent hover:text-[#1A1917] hover:bg-white/60'
          }`}
        >
          <span className={activeTab === 'waveforms' ? 'text-[#C85A32]' : 'text-[#8A8882]'}>
            01.
          </span>{' '}
          Waveforms &amp; Passband Spectra (BASK, BFSK, BPSK)
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'detection'}
          onClick={() => setActiveTab('detection')}
          className={`px-3.5 py-2 rounded-md text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
            activeTab === 'detection'
              ? 'bg-white text-[#1A1917] border-[#C85A32]/40 shadow-2xs'
              : 'bg-transparent text-[#585651] border-transparent hover:text-[#1A1917] hover:bg-white/60'
          }`}
        >
          <span className={activeTab === 'detection' ? 'text-[#C85A32]' : 'text-[#8A8882]'}>
            02.
          </span>{' '}
          Coherent / Threshold Detection &amp; AWGN Constellation
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ber'}
          onClick={() => setActiveTab('ber')}
          className={`px-3.5 py-2 rounded-md text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
            activeTab === 'ber'
              ? 'bg-white text-[#1A1917] border-[#C85A32]/40 shadow-2xs'
              : 'bg-transparent text-[#585651] border-transparent hover:text-[#1A1917] hover:bg-white/60'
          }`}
        >
          <span className={activeTab === 'ber' ? 'text-[#C85A32]' : 'text-[#8A8882]'}>
            03.
          </span>{' '}
          BPSK Error Performance Curve P<sub>b</sub> = Q(√(2E<sub>b</sub>/N<sub>0</sub>))
        </button>
      </div>

      {/* Active Sub-Tab Workspace */}
      {activeTab === 'waveforms' && renderSubTab1()}
      {activeTab === 'detection' && renderSubTab2()}
      {activeTab === 'ber' && renderSubTab3()}
    </div>
  );
};

export default Module3_6_BinaryPassband;
