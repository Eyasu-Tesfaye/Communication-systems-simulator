import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Shuffle,
  RefreshCw,
  Play,
  Pause,
  Grid,
  Minimize2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell } from './DigitalLabShell';
import {
  DigitalLabProps,
  QpskQamScheme,
  QamOrder,
  QpskQamParams,
  DEFAULT_QPSK_QAM_PARAMS,
  sanitizeBitString,
} from './types';
import { runQpskQamSimulation } from './qpskQamEngine';
import { PlaybackState } from '../../components/SimulationToolbar';
import { DraggableFullscreenControls } from '../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';
import {
  getQamSymbolColor,
  colorWithAlpha,
  getCurveColor,
  REALIZATION_PRESETS,
  formatCountCompact,
} from './constellationPalette';

type SpectrumDisplayMode = 'db' | 'linear';
type ErrorCurveMetric = 'ber' | 'ser';

interface PanZoomState {
  zoom: number;
  panX: number;
  panY: number;
}

const DEFAULT_PAN_ZOOM: PanZoomState = { zoom: 1, panX: 0, panY: 0 };
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;

interface QamCanvasCardProps {
  title: string;
  subtitle?: string;
  rightMeta?: React.ReactNode;
  heightClass: string;
  cardClassName?: string;
  ariaLabel: string;
  deps: unknown[];
  isGridVisible: boolean;
  registerLivePainter?: (fn: () => void) => () => void;
  enablePanZoom?: boolean;
  panZoom?: PanZoomState;
  onPanZoomChange?: React.Dispatch<React.SetStateAction<PanZoomState>>;
  onRender: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean,
    hoverPos: { x: number; y: number } | null
  ) => void;
  footer?: React.ReactNode;
}

