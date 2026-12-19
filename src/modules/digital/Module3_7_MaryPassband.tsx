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
  MaryScheme,
  MaryOrder,
  MaryPassbandParams,
  DEFAULT_MARY_PASSBAND_PARAMS,
  sanitizeBitString,
} from './types';
import { clampMaryOrder, runMarySimulation } from './maryPassbandEngine';
import { PlaybackState } from '../../components/SimulationToolbar';
import { DraggableFullscreenControls } from '../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';
import {
  getMarySymbolColor,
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

interface LabCanvasCardProps {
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

const LabCanvasCard: React.FC<LabCanvasCardProps> = ({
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
              aria-label="Zoom out signal space"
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
              aria-label="Zoom in signal space"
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

export const Module3_7_MaryPassband: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[6];
  const [params, setParams] = useState<MaryPassbandParams>(DEFAULT_MARY_PASSBAND_PARAMS);
  const [bitDraft, setBitDraft] = useState<string>(DEFAULT_MARY_PASSBAND_PARAMS.bitSequence);
  const [spectrumMode, setSpectrumMode] = useState<SpectrumDisplayMode>('db');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isFsExtraOpen, setIsFsExtraOpen] = useState<boolean>(false);
  const [fsActivePanel, setFsActivePanel] = useState<'waveforms' | 'spectrum' | 'constellation' | 'ebn0'>('waveforms');
  const [errorMetric, setErrorMetric] = useState<ErrorCurveMetric>('ber');
  const [signalSpaceView, setSignalSpaceView] = useState<PanZoomState>(DEFAULT_PAN_ZOOM);

  const animOffsetRef = useRef<number>(0);
  const paintersRef = useRef<Set<() => void>>(new Set());
  const registerLivePainter = useCallback((fn: () => void) => {
    paintersRef.current.add(fn);
    return () => {
      paintersRef.current.delete(fn);
    };
  }, []);

  // Optional continuous symbol scroll animation in Play mode
  useEffect(() => {
    if (playbackState !== 'playing') return;
    const speedFactor = parseFloat(speed) || 1;
    let rafId = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      animOffsetRef.current = (animOffsetRef.current + dt * speedFactor * 0.65) % 1;
      paintersRef.current.forEach((fn) => fn());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playbackState, speed]);

  const sim = useMemo(() => runMarySimulation(params), [params]);

  const availableOrders: MaryOrder[] =
    params.scheme === 'M-PSK' ? [2, 4, 8, 16] : [2, 4, 8];

  const handleSchemeChange = (scheme: MaryScheme) => {
    setParams((prev) => ({
      ...prev,
      scheme,
      orderM: clampMaryOrder(scheme, prev.orderM),
    }));
    setSignalSpaceView(DEFAULT_PAN_ZOOM);
  };

  const handleBitstreamCommit = (raw: string) => {
    const clean = sanitizeBitString(raw, DEFAULT_MARY_PASSBAND_PARAMS.bitSequence, 18);
    setBitDraft(clean);
    setParams((prev) => ({ ...prev, bitSequence: clean }));
  };

  const handleRandomBits = () => {
    const m = Math.round(Math.log2(sim.orderM));
    const len = Math.max(8, Math.min(16, m * 4));
    const rand = Array.from({ length: len }, () => (Math.random() < 0.5 ? '0' : '1')).join('');
    setBitDraft(rand);
    setParams((prev) => ({ ...prev, bitSequence: rand }));
  };

  const handleResetParameters = () => {
    setParams(DEFAULT_MARY_PASSBAND_PARAMS);
    setBitDraft(DEFAULT_MARY_PASSBAND_PARAMS.bitSequence);
    setPlaybackState('paused');
    setSignalSpaceView(DEFAULT_PAN_ZOOM);
    animOffsetRef.current = 0;
  };

  const statusTone: 'nominal' | 'warning' | 'alert' =
    sim.theoreticalSer > 0.1 ? 'alert' : sim.theoreticalSer > 0.01 ? 'warning' : 'nominal';
  const statusLabel =
    statusTone === 'alert'
      ? `High Symbol Error (${formatSciProb(sim.theoreticalSer)})`
      : statusTone === 'warning'
      ? `Moderate Noise Margin (${sim.orderM}-ary)`
      : `Clean ${sim.orderM}-${params.scheme.slice(2)} Separation`;

  // ==========================================================================
  // Canvas Renderers (Dual-Theme Aware)
  // ==========================================================================
  const renderWaveforms = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      isDark: boolean,
      hoverPos: { x: number; y: number } | null
    ) => {
      const padL = 46;
      const padR = 14;
      const padT = 26;
      const padB = 22;
      const plotW = Math.max(40, width - padL - padR);
      const midSplit = padT + (height - padT - padB) * 0.44;
      const topH = Math.max(36, midSplit - padT - 10);
      const botTop = midSplit + 12;
      const botH = Math.max(42, height - padB - botTop);

      const n = sim.tSec.length;
      const totalTime = sim.tSec[n - 1] || 1;
      const shiftFrac = playbackState === 'playing' ? animOffsetRef.current : 0;

      // Symbol boundaries & color-coded grouped bit labels
      for (const grp of sim.groupedSymbols) {
        const x0 = padL + (grp.tStart / totalTime) * plotW;
        const x1 = padL + (grp.tEnd / totalTime) * plotW;
        const symColor = getMarySymbolColor(grp.point.index, sim.orderM, isDark);

        ctx.fillStyle = colorWithAlpha(symColor, isDark ? 0.06 : 0.045);
        ctx.fillRect(x0, padT, Math.max(1, x1 - x0), height - padT - padB);

        ctx.strokeStyle = palette.gridMajor;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, padT);
        ctx.lineTo(x0, height - padB);
        ctx.stroke();
        ctx.setLineDash([]);

        const xMid = (x0 + x1) / 2;
        ctx.fillStyle = symColor;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(grp.bits, xMid, 14);
      }

      // Lane headers
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      const topLaneLabel =
        sim.scheme === 'M-ASK'
          ? 'Baseband x_BB(t) = Σ a_k g(t−kTs)'
          : sim.scheme === 'M-FSK'
          ? 'Instantaneous Tone Offset f_i − f_c (Hz)'
          : 'Quadrature Baseband I(t) & Q(t)';
      ctx.fillText(topLaneLabel, padL + 4, padT + 10);
      ctx.fillText(`Passband s(t) (${sim.orderM}-${sim.scheme.slice(2)})`, padL + 4, botTop + 10);

      // Compute scaling for top lane
      let topMin = -1.2;
      let topMax = 1.2;
      if (sim.scheme === 'M-ASK') {
        topMin = -0.35;
        topMax = Math.max(1.35, sim.orderM - 0.4);
      } else if (sim.scheme === 'M-FSK') {
        const span = Math.max(1.2, (sim.orderM - 1) * params.fskToneHalfStepHz * 1.25);
        topMin = -span;
        topMax = span;
      }

      const mapTopY = (v: number) =>
        padT + topH - ((v - topMin) / (topMax - topMin)) * topH;

      // Zero axis for top lane
      const zeroTopY = mapTopY(0);
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, zeroTopY);
      ctx.lineTo(padL + plotW, zeroTopY);
      ctx.stroke();

      // Draw Top Trace
      ctx.strokeStyle = palette.blue;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const idx = (i + Math.floor(shiftFrac * n)) % n;
        const x = padL + (i / (n - 1)) * plotW;
        const y = mapTopY(sim.basebandI[idx]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (sim.scheme === 'M-PSK') {
        ctx.strokeStyle = palette.emerald;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const idx = (i + Math.floor(shiftFrac * n)) % n;
          const x = padL + (i / (n - 1)) * plotW;
          const y = mapTopY(sim.basebandQ[idx]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Compute scaling for bottom passband lane
      let peakS = 1.1;
      for (let i = 0; i < n; i++) {
        const av = Math.abs(sim.passbandWave[i]);
        if (av > peakS) peakS = av;
      }
      peakS *= 1.15;
      const mapBotY = (v: number) =>
        botTop + botH * 0.5 - (v / peakS) * (botH * 0.45);

      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, botTop + botH * 0.5);
      ctx.lineTo(padL + plotW, botTop + botH * 0.5);
      ctx.stroke();

      ctx.strokeStyle = palette.terracotta;
      ctx.lineWidth = 1.6;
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
        const normX = (hoverPos.x - padL) / plotW;
        const idx = Math.min(n - 1, Math.max(0, Math.round(normX * (n - 1))));
        const effIdx = (idx + Math.floor(shiftFrac * n)) % n;
        ctx.strokeStyle = palette.inkMuted;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverPos.x, padT);
        ctx.lineTo(hoverPos.x, height - padB);
        ctx.stroke();
        ctx.setLineDash([]);

        const tMs = sim.tSec[idx] * 1000;
        const label = `t=${tMs.toFixed(0)}ms · s(t)=${sim.passbandWave[effIdx].toFixed(2)}`;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = palette.gridMajor;
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(width - tw - 6, Math.max(padL, hoverPos.x + 8));
        ctx.fillRect(bx, botTop + 2, tw, 18);
        ctx.strokeRect(bx, botTop + 2, tw, 18);
        ctx.fillStyle = palette.ink;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, botTop + 14);
      }

      // Y axis labels
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(topMax.toFixed(1), padL - 5, padT + 10);
      ctx.fillText(topMin.toFixed(1), padL - 5, padT + topH);
      ctx.fillText(`+${peakS.toFixed(1)}`, padL - 5, botTop + 10);
      ctx.fillText(`-${peakS.toFixed(1)}`, padL - 5, botTop + botH);

      // X axis time ticks
      ctx.textAlign = 'center';
      ctx.fillText('0 s', padL, height - 6);
      ctx.fillText(`${(totalTime / 2).toFixed(2)} s`, padL + plotW / 2, height - 6);
      ctx.fillText(`${totalTime.toFixed(2)} s`, padL + plotW, height - 6);
    },
    [sim, params.fskToneHalfStepHz, playbackState]
  );

  const renderSpectrum = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      palette: CanvasThemePalette,
      isDark: boolean,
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

      // Occupied bandwidth shaded zone around f_c
      const fLow = Math.max(0, sim.carrierFreqHz - sim.bandwidthHz / 2);
      const fHigh = Math.min(fMax, sim.carrierFreqHz + sim.bandwidthHz / 2);
      ctx.fillStyle = palette.terracottaSoft;
      ctx.fillRect(mapX(fLow), padT, Math.max(2, mapX(fHigh) - mapX(fLow)), plotH);

      // For M-FSK, draw color-coded vertical tone lines matching the correlator bank
      if (sim.scheme === 'M-FSK') {
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        for (const c of sim.constellation) {
          if (c.freqHz <= fMax) {
            const tx = mapX(c.freqHz);
            ctx.strokeStyle = getMarySymbolColor(c.index, sim.orderM, isDark);
            ctx.beginPath();
            ctx.moveTo(tx, padT);
            ctx.lineTo(tx, padT + plotH);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // Spectrum curve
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

      // Bandwidth callout bracket at top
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
      ctx.fillText(`B = ${sim.bandwidthHz.toFixed(2)} Hz`, (xL + xR) / 2, padT + 20);

      // Axes & Ticks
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
      ctx.fillText(`fc=${sim.carrierFreqHz}Hz`, mapX(sim.carrierFreqHz), height - 6);
      ctx.fillText(`${fMax.toFixed(0)} Hz`, padL + plotW, height - 6);

      if (hoverPos && hoverPos.x >= padL && hoverPos.x <= padL + plotW) {
        const hoverF = ((hoverPos.x - padL) / plotW) * fMax;
        ctx.strokeStyle = palette.axisMuted;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hoverPos.x, padT);
        ctx.lineTo(hoverPos.x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(`f=${hoverF.toFixed(1)} Hz`, Math.min(width - 78, hoverPos.x + 5), padT + 32);
      }
    },
    [sim, spectrumMode]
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
      const { zoom, panX, panY } = signalSpaceView;

      if (sim.scheme === 'M-ASK') {
        const padL = 28;
        const padR = 24;
        const padT = 32;
        const padB = 34;
        const plotW = width - padL - padR;
        const plotH = height - padT - padB;
        const minA = -0.7;
        const maxA = sim.orderM - 0.3;
        const aCenter = (minA + maxA) / 2;
        const pxPerUnit = (plotW / (maxA - minA)) * zoom;
        const mapX = (a: number) => padL + plotW / 2 + panX + (a - aCenter) * pxPerUnit;
        const cy = padT + plotH * 0.56 + panY;

        ctx.save();
        ctx.beginPath();
        ctx.rect(4, 24, width - 8, height - 46);
        ctx.clip();

        // Subtle color-coded decision regions for each amplitude level
        for (const c of sim.constellation) {
          const leftBound = c.index === 0 ? -10 : c.index - 0.5;
          const rightBound = c.index === sim.orderM - 1 ? sim.orderM + 10 : c.index + 0.5;
          const xL = Math.max(0, mapX(leftBound));
          const xR = Math.min(width, mapX(rightBound));
          if (xR > xL) {
            ctx.fillStyle = colorWithAlpha(
              getMarySymbolColor(c.index, sim.orderM, isDark),
              isDark ? 0.1 : 0.06
            );
            ctx.fillRect(xL, 26, xR - xL, height - 50);
          }
        }

        // Horizontal 1D axis
        ctx.strokeStyle = palette.axis;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(width, cy);
        ctx.stroke();

        // Decision thresholds
        ctx.strokeStyle = palette.amber;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([4, 4]);
        for (const thr of sim.askThresholds) {
          const tx = mapX(thr);
          ctx.beginPath();
          ctx.moveTo(tx, 26);
          ctx.lineTo(tx, height - 24);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Noisy scatter colored by transmitted symbol; red ring on error
        for (const s of sim.noisyScatter) {
          const sx = mapX(s.iVal);
          const sy = cy + s.qVal * (plotH * 0.36 * zoom);
          if (sx < -6 || sx > width + 6 || sy < 20 || sy > height - 20) continue;
          const symColor = getMarySymbolColor(s.idealIndex, sim.orderM, isDark);
          ctx.fillStyle = colorWithAlpha(symColor, s.isError ? 0.85 : 0.42);
          ctx.beginPath();
          ctx.arc(sx, sy, s.isError ? 2.9 : 2.1, 0, Math.PI * 2);
          ctx.fill();
          if (s.isError) {
            ctx.strokeStyle = palette.red;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(sx, sy, 4.3, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Ideal amplitude states {0, A, 2A, ...} with distinct colors
        for (const c of sim.constellation) {
          const cx = mapX(c.iCoord);
          const symColor = getMarySymbolColor(c.index, sim.orderM, isDark);
          ctx.fillStyle = symColor;
          ctx.strokeStyle = palette.halo;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 6.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = symColor;
          ctx.font = 'bold 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(c.bits, cx, cy - 16);
          ctx.fillStyle = palette.inkMuted;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText(c.levelOrIndex === 0 ? '0' : `${c.levelOrIndex}A`, cx, cy + 20);
        }
        ctx.restore();

        // Pinned summary & threshold caption
        ctx.fillStyle = palette.ink;
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `1D Unipolar {0..${sim.orderM - 1}A} · E[a_k²]=${sim.avgAmplitudeEnergy.toFixed(2)}A²`,
          padL,
          18
        );
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(
          `Colors = tx symbol · Red ring = decision error (${sim.symbolErrorCount}/${sim.numRealizations.toLocaleString()})`,
          padL,
          height - 10
        );
        return;
      }

      if (sim.scheme === 'M-FSK') {
        const padL = 44;
        const padR = 18;
        const padT = 30;
        const padB = 34;
        const plotW = width - padL - padR;
        const plotH = height - padT - padB;
        const xStart = padL + plotW / 2 + panX - (plotW * zoom) / 2;
        const barSlot = (plotW * zoom) / sim.orderM;
        const baseLineY = padT + plotH / 2 + panY + (plotH * zoom) / 2;

        const recentSample = sim.noisyScatter[sim.noisyScatter.length - 1];
        const binVals = recentSample?.toneBinEnergies ?? [];

        const mapCorrY = (v: number) =>
          baseLineY - Math.max(0, Math.min(1.3, (v + 0.15) / 1.4)) * (plotH * zoom);

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL - 4, 24, plotW + 14, height - 26);
        ctx.clip();

        ctx.strokeStyle = palette.axis;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(
          Math.max(padL, xStart),
          Math.min(baseLineY, padT + (1 - zoom) * plotH * 0.5 + panY)
        );
        ctx.lineTo(Math.max(padL, xStart), baseLineY);
        ctx.lineTo(xStart + plotW * zoom, baseLineY);
        ctx.stroke();

        for (let i = 0; i < sim.constellation.length; i++) {
          const c = sim.constellation[i];
          const cx = xStart + (i + 0.5) * barSlot;
          const bw = Math.min(64, barSlot * 0.54);
          const corrVal = binVals[i] ?? (i === 0 ? 1 : 0);
          const topY = mapCorrY(corrVal);
          const isWinner = recentSample?.detectedIndex === i;
          const isTx = recentSample?.idealIndex === i;
          const symColor = getMarySymbolColor(c.index, sim.orderM, isDark);

          ctx.fillStyle = colorWithAlpha(symColor, isWinner ? 0.88 : 0.42);
          ctx.fillRect(cx - bw / 2, topY, bw, baseLineY - topY);

          if (isWinner) {
            ctx.strokeStyle = recentSample?.isError ? palette.red : palette.ink;
            ctx.lineWidth = recentSample?.isError ? 2.4 : 1.8;
            ctx.strokeRect(cx - bw / 2, topY, bw, baseLineY - topY);
          }

          if (isTx) {
            ctx.fillStyle = symColor;
            ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('TX', cx, Math.max(34, topY - 5));
          }

          // Ideal orthogonal unit tone marker
          const unitY = mapCorrY(1.0);
          ctx.strokeStyle = symColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - bw * 0.58, unitY);
          ctx.lineTo(cx + bw * 0.58, unitY);
          ctx.stroke();

          ctx.fillStyle = symColor;
          ctx.font = 'bold 10.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(c.bits, cx, baseLineY + 13);
          ctx.fillStyle = palette.inkMuted;
          ctx.font = '9.5px "JetBrains Mono", monospace';
          ctx.fillText(`${c.freqHz.toFixed(1)}Hz`, cx, baseLineY + 25);
        }
        ctx.restore();

        ctx.fillStyle = palette.ink;
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `${sim.orderM}-Tone Correlator Bank · 2Δf = ${sim.toneSpacingHz.toFixed(1)} Hz`,
          padL,
          18
        );
        const unitLabelY = mapCorrY(1.0) + 3;
        if (unitLabelY > 26 && unitLabelY < height - 10) {
          ctx.fillStyle = palette.inkMuted;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('1.0', padL - 5, unitLabelY);
        }
        return;
      }

      // M-PSK 2D Unit-Circle Constellation with distinct per-symbol colors & wedge tints
      const cx = width / 2 + panX;
      const cy = height / 2 + 4 + panY;
      const radiusPx = Math.min(width, height) * 0.34 * zoom;
      const theta0 = (params.pskPhaseOffsetDeg * Math.PI) / 180;
      const raySpan = Math.max(width, height, radiusPx * 1.45);

      ctx.save();
      ctx.beginPath();
      ctx.rect(2, 22, width - 4, height - 42);
      ctx.clip();

      // Subtle color-tinted decision wedges matching each constellation point
      const halfSector = Math.PI / sim.orderM;
      for (let i = 0; i < sim.orderM; i++) {
        const centerAngle = theta0 + (2 * Math.PI * i) / sim.orderM;
        const symColor = getMarySymbolColor(i, sim.orderM, isDark);
        ctx.fillStyle = colorWithAlpha(symColor, isDark ? 0.09 : 0.055);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        // Canvas Y increases downward so invert angle signs
        ctx.arc(cx, cy, raySpan, -(centerAngle + halfSector), -(centerAngle - halfSector), false);
        ctx.closePath();
        ctx.fill();
      }

      // Axes extending cleanly across the visible plot
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();

      // Unit Circle
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Angular Decision Wedges (bisectors between points)
      ctx.strokeStyle = colorWithAlpha(palette.amber, 0.72);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      for (let i = 0; i < sim.orderM; i++) {
        const boundaryAngle = theta0 + ((2 * i + 1) * Math.PI) / sim.orderM;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
          cx + Math.cos(boundaryAngle) * raySpan,
          cy - Math.sin(boundaryAngle) * raySpan
        );
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Highlight d_min chord between symbol 0 and symbol 1
      if (sim.constellation.length >= 2) {
        const p0 = sim.constellation[0];
        const p1 = sim.constellation[1];
        const x0 = cx + p0.iCoord * radiusPx;
        const y0 = cy - p0.qCoord * radiusPx;
        const x1 = cx + p1.iCoord * radiusPx;
        const y1 = cy - p1.qCoord * radiusPx;
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = palette.ink;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`d_min=${sim.dMin.toFixed(3)}`, (x0 + x1) / 2 + 6, (y0 + y1) / 2 - 4);
      }

      // Noisy received scatter points colored by TRANSMITTED symbol; red outline flags errors
      for (const s of sim.noisyScatter) {
        const sx = cx + s.iVal * radiusPx;
        const sy = cy - s.qVal * radiusPx;
        if (sx < -6 || sx > width + 6 || sy < 16 || sy > height - 16) continue;
        const symColor = getMarySymbolColor(s.idealIndex, sim.orderM, isDark);
        ctx.fillStyle = colorWithAlpha(symColor, s.isError ? 0.82 : 0.42);
        ctx.beginPath();
        ctx.arc(sx, sy, s.isError ? 2.6 : 2.0, 0, Math.PI * 2);
        ctx.fill();
        if (s.isError) {
          ctx.strokeStyle = palette.red;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Ideal constellation points & color-matched bit labels
      let hoveredPoint = sim.constellation[0];
      let minHoverDist = Infinity;
      for (const pt of sim.constellation) {
        const px = cx + pt.iCoord * radiusPx;
        const py = cy - pt.qCoord * radiusPx;
        const symColor = getMarySymbolColor(pt.index, sim.orderM, isDark);

        if (hoverPos) {
          const hd = Math.hypot(hoverPos.x - px, hoverPos.y - py);
          if (hd < minHoverDist) {
            minHoverDist = hd;
            hoveredPoint = pt;
          }
        }

        ctx.fillStyle = symColor;
        ctx.strokeStyle = palette.halo;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, sim.orderM === 16 ? 5.2 : 6.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Radial outward label
        const lx = cx + pt.iCoord * (radiusPx + 19);
        const ly = cy - pt.qCoord * (radiusPx + 19);
        ctx.fillStyle = symColor;
        ctx.font =
          sim.orderM === 16
            ? 'bold 9.5px "JetBrains Mono", monospace'
            : 'bold 10.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(pt.bits, lx, ly + 3);
      }
      ctx.restore();

      // Pinned top metadata & axis labels
      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        `${sim.orderM}-PSK Unit Circle · Δθ = ${(360 / sim.orderM).toFixed(1)}°`,
        12,
        18
      );
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      if (cx > 195 && cx < width - 105) {
        ctx.fillText('Q', cx - 6, 18);
      }
      if (cy > 34 && cy < height - 24) {
        ctx.fillText('I', width - 10, cy - 6);
      }

      if (hoverPos && minHoverDist < 42 && hoveredPoint) {
        const deg = ((hoveredPoint.phaseRad * 180) / Math.PI) % 360;
        ctx.fillStyle = palette.ink;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `Sym "${hoveredPoint.bits}" · θ=${deg.toFixed(1)}° · (${hoveredPoint.iCoord.toFixed(
            2
          )}, ${hoveredPoint.qCoord.toFixed(2)})`,
          12,
          height - 10
        );
      } else {
        ctx.fillStyle = palette.inkMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `Dot color = tx symbol · Red ring = error (${sim.symbolErrorCount.toLocaleString()}/${sim.numRealizations.toLocaleString()})`,
          12,
          height - 10
        );
      }
    },
    [sim, params.pskPhaseOffsetDeg, signalSpaceView]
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

      const xMin = -10;
      const xMax = 22;
      const logMin = -6; // 10^-6
      const logMax = 0; // 10^0

      const mapX = (eb: number) => padL + ((eb - xMin) / (xMax - xMin)) * plotW;
      const mapY = (prob: number) => {
        const clamped = Math.max(Math.pow(10, logMin), Math.min(1, prob));
        const lg = Math.log10(clamped);
        return padT + ((logMax - lg) / (logMax - logMin)) * plotH;
      };

      // Log decade grid lines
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

      // Vertical dB ticks including negative region highlight
      const zeroX = mapX(0);
      ctx.fillStyle = isDark ? 'rgba(248, 113, 113, 0.05)' : 'rgba(220, 38, 38, 0.035)';
      ctx.fillRect(padL, padT, Math.max(0, zeroX - padL), plotH);

      for (let db = -10; db <= 22; db += 4) {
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

      // Draw each curve in family
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      for (const curve of sim.ebN0Curves) {
        const cColor = getCurveColor(curve.orderM, isDark);
        ctx.strokeStyle = cColor;
        ctx.lineWidth = curve.isActive ? 2.6 : 1.5;
        ctx.globalAlpha = curve.isActive ? 1 : 0.72;
        if (!curve.isActive) ctx.setLineDash([5, 4]);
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

      // Operating point vertical crosshair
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

        // Theoretical point dot
        const theoVal = errorMetric === 'ber' ? sim.theoreticalBer : sim.theoreticalSer;
        const activeColor = getCurveColor(sim.orderM, isDark);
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

        // Empirical Monte-Carlo marker (hollow diamond)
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

      // Negative SNR zone tag
      ctx.fillStyle = colorWithAlpha(palette.red, 0.72);
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('← Negative Eb/N₀', padL + 5, padT + 11);

      // Legend box (top right)
      const legendW = 132;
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
        const cColor = getCurveColor(curve.orderM, isDark);
        ctx.strokeStyle = cColor;
        ctx.lineWidth = curve.isActive ? 2.5 : 1.4;
        if (!curve.isActive) ctx.setLineDash([4, 3]);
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
        ctx.fillText(`${curve.label}${curve.isActive ? ' (active)' : ''}`, lx + 29, ry);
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

      // Hover readout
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
          Modulation Family
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
          {(['M-ASK', 'M-FSK', 'M-PSK'] as MaryScheme[]).map((sch) => (
            <button
              key={sch}
              type="button"
              onClick={() => handleSchemeChange(sch)}
              className={`py-1.5 px-1 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                params.scheme === sch
                  ? 'bg-white text-[#C85A32] border border-[#C85A32]/40 shadow-2xs'
                  : 'text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {sch}
            </button>
          ))}
        </div>
      </div>

      {/* Order M Selector */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#75736E] font-semibold">
            Modulation Order M
          </span>
          <span className="font-mono font-bold text-[#C85A32] tabular-nums">
            m = {sim.bitsPerSymbol} bits/sym
          </span>
        </div>
        <div
          className={`grid gap-1 ${
            availableOrders.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {availableOrders.map((ord) => (
            <button
              key={ord}
              type="button"
              onClick={() => setParams((p) => ({ ...p, orderM: ord }))}
              className={`py-1.5 rounded border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                sim.orderM === ord
                  ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              M={ord}
            </button>
          ))}
        </div>
      </div>

      {/* Bitstream Input + Grouped Symbol Preview */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="mary-bitstream-input"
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
          id="mary-bitstream-input"
          type="text"
          value={bitDraft}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^01]/g, '').slice(0, 18);
            setBitDraft(raw);
            if (raw.length > 0) {
              setParams((p) => ({ ...p, bitSequence: raw }));
            }
          }}
          onBlur={() => handleBitstreamCommit(bitDraft)}
          placeholder="101100111000"
          className="w-full px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs text-[#1A1917] tracking-widest focus:outline-none focus:border-[#C85A32]"
        />
        <div className="text-[10px] font-mono text-[#585651] leading-relaxed break-all">
          Grouped ({sim.bitsPerSymbol}b):{' '}
          <span className="font-semibold text-[#1A1917]">
            {sim.groupedSymbols.map((g) => g.bits).join(' · ')}
          </span>
        </div>
      </div>

      {/* Primary Numeric Sliders */}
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

        {params.scheme === 'M-FSK' && (
          <label className="block space-y-1">
            <div className="flex justify-between font-mono text-[11px]">
              <span className="text-[#585651]">Tone Half-Step Δf</span>
              <span className="font-bold text-[#2563EB] tabular-nums">
                {params.fskToneHalfStepHz.toFixed(2)} Hz (2Δf={sim.toneSpacingHz.toFixed(1)})
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.25}
              value={params.fskToneHalfStepHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, fskToneHalfStepHz: parseFloat(e.target.value) }))
              }
              className="w-full accent-[#2563EB] cursor-pointer"
            />
          </label>
        )}

        {params.scheme === 'M-PSK' && (
          <label className="block space-y-1">
            <div className="flex justify-between font-mono text-[11px]">
              <span className="text-[#585651]">Reference Phase θ₀</span>
              <span className="font-bold text-[#1A1917] tabular-nums">
                {params.pskPhaseOffsetDeg}°
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={45}
              step={15}
              value={params.pskPhaseOffsetDeg}
              onChange={(e) =>
                setParams((p) => ({ ...p, pskPhaseOffsetDeg: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-[#C85A32] cursor-pointer"
            />
          </label>
        )}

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
              max={24}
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
  // Main Packed Visualization Stage (Fits Non-Scrolling Desktop Viewport)
  // ==========================================================================
  const kpiStrip = (
    <div className="bg-white rounded-lg border border-[#E6E4DD] px-3.5 py-2.5 shadow-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Bits / Symbol (m)
        </div>
        <div className="text-sm font-mono font-bold text-[#1A1917] tabular-nums">
          {sim.bitsPerSymbol} bits <span className="text-[11px] font-normal text-[#75736E]">(M={sim.orderM})</span>
        </div>
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E]">
          Bit Rate (R_b = mR_s)
        </div>
        <div className="text-sm font-mono font-bold text-[#1A1917] tabular-nums">
          {sim.bitRateBps.toFixed(1)} bps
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
          {sim.scheme === 'M-ASK'
            ? 'Avg Energy E[a_k²]'
            : sim.scheme === 'M-FSK'
            ? 'Tone Spacing 2Δf'
            : 'Min Dist. d_min'}
        </div>
        <div className="text-sm font-mono font-bold text-[#059669] tabular-nums">
          {sim.scheme === 'M-ASK'
            ? `${sim.avgAmplitudeEnergy.toFixed(2)} A²`
            : sim.scheme === 'M-FSK'
            ? `${sim.toneSpacingHz.toFixed(2)} Hz`
            : `${sim.dMin.toFixed(3)}`}
        </div>
      </div>
    </div>
  );

  const workbenchContent = (
    <div className="space-y-3">
      {kpiStrip}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* Left Column: Waveforms + Magnitude Spectrum */}
        <div className="xl:col-span-7 flex flex-col gap-3 min-w-0">
          <LabCanvasCard
            title={`Baseband & Passband Waveforms (${sim.orderM}-${sim.scheme.slice(2)})`}
            rightMeta={`Ts=${(1 / sim.symbolRateHz).toFixed(2)}s · ${sim.groupedSymbols.length} symbols`}
            heightClass="h-52 sm:h-56"
            ariaLabel="M-ary passband waveforms"
            deps={[sim, playbackState]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onRender={renderWaveforms}
            footer={
              <>
                <span>
                  {sim.scheme === 'M-ASK'
                    ? 'Blue: x_BB(t) · Terracotta: s(t) = a_k g(t)cos(2πf_c t)'
                    : sim.scheme === 'M-FSK'
                    ? 'Blue: tone offset f_i − f_c · Terracotta: constant-envelope s(t)'
                    : 'Blue: I(t) · Green: Q(t) · Terracotta: s(t)'}
                </span>
                <span className="tabular-nums">fc={sim.carrierFreqHz} Hz</span>
              </>
            }
          />

          <LabCanvasCard
            title="Passband Magnitude Spectrum |S(f)|"
            heightClass="h-44 sm:h-48"
            ariaLabel="M-ary passband magnitude spectrum"
            deps={[sim, spectrumMode]}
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
                <span>
                  {sim.scheme === 'M-FSK'
                    ? `Tone spread expands bandwidth with M (${sim.orderM} tones at 2Δf=${sim.toneSpacingHz.toFixed(1)}Hz)`
                    : `Main-lobe null-to-null width B = (1+α)R_s = ${sim.bandwidthHz.toFixed(2)} Hz`}
                </span>
                <span className="tabular-nums">η = {sim.spectralEfficiency.toFixed(2)} bps/Hz</span>
              </>
            }
          />
        </div>

        {/* Right Column: Constellation / Signal-Space View */}
        <div className="xl:col-span-5 flex flex-col min-w-0">
          <LabCanvasCard
            title={
              sim.scheme === 'M-ASK'
                ? '1D Amplitude Signal Space & ML Thresholds'
                : sim.scheme === 'M-FSK'
                ? 'Orthogonal Frequency Tone Bank (M-FSK)'
                : `${sim.orderM}-PSK Unit-Circle Constellation`
            }
            heightClass="h-72 xl:h-[26.5rem]"
            ariaLabel="M-ary constellation and noise scatter"
            deps={[sim, params.pskPhaseOffsetDeg, signalSpaceView]}
            isGridVisible={isGridVisible}
            enablePanZoom
            panZoom={signalSpaceView}
            onPanZoomChange={setSignalSpaceView}
            onRender={renderConstellation}
            rightMeta={
              <span className="tabular-nums">
                SER: {formatSciProb(sim.theoreticalSer)} (Sim: {formatSciProb(sim.empiricalSer)})
              </span>
            }
            footer={
              <>
                <span>
                  Shown: {sim.displayedScatterCount.toLocaleString()} / {sim.numRealizations.toLocaleString()} sym · Drag/scroll to zoom
                </span>
                <span className="tabular-nums">d_min = {sim.dMin.toFixed(3)}</span>
              </>
            }
          />
        </div>
      </div>

      {/* Eb/N0 Theoretical vs Empirical Performance Curve */}
      <LabCanvasCard
        title={`${errorMetric.toUpperCase()} vs. E_b/N₀ Performance Curve (${params.scheme} Family)`}
        subtitle={`Operating at E_b/N₀ = ${sim.ebN0Db > 0 ? `+${sim.ebN0Db.toFixed(1)}` : sim.ebN0Db.toFixed(1)} dB`}
        heightClass="h-56 sm:h-60"
        ariaLabel="M-ary Eb/N0 performance curve"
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
              Theory: {errorMetric === 'ber' ? formatSciProb(sim.theoreticalBer) : formatSciProb(sim.theoreticalSer)} · Empirical ({sim.numRealizations.toLocaleString()} sym):{' '}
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
          {sim.orderM}-{sim.scheme.slice(2)} · R_b={sim.bitRateBps.toFixed(1)}bps · B={sim.bandwidthHz.toFixed(2)}Hz · η={sim.spectralEfficiency.toFixed(2)}bps/Hz
        </span>
        <div className="inline-flex rounded-md border border-[#E6E4DD] bg-[#FAF9F6] p-0.5 text-[11px] font-mono">
          {(
            [
              { id: 'waveforms', label: 'Waveforms' },
              { id: 'spectrum', label: 'Spectrum' },
              { id: 'constellation', label: 'Signal Space' },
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
        {fsActivePanel === 'waveforms' && (
          <LabCanvasCard
            title={`Baseband & Passband Waveforms (${sim.orderM}-${sim.scheme.slice(2)})`}
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen waveforms"
            deps={[sim, playbackState, fsActivePanel]}
            isGridVisible={isGridVisible}
            registerLivePainter={registerLivePainter}
            onRender={renderWaveforms}
          />
        )}
        {fsActivePanel === 'spectrum' && (
          <LabCanvasCard
            title="Passband Magnitude Spectrum |S(f)|"
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen spectrum"
            deps={[sim, spectrumMode, fsActivePanel]}
            isGridVisible={isGridVisible}
            onRender={renderSpectrum}
          />
        )}
        {fsActivePanel === 'constellation' && (
          <LabCanvasCard
            title={`${sim.orderM}-${sim.scheme.slice(2)} Signal Space`}
            cardClassName="flex-1 min-h-0"
            heightClass="flex-1 min-h-[260px]"
            ariaLabel="Fullscreen constellation"
            deps={[sim, params.pskPhaseOffsetDeg, signalSpaceView, fsActivePanel]}
            isGridVisible={isGridVisible}
            enablePanZoom
            panZoom={signalSpaceView}
            onPanZoomChange={setSignalSpaceView}
            onRender={renderConstellation}
            footer={
              <>
                <span>
                  Shown: {sim.displayedScatterCount.toLocaleString()} / {sim.numRealizations.toLocaleString()} sym · Drag to pan · Scroll to zoom
                </span>
                <span className="tabular-nums">d_min = {sim.dMin.toFixed(3)}</span>
              </>
            }
          />
        )}
        {fsActivePanel === 'ebn0' && (
          <LabCanvasCard
            title={`${errorMetric.toUpperCase()} vs. E_b/N₀ Curve (${params.scheme} Family)`}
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
                  Theory: {errorMetric === 'ber' ? formatSciProb(sim.theoreticalBer) : formatSciProb(sim.theoreticalSer)} · Empirical ({sim.numRealizations.toLocaleString()} sym):{' '}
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
            {(['M-ASK', 'M-FSK', 'M-PSK'] as MaryScheme[]).map((sch) => (
              <button
                key={sch}
                type="button"
                onClick={() => handleSchemeChange(sch)}
                className={`px-2 py-0.5 rounded border cursor-pointer ${
                  params.scheme === sch
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                }`}
              >
                {sch}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {availableOrders.map((ord) => (
              <button
                key={ord}
                type="button"
                onClick={() => setParams((p) => ({ ...p, orderM: ord }))}
                className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                  sim.orderM === ord
                    ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                }`}
              >
                M={ord}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5">
            <span className="text-[#585651]">SNR</span>
            <input
              type="range"
              min={-6}
              max={24}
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
              <span className="text-[#585651]">f_c</span>
              <input
                type="range"
                min={6}
                max={24}
                step={1}
                value={params.carrierFreqHz}
                onChange={(e) => setParams((p) => ({ ...p, carrierFreqHz: parseFloat(e.target.value) }))}
                className="w-20 accent-[#C85A32]"
              />
              <span>{params.carrierFreqHz}Hz</span>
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

  const schemeFormula =
    params.scheme === 'M-ASK'
      ? `x_{BB}(t) = \\sum_k a_k g(t-kT_s), \\; a_k \\in \\{0,A,\\dots,${sim.orderM - 1}A\\}, \\; \\mathbb{E}[a_k^2]=${sim.avgAmplitudeEnergy.toFixed(2)}A^2`
      : params.scheme === 'M-FSK'
      ? `f_i = f_c + (2i - ${sim.orderM} + 1)\\Delta f, \\; B \\approx (${sim.orderM}-1)(2\\Delta f) + (1+\\alpha)R_s`
      : `a_i = e^{j(\\theta_0 + 2\\pi i/${sim.orderM})}, \\; d_{\\min} = 2\\sin\\!\\left(\\frac{\\pi}{${sim.orderM}}\\right) = ${sim.dMin.toFixed(3)}`;

  const dynamicPrinciples = [
    {
      title: `${sim.orderM}-${params.scheme.slice(2)} Rate vs. Bandwidth Trade-off`,
      body: `Grouping m = ${sim.bitsPerSymbol} bits per symbol lifts R_b to ${sim.bitRateBps.toFixed(
        1
      )} bps. ${
        params.scheme === 'M-FSK'
          ? `Because M-FSK uses ${sim.orderM} orthogonal tones spaced by 2Δf = ${sim.toneSpacingHz.toFixed(
              1
            )} Hz, bandwidth grows to ${sim.bandwidthHz.toFixed(2)} Hz.`
          : `For ${params.scheme}, passband bandwidth remains B = (1 + α)R_s = ${sim.bandwidthHz.toFixed(
              2
            )} Hz, raising spectral efficiency η to ${sim.spectralEfficiency.toFixed(2)} bps/Hz.`
      }`,
    },
    {
      title: 'AWGN Distance & Symbol Error Sensitivity',
      body:
        params.scheme === 'M-ASK'
          ? `Adjacent levels sit Δ = A apart across {0..${sim.orderM - 1}A} with average level energy E[a_k²] = ${sim.avgAmplitudeEnergy.toFixed(
              2
            )}A², demanding higher transmit power as M rises.`
          : params.scheme === 'M-FSK'
          ? `Constant-envelope pulses resist amplitude nonlinearities and gain power efficiency as M increases, trading spectral efficiency (η = ${sim.spectralEfficiency.toFixed(
              2
            )} bps/Hz) for orthogonal tone space.`
          : `Unit-circle phases step by Δθ = ${(360 / sim.orderM).toFixed(
              1
            )}° so d_min = 2 sin(π/${sim.orderM}) = ${sim.dMin.toFixed(
              3
            )} shrinks rapidly at high M, raising phase-noise and AWGN sensitivity.`,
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
      analyticalFormula={schemeFormula}
      analyticalFormulaLabel={`Module 3.7 ${sim.orderM}-${params.scheme.slice(2)} Governing Relation`}
      keyPrinciples={dynamicPrinciples}
      toolbarTitle={`3.7 ${sim.orderM}-${params.scheme.slice(2)} Lab`}
      toolbarMeta={`m=${sim.bitsPerSymbol}b · Rb=${sim.bitRateBps.toFixed(1)}bps · B=${sim.bandwidthHz.toFixed(2)}Hz · η=${sim.spectralEfficiency.toFixed(2)}`}
    />
  );
};

export default Module3_7_MaryPassband;
