import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react';

export interface NormalizedView {
  u0: number; // Left edge in [0, 1]
  u1: number; // Right edge in [0, 1]
  v0: number; // Bottom edge in [0, 1]
  v1: number; // Top edge in [0, 1]
}

export interface PlotPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlotHoverInfo {
  u: number; // True unzoomed horizontal fraction in [0, 1]
  v: number; // True unzoomed vertical fraction in [0, 1]
  plotFracX: number; // Screen fraction inside plot area [0, 1]
  plotFracY: number; // Screen fraction inside plot area [0, 1] (0 = bottom, 1 = top)
  isInsidePlot: boolean;
}

export interface DiagramViewportContext {
  width: number;
  height: number;
  view: NormalizedView;
  zoomLevel: number;
  isZoomed: boolean;
  isExpanded: boolean;
  isPanning: boolean;
  resetView: () => void;
  /** Computes an SVG viewBox string matching the current normalized zoom/pan window. */
  svgViewBox: (baseWidth: number, baseHeight: number) => string;
}

export interface InteractiveDiagramViewportProps {
  title: React.ReactNode;
  icon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  plotPadding?: PlotPadding;
  /** Provide base SVG dimensions when preserveAspectRatio is true for exact cursor-anchored SVG zooming. */
  svgBaseSize?: { width: number; height: number };
  zoomX?: boolean;
  zoomY?: boolean;
  preserveAspectRatio?: boolean;
  maxZoom?: number;
  /** Optional class overrides for embedded (non-expanded) state. */
  cardClassName?: string;
  headerClassName?: string;
  viewportClassName?: string;
  interactiveCursor?: 'crosshair' | 'default';
  onPlotHover?: (info: PlotHoverInfo | null) => void;
  children: (ctx: DiagramViewportContext) => React.ReactNode;
}

const DEFAULT_VIEW: NormalizedView = { u0: 0, u1: 1, v0: 0, v1: 1 };
const ZERO_PADDING: PlotPadding = { top: 0, right: 0, bottom: 0, left: 0 };

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function clampWindow(a: number, b: number, minSpan: number): [number, number] {
  let span = clamp(b - a, minSpan, 1);
  let lo = a;
  let hi = a + span;
  if (lo < 0) {
    lo = 0;
    hi = span;
  }
  if (hi > 1) {
    hi = 1;
    lo = Math.max(0, 1 - span);
  }
  if (hi - lo > 0.998) {
    return [0, 1];
  }
  return [lo, hi];
}

/**
 * Computes clean human-readable axis tick values (1, 2, 2.5, 5 * 10^n) for any zoomed range.
 */
export function computeNiceTicks(min: number, max: number, targetCount = 6): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [];

  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceNorm = 1;
  if (norm <= 1.15) niceNorm = 1;
  else if (norm <= 2.2) niceNorm = 2;
  else if (norm <= 2.8) niceNorm = 2.5;
  else if (norm <= 5.5) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * mag;
  const startIdx = Math.ceil((min - step * 1e-6) / step);
  const endIdx = Math.floor((max + step * 1e-6) / step);

  const ticks: number[] = [];
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const val = idx * step;
    const cleaned = Math.abs(val) < step * 1e-6 ? 0 : Number(val.toPrecision(10));
    if (cleaned >= min - step * 1e-5 && cleaned <= max + step * 1e-5) {
      ticks.push(cleaned);
    }
    if (ticks.length > 40) break;
  }
  return ticks;
}

export function formatVoltageTick(v: number, span: number): string {
  if (Math.abs(v) < Math.max(1e-9, span * 1e-4)) return '0V';
  const sign = v > 0 ? '+' : '−';
  const absV = Math.abs(v);
  if (span < 1.0) {
    const mV = absV * 1000;
    const dec = span < 0.05 ? 1 : 0;
    return `${sign}${mV.toFixed(dec)}mV`;
  }
  const dec = span < 3 ? 2 : span < 12 ? 1 : 0;
  const formatted = Number.isInteger(absV) && dec === 0 ? `${absV}` : absV.toFixed(dec).replace(/\.00$/, '');
  return `${sign}${formatted}V`;
}

