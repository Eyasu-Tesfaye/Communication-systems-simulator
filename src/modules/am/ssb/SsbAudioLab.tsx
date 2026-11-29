/**
 * SSB-SC Audio Sound Lab (Tab 02)
 * Harmonized with Module 2.2 DSB-SC Audio Lab design language while preserving
 * authentic SSB-SC analytic Hilbert shifting (USB / LSB) and coherent demodulation.
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  AudioLines,
  Play,
  Pause,
  Square,
  Volume2,
  SlidersHorizontal,
  RotateCcw,
  Lock,
  Unlock,
  AlertTriangle,
  Maximize2,
  Minimize2,
  Activity,
} from 'lucide-react';
import { SidebandMode, computeHilbertTransform } from './ssbMathEngine';
import { DraggableFullscreenControls } from '../../../components/DraggableFullscreenControls';
import { useTheme, getCanvasTheme } from '../../../context/ThemeContext';

type AudioSourceMode = 'tone' | 'chord' | 'melody';
type AudioProbeMode = 'message' | 'ssb' | 'demod';

export interface SsbAudioLabProps {
  sideband: SidebandMode;
  onChangeSideband: (mode: SidebandMode) => void;
  loPhaseDeg: number;
  isFullscreen?: boolean;
  onToggleFullscreen?: (next: boolean) => void;
  onSwitchToOscilloscope?: () => void;
}

const SAMPLE_RATE = 22050;
const FFT_SIZE = 32768; // ~1.486 s exact power-of-2 coherent buffer

const SOURCE_OPTIONS: Array<{ id: AudioSourceMode; label: string; hint: string }> = [
  {
    id: 'chord',
    label: 'C-Maj Chord',
    hint: 'C major triad (261.6, 329.6, 392 Hz) — makes USB/LSB shift and Δf inharmonicity unmistakable.',
  },
  {
    id: 'melody',
    label: 'Melody',
    hint: 'Stepped 4-note melody — compare clean baseband against frequency-shifted SSB and LO detuning.',
  },
  {
    id: 'tone',
    label: 'Tone 440Hz',
    hint: 'Pure 440 Hz chime pulses — observe single spectral peak at fc + 440 Hz (USB) or fc − 440 Hz (LSB).',
  },
];

export const SsbAudioLab: React.FC<SsbAudioLabProps> = ({
  sideband,
  onChangeSideband,
  loPhaseDeg: initialPhaseDeg,
  isFullscreen: controlledFullscreen,
  onToggleFullscreen,
  onSwitchToOscilloscope,
}) => {
  const { isDark } = useTheme();
  const isDarkRef = useRef<boolean>(isDark);
  isDarkRef.current = isDark;

  const [sourceMode, setSourceMode] = useState<AudioSourceMode>('chord');
  const [probeMode, setProbeMode] = useState<AudioProbeMode>('demod');
  const [fcAudio, setFcAudio] = useState<number>(1800);
  const [freqOffsetHz, setFreqOffsetHz] = useState<number>(0);
  const [phaseDeg, setPhaseDeg] = useState<number>(initialPhaseDeg);
  const [volume, setVolume] = useState<number>(0.55);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isAutoComparing, setIsAutoComparing] = useState<boolean>(false);
  const [internalFullscreen, setInternalFullscreen] = useState<boolean>(false);

  const isFullscreen = controlledFullscreen !== undefined ? controlledFullscreen : internalFullscreen;
  const setIsFullscreen = useCallback(
    (next: boolean) => {
      if (onToggleFullscreen) onToggleFullscreen(next);
      else setInternalFullscreen(next);
    },
    [onToggleFullscreen]
  );

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const tdBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const fdBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // Synthesize baseband, SSB (USB/LSB), and coherently demodulated audio buffer
  const audioData = useMemo(() => {
    const N = FFT_SIZE;
    const dur = N / SAMPLE_RATE;
    const base = new Array<number>(N);

    for (let i = 0; i < N; i++) {
      const t = i / SAMPLE_RATE;
      const env =
        Math.sin(Math.PI * Math.min(1, (t % 0.5) / 0.04)) *
        Math.exp(-2.2 * (t % 0.5));

      if (sourceMode === 'tone') {
        base[i] = 0.65 * Math.sin(2 * Math.PI * 440 * t) * (0.4 + 0.6 * env);
      } else if (sourceMode === 'chord') {
        base[i] =
          0.28 *
          (Math.sin(2 * Math.PI * 261.63 * t) +
            0.85 * Math.sin(2 * Math.PI * 329.63 * t) +
            0.75 * Math.sin(2 * Math.PI * 392.0 * t)) *
          (0.35 + 0.65 * env);
      } else {
        const step = Math.floor((t / dur) * 4);
        const freqs = [293.66, 329.63, 392.0, 440.0];
        const f = freqs[step % freqs.length];
        base[i] = 0.65 * Math.sin(2 * Math.PI * f * t) * (0.3 + 0.7 * env);
      }
    }

    const hilbert = computeHilbertTransform(base);
    const ssb = new Array<number>(N);
    const demod = new Array<number>(N);
    const phaseRad = (phaseDeg * Math.PI) / 180;
    const fLo = Math.max(200, fcAudio + freqOffsetHz);

    for (let i = 0; i < N; i++) {
      const t = i / SAMPLE_RATE;
      const cosC = Math.cos(2 * Math.PI * fcAudio * t);
      const sinC = Math.sin(2 * Math.PI * fcAudio * t);
      const sVal =
        sideband === 'usb'
          ? base[i] * cosC - hilbert[i] * sinC
          : base[i] * cosC + hilbert[i] * sinC;
      ssb[i] = sVal;

      const dF = fLo - fcAudio;
      const cosDf = Math.cos(2 * Math.PI * dF * t + phaseRad);
      const sinDf = Math.sin(2 * Math.PI * dF * t + phaseRad);
      demod[i] =
        sideband === 'usb'
          ? base[i] * cosDf + hilbert[i] * sinDf
          : base[i] * cosDf - hilbert[i] * sinDf;
    }

    const activeSamples =
      probeMode === 'message' ? base : probeMode === 'ssb' ? ssb : demod;

    return { activeSamples, dur };
  }, [sourceMode, probeMode, fcAudio, freqOffsetHz, phaseDeg, sideband]);

  const audioDataRef = useRef(audioData);
  audioDataRef.current = audioData;
  const probeModeRef = useRef(probeMode);
  probeModeRef.current = probeMode;
  const sidebandRef = useRef(sideband);
  sidebandRef.current = sideband;
  const fcAudioRef = useRef(fcAudio);
  fcAudioRef.current = fcAudio;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Auto Compare 1 -> 2 -> 3 walkthrough
  useEffect(() => {
    if (!isAutoComparing) return;
    const stages: AudioProbeMode[] = ['message', 'ssb', 'demod'];
    const id = window.setInterval(() => {
      setProbeMode((prev) => {
        const idx = stages.indexOf(prev);
        return stages[(idx + 1) % stages.length];
      });
    }, 3200);
    return () => window.clearInterval(id);
  }, [isAutoComparing]);

  const stopSourceOnly = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore already stopped
      }
      sourceNodeRef.current = null;
    }
  }, []);

  const stopAudio = useCallback(() => {
    stopSourceOnly();
    setIsPlaying(false);
    setIsAutoComparing(false);
  }, [stopSourceOnly]);

  const startAudio = useCallback(() => {
    stopSourceOnly();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    if (!analyserRef.current) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      analyserRef.current = analyser;
      tdBufRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      fdBufRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }

    if (!gainNodeRef.current) {
      const gain = ctx.createGain();
      gain.gain.value = volume;
      gain.connect(analyserRef.current);
      analyserRef.current.connect(ctx.destination);
      gainNodeRef.current = gain;
    } else {
      gainNodeRef.current.gain.value = volume;
    }

    const samples = audioData.activeSamples;
    const buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      channel[i] = Math.max(-0.95, Math.min(0.95, samples[i]));
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gainNodeRef.current);
    src.start();

    sourceNodeRef.current = src;
    setIsPlaying(true);
  }, [audioData, stopSourceOnly, volume]);

  // Live volume update
  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = volume;
    }
  }, [volume]);

  // Restart buffer seamlessly when parameters change while playing
  useEffect(() => {
    if (isPlaying) {
      startAudio();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioData]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSourceOnly();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
      }
    };
  }, [stopSourceOnly]);

  // Paint High-DPI Dual-Panel Audio Waveform + Live FFT Spectrum Canvas
  const paintCanvas = useCallback(() => {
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

    const dark = isDarkRef.current;
    const ct = getCanvasTheme(dark);
    const skyColor = dark ? '#38BDF8' : '#0284C7';
    const playing = isPlayingRef.current;
    const activeProbe = probeModeRef.current;
    const activeSideband = sidebandRef.current;
    const activeFc = fcAudioRef.current;

    const stageColor =
      activeProbe === 'message'
        ? skyColor
        : activeProbe === 'ssb'
        ? ct.terracotta
        : ct.emerald;

    const padL = 48;
    const padR = 14;
    const padT = 22;
    const gapY = 30;
    const padB = 22;
    const plotW = Math.max(80, w - padL - padR);
    const panelH = Math.max(85, (h - padT - padB - gapY) / 2);

    // --- TOP PANEL: Time-Domain Audio Waveform ---
    const waveTop = padT;
    const waveMidY = waveTop + panelH / 2;

    ctx.fillStyle = ct.surface;
    ctx.fillRect(padL, waveTop, plotW, panelH);
    ctx.strokeStyle = ct.gridMajor;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, waveTop, plotW, panelH);

    ctx.strokeStyle = ct.gridMinor;
    ctx.setLineDash([3, 3]);
    for (let i = 1; i < 6; i++) {
      const x = padL + (i / 6) * plotW;
      ctx.beginPath();
      ctx.moveTo(x, waveTop);
      ctx.lineTo(x, waveTop + panelH);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.strokeStyle = ct.gridMajor;
    ctx.beginPath();
    ctx.moveTo(padL, waveMidY);
    ctx.lineTo(padL + plotW, waveMidY);
    ctx.stroke();

    ctx.fillStyle = ct.ink;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      playing
        ? 'LIVE AUDIO OSCILLOSCOPE — Real-Time Acoustic Output'
        : 'AUDIO WAVEFORM PREVIEW — Press Play Audio to Audition',
      padL,
      waveTop - 7
    );

    ctx.fillStyle = ct.axisMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('+1.0', padL - 5, waveTop + 10);
    ctx.fillText('0.0', padL - 5, waveMidY + 3);
    ctx.fillText('-1.0', padL - 5, waveTop + panelH - 3);

    // Draw live analyser buffer if playing, else preview slice of synthesized buffer
    let tdSource: ArrayLike<number>;
    let tdCount: number;
    if (playing && analyserRef.current && tdBufRef.current) {
      analyserRef.current.getFloatTimeDomainData(tdBufRef.current);
      tdSource = tdBufRef.current;
      tdCount = Math.min(1024, tdBufRef.current.length);
    } else {
      tdSource = audioDataRef.current.activeSamples;
      tdCount = Math.min(600, tdSource.length);
    }

    if (tdCount > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, waveTop, plotW, panelH);
      ctx.clip();

      ctx.strokeStyle = stageColor;
      ctx.lineWidth = 1.85;
      ctx.beginPath();
      const yScale = panelH * 0.44;
      const stride = tdCount > 800 ? 2 : 1;
      for (let i = 0; i < tdCount; i += stride) {
        const x = padL + (i / (tdCount - 1)) * plotW;
        const y = waveMidY - tdSource[i] * yScale;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // --- BOTTOM PANEL: Live Audio FFT Spectrum (0 Hz to 4500 Hz) ---
    const specTop = waveTop + panelH + gapY;
    const specBaseY = specTop + panelH;
    const maxDisplayHz = 4500;

    ctx.fillStyle = ct.surface;
    ctx.fillRect(padL, specTop, plotW, panelH);
    ctx.strokeStyle = ct.gridMajor;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, specTop, plotW, panelH);

    ctx.fillStyle = ct.ink;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `LIVE AUDIO SPECTRUM (0 – 4.5 kHz) · ${activeSideband.toUpperCase()} Mode · fc=${activeFc}Hz (Suppressed)`,
      padL,
      specTop - 7
    );

    const freqToX = (hz: number) => padL + Math.min(1, Math.max(0, hz / maxDisplayHz)) * plotW;

    // Highlight active sideband passband region around fc when probing SSB
    if (activeProbe === 'ssb') {
      const bandStart = activeSideband === 'usb' ? activeFc : Math.max(0, activeFc - 800);
      const bandEnd = activeSideband === 'usb' ? Math.min(maxDisplayHz, activeFc + 800) : activeFc;
      const x1 = freqToX(bandStart);
      const x2 = freqToX(bandEnd);
      ctx.fillStyle = dark ? 'rgba(226, 115, 74, 0.11)' : 'rgba(200, 90, 50, 0.08)';
      ctx.fillRect(x1, specTop, Math.max(4, x2 - x1), panelH);
      ctx.fillStyle = ct.terracotta;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${activeSideband.toUpperCase()} Band`, (x1 + x2) / 2, specTop + 12);
    }

    // Carrier marker fc (suppressed reference)
    const fcX = freqToX(activeFc);
    ctx.strokeStyle = dark ? 'rgba(226, 115, 74, 0.5)' : 'rgba(200, 90, 50, 0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, specTop);
    ctx.lineTo(fcX, specBaseY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ct.terracotta;
    ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`fc=${activeFc} (0V)`, fcX, specTop + 22);

    // Live FFT bars
    if (playing && analyserRef.current && fdBufRef.current && audioCtxRef.current) {
      analyserRef.current.getByteFrequencyData(fdBufRef.current);
      const fd = fdBufRef.current;
      const nyquist = audioCtxRef.current.sampleRate / 2;
      const maxBin = Math.min(fd.length - 1, Math.floor((maxDisplayHz / nyquist) * fd.length));

      ctx.fillStyle = stageColor;
      const barCount = 110;
      const barW = Math.max(1.5, plotW / barCount - 1);
      for (let b = 0; b < barCount; b++) {
        const binStart = Math.floor((b / barCount) * maxBin);
        const binEnd = Math.max(binStart + 1, Math.floor(((b + 1) / barCount) * maxBin));
        let peak = 0;
        for (let k = binStart; k < binEnd; k++) {
          if (fd[k] > peak) peak = fd[k];
        }
        const barH = (peak / 255) * (panelH - 6);
        const x = padL + (b / barCount) * plotW;
        ctx.fillRect(x, specBaseY - barH, barW, barH);
      }
    } else {
      ctx.fillStyle = ct.axisMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Press Play Audio to inspect live FFT spectrum', padL + plotW / 2, specTop + panelH / 2 + 4);
    }

    // X-axis frequency ticks
    ctx.fillStyle = ct.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let hz = 0; hz <= maxDisplayHz; hz += 500) {
      const x = freqToX(hz);
      ctx.fillText(hz === 0 ? '0 Hz' : hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}`, x, h - 5);
    }

    ctx.fillStyle = ct.axisMuted;
    ctx.textAlign = 'right';
    ctx.fillText('dB', padL - 5, specTop + 10);
    ctx.fillText('0', padL - 5, specBaseY + 3);

    ctx.restore();
  }, []);

  // 60fps Canvas Loop while Audio is Playing
  useEffect(() => {
    if (isPlaying) {
      const loop = () => {
        paintCanvas();
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } else {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      paintCanvas();
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, paintCanvas, audioData, probeMode, sideband, fcAudio]);

  // Esc exits fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, setIsFullscreen]);

  // ResizeObserver + theme repaint
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    paintCanvas();
    const obs = new ResizeObserver(() => paintCanvas());
    obs.observe(canvas);
    return () => obs.disconnect();
  }, [paintCanvas, isFullscreen, isDark]);

  const handlePlayPause = () => {
    if (isPlaying) {
      stopSourceOnly();
      setIsPlaying(false);
      setIsAutoComparing(false);
    } else {
      startAudio();
    }
  };

  const handleToggleAutoCompare = () => {
    if (isAutoComparing) {
      setIsAutoComparing(false);
      return;
    }
    setProbeMode('message');
    setIsAutoComparing(true);
    if (!isPlaying) {
      startAudio();
    }
  };

  const handleResetAudio = () => {
    setIsAutoComparing(false);
    setFcAudio(1800);
    setFreqOffsetHz(0);
    setPhaseDeg(0);
  };

  const isAudioSynced = Math.abs(freqOffsetHz) < 1 && Math.abs(phaseDeg) < 2;

  const acousticStatusText =
    probeMode === 'message'
      ? 'BEFORE MODULATION m(t) — Clean original baseband audio'
      : probeMode === 'ssb'
      ? `MODULATED SSB-${sideband.toUpperCase()} s(t) @ ${fcAudio}Hz — Single sideband only (carrier suppressed)`
      : isAudioSynced
      ? 'AFTER DEMODULATION m̂(t) — Coherent Lock (Δf = 0Hz, θ = 0°): clean original audio restored!'
      : Math.abs(freqOffsetHz) >= 1
      ? `AFTER DEMODULATION m̂(t) — LO Detune Δf = ${freqOffsetHz > 0 ? '+' : ''}${freqOffsetHz}Hz ("Donald Duck" pitch shift)`
      : `AFTER DEMODULATION m̂(t) — Phase Shift θ = ${phaseDeg}° mixes Hilbert m̂(t) without nulling`;

  const renderAudioCanvasCard = (fullscreenMode: boolean) => (
    <div
      className={`bg-white rounded-lg border border-[#E6E4DD] p-3 sm:p-4 shadow-xs flex flex-col gap-2.5 ${
        fullscreenMode ? 'flex-1 min-h-0' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E4DD] shrink-0">
        <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-[#1A1917]">
          {probeMode === 'demod' && isAudioSynced ? (
            <Lock className="w-3.5 h-3.5 text-[#059669]" />
          ) : probeMode === 'demod' && !isAudioSynced ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#C85A32]" />
          ) : (
            <Unlock className="w-3.5 h-3.5 text-[#D97706]" />
          )}
          <span>{acousticStatusText}</span>
        </div>

        <span className="text-[11px] font-mono text-[#75736E] tabular-nums">
          Mode: <strong className="text-[#C85A32]">{sideband.toUpperCase()}</strong>
        </span>
      </div>

      <div
        className={`relative w-full bg-[#FAF9F6] rounded-md border border-[#E6E4DD] overflow-hidden ${
          fullscreenMode ? 'flex-1 min-h-0' : 'h-[350px] sm:h-[390px]'
        }`}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full block"
          aria-label="Live SSB-SC audio waveform and FFT frequency spectrum"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#75736E] shrink-0">
        <span>
          Stage:{' '}
          <strong className="text-[#1A1917]">
            {probeMode === 'message'
              ? '1. Before Modulation m(t)'
              : probeMode === 'ssb'
              ? `2. Modulated SSB-${sideband.toUpperCase()} s(t) @ ${fcAudio}Hz`
              : '3. After Demodulation m̂(t) (Coherent)'}
          </strong>
        </span>
        <span className="tabular-nums">
          Sideband={sideband.toUpperCase()} · θ={phaseDeg}° · Δf={freqOffsetHz > 0 ? `+${freqOffsetHz}` : freqOffsetHz}Hz
        </span>
      </div>
    </div>
  );

  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-[#FAF9F6] flex flex-col p-4 sm:p-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E6E4DD] shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <AudioLines className="w-4 h-4 text-[#C85A32]" />
              <span className="text-sm font-bold text-[#1A1917]">Module 2.3: SSB-SC Audio Lab</span>
            </div>

            {onSwitchToOscilloscope && (
              <div className="inline-flex items-center bg-[#EFECE5] border border-[#E6E4DD] rounded p-0.5 gap-0.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={onSwitchToOscilloscope}
                  className="px-2 py-1 rounded font-semibold text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Activity className="w-3 h-3 text-[#C85A32]" />
                  <span>01 Signal</span>
                </button>
                <button
                  type="button"
                  className="px-2 py-1 rounded font-semibold bg-white text-[#1A1917] border border-[#E6E4DD] shadow-2xs flex items-center gap-1 cursor-default"
                >
                  <AudioLines className="w-3 h-3 text-[#C85A32]" />
                  <span>02 Audio</span>
                </button>
              </div>
            )}

            <div className="flex items-center flex-wrap gap-1 bg-white p-0.5 rounded border border-[#E6E4DD] text-[11px] font-mono shadow-2xs">
              {(
                [
                  { id: 'message', label: '1. Before m(t)', activeCls: 'bg-[#0284C7] text-white' },
                  { id: 'ssb', label: `2. SSB-${sideband.toUpperCase()} s(t)`, activeCls: 'bg-[#C85A32] text-white' },
                  { id: 'demod', label: '3. After m̂(t)', activeCls: 'bg-[#059669] text-white' },
                ] as Array<{ id: AudioProbeMode; label: string; activeCls: string }>
              ).map((probe) => (
                <button
                  key={probe.id}
                  type="button"
                  onClick={() => {
                    setIsAutoComparing(false);
                    setProbeMode(probe.id);
                  }}
                  className={`px-2 py-1 rounded font-semibold cursor-pointer transition-colors ${
                    probeMode === probe.id ? probe.activeCls : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {probe.label}
                </button>
              ))}
              <button
                type="button"
                onClick={handleToggleAutoCompare}
                className={`px-2 py-1 rounded font-semibold cursor-pointer transition-colors ${
                  isAutoComparing ? 'bg-[#1A1917] text-white' : 'text-[#C85A32] hover:bg-[#FBF4F0]'
                }`}
              >
                {isAutoComparing ? 'Stop 1→2→3' : 'Auto 1→2→3'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePlayPause}
              className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                isPlaying
                  ? 'bg-[#C85A32] text-white hover:bg-[#B24E29]'
                  : 'bg-white border border-[#E6E4DD] text-[#1A1917] hover:bg-[#FAF9F6]'
              }`}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={stopAudio}
              className="p-1.5 bg-white border border-[#E6E4DD] rounded text-[#585651] hover:text-[#1A1917] cursor-pointer shadow-2xs"
              title="Stop audio"
              aria-label="Stop audio"
            >
              <Square className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleResetAudio}
              className="px-2.5 py-1 bg-white border border-[#E6E4DD] rounded text-xs font-mono text-[#585651] hover:text-[#C85A32] cursor-pointer shadow-2xs flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <div className="flex items-center gap-1.5 bg-white border border-[#E6E4DD] rounded px-2 py-1 shadow-2xs">
              <Volume2 className="w-3.5 h-3.5 text-[#585651]" />
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                className="w-14 accent-[#1A1917] cursor-pointer"
                aria-label="Master audio volume"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="px-3 py-1 bg-[#1A1917] text-white rounded text-xs font-semibold hover:bg-[#2C2A26] flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Exit Fullscreen</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 my-3 overflow-hidden flex flex-col">
          {renderAudioCanvasCard(true)}
        </div>

        <DraggableFullscreenControls
          variant="docked"
          className="bg-white border border-[#E6E4DD] rounded-lg px-3.5 py-2.5 shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {SOURCE_OPTIONS.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSourceMode(src.id)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
                    sourceMode === src.id
                      ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {(['usb', 'lsb'] as SidebandMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeSideband(mode)}
                  className={`px-2.5 py-1 rounded border text-[11px] font-mono font-semibold cursor-pointer ${
                    sideband === mode
                      ? 'bg-[#1A1917] text-white border-[#1A1917]'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                  }`}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono font-bold text-[#D97706] whitespace-nowrap">
                  θ: {phaseDeg}°
                </span>
                <input
                  type="range"
                  min="-180"
                  max="180"
                  step="5"
                  value={phaseDeg}
                  onChange={(e) => {
                    setIsAutoComparing(false);
                    setProbeMode('demod');
                    setPhaseDeg(parseInt(e.target.value, 10));
                  }}
                  className="w-24 accent-[#D97706] cursor-pointer"
                  aria-label="Audio LO phase error"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono font-bold text-[#C85A32] whitespace-nowrap">
                  Δf: {freqOffsetHz > 0 ? `+${freqOffsetHz}` : freqOffsetHz}Hz
                </span>
                <input
                  type="range"
                  min="-250"
                  max="250"
                  step="10"
                  value={freqOffsetHz}
                  onChange={(e) => {
                    setIsAutoComparing(false);
                    setProbeMode('demod');
                    setFreqOffsetHz(parseInt(e.target.value, 10));
                  }}
                  className="w-24 accent-[#C85A32] cursor-pointer"
                  aria-label="Audio LO frequency offset"
                />
              </div>
            </div>
          </div>
        </DraggableFullscreenControls>
      </div>
    );
  }

  return (
    <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT PANEL: Live Audio Monitor, Stage Probe Bar & Waveform/FFT Canvas */}
      <div className="lg:col-span-8 flex flex-col gap-3">
        <div className="bg-white rounded-lg border border-[#E6E4DD] px-3.5 py-2.5 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AudioLines className="w-4 h-4 text-[#C85A32]" />
              <span className="text-xs font-bold tracking-tight text-[#1A1917] uppercase font-mono">
                SSB-SC Acoustic Sound Lab
              </span>
              <span className="text-[11px] font-mono text-[#75736E] hidden sm:inline">
                {SOURCE_OPTIONS.find((s) => s.id === sourceMode)?.label} · {sideband.toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePlayPause}
                className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isPlaying
                    ? 'bg-[#C85A32] text-white hover:bg-[#B24E29]'
                    : 'bg-[#1A1917] text-white hover:bg-[#2C2A26]'
                }`}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause Audio' : 'Play Audio'}</span>
              </button>

              <button
                type="button"
                onClick={stopAudio}
                className="px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded text-xs font-medium text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer"
                title="Stop audio"
              >
                <Square className="w-3 h-3" />
                <span>Stop</span>
              </button>

              <div className="flex items-center gap-1.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded px-2 py-1">
                <Volume2 className="w-3.5 h-3.5 text-[#585651]" />
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.02"
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  className="w-16 accent-[#1A1917] cursor-pointer"
                  aria-label="Master audio volume"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className="p-1.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded text-[#585651] hover:text-[#1A1917] cursor-pointer"
                title="Fullscreen Audio Sound Lab"
                aria-label="Fullscreen Audio Sound Lab"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F0EFEA] text-[11px] font-mono">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-[#75736E] font-semibold mr-0.5">
                Hear Stage:
              </span>
              {(
                [
                  { id: 'message', label: '1. Before Mod m(t)', activeCls: 'bg-[#0284C7] text-white border-[#0284C7]' },
                  { id: 'ssb', label: `2. SSB-${sideband.toUpperCase()} s(t)`, activeCls: 'bg-[#C85A32] text-white border-[#C85A32]' },
                  { id: 'demod', label: '3. After Demod m̂(t)', activeCls: 'bg-[#059669] text-white border-[#059669]' },
                ] as Array<{ id: AudioProbeMode; label: string; activeCls: string }>
              ).map((probe) => (
                <button
                  key={probe.id}
                  type="button"
                  onClick={() => {
                    setIsAutoComparing(false);
                    setProbeMode(probe.id);
                  }}
                  className={`px-2.5 py-1 rounded border font-semibold transition-colors cursor-pointer ${
                    probeMode === probe.id
                      ? probe.activeCls
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {probe.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleToggleAutoCompare}
              className={`px-2.5 py-1 rounded border font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isAutoComparing
                  ? 'bg-[#1A1917] text-white border-[#1A1917]'
                  : 'bg-[#FBF4F0] border-[#C85A32]/35 text-[#C85A32] hover:bg-[#C85A32] hover:text-white'
              }`}
              title="Play & automatically cycle Before -> Modulated -> After every 3.2s"
            >
              {isAutoComparing ? 'Stop 1→2→3 Tour' : 'Compare 1→2→3'}
            </button>
          </div>
        </div>

        {renderAudioCanvasCard(false)}
      </div>

      {/* RIGHT SIDEBAR: Sound Source, Sideband Selection & Receiver Parameters */}
      <div className="lg:col-span-4 lg:sticky lg:top-4 space-y-3">
        <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#E6E4DD]">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1A1917] font-bold flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Audio Lab Controls</span>
            </span>
            <button
              type="button"
              onClick={handleResetAudio}
              className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] transition-colors flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          {/* Sideband Selection */}
          <div>
            <label className="block text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
              Sideband Mode (USB vs LSB)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(['usb', 'lsb'] as SidebandMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeSideband(mode)}
                  className={`py-1.5 px-2 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                    sideband === mode
                      ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {mode === 'usb' ? 'USB (fc + fm)' : 'LSB (fc − fm)'}
                </button>
              ))}
            </div>
          </div>

          {/* Input Audio Source */}
          <div className="pt-2.5 border-t border-[#E6E4DD]">
            <label className="block text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
              Input Audio Source m(t)
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {SOURCE_OPTIONS.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSourceMode(src.id)}
                  className={`py-1.5 px-1 rounded text-[11px] font-mono border transition-colors cursor-pointer truncate ${
                    sourceMode === src.id
                      ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                      : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[#585651]">
              {SOURCE_OPTIONS.find((s) => s.id === sourceMode)?.hint}
            </p>
          </div>

          {/* Quick Sound Tests */}
          <div className="pt-2.5 border-t border-[#E6E4DD]">
            <label className="block text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
              Quick Sound Tests
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setFreqOffsetHz(0);
                  setPhaseDeg(0);
                }}
                className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                  probeMode === 'demod' && isAudioSynced
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                01. Coherent Lock
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setFreqOffsetHz(0);
                  setPhaseDeg(90);
                }}
                className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                  probeMode === 'demod' && freqOffsetHz === 0 && phaseDeg === 90
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                02. 90° Hilbert Shift
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setFreqOffsetHz(85);
                  setPhaseDeg(0);
                }}
                className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                  probeMode === 'demod' && freqOffsetHz === 85
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                03. +85Hz Pitch Shift
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setFreqOffsetHz(-85);
                  setPhaseDeg(0);
                }}
                className={`px-2 py-1.5 rounded border text-[11px] font-semibold text-left transition-colors cursor-pointer truncate ${
                  probeMode === 'demod' && freqOffsetHz === -85
                    ? 'bg-[#FBF4F0] border-[#C85A32] text-[#C85A32]'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                04. −85Hz Pitch Shift
              </button>
            </div>
          </div>

          {/* Synchronization & Carrier Sliders */}
          <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-audio-theta" className="text-[#585651] font-medium">
                  LO Phase Error (θ)
                </label>
                <span className="font-mono font-bold text-[#D97706] tabular-nums">
                  {phaseDeg > 0 ? `+${phaseDeg}` : phaseDeg}°
                </span>
              </div>
              <input
                id="ssb-audio-theta"
                type="range"
                min="-180"
                max="180"
                step="5"
                value={phaseDeg}
                onChange={(e) => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setPhaseDeg(parseInt(e.target.value, 10));
                }}
                className="w-full accent-[#D97706] cursor-pointer"
              />
              <div className="mt-1 flex gap-1">
                {[0, 45, 90, 180].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => {
                      setIsAutoComparing(false);
                      setProbeMode('demod');
                      setPhaseDeg(deg);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      phaseDeg === deg
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                    }`}
                  >
                    {deg === 0 ? '0° Lock' : deg === 90 ? '90° Hilbert' : `${deg}°`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-audio-df" className="text-[#585651] font-medium">
                  LO Freq Offset (Δf)
                </label>
                <span className="font-mono font-bold text-[#C85A32] tabular-nums">
                  {freqOffsetHz > 0 ? `+${freqOffsetHz}` : freqOffsetHz} Hz
                </span>
              </div>
              <input
                id="ssb-audio-df"
                type="range"
                min="-250"
                max="250"
                step="10"
                value={freqOffsetHz}
                onChange={(e) => {
                  setIsAutoComparing(false);
                  setProbeMode('demod');
                  setFreqOffsetHz(parseInt(e.target.value, 10));
                }}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
              <div className="mt-1 flex gap-1">
                {[0, 40, 85, -85].map((df) => (
                  <button
                    key={df}
                    type="button"
                    onClick={() => {
                      setIsAutoComparing(false);
                      setProbeMode('demod');
                      setFreqOffsetHz(df);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      freqOffsetHz === df
                        ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                        : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651]'
                    }`}
                  >
                    {df === 0 ? '0 Hz' : `${df > 0 ? '+' : ''}${df} Hz`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <label htmlFor="ssb-audio-fc" className="text-[#585651] font-medium">
                  Audible Carrier (f_c)
                </label>
                <span className="font-mono font-bold text-[#1A1917] tabular-nums">{fcAudio} Hz</span>
              </div>
              <input
                id="ssb-audio-fc"
                type="range"
                min="1000"
                max="2400"
                step="100"
                value={fcAudio}
                onChange={(e) => setFcAudio(parseInt(e.target.value, 10))}
                className="w-full accent-[#1A1917] cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
