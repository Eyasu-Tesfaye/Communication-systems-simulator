import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useId,
} from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react';

export interface ChartPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ChartViewportContext {
  width: number;
  height: number;
  pad: ChartPadding;
  plotW: number;
  plotH: number;
  xDomain: [number, number];
  yDomain: [number, number];
  baseXDomain: [number, number];
  baseYDomain: [number, number];
  zoomLevel: number;
  isZoomed: boolean;
  isExpanded: boolean;
  isPanning: boolean;
  clipId: string;
  xToPx: (x: number) => number;
  yToPx: (y: number) => number;
  pxToX: (px: number) => number;
  pxToY: (py: number) => number;
  resetView: () => void;
}

export interface PlotHoverPoint {
  dataX: number;
  dataY: number;
  pxX: number;
  pxY: number;
  width: number;
  height: number;
  isInsidePlot: boolean;
}

export interface InteractiveChartViewportProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerExtra?: React.ReactNode;
  legendBar?: React.ReactNode;
  baseXDomain: [number, number];
  baseYDomain: [number, number];
  padding?: ChartPadding;
  zoomX?: boolean;
  zoomY?: boolean;
  maxZoom?: number;
  resetKey?: string | number;
  cardClassName?: string;
  plotClassName?: string;
  minHeight?: number;
  onPlotClick?: (dataX: number, dataY: number) => void;
  onPlotScrub?: (dataX: number, dataY: number, phase: 'start' | 'move' | 'end') => void;
  onPlotHover?: (point: PlotHoverPoint | null) => void;
  renderOverlay?: (ctx: ChartViewportContext) => React.ReactNode;
  children: (ctx: ChartViewportContext) => React.ReactNode;
}

interface NormalizedView {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

const DEFAULT_VIEW: NormalizedView = { u0: 0, u1: 1, v0: 0, v1: 1 };
const DEFAULT_PADDING: ChartPadding = { top: 20, right: 24, bottom: 40, left: 56 };

export function computeAxisTicks(
  min: number,
  max: number,
  approxCount = 6,
  integerOnly = false
): number[] {
  const span = max - min;
  if (!isFinite(span) || span <= 1e-12) return [min];
  const target = Math.max(2, approxCount);

  if (integerOnly) {
    const rawStep = span / target;
    let step = 1;
    if (rawStep > 1) {
      const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
      const norm = rawStep / mag;
      const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
      step = Math.max(1, Math.round(nice * mag));
    }
    const start = Math.ceil(min / step - 1e-9) * step;
    const ticks: number[] = [];
    for (let v = start; v <= max + 1e-9; v += step) {
      ticks.push(Math.round(v));
    }
    return ticks;
  }

  const rawStep = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = nice * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const clean = Math.abs(v) < 1e-11 ? 0 : parseFloat(v.toPrecision(10));
    ticks.push(clean);
  }
  return ticks;
}

export function formatDynamicTick(val: number, span: number, integerPreferred = false): string {
  if (Math.abs(val) < 1e-10) return '0';
  if (integerPreferred && Math.abs(val - Math.round(val)) < 1e-6) {
    return Math.round(val).toString();
  }
  const absSpan = Math.abs(span);
  if (absSpan < 0.01) return val.toFixed(4);
  if (absSpan < 0.1) return val.toFixed(3);
  if (absSpan < 2) return parseFloat(val.toFixed(2)).toString();
  if (absSpan < 20) return Number.isInteger(val) ? val.toFixed(0) : parseFloat(val.toFixed(2)).toString();
  return Number.isInteger(val) ? val.toFixed(0) : parseFloat(val.toFixed(1)).toString();
}

function clampNormalizedRange(start: number, span: number): [number, number] {
  const clampedSpan = Math.min(1, Math.max(1e-4, span));
  let s = start;
  if (s < 0) s = 0;
  if (s + clampedSpan > 1) s = 1 - clampedSpan;
  return [s, s + clampedSpan];
}