const QamCanvasCard: React.FC<QamCanvasCardProps> = ({
  title,
  subtitle,
  rightMeta,
  heightClass,
  cardClassName = '',
  ariaLabel,
  deps,
  isGridVisible,
  registerLivePainter,
  enablePanZoom = false,
  panZoom = DEFAULT_PAN_ZOOM,
  onPanZoomChange,
  onRender,
  footer,
}) => {
  const { isDark } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderRef = useRef(onRender);
  renderRef.current = onRender;
  const hoverPosRef = useRef<{ x: number; y: number } | null>(null);
  const panZoomRef = useRef<PanZoomState>(panZoom);
  panZoomRef.current = panZoom;
  const onPanZoomChangeRef = useRef(onPanZoomChange);
  onPanZoomChangeRef.current = onPanZoomChange;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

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
      for (let i = 1; i < 8; i++) {
        const x = (i / 8) * width;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let j = 1; j < 6; j++) {
        const y = (j / 6) * height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    }

    renderRef.current(ctx, width, height, palette, isDark, hoverPosRef.current);
    ctx.restore();
  }, [isDark, isGridVisible]);

  useEffect(() => {
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint, ...deps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const obs = new ResizeObserver(() => paint());
    obs.observe(canvas);
    return () => obs.disconnect();
  }, [paint]);

  useEffect(() => {
    if (!registerLivePainter) return;
    return registerLivePainter(paint);
  }, [registerLivePainter, paint]);

  useEffect(() => {
    if (!enablePanZoom) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      const updater = onPanZoomChangeRef.current;
      if (!updater) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const zoomMultiplier = Math.exp(-e.deltaY * 0.0015);
      updater((prev) => {
        const zNew = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * zoomMultiplier));
        const factor = zNew / prev.zoom;
        const dxCenter = mx - rect.width / 2;
        const dyCenter = my - rect.height / 2;
        return {
          zoom: zNew,
          panX: dxCenter - (dxCenter - prev.panX) * factor,
          panY: dyCenter - (dyCenter - prev.panY) * factor,
        };
      });
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [enablePanZoom]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!enablePanZoom || e.button !== 0 || !onPanZoomChangeRef.current) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: panZoomRef.current.panX,
      startPanY: panZoomRef.current.panY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    if (enablePanZoom && dragRef.current && dragRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 2) {
        hoverPosRef.current = null;
      }
      const nextPanX = dragRef.current.startPanX + dx;
      const nextPanY = dragRef.current.startPanY + dy;
      onPanZoomChangeRef.current?.((prev) => ({
        ...prev,
        panX: nextPanX,
        panY: nextPanY,
      }));
      return;
    }

    hoverPosRef.current = {
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
    };
    paint();
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragRef.current = null;
      setIsDragging(false);
    }
  };

  const handlePointerLeave = () => {
    if (!dragRef.current && hoverPosRef.current !== null) {
      hoverPosRef.current = null;
      paint();
    }
  };

  const handleDoubleClick = () => {
    if (!enablePanZoom) return;
    onPanZoomChangeRef.current?.(DEFAULT_PAN_ZOOM);
  };

  const handleStepZoom = (factor: number) => {
    onPanZoomChangeRef.current?.((prev) => {
      const zNew = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
      const scaleChange = zNew / prev.zoom;
      return {
        zoom: zNew,
        panX: prev.panX * scaleChange,
        panY: prev.panY * scaleChange,
      };
    });
  };

  const isViewModified =
    Math.abs(panZoom.zoom - 1) > 0.01 || Math.abs(panZoom.panX) > 1 || Math.abs(panZoom.panY) > 1;

  return (
    <div className={`bg-white rounded-lg border border-[#E6E4DD] p-3 shadow-xs flex flex-col gap-2 min-w-0 ${cardClassName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] truncate">
            {title}
          </h2>
          {subtitle && (
            <span className="text-[11px] font-mono text-[#75736E] truncate hidden sm:inline">
              {subtitle}
            </span>
          )}
        </div>
        {rightMeta && (
          <div className="text-[11px] font-mono text-[#585651] tabular-nums shrink-0">
            {rightMeta}
          </div>
        )}
      </div>

      <div
        className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={handlePointerLeave}
          onDoubleClick={handleDoubleClick}
          className={`absolute inset-0 w-full h-full block touch-none ${
            enablePanZoom ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-crosshair'
          }`}
          aria-label={ariaLabel}
        />

        {enablePanZoom && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-md border border-[#E6E4DD] bg-white/90 px-1 py-0.5 text-[10px] font-mono text-[#1A1917] shadow-xs backdrop-blur-xs"
          >
            <button
              type="button"
              onClick={() => handleStepZoom(1 / 1.25)}
              title="Zoom out"
              aria-label="Zoom out constellation"
              className="p-1 rounded hover:bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="px-1 tabular-nums text-[#585651] select-none min-w-[34px] text-center">
              {panZoom.zoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={() => handleStepZoom(1.25)}
              title="Zoom in"
              aria-label="Zoom in constellation"
              className="p-1 rounded hover:bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            {isViewModified && (
              <button
                type="button"
                onClick={() => onPanZoomChangeRef.current?.(DEFAULT_PAN_ZOOM)}
                title="Reset pan & zoom (or double-click)"
                aria-label="Reset pan and zoom"
                className="ml-0.5 pl-1 pr-1.5 py-0.5 border-l border-[#E6E4DD] flex items-center gap-0.5 text-[#C85A32] hover:bg-[#FAF9F6] font-semibold cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}
      </div>

      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[#75736E]">
          {footer}
        </div>
      )}
    </div>
  );
};

function formatSciProb(p: number): string {
  if (p <= 1e-9) return '< 1e-9';
  if (p < 1e-3) return p.toExponential(2);
  return `${(p * 100).toFixed(2)}%`;
}

export const Module3_8_QpskQam: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[7];
  const [params, setParams] = useState<QpskQamParams>(DEFAULT_QPSK_QAM_PARAMS);
  const [bitDraft, setBitDraft] = useState<string>(DEFAULT_QPSK_QAM_PARAMS.bitSequence);
  const [spectrumMode, setSpectrumMode] = useState<SpectrumDisplayMode>('db');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isFsExtraOpen, setIsFsExtraOpen] = useState<boolean>(false);
  const [fsActivePanel, setFsActivePanel] = useState<'constellation' | 'waveforms' | 'spectrum' | 'ebn0'>('constellation');
  const [errorMetric, setErrorMetric] = useState<ErrorCurveMetric>('ber');
  const [constellationView, setConstellationView] = useState<PanZoomState>(DEFAULT_PAN_ZOOM);

  const animOffsetRef = useRef<number>(0);
  const paintersRef = useRef<Set<() => void>>(new Set());
  const registerLivePainter = useCallback((fn: () => void) => {
    paintersRef.current.add(fn);
    return () => {
      paintersRef.current.delete(fn);
    };
  }, []);

  useEffect(() => {
    if (playbackState !== 'playing') return;
    const speedFactor = parseFloat(speed) || 1;
    let rafId = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      animOffsetRef.current = (animOffsetRef.current + dt * speedFactor * 0.6) % 1;
      paintersRef.current.forEach((fn) => fn());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playbackState, speed]);

  const sim = useMemo(() => runQpskQamSimulation(params), [params]);

  const handleSchemeSwitch = (scheme: QpskQamScheme) => {
    setParams((prev) => ({
      ...prev,
      scheme,
      qamOrder: scheme === 'QPSK' ? 4 : prev.qamOrder === 4 ? 16 : prev.qamOrder,
    }));
  };

  const handleBitstreamCommit = (raw: string) => {
    const clean = sanitizeBitString(raw, DEFAULT_QPSK_QAM_PARAMS.bitSequence, 24);
    setBitDraft(clean);
    setParams((prev) => ({ ...prev, bitSequence: clean }));
  };

  const handleRandomBits = () => {
    const len = sim.bitsPerSymbol * 4; // 8, 16, or 24 bits for crisp 4 symbols
    const rand = Array.from({ length: len }, () => (Math.random() < 0.5 ? '0' : '1')).join('');
    setBitDraft(rand);
    setParams((prev) => ({ ...prev, bitSequence: rand }));
  };

  const handleResetParameters = () => {
    setParams(DEFAULT_QPSK_QAM_PARAMS);
    setBitDraft(DEFAULT_QPSK_QAM_PARAMS.bitSequence);
    setPlaybackState('paused');
    setConstellationView(DEFAULT_PAN_ZOOM);
    animOffsetRef.current = 0;
  };

  const statusTone: 'nominal' | 'warning' | 'alert' =
    sim.theoreticalSer > 0.1 ? 'alert' : sim.theoreticalSer > 0.01 ? 'warning' : 'nominal';
  const statusLabel =
    statusTone === 'alert'
      ? `Dense Grid SER Risk (${formatSciProb(sim.theoreticalSer)})`
      : statusTone === 'warning'
      ? `Tight ${sim.orderM}-QAM Margin`
      : `Unit-Energy ${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`} Locked`;

  // ==========================================================================
  // Canvas Renderers (Dual-Theme Aware)
  // ==========================================================================
  const renderQuadratureWaveforms = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      isDark: boolean,
      hoverPos: { x: number; y: number } | null
    ) => {
      const padL = 44;
      const padR = 14;
      const padT = 26;
      const padB = 22;
      const plotW = Math.max(40, width - padL - padR);
      const splitY = padT + (height - padT - padB) * 0.46;
      const topH = Math.max(36, splitY - padT - 10);
      const botTop = splitY + 12;
      const botH = Math.max(40, height - padB - botTop);

      const n = sim.tSec.length;
      const totalTime = sim.tSec[n - 1] || 1;
      const shiftFrac = playbackState === 'playing' ? animOffsetRef.current : 0;

      // Symbol boundaries & color-coded grouped bit strings
      for (const grp of sim.groupedSymbols) {
        const x0 = padL + (grp.tStart / totalTime) * plotW;
        const x1 = padL + (grp.tEnd / totalTime) * plotW;
        const symColor = getQamSymbolColor(
          grp.point.index,
          grp.point.row,
          grp.point.col,
          sim.orderM,
          sim.gridSide,
          isDark
        );

        ctx.fillStyle = colorWithAlpha(symColor, isDark ? 0.065 : 0.045);
        ctx.fillRect(x0, padT, Math.max(1, x1 - x0), height - padT - padB);

        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, padT);
        ctx.lineTo(x0, height - padB);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = symColor;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(grp.bits, (x0 + x1) / 2, 14);
      }

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Baseband Quadrature I(t) & Q(t)', padL + 4, padT + 10);
      ctx.fillText('Passband s(t) = I(t)cos(2πf_c t) − Q(t)sin(2πf_c t)', padL + 4, botTop + 10);

      let maxIQ = 1.1;
      for (let i = 0; i < n; i++) {
        maxIQ = Math.max(maxIQ, Math.abs(sim.waveI[i]), Math.abs(sim.waveQ[i]));
      }
      maxIQ *= 1.18;
      const mapTopY = (v: number) => padT + topH * 0.5 - (v / maxIQ) * (topH * 0.44);

      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT + topH * 0.5);
      ctx.lineTo(padL + plotW, padT + topH * 0.5);
      ctx.stroke();

      // I(t) trace
      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const idx = (i + Math.floor(shiftFrac * n)) % n;
        const x = padL + (i / (n - 1)) * plotW;
        const y = mapTopY(sim.waveI[idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Q(t) trace
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const idx = (i + Math.floor(shiftFrac * n)) % n;
        const x = padL + (i / (n - 1)) * plotW;
        const y = mapTopY(sim.waveQ[idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Passband waveform
      let maxS = 1.1;
      for (let i = 0; i < n; i++) {
        maxS = Math.max(maxS, Math.abs(sim.passbandWave[i]));
      }
      maxS *= 1.16;
      const mapBotY = (v: number) => botTop + botH * 0.5 - (v / maxS) * (botH * 0.45);

      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, botTop + botH * 0.5);
      ctx.lineTo(padL + plotW, botTop + botH * 0.5);
      ctx.stroke();

      ctx.strokeStyle = palette.emerald;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const idx = (i + Math.floor(shiftFrac * n)) % n;
        const x = padL + (i / (n - 1)) * plotW;
        const y = mapBotY(sim.passbandWave[idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Hover readout
      if (hoverPos && hoverPos.x >= padL && hoverPos.x <= padL + plotW) {
        const idx = Math.min(
          n - 1,
          Math.max(0, Math.round(((hoverPos.x - padL) / plotW) * (n - 1)))
        );
        const effIdx = (idx + Math.floor(shiftFrac * n)) % n;
        ctx.strokeStyle = palette.inkMuted;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverPos.x, padT);
        ctx.lineTo(hoverPos.x, height - padB);
        ctx.stroke();
        ctx.setLineDash([]);

        const msg = `I=${sim.waveI[effIdx].toFixed(2)} Q=${sim.waveQ[effIdx].toFixed(
          2
        )} s=${sim.passbandWave[effIdx].toFixed(2)}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(msg).width + 12;
        const bx = Math.min(width - tw - 6, Math.max(padL, hoverPos.x + 8));
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.gridMajor;
        ctx.fillRect(bx, botTop + 2, tw, 18);
        ctx.strokeRect(bx, botTop + 2, tw, 18);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(msg, bx + 6, botTop + 14);
      }

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`+${maxIQ.toFixed(1)}`, padL - 5, padT + 10);
      ctx.fillText(`-${maxIQ.toFixed(1)}`, padL - 5, padT + topH);
      ctx.fillText(`+${maxS.toFixed(1)}`, padL - 5, botTop + 10);
      ctx.fillText(`-${maxS.toFixed(1)}`, padL - 5, botTop + botH);

      ctx.textAlign = 'center';
      ctx.fillText('0 s', padL, height - 6);
      ctx.fillText(`${(totalTime / 2).toFixed(2)} s`, padL + plotW / 2, height - 6);
      ctx.fillText(`${totalTime.toFixed(2)} s`, padL + plotW, height - 6);
    },
    [sim, playbackState]
  );

  const renderSpectrum = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      _isDark: boolean,
      hoverPos: { x: number; y: number } | null
    ) => {
      const padL = 44;
      const padR = 16;
      const padT = 18;
      const padB = 24;
      const plotW = Math.max(40, width - padL - padR);
      const plotH = Math.max(40, height - padT - padB);
      const spec = sim.spectrum;
      if (spec.length < 2) return;
      const fMax = spec[spec.length - 1].freqHz || 30;
      const mapX = (f: number) => padL + (f / fMax) * plotW;
      const mapY = (pt: (typeof spec)[number]) =>
        spectrumMode === 'db'
          ? padT + ((-pt.db) / 60) * plotH
          : padT + (1 - pt.magnitude) * plotH;

      const fLow = Math.max(0, params.carrierFreqHz - sim.bandwidthHz / 2);
      const fHigh = Math.min(fMax, params.carrierFreqHz + sim.bandwidthHz / 2);
      ctx.fillStyle = palette.terracottaSoft;
      ctx.fillRect(mapX(fLow), padT, Math.max(2, mapX(fHigh) - mapX(fLow)), plotH);

      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < spec.length; i++) {
        const x = mapX(spec[i].freqHz);
        const y = mapY(spec[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const xL = mapX(fLow);
      const xR = mapX(fHigh);
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xL, padT + 7);
      ctx.lineTo(xR, padT + 7);
      ctx.moveTo(xL, padT + 3);
      ctx.lineTo(xL, padT + 11);
      ctx.moveTo(xR, padT + 3);
      ctx.lineTo(xR, padT + 11);
      ctx.stroke();

      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`B = (1+α)R_s = ${sim.bandwidthHz.toFixed(2)} Hz`, (xL + xR) / 2, padT + 20);

      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(spectrumMode === 'db' ? '0 dB' : '1.0', padL - 5, padT + 9);
      ctx.fillText(spectrumMode === 'db' ? '-30' : '0.5', padL - 5, padT + plotH / 2 + 3);
      ctx.fillText(spectrumMode === 'db' ? '-60' : '0.0', padL - 5, padT + plotH);

      ctx.textAlign = 'center';
      ctx.fillText('0 Hz', padL, height - 6);
      ctx.fillText(`fc=${params.carrierFreqHz}Hz`, mapX(params.carrierFreqHz), height - 6);
      ctx.fillText(`${fMax.toFixed(0)} Hz`, padL + plotW, height - 6);

      if (hoverPos && hoverPos.x >= padL && hoverPos.x <= padL + plotW) {
        const hf = ((hoverPos.x - padL) / plotW) * fMax;
        ctx.strokeStyle = palette.axisMuted;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverPos.x, padT);
        ctx.lineTo(hoverPos.x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(`f=${hf.toFixed(1)} Hz`, Math.min(width - 78, hoverPos.x + 5), padT + 32);
      }
    },
    [sim, spectrumMode, params.carrierFreqHz]
  );

  const renderConstellation = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      isDark: boolean,
      hoverPos: { x: number; y: number } | null
    ) => {
      const { zoom, panX, panY } = constellationView;
      const cx = width / 2 + panX;
      const cy = height / 2 + 4 + panY;
      const halfSpanNorm = 1.45;
      const scale = ((Math.min(width, height) * 0.4) / halfSpanNorm) * zoom;
      const mapX = (iVal: number) => cx + iVal * scale;
      const mapY = (qVal: number) => cy - qVal * scale;

      ctx.save();
      ctx.beginPath();
      ctx.rect(2, 22, width - 4, height - 42);
      ctx.clip();

      // Subtle color-tinted decision cells for QPSK & 16-QAM so Voronoi regions pop clearly
      if (sim.orderM <= 16) {
        const halfStep = 1 / sim.normDivisor;
        for (const pt of sim.constellation) {
          const x0 = pt.col === 0 ? -120 : mapX(pt.iCoord - halfStep);
          const x1 = pt.col === sim.gridSide - 1 ? width + 120 : mapX(pt.iCoord + halfStep);
          const y0 = pt.row === 0 ? -120 : mapY(pt.qCoord + halfStep);
          const y1 = pt.row === sim.gridSide - 1 ? height + 120 : mapY(pt.qCoord - halfStep);
          const symColor = getQamSymbolColor(
            pt.index,
            pt.row,
            pt.col,
            sim.orderM,
            sim.gridSide,
            isDark
          );
          ctx.fillStyle = colorWithAlpha(symColor, isDark ? 0.095 : 0.055);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }

      // Primary I & Q Axes spanning full viewport
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();

      // Unit-energy E_s = 1 reference circle
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Square QAM Decision Boundaries (dashed amber grid across visible bounds)
      ctx.strokeStyle = colorWithAlpha(palette.amber, 0.7);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      for (const b of sim.decisionAxisCoords) {
        const bx = mapX(b);
        const by = mapY(b);
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx, height);
        ctx.moveTo(0, by);
        ctx.lineTo(width, by);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Optional Equal-Es QPSK Reference Constellation Overlay (diamonds)
      if (params.equalEsComparison && sim.orderM > 4) {
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 1.4;
        for (const qpt of sim.qpskRefConstellation) {
          const qx = mapX(qpt.iCoord);
          const qy = mapY(qpt.qCoord);
          ctx.beginPath();
          ctx.moveTo(qx, qy - 6.5);
          ctx.lineTo(qx + 6.5, qy);
          ctx.lineTo(qx, qy + 6.5);
          ctx.lineTo(qx - 6.5, qy);
          ctx.closePath();
          ctx.stroke();
        }
      }

      // Highlight d_min chord between two central adjacent states
      const centerCol = Math.floor(sim.gridSide / 2) - 1;
      const centerRow = Math.floor(sim.gridSide / 2);
      const pA = sim.constellation.find((p) => p.row === centerRow && p.col === centerCol);
      const pB = sim.constellation.find((p) => p.row === centerRow && p.col === centerCol + 1);
      if (pA && pB) {
        const ax = mapX(pA.iCoord);
        const ay = mapY(pA.qCoord);
        const bx = mapX(pB.iCoord);
        const by = mapY(pB.qCoord);
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        ctx.fillStyle = palette.ink;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`d_min=${sim.dMin.toFixed(3)}`, (ax + bx) / 2, ay + 13);
      }

      // AWGN Received Symbols y_k = a_k + n_k colored by TRANSMITTED symbol; red ring on error
      for (const s of sim.noisyScatter) {
        const sx = mapX(s.iVal);
        const sy = mapY(s.qVal);
        if (sx < -6 || sx > width + 6 || sy < 16 || sy > height - 16) continue;
        const txPt = sim.constellation[s.idealIndex];
        const symColor = txPt
          ? getQamSymbolColor(txPt.index, txPt.row, txPt.col, sim.orderM, sim.gridSide, isDark)
          : palette.emerald;
        ctx.fillStyle = colorWithAlpha(symColor, s.isError ? 0.85 : 0.44);
        ctx.beginPath();
        ctx.arc(sx, sy, s.isError ? 2.5 : sim.orderM === 64 ? 1.7 : 2.0, 0, Math.PI * 2);
        ctx.fill();
        if (s.isError) {
          ctx.strokeStyle = palette.red;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(sx, sy, sim.orderM === 64 ? 3.5 : 3.9, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Nearest constellation hover lookup
      let hovered = sim.constellation[0];
      let minDist = Infinity;
      if (hoverPos) {
        for (const pt of sim.constellation) {
          const px = mapX(pt.iCoord);
          const py = mapY(pt.qCoord);
          const d = Math.hypot(hoverPos.x - px, hoverPos.y - py);
          if (d < minDist) {
            minDist = d;
            hovered = pt;
          }
        }
      }

      // Ideal Constellation Symbols with distinct colors
      for (const pt of sim.constellation) {
        const px = mapX(pt.iCoord);
        const py = mapY(pt.qCoord);
        const isHovered = hoverPos !== null && minDist < 34 && hovered.index === pt.index;
        const symColor = getQamSymbolColor(
          pt.index,
          pt.row,
          pt.col,
          sim.orderM,
          sim.gridSide,
          isDark
        );

        ctx.fillStyle = symColor;
        ctx.strokeStyle = isHovered ? palette.ink : palette.halo;
        ctx.lineWidth = isHovered ? 2.4 : 1.7;
        ctx.beginPath();
        ctx.arc(
          px,
          py,
          sim.orderM === 64 ? (isHovered ? 5.4 : 3.5) : isHovered ? 7 : 5.6,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.stroke();

        // Render bit codewords for QPSK (4), 16-QAM (16), zoomed 64-QAM, or hovered state
        if (sim.orderM <= 16 || zoom >= 1.85 || isHovered) {
          ctx.fillStyle = symColor;
          ctx.font =
            sim.orderM === 4
              ? 'bold 11px "JetBrains Mono", monospace'
              : 'bold 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(pt.bits, px, py - 9);
        }
      }
      ctx.restore();

      // Pinned Header & Axis Labels
      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        `${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`} (${params.grayCoded ? 'Gray' : 'Binary'}) · Norm 1/${sim.normFactorLabel}`,
        10,
        17
      );

      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      if (cx > 235 && cx < width - 105) {
        ctx.fillText('Q', cx - 6, 17);
      }
      if (cy > 34 && cy < height - 24) {
        ctx.fillText('I', width - 10, cy - 6);
      }

      if (hoverPos && minDist < 34) {
        ctx.fillStyle = palette.ink;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `State "${hovered.bits}" · (${hovered.rawI >= 0 ? `+${hovered.rawI}` : hovered.rawI}, ${
            hovered.rawQ >= 0 ? `+${hovered.rawQ}` : hovered.rawQ
          })/${sim.normFactorLabel} · E=|a|²=${(
            hovered.iCoord * hovered.iCoord +
            hovered.qCoord * hovered.qCoord
          ).toFixed(2)}`,
          10,
          height - 9
        );
      } else if (params.equalEsComparison && sim.orderM > 4) {
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `◇ QPSK ref (d_min=${sim.qpskRefDMin.toFixed(2)}) · Red ring = error (${sim.symbolErrorCount.toLocaleString()}/${sim.numRealizations.toLocaleString()})`,
          10,
          height - 9
        );
      } else {
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `Dot color = tx symbol · Red ring = error (${sim.symbolErrorCount.toLocaleString()}/${sim.numRealizations.toLocaleString()})`,
          10,
          height - 9
        );
      }
    },
    [sim, params.grayCoded, params.equalEsComparison, constellationView]
  );

  const renderEbN0Curve = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      isDark: boolean,
      hoverPos: { x: number; y: number } | null
    ) => {
      const padL = 52;
      const padR = 18;
      const padT = 20;
      const padB = 30;
      const plotW = Math.max(60, width - padL - padR);
      const plotH = Math.max(50, height - padT - padB);

      const xMin = -8;
      const xMax = 26;
      const logMin = -6;
      const logMax = 0;

      const mapX = (eb: number) => padL + ((eb - xMin) / (xMax - xMin)) * plotW;
      const mapY = (prob: number) => {
        const clamped = Math.max(Math.pow(10, logMin), Math.min(1, prob));
        const lg = Math.log10(clamped);
        return padT + ((logMax - lg) / (logMax - logMin)) * plotH;
      };

      // Log decade grid
      ctx.font = '9.5px "JetBrains Mono", monospace';
      for (let d = logMin; d <= logMax; d++) {
        const y = mapY(Math.pow(10, d));
        ctx.strokeStyle = d === 0 ? palette.axis : palette.gridMinor;
        ctx.lineWidth = d === 0 ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = palette.inkMuted;
        ctx.textAlign = 'right';
        ctx.fillText(d === 0 ? '1' : `10^${d}`, padL - 6, y + 3);
      }

      // Shade negative Eb/N0 region
      const zeroX = mapX(0);
      ctx.fillStyle = isDark ? 'rgba(248, 113, 113, 0.05)' : 'rgba(220, 38, 38, 0.035)';
      ctx.fillRect(padL, padT, Math.max(0, zeroX - padL), plotH);

      for (let db = -8; db <= 24; db += 4) {
        const x = mapX(db);
        ctx.strokeStyle = db === 0 ? palette.axisMuted : palette.gridMinor;
        ctx.lineWidth = db === 0 ? 1.2 : 1;
        if (db === 0) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = palette.inkMuted;
        ctx.textAlign = 'center';
        ctx.fillText(`${db > 0 ? `+${db}` : db} dB`, x, padT + plotH + 14);
      }

      ctx.fillStyle = palette.inkMuted;
      ctx.textAlign = 'center';
      ctx.fillText('E_b / N₀ (dB)', padL + plotW / 2, height - 4);

      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      for (const curve of sim.ebN0Curves) {
        const cColor = getCurveColor(curve.colorKey, isDark);
        ctx.strokeStyle = cColor;
        ctx.lineWidth = curve.isActive ? 2.6 : 1.5;
        ctx.globalAlpha = curve.isActive ? 1 : 0.78;
        if (!curve.isActive || curve.isDashedRef) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        let started = false;
        for (const pt of curve.points) {
          const val = errorMetric === 'ber' ? pt.ber : pt.ser;
          if (val < Math.pow(10, logMin - 0.5)) {
            started = false;
            continue;
          }
          const x = mapX(pt.ebN0Db);
          const y = mapY(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Vertical operating point marker at current Eb/N0
      const opX = mapX(sim.ebN0Db);
      if (opX >= padL && opX <= padL + plotW) {
        ctx.strokeStyle = palette.emerald;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(opX, padT);
        ctx.lineTo(opX, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const theoVal = errorMetric === 'ber' ? sim.theoreticalBerApprox : sim.theoreticalSer;
        const activeCurve = sim.ebN0Curves.find((c) => c.isActive);
        const activeColor = getCurveColor(activeCurve?.colorKey ?? '16-QAM', isDark);
        if (theoVal >= Math.pow(10, logMin)) {
          const theoY = mapY(theoVal);
          ctx.fillStyle = activeColor;
          ctx.strokeStyle = palette.halo;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(opX, theoY, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        const empVal = errorMetric === 'ber' ? sim.empiricalBer : sim.empiricalSer;
        if (empVal >= Math.pow(10, logMin)) {
          const empY = mapY(empVal);
          ctx.fillStyle = palette.surface;
          ctx.strokeStyle = palette.ink;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(opX, empY - 5.5);
          ctx.lineTo(opX + 5.5, empY);
          ctx.lineTo(opX, empY + 5.5);
          ctx.lineTo(opX - 5.5, empY);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();

      // Axis frame
      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = colorWithAlpha(palette.red, 0.72);
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('← Negative Eb/N₀', padL + 5, padT + 11);

      // Legend box (top right)
      const legendW = 152;
      const rowH = 14;
      const legendH = 10 + (sim.ebN0Curves.length + 1) * rowH;
      const lx = padL + plotW - legendW - 8;
      const ly = padT + 6;
      ctx.fillStyle = colorWithAlpha(palette.surface, 0.9);
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.fillRect(lx, ly, legendW, legendH);
      ctx.strokeRect(lx, ly, legendW, legendH);

      sim.ebN0Curves.forEach((curve, idx) => {
        const ry = ly + 13 + idx * rowH;
        const cColor = getCurveColor(curve.colorKey, isDark);
        ctx.strokeStyle = cColor;
        ctx.lineWidth = curve.isActive ? 2.5 : 1.4;
        if (!curve.isActive || curve.isDashedRef) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(lx + 8, ry - 3);
        ctx.lineTo(lx + 24, ry - 3);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = curve.isActive ? palette.ink : palette.inkMuted;
        ctx.font = curve.isActive
          ? 'bold 9.5px "JetBrains Mono", monospace'
          : '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`${curve.label}${curve.isActive ? ' *' : ''}`, lx + 29, ry);
      });

      const empRowY = ly + 13 + sim.ebN0Curves.length * rowH;
      ctx.fillStyle = palette.surface;
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx + 16, empRowY - 6.5);
      ctx.lineTo(lx + 19.5, empRowY - 3);
      ctx.lineTo(lx + 16, empRowY + 0.5);
      ctx.lineTo(lx + 12.5, empRowY - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText(`Sim (${formatCountCompact(sim.numRealizations)} sym)`, lx + 29, empRowY);

      if (hoverPos && hoverPos.x >= padL && hoverPos.x <= padL + plotW && hoverPos.y >= padT && hoverPos.y <= padT + plotH) {
        const hoverEb = xMin + ((hoverPos.x - padL) / plotW) * (xMax - xMin);
        const snappedIdx = Math.max(
          0,
          Math.min(
            sim.ebN0Curves[0].points.length - 1,
            Math.round((hoverEb - xMin) / 0.5)
          )
        );
        ctx.strokeStyle = palette.inkMuted;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverPos.x, padT);
        ctx.lineTo(hoverPos.x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const activeCurve = sim.ebN0Curves.find((c) => c.isActive) ?? sim.ebN0Curves[0];
        const pt = activeCurve.points[snappedIdx];
        const val = errorMetric === 'ber' ? pt.ber : pt.ser;
        const label = `Eb/N₀=${pt.ebN0Db.toFixed(1)}dB · ${activeCurve.label} ${errorMetric.toUpperCase()}=${formatSciProb(val)}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + plotW - tw - 4, Math.max(padL + 4, hoverPos.x + 8));
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.gridMajor;
        ctx.fillRect(bx, padT + plotH - 22, tw, 18);
        ctx.strokeRect(bx, padT + plotH - 22, tw, 18);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, padT + plotH - 9);
      }
    },
    [sim, errorMetric]
  );

  // ==========================================================================
  // Left Control Sidebar
  // ==========================================================================
  const controlSidebar = (
    <div className="space-y-3 text-xs">
      {/* Scheme Switcher */}
      <div>
        <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
          Constellation Scheme
        </div>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
          {(['QPSK', 'M-QAM'] as QpskQamScheme[]).map((sch) => (
            <button
              key={sch}
              type="button"
              onClick={() => handleSchemeSwitch(sch)}
              className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                params.scheme === sch
                  ? 'bg-white text-[#C85A32] border border-[#C85A32]/40 shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {sch === 'QPSK' ? 'QPSK (M=4)' : 'M-QAM'}
            </button>
          ))}
        </div>
      </div>

      {/* M-QAM Order Selector */}
      {params.scheme === 'M-QAM' && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#75736E] font-semibold">
              Square QAM Order
            </span>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              m = {sim.bitsPerSymbol} bits/sym
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {([16, 64] as QamOrder[]).map((ord) => (
              <button
                key={ord}
                type="button"
                onClick={() => setParams((p) => ({ ...p, qamOrder: ord }))}
                className={`py-1.5 rounded border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                  sim.orderM === ord
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {ord}-QAM
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Mapping & Equal-Es Comparison Toggles */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-2">
        <label className="flex items-center justify-between cursor-pointer select-none">
          <span className="font-mono text-[11px] text-[#585651]">Gray-Coded Bit Mapping</span>
          <input
            type="checkbox"
            checked={params.grayCoded}
            onChange={(e) => setParams((p) => ({ ...p, grayCoded: e.target.checked }))}
            className="accent-[#C85A32] cursor-pointer"
          />
        </label>
        <label className="flex items-center justify-between cursor-pointer select-none">
          <span className="font-mono text-[11px] text-[#585651]">Equal-E_s QPSK Overlay</span>
          <input
            type="checkbox"
            checked={params.equalEsComparison}
            onChange={(e) => setParams((p) => ({ ...p, equalEsComparison: e.target.checked }))}
            className="accent-[#2563EB] cursor-pointer"
          />
        </label>
      </div>

      {/* Bitstream Input + Grouped Symbol Strip */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="qam-bitstream-input"
            className="text-[10.5px] font-mono uppercase tracking-wider text-[#75736E] font-semibold"
          >
            Bit Stream ({sim.rawBitCount}b)
          </label>
          <button
            type="button"
            onClick={handleRandomBits}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#C85A32] hover:underline cursor-pointer"
          >
            <Shuffle className="w-3 h-3" />
            <span>Random</span>
          </button>
        </div>
        <input
          id="qam-bitstream-input"
          type="text"
          value={bitDraft}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^01]/g, '').slice(0, 24);
            setBitDraft(raw);
            if (raw.length > 0) {
              setParams((p) => ({ ...p, bitSequence: raw }));
            }
          }}
          onBlur={() => handleBitstreamCommit(bitDraft)}
          placeholder="1011001011100101"
          className="w-full px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs text-[#1A1917] tracking-widest focus:outline-none focus:border-[#C85A32]"
        />
        <div className="text-[10px] font-mono text-[#585651] leading-relaxed break-all">
          Grouped ({sim.bitsPerSymbol}b):{' '}
          <span className="font-semibold text-[#1A1917]">
            {sim.groupedSymbols.map((g) => g.bits).join(' · ')}
          </span>
        </div>
      </div>

      {/* Signal & Channel Sliders */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-2.5">
        <label className="block space-y-1">
          <div className="flex justify-between font-mono text-[11px]">
            <span className="text-[#585651]">Symbol Rate R_s</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {params.symbolRateHz.toFixed(1)} sym/s
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={4.0}
            step={0.5}
            value={params.symbolRateHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, symbolRateHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between font-mono text-[11px]">
            <span className="text-[#585651]">Carrier Freq f_c</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {params.carrierFreqHz.toFixed(0)} Hz
            </span>
          </div>
          <input
            type="range"
            min={6}
            max={24}
            step={1}
            value={params.carrierFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, carrierFreqHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between font-mono text-[11px]">
            <span className="text-[#585651]">Pulse Roll-Off α</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {params.rollOffAlpha.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={1.0}
            step={0.05}
            value={params.rollOffAlpha}
            onChange={(e) =>
              setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#2563EB] cursor-pointer"
          />
        </label>

        <div className="pt-1 border-t border-[#E6E4DD] space-y-1.5">
          <label className="block space-y-1">
            <div className="flex justify-between font-mono text-[11px]">
              <span className="text-[#585651]">SNR (E_s/N₀)</span>
              <span
                className={`font-bold tabular-nums ${
                  params.snrDb < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
                }`}
              >
                {params.snrDb > 0 ? `+${params.snrDb.toFixed(1)}` : params.snrDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-6}
              max={28}
              step={0.5}
              value={params.snrDb}
              onChange={(e) =>
                setParams((p) => ({ ...p, snrDb: parseFloat(e.target.value) }))
              }
              className="w-full accent-[#059669] cursor-pointer"
            />
          </label>
          <div className="flex justify-between font-mono text-[10px] text-[#75736E] tabular-nums">
            <span>E_b/N₀ = {sim.ebN0Db > 0 ? `+${sim.ebN0Db.toFixed(1)}` : sim.ebN0Db.toFixed(1)} dB</span>
            <span>{sim.symbolErrorCount.toLocaleString()} sym err</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10.5px]">
            <span className="text-[#585651]">Realizations (N)</span>
            <span className="font-bold text-[#1A1917] tabular-nums">
              {sim.numRealizations.toLocaleString()} sym
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {REALIZATION_PRESETS.map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setParams((p) => ({ ...p, numRealizations: cnt }))}
                className={`py-1 rounded border text-[10.5px] font-mono font-semibold transition-colors cursor-pointer ${
                  params.numRealizations === cnt
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {formatCountCompact(cnt)}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setParams((p) => ({ ...p, noiseSeed: p.noiseSeed + 1 }))}
          className="w-full py-1.5 px-2.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-mono font-semibold text-[#1A1917] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Resample Noise Cloud</span>
        </button>
      </div>
    </div>
  );

  // ==========================================================================
  // Main Packed Visualization Stage
  // ==========================================================================
  const kpiStrip = (
    <div className="bg-white rounded-lg border border-[#E6E4DD] px-3.5 py-2.5 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Bit Rate (R_b)
        </div>
        <div className="text-sm font-mono font-bold text-[#1A1917] tabular-nums">
          {sim.bitRateBps.toFixed(1)} bps{' '}
          <span className="text-[11px] font-normal text-[#75736E]">({sim.bitsPerSymbol}b/sym)</span>
        </div>
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Bandwidth (B)
        </div>
        <div className="text-sm font-mono font-bold text-[#C85A32] tabular-nums">
          {sim.bandwidthHz.toFixed(2)} Hz
        </div>
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Spectral Eff. (η)
        </div>
        <div className="text-sm font-mono font-bold text-[#2563EB] tabular-nums">
          {sim.spectralEfficiency.toFixed(2)} bps/Hz
        </div>
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Min Distance d_min
        </div>
        <div className="text-sm font-mono font-bold text-[#059669] tabular-nums">
          {sim.dMin.toFixed(3)}{' '}
          <span className="text-[11px] font-normal text-[#75736E]">(E_s=1)</span>
        </div>
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          PAPR / Linearity
        </div>
        <div className="text-sm font-mono font-bold text-[#1A1917] tabular-nums">
          {sim.paprDb.toFixed(2)} dB{' '}
          <span className="text-[11px] font-normal text-[#75736E]">
            {sim.orderM === 4 ? '(Const.)' : '(PA Margin)'}
          </span>
        </div>
      </div>
    </div>
  );

  const workbenchContent = (
    <div className="space-y-3">
      {kpiStrip}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* Left: Quadrature Waveforms + Passband Spectrum */}
        <div className="xl:col-span-7 flex flex-col gap-3 min-w-0">
          <QamCanvasCard
            title="Quadrature Baseband I(t), Q(t) & Passband s(t)"
            rightMeta={`Ts=${(1 / sim.symbolRateHz).toFixed(2)}s · ${sim.groupedSymbols.length} symbols`}
            heightClass="h-52 sm:h-56"
            ariaLabel="QPSK and QAM waveforms"
            deps={[sim, playbackState]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onRender={renderQuadratureWaveforms}
            footer={
              <>
                <span>Terracotta: I(t) · Blue: Q(t) · Green: s(t) = I(t)cos − Q(t)sin</span>
                <span className="tabular-nums">fc={params.carrierFreqHz} Hz</span>
              </>
            }
          />

          <QamCanvasCard
            title="Passband Magnitude Spectrum |S(f)|"
            heightClass="h-44 sm:h-48"
            ariaLabel="QPSK and QAM magnitude spectrum"
            deps={[sim, spectrumMode, params.carrierFreqHz]}
            isGridVisible={isGridVisible}
            onRender={renderSpectrum}
            rightMeta={
              <div className="inline-flex rounded border border-[#E6E4DD] p-0.5 bg-[#FAF9F6]">
                {(['db', 'linear'] as SpectrumDisplayMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSpectrumMode(mode)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase cursor-pointer ${
                      spectrumMode === mode
                        ? 'bg-white text-[#C85A32] font-bold shadow-2xs'
                        : 'text-[#75736E] hover:text-[#1A1917]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            }
            footer={
              <>
                <span>Same occupied bandwidth B = (1+α)R_s across QPSK, 16-QAM &amp; 64-QAM</span>
                <span className="tabular-nums">η = {sim.spectralEfficiency.toFixed(2)} bps/Hz</span>
              </>
            }
          />
        </div>

        {/* Right: Interactive 2D I/Q Constellation & Equal-Es Comparison */}
        <div className="xl:col-span-5 flex flex-col min-w-0">
          <QamCanvasCard
            title={`Interactive 2D Constellation (${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`})`}
            heightClass="h-72 xl:h-[26.5rem]"
            ariaLabel="Interactive 2D QPSK and QAM constellation"
            deps={[sim, params.grayCoded, params.equalEsComparison, constellationView]}
            isGridVisible={isGridVisible}
            enablePanZoom
            panZoom={constellationView}
            onPanZoomChange={setConstellationView}
            onRender={renderConstellation}
            rightMeta={
              <span className="tabular-nums">
                SER: {formatSciProb(sim.theoreticalSer)} (BER≈{formatSciProb(sim.theoreticalBerApprox)})
              </span>
            }
            footer={
              <>
                <span>
                  Shown: {sim.displayedScatterCount.toLocaleString()} / {sim.numRealizations.toLocaleString()} sym · Emp BER={formatSciProb(sim.empiricalBer)}
                </span>
                <span className="tabular-nums">E[|a_k|²] = {sim.avgEnergy.toFixed(2)}</span>
              </>
            }
          />
        </div>
      </div>

      {/* Eb/N0 Theoretical vs Empirical Performance Curve */}
      <QamCanvasCard
        title={`${errorMetric.toUpperCase()} vs. E_b/N₀ Performance Curve (QPSK / 16-QAM / 64-QAM)`}
        subtitle={`Operating at E_b/N₀ = ${sim.ebN0Db > 0 ? `+${sim.ebN0Db.toFixed(1)}` : sim.ebN0Db.toFixed(1)} dB (${params.grayCoded ? 'Gray' : 'Binary'})`}
        heightClass="h-56 sm:h-60"
        ariaLabel="QPSK and QAM Eb/N0 performance curve"
        deps={[sim, errorMetric]}
        isGridVisible={isGridVisible}
        onRender={renderEbN0Curve}
        rightMeta={
          <div className="inline-flex rounded border border-[#E6E4DD] p-0.5 bg-[#FAF9F6]">
            {(['ber', 'ser'] as ErrorCurveMetric[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setErrorMetric(mode)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase cursor-pointer ${
                  errorMetric === mode
                    ? 'bg-white text-[#C85A32] font-bold shadow-2xs'
                    : 'text-[#75736E] hover:text-[#1A1917]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        }
        footer={
          <>
            <span>
              Theory: {errorMetric === 'ber' ? formatSciProb(sim.theoreticalBerApprox) : formatSciProb(sim.theoreticalSer)} · Empirical ({sim.numRealizations.toLocaleString()} sym):{' '}
              {errorMetric === 'ber' ? formatSciProb(sim.empiricalBer) : formatSciProb(sim.empiricalSer)}
            </span>
            <span className="tabular-nums">
              {errorMetric === 'ber'
                ? `${sim.bitErrorCount.toLocaleString()} bit err`
                : `${sim.symbolErrorCount.toLocaleString()} sym err`}
            </span>
          </>
        }
      />
    </div>
  );

  const fullscreenWorkbenchContent = (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-mono font-bold text-[#1A1917]">
          {sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`} · {params.grayCoded ? 'Gray' : 'Binary'} · R_b={sim.bitRateBps.toFixed(1)}bps · η={sim.spectralEfficiency.toFixed(2)}bps/Hz · d_min={sim.dMin.toFixed(3)}
        </span>
        <div className="inline-flex rounded-md border border-[#E6E4DD] bg-[#FAF9F6] p-0.5 text-[11px] font-mono">
          {(
            [
              { id: 'constellation', label: 'I/Q Constellation' },
              { id: 'waveforms', label: 'I/Q & Passband' },
              { id: 'spectrum', label: 'Spectrum' },
              { id: 'ebn0', label: 'Eb/N₀ Curve' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFsActivePanel(tab.id)}
              className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                fsActivePanel === tab.id
                  ? 'bg-white text-[#C85A32] font-bold shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        {fsActivePanel === 'constellation' && (
          <QamCanvasCard
            title={`Interactive 2D Constellation (${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`})`}
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen constellation"
            deps={[sim, params.grayCoded, params.equalEsComparison, constellationView, fsActivePanel]}
            isGridVisible={isGridVisible}
            enablePanZoom
            panZoom={constellationView}
            onPanZoomChange={setConstellationView}
            onRender={renderConstellation}
            footer={
              <>
                <span>
                  Shown: {sim.displayedScatterCount.toLocaleString()} / {sim.numRealizations.toLocaleString()} sym · Drag to pan · Scroll to zoom
                </span>
                <span className="tabular-nums">E[|a_k|²] = {sim.avgEnergy.toFixed(2)}</span>
              </>
            }
          />
        )}
        {fsActivePanel === 'waveforms' && (
          <QamCanvasCard
            title="Quadrature Baseband I(t), Q(t) & Passband s(t)"
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen quadrature waveforms"
            deps={[sim, playbackState, fsActivePanel]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onRender={renderQuadratureWaveforms}
          />
        )}
        {fsActivePanel === 'spectrum' && (
          <QamCanvasCard
            title="Passband Magnitude Spectrum |S(f)|"
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen spectrum"
            deps={[sim, spectrumMode, params.carrierFreqHz, fsActivePanel]}
            isGridVisible={isGridVisible}
            onRender={renderSpectrum}
          />
        )}
        {fsActivePanel === 'ebn0' && (
          <QamCanvasCard
            title={`${errorMetric.toUpperCase()} vs. E_b/N₀ Curve (QPSK / 16-QAM / 64-QAM)`}
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen Eb/N0 curve"
            deps={[sim, errorMetric, fsActivePanel]}
            isGridVisible={isGridVisible}
            onRender={renderEbN0Curve}
            rightMeta={
              <div className="inline-flex rounded border border-[#E6E4DD] p-0.5 bg-[#FAF9F6]">
                {(['ber', 'ser'] as ErrorCurveMetric[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setErrorMetric(mode)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase cursor-pointer ${
                      errorMetric === mode
                        ? 'bg-white text-[#C85A32] font-bold shadow-2xs'
                        : 'text-[#75736E] hover:text-[#1A1917]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            }
            footer={
              <>
                <span>
                  Theory: {errorMetric === 'ber' ? formatSciProb(sim.theoreticalBerApprox) : formatSciProb(sim.theoreticalSer)} · Empirical ({sim.numRealizations.toLocaleString()} sym):{' '}
                  {errorMetric === 'ber' ? formatSciProb(sim.empiricalBer) : formatSciProb(sim.empiricalSer)}
                </span>
                <span className="tabular-nums">Eb/N₀ = {sim.ebN0Db.toFixed(1)} dB</span>
              </>
            }
          />
        )}
      </div>

      <DraggableFullscreenControls
        variant="docked"
        className="bg-white/95 backdrop-blur-sm border border-[#E6E4DD] rounded-lg px-3 py-2 shadow-md shrink-0"
      >
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleSchemeSwitch('QPSK')}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                params.scheme === 'QPSK'
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
              }`}
            >
              QPSK
            </button>
            <button
              type="button"
              onClick={() => setParams((p) => ({ ...p, scheme: 'M-QAM', qamOrder: 16 }))}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                params.scheme === 'M-QAM' && sim.orderM === 16
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
              }`}
            >
              16-QAM
            </button>
            <button
              type="button"
              onClick={() => setParams((p) => ({ ...p, scheme: 'M-QAM', qamOrder: 64 }))}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                params.scheme === 'M-QAM' && sim.orderM === 64
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
              }`}
            >
              64-QAM
            </button>
          </div>

          <label className="flex items-center gap-1.5">
            <span className="text-[#585651]">SNR</span>
            <input
              type="range"
              min={-6}
              max={28}
              step={0.5}
              value={params.snrDb}
              onChange={(e) => setParams((p) => ({ ...p, snrDb: parseFloat(e.target.value) }))}
              className="w-20 accent-[#059669] cursor-pointer"
            />
            <span
              className={`font-bold tabular-nums ${
                params.snrDb < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {params.snrDb > 0 ? `+${params.snrDb.toFixed(1)}` : params.snrDb.toFixed(1)}dB
            </span>
          </label>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() => setIsFsExtraOpen((v) => !v)}
              className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>More</span>
              {isFsExtraOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={() => setPlaybackState((p) => (p === 'playing' ? 'paused' : 'playing'))}
              className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] font-semibold flex items-center gap-1 cursor-pointer"
            >
              {playbackState === 'playing' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{playbackState === 'playing' ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsGridVisible((v) => !v)}
              className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] flex items-center gap-1 cursor-pointer"
            >
              <Grid className="w-3 h-3" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="px-2.5 py-1 bg-[#1A1917] text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Minimize2 className="w-3 h-3" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {isFsExtraOpen && (
          <div className="mt-2 pt-2 border-t border-[#E6E4DD] flex flex-wrap items-center gap-4 text-[11px] font-mono">
            <div className="flex items-center gap-1">
              <span className="text-[#585651]">N:</span>
              {REALIZATION_PRESETS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, numRealizations: cnt }))}
                  className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                    params.numRealizations === cnt
                      ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                  }`}
                >
                  {formatCountCompact(cnt)}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={params.grayCoded}
                onChange={(e) => setParams((p) => ({ ...p, grayCoded: e.target.checked }))}
                className="accent-[#C85A32]"
              />
              <span>Gray Code</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={params.equalEsComparison}
                onChange={(e) => setParams((p) => ({ ...p, equalEsComparison: e.target.checked }))}
                className="accent-[#2563EB]"
              />
              <span>Equal-E_s Ref</span>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[#585651]">R_s</span>
              <input
                type="range"
                min={0.5}
                max={4.0}
                step={0.5}
                value={params.symbolRateHz}
                onChange={(e) => setParams((p) => ({ ...p, symbolRateHz: parseFloat(e.target.value) }))}
                className="w-20 accent-[#C85A32]"
              />
              <span>{params.symbolRateHz.toFixed(1)}</span>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[#585651]">α</span>
              <input
                type="range"
                min={0.05}
                max={1.0}
                step={0.05}
                value={params.rollOffAlpha}
                onChange={(e) => setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))}
                className="w-20 accent-[#2563EB]"
              />
              <span>{params.rollOffAlpha.toFixed(2)}</span>
            </label>
            <button
              type="button"
              onClick={handleResetParameters}
              className="ml-auto px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        )}
      </DraggableFullscreenControls>
    </div>
  );

  const formula =
    sim.orderM === 4
      ? `a_k = \\frac{\\pm 1 \\pm j}{\\sqrt{2}}, \\quad s(t) = I(t)\\cos(2\\pi f_c t) - Q(t)\\sin(2\\pi f_c t), \\quad d_{\\min} = \\sqrt{2}`
      : `I_k, Q_k \\in \\frac{\\{\\pm 1, \\pm 3, \\dots\\}}{${sim.normFactorLabel}}, \\; \\mathbb{E}[|a_k|^2]=1, \\; d_{\\min} = \\sqrt{\\frac{6E_s}{${sim.orderM}-1}} = ${sim.dMin.toFixed(3)}`;

  const dynamicPrinciples = [
    {
      title: 'Equal-Energy Constellation Packing & d_min Contraction',
      body: `Normalizing by 1/${sim.normFactorLabel} keeps E[|a_k|²] = 1 across QPSK, 16-QAM, and 64-QAM. Increasing M packs ${sim.bitsPerSymbol} bits into each symbol at the cost of d_min = ${sim.dMin.toFixed(
        3
      )} (vs. √2 for QPSK).`,
    },
    {
      title: 'Gray Coding & Amplifier Linearity (PAPR)',
      body: `With Gray coding ${
        params.grayCoded ? 'enabled' : 'disabled'
      }, adjacent grid errors flip ${
        params.grayCoded ? 'only 1 bit per nearest-neighbor mistake' : 'multiple bits simultaneously'
      }. Non-constant ${sim.orderM}-QAM envelopes exhibit PAPR = ${sim.paprDb.toFixed(
        2
      )} dB, requiring linear RF amplification.`,
    },
  ];

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={statusLabel}
      statusTone={statusTone}
      statusIcon={
        statusTone === 'nominal' ? (
          <CheckCircle2 className="w-3.5 h-3.5" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5" />
        )
      }
      onNavigateHome={onNavigateHome}
      onNavigateModule={onNavigateModule}
      onResetParameters={handleResetParameters}
      controlSidebar={controlSidebar}
      workbenchContent={workbenchContent}
      fullscreenWorkbenchContent={fullscreenWorkbenchContent}
      playbackState={playbackState}
      onPlay={() => setPlaybackState('playing')}
      onPause={() => setPlaybackState('paused')}
      onResetPlayback={() => {
        setPlaybackState('paused');
        animOffsetRef.current = 0;
      }}
      speed={speed}
      onSpeedChange={setSpeed}
      isGridVisible={isGridVisible}
      onToggleGrid={() => setIsGridVisible((v) => !v)}
      isFullscreen={isFullscreen}
      onToggleFullscreen={setIsFullscreen}
      hideFullscreenHeader={true}
      isLiveSimulationReady={true}
      analyticalFormula={formula}
      analyticalFormulaLabel={`Module 3.8 ${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`} Governing Relation`}
      keyPrinciples={dynamicPrinciples}
      toolbarTitle={`3.8 ${sim.orderM === 4 ? 'QPSK' : `${sim.orderM}-QAM`} Lab`}
      toolbarMeta={`m=${sim.bitsPerSymbol}b · Rb=${sim.bitRateBps.toFixed(1)}bps · η=${sim.spectralEfficiency.toFixed(2)} · d_min=${sim.dMin.toFixed(3)}`}
    />
  );
};

export default Module3_8_QpskQam;
