import React, { useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Layers,
  CheckCircle2,
  SlidersHorizontal,
  RotateCcw,
  Home,
  ChevronRight,
  Minimize2,
  Play,
  Pause,
  Grid,
} from 'lucide-react';
import { DIGITAL_MODULES, AM_MODULES, DigitalSubTopic } from '../../data/modules';
import { MathView } from '../../components/MathView';
import { SimulationToolbar, PlaybackState } from '../../components/SimulationToolbar';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';

interface DigitalLabShellProps {
  subTopic: DigitalSubTopic;
  statusLabel: string;
  statusTone?: 'nominal' | 'warning' | 'alert';
  statusIcon?: React.ReactNode;
  onNavigateHome: () => void;
  onNavigateModule: (path: string) => void;
  onResetParameters: () => void;
  controlSidebar: React.ReactNode;
  workbenchContent: React.ReactNode;
  fullscreenWorkbenchContent?: React.ReactNode;
  playbackState?: PlaybackState;
  onPlay?: () => void;
  onPause?: () => void;
  onResetPlayback?: () => void;
  speed?: string;
  onSpeedChange?: (speed: string) => void;
  isGridVisible?: boolean;
  onToggleGrid?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: (next: boolean) => void;
  hideFullscreenHeader?: boolean;
  isLiveSimulationReady?: boolean;
  analyticalFormulaLabel?: string;
  analyticalFormula?: string;
  keyPrinciples?: Array<{ title: string; body: string }>;
  toolbarTitle?: string;
  toolbarMeta?: string;
}