export const InteractiveChartViewport: React.FC<InteractiveChartViewportProps> = ({
  title,
  subtitle,
  headerExtra,
  legendBar,
  baseXDomain,
  baseYDomain,
  padding = DEFAULT_PADDING,
  zoomX = true,
  zoomY = true,
  maxZoom = 25,
  resetKey,
  cardClassName = '',
  plotClassName = 'h-60',
  minHeight = 140,
  onPlotClick,
  onPlotScrub,
  onPlotHover,
  renderOverlay,
  children,
}) => {
  const rawId = useId();
  const clipId = `chart-clip-${rawId.replace(/:/g, '')}`;

  const [isExpanded, setIsExpanded] = useState(false);
  const [view, setView] = useState<NormalizedView>(DEFAULT_VIEW);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: Math.max(minHeight, 220),
  });
  const [isPanning, setIsPanning] = useState(false);

  const plotContainerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<NormalizedView>(view);
  viewRef.current = view;

  const sizeRef = useRef(size);
  sizeRef.current = size;

  // Reset normalized view when explicit resetKey changes (e.g. switching chart type or distribution)
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (resetKey !== prevResetKeyRef.current) {
      prevResetKeyRef.current = resetKey;
      setView(DEFAULT_VIEW);
    }
  }, [resetKey]);

  const resetView = useCallback(() => {
    setView(DEFAULT_VIEW);
  }, []);

  // Lock body scroll & bind Escape key when expanded to full-screen
  useEffect(() => {
    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExpanded]);

  // ResizeObserver for crisp responsive SVG reflow in both embedded & full-screen states
  useEffect(() => {
    const el = plotContainerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(220, Math.round(rect.width));
      const h = Math.max(minHeight, Math.round(rect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    measure();
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, minHeight]);

  // Derived active domains & coordinate mappers
  const pad = padding;
  const plotW = Math.max(40, size.width - pad.left - pad.right);
  const plotH = Math.max(40, size.height - pad.top - pad.bottom);

  const baseXSpan = Math.max(1e-9, baseXDomain[1] - baseXDomain[0]);
  const baseYSpan = Math.max(1e-9, baseYDomain[1] - baseYDomain[0]);

  const xDomain: [number, number] = useMemo(
    () => [baseXDomain[0] + view.u0 * baseXSpan, baseXDomain[0] + view.u1 * baseXSpan],
    [baseXDomain, baseXSpan, view.u0, view.u1]
  );

  const yDomain: [number, number] = useMemo(
    () =>
      zoomY
        ? [baseYDomain[0] + view.v0 * baseYSpan, baseYDomain[0] + view.v1 * baseYSpan]
        : [baseYDomain[0], baseYDomain[1]],
    [baseYDomain, baseYSpan, view.v0, view.v1, zoomY]
  );

  const xSpan = Math.max(1e-12, xDomain[1] - xDomain[0]);
  const ySpan = Math.max(1e-12, yDomain[1] - yDomain[0]);

  const zoomXFactor = 1 / Math.max(1e-6, view.u1 - view.u0);
  const zoomYFactor = zoomY ? 1 / Math.max(1e-6, view.v1 - view.v0) : 1;
  const zoomLevel = Math.max(zoomXFactor, zoomYFactor);
  const isZoomed =
    view.u0 > 1e-4 ||
    view.u1 < 1 - 1e-4 ||
    (zoomY && (view.v0 > 1e-4 || view.v1 < 1 - 1e-4));

  const xToPx = useCallback(
    (x: number) => pad.left + ((x - xDomain[0]) / xSpan) * plotW,
    [pad.left, xDomain, xSpan, plotW]
  );
  const yToPx = useCallback(
    (y: number) => pad.top + plotH - ((y - yDomain[0]) / ySpan) * plotH,
    [pad.top, plotH, yDomain, ySpan]
  );
  const pxToX = useCallback(
    (px: number) => xDomain[0] + ((px - pad.left) / plotW) * xSpan,
    [xDomain, pad.left, plotW, xSpan]
  );
  const pxToY = useCallback(
    (py: number) => yDomain[0] + ((pad.top + plotH - py) / plotH) * ySpan,
    [yDomain, pad.top, plotH, ySpan]
  );

  // Helper: apply cursor-anchored zoom factor (< 1 zooms in, > 1 zooms out)
  const applyZoomAtClientPoint = useCallback(
    (clientX: number, clientY: number, scaleFactor: number) => {
      const el = plotContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const curSize = sizeRef.current;
      const curPlotW = Math.max(40, curSize.width - pad.left - pad.right);
      const curPlotH = Math.max(40, curSize.height - pad.top - pad.bottom);

      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const fx = Math.max(0, Math.min(1, (mx - pad.left) / curPlotW));
      const fy = Math.max(0, Math.min(1, (pad.top + curPlotH - my) / curPlotH));

      const minSpan = 1 / Math.max(1, maxZoom);

      setView((prev) => {
        let nextU0 = prev.u0;
        let nextU1 = prev.u1;
        let nextV0 = prev.v0;
        let nextV1 = prev.v1;

        if (zoomX) {
          const curUSpan = prev.u1 - prev.u0;
          const anchorU = prev.u0 + fx * curUSpan;
          const targetUSpan = Math.min(1, Math.max(minSpan, curUSpan * scaleFactor));
          [nextU0, nextU1] = clampNormalizedRange(anchorU - fx * targetUSpan, targetUSpan);
        }

        if (zoomY) {
          const curVSpan = prev.v1 - prev.v0;
          const anchorV = prev.v0 + fy * curVSpan;
          const targetVSpan = Math.min(1, Math.max(minSpan, curVSpan * scaleFactor));
          [nextV0, nextV1] = clampNormalizedRange(anchorV - fy * targetVSpan, targetVSpan);
        }

        // Snap cleanly to 1x when zoomed fully out
        if (nextU1 - nextU0 >= 0.999 && (!zoomY || nextV1 - nextV0 >= 0.999)) {
          return DEFAULT_VIEW;
        }
        return { u0: nextU0, u1: nextU1, v0: nextV0, v1: nextV1 };
      });
    },
    [pad.left, pad.right, pad.top, pad.bottom, maxZoom, zoomX, zoomY]
  );

  // Non-passive wheel & two-finger touch pinch-to-zoom listeners
  const touchStateRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    lastDist: number;
    lastMidX: number;
    lastMidY: number;
    startView: NormalizedView;
  }>({
    mode: 'none',
    lastDist: 0,
    lastMidX: 0,
    lastMidY: 0,
    startView: DEFAULT_VIEW,
  });

  useEffect(() => {
    const el = plotContainerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      // Prevent page scroll while cursor is over diagram
      e.preventDefault();
      if (Math.abs(e.deltaY) < 1e-6) return;
      // Trackpad pinch gestures in Chrome/Safari report ctrlKey = true with smaller deltaY
      const intensity = e.ctrlKey ? 0.01 : 0.0018;
      const clampedDelta = Math.max(-240, Math.min(240, e.deltaY));
      const factor = Math.exp(clampedDelta * intensity);
      applyZoomAtClientPoint(e.clientX, e.clientY, factor);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        touchStateRef.current = {
          mode: 'pinch',
          lastDist: Math.max(10, dist),
          lastMidX: (t0.clientX + t1.clientX) / 2,
          lastMidY: (t0.clientY + t1.clientY) / 2,
          startView: viewRef.current,
        };
      } else if (e.touches.length === 1) {
        const v = viewRef.current;
        const currentlyZoomed =
          v.u0 > 1e-4 || v.u1 < 1 - 1e-4 || (zoomY && (v.v0 > 1e-4 || v.v1 < 1 - 1e-4));
        if (currentlyZoomed) {
          touchStateRef.current = {
            mode: 'pan',
            lastDist: 0,
            lastMidX: e.touches[0].clientX,
            lastMidY: e.touches[0].clientY,
            startView: v,
          };
        } else {
          touchStateRef.current.mode = 'none';
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && touchStateRef.current.mode === 'pinch') {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;

        const scaleFactor = touchStateRef.current.lastDist / dist;
        const dxPx = midX - touchStateRef.current.lastMidX;
        const dyPx = midY - touchStateRef.current.lastMidY;

        touchStateRef.current.lastDist = dist;
        touchStateRef.current.lastMidX = midX;
        touchStateRef.current.lastMidY = midY;

        applyZoomAtClientPoint(midX, midY, scaleFactor);

        // Simultaneous midpoint pan
        const curSize = sizeRef.current;
        const curPlotW = Math.max(40, curSize.width - pad.left - pad.right);
        const curPlotH = Math.max(40, curSize.height - pad.top - pad.bottom);
        if (Math.abs(dxPx) > 0.5 || Math.abs(dyPx) > 0.5) {
          setView((prev) => {
            const uSpan = prev.u1 - prev.u0;
            const vSpan = prev.v1 - prev.v0;
            const du = zoomX ? -(dxPx / curPlotW) * uSpan : 0;
            const dv = zoomY ? (dyPx / curPlotH) * vSpan : 0;
            const [u0, u1] = clampNormalizedRange(prev.u0 + du, uSpan);
            const [v0, v1] = zoomY ? clampNormalizedRange(prev.v0 + dv, vSpan) : [prev.v0, prev.v1];
            return { u0, u1, v0, v1 };
          });
        }
      } else if (e.touches.length === 1 && touchStateRef.current.mode === 'pan') {
        e.preventDefault();
        const t = e.touches[0];
        const curSize = sizeRef.current;
        const curPlotW = Math.max(40, curSize.width - pad.left - pad.right);
        const curPlotH = Math.max(40, curSize.height - pad.top - pad.bottom);
        const dxPx = t.clientX - touchStateRef.current.lastMidX;
        const dyPx = t.clientY - touchStateRef.current.lastMidY;
        const sv = touchStateRef.current.startView;
        const uSpan = sv.u1 - sv.u0;
        const vSpan = sv.v1 - sv.v0;
        const [u0, u1] = zoomX ? clampNormalizedRange(sv.u0 - (dxPx / curPlotW) * uSpan, uSpan) : [sv.u0, sv.u1];
        const [v0, v1] = zoomY ? clampNormalizedRange(sv.v0 + (dyPx / curPlotH) * vSpan, vSpan) : [sv.v0, sv.v1];
        setView({ u0, u1, v0, v1 });
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && touchStateRef.current.mode === 'pinch') {
        touchStateRef.current.mode = 'none';
      }
      if (e.touches.length === 0) {
        touchStateRef.current.mode = 'none';
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd);
    el.addEventListener('touchcancel', handleTouchEnd);

    return () => {
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isExpanded, applyZoomAtClientPoint, pad.left, pad.right, pad.top, pad.bottom, zoomX, zoomY]);

  // Conflict-free pointer panning & single-click detection (< 4px travel = click, >= 4px = drag)
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    maxTravel: number;
    startView: NormalizedView;
    mode: 'idle' | 'pan' | 'scrub';
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    maxTravel: 0,
    startView: DEFAULT_VIEW,
    mode: 'idle',
  });

  const clientToPlotInfo = useCallback(
    (clientX: number, clientY: number): PlotHoverPoint | null => {
      const el = plotContainerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const pxX = clientX - rect.left;
      const pxY = clientY - rect.top;
      const isInsidePlot =
        pxX >= pad.left - 4 &&
        pxX <= pad.left + plotW + 4 &&
        pxY >= pad.top - 4 &&
        pxY <= pad.top + plotH + 4;
      return {
        dataX: pxToX(pxX),
        dataY: pxToY(pxY),
        pxX,
        pxY,
        width: rect.width,
        height: rect.height,
        isInsidePlot,
      };
    },
    [pad.left, pad.top, plotW, plotH, pxToX, pxToY]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return; // Handled by native touch handlers
    if (e.button !== 0) return;

    const info = clientToPlotInfo(e.clientX, e.clientY);
    if (!info || !info.isInsidePlot) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const mode = isZoomed ? 'pan' : onPlotScrub ? 'scrub' : 'idle';
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      maxTravel: 0,
      startView: viewRef.current,
      mode,
    };

    if (mode === 'scrub' && onPlotScrub) {
      onPlotScrub(info.dataX, info.dataY, 'start');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const ps = pointerStateRef.current;

    if (ps.active && ps.pointerId === e.pointerId) {
      const dx = e.clientX - ps.startClientX;
      const dy = e.clientY - ps.startClientY;
      const dist = Math.hypot(dx, dy);
      if (dist > ps.maxTravel) ps.maxTravel = dist;

      if (ps.mode === 'pan' && ps.maxTravel >= 4) {
        if (!isPanning) setIsPanning(true);
        const sv = ps.startView;
        const uSpan = sv.u1 - sv.u0;
        const vSpan = sv.v1 - sv.v0;
        const [u0, u1] = zoomX
          ? clampNormalizedRange(sv.u0 - (dx / plotW) * uSpan, uSpan)
          : [sv.u0, sv.u1];
        const [v0, v1] = zoomY
          ? clampNormalizedRange(sv.v0 + (dy / plotH) * vSpan, vSpan)
          : [sv.v0, sv.v1];
        setView({ u0, u1, v0, v1 });
        if (onPlotHover) onPlotHover(null);
        return;
      }

      if (ps.mode === 'scrub' && onPlotScrub) {
        const info = clientToPlotInfo(e.clientX, e.clientY);
        if (info) {
          onPlotScrub(info.dataX, info.dataY, 'move');
          if (onPlotHover) onPlotHover(info.isInsidePlot ? info : null);
        }
        return;
      }
    }

    if (onPlotHover) {
      const info = clientToPlotInfo(e.clientX, e.clientY);
      onPlotHover(info && info.isInsidePlot ? info : null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const ps = pointerStateRef.current;
    if (!ps.active || ps.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasStationaryClick = ps.maxTravel < 4;
    const mode = ps.mode;
    pointerStateRef.current.active = false;
    pointerStateRef.current.mode = 'idle';
    setIsPanning(false);

    const info = clientToPlotInfo(e.clientX, e.clientY);
    if (mode === 'scrub' && onPlotScrub && info) {
      onPlotScrub(info.dataX, info.dataY, 'end');
    }

    if (wasStationaryClick && onPlotClick && info && info.isInsidePlot) {
      onPlotClick(info.dataX, info.dataY);
    }
  };

  const handlePointerLeave = () => {
    if (!pointerStateRef.current.active && onPlotHover) {
      onPlotHover(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isZoomed) {
      e.preventDefault();
      resetView();
    }
  };

  const viewportCtx: ChartViewportContext = {
    width: size.width,
    height: size.height,
    pad,
    plotW,
    plotH,
    xDomain,
    yDomain,
    baseXDomain,
    baseYDomain,
    zoomLevel,
    isZoomed,
    isExpanded,
    isPanning,
    clipId,
    xToPx,
    yToPx,
    pxToX,
    pxToY,
    resetView,
  };

  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : isZoomed
      ? 'cursor-grab'
      : onPlotClick || onPlotScrub
        ? 'cursor-crosshair'
        : 'cursor-default';

  const renderCardBody = (expandedView: boolean) => (
    <div
      className={
        expandedView
          ? 'w-full h-full bg-white rounded-xl border border-[#E6E4DD] shadow-2xl p-4 sm:p-5 flex flex-col gap-3 overflow-hidden'
          : `bg-white rounded-lg border border-[#E6E4DD] shadow-xs flex flex-col ${cardClassName}`
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header Row with Title, Contextual Extra Controls, and Expand / Back to Original Toggle */}
      {(title || headerExtra || subtitle) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] shrink-0">
          <div className="min-w-0">
            {title && (
              <div className="text-sm font-bold text-[#1A1917] leading-snug">
                {title}
              </div>
            )}
            {subtitle && (
              <div className="text-[11px] text-[#75736E] font-mono leading-tight mt-0.5">
                {subtitle}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {headerExtra}

            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-label={expandedView ? 'Back to original view' : 'Expand chart to full screen'}
              title={expandedView ? 'Back to Original (Esc)' : 'Expand to Full Screen'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                expandedView
                  ? 'bg-[#C85A32] text-white border-[#C85A32] hover:bg-[#B54E28]'
                  : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#C85A32] hover:bg-white'
              }`}
            >
              {expandedView ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Back to Original</span>
                </>
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Optional Legend Strip */}
      {legendBar && <div className="shrink-0">{legendBar}</div>}

      {/* Interactive Plot Surface */}
      <div
        ref={plotContainerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        className={`relative w-full bg-[#FAF9F6] rounded-md border border-[#E6E4DD] select-none overflow-hidden touch-none ${cursorClass} ${
          expandedView ? 'flex-1 min-h-0' : plotClassName
        }`}
      >
        {/* Expand button overlay if card had no header row */}
        {!title && !headerExtra && !subtitle && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded((prev) => !prev);
            }}
            aria-label={expandedView ? 'Back to original view' : 'Expand chart to full screen'}
            title={expandedView ? 'Back to Original (Esc)' : 'Expand to Full Screen'}
            className={`absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer shadow-2xs ${
              expandedView
                ? 'bg-[#C85A32] text-white border-[#C85A32] hover:bg-[#B54E28]'
                : 'bg-white/90 text-[#585651] border-[#E6E4DD] hover:text-[#C85A32] hover:bg-white'
            }`}
          >
            {expandedView ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Back to Original</span>
              </>
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {/* Subtle Reset View Pill — visible ONLY while zoomed or panned away from 1x */}
        {isZoomed && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              resetView();
            }}
            className={`absolute ${
              !title && !headerExtra && !subtitle ? 'top-2 right-12' : 'top-2 right-2'
            } z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/95 hover:bg-[#FBF4F0] text-[#1A1917] hover:text-[#C85A32] border border-[#E6E4DD] hover:border-[#C85A32]/40 shadow-xs text-[10.5px] font-mono font-semibold transition-colors cursor-pointer`}
            title="Double-click plot or click to reset zoom and pan"
          >
            <RotateCcw className="w-3 h-3 text-[#C85A32]" />
            <span>{zoomLevel.toFixed(1)}× · Reset View</span>
          </button>
        )}

        {/* Crisp ResizeObserver-Driven SVG */}
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block w-full h-full"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={pad.left} y={pad.top} width={plotW} height={plotH} />
            </clipPath>
          </defs>
          {children(viewportCtx)}
        </svg>

        {/* Optional HTML overlay (e.g. hover tooltips) */}
        {renderOverlay && renderOverlay(viewportCtx)}
      </div>

      {/* Subtle Full-Screen Gesture Hint Footer */}
      {expandedView && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E] pt-1 border-t border-[#E6E4DD]/80 shrink-0">
          <span>Scroll or pinch to zoom (1×–25×) · Drag to pan when zoomed · Double-click to reset</span>
          <span>Press Esc or click backdrop to return</span>
        </div>
      )}
    </div>
  );

  if (isExpanded) {
    return (
      <>
        {/* Preserves embedded grid layout spacing while chart is expanded */}
        <div
          className={`bg-[#FAF9F6] rounded-lg border border-dashed border-[#D9D7CE] flex items-center justify-center text-xs font-mono text-[#8A8882] ${cardClassName}`}
          style={{ minHeight: `${minHeight + 76}px` }}
        >
          <span>Viewing in full screen — press Esc to return</span>
        </div>
        {createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-[#1A1917]/55 backdrop-blur-[2px] p-3 flex items-center justify-center"
            onClick={() => setIsExpanded(false)}
          >
            <div className="fixed inset-3 z-50 flex flex-col">
              {renderCardBody(true)}
            </div>
          </div>,
          document.body
        )}
      </>
    );
  }

  return renderCardBody(false);
};
