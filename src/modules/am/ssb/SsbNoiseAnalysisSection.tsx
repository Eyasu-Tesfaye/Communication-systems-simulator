/**
 * SSB-SC NOISE PERFORMANCE & ANALYSIS (Sections 06, 07 & 08)
 *
 * Separate educational learning extension placed below Stages 01–05:
 * - 06. AWGN Channel & Noise Effects (r(t) = alpha*s(t) + w(t), BPF bandwidth BT vs W)
 * - 07. SNR & Figure of Merit (Pre-detection SNR, Coherent Post-detection SNR & recovery, FOM)
 * - 08. DSB-SC vs SSB-SC Comparison (Academic table, separate spectrum comparison, Ch.4 Slide 34 example)
 *
 * Styled to strictly match the DSB-SC / SSB-SC Signal Lab design language.
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Activity,
  AudioWaveform,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Filter,
  Gauge,
  RefreshCw,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Waves,
  Zap,
} from 'lucide-react';
import { MathView } from '../../../components/MathView';
import { useTheme, getCanvasTheme } from '../../../context/ThemeContext';
import { SsbParams, SidebandMode } from './ssbMathEngine';
import {
  SsbNoiseParams,
  DEFAULT_SSB_NOISE_PARAMS,
  CH4_SLIDE34_DEFAULTS,
  calculateNoiseMetrics,
  calculateDsbVsSsbComparison,
  simulateSsbAwgnChannel,
  buildComparisonSpectrum,
  formatSci,
  formatEngineeringPower,
} from './ssbNoiseEngine';

export interface SsbNoiseAnalysisSectionProps {
  ssbParams: SsbParams;
  onChangeSideband: (mode: SidebandMode) => void;
  isGridVisible: boolean;
}

type NoiseSectionTab = 'awgn' | 'snr' | 'comparison';

interface NoiseCanvasProps {
  heightClass: string;
  renderCanvas: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  deps: unknown[];
  ariaLabel: string;
}

const NoiseHighDpiCanvas: React.FC<NoiseCanvasProps> = ({
  heightClass,
  renderCanvas,
  deps,
  ariaLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderRef = useRef(renderCanvas);
  renderRef.current = renderCanvas;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;

    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    renderRef.current(ctx, w, h);
    ctx.restore();
  }, []);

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
    <div className={`relative w-full ${heightClass} bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden`}>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" aria-label={ariaLabel} />
    </div>
  );
};

export const SsbNoiseAnalysisSection: React.FC<SsbNoiseAnalysisSectionProps> = ({
  ssbParams,
  onChangeSideband,
  isGridVisible,
}) => {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState<NoiseSectionTab>('awgn');
  const [noiseParams, setNoiseParams] = useState<SsbNoiseParams>(DEFAULT_SSB_NOISE_PARAMS);
  const [showBpfFilteredTrace, setShowBpfFilteredTrace] = useState<boolean>(true);
  const [spectrumCompareMode, setSpectrumCompareMode] = useState<'dsbsc' | SidebandMode>('dsbsc');

  // Worked Numerical Example state (initialized exactly to Chapter 4, Slide 34)
  const [exPrMw, setExPrMw] = useState<number>(CH4_SLIDE34_DEFAULTS.prMw);
  const [exN0Exp, setExN0Exp] = useState<number>(CH4_SLIDE34_DEFAULTS.n0Exponent);
  const [exWKhz, setExWKhz] = useState<number>(CH4_SLIDE34_DEFAULTS.wKhz);

  const updateNoiseParams = useCallback((patch: Partial<SsbNoiseParams>) => {
    setNoiseParams((prev) => {
      const next = { ...prev, ...patch };
      if (next.lockRxBandwidthToW && patch.messageBandwidthKhz !== undefined) {
        next.receiverBandwidthKhz = patch.messageBandwidthKhz;
      }
      return next;
    });
  }, []);

  const metrics = useMemo(() => calculateNoiseMetrics(noiseParams), [noiseParams]);
  const awgnSim = useMemo(
    () => simulateSsbAwgnChannel(ssbParams, noiseParams),
    [ssbParams, noiseParams]
  );

  const workedComparison = useMemo(
    () => calculateDsbVsSsbComparison(exPrMw, Math.pow(10, exN0Exp), exWKhz),
    [exPrMw, exN0Exp, exWKhz]
  );

  const liveComparison = useMemo(
    () =>
      calculateDsbVsSsbComparison(
        metrics.receivedPowerW * 1e3,
        metrics.n0WPerHz,
        noiseParams.messageBandwidthKhz
      ),
    [metrics.receivedPowerW, metrics.n0WPerHz, noiseParams.messageBandwidthKhz]
  );

  const spectrumComp = useMemo(
    () =>
      buildComparisonSpectrum(
        spectrumCompareMode,
        noiseParams.messageBandwidthKhz,
        100,
        metrics.receivedPowerW * 1e3,
        metrics.n0WPerHz
      ),
    [spectrumCompareMode, noiseParams.messageBandwidthKhz, metrics.receivedPowerW, metrics.n0WPerHz]
  );

  const isUsb = ssbParams.sideband === 'usb';

  const applyNoisePreset = (preset: 'clean' | 'low' | 'medium' | 'high') => {
    if (preset === 'clean') {
      updateNoiseParams({
        txPowerMw: 1.0,
        channelAlpha: 1.0,
        noisePsdLog10: -12.0,
        messageBandwidthKhz: 5.0,
        receiverBandwidthKhz: 5.0,
      });
    } else if (preset === 'low') {
      updateNoiseParams({ noisePsdLog10: -9.0 });
    } else if (preset === 'medium') {
      updateNoiseParams({ noisePsdLog10: -7.7 });
    } else {
      updateNoiseParams({ noisePsdLog10: -6.8 });
    }
  };

  // Helper to draw a series inside a bounded lane
  const drawLaneWaveform = (
    ctx: CanvasRenderingContext2D,
    values: Float64Array,
    padL: number,
    plotW: number,
    laneTop: number,
    laneH: number,
    maxAmp: number,
    color: string,
    lineWidth = 1.6,
    dash: number[] = []
  ) => {
    const centerY = laneTop + laneH / 2;
    const yScale = (laneH / 2 - 6) / Math.max(0.1, maxAmp);
    const n = values.length;
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, laneTop, plotW, laneH);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = padL + (i / (n - 1)) * plotW;
      const y = centerY - values[i] * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  // Canvas 1 (Section 06): Three Synchronized Waveforms m(t), s(t), r(t)
  const drawAwgnThreeWaveforms = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const ct = getCanvasTheme(isDark);
    const skyColor = isDark ? '#38BDF8' : '#0284C7';
    const violetColor = isDark ? '#A78BFA' : '#7C3AED';
    const isCompact = w < 560;
    const padL = isCompact ? 78 : 132;
    const padR = 14;
    const padT = 8;
    const padB = 22;
    const gap = 8;
    const plotW = Math.max(80, w - padL - padR);
    const laneH = Math.max(58, (h - padT - padB - 2 * gap) / 3);

    const mMax = Math.max(1.8, ssbParams.messageAmp * 1.25);
    const sMax = Math.max(1.5, ssbParams.carrierAmp * ssbParams.messageAmp * 0.72);
    let rPeak = sMax;
    for (let i = 0; i < awgnSim.rReceived.length; i++) {
      const a = Math.abs(awgnSim.rReceived[i]);
      if (a > rPeak) rPeak = a;
    }
    const rMax = Math.min(sMax * 3.8, Math.max(sMax * 1.15, rPeak * 1.08));

    const lanes = [
      {
        tag: '01 m(t)',
        sub: 'Original Message',
        color: skyColor,
        values: awgnSim.mClean,
        maxAmp: mMax,
      },
      {
        tag: `02 s(t)`,
        sub: `Tx SSB (${ssbParams.sideband.toUpperCase()})`,
        color: isUsb ? ct.terracotta : skyColor,
        values: awgnSim.sTransmitted,
        maxAmp: sMax,
      },
      {
        tag: '03 r(t)',
        sub: `α=${noiseParams.channelAlpha.toFixed(2)} + w(t)`,
        color: violetColor,
        values: awgnSim.rReceived,
        maxAmp: rMax,
      },
    ];

    lanes.forEach((lane, idx) => {
      const laneTop = padT + idx * (laneH + gap);
      const centerY = laneTop + laneH / 2;

      ctx.fillStyle = ct.surface;
      ctx.fillRect(4, laneTop, w - 8, laneH);
      ctx.strokeStyle = ct.gridMajor;
      ctx.lineWidth = 1;
      ctx.strokeRect(4, laneTop, w - 8, laneH);

      if (isGridVisible) {
        ctx.strokeStyle = ct.gridMinor;
        ctx.setLineDash([2, 3]);
        for (let g = 1; g < 8; g++) {
          const x = padL + (g / 8) * plotW;
          ctx.beginPath();
          ctx.moveTo(x, laneTop);
          ctx.lineTo(x, laneTop + laneH);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // 0V center baseline
      ctx.strokeStyle = ct.gridMajor;
      ctx.beginPath();
      ctx.moveTo(padL, centerY);
      ctx.lineTo(w - padR, centerY);
      ctx.stroke();

      // Y-axis divider
      ctx.strokeStyle = ct.axisMuted;
      ctx.beginPath();
      ctx.moveTo(padL, laneTop);
      ctx.lineTo(padL, laneTop + laneH);
      ctx.stroke();

      // Left strip accent & label
      ctx.fillStyle = lane.color;
      ctx.fillRect(8, laneTop + 4, 3, Math.max(8, laneH - 8));
      ctx.textAlign = 'left';
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.fillText(lane.tag, 16, isCompact ? centerY + 3 : centerY - 4);
      if (!isCompact) {
        ctx.fillStyle = ct.inkMuted;
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText(lane.sub, 16, centerY + 9);
      }

      // Y ticks
      ctx.textAlign = 'right';
      ctx.fillStyle = ct.axisMuted;
      ctx.font = '8.5px "JetBrains Mono", monospace';
      ctx.fillText(`+${lane.maxAmp.toFixed(1)}`, padL - 4, laneTop + 10);
      ctx.fillText(`-${lane.maxAmp.toFixed(1)}`, padL - 4, laneTop + laneH - 4);

      if (idx === 2 && showBpfFilteredTrace) {
        drawLaneWaveform(
          ctx,
          awgnSim.rReceived,
          padL,
          plotW,
          laneTop,
          laneH,
          lane.maxAmp,
          isDark ? 'rgba(167,139,250,0.48)' : 'rgba(124,58,237,0.42)',
          1.15
        );
        drawLaneWaveform(
          ctx,
          awgnSim.rBandpass,
          padL,
          plotW,
          laneTop,
          laneH,
          lane.maxAmp,
          ct.emerald,
          1.55
        );
      } else {
        drawLaneWaveform(ctx, lane.values, padL, plotW, laneTop, laneH, lane.maxAmp, lane.color, 1.5);
      }
    });

    // Bottom time axis
    ctx.fillStyle = ct.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const numTicks = isCompact ? 4 : 8;
    for (let i = 0; i <= numTicks; i++) {
      const frac = i / numTicks;
      const x = padL + frac * plotW;
      const alignedX = i === 0 ? x + 12 : i === numTicks ? x - 14 : x;
      ctx.fillText(`${frac.toFixed(2)}s`, alignedX, h - 5);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = ct.inkSecondary;
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.fillText('TIMEBASE (1.0s) →', 8, h - 5);
  };

  // Canvas 2 (Section 06): RF/IF Frequency Spectrum with Desired Signal, AWGN Floor & Receiver BPF BT
  const drawAwgnSpectrum = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const ct = getCanvasTheme(isDark);
    const skyColor = isDark ? '#38BDF8' : '#0284C7';
    const violetColor = isDark ? '#A78BFA' : '#7C3AED';
    const padL = 52;
    const padR = 20;
    const padT = 30;
    const padB = 34;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(100, h - padT - padB);
    const baseY = padT + plotH;

    const maxF = awgnSim.maxFreqHz;
    const freqToX = (f: number) => padL + (f / maxF) * plotW;

    let peakMag = 0.5;
    for (let i = 0; i < awgnSim.rSpectrumMag.length; i++) {
      if (awgnSim.rSpectrumMag[i] > peakMag) peakMag = awgnSim.rSpectrumMag[i];
      if (awgnSim.sSpectrumMag[i] > peakMag) peakMag = awgnSim.sSpectrumMag[i];
    }
    const maxY = peakMag * 1.25;

    ctx.fillStyle = ct.surface;
    ctx.fillRect(0, 0, w, h);

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      [0.25, 0.5, 0.75, 1].forEach((r) => {
        const y = baseY - r * plotH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // DSB-SC 2W reference bracket (subtle gray tint to contrast W vs 2W)
    const dsbLow = Math.max(0.5, ssbParams.carrierFreq - awgnSim.simWHz);
    const dsbHigh = Math.min(maxF, ssbParams.carrierFreq + awgnSim.simWHz);
    const dsbX1 = freqToX(dsbLow);
    const dsbX2 = freqToX(dsbHigh);
    ctx.fillStyle = isDark ? 'rgba(148,163,184,0.08)' : 'rgba(100,116,139,0.08)';
    ctx.fillRect(dsbX1, padT + 14, Math.max(4, dsbX2 - dsbX1), plotH - 14);

    // Receiver Bandpass Filter Passband BT window
    const bpfX1 = freqToX(Math.max(0, awgnSim.bpfLowHz));
    const bpfX2 = freqToX(Math.min(maxF, awgnSim.bpfHighHz));
    ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(5, 150, 105, 0.13)';
    ctx.fillRect(bpfX1, padT, Math.max(6, bpfX2 - bpfX1), plotH);
    ctx.strokeStyle = ct.emerald;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(bpfX1, padT, Math.max(6, bpfX2 - bpfX1), plotH);
    ctx.setLineDash([]);

    // Label BT & 2W brackets
    ctx.fillStyle = ct.emerald;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `RX BPF: BT = ${noiseParams.receiverBandwidthKhz.toFixed(1)} kHz (${metrics.bwRatio.toFixed(2)}×W)`,
      (bpfX1 + bpfX2) / 2,
      padT - 8
    );

    // Flat white noise PSD floor line (Sw(f) = N0/2)
    const noiseFloorY = baseY - (awgnSim.noiseFloorMag[1] / maxY) * plotH;
    ctx.strokeStyle = ct.amber;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, noiseFloorY);
    ctx.lineTo(w - padR, noiseFloorY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Plot received noisy FFT bins |R(f)| across [0..maxF]
    for (let k = 1; k < awgnSim.freqs.length; k++) {
      const f = awgnSim.freqs[k];
      const x = freqToX(f);
      const rMag = awgnSim.rSpectrumMag[k];
      const sMag = awgnSim.sSpectrumMag[k];
      const rTop = baseY - (rMag / maxY) * plotH;

      // Noisy spectrum stem
      ctx.strokeStyle =
        f >= awgnSim.bpfLowHz && f <= awgnSim.bpfHighHz
          ? violetColor
          : isDark
          ? 'rgba(148,163,184,0.45)'
          : 'rgba(117,115,110,0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x, rTop);
      ctx.stroke();

      // Overlay clean desired SSB signal peak
      if (sMag > 0.02) {
        const sTop = baseY - (sMag / maxY) * plotH;
        ctx.strokeStyle = isUsb ? ct.terracotta : skyColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, sTop);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, sTop, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = isUsb ? ct.terracotta : skyColor;
        ctx.fill();
      }
    }

    // Suppressed carrier fc marker
    const fcX = freqToX(ssbParams.carrierFreq);
    ctx.strokeStyle = ct.inkMuted;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, baseY);
    ctx.lineTo(fcX, padT + 14);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(fcX, baseY, 4, 0, Math.PI * 2);
    ctx.fillStyle = ct.surface;
    ctx.fill();
    ctx.strokeStyle = ct.terracotta;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Axes
    ctx.strokeStyle = ct.axisMuted;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.stroke();

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxY.toFixed(2)}V`, padL - 6, padT + 6);
    ctx.fillText('0', padL - 6, baseY + 3);

    ctx.textAlign = 'center';
    for (let f = 0; f <= maxF; f += 10) {
      ctx.fillText(`${f}`, freqToX(f), baseY + 13);
    }
    ctx.fillStyle = ct.inkSecondary;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText(
      `Simulation Frequency f (Hz) · fc = ${ssbParams.carrierFreq} Hz Suppressed · DSB 2W Span Shaded`,
      padL + plotW / 2,
      h - 6
    );
  };

  // Canvas 3 (Section 07): Original m(t) vs Coherently Recovered m_hat(t) under AWGN
  const drawPostDetectionRecovery = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const ct = getCanvasTheme(isDark);
    const skyColor = isDark ? '#38BDF8' : '#0284C7';
    const padL = 50;
    const padR = 16;
    const padT = 24;
    const padB = 26;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(110, h - padT - padB);
    const centerY = padT + plotH / 2;

    let maxVal = Math.max(1.8, ssbParams.messageAmp * 1.25);
    for (let i = 0; i < awgnSim.mRecoveredNoisy.length; i++) {
      const a = Math.abs(awgnSim.mRecoveredNoisy[i]);
      if (a > maxVal) maxVal = a;
    }
    maxVal = Math.min(ssbParams.messageAmp * 3.5, maxVal * 1.12);

    ctx.fillStyle = ct.surface;
    ctx.fillRect(0, 0, w, h);

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      [-0.5, 0.5].forEach((frac) => {
        const y = centerY - frac * (plotH / 2);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      for (let i = 1; i < 8; i++) {
        const x = padL + (i / 8) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = ct.gridMajor;
    ctx.beginPath();
    ctx.moveTo(padL, centerY);
    ctx.lineTo(w - padR, centerY);
    ctx.stroke();

    ctx.strokeStyle = ct.axisMuted;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + plotH);
    ctx.stroke();

    // Scaled target alpha * m(t)
    const targetSeries = new Float64Array(awgnSim.sampleCount);
    for (let i = 0; i < awgnSim.sampleCount; i++) {
      targetSeries[i] = noiseParams.channelAlpha * awgnSim.mClean[i];
    }

    // Plot original clean target dashed, then noisy coherent LPF output solid emerald
    drawLaneWaveform(ctx, targetSeries, padL, plotW, padT, plotH, maxVal, skyColor, 1.8, [6, 4]);
    drawLaneWaveform(ctx, awgnSim.mRecoveredNoisy, padL, plotW, padT, plotH, maxVal, ct.emerald, 1.85);

    ctx.fillStyle = ct.ink;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `POST-LPF RECOVERY — Measured Output SNR: ${awgnSim.measuredPostSnrDb.toFixed(1)} dB · r = ${awgnSim.measuredCorrelation.toFixed(3)}`,
      padL,
      padT - 8
    );

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`+${maxVal.toFixed(1)}V`, padL - 5, padT + 10);
    ctx.fillText('0', padL - 5, centerY + 3);
    ctx.fillText(`-${maxVal.toFixed(1)}V`, padL - 5, padT + plotH - 4);

    ctx.textAlign = 'center';
    for (let i = 0; i <= 8; i++) {
      const frac = i / 8;
      const x = padL + frac * plotW;
      const ax = i === 0 ? x + 12 : i === 8 ? x - 12 : x;
      ctx.fillText(`${frac.toFixed(2)}s`, ax, h - 6);
    }
  };

  // Canvas 4 (Section 08): Interactive DSB-SC vs SSB-SC USB vs SSB-SC LSB Frequency Spectrum Comparison
  const drawComparisonSpectrum = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const ct = getCanvasTheme(isDark);
    const skyColor = isDark ? '#38BDF8' : '#0284C7';
    const padL = 52;
    const padR = 24;
    const padT = 34;
    const padB = 34;
    const plotW = Math.max(80, w - padL - padR);
    const plotH = Math.max(110, h - padT - padB);
    const baseY = padT + plotH;

    const pts = spectrumComp.points;
    const fMin = pts[0]?.freqKhz ?? 85;
    const fMax = pts[pts.length - 1]?.freqKhz ?? 115;
    const fToX = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * plotW;
    const maxAmp = Math.max(1.2, ...pts.map((p) => p.signalAmp * 1.28));

    ctx.fillStyle = ct.surface;
    ctx.fillRect(0, 0, w, h);

    if (isGridVisible) {
      ctx.strokeStyle = ct.gridMinor;
      ctx.setLineDash([3, 3]);
      [0.25, 0.5, 0.75, 1].forEach((r) => {
        const y = baseY - r * plotH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // Highlight admitted IF filter passband (2W for DSB-SC, W for USB or LSB)
    const bx1 = fToX(spectrumComp.passLowKhz);
    const bx2 = fToX(spectrumComp.passHighKhz);
    ctx.fillStyle =
      spectrumCompareMode === 'dsbsc'
        ? isDark
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(2, 132, 199, 0.10)'
        : spectrumCompareMode === 'usb'
        ? isDark
          ? 'rgba(226, 115, 74, 0.14)'
          : 'rgba(200, 90, 50, 0.10)'
        : isDark
        ? 'rgba(5, 150, 105, 0.14)'
        : 'rgba(5, 150, 105, 0.10)';
    ctx.fillRect(bx1, padT, Math.max(8, bx2 - bx1), plotH);

    // Noise floor band Sw(f) = N0/2 inside admitted passband
    const noiseH = (spectrumComp.noiseLevelNorm / maxAmp) * plotH;
    ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.25)' : 'rgba(217, 119, 6, 0.22)';
    ctx.fillRect(bx1, baseY - noiseH, Math.max(8, bx2 - bx1), noiseH);
    ctx.strokeStyle = ct.amber;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, baseY - noiseH);
    ctx.lineTo(w - padR, baseY - noiseH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Removed opposite sideband ghost bracket for USB / LSB
    if (spectrumCompareMode !== 'dsbsc') {
      const remLow = spectrumCompareMode === 'usb' ? spectrumComp.fcKhz - spectrumComp.wKhz : spectrumComp.fcKhz;
      const remHigh = spectrumCompareMode === 'usb' ? spectrumComp.fcKhz : spectrumComp.fcKhz + spectrumComp.wKhz;
      const rx1 = fToX(remLow);
      const rx2 = fToX(remHigh);
      ctx.strokeStyle = ct.red;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(rx1, padT + plotH * 0.45, Math.max(8, rx2 - rx1), plotH * 0.55);
      ctx.setLineDash([]);
      ctx.fillStyle = ct.red;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `× ${spectrumCompareMode === 'usb' ? 'LSB' : 'USB'} Removed (0 Noise Admitted)`,
        (rx1 + rx2) / 2,
        padT + plotH * 0.39
      );
    }

    // Plot active spectral envelope
    const strokeCol =
      spectrumCompareMode === 'dsbsc'
        ? skyColor
        : spectrumCompareMode === 'usb'
        ? ct.terracotta
        : ct.emerald;

    ctx.beginPath();
    ctx.moveTo(fToX(pts[0].freqKhz), baseY);
    for (let i = 0; i < pts.length; i++) {
      const x = fToX(pts[i].freqKhz);
      const y = baseY - (pts[i].signalAmp / maxAmp) * plotH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(fToX(pts[pts.length - 1].freqKhz), baseY);
    ctx.closePath();
    ctx.fillStyle =
      spectrumCompareMode === 'dsbsc'
        ? isDark
          ? 'rgba(56, 189, 248, 0.24)'
          : 'rgba(2, 132, 199, 0.18)'
        : spectrumCompareMode === 'usb'
        ? isDark
          ? 'rgba(226, 115, 74, 0.24)'
          : 'rgba(200, 90, 50, 0.18)'
        : isDark
        ? 'rgba(52, 211, 153, 0.24)'
        : 'rgba(5, 150, 105, 0.18)';
    ctx.fill();

    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = fToX(pts[i].freqKhz);
      const y = baseY - (pts[i].signalAmp / maxAmp) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Suppressed Carrier marker at fc
    const fcX = fToX(spectrumComp.fcKhz);
    ctx.strokeStyle = ct.inkMuted;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, baseY);
    ctx.lineTo(fcX, padT + 14);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(fcX, baseY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = ct.surface;
    ctx.fill();
    ctx.strokeStyle = ct.terracotta;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = ct.terracotta;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('fc (Suppressed · 0V)', fcX, padT + 10);

    // Bandwidth bracket label
    const bwLabel =
      spectrumCompareMode === 'dsbsc'
        ? `DSB-SC RF Bandwidth = 2W = ${(2 * spectrumComp.wKhz).toFixed(1)} kHz (2N₀W Noise)`
        : `SSB-SC ${spectrumCompareMode.toUpperCase()} RF Bandwidth = W = ${spectrumComp.wKhz.toFixed(1)} kHz (N₀W Noise)`;
    ctx.fillStyle = strokeCol;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(bwLabel, (bx1 + bx2) / 2, padT - 10);

    // Axes
    ctx.strokeStyle = ct.axisMuted;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.stroke();

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const marks = [
      { f: spectrumComp.fcKhz - spectrumComp.wKhz, label: 'fc−W' },
      { f: spectrumComp.fcKhz, label: 'fc' },
      { f: spectrumComp.fcKhz + spectrumComp.wKhz, label: 'fc+W' },
    ];
    marks.forEach((m) => {
      const mx = fToX(m.f);
      ctx.fillText(m.label, mx, baseY + 13);
    });
    ctx.fillStyle = ct.inkSecondary;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    ctx.fillText('Normalized RF Spectrum (kHz offset around fc) · Amber = Admitted AWGN Floor (Sw = N₀/2)', padL + plotW / 2, h - 6);
  };

  // Reusable Sidebar Controls Deck for Noise Performance Lab (Part 9)
  const renderNoiseControlsDeck = () => (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
          <span className="text-xs font-mono uppercase tracking-wider text-[#1A1917] font-bold flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>AWGN &amp; Link Controls</span>
          </span>
          <button
            type="button"
            onClick={() => setNoiseParams(DEFAULT_SSB_NOISE_PARAMS)}
            className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {/* Sideband Mode Sync (USB / LSB) */}
        <div>
          <label className="block text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1">
            Sideband Mode (Synced with Stage 03)
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(['usb', 'lsb'] as SidebandMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeSideband(mode)}
                className={`py-1.5 px-2 rounded border text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                  ssbParams.sideband === mode
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {mode === 'usb' ? 'USB (fc + W)' : 'LSB (fc − W)'}
              </button>
            ))}
          </div>
        </div>

        {/* Noise Level Presets */}
        <div className="pt-2 border-t border-[#E6E4DD]">
          <div className="flex items-center justify-between mb-1">
            <label className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold">
              Noise Regime Presets
            </label>
            <button
              type="button"
              onClick={() => updateNoiseParams({ noiseSeed: noiseParams.noiseSeed + 1 })}
              className="text-[10px] font-mono text-[#0284C7] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>New Sample</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => applyNoisePreset('low')}
              className={`px-2 py-1.5 rounded border text-[10.5px] font-mono font-semibold text-left cursor-pointer transition-colors ${
                metrics.noiseRegime === 'low'
                  ? 'bg-[#ECFDF5] border-[#059669] text-[#059669]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Low (~23 dB)
            </button>
            <button
              type="button"
              onClick={() => applyNoisePreset('medium')}
              className={`px-2 py-1.5 rounded border text-[10.5px] font-mono font-semibold text-left cursor-pointer transition-colors ${
                metrics.noiseRegime === 'medium'
                  ? 'bg-[#FFFBEB] border-[#D97706] text-[#D97706]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Medium (~10 dB)
            </button>
            <button
              type="button"
              onClick={() => applyNoisePreset('high')}
              className={`px-2 py-1.5 rounded border text-[10.5px] font-mono font-semibold text-left cursor-pointer transition-colors ${
                metrics.noiseRegime === 'high'
                  ? 'bg-[#FEF2F2] border-[#DC2626] text-[#DC2626]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              High (~1 dB)
            </button>
            <button
              type="button"
              onClick={() => applyNoisePreset('clean')}
              className={`px-2 py-1.5 rounded border text-[10.5px] font-mono font-semibold text-left cursor-pointer transition-colors ${
                metrics.noiseRegime === 'clean'
                  ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              Ch.4 (53.01 dB)
            </button>
          </div>
        </div>

        {/* Slider 1: Noise Level N0 */}
        <div className="pt-2 border-t border-[#E6E4DD]">
          <div className="flex items-center justify-between text-[11px] mb-0.5">
            <label htmlFor="ssb-noise-n0" className="text-[#585651] font-medium">
              Noise PSD (N₀)
            </label>
            <span className="font-mono font-bold text-[#7C3AED] tabular-nums">
              {formatSci(metrics.n0WPerHz, 2)} W/Hz
            </span>
          </div>
          <input
            id="ssb-noise-n0"
            type="range"
            min="-12.5"
            max="-6.5"
            step="0.05"
            value={noiseParams.noisePsdLog10}
            onChange={(e) => updateNoiseParams({ noisePsdLog10: parseFloat(e.target.value) })}
            className="w-full accent-[#7C3AED] cursor-pointer"
          />
          <div className="flex justify-between text-[9.5px] font-mono text-[#8A8882]">
            <span>Ultra Clean (10⁻¹²·⁵)</span>
            <span>Heavy Noise (10⁻⁶·⁵)</span>
          </div>
        </div>

        {/* Slider 2: Channel Attenuation alpha */}
        <div>
          <div className="flex items-center justify-between text-[11px] mb-0.5">
            <label htmlFor="ssb-noise-alpha" className="text-[#585651] font-medium">
              Channel Attenuation (α)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              α = {noiseParams.channelAlpha.toFixed(2)}
            </span>
          </div>
          <input
            id="ssb-noise-alpha"
            type="range"
            min="0.20"
            max="1.00"
            step="0.05"
            value={noiseParams.channelAlpha}
            onChange={(e) => updateNoiseParams({ channelAlpha: parseFloat(e.target.value) })}
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        {/* Slider 3: Nominal Signal Power -> Received Power PR */}
        <div>
          <div className="flex items-center justify-between text-[11px] mb-0.5">
            <label htmlFor="ssb-noise-pr" className="text-[#585651] font-medium">
              Tx Power (P_R = α²P_tx)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {(metrics.receivedPowerW * 1e3).toFixed(2)} mW
            </span>
          </div>
          <input
            id="ssb-noise-pr"
            type="range"
            min="0.1"
            max="10.0"
            step="0.1"
            value={noiseParams.txPowerMw}
            onChange={(e) => updateNoiseParams({ txPowerMw: parseFloat(e.target.value) })}
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        {/* Slider 4: Message Bandwidth W */}
        <div>
          <div className="flex items-center justify-between text-[11px] mb-0.5">
            <label htmlFor="ssb-noise-w" className="text-[#585651] font-medium">
              Message Bandwidth (W)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {noiseParams.messageBandwidthKhz.toFixed(1)} kHz
            </span>
          </div>
          <input
            id="ssb-noise-w"
            type="range"
            min="1.0"
            max="10.0"
            step="0.5"
            value={noiseParams.messageBandwidthKhz}
            onChange={(e) => updateNoiseParams({ messageBandwidthKhz: parseFloat(e.target.value) })}
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>

        {/* Slider 5: Receiver Bandpass Filter Bandwidth BT */}
        <div className="pt-2 border-t border-[#E6E4DD] space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="ssb-noise-bt" className="text-[#585651] font-medium">
              Receiver BPF (B_T)
            </label>
            <span className="font-mono font-bold text-[#059669] tabular-nums">
              {noiseParams.receiverBandwidthKhz.toFixed(1)} kHz ({metrics.bwRatio.toFixed(2)}W)
            </span>
          </div>
          <input
            id="ssb-noise-bt"
            type="range"
            min={0.5}
            max={Math.max(12, noiseParams.messageBandwidthKhz * 2.5)}
            step="0.5"
            value={noiseParams.receiverBandwidthKhz}
            onChange={(e) =>
              updateNoiseParams({
                receiverBandwidthKhz: parseFloat(e.target.value),
                lockRxBandwidthToW: false,
              })
            }
            className="w-full accent-[#059669] cursor-pointer"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateNoiseParams({
                  receiverBandwidthKhz: noiseParams.messageBandwidthKhz,
                  lockRxBandwidthToW: true,
                })
              }
              className={`py-1 px-2 rounded border text-[10px] font-mono font-semibold cursor-pointer ${
                Math.abs(noiseParams.receiverBandwidthKhz - noiseParams.messageBandwidthKhz) < 0.05
                  ? 'bg-[#ECFDF5] border-[#059669] text-[#059669]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
              }`}
            >
              Match SSB (B_T = W)
            </button>
            <button
              type="button"
              onClick={() =>
                updateNoiseParams({
                  receiverBandwidthKhz: Math.min(25, noiseParams.messageBandwidthKhz * 2),
                  lockRxBandwidthToW: false,
                })
              }
              className={`py-1 px-2 rounded border text-[10px] font-mono font-semibold cursor-pointer ${
                Math.abs(noiseParams.receiverBandwidthKhz - 2 * noiseParams.messageBandwidthKhz) < 0.05
                  ? 'bg-[#F0F9FF] border-[#0284C7] text-[#0284C7]'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
              }`}
            >
              DSB Width (2W)
            </button>
          </div>
        </div>
      </div>

      {/* Live Noise Telemetry HUD */}
      <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-3 shadow-xs">
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] mb-2 font-semibold flex items-center gap-1.5">
          <Zap className="w-3 h-3 text-[#C85A32]" />
          <span>Noise &amp; SNR Telemetry</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">ADMITTED NOISE P_n</div>
            <div className="font-bold text-[#7C3AED]">{formatEngineeringPower(metrics.ifNoisePowerW)}</div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">PRE-DET SNR</div>
            <div className="font-bold text-[#0284C7]">{metrics.snrPreDb.toFixed(2)} dB</div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">POST-DET SNR</div>
            <div className="font-bold text-[#059669]">{metrics.snrPostDb.toFixed(2)} dB</div>
          </div>
          <div className="p-2 bg-white rounded border border-[#E6E4DD]">
            <div className="text-[9px] text-[#8A8882]">FIGURE OF MERIT</div>
            <div className="font-bold text-[#C85A32]">
              {metrics.fomEffective.toFixed(2)} ({metrics.fomEffectiveDb.toFixed(2)} dB)
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <section
      aria-labelledby="ssb-noise-analysis-heading"
      className="mt-10 pt-8 border-t border-[#E6E4DD] space-y-5"
    >
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] px-2 py-0.5 rounded border border-[#C85A32]/25">
              SECTIONS 06 – 08
            </span>
            <span className="text-xs text-[#75736E] font-mono">
              Receiver Noise, SNR &amp; DSB-SC Benchmark Extension
            </span>
          </div>
          <h2
            id="ssb-noise-analysis-heading"
            className="text-lg sm:text-xl font-bold tracking-tight text-[#1A1917]"
          >
            SSB-SC NOISE PERFORMANCE &amp; ANALYSIS
          </h2>
          <p className="text-xs sm:text-sm text-[#585651] max-w-3xl">
            Explore how Additive White Gaussian Noise (AWGN), receiver bandpass filtering, and coherent detection
            govern pre-detection SNR, post-detection SNR, Figure of Merit, and bandwidth efficiency relative to DSB-SC.
          </p>
        </div>

        {/* Live Sideband & Regime Pill Summary */}
        <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
          <span className="px-2.5 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] text-[#1A1917] font-semibold">
            Mode: <strong className="text-[#C85A32]">{ssbParams.sideband.toUpperCase()}</strong>
          </span>
          <span
            className={`px-2.5 py-1 rounded border font-semibold ${
              metrics.noiseRegime === 'high'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                : metrics.noiseRegime === 'medium'
                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#D97706]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669]'
            }`}
          >
            {metrics.noiseRegime === 'clean'
              ? 'Clean Channel'
              : metrics.noiseRegime === 'low'
              ? 'Low Noise'
              : metrics.noiseRegime === 'medium'
              ? 'Medium Noise'
              : 'High Noise'}
          </span>
        </div>
      </div>

      {/* Interactive Panel Navigation Tabs (06, 07, 08) */}
      <div
        role="tablist"
        aria-label="SSB-SC Noise Performance Learning Panels"
        className="bg-white rounded-lg border border-[#E6E4DD] p-2 shadow-xs flex flex-wrap items-center gap-1.5 font-mono text-[11px]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'awgn'}
          onClick={() => setActiveTab('awgn')}
          className={`px-3 py-1.5 rounded border transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'awgn'
              ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
              : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
          }`}
        >
          <Waves className="w-3.5 h-3.5" />
          <span>06. AWGN Channel &amp; Noise Effects</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'snr'}
          onClick={() => setActiveTab('snr')}
          className={`px-3 py-1.5 rounded border transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'snr'
              ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
              : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
          }`}
        >
          <Gauge className="w-3.5 h-3.5" />
          <span>07. SNR &amp; Figure of Merit</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'comparison'}
          onClick={() => setActiveTab('comparison')}
          className={`px-3 py-1.5 rounded border transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'comparison'
              ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
              : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>08. DSB-SC vs SSB-SC Comparison</span>
        </button>
      </div>

      {/* =====================================================================
       * PANEL 06: AWGN CHANNEL & NOISE EFFECTS + RECEIVER FILTERING
       * ===================================================================*/}
      {activeTab === 'awgn' && (
        <div className="space-y-5">
          {/* Concept Foundation Cards: Additive, White, Gaussian + Channel Model */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-1.5">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold text-[#C85A32]">
                Additive
              </div>
              <p className="text-xs text-[#484642] leading-relaxed">
                Channel thermal noise adds linearly to the attenuated transmitted SSB-SC signal:{' '}
                <code className="font-mono font-semibold text-[#1A1917]">r(t) = αs(t) + w(t)</code>.
              </p>
            </div>

            <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-1.5">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold text-[#0284C7]">
                White (Flat PSD)
              </div>
              <p className="text-xs text-[#484642] leading-relaxed">
                Noise power spectral density is constant across all frequencies of interest:{' '}
                <code className="font-mono font-semibold text-[#1A1917]">S_w(f) = N₀ / 2</code>.
              </p>
            </div>

            <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-1.5">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold text-[#059669]">
                Gaussian Distribution
              </div>
              <p className="text-xs text-[#484642] leading-relaxed">
                Instantaneous noise amplitude follows a zero-mean Gaussian PDF with{' '}
                <code className="font-mono font-semibold text-[#1A1917]">E[w(t)] = 0</code> (measured{' '}
                <code className="font-mono text-[#1A1917]">{awgnSim.measuredNoiseMean.toFixed(4)}V</code>).
              </p>
            </div>

            <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-1.5">
              <div className="text-[10.5px] font-mono uppercase tracking-wider font-bold text-[#75736E]">
                Channel Model
              </div>
              <div className="text-xs text-[#1A1917] overflow-x-auto">
                <MathView math="r(t) = \alpha s(t) + w(t),\quad S_w(f)=\frac{N_0}{2}" displayMode={false} />
              </div>
              <div className="text-[10.5px] font-mono text-[#75736E] tabular-nums">
                σ_w = {awgnSim.measuredNoiseStd.toFixed(3)} V · α = {noiseParams.channelAlpha.toFixed(2)}
              </div>
            </div>
          </div>

          {/* 8 / 4 Interactive Simulation & Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 space-y-4">
              {/* Synchronized 3-Waveform Canvas */}
              <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
                  <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-[#1A1917] uppercase tracking-wide">
                    <Activity className="w-3.5 h-3.5 text-[#C85A32]" />
                    <span>Synchronized AWGN Channel Waveforms: m(t), s(t), r(t)</span>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] font-mono text-[#059669] font-semibold cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showBpfFilteredTrace}
                      onChange={(e) => setShowBpfFilteredTrace(e.target.checked)}
                      className="accent-[#059669] rounded"
                    />
                    <span>Overlay BPF Output r_BP(t)</span>
                  </label>
                </div>

                <NoiseHighDpiCanvas
                  heightClass="h-[340px] sm:h-[380px]"
                  renderCanvas={drawAwgnThreeWaveforms}
                  deps={[awgnSim, ssbParams, noiseParams, showBpfFilteredTrace, isGridVisible, isDark]}
                  ariaLabel="Synchronized message, transmitted SSB-SC, and received AWGN noisy waveforms"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[#0284C7] font-semibold">— 01 m(t)</span>
                    <span className={`${isUsb ? 'text-[#C85A32]' : 'text-[#0284C7]'} font-semibold`}>
                      — 02 s(t) ({ssbParams.sideband.toUpperCase()})
                    </span>
                    <span className="text-[#7C3AED] font-semibold">— 03 r(t) = αs(t)+w(t)</span>
                    {showBpfFilteredTrace && (
                      <span className="text-[#059669] font-semibold">— Filtered r_BP(t)</span>
                    )}
                  </div>
                  <span className="tabular-nums">
                    Measured IF SNR: <strong className="text-[#1A1917]">{awgnSim.measuredPreSnrDb.toFixed(1)} dB</strong>
                  </span>
                </div>
              </div>

              {/* Frequency Spectrum + Receiver BPF Card */}
              <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 sm:p-4 shadow-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
                  <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-[#1A1917] uppercase tracking-wide">
                    <BarChart3 className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Received Spectrum |R(f)|, AWGN Floor &amp; Receiver Bandpass Filter</span>
                  </div>
                  <span className="text-[11px] font-mono text-[#059669] font-semibold tabular-nums">
                    P_n = N₀B_T = {formatEngineeringPower(metrics.ifNoisePowerW)}
                  </span>
                </div>

                <NoiseHighDpiCanvas
                  heightClass="h-[250px] sm:h-[280px]"
                  renderCanvas={drawAwgnSpectrum}
                  deps={[awgnSim, ssbParams, noiseParams, metrics, isGridVisible, isDark]}
                  ariaLabel="Received SSB-SC plus AWGN frequency spectrum and receiver bandpass filter passband"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`${isUsb ? 'text-[#C85A32]' : 'text-[#0284C7]'} font-semibold`}>
                      ● Desired SSB Signal
                    </span>
                    <span className="text-[#7C3AED]">● Received + Noise |R(f)|</span>
                    <span className="text-[#D97706]">- - White PSD N₀/2</span>
                    <span className="text-[#059669] font-semibold">□ RX BPF (B_T = {noiseParams.receiverBandwidthKhz.toFixed(1)} kHz)</span>
                  </div>
                  <span className="tabular-nums">
                    SSB BW = <strong className="text-[#1A1917]">W ({noiseParams.messageBandwidthKhz.toFixed(1)} kHz)</strong> vs DSB <strong className="text-[#0284C7]">2W ({(2 * noiseParams.messageBandwidthKhz).toFixed(1)} kHz)</strong>
                  </span>
                </div>
              </div>

              {/* Part 5: Receiver Filtering & Bandwidth Educational Breakdown */}
              <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
                  <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#1A1917] flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Receiver Bandpass Filtering &amp; Bandwidth Advantage (SSB = W vs DSB = 2W)</span>
                  </span>
                  <span className="text-[11px] font-mono text-[#C85A32] font-semibold">
                    {metrics.bwRatio < 0.98
                      ? 'Warning: B_T < W clips signal!'
                      : metrics.bwRatio <= 1.05
                      ? 'Optimal Matched SSB Filter (B_T = W)'
                      : `Wide Filter (${metrics.bwRatio.toFixed(2)}×W) admits extra noise`}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white rounded border border-[#E6E4DD] p-3 space-y-1">
                    <div className="font-mono text-[10px] uppercase text-[#75736E] font-bold">
                      Admitted IF Noise Power
                    </div>
                    <MathView math="P_n = N_0 B_T" displayMode={false} />
                    <div className="font-mono font-bold text-[#7C3AED] pt-1 tabular-nums">
                      = {formatEngineeringPower(metrics.ifNoisePowerW)}
                    </div>
                  </div>

                  <div className="bg-white rounded border border-[#E6E4DD] p-3 space-y-1">
                    <div className="font-mono text-[10px] uppercase text-[#75736E] font-bold">
                      SSB-SC vs DSB-SC Bandwidth
                    </div>
                    <div className="font-mono text-[11px] text-[#1A1917]">
                      SSB-SC: <strong className="text-[#059669]">B_T = W = {noiseParams.messageBandwidthKhz.toFixed(1)} kHz</strong>
                    </div>
                    <div className="font-mono text-[11px] text-[#585651]">
                      DSB-SC: <strong className="text-[#0284C7]">B_T = 2W = {(2 * noiseParams.messageBandwidthKhz).toFixed(1)} kHz</strong>
                    </div>
                  </div>

                  <div className="bg-white rounded border border-[#E6E4DD] p-3 space-y-1">
                    <div className="font-mono text-[10px] uppercase text-[#75736E] font-bold">
                      Pre-Detection SNR Impact
                    </div>
                    <MathView math="\text{SNR}_{\text{pre}} = \frac{P_R}{N_0 B_T}" displayMode={false} />
                    <div className="font-mono font-bold text-[#0284C7] pt-1 tabular-nums">
                      = {metrics.snrPreDb.toFixed(2)} dB ({formatSci(metrics.snrPreLinear, 2)})
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#484642] leading-relaxed">
                  Because SSB-SC transmits only a single sideband (<strong className="text-[#1A1917]">USB</strong> or{' '}
                  <strong className="text-[#1A1917]">LSB</strong>), its RF bandwidth is strictly{' '}
                  <code className="font-mono text-[#1A1917]">B_T = W</code> rather than{' '}
                  <code className="font-mono text-[#1A1917]">2W</code>. Narrowing the receiver bandpass filter to{' '}
                  <code className="font-mono text-[#1A1917]">W</code> rejects out-of-band white noise in the empty sideband,
                  halving admitted IF noise power (<code className="font-mono text-[#1A1917]">N₀W</code> vs{' '}
                  <code className="font-mono text-[#1A1917]">2N₀W</code>) and raising pre-detection SNR.
                </p>
              </div>
            </div>

            <div className="lg:col-span-4 lg:sticky lg:top-4">{renderNoiseControlsDeck()}</div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * PANEL 07: PRE-DETECTION SNR, POST-DETECTION SNR & FIGURE OF MERIT
       * ===================================================================*/}
      {activeTab === 'snr' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-5">
            {/* A. Pre-Detection SNR & C. Figure of Merit Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* A. Pre-Detection SNR */}
              <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
                  <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#0284C7]">
                    A. Pre-Detection SNR
                  </span>
                  <span className="text-[10.5px] font-mono bg-white border border-[#E6E4DD] px-2 py-0.5 rounded text-[#585651]">
                    RF / IF Input
                  </span>
                </div>
                <p className="text-xs text-[#484642] leading-relaxed">
                  Measures signal-to-noise ratio at the receiver IF filter output immediately before coherent
                  multiplication. For matched SSB-SC (<code className="font-mono text-[#1A1917]">B_T = W</code>):
                </p>
                <div className="p-2.5 bg-white rounded border border-[#E6E4DD] overflow-x-auto text-xs">
                  <MathView
                    math="\text{SNR}_{\text{pre}} = \frac{P_R}{P_n} = \frac{P_R}{N_0 W}, \qquad \text{SNR}_{\text{dB}} = 10\log_{10}(\text{SNR})"
                    displayMode={true}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                  <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
                    <div className="text-[9.5px] text-[#75736E]">LINEAR SCALE</div>
                    <div className="font-bold text-[#1A1917] text-sm">
                      {formatSci(metrics.snrPreLinear, 3)}
                    </div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-[#E6E4DD]">
                    <div className="text-[9.5px] text-[#75736E]">DECIBEL SCALE</div>
                    <div className="font-bold text-[#0284C7] text-sm">
                      {metrics.snrPreDb.toFixed(2)} dB
                    </div>
                  </div>
                </div>
                {Math.abs(metrics.bwRatio - 1) > 0.05 && (
                  <div className="text-[10.5px] font-mono text-[#75736E]">
                    With matched B_T = W: <strong className="text-[#1A1917]">{metrics.snrPreMatchedSsbDb.toFixed(2)} dB</strong>
                  </div>
                )}
              </div>

              {/* C. Figure of Merit (FOM) */}
              <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
                  <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#C85A32]">
                    C. Figure of Merit (FOM)
                  </span>
                  <span className="text-[10.5px] font-mono bg-[#FBF4F0] border border-[#C85A32]/30 px-2 py-0.5 rounded text-[#C85A32] font-bold">
                    F_SSB = 1 (0 dB)
                  </span>
                </div>
                <div className="p-2.5 bg-white rounded border border-[#E6E4DD] overflow-x-auto text-xs">
                  <MathView
                    math="F = \frac{\text{SNR}_{\text{post}}}{\text{SNR}_{\text{ref}}}, \quad F_{\text{SSB}} = 1 \;\Rightarrow\; F_{\text{SSB,dB}} = 10\log_{10}(1) = 0\text{ dB}"
                    displayMode={true}
                  />
                </div>
                <div className="p-2.5 bg-white rounded border border-[#E6E4DD] text-xs text-[#484642] leading-relaxed">
                  &ldquo;SSB-SC achieves an ideal Figure of Merit of 1, meaning its output SNR equals the common
                  baseband reference SNR.&rdquo;
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                  <div className="p-2 bg-white rounded border border-[#E6E4DD]">
                    <div className="text-[9.5px] text-[#75736E]">IDEAL F_SSB</div>
                    <div className="font-bold text-[#C85A32]">
                      {metrics.fomIdeal.toFixed(2)} ({metrics.fomIdealDb.toFixed(2)} dB)
                    </div>
                  </div>
                  <div className="p-2 bg-white rounded border border-[#E6E4DD]">
                    <div className="text-[9.5px] text-[#75736E]">LIVE F (WITH B_T)</div>
                    <div className="font-bold text-[#1A1917]">
                      {metrics.fomEffective.toFixed(2)} ({metrics.fomEffectiveDb.toFixed(2)} dB)
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* B. Post-Detection SNR & Coherent Recovery Canvas */}
            <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
                <span className="text-xs font-mono uppercase tracking-wider font-bold text-[#059669] flex items-center gap-1.5">
                  <AudioWaveform className="w-3.5 h-3.5" />
                  <span>B. Post-Detection SNR &amp; Coherent Message Recovery</span>
                </span>
                <span className="text-[11px] font-mono text-[#059669] font-bold tabular-nums">
                  SNR_post = {metrics.snrPostDb.toFixed(2)} dB ({formatSci(metrics.snrPostLinear, 3)})
                </span>
              </div>

              {/* 4-Step Coherent Detection Pipeline + Hilbert SSB Equation */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#FAF9F6] rounded border border-[#E6E4DD] p-3 space-y-1.5">
                  <div className="font-mono text-[10.5px] font-bold uppercase text-[#585651]">
                    Coherent Detection Pipeline
                  </div>
                  <ol className="space-y-1 text-[#484642] list-decimal list-inside">
                    <li>Receive noisy SSB-SC signal <code className="font-mono text-[#1A1917]">r(t)</code> via IF BPF.</li>
                    <li>Multiply by synchronized local oscillator <code className="font-mono text-[#1A1917]">2cos(2πf_c t)</code>.</li>
                    <li>Apply baseband Low-Pass Filter with bandwidth <code className="font-mono text-[#1A1917]">W</code>.</li>
                    <li>Recover original message <code className="font-mono text-[#1A1917]">y_s(t) = (A_c/2)m(t)</code>.</li>
                  </ol>
                </div>

                <div className="bg-[#FAF9F6] rounded border border-[#E6E4DD] p-3 space-y-2">
                  <div className="font-mono text-[10.5px] font-bold uppercase text-[#585651]">
                    Signal &amp; Post-Detection Power Equations
                  </div>
                  <div className="overflow-x-auto bg-white p-2 rounded border border-[#E6E4DD]">
                    <MathView
                      math="s(t)=\frac{A_c}{2}\!\left[m(t)\cos(2\pi f_c t)\mp\widehat{m}(t)\sin(2\pi f_c t)\right]"
                      displayMode={false}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] tabular-nums">
                    <div className="bg-white p-1.5 rounded border border-[#E6E4DD]">
                      <div className="text-[9px] text-[#8A8882]">P_s,out = A_c²P_m/4</div>
                      <div className="font-bold text-[#1A1917]">
                        {formatEngineeringPower(metrics.outputSignalPowerW)}
                      </div>
                    </div>
                    <div className="bg-white p-1.5 rounded border border-[#E6E4DD]">
                      <div className="text-[9px] text-[#8A8882]">P_n,out = N₀W</div>
                      <div className="font-bold text-[#7C3AED]">
                        {formatEngineeringPower(metrics.outputNoisePowerW)}
                      </div>
                    </div>
                    <div className="bg-white p-1.5 rounded border border-[#E6E4DD]">
                      <div className="text-[9px] text-[#8A8882]">SNR_post = P_R/(N₀W)</div>
                      <div className="font-bold text-[#059669]">{metrics.snrPostDb.toFixed(2)} dB</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Synchronized Original vs Recovered Noisy Message Canvas */}
              <NoiseHighDpiCanvas
                heightClass="h-[250px] sm:h-[280px]"
                renderCanvas={drawPostDetectionRecovery}
                deps={[awgnSim, ssbParams, noiseParams, isGridVisible, isDark]}
                ariaLabel="Original message versus noisy coherently recovered SSB-SC message waveform"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E]">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="text-[#0284C7] font-semibold">- - Reference α·m(t)</span>
                  <span className="text-[#059669] font-semibold">— Coherent LPF Recovered m̂(t)</span>
                </div>
                <div className="tabular-nums">
                  Waveform RMSE: <strong className="text-[#1A1917]">{awgnSim.measuredPostRmse.toFixed(3)} V</strong> ·
                  Correlation: <strong className="text-[#059669]">{awgnSim.measuredCorrelation.toFixed(3)}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 lg:sticky lg:top-4">{renderNoiseControlsDeck()}</div>
        </div>
      )}

      {/* =====================================================================
       * PANEL 08: DSB-SC VS SSB-SC COMPARISON & CH. 4 SLIDE 34 WORKED EXAMPLE
       * ===================================================================*/}
      {activeTab === 'comparison' && (
        <div className="space-y-5">
          {/* 1. Academic Reference Comparison Table + Live Evaluated Values */}
          <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
              <div className="text-xs font-mono uppercase tracking-wider font-bold text-[#1A1917] flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Academic Performance Comparison: DSB-SC vs. SSB-SC</span>
              </div>
              <span className="text-[11px] font-mono text-[#059669] font-semibold">
                +3.01 dB Pre-Detection SNR Advantage · Equal Output SNR
              </span>
            </div>

            <div className="overflow-x-auto rounded border border-[#E6E4DD]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF9F6] border-b border-[#E6E4DD] font-mono text-[11px] uppercase text-[#585651]">
                    <th className="py-2.5 px-3">Parameter</th>
                    <th className="py-2.5 px-3">DSB-SC (Formula)</th>
                    <th className="py-2.5 px-3">SSB-SC (Formula)</th>
                    <th className="py-2.5 px-3">Live DSB-SC ({noiseParams.messageBandwidthKhz.toFixed(1)} kHz)</th>
                    <th className="py-2.5 px-3">Live SSB-SC ({noiseParams.messageBandwidthKhz.toFixed(1)} kHz)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E4DD] font-mono tabular-nums">
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">RF bandwidth</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">2W</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">W</td>
                    <td className="py-2 px-3 text-[#585651]">{liveComparison.dsb.rfBandwidthKhz.toFixed(1)} kHz</td>
                    <td className="py-2 px-3 text-[#059669] font-bold">{liveComparison.ssb.rfBandwidthKhz.toFixed(1)} kHz</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">IF noise power</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">2N₀W</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">N₀W</td>
                    <td className="py-2 px-3 text-[#585651]">{formatEngineeringPower(liveComparison.dsb.ifNoisePowerW)}</td>
                    <td className="py-2 px-3 text-[#059669] font-bold">{formatEngineeringPower(liveComparison.ssb.ifNoisePowerW)}</td>
                  </tr>
                  <tr className="bg-[#FAF9F6]/70">
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Pre-detection SNR</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">P_R / (2N₀W)</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">P_R / (N₀W)</td>
                    <td className="py-2 px-3 text-[#585651]">{liveComparison.dsb.preSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 text-[#059669] font-bold">{liveComparison.ssb.preSnrDb.toFixed(2)} dB (+3.01 dB)</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Output signal power</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">2P_R</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">P_R</td>
                    <td className="py-2 px-3 text-[#585651]">{liveComparison.dsb.outSignalPowerMw.toFixed(2)} mW</td>
                    <td className="py-2 px-3 text-[#1A1917] font-bold">{liveComparison.ssb.outSignalPowerMw.toFixed(2)} mW</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Output noise power</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">2N₀W</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">N₀W</td>
                    <td className="py-2 px-3 text-[#585651]">{formatEngineeringPower(liveComparison.dsb.outNoisePowerW)}</td>
                    <td className="py-2 px-3 text-[#059669] font-bold">{formatEngineeringPower(liveComparison.ssb.outNoisePowerW)}</td>
                  </tr>
                  <tr className="bg-[#FBF4F0]/50">
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Post-detection SNR</td>
                    <td className="py-2 px-3 text-[#0284C7] font-bold">P_R / (N₀W)</td>
                    <td className="py-2 px-3 text-[#C85A32] font-bold">P_R / (N₀W)</td>
                    <td className="py-2 px-3 font-bold text-[#1A1917]">{liveComparison.dsb.postSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 font-bold text-[#1A1917]">{liveComparison.ssb.postSnrDb.toFixed(2)} dB</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Figure of Merit</td>
                    <td className="py-2 px-3 font-bold text-[#0284C7]">1</td>
                    <td className="py-2 px-3 font-bold text-[#C85A32]">1</td>
                    <td className="py-2 px-3 font-bold text-[#1A1917]">1 (0.00 dB)</td>
                    <td className="py-2 px-3 font-bold text-[#1A1917]">1 (0.00 dB)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 5 Highlighted Key Findings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              {[
                '1. SSB-SC requires half the RF bandwidth of DSB-SC (W vs 2W).',
                '2. SSB-SC admits half the IF noise power for the same N₀ and W.',
                '3. SSB-SC has a 3.01 dB higher pre-detection SNR for equal P_R.',
                '4. Both systems achieve the same ideal post-detection SNR P_R/(N₀W).',
                '5. Both systems have an ideal Figure of Merit of 1 (0 dB).',
              ].map((finding, idx) => (
                <div
                  key={idx}
                  className="bg-[#FAF9F6] rounded border border-[#E6E4DD] p-2.5 text-[#484642] leading-snug flex items-start gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                  <span>{finding}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Separate Interactive Frequency Spectrum Comparison (DSB-SC vs USB vs LSB) */}
          <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
              <div>
                <div className="text-xs font-mono uppercase tracking-wider font-bold text-[#1A1917] flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>Interactive Frequency Spectrum Comparison (Standalone Reference)</span>
                </div>
                <p className="text-[11px] text-[#75736E]">
                  Switch schemes to inspect sideband occupancy, suppressed carrier (f_c = 0V), and admitted IF noise width.
                </p>
              </div>

              <div
                className="inline-flex items-center bg-[#F6F4EE] border border-[#E6E4DD] rounded-md p-1 gap-1 font-mono text-[11px]"
                role="group"
                aria-label="Spectrum comparison scheme selector"
              >
                <button
                  type="button"
                  onClick={() => setSpectrumCompareMode('dsbsc')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    spectrumCompareMode === 'dsbsc'
                      ? 'bg-[#1A1917] text-white font-bold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  DSB-SC (USB + LSB)
                </button>
                <button
                  type="button"
                  onClick={() => setSpectrumCompareMode('usb')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    spectrumCompareMode === 'usb'
                      ? 'bg-[#1A1917] text-white font-bold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  SSB-SC USB
                </button>
                <button
                  type="button"
                  onClick={() => setSpectrumCompareMode('lsb')}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    spectrumCompareMode === 'lsb'
                      ? 'bg-[#1A1917] text-white font-bold'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  SSB-SC LSB
                </button>
              </div>
            </div>

            <NoiseHighDpiCanvas
              heightClass="h-[240px] sm:h-[270px]"
              renderCanvas={drawComparisonSpectrum}
              deps={[spectrumComp, spectrumCompareMode, isGridVisible, isDark]}
              ariaLabel="DSB-SC versus SSB-SC USB and LSB frequency spectrum comparison"
            />
          </div>

          {/* 3. Chapter 4, Slide 34 Worked Numerical Example (Interactive) */}
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD]">
              <div>
                <div className="text-xs font-mono uppercase tracking-wider font-bold text-[#C85A32] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Worked Numerical Example (Chapter 4, Slide 34)</span>
                </div>
                <p className="text-xs text-[#585651] mt-0.5">
                  Modify the input parameters below or reset to the exact Chapter 4 Slide 34 defaults to recalculate step by step.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExPrMw(Number((metrics.receivedPowerW * 1e3).toFixed(2)));
                    setExN0Exp(Number(noiseParams.noisePsdLog10.toFixed(2)));
                    setExWKhz(noiseParams.messageBandwidthKhz);
                  }}
                  className="px-2.5 py-1 rounded border border-[#E6E4DD] bg-white text-[11px] font-mono font-semibold text-[#585651] hover:text-[#1A1917] cursor-pointer"
                >
                  Sync from Lab Controls
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExPrMw(CH4_SLIDE34_DEFAULTS.prMw);
                    setExN0Exp(CH4_SLIDE34_DEFAULTS.n0Exponent);
                    setExWKhz(CH4_SLIDE34_DEFAULTS.wKhz);
                  }}
                  className="px-2.5 py-1 rounded border border-[#C85A32]/30 bg-[#FBF4F0] text-[11px] font-mono font-semibold text-[#C85A32] hover:bg-white cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset to Slide 34</span>
                </button>
              </div>
            </div>

            {/* Interactive Inputs for Worked Example */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-white p-3.5 rounded border border-[#E6E4DD]">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <label htmlFor="ex-pr" className="font-mono font-semibold text-[#585651]">
                    Received Power (P_R)
                  </label>
                  <span className="font-mono font-bold text-[#0284C7] tabular-nums">{exPrMw.toFixed(2)} mW</span>
                </div>
                <input
                  id="ex-pr"
                  type="range"
                  min="0.1"
                  max="10.0"
                  step="0.1"
                  value={exPrMw}
                  onChange={(e) => setExPrMw(parseFloat(e.target.value))}
                  className="w-full accent-[#0284C7] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <label htmlFor="ex-n0" className="font-mono font-semibold text-[#585651]">
                    Noise PSD (N₀)
                  </label>
                  <span className="font-mono font-bold text-[#7C3AED] tabular-nums">
                    {formatSci(Math.pow(10, exN0Exp), 2)} W/Hz
                  </span>
                </div>
                <input
                  id="ex-n0"
                  type="range"
                  min="-14"
                  max="-7"
                  step="0.5"
                  value={exN0Exp}
                  onChange={(e) => setExN0Exp(parseFloat(e.target.value))}
                  className="w-full accent-[#7C3AED] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <label htmlFor="ex-w" className="font-mono font-semibold text-[#585651]">
                    Message Bandwidth (W)
                  </label>
                  <span className="font-mono font-bold text-[#C85A32] tabular-nums">{exWKhz.toFixed(1)} kHz</span>
                </div>
                <input
                  id="ex-w"
                  type="range"
                  min="1.0"
                  max="20.0"
                  step="0.5"
                  value={exWKhz}
                  onChange={(e) => setExWKhz(parseFloat(e.target.value))}
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
              </div>
            </div>

            {/* Step-by-Step Cards: DSB-SC vs SSB-SC */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* DSB-SC Steps */}
              <div className="bg-white rounded-lg border border-[#E6E4DD] p-4 space-y-2">
                <div className="text-xs font-mono font-bold uppercase text-[#0284C7] pb-1.5 border-b border-[#E6E4DD]">
                  DSB-SC Step-by-Step Calculation
                </div>
                <ul className="space-y-1.5 text-xs font-mono tabular-nums text-[#484642]">
                  <li className="flex justify-between">
                    <span>RF bandwidth (B_T = 2W):</span>
                    <strong className="text-[#1A1917]">{workedComparison.dsb.rfBandwidthKhz.toFixed(1)} kHz</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>IF noise power (P_n = 2N₀W):</span>
                    <strong className="text-[#1A1917]">{formatSci(workedComparison.dsb.ifNoisePowerW, 2)} W</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Pre-detection SNR:</span>
                    <strong className="text-[#0284C7]">{workedComparison.dsb.preSnrDb.toFixed(2)} dB</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Output signal power (P_s,out = 2P_R):</span>
                    <strong className="text-[#1A1917]">{workedComparison.dsb.outSignalPowerMw.toFixed(2)} mW</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Output noise power (P_n,out = 2N₀W):</span>
                    <strong className="text-[#1A1917]">{formatSci(workedComparison.dsb.outNoisePowerW, 2)} W</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Post-detection SNR:</span>
                    <strong className="text-[#059669]">{workedComparison.dsb.postSnrDb.toFixed(2)} dB</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Figure of Merit (F_DSB):</span>
                    <strong className="text-[#1A1917]">1</strong>
                  </li>
                </ul>
              </div>

              {/* SSB-SC Steps */}
              <div className="bg-white rounded-lg border border-[#C85A32]/35 p-4 space-y-2">
                <div className="text-xs font-mono font-bold uppercase text-[#C85A32] pb-1.5 border-b border-[#E6E4DD]">
                  SSB-SC Step-by-Step Calculation
                </div>
                <ul className="space-y-1.5 text-xs font-mono tabular-nums text-[#484642]">
                  <li className="flex justify-between">
                    <span>RF bandwidth (B_T = W):</span>
                    <strong className="text-[#059669]">{workedComparison.ssb.rfBandwidthKhz.toFixed(1)} kHz</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>IF noise power (P_n = N₀W):</span>
                    <strong className="text-[#1A1917]">{formatSci(workedComparison.ssb.ifNoisePowerW, 2)} W</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Pre-detection SNR:</span>
                    <strong className="text-[#C85A32]">{workedComparison.ssb.preSnrDb.toFixed(2)} dB</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Output signal power (P_s,out = P_R):</span>
                    <strong className="text-[#1A1917]">{workedComparison.ssb.outSignalPowerMw.toFixed(2)} mW</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Output noise power (P_n,out = N₀W):</span>
                    <strong className="text-[#1A1917]">{formatSci(workedComparison.ssb.outNoisePowerW, 2)} W</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Post-detection SNR:</span>
                    <strong className="text-[#059669]">{workedComparison.ssb.postSnrDb.toFixed(2)} dB</strong>
                  </li>
                  <li className="flex justify-between">
                    <span>Figure of Merit (F_SSB):</span>
                    <strong className="text-[#1A1917]">1</strong>
                  </li>
                </ul>
              </div>
            </div>

            {/* Clean Worked Example Summary Table */}
            <div className="overflow-x-auto bg-white rounded border border-[#E6E4DD]">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="bg-[#FAF9F6] border-b border-[#E6E4DD] text-[11px] uppercase text-[#585651]">
                    <th className="py-2 px-3">Metric</th>
                    <th className="py-2 px-3 text-[#0284C7]">DSB-SC</th>
                    <th className="py-2 px-3 text-[#C85A32]">SSB-SC</th>
                    <th className="py-2 px-3">Comparison</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E4DD]">
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">RF Bandwidth</td>
                    <td className="py-2 px-3">{workedComparison.dsb.rfBandwidthKhz.toFixed(1)} kHz</td>
                    <td className="py-2 px-3 font-bold text-[#059669]">{workedComparison.ssb.rfBandwidthKhz.toFixed(1)} kHz</td>
                    <td className="py-2 px-3 text-[#059669]">50% reduction</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">IF Noise Power</td>
                    <td className="py-2 px-3">{formatSci(workedComparison.dsb.ifNoisePowerW, 2)} W</td>
                    <td className="py-2 px-3 font-bold text-[#059669]">{formatSci(workedComparison.ssb.ifNoisePowerW, 2)} W</td>
                    <td className="py-2 px-3 text-[#059669]">50% less IF noise</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Pre-Detection SNR</td>
                    <td className="py-2 px-3">{workedComparison.dsb.preSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 font-bold text-[#C85A32]">{workedComparison.ssb.preSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 text-[#C85A32]">+{workedComparison.preSnrAdvantageDb.toFixed(2)} dB</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Post-Detection SNR</td>
                    <td className="py-2 px-3 font-bold">{workedComparison.dsb.postSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 font-bold">{workedComparison.ssb.postSnrDb.toFixed(2)} dB</td>
                    <td className="py-2 px-3 text-[#1A1917]">Identical</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-semibold text-[#1A1917]">Figure of Merit</td>
                    <td className="py-2 px-3 font-bold">1</td>
                    <td className="py-2 px-3 font-bold">1</td>
                    <td className="py-2 px-3 text-[#1A1917]">Identical (0 dB)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Main Highlighted Conclusion */}
            <div className="bg-[#FBF4F0] border border-[#C85A32]/35 rounded-lg p-3.5 flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#1A1917]">
              <CheckCircle2 className="w-4 h-4 text-[#C85A32] shrink-0" />
              <span>&ldquo;SSB halves the IF bandwidth with no loss in ideal output SNR.&rdquo;</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