export const DigitalLabShell: React.FC<DigitalLabShellProps> = ({
  subTopic,
  statusLabel,
  statusTone = 'nominal',
  statusIcon,
  onNavigateHome,
  onNavigateModule,
  onResetParameters,
  controlSidebar,
  workbenchContent,
  fullscreenWorkbenchContent,
  playbackState = 'paused',
  onPlay = () => {},
  onPause = () => {},
  onResetPlayback = () => {},
  speed = '1×',
  onSpeedChange = () => {},
  isGridVisible = true,
  onToggleGrid = () => {},
  isFullscreen = false,
  onToggleFullscreen = () => {},
  hideFullscreenHeader = false,
  isLiveSimulationReady = false,
  analyticalFormulaLabel,
  analyticalFormula,
  keyPrinciples,
  toolbarTitle,
  toolbarMeta,
}) => {
  const currentIndex = DIGITAL_MODULES.findIndex((m) => m.id === subTopic.id);
  const prevDigital = currentIndex > 0 ? DIGITAL_MODULES[currentIndex - 1] : null;
  const nextDigital =
    currentIndex >= 0 && currentIndex < DIGITAL_MODULES.length - 1
      ? DIGITAL_MODULES[currentIndex + 1]
      : null;
  const lastAmModule = AM_MODULES[AM_MODULES.length - 1];

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onToggleFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, onToggleFullscreen]);

  const statusToneClasses =
    statusTone === 'alert'
      ? 'text-[#DC2626]'
      : statusTone === 'warning'
      ? 'text-[#D97706]'
      : 'text-[#059669]';

  return (
    <div className="space-y-6">
      <div>
        {/* Breadcrumb Trail */}
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-[11px] font-mono text-[#75736E] mb-2 flex-wrap"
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

        {/* Module Header Bar with Previous / Next Module Links */}
        <div className="pb-4 border-b border-[#E6E4DD] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] px-2 py-0.5 rounded border border-[#C85A32]/25">
                MODULE {subTopic.moduleNumber}
              </span>
              <span className="text-xs text-[#75736E] font-medium font-mono">{subTopic.tag}</span>
              <span className="text-xs text-[#A8A69E]" aria-hidden="true">·</span>
              <span className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${statusToneClasses}`}>
                {statusIcon}
                <span>{statusLabel}</span>
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
              {subTopic.name}
            </h1>
            <p className="text-xs sm:text-sm text-[#585651] max-w-3xl leading-relaxed">
              {subTopic.description}
            </p>
          </div>

          {/* Previous / Next Navigation */}
          <div className="flex items-center gap-2 shrink-0">
            {prevDigital ? (
              <button
                type="button"
                onClick={() => onNavigateModule(prevDigital.path)}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                title={`Previous: ${prevDigital.name}`}
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Prev: {prevDigital.moduleNumber}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateModule(lastAmModule.path)}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                title={`Previous chapter: ${lastAmModule.name}`}
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Prev: {lastAmModule.moduleNumber} {lastAmModule.shortName}</span>
              </button>
            )}

            {nextDigital ? (
              <button
                type="button"
                onClick={() => onNavigateModule(nextDigital.path)}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                title={`Next: ${nextDigital.name}`}
              >
                <span>Next: {nextDigital.moduleNumber}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateModule(DIGITAL_MODULES[0].path)}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                title={`Wrap to ${DIGITAL_MODULES[0].name}`}
              >
                <span>Next: 3.1 Sampling</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Split-Workspace Layout: Compact Left Control Sidebar + Non-Scrolling Visualization Stage */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Compact Sticky Control Sidebar */}
          <aside className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-4 space-y-3">
            <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
                <span className="text-xs font-mono uppercase tracking-wider text-[#1A1917] font-bold flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
                  <span>Lab {subTopic.moduleNumber} Controls</span>
                </span>
                <button
                  type="button"
                  onClick={onResetParameters}
                  className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              {controlSidebar}
            </div>
          </aside>

          {/* Right Main Visualization Stage */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-3 min-w-0">
            {/* Compact Toolbar Header */}
            <div className="bg-white rounded-lg border border-[#E6E4DD] px-3.5 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="text-xs font-bold tracking-tight text-[#1A1917] uppercase font-mono">
                  {toolbarTitle || `${subTopic.moduleNumber} ${subTopic.shortName} Workspace`}
                </span>
                {toolbarMeta && (
                  <span className="text-[11px] font-mono text-[#75736E] truncate tabular-nums">
                    {toolbarMeta}
                  </span>
                )}
              </div>

              <SimulationToolbar
                playbackState={playbackState}
                onPlay={onPlay}
                onPause={onPause}
                onReset={onResetPlayback}
                speed={speed}
                onSpeedChange={onSpeedChange}
                isGridVisible={isGridVisible}
                onToggleGrid={onToggleGrid}
                isFullscreen={isFullscreen}
                onToggleFullscreen={() => onToggleFullscreen(!isFullscreen)}
                isLiveSimulationReady={isLiveSimulationReady}
              />
            </div>

            {/* Tightly Fitted Visualization Canvas Area */}
            {workbenchContent}
          </div>
        </div>

        {/* Analytical Formulation & Curricular Reference Row (Matches DSB-SC / PM Layout) */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-3">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] flex items-center gap-1.5 font-semibold">
              <BookOpen className="w-3.5 h-3.5 text-[#585651]" />
              <span>Analytical Formulation</span>
            </div>
            <div>
              <div className="text-xs text-[#585651] mb-1 font-medium">
                {analyticalFormulaLabel || subTopic.formulaLabel}
              </div>
              <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs font-semibold text-[#1A1917] overflow-x-auto">
                <MathView math={analyticalFormula || subTopic.formula} displayMode={true} />
              </div>
            </div>
          </div>

          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] flex items-center gap-1.5 font-semibold">
              <Layers className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>DSP Implementation Scope</span>
            </div>
            {(keyPrinciples || [
              {
                title: 'DSP Implementation Scope',
                body: `Scaffolded state hooks, interactive parameter controls, and responsive canvas containers prepared for full ${subTopic.chapterRef} signal synthesis.`,
              },
              {
                title: 'Parameter Space Coverage',
                body: subTopic.parameterHighlights.join(' · '),
              },
            ]).map((item, idx) => (
              <div
                key={idx}
                className="p-3 bg-white rounded border border-[#E6E4DD] text-xs text-[#585651] leading-relaxed"
              >
                <strong className="text-[#1A1917] block mb-0.5">{item.title}</strong>
                {item.body}
              </div>
            ))}
          </div>

          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-5 shadow-xs">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] mb-3 flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#585651]" />
              <span>Curricular Topics ({subTopic.chapterRef})</span>
            </div>
            <ul className="space-y-2.5">
              {subTopic.topics.map((topic, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-[#484642] leading-snug">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                  <span>{topic}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Optional Fullscreen Visualization Modal */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col p-3 sm:p-4 overflow-hidden">
          {!hideFullscreenHeader && (
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E4DD] shrink-0 whitespace-nowrap overflow-x-auto">
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-mono font-bold text-[#C85A32]">
                  MODULE {subTopic.moduleNumber}
                </span>
                <span className="text-sm font-bold text-[#1A1917]">{subTopic.name}</span>
                {toolbarMeta && (
                  <span className="hidden md:inline text-xs font-mono text-[#75736E]">
                    · {toolbarMeta}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isLiveSimulationReady && (
                  <button
                    type="button"
                    onClick={playbackState === 'playing' ? onPause : onPlay}
                    className="px-2.5 py-1 bg-white border border-[#E6E4DD] rounded text-xs font-semibold text-[#1A1917] hover:bg-[#FAF9F6] flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    {playbackState === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{playbackState === 'playing' ? 'Pause' : 'Play'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleGrid}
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
                  onClick={() => onToggleFullscreen(false)}
                  className="px-2.5 py-1 bg-[#1A1917] text-white rounded text-xs font-semibold hover:bg-[#2C2A26] flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Exit Fullscreen</span>
                </button>
              </div>
            </div>
          )}

          <div
            className={`flex-1 min-h-0 flex flex-col ${
              hideFullscreenHeader ? 'overflow-hidden' : 'my-3 overflow-y-auto'
            }`}
          >
            {fullscreenWorkbenchContent || workbenchContent}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Reusable High-DPI Canvas Plot Container for Module 3 sub-labs.
 * Automatically adapts to container resize events and light/dark theme switching.
 */
interface DigitalPlotCanvasProps {
  title: string;
  subtitle?: string;
  rightMeta?: string;
  heightClass?: string;
  ariaLabel: string;
  deps: unknown[];
  isGridVisible?: boolean;
  onRenderCanvas: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean
  ) => void;
  footerLegend?: React.ReactNode;
}

export const DigitalPlotCanvas: React.FC<DigitalPlotCanvasProps> = ({
  title,
  subtitle,
  rightMeta,
  heightClass = 'h-56 sm:h-64',
  ariaLabel,
  deps,
  isGridVisible = true,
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

  return (
    <div className="bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-4 shadow-xs flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] truncate">
            {title}
          </h2>
          {subtitle && (
            <span className="text-[11px] font-mono text-[#75736E] truncate">
              {subtitle}
            </span>
          )}
        </div>
        {rightMeta && (
          <span className="text-[11px] font-mono text-[#585651] tabular-nums shrink-0">
            {rightMeta}
          </span>
        )}
      </div>

      <div className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}>
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" aria-label={ariaLabel} />
      </div>

      {footerLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
          {footerLegend}
        </div>
      )}
    </div>
  );
};
