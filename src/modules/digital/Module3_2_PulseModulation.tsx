import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  Grid,
  Minimize2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell } from './DigitalLabShell';
import {
  DigitalLabProps,
  AnalogPulseParams,
  DEFAULT_ANALOG_PULSE_PARAMS,
  PulseMessageShape,
  PamPulseMode,
  PamPolarityMode,
  PwmEdgeMode,
} from './types';
import {
  PulseModulationResult,
  PulseSlotTelemetry,
  computePulseModulationWindow,
  evaluatePulseMessage,
  evaluatePamEnvelope,
} from './pulseModulationEngine';
import { PlaybackState } from '../../components/SimulationToolbar';
import { DraggableFullscreenControls } from '../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme, CanvasThemePalette } from '../../context/ThemeContext';

const WINDOW_DURATION_SEC = 1.0;

type ActivePulseSignal = 'message' | 'pam' | 'pwm' | 'ppm';

interface OscilloscopeStageProps {
  heightClass: string;
  ariaLabel: string;
  isGridVisible: boolean;
  deps: unknown[];
  registerLivePainter: (fn: () => void) => () => void;
  onRender: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    palette: CanvasThemePalette,
    isDark: boolean,
    hoverNormX: number | null
  ) => void;
}

const PulseOscilloscopeCanvas: React.FC<OscilloscopeStageProps> = ({
  heightClass,
  ariaLabel,
  isGridVisible,
  deps,
  registerLivePainter,
  onRender,
}) => {
  const { isDark } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderFnRef = useRef(onRender);
  renderFnRef.current = onRender;

  const hoverNormXRef = useRef<number | null>(null);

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
      const cols = 10;
      const rows = 8;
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

    renderFnRef.current(ctx, width, height, palette, isDark, hoverNormXRef.current);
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
    return registerLivePainter(paint);
  }, [registerLivePainter, paint]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    hoverNormXRef.current = normX;
    paint();
  };

  const handlePointerLeave = () => {
    if (hoverNormXRef.current !== null) {
      hoverNormXRef.current = null;
      paint();
    }
  };

  return (
    <div
      className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}
    >
      <canvas
        ref={canvasRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="absolute inset-0 w-full h-full block cursor-crosshair touch-none"
        aria-label={ariaLabel}
      />
    </div>
  );
};

/**
 * Module 3.2 — Analog Pulse Modulation Lab (PAM, PWM, PPM)
 * Real-time synchronized multi-trace baseband + pulse modulation oscilloscope.
 */