export function formatTimeTick(tSec: number, spanSec: number): string {
  if (spanSec < 0.0005) {
    const us = tSec * 1e6;
    const spanUs = spanSec * 1e6;
    const dec = spanUs < 5 ? 2 : spanUs < 40 ? 1 : 0;
    return `${us.toFixed(dec)} μs`;
  }
  const ms = tSec * 1e3;
  const spanMs = spanSec * 1e3;
  const dec = spanMs < 0.2 ? 3 : spanMs < 1.5 ? 2 : 1;
  return `${ms.toFixed(dec)} ms`;
}

export function formatFreqTick(fKHz: number, spanKHz: number): string {
  const dec = spanKHz < 0.15 ? 3 : spanKHz < 1.2 ? 2 : spanKHz < 6 ? 1 : 0;
  return `${fKHz.toFixed(dec)}`;
}

export const InteractiveDiagramViewport: React.FC<InteractiveDiagramViewportProps> = ({
  title,
  icon,
  headerExtra,
  footer,
  plotPadding = ZERO_PADDING,
  svgBaseSize,
  zoomX = true,
  zoomY = true,
  preserveAspectRatio = false,
  maxZoom = 30,
  cardClassName = 'p-4 sm:p-5',
  headerClassName = 'pb-3 mb-3',
  viewportClassName = 'h-64 sm:h-72',
  interactiveCursor = 'default',
  onPlotHover,
  children,
}) => {
  const [view, setView] = useState<NormalizedView>(DEFAULT_VIEW);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<NormalizedView>(view);
  viewRef.current = view;

  const panStateRef = useRef<{
    active: boolean;
    hasMoved: boolean;
    startClientX: number;
    startClientY: number;
    startView: NormalizedView;
  } | null>(null);

  const touchStateRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startClientX: number;
    startClientY: number;
    startDist: number;
    startMidFracX: number;
    startMidFracY: number;
    startView: NormalizedView;
  }>({
    mode: 'none',
    startClientX: 0,
    startClientY: 0,
    startDist: 1,
    startMidFracX: 0.5,
    startMidFracY: 0.5,
    startView: DEFAULT_VIEW,
  });

  const uSpan = view.u1 - view.u0;
  const vSpan = view.v1 - view.v0;
  const zoomLevel = 1 / Math.min(uSpan, vSpan);
  const isZoomed =
    zoomLevel > 1.015 ||
    view.u0 > 0.001 ||
    view.u1 < 0.999 ||
    view.v0 > 0.001 ||
    view.v1 < 0.999;

  const resetView = useCallback(() => {
    setView(DEFAULT_VIEW);
  }, []);

  // Compute the active interactive box inside the viewport container
  const getContentRect = useCallback(
    (rect: DOMRect) => {
      if (preserveAspectRatio && svgBaseSize && svgBaseSize.width > 0 && svgBaseSize.height > 0) {
        const scale = Math.min(rect.width / svgBaseSize.width, rect.height / svgBaseSize.height);
        const contentW = Math.max(1, svgBaseSize.width * scale);
        const contentH = Math.max(1, svgBaseSize.height * scale);
        const left = (rect.width - contentW) / 2;
        const top = (rect.height - contentH) / 2;
        return { left, top, width: contentW, height: contentH };
      }
      const left = plotPadding.left;
      const top = plotPadding.top;
      const width = Math.max(1, rect.width - plotPadding.left - plotPadding.right);
      const height = Math.max(1, rect.height - plotPadding.top - plotPadding.bottom);
      return { left, top, width, height };
    },
    [preserveAspectRatio, svgBaseSize, plotPadding.left, plotPadding.right, plotPadding.top, plotPadding.bottom]
  );

  // ResizeObserver tracks container dimensions cleanly across embedded layouts & fullscreen
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded]);

  // Escape key & scroll lock while expanded
  useEffect(() => {
    if (!isExpanded) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isExpanded]);

  // Apply cursor-anchored zoom factor (> 1 zooms in, < 1 zooms out)
  const applyZoom = useCallback(
    (factor: number, fracX: number, fracY: number) => {
      const fx = clamp(fracX, 0, 1);
      const fy = clamp(fracY, 0, 1);
      const minSpan = 1 / maxZoom;

      setView((cur) => {
        const curUSpan = cur.u1 - cur.u0;
        const curVSpan = cur.v1 - cur.v0;

        if (preserveAspectRatio) {
          const curSpan = Math.min(curUSpan, curVSpan);
          const nextSpan = clamp(curSpan / factor, minSpan, 1);
          const anchorU = cur.u0 + fx * curUSpan;
          const anchorV = cur.v0 + fy * curVSpan;
          const [u0, u1] = clampWindow(anchorU - fx * nextSpan, anchorU + (1 - fx) * nextSpan, minSpan);
          const [v0, v1] = clampWindow(anchorV - fy * nextSpan, anchorV + (1 - fy) * nextSpan, minSpan);
          return { u0, u1, v0, v1 };
        }

        let nextU0 = cur.u0;
        let nextU1 = cur.u1;
        let nextV0 = cur.v0;
        let nextV1 = cur.v1;

        if (zoomX) {
          const nextUSpan = clamp(curUSpan / factor, minSpan, 1);
          const anchorU = cur.u0 + fx * curUSpan;
          [nextU0, nextU1] = clampWindow(anchorU - fx * nextUSpan, anchorU + (1 - fx) * nextUSpan, minSpan);
        }

        if (zoomY) {
          const nextVSpan = clamp(curVSpan / factor, minSpan, 1);
          const anchorV = cur.v0 + fy * curVSpan;
          [nextV0, nextV1] = clampWindow(anchorV - fy * nextVSpan, anchorV + (1 - fy) * nextVSpan, minSpan);
        }

        return { u0: nextU0, u1: nextU1, v0: nextV0, v1: nextV1 };
      });
    },
    [maxZoom, preserveAspectRatio, zoomX, zoomY]
  );

  // Non-passive wheel & touch listeners directly on viewport container
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const content = getContentRect(rect);
      const fracX = (e.clientX - rect.left - content.left) / content.width;
      const fracY = 1 - (e.clientY - rect.top - content.top) / content.height;

      // Trackpad pinch sends ctrlKey=true with finer deltaY; mouse wheel sends coarser deltaY
      const clampedDelta = clamp(e.deltaY, -160, 160);
      const sensitivity = e.ctrlKey ? 0.011 : 0.0022;
      const factor = Math.exp(-clampedDelta * sensitivity);

      applyZoom(factor, fracX, fracY);
    };

    const onTouchStart = (e: TouchEvent) => {
      const rect = el.getBoundingClientRect();
      const content = getContentRect(rect);

      if (e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;

        touchStateRef.current = {
          mode: 'pinch',
          startClientX: midX,
          startClientY: midY,
          startDist: dist,
          startMidFracX: clamp((midX - rect.left - content.left) / content.width, 0, 1),
          startMidFracY: clamp(1 - (midY - rect.top - content.top) / content.height, 0, 1),
          startView: viewRef.current,
        };
      } else if (e.touches.length === 1) {
        const cur = viewRef.current;
        const zoomed = cur.u1 - cur.u0 < 0.995 || cur.v1 - cur.v0 < 0.995;
        if (zoomed) {
          touchStateRef.current = {
            mode: 'pan',
            startClientX: e.touches[0].clientX,
            startClientY: e.touches[0].clientY,
            startDist: 1,
            startMidFracX: 0.5,
            startMidFracY: 0.5,
            startView: cur,
          };
        } else {
          touchStateRef.current.mode = 'none';
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const state = touchStateRef.current;
      const rect = el.getBoundingClientRect();
      const content = getContentRect(rect);
      const minSpan = 1 / maxZoom;

      if (state.mode === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const scale = dist / state.startDist;
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        const curMidFracX = clamp((midX - rect.left - content.left) / content.width, 0, 1);
        const curMidFracY = clamp(1 - (midY - rect.top - content.top) / content.height, 0, 1);

        const sv = state.startView;
        const sUSpan = sv.u1 - sv.u0;
        const sVSpan = sv.v1 - sv.v0;
        const anchorU = sv.u0 + state.startMidFracX * sUSpan;
        const anchorV = sv.v0 + state.startMidFracY * sVSpan;

        if (preserveAspectRatio) {
          const nextSpan = clamp(Math.min(sUSpan, sVSpan) / scale, minSpan, 1);
          const [u0, u1] = clampWindow(anchorU - curMidFracX * nextSpan, anchorU + (1 - curMidFracX) * nextSpan, minSpan);
          const [v0, v1] = clampWindow(anchorV - curMidFracY * nextSpan, anchorV + (1 - curMidFracY) * nextSpan, minSpan);
          setView({ u0, u1, v0, v1 });
        } else {
          let u0 = sv.u0;
          let u1 = sv.u1;
          let v0 = sv.v0;
          let v1 = sv.v1;
          if (zoomX) {
            const nextUSpan = clamp(sUSpan / scale, minSpan, 1);
            [u0, u1] = clampWindow(anchorU - curMidFracX * nextUSpan, anchorU + (1 - curMidFracX) * nextUSpan, minSpan);
          }
          if (zoomY) {
            const nextVSpan = clamp(sVSpan / scale, minSpan, 1);
            [v0, v1] = clampWindow(anchorV - curMidFracY * nextVSpan, anchorV + (1 - curMidFracY) * nextVSpan, minSpan);
          }
          setView({ u0, u1, v0, v1 });
        }
      } else if (state.mode === 'pan' && e.touches.length === 1) {
        e.preventDefault();
        const dx = e.touches[0].clientX - state.startClientX;
        const dy = e.touches[0].clientY - state.startClientY;
        const sv = state.startView;
        const sUSpan = sv.u1 - sv.u0;
        const sVSpan = sv.v1 - sv.v0;
        const du = -(dx / content.width) * sUSpan;
        const dv = (dy / content.height) * sVSpan;

        const [u0, u1] = zoomX ? clampWindow(sv.u0 + du, sv.u1 + du, minSpan) : [sv.u0, sv.u1];
        const [v0, v1] = zoomY ? clampWindow(sv.v0 + dv, sv.v1 + dv, minSpan) : [sv.v0, sv.v1];
        setView({ u0, u1, v0, v1 });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        touchStateRef.current.mode = 'none';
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
  }, [isExpanded, applyZoom, getContentRect, maxZoom, preserveAspectRatio, zoomX, zoomY]);

  // Pointer drag-to-pan (mouse) when zoomed
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !isZoomed) return;
    panStateRef.current = {
      active: true,
      hasMoved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startView: viewRef.current,
    };

    const onWindowMouseMove = (moveEvent: MouseEvent) => {
      const ps = panStateRef.current;
      const el = viewportRef.current;
      if (!ps || !ps.active || !el) return;

      const dx = moveEvent.clientX - ps.startClientX;
      const dy = moveEvent.clientY - ps.startClientY;

      if (!ps.hasMoved && Math.hypot(dx, dy) >= 4) {
        ps.hasMoved = true;
        setIsPanning(true);
      }

      if (ps.hasMoved) {
        moveEvent.preventDefault();
        const rect = el.getBoundingClientRect();
        const content = getContentRect(rect);
        const sv = ps.startView;
        const sUSpan = sv.u1 - sv.u0;
        const sVSpan = sv.v1 - sv.v0;
        const minSpan = 1 / maxZoom;

        const du = -(dx / content.width) * sUSpan;
        const dv = (dy / content.height) * sVSpan;

        const [u0, u1] = zoomX ? clampWindow(sv.u0 + du, sv.u1 + du, minSpan) : [sv.u0, sv.u1];
        const [v0, v1] = zoomY ? clampWindow(sv.v0 + dv, sv.v1 + dv, minSpan) : [sv.v0, sv.v1];
        setView({ u0, u1, v0, v1 });
      }
    };

    const onWindowMouseUp = () => {
      panStateRef.current = null;
      setIsPanning(false);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
  };

  // Hover coordinate tracking mapped through active zoomed domain
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onPlotHover || panStateRef.current?.hasMoved) return;
    const el = viewportRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const content = getContentRect(rect);
    const rawFracX = (e.clientX - rect.left - content.left) / content.width;
    const rawFracY = 1 - (e.clientY - rect.top - content.top) / content.height;
    const isInsidePlot = rawFracX >= 0 && rawFracX <= 1 && rawFracY >= 0 && rawFracY <= 1;

    const plotFracX = clamp(rawFracX, 0, 1);
    const plotFracY = clamp(rawFracY, 0, 1);
    const cur = viewRef.current;
    const u = cur.u0 + plotFracX * (cur.u1 - cur.u0);
    const v = cur.v0 + plotFracY * (cur.v1 - cur.v0);

    onPlotHover({ u, v, plotFracX, plotFracY, isInsidePlot });
  };

  const handlePointerLeave = () => {
    if (onPlotHover) {
      onPlotHover(null);
    }
  };

  const svgViewBox = useCallback(
    (baseWidth: number, baseHeight: number): string => {
      const vx = view.u0 * baseWidth;
      const vy = (1 - view.v1) * baseHeight;
      const vw = (view.u1 - view.u0) * baseWidth;
      const vh = (view.v1 - view.v0) * baseHeight;
      return `${vx.toFixed(3)} ${vy.toFixed(3)} ${vw.toFixed(3)} ${vh.toFixed(3)}`;
    },
    [view]
  );

  const ctxValue: DiagramViewportContext = {
    width: size.width,
    height: size.height,
    view,
    zoomLevel,
    isZoomed,
    isExpanded,
    isPanning,
    resetView,
    svgViewBox,
  };

  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : isZoomed
      ? 'cursor-grab'
      : interactiveCursor === 'crosshair'
        ? 'cursor-crosshair'
        : 'cursor-default';

  const renderCard = (expanded: boolean) => (
    <div
      className={
        expanded
          ? 'fixed inset-3 z-50 bg-white rounded-xl border border-[#E6E4DD] shadow-2xl p-4 sm:p-5 flex flex-col overflow-hidden'
          : `bg-white rounded-lg border border-[#E6E4DD] shadow-xs flex flex-col ${cardClassName}`
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Card Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4DD] shrink-0 ${
          expanded ? 'pb-3 mb-3' : headerClassName
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {icon}
          <h2 className="text-xs font-bold tracking-tight text-[#1A1917] uppercase font-mono truncate">
            {title}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {headerExtra}

          {isZoomed && (
            <button
              type="button"
              onClick={resetView}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono font-semibold bg-[#FBF4F0] text-[#C85A32] border border-[#C85A32]/30 hover:bg-[#C85A32] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              title="Reset zoom and pan (or double-click diagram)"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{zoomLevel.toFixed(1)}× · Reset View</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded text-xs font-mono font-semibold transition-colors cursor-pointer border whitespace-nowrap ${
              expanded
                ? 'px-2.5 py-1 bg-[#1A1917] text-white border-[#1A1917] hover:bg-[#33312E]'
                : 'p-1.5 bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917] hover:border-[#C85A32]/40'
            }`}
            title={expanded ? 'Back to original view (Esc)' : 'Expand diagram to full screen'}
            aria-label={expanded ? 'Back to original view' : 'Expand diagram to full screen'}
          >
            {expanded ? (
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

      {/* Interactive Zoom / Pan Stage */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={resetView}
        style={{ touchAction: 'none' }}
        className={`relative w-full bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden select-none ${cursorClass} ${
          expanded ? 'flex-1 min-h-0' : viewportClassName
        }`}
      >
        {children(ctxValue)}
      </div>

      {/* Preserved Card Footer (warnings, readouts, trace toggles, spectral summary) */}
      {footer && <div className="shrink-0">{footer}</div>}
    </div>
  );

  if (isExpanded && typeof document !== 'undefined') {
    return (
      <>
        {/* Layout placeholder keeps embedded grid height stable while expanded */}
        <div
          className={`bg-[#FAF9F6]/70 rounded-lg border border-dashed border-[#D6D3CB] flex flex-col items-center justify-center gap-2 text-center ${cardClassName}`}
        >
          <span className="text-xs font-mono font-semibold text-[#75736E] uppercase">
            {title} — Expanded Full Screen
          </span>
          <button
            type="button"
            onClick={() => setIsExpanded(false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold bg-white text-[#1A1917] border border-[#E6E4DD] hover:border-[#C85A32]/40 transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Back to Original</span>
          </button>
        </div>

        {createPortal(
          <div
            className="fixed inset-0 z-50 bg-[#1A1917]/55 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            onClick={() => setIsExpanded(false)}
          >
            {renderCard(true)}
          </div>,
          document.body
        )}
      </>
    );
  }

  return renderCard(false);
};