export const Module3_2_PulseModulation: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[1];
  const [params, setParams] = useState<AnalogPulseParams>(DEFAULT_ANALOG_PULSE_PARAMS);
  const [activeSignal, setActiveSignal] = useState<ActivePulseSignal>('pam');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isFsExtraOpen, setIsFsExtraOpen] = useState<boolean>(false);
  const [simSyncTick, setSimSyncTick] = useState<number>(0);

  const animTimeRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const paramsRef = useRef<AnalogPulseParams>(params);
  paramsRef.current = params;
  const activeSignalRef = useRef<ActivePulseSignal>(activeSignal);
  activeSignalRef.current = activeSignal;

  const livePaintersRef = useRef<Set<() => void>>(new Set());
  const registerLivePainter = useCallback((fn: () => void) => {
    livePaintersRef.current.add(fn);
    return () => {
      livePaintersRef.current.delete(fn);
    };
  }, []);

  const simResult: PulseModulationResult = useMemo(
    () => computePulseModulationWindow(params, animTimeRef.current, WINDOW_DURATION_SEC),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params, simSyncTick]
  );

  const simRef = useRef<PulseModulationResult>(simResult);
  simRef.current = simResult;

  // 60fps real-time scrolling oscilloscope loop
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

        animTimeRef.current = (animTimeRef.current + dt * 0.22 * speedMult) % 1000;
        simRef.current = computePulseModulationWindow(
          paramsRef.current,
          animTimeRef.current,
          WINDOW_DURATION_SEC
        );
        livePaintersRef.current.forEach((paintFn) => paintFn());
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

  const handlePause = useCallback(() => {
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  }, []);

  const handleResetPlayback = useCallback(() => {
    animTimeRef.current = 0;
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  }, []);

  const handleResetParameters = useCallback(() => {
    animTimeRef.current = 0;
    setParams(DEFAULT_ANALOG_PULSE_PARAMS);
    setPlaybackState('paused');
    setSimSyncTick((t) => t + 1);
  }, []);

  const applyPreset = (preset: 'nominal' | 'overmod') => {
    animTimeRef.current = 0;
    setSimSyncTick((t) => t + 1);
    if (preset === 'nominal') {
      setParams({ ...DEFAULT_ANALOG_PULSE_PARAMS });
    } else {
      setParams({
        ...DEFAULT_ANALOG_PULSE_PARAMS,
        messageShape: 'sine',
        messageFreqHz: 1.5,
        messageAmpV: 1.25,
        modulationSensitivity: 1.25,
        pulseRateHz: 12,
        nominalDutyPct: 60,
        pamPolarity: 'unipolar',
        pamPulseMode: 'flat-top',
        pwmEdgeMode: 'trailing',
      });
    }
  };

  // Keyboard shortcuts: P = Play, H = Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setPlaybackState('playing');
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handlePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePause]);

  // Canvas Single-Signal Full-Height Oscilloscope Renderer (m(t) / PAM / PWM / PPM)
  const renderOscilloscope = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      palette: CanvasThemePalette,
      _isDark: boolean,
      hoverNormX: number | null
    ) => {
      const currentParams = paramsRef.current;
      const signalMode = activeSignalRef.current;
      const result = simRef.current;
      const t0 = result.windowStartSec;
      const winDur = result.windowDurationSec;

      const padL = 56;
      const padR = 18;
      const padT = 22;
      const padB = 28;
      const plotW = Math.max(80, w - padL - padR);
      const plotH = Math.max(120, h - padT - padB);
      const plotBottom = padT + plotH;

      const tToX = (tSec: number) => padL + ((tSec - t0) / winDur) * plotW;

      // Frame border around active plot area
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, padT, plotW, plotH);

      // Shared vertical sampling instant lines n * Tsamp
      if (currentParams.syncSampleClockOverlay) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        result.slots.forEach((slot) => {
          const sx = tToX(slot.sampleTimeSec);
          if (sx < padL - 2 || sx > w - padR + 2) return;

          ctx.strokeStyle = palette.axisMuted;
          ctx.globalAlpha = 0.36;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, padT);
          ctx.lineTo(sx, plotBottom);
          ctx.stroke();

          if (signalMode !== 'message' && Math.abs(currentParams.timingOffsetPct) > 0.5) {
            const fx = tToX(slot.frameStartSec);
            ctx.strokeStyle = palette.terracotta;
            ctx.globalAlpha = 0.28;
            ctx.setLineDash([2, 4]);
            ctx.beginPath();
            ctx.moveTo(fx, padT);
            ctx.lineTo(fx, plotBottom);
            ctx.stroke();
          }
        });
        ctx.restore();
      }

      const drawYTick = (y: number, label: string, dashed = false) => {
        ctx.strokeStyle = dashed ? palette.axisMuted : palette.gridMajor;
        ctx.globalAlpha = dashed ? 0.45 : 1;
        ctx.lineWidth = 1;
        if (dashed) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        ctx.fillStyle = palette.inkMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(label, padL - 6, y + 3);
      };

      // ======================================================================
      // VIEW 1: Baseband Message m(t) + Sampled Stems x[n]
      // ======================================================================
      if (signalMode === 'message') {
        const midY = padT + plotH / 2;
        const maxMsgAmp = Math.max(0.5, currentParams.messageAmpV * 1.15);
        const yScale = (plotH / 2 - 14) / maxMsgAmp;
        const posPeakY = midY - currentParams.messageAmpV * yScale;
        const negPeakY = midY + currentParams.messageAmpV * yScale;

        drawYTick(posPeakY, `+${currentParams.messageAmpV.toFixed(1)}V`, true);
        drawYTick(midY, '0.0V', false);
        drawYTick(negPeakY, `-${currentParams.messageAmpV.toFixed(1)}V`, true);

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        // Translucent fill under m(t)
        ctx.fillStyle = palette.blue;
        ctx.globalAlpha = 0.1;
        ctx.beginPath();
        const steps = 360;
        ctx.moveTo(padL, midY);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const t = t0 + u * winDur;
          const val = evaluatePulseMessage(
            currentParams.messageShape,
            currentParams.messageAmpV,
            currentParams.messageFreqHz,
            t
          );
          ctx.lineTo(padL + u * plotW, midY - val * yScale);
        }
        ctx.lineTo(padL + plotW, midY);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;

        // Continuous waveform m(t)
        ctx.strokeStyle = palette.blue;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const t = t0 + u * winDur;
          const val = evaluatePulseMessage(
            currentParams.messageShape,
            currentParams.messageAmpV,
            currentParams.messageFreqHz,
            t
          );
          const x = padL + u * plotW;
          const y = midY - val * yScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Sample stems & dots at n * Tsamp
        result.slots.forEach((slot) => {
          const sx = tToX(slot.sampleTimeSec);
          if (sx < padL - 4 || sx > w - padR + 4) return;
          const sy = midY - slot.messageValueV * yScale;

          ctx.strokeStyle = palette.inkSecondary;
          ctx.globalAlpha = 0.6;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sx, midY);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.globalAlpha = 1;

          ctx.fillStyle = palette.halo;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = palette.blue;
          ctx.beginPath();
          ctx.arc(sx, sy, 3.3, 0, Math.PI * 2);
          ctx.fill();
        });

        ctx.restore();
      }

      // ======================================================================
      // VIEW 2: PAM — Pulse-Amplitude Modulation
      // ======================================================================
      if (signalMode === 'pam') {
        const isUnipolar = currentParams.pamPolarity === 'unipolar';
        const peakEnv =
          currentParams.nominalPulseAmpV *
          (isUnipolar
            ? 1 + currentParams.modulationSensitivity * currentParams.messageAmpV
            : currentParams.modulationSensitivity * currentParams.messageAmpV);
        const maxPamScale = Math.max(1.0, currentParams.nominalPulseAmpV * 1.15, peakEnv * 1.12);

        const baseY = isUnipolar ? plotBottom - 16 : padT + plotH / 2;
        const posHeightPx = isUnipolar ? plotH - 32 : plotH / 2 - 14;
        const yScale = posHeightPx / maxPamScale;

        drawYTick(baseY - currentParams.nominalPulseAmpV * yScale, `+${currentParams.nominalPulseAmpV.toFixed(1)}V`, true);
        drawYTick(baseY, '0.0V', false);
        if (!isUnipolar) {
          drawYTick(baseY + currentParams.nominalPulseAmpV * yScale, `-${currentParams.nominalPulseAmpV.toFixed(1)}V`, true);
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        // Optional continuous m(t) envelope overlay
        if (currentParams.showPamEnvelope) {
          ctx.strokeStyle = palette.blue;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          const steps = 320;
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const t = t0 + u * winDur;
            const envVal = evaluatePamEnvelope(currentParams, t);
            const x = padL + u * plotW;
            const y = baseY - envVal * yScale;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }

        // PAM Pulses
        result.slots.forEach((slot) => {
          const x0 = tToX(slot.pamStartSec);
          const x1 = tToX(slot.pamEndSec);
          const pulseW = Math.max(3, x1 - x0);
          if (x1 < padL || x0 > w - padR) return;

          const ampY = baseY - slot.pamAmplitudeV * yScale;
          const rectTop = Math.min(baseY, ampY);
          const rectH = Math.max(1.5, Math.abs(ampY - baseY));

          ctx.fillStyle = slot.pamClipped ? palette.red : palette.terracotta;
          ctx.globalAlpha = currentParams.pamPulseMode === 'narrow' ? 0.85 : 0.28;
          ctx.fillRect(x0, rectTop, pulseW, rectH);
          ctx.globalAlpha = 1;

          ctx.strokeStyle = slot.pamClipped ? palette.red : palette.terracotta;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(x0, baseY);
          ctx.lineTo(x0, ampY);
          ctx.lineTo(x0 + pulseW, ampY);
          ctx.lineTo(x0 + pulseW, baseY);
          ctx.stroke();

          if (currentParams.pamPulseMode === 'narrow') {
            ctx.fillStyle = slot.pamClipped ? palette.red : palette.terracotta;
            ctx.beginPath();
            ctx.arc(x0 + pulseW / 2, ampY, 3.3, 0, Math.PI * 2);
            ctx.fill();
          }

          if (slot.pamClipped) {
            ctx.fillStyle = palette.red;
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('CLIP', x0 + pulseW / 2, baseY - 6);
          }
        });

        ctx.restore();
      }

      // ======================================================================
      // VIEW 3: PWM — Pulse-Width Modulation
      // ======================================================================
      if (signalMode === 'pwm') {
        const baseY = plotBottom - 20;
        const maxRailH = plotH - 42;
        const pulseHeight = Math.max(24, Math.min(maxRailH, (currentParams.nominalPulseAmpV / 2.0) * maxRailH));
        const peakY = baseY - pulseHeight;

        drawYTick(peakY, `+${currentParams.nominalPulseAmpV.toFixed(1)}V`, true);
        drawYTick(baseY, '0.0V', false);

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        result.slots.forEach((slot) => {
          const nomX0 = tToX(slot.pwmNominalStartSec);
          const nomX1 = tToX(slot.pwmNominalEndSec);
          const x0 = tToX(slot.pwmStartSec);
          const x1 = tToX(slot.pwmEndSec);
          if (Math.max(x1, nomX1) < padL || Math.min(x0, nomX0) > w - padR) return;

          // Ghost dashed nominal duty width τ0 reference
          if (currentParams.syncSampleClockOverlay) {
            ctx.strokeStyle = palette.axisMuted;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 1.1;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(nomX0, peakY + 3, Math.max(2, nomX1 - nomX0), pulseHeight - 3);
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
          }

          const isSat = slot.pwmSaturatedHigh || slot.pwmSaturatedLow;
          const pulseColor = isSat ? palette.red : palette.amber;
          const drawW = Math.max(2, x1 - x0);

          if (!slot.pwmSaturatedLow) {
            ctx.fillStyle = pulseColor;
            ctx.globalAlpha = 0.25;
            ctx.fillRect(x0, peakY, drawW, pulseHeight);
            ctx.globalAlpha = 1;

            ctx.strokeStyle = pulseColor;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(x0, baseY);
            ctx.lineTo(x0, peakY);
            ctx.lineTo(x1, peakY);
            ctx.lineTo(x1, baseY);
            ctx.stroke();

            if (drawW >= 32 && !isSat) {
              ctx.fillStyle = palette.ink;
              ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillText(`${(slot.pwmDutyCycle * 100).toFixed(0)}%`, (x0 + x1) / 2, peakY - 6);
            }
          }

          if (slot.pwmSaturatedHigh) {
            ctx.fillStyle = palette.red;
            ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('100% LIMIT', (x0 + x1) / 2, peakY - 6);
          } else if (slot.pwmSaturatedLow) {
            ctx.fillStyle = palette.red;
            ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('0% DROP', nomX0 + 14, baseY - 8);
          }
        });

        ctx.restore();
      }

      // ======================================================================
      // VIEW 4: PPM — Pulse-Position Modulation
      // ======================================================================
      if (signalMode === 'ppm') {
        const baseY = plotBottom - 20;
        const maxRailH = plotH - 42;
        const pulseHeight = Math.max(24, Math.min(maxRailH, (currentParams.nominalPulseAmpV / 2.0) * maxRailH));
        const peakY = baseY - pulseHeight;

        drawYTick(peakY, `+${currentParams.nominalPulseAmpV.toFixed(1)}V`, true);
        drawYTick(baseY, '0.0V', false);

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH);
        ctx.clip();

        result.slots.forEach((slot) => {
          const nomCx = tToX(slot.ppmNominalCenterSec);
          const actCx = tToX(slot.ppmActualCenterSec);
          const x0 = tToX(slot.ppmStartSec);
          const x1 = tToX(slot.ppmEndSec);
          const pulseW = Math.max(4, x1 - x0);
          if (Math.max(x1, nomCx + pulseW) < padL || Math.min(x0, nomCx - pulseW) > w - padR) {
            return;
          }

          // Nominal resting position tick & ghost box
          if (currentParams.syncSampleClockOverlay) {
            ctx.strokeStyle = palette.axisMuted;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 1.1;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(nomCx - pulseW / 2, peakY + 3, pulseW, pulseHeight - 3);
            ctx.setLineDash([]);

            const deltaPx = actCx - nomCx;
            if (Math.abs(deltaPx) > 3) {
              const midShiftY = peakY + pulseHeight * 0.5;
              ctx.strokeStyle = slot.ppmSaturated ? palette.red : palette.emerald;
              ctx.globalAlpha = 0.8;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(nomCx, midShiftY);
              ctx.lineTo(actCx, midShiftY);
              ctx.stroke();

              // Tiny arrowhead pointing toward actual pulse center
              const dir = deltaPx > 0 ? 1 : -1;
              ctx.beginPath();
              ctx.moveTo(actCx, midShiftY);
              ctx.lineTo(actCx - dir * 5, midShiftY - 3.5);
              ctx.lineTo(actCx - dir * 5, midShiftY + 3.5);
              ctx.closePath();
              ctx.fillStyle = slot.ppmSaturated ? palette.red : palette.emerald;
              ctx.fill();
            }
            ctx.globalAlpha = 1;
          }

          const pulseColor = slot.ppmSaturated ? palette.red : palette.emerald;
          ctx.fillStyle = pulseColor;
          ctx.globalAlpha = 0.28;
          ctx.fillRect(x0, peakY, pulseW, pulseHeight);
          ctx.globalAlpha = 1;

          ctx.strokeStyle = pulseColor;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(x0, baseY);
          ctx.lineTo(x0, peakY);
          ctx.lineTo(x0 + pulseW, peakY);
          ctx.lineTo(x0 + pulseW, baseY);
          ctx.stroke();

          if (plotW / result.slots.length > 34) {
            ctx.fillStyle = slot.ppmSaturated ? palette.red : palette.inkMuted;
            ctx.font = '9px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            const sign = slot.ppmShiftMs >= 0 ? '+' : '';
            ctx.fillText(`${sign}${slot.ppmShiftMs.toFixed(1)}ms`, actCx, peakY - 6);
          }
        });

        ctx.restore();
      }

      // Top-left active signal badge inside plot frame
      const badgeLabel =
        signalMode === 'message'
          ? `Baseband Message m(t) · ${currentParams.messageShape} · f_m=${currentParams.messageFreqHz.toFixed(1)} Hz`
          : signalMode === 'pam'
          ? `PAM s_PAM(t) · ${currentParams.pamPulseMode === 'narrow' ? 'Narrow Impulse' : 'Flat-Top Hold'} · ${currentParams.pamPolarity}`
          : signalMode === 'pwm'
          ? `PWM s_PWM(t) · Constant A=${currentParams.nominalPulseAmpV.toFixed(2)}V · ${currentParams.pwmEdgeMode} edge`
          : `PPM s_PPM(t) · Constant A=${currentParams.nominalPulseAmpV.toFixed(2)}V, τ=${(0.14 * result.tsampMs).toFixed(1)}ms`;
      ctx.fillStyle = palette.inkMuted;
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(badgeLabel, padL, 14);

      // ======================================================================
      // Interactive Hover Crosshair & Sample Slot Telemetry
      // ======================================================================
      let hoveredSlot: PulseSlotTelemetry | null = null;
      if (hoverNormX !== null) {
        const hoverX = Math.max(padL, Math.min(w - padR, hoverNormX * w));
        const hoverT = t0 + ((hoverX - padL) / plotW) * winDur;

        ctx.save();
        ctx.strokeStyle = palette.ink;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hoverX, padT);
        ctx.lineTo(hoverX, plotBottom);
        ctx.stroke();
        ctx.restore();

        let bestDist = Infinity;
        for (const s of result.slots) {
          const d = Math.abs(hoverT - (s.frameStartSec + result.tsampSec * 0.5));
          if (d < bestDist) {
            bestDist = d;
            hoveredSlot = s;
          }
        }
      }

      // Bottom time axis & hover inspection strip
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      if (hoveredSlot) {
        const activeDetail =
          signalMode === 'message'
            ? `x[${hoveredSlot.index}]=${hoveredSlot.messageValueV >= 0 ? '+' : ''}${hoveredSlot.messageValueV.toFixed(2)}V`
            : signalMode === 'pam'
            ? `PAM=${hoveredSlot.pamAmplitudeV >= 0 ? '+' : ''}${hoveredSlot.pamAmplitudeV.toFixed(2)}V`
            : signalMode === 'pwm'
            ? `PWM Duty=${(hoveredSlot.pwmDutyCycle * 100).toFixed(1)}%`
            : `PPM Shift=${hoveredSlot.ppmShiftMs >= 0 ? '+' : ''}${hoveredSlot.ppmShiftMs.toFixed(1)}ms`;
        const slotSummary = `Slot n=${hoveredSlot.index} · t=${hoveredSlot.sampleTimeSec.toFixed(
          3
        )}s · m=${hoveredSlot.messageValueV >= 0 ? '+' : ''}${hoveredSlot.messageValueV.toFixed(
          2
        )}V · ${activeDetail}`;
        ctx.fillStyle = palette.ink;
        ctx.fillText(slotSummary, padL, h - 8);
      } else {
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(
          `Tsamp=${result.tsampMs.toFixed(1)}ms · Nominal τ0=${currentParams.nominalDutyPct}% · Hover canvas to inspect`,
          padL,
          h - 8
        );
      }

      ctx.fillStyle = palette.inkMuted;
      ctx.textAlign = 'right';
      ctx.fillText(`${t0.toFixed(2)}s → ${(t0 + winDur).toFixed(2)}s`, w - padR, h - 8);
    },
    []
  );

  // Semantic status classification
  const statusLabel = simResult.isAnyOverModulated
    ? simResult.pwmSaturatedHighCount > 0 || simResult.pwmSaturatedLowCount > 0
      ? `PWM Duty Saturation (${simResult.pwmMinDutyPct.toFixed(0)}%–${simResult.pwmMaxDutyPct.toFixed(0)}%)`
      : simResult.pamClipCount > 0
      ? 'PAM Unipolar Over-Modulation Clipping (μ·Am > 1)'
      : 'PPM Frame-Boundary Deviation Limit'
    : `Synchronized Clock · ${simResult.samplesPerCycle.toFixed(1)} pulses/cycle · Nominal Margin`;

  const statusTone = simResult.isAnyOverModulated ? 'warning' : 'nominal';

  // Left Compact Sticky Control Sidebar
  const controlSidebar = (
    <div className="space-y-3">
      {/* Quick Presets */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => applyPreset('nominal')}
          className="px-2 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-semibold text-[#1A1917] text-left cursor-pointer truncate"
        >
          01. Nominal Clean
        </button>
        <button
          type="button"
          onClick={() => applyPreset('overmod')}
          className="px-2 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-semibold text-[#C85A32] text-left cursor-pointer truncate"
        >
          02. Over-Modulation
        </button>
      </div>

      {/* 01. Baseband Modulating Message m(t) */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">01. Baseband Message m(t)</div>
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'sine', label: 'Sine' },
              { id: 'twotone', label: '2-Tone' },
              { id: 'triangle', label: 'Tri' },
              { id: 'square', label: 'Sq' },
            ] as Array<{ id: PulseMessageShape; label: string }>
          ).map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, messageShape: wf.id }))}
              className={`py-1 px-1 rounded text-[10px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                params.messageShape === wf.id
                  ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {wf.label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-fm" className="text-[#585651] font-medium">
              Message Freq (f_m)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.messageFreqHz.toFixed(1)} Hz
            </span>
          </div>
          <input
            id="pm-fm"
            type="range"
            min={0.5}
            max={5.0}
            step={0.1}
            value={params.messageFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, messageFreqHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-am" className="text-[#585651] font-medium">
              Message Amp (A_m)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              ±{params.messageAmpV.toFixed(2)} V
            </span>
          </div>
          <input
            id="pm-am"
            type="range"
            min={0.2}
            max={1.5}
            step={0.05}
            value={params.messageAmpV}
            onChange={(e) =>
              setParams((p) => ({ ...p, messageAmpV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-sens" className="text-[#585651] font-medium">
              Modulation Depth (μ)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.modulationSensitivity.toFixed(2)}
            </span>
          </div>
          <input
            id="pm-sens"
            type="range"
            min={0.1}
            max={1.4}
            step={0.05}
            value={params.modulationSensitivity}
            onChange={(e) =>
              setParams((p) => ({ ...p, modulationSensitivity: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>
      </div>

      {/* 02. Pulse Sampling & Timing Reference */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Pulse Clock &amp; Reference</div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-fs" className="text-[#585651] font-medium">
              Sample / Pulse Rate (f_s)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.pulseRateHz} Hz ({simResult.tsampMs.toFixed(0)}ms)
            </span>
          </div>
          <input
            id="pm-fs"
            type="range"
            min={4}
            max={24}
            step={1}
            value={params.pulseRateHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, pulseRateHz: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-amp-nom" className="text-[#585651] font-medium">
              Nominal Pulse Amp (A)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {params.nominalPulseAmpV.toFixed(2)} V
            </span>
          </div>
          <input
            id="pm-amp-nom"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={params.nominalPulseAmpV}
            onChange={(e) =>
              setParams((p) => ({ ...p, nominalPulseAmpV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-duty" className="text-[#585651] font-medium">
              Nominal Width / Duty (τ₀)
            </label>
            <span className="font-mono font-bold text-[#D97706] tabular-nums">
              {params.nominalDutyPct}%
            </span>
          </div>
          <input
            id="pm-duty"
            type="range"
            min={15}
            max={75}
            step={5}
            value={params.nominalDutyPct}
            onChange={(e) =>
              setParams((p) => ({ ...p, nominalDutyPct: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#D97706] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-offset" className="text-[#585651] font-medium">
              Timing Offset (φ₀)
            </label>
            <span className="font-mono font-bold text-[#059669] tabular-nums">
              {params.timingOffsetPct > 0 ? `+${params.timingOffsetPct}` : params.timingOffsetPct}%
            </span>
          </div>
          <input
            id="pm-offset"
            type="range"
            min={-25}
            max={25}
            step={5}
            value={params.timingOffsetPct}
            onChange={(e) =>
              setParams((p) => ({ ...p, timingOffsetPct: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#059669] cursor-pointer"
          />
        </div>
      </div>

      {/* 03. PAM & PWM Pulse Geometry */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">03. PAM &amp; PWM Architecture</div>

        <div>
          <div className="text-[10.5px] text-[#585651] font-medium mb-1">PAM Pulse &amp; Polarity</div>
          <div className="grid grid-cols-2 gap-1 mb-1">
            {(
              [
                { id: 'narrow', label: 'Narrow Pulse' },
                { id: 'flat-top', label: 'Flat-Top Hold' },
              ] as Array<{ id: PamPulseMode; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setParams((p) => ({ ...p, pamPulseMode: mode.id }))}
                className={`py-1 px-1.5 rounded text-[10px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                  params.pamPulseMode === mode.id
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: 'bipolar', label: 'Bipolar (±)' },
                { id: 'unipolar', label: 'Unipolar (DC)' },
              ] as Array<{ id: PamPolarityMode; label: string }>
            ).map((pol) => (
              <button
                key={pol.id}
                type="button"
                onClick={() => setParams((p) => ({ ...p, pamPolarity: pol.id }))}
                className={`py-1 px-1.5 rounded text-[10px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                  params.pamPolarity === pol.id
                    ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {pol.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[10.5px] text-[#585651] font-medium mb-1">PWM Alignment Edge</div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'trailing', label: 'Trailing' },
                { id: 'leading', label: 'Leading' },
                { id: 'centered', label: 'Centered' },
              ] as Array<{ id: PwmEdgeMode; label: string }>
            ).map((edge) => (
              <button
                key={edge.id}
                type="button"
                onClick={() => setParams((p) => ({ ...p, pwmEdgeMode: edge.id }))}
                className={`py-1 px-1 rounded text-[10px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                  params.pwmEdgeMode === edge.id
                    ? 'bg-[#D97706] text-white border-[#D97706] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {edge.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1 pt-1">
          <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
            <span>Sampling &amp; Nominal Markers</span>
            <input
              type="checkbox"
              checked={params.syncSampleClockOverlay}
              onChange={(e) =>
                setParams((p) => ({ ...p, syncSampleClockOverlay: e.target.checked }))
              }
              className="accent-[#C85A32]"
            />
          </label>
          <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
            <span>PAM Envelope Overlay</span>
            <input
              type="checkbox"
              checked={params.showPamEnvelope}
              onChange={(e) =>
                setParams((p) => ({ ...p, showPamEnvelope: e.target.checked }))
              }
              className="accent-[#0284C7]"
            />
          </label>
        </div>
      </div>
    </div>
  );

  // Compact KPI Readout Strip (fits tightly above oscilloscope without vertical scroll)
  const kpiStrip = (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
      <div className="bg-white border border-[#E6E4DD] rounded-lg px-3 py-2">
        <div className="text-[10px] font-mono uppercase text-[#75736E]">Sample Period T_samp</div>
        <div className="text-sm font-mono font-bold text-[#1A1917] tabular-nums">
          {simResult.tsampMs.toFixed(1)} ms{' '}
          <span className="text-[11px] font-normal text-[#75736E]">
            ({simResult.samplesPerCycle.toFixed(1)}/cyc)
          </span>
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-3 py-2">
        <div className="text-[10px] font-mono uppercase text-[#75736E]">PAM Amplitude Swing</div>
        <div
          className={`text-sm font-mono font-bold tabular-nums ${
            simResult.pamClipCount > 0 ? 'text-[#DC2626]' : 'text-[#C85A32]'
          }`}
        >
          {simResult.pamMinAmpV.toFixed(2)}..{simResult.pamMaxAmpV.toFixed(2)} V
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-3 py-2">
        <div className="text-[10px] font-mono uppercase text-[#75736E]">PWM Duty Cycle Range</div>
        <div
          className={`text-sm font-mono font-bold tabular-nums ${
            simResult.pwmSaturatedHighCount > 0 || simResult.pwmSaturatedLowCount > 0
              ? 'text-[#DC2626]'
              : 'text-[#D97706]'
          }`}
        >
          {simResult.pwmMinDutyPct.toFixed(0)}%–{simResult.pwmMaxDutyPct.toFixed(0)}%
          {(simResult.pwmSaturatedHighCount > 0 || simResult.pwmSaturatedLowCount > 0) && (
            <span className="ml-1.5 text-[10px] font-bold uppercase text-[#DC2626]">LIMIT</span>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#E6E4DD] rounded-lg px-3 py-2">
        <div className="text-[10px] font-mono uppercase text-[#75736E]">PPM Max Timing Shift</div>
        <div
          className={`text-sm font-mono font-bold tabular-nums ${
            simResult.ppmSaturatedCount > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
          }`}
        >
          ±{simResult.ppmMaxShiftMs.toFixed(1)} ms{' '}
          <span className="text-[11px] font-normal text-[#75736E]">
            (w={(0.14 * simResult.tsampMs).toFixed(1)}ms)
          </span>
        </div>
      </div>
    </div>
  );

  const signalOptions: Array<{
    id: ActivePulseSignal;
    label: string;
    activeClass: string;
    subtitle: string;
  }> = [
    {
      id: 'message',
      label: 'm(t)',
      activeClass: 'bg-[#2563EB] text-white border-[#2563EB]',
      subtitle: 'Baseband modulating waveform & uniform samples',
    },
    {
      id: 'pam',
      label: 'PAM',
      activeClass: 'bg-[#C85A32] text-white border-[#C85A32]',
      subtitle: 'Pulse-amplitude modulation & continuous envelope',
    },
    {
      id: 'pwm',
      label: 'PWM',
      activeClass: 'bg-[#D97706] text-white border-[#D97706]',
      subtitle: 'Constant-amplitude variable-width pulses',
    },
    {
      id: 'ppm',
      label: 'PPM',
      activeClass: 'bg-[#059669] text-white border-[#059669]',
      subtitle: 'Constant-amplitude, constant-width shifted pulses',
    },
  ];

  const activeMeta = signalOptions.find((s) => s.id === activeSignal) || signalOptions[1];

  const oscilloscopeCard = (isFull: boolean) => (
    <div
      className={`bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-3.5 shadow-xs flex flex-col gap-2 ${
        isFull ? 'flex-1 min-h-0' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E6E4DD] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917] truncate">
            Pulse Modulation Oscilloscope
          </h2>
          <span className="text-[11px] font-mono text-[#75736E] truncate">
            {activeMeta.subtitle}
          </span>
        </div>

        {/* Top-Right Corner Signal Switcher Buttons */}
        <div
          role="tablist"
          aria-label="Select oscilloscope signal"
          className="inline-flex items-center p-0.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded-md gap-0.5 shrink-0"
        >
          {signalOptions.map((sig) => {
            const isActive = activeSignal === sig.id;
            return (
              <button
                key={sig.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSignal(sig.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? `${sig.activeClass} shadow-2xs`
                    : 'border-transparent text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                }`}
              >
                {sig.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className={isFull ? 'flex-1 min-h-0 flex flex-col' : ''}>
        <PulseOscilloscopeCanvas
          heightClass={isFull ? 'flex-1 h-full min-h-0' : 'h-[385px] sm:h-[420px]'}
          ariaLabel={`Analog pulse modulation oscilloscope displaying ${activeMeta.label}`}
          isGridVisible={isGridVisible}
          deps={[params, activeSignal, simSyncTick, isFullscreen]}
          registerLivePainter={registerLivePainter}
          onRender={renderOscilloscope}
        />
      </div>

      {!isFull && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E] shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {activeSignal === 'message' && (
            <>
              <span className="text-[#2563EB] font-semibold">— Message m(t)</span>
              <span className="text-[#585651] font-semibold">● Samples x[n] = m(n·T_s)</span>
            </>
          )}
          {activeSignal === 'pam' && (
            <>
              <span className="text-[#C85A32] font-semibold">
                ■ PAM ({params.pamPulseMode}, {params.pamPolarity})
              </span>
              {params.showPamEnvelope && (
                <span className="text-[#2563EB] font-semibold">- - m(t) Envelope</span>
              )}
            </>
          )}
          {activeSignal === 'pwm' && (
            <>
              <span className="text-[#D97706] font-semibold">
                ■ PWM ({params.pwmEdgeMode} edge, Const A={params.nominalPulseAmpV.toFixed(1)}V)
              </span>
              <span className="text-[#75736E]">- - Nominal τ₀ ({params.nominalDutyPct}%)</span>
            </>
          )}
          {activeSignal === 'ppm' && (
            <>
              <span className="text-[#059669] font-semibold">
                ■ PPM (Const A={params.nominalPulseAmpV.toFixed(1)}V, τ={(0.14 * simResult.tsampMs).toFixed(1)}ms)
              </span>
              <span className="text-[#75736E]">- - Nominal rest &amp; Δt shift vector</span>
            </>
          )}
        </div>
        <span className="text-[#75736E] tabular-nums">
          fs={params.pulseRateHz} Hz · μ={params.modulationSensitivity.toFixed(2)}
        </span>
      </div>
      )}
    </div>
  );

  const workbenchContent = (
    <div className="space-y-2.5">
      {kpiStrip}
      {oscilloscopeCard(false)}
    </div>
  );

  const fullscreenWorkbenchContent = (
    <div className="flex flex-col flex-1 h-full gap-2 min-h-0">
      {oscilloscopeCard(true)}
      <DraggableFullscreenControls
        variant="docked"
        className="bg-white/95 backdrop-blur-sm border border-[#E6E4DD] rounded-lg px-3 py-2 shadow-md shrink-0"
      >
        {/* Main Controls Row (Always Visible) */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-mono">
          <label className="flex items-center gap-2">
            <span className="text-[#585651]">f_m</span>
            <input
              type="range"
              min={0.5}
              max={5.0}
              step={0.1}
              value={params.messageFreqHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, messageFreqHz: parseFloat(e.target.value) }))
              }
              className="w-20 accent-[#0284C7] cursor-pointer"
            />
            <span className="font-bold text-[#0284C7] tabular-nums w-11">
              {params.messageFreqHz.toFixed(1)}Hz
            </span>
          </label>

          <label className="flex items-center gap-2">
            <span className="text-[#585651]">μ</span>
            <input
              type="range"
              min={0.1}
              max={1.4}
              step={0.05}
              value={params.modulationSensitivity}
              onChange={(e) =>
                setParams((p) => ({ ...p, modulationSensitivity: parseFloat(e.target.value) }))
              }
              className="w-20 accent-[#C85A32] cursor-pointer"
            />
            <span className="font-bold text-[#C85A32] tabular-nums w-8">
              {params.modulationSensitivity.toFixed(2)}
            </span>
          </label>

          <label className="flex items-center gap-2">
            <span className="text-[#585651]">f_s</span>
            <input
              type="range"
              min={4}
              max={24}
              step={1}
              value={params.pulseRateHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, pulseRateHz: parseInt(e.target.value, 10) }))
              }
              className="w-20 accent-[#C85A32] cursor-pointer"
            />
            <span className="font-bold text-[#1A1917] tabular-nums w-9">
              {params.pulseRateHz}Hz
            </span>
          </label>

          <label className="flex items-center gap-2">
            <span className="text-[#585651]">τ₀</span>
            <input
              type="range"
              min={15}
              max={75}
              step={5}
              value={params.nominalDutyPct}
              onChange={(e) =>
                setParams((p) => ({ ...p, nominalDutyPct: parseInt(e.target.value, 10) }))
              }
              className="w-20 accent-[#D97706] cursor-pointer"
            />
            <span className="font-bold text-[#D97706] tabular-nums w-8">
              {params.nominalDutyPct}%
            </span>
          </label>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() => setIsFsExtraOpen((v) => !v)}
              aria-expanded={isFsExtraOpen}
              aria-controls="pm-fullscreen-extra-controls"
              className={`px-2 py-1 rounded border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                isFsExtraOpen
                  ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#1A1917] hover:bg-[#F3F2EC]'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>More</span>
              {isFsExtraOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronUp className="w-3 h-3" />
              )}
            </button>

            <span className="h-4 w-px bg-[#E6E4DD] mx-0.5" aria-hidden="true" />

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
              className={`px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 cursor-pointer transition-colors ${
                isGridVisible
                  ? 'bg-[#FBF4F0] border-[#C85A32]/40 text-[#C85A32] font-semibold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#65635E] hover:text-[#1A1917]'
              }`}
            >
              <Grid className="w-3 h-3" />
              <span>Grid</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="px-2.5 py-1 bg-[#1A1917] text-white rounded text-[11px] font-semibold hover:bg-[#2C2A26] flex items-center gap-1 cursor-pointer"
              title="Exit Fullscreen (Esc)"
            >
              <Minimize2 className="w-3 h-3" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {/* Collapsible Secondary Controls Dropdown */}
        {isFsExtraOpen && (
          <div
            id="pm-fullscreen-extra-controls"
            className="mt-2 pt-2 border-t border-[#E6E4DD] space-y-2 text-[11px] font-mono"
          >
            {/* Extra Sliders & Playback Speed */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2">
                <span className="text-[#585651]">A_m</span>
                <input
                  type="range"
                  min={0.2}
                  max={1.5}
                  step={0.05}
                  value={params.messageAmpV}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, messageAmpV: parseFloat(e.target.value) }))
                  }
                  className="w-20 accent-[#0284C7] cursor-pointer"
                />
                <span className="font-bold text-[#0284C7] tabular-nums w-12">
                  ±{params.messageAmpV.toFixed(2)}V
                </span>
              </label>

              <label className="flex items-center gap-2">
                <span className="text-[#585651]">A</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={params.nominalPulseAmpV}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, nominalPulseAmpV: parseFloat(e.target.value) }))
                  }
                  className="w-20 accent-[#1A1917] cursor-pointer"
                />
                <span className="font-bold text-[#1A1917] tabular-nums w-10">
                  {params.nominalPulseAmpV.toFixed(2)}V
                </span>
              </label>

              <label className="flex items-center gap-2">
                <span className="text-[#585651]">φ₀</span>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={5}
                  value={params.timingOffsetPct}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, timingOffsetPct: parseInt(e.target.value, 10) }))
                  }
                  className="w-20 accent-[#059669] cursor-pointer"
                />
                <span className="font-bold text-[#059669] tabular-nums w-9">
                  {params.timingOffsetPct > 0
                    ? `+${params.timingOffsetPct}`
                    : params.timingOffsetPct}
                  %
                </span>
              </label>

              <div className="flex items-center gap-1 ml-auto">
                <span className="text-[#75736E] mr-0.5">Speed</span>
                {['0.25×', '0.5×', '1×', '2×', '4×'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                      speed === s
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {/* Waveform, PAM/PWM Modes, Overlays & Presets */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="flex items-center gap-1">
                <span className="text-[#75736E] mr-0.5">m(t)</span>
                {(
                  [
                    { id: 'sine', label: 'Sine' },
                    { id: 'twotone', label: '2-Tone' },
                    { id: 'triangle', label: 'Tri' },
                    { id: 'square', label: 'Sq' },
                  ] as Array<{ id: PulseMessageShape; label: string }>
                ).map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, messageShape: wf.id }))}
                    className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                      params.messageShape === wf.id
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                    }`}
                  >
                    {wf.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[#75736E] mr-0.5">PAM</span>
                {(
                  [
                    { id: 'narrow', label: 'Narrow' },
                    { id: 'flat-top', label: 'Flat-Top' },
                  ] as Array<{ id: PamPulseMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, pamPulseMode: mode.id }))}
                    className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                      params.pamPulseMode === mode.id
                        ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
                {(
                  [
                    { id: 'bipolar', label: 'Bipolar' },
                    { id: 'unipolar', label: 'Unipolar' },
                  ] as Array<{ id: PamPolarityMode; label: string }>
                ).map((pol) => (
                  <button
                    key={pol.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, pamPolarity: pol.id }))}
                    className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                      params.pamPolarity === pol.id
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                    }`}
                  >
                    {pol.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[#75736E] mr-0.5">PWM</span>
                {(
                  [
                    { id: 'trailing', label: 'Trailing' },
                    { id: 'leading', label: 'Leading' },
                    { id: 'centered', label: 'Centered' },
                  ] as Array<{ id: PwmEdgeMode; label: string }>
                ).map((edge) => (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => setParams((p) => ({ ...p, pwmEdgeMode: edge.id }))}
                    className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer transition-colors ${
                      params.pwmEdgeMode === edge.id
                        ? 'bg-[#D97706] text-white border-[#D97706] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917] hover:bg-[#F3F2EC]'
                    }`}
                  >
                    {edge.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1 text-[10.5px] text-[#585651] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={params.syncSampleClockOverlay}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, syncSampleClockOverlay: e.target.checked }))
                  }
                  className="accent-[#C85A32]"
                />
                <span>Markers</span>
              </label>

              <label className="flex items-center gap-1 text-[10.5px] text-[#585651] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={params.showPamEnvelope}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, showPamEnvelope: e.target.checked }))
                  }
                  className="accent-[#0284C7]"
                />
                <span>Envelope</span>
              </label>

              <div className="flex items-center gap-1 ml-auto">
                <button
                  type="button"
                  onClick={() => applyPreset('nominal')}
                  className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[10px] font-semibold text-[#1A1917] cursor-pointer"
                >
                  Nominal
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('overmod')}
                  className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[10px] font-semibold text-[#C85A32] cursor-pointer"
                >
                  Over-Mod
                </button>
                <button
                  type="button"
                  onClick={handleResetParameters}
                  className="px-2 py-0.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[10px] font-semibold text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </DraggableFullscreenControls>
    </div>
  );

  const dynamicPrinciples = [
    {
      title: 'PAM vs. PWM & PPM Information Encoding',
      body: `PAM encodes m(nT_s) in pulse height (${params.pamPulseMode}, ${params.pamPolarity}), whereas PWM and PPM hold pulse amplitude constant at A = ${params.nominalPulseAmpV.toFixed(
        2
      )} V and encode m(nT_s) in pulse width or pulse position.`,
    },
    {
      title: 'Duty-Cycle & Frame-Margin Limits',
      body: simResult.isAnyOverModulated
        ? 'Over-modulation active: PWM pulses are saturating at 0%/100% or PPM pulses are hitting frame boundaries. Reduce depth μ, A_m, or adjust nominal duty τ₀.'
        : `All pulses sit cleanly inside T_samp = ${simResult.tsampMs.toFixed(
            1
          )} ms (PWM span ${simResult.pwmMinDutyPct.toFixed(0)}%–${simResult.pwmMaxDutyPct.toFixed(
            0
          )}%, PPM shift ±${simResult.ppmMaxShiftMs.toFixed(1)} ms).`,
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
      keyPrinciples={dynamicPrinciples}
      toolbarMeta={`Ts=${simResult.tsampMs.toFixed(1)}ms · Duty=${simResult.pwmMinDutyPct.toFixed(
        0
      )}–${simResult.pwmMaxDutyPct.toFixed(0)}% · Δt=±${simResult.ppmMaxShiftMs.toFixed(1)}ms`}
    />
  );
};

export default Module3_2_PulseModulation;
