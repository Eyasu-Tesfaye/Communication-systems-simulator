import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Square,
  Mic,
  MicOff,
  Upload,
  Volume2,
  RotateCcw,
  Radio,
  AlertTriangle,
  CheckCircle2,
  BookOpen,
  Layers,
  AudioLines,
} from 'lucide-react';
import { AM_MODULES, AMSubTopic } from '../../data/modules';
import { MathView } from '../../components/MathView';
import { useTheme, getCanvasTheme } from '../../context/ThemeContext';
import { DecodedAudioInfo, decodeUploadedAudioFile } from './dsbscAudioEngine';
import {
  ActivePlaybackTarget,
  AudioComparisonPlayer,
  ComparisonSourceType,
  DEFAULT_SCHEME_PARAMS,
  DEFAULT_SHARED_CHANNEL,
  SchemeId,
  SchemeParamsMap,
  SchemeProcessResult,
  SharedChannelParams,
  SsbSidebandMode,
  prepareBasebandSource,
  processSchemeAudio,
  rankSchemeResults,
} from './audioComparisonEngine';

interface Module2_7_AudioComparisonProps {
  onNavigateHome?: () => void;
  onNavigateModule?: (path: string) => void;
}

type PreviewMode = 'waveform' | 'spectrum';

const SOURCE_ITEMS: Array<{ id: ComparisonSourceType; label: string }> = [
  { id: 'voice', label: 'Voice' },
  { id: 'melody', label: 'Melody' },
  { id: 'chord', label: 'Chords' },
  { id: 'tone', label: 'Tone' },
  { id: 'mic', label: 'Mic' },
  { id: 'upload', label: 'File' },
];

interface SchemeMeta {
  id: SchemeId;
  title: string;
  subtitle: string;
  formula: string;
  rxType: string;
}

const SCHEMES: SchemeMeta[] = [
  {
    id: 'cam',
    title: 'CAM',
    subtitle: 'Full-Carrier AM · Envelope Det.',
    formula: '[1 + μ m(t)] cos(ωc t)',
    rxType: 'Non-Coherent |z|',
  },
  {
    id: 'dsb-sc',
    title: 'DSB-SC',
    subtitle: 'Suppressed Carrier · Coherent',
    formula: 'm(t) cos(ωc t)',
    rxType: 'Coherent Product',
  },
  {
    id: 'ssb',
    title: 'SSB',
    subtitle: 'Hilbert Analytic · Half BW',
    formula: 'm cos(ωc t) ∓ m̂ sin(ωc t)',
    rxType: 'Coherent Product',
  },
  {
    id: 'vsb',
    title: 'VSB',
    subtitle: 'Nyquist Vestige · Video/TV',
    formula: 'H_VSB(f) · S_DSB(f)',
    rxType: 'Coherent Product',
  },
  {
    id: 'fm',
    title: 'FM',
    subtitle: 'Constant Envelope · Discrim.',
    formula: 'cos(ωc t + 2π Δf ∫ m dτ)',
    rxType: 'Polar arg(zₙ z*ₙ₋₁)',
  },
  {
    id: 'pm',
    title: 'PM',
    subtitle: 'Phase Encoding · Unwrapped',
    formula: 'cos(ωc t + kp m(t))',
    rxType: 'Unwrapped atan2(z)',
  },
];

// ============================================================================
// COMPACT WAVEFORM & SPECTRUM CANVAS PREVIEW
// ============================================================================

interface CompactSignalCanvasProps {
  mode: PreviewMode;
  waveform: Float32Array;
  refWaveform?: Float32Array;
  spectrum: Float32Array;
  refSpectrum?: Float32Array;
  accentColor: string;
  isDark: boolean;
  height?: number;
}

const CompactSignalCanvas: React.FC<CompactSignalCanvasProps> = ({
  mode,
  waveform,
  refWaveform,
  spectrum,
  refSpectrum,
  accentColor,
  isDark,
  height = 96,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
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

    const ct = getCanvasTheme(isDark);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = ct.bg;
    ctx.fillRect(0, 0, w, h);

    const padX = 8;
    const padY = 8;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;

    // Subtle grid
    ctx.strokeStyle = ct.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, padY + plotH * 0.5);
    ctx.lineTo(padX + plotW, padY + plotH * 0.5);
    ctx.stroke();

    if (mode === 'waveform') {
      // Optional faint reference trace
      if (refWaveform && refWaveform.length > 1) {
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(243,241,234,0.22)' : 'rgba(26,25,23,0.20)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (let i = 0; i < refWaveform.length; i++) {
          const x = padX + (i / (refWaveform.length - 1)) * plotW;
          const y = padY + plotH * 0.5 - Math.max(-1, Math.min(1, refWaveform[i])) * (plotH * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Active demodulated waveform
      if (waveform.length > 1) {
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < waveform.length; i++) {
          const x = padX + (i / (waveform.length - 1)) * plotW;
          const y = padY + plotH * 0.5 - Math.max(-1, Math.min(1, waveform[i])) * (plotH * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {
      // Spectrum preview (0..4 kHz)
      const n = spectrum.length;
      if (n > 1) {
        const barW = Math.max(1.2, plotW / n - 0.5);
        for (let i = 0; i < n; i++) {
          const x = padX + (i / n) * plotW;
          const mag = spectrum[i];
          const bh = mag * (plotH - 12);
          ctx.fillStyle = accentColor;
          ctx.globalAlpha = 0.78;
          ctx.fillRect(x, padY + plotH - bh, barW, bh);
        }
        ctx.globalAlpha = 1;

        if (refSpectrum && refSpectrum.length === n) {
          ctx.strokeStyle = isDark ? 'rgba(243,241,234,0.42)' : 'rgba(26,25,23,0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let i = 0; i < n; i++) {
            const x = padX + ((i + 0.5) / n) * plotW;
            const y = padY + plotH - refSpectrum[i] * (plotH - 12);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }

        ctx.fillStyle = ct.inkMuted;
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText('0 kHz', padX + 2, padY + 8);
        ctx.textAlign = 'right';
        ctx.fillText('4 kHz', padX + plotW - 2, padY + 8);
        ctx.textAlign = 'left';
      }
    }

    ctx.restore();
  }, [mode, waveform, refWaveform, spectrum, refSpectrum, accentColor, isDark]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height: `${height}px` }}
      className="w-full block rounded border border-[#E6E4DD]"
    />
  );
};

// ============================================================================
// MAIN MODULE 2.7 COMPONENT
// ============================================================================

export const Module2_7_AudioComparison: React.FC<Module2_7_AudioComparisonProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const { isDark } = useTheme();
  const currentSubTopic: AMSubTopic = AM_MODULES[6] ?? AM_MODULES[AM_MODULES.length - 1];
  const prevMod = AM_MODULES[5]; // Module 2.6 PM & Demod
  const nextMod = AM_MODULES[0]; // Module 2.1 CAM

  const [sourceType, setSourceType] = useState<ComparisonSourceType>('voice');
  const [channel, setChannel] = useState<SharedChannelParams>(DEFAULT_SHARED_CHANNEL);
  const [schemeParams, setSchemeParams] = useState<SchemeParamsMap>(DEFAULT_SCHEME_PARAMS);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('waveform');
  const [sortByRank, setSortByRank] = useState<boolean>(false);
  const [activeTarget, setActiveTarget] = useState<ActivePlaybackTarget>(null);
  const [loopPlayback, setLoopPlayback] = useState<boolean>(true);

  const [micAudio, setMicAudio] = useState<DecodedAudioInfo | null>(null);
  const [uploadedAudio, setUploadedAudio] = useState<DecodedAudioInfo | null>(null);
  const [isRecordingMic, setIsRecordingMic] = useState<boolean>(false);
  const [micRms, setMicRms] = useState<number>(0);
  const [micElapsed, setMicElapsed] = useState<number>(0);
  const [isDecoding, setIsDecoding] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const playerRef = useRef<AudioComparisonPlayer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const micTimerRef = useRef<number | null>(null);
  const micAutoStopRef = useRef<number | null>(null);

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      playerRef.current = new AudioComparisonPlayer();
    }
    return playerRef.current;
  }, []);

  useEffect(() => {
    return () => {
      if (micTimerRef.current) window.clearInterval(micTimerRef.current);
      if (micAutoStopRef.current) window.clearTimeout(micAutoStopRef.current);
      playerRef.current?.dispose();
      playerRef.current = null;
    };
  }, []);

  // Prepare conditioned baseband reference whenever source changes
  const activeSampled = sourceType === 'mic' ? micAudio : sourceType === 'upload' ? uploadedAudio : null;
  const baseband = useMemo(
    () => prepareBasebandSource(sourceType, activeSampled),
    [sourceType, activeSampled]
  );

  // Run true DSP modulation -> channel -> demodulation for each of the 6 schemes
  const camResult = useMemo(
    () => processSchemeAudio('cam', baseband, channel, schemeParams.cam),
    [baseband, channel, schemeParams.cam]
  );
  const dsbResult = useMemo(
    () => processSchemeAudio('dsb-sc', baseband, channel, schemeParams['dsb-sc']),
    [baseband, channel, schemeParams['dsb-sc']]
  );
  const ssbResult = useMemo(
    () => processSchemeAudio('ssb', baseband, channel, schemeParams.ssb),
    [baseband, channel, schemeParams.ssb]
  );
  const vsbResult = useMemo(
    () => processSchemeAudio('vsb', baseband, channel, schemeParams.vsb),
    [baseband, channel, schemeParams.vsb]
  );
  const fmResult = useMemo(
    () => processSchemeAudio('fm', baseband, channel, schemeParams.fm),
    [baseband, channel, schemeParams.fm]
  );
  const pmResult = useMemo(
    () => processSchemeAudio('pm', baseband, channel, schemeParams.pm),
    [baseband, channel, schemeParams.pm]
  );

  const resultsByScheme: Record<SchemeId, SchemeProcessResult> = useMemo(
    () => ({
      cam: camResult,
      'dsb-sc': dsbResult,
      ssb: ssbResult,
      vsb: vsbResult,
      fm: fmResult,
      pm: pmResult,
    }),
    [camResult, dsbResult, ssbResult, vsbResult, fmResult, pmResult]
  );

  const { orderedIds, rankByScheme } = useMemo(
    () => rankSchemeResults(resultsByScheme),
    [resultsByScheme]
  );

  const displayedSchemes = useMemo(() => {
    if (!sortByRank) return SCHEMES;
    const byId = Object.fromEntries(SCHEMES.map((s) => [s.id, s])) as Record<SchemeId, SchemeMeta>;
    return orderedIds.map((id) => byId[id]);
  }, [sortByRank, orderedIds]);

  // Update volume immediately without restarting buffer
  useEffect(() => {
    getPlayer().setVolume(channel.volume);
  }, [channel.volume, getPlayer]);

  // If channel or scheme parameters change while playing, hot-swap the active buffer seamlessly
  const activeTargetRef = useRef<ActivePlaybackTarget>(activeTarget);
  activeTargetRef.current = activeTarget;

  useEffect(() => {
    const target = activeTargetRef.current;
    if (!target) return;
    const player = getPlayer();
    const timer = window.setTimeout(() => {
      if (activeTargetRef.current !== target) return;
      const samples =
        target === 'original' ? baseband.samples : resultsByScheme[target].demodSamples;
      player.playSamples(target, samples, baseband.sampleRate, channel.volume, loopPlayback, () => {
        setActiveTarget(null);
      });
    }, 45);
    return () => window.clearTimeout(timer);
  }, [baseband, resultsByScheme, loopPlayback, getPlayer, channel.volume]);

  const handleTogglePlay = useCallback(
    (target: Exclude<ActivePlaybackTarget, null>) => {
      const player = getPlayer();
      if (activeTarget === target) {
        player.stop();
        setActiveTarget(null);
        return;
      }
      const samples =
        target === 'original' ? baseband.samples : resultsByScheme[target].demodSamples;
      setActiveTarget(target);
      player.playSamples(target, samples, baseband.sampleRate, channel.volume, loopPlayback, () => {
        setActiveTarget(null);
      });
    },
    [activeTarget, baseband, resultsByScheme, channel.volume, loopPlayback, getPlayer]
  );

  const handleStopAll = useCallback(() => {
    getPlayer().stop();
    setActiveTarget(null);
  }, [getPlayer]);

  const handleStopMic = useCallback(async () => {
    if (micTimerRef.current) {
      window.clearInterval(micTimerRef.current);
      micTimerRef.current = null;
    }
    if (micAutoStopRef.current) {
      window.clearTimeout(micAutoStopRef.current);
      micAutoStopRef.current = null;
    }
    setIsRecordingMic(false);
    setIsDecoding(true);
    try {
      const info = await getPlayer().stopMicRecording();
      setMicAudio(info);
      setSourceType('mic');
      setAudioError(null);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Failed to capture microphone audio.');
    } finally {
      setIsDecoding(false);
      setMicRms(0);
    }
  }, [getPlayer]);

  const handleToggleMic = useCallback(async () => {
    setAudioError(null);
    if (isRecordingMic) {
      await handleStopMic();
      return;
    }
    handleStopAll();
    try {
      await getPlayer().startMicRecording();
      setIsRecordingMic(true);
      setMicElapsed(0);
      micTimerRef.current = window.setInterval(() => {
        const lvl = getPlayer().readMicLevel();
        setMicRms(lvl.rms);
        setMicElapsed(lvl.elapsedSec);
      }, 60);
      micAutoStopRef.current = window.setTimeout(() => {
        void handleStopMic();
      }, 5000);
    } catch (err) {
      setAudioError(
        err instanceof Error
          ? err.message
          : 'Microphone permission denied or unavailable in this browser.'
      );
      setIsRecordingMic(false);
    }
  }, [isRecordingMic, handleStopMic, handleStopAll, getPlayer]);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioError(null);
    setIsDecoding(true);
    handleStopAll();
    try {
      const info = await decodeUploadedAudioFile(file);
      setUploadedAudio(info);
      setSourceType('upload');
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Unable to decode uploaded audio file.');
    } finally {
      setIsDecoding(false);
      e.target.value = '';
    }
  };

  const handleResetAll = () => {
    handleStopAll();
    setChannel(DEFAULT_SHARED_CHANNEL);
    setSchemeParams(DEFAULT_SCHEME_PARAMS);
  };

  const primaryAccent = isDark ? '#E2734A' : '#C85A32';
  const refAccent = isDark ? '#38BDF8' : '#2563EB';
  const cosTheta = Math.cos((channel.phaseErrorDeg * Math.PI) / 180);

  return (
    <div className="space-y-6">
      <div className="py-2">
        {/* 1. Module Header with Breadcrumbs & Prev/Next Navigation */}
        <div className="pb-4 border-b border-[#E6E4DD] flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            {/* Clean Breadcrumb Trail */}
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-mono text-[#75736E] mb-2 flex-wrap">
              {onNavigateHome && (
                <>
                  <button
                    type="button"
                    onClick={onNavigateHome}
                    className="hover:text-[#1A1917] transition-colors cursor-pointer"
                  >
                    Signal Lab
                  </button>
                  <span aria-hidden="true">/</span>
                </>
              )}
              <button
                type="button"
                onClick={() => onNavigateModule?.('/am/cam')}
                className="hover:text-[#1A1917] transition-colors cursor-pointer"
              >
                Modulation/Demodulation
              </button>
              <span aria-hidden="true">/</span>
              <span className="text-[#C85A32] font-semibold">Module 2.7</span>
            </nav>

            <div className="flex items-center gap-2.5 text-xs font-mono text-[#75736E] mb-1 flex-wrap">
              <span className="font-bold tracking-wider text-[#C85A32]">MODULE 2.7</span>
              <span aria-hidden="true">·</span>
              <span>{currentSubTopic.tag}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                fs = {(baseband.sampleRate / 1000).toFixed(0)} kHz · fc = 5.6 kHz
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1917]">
              Audio Demodulation Comparison
            </h1>
            <p className="mt-1 text-sm text-[#585651] max-w-3xl">
              Compare recovered audio across CAM, DSB-SC, SSB, VSB, FM, and PM under shared channel noise, frequency offset, and receiver phase error.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onNavigateModule && prevMod && (
              <button
                type="button"
                onClick={() => {
                  handleStopAll();
                  onNavigateModule(prevMod.path);
                }}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-medium text-[#585651] hover:text-[#1A1917] rounded-md transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Prev ({prevMod.index})</span>
              </button>
            )}
            {onNavigateModule && nextMod && (
              <button
                type="button"
                onClick={() => {
                  handleStopAll();
                  onNavigateModule(nextMod.path);
                }}
                className="px-3 py-1.5 border border-[#E6E4DD] hover:bg-[#FAF9F6] text-xs font-semibold text-[#1A1917] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Next ({nextMod.index})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 2. Audio Input Source & Shared Channel Controls Workbench */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Audio Input Source Card */}
          <section className="lg:col-span-6 bg-white rounded-lg border border-[#E6E4DD] p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917]">
                <AudioLines className="w-4 h-4 text-[#C85A32]" />
                <span>Audio Input Source</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleTogglePlay('original')}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTarget === 'original'
                      ? 'bg-[#C85A32] text-white'
                      : 'bg-[#1A1917] text-white hover:bg-[#33322E]'
                  }`}
                >
                  {activeTarget === 'original' ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop Original</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>Play Original</span>
                    </>
                  )}
                </button>
                {activeTarget && activeTarget !== 'original' && (
                  <button
                    type="button"
                    onClick={handleStopAll}
                    className="px-2.5 py-1.5 rounded-md border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-xs font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Stop
                  </button>
                )}
              </div>
            </div>

            {/* Source Selector + Mic / File Controls */}
            <div className="space-y-3">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 rounded-md bg-[#FAF9F6] border border-[#E6E4DD]">
                {SOURCE_ITEMS.map((item) => {
                  const isActive = sourceType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAudioError(null);
                        if (item.id === 'mic' && !micAudio) {
                          void handleToggleMic();
                        } else if (item.id === 'upload' && !uploadedAudio) {
                          fileInputRef.current?.click();
                        } else {
                          setSourceType(item.id);
                        }
                      }}
                      className={`py-1.5 px-2 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                          : 'text-[#585651] hover:text-[#1A1917]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* Microphone & File Action Row */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleMic()}
                  disabled={isDecoding}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isRecordingMic
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-[#FAF9F6] text-[#1A1917] border-[#E6E4DD] hover:border-[#C85A32]/50'
                  }`}
                >
                  {isRecordingMic ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      <span>Stop Mic ({micElapsed.toFixed(1)}s / 5s)</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5 text-[#C85A32]" />
                      <span>{micAudio ? 'Re-record Mic' : 'Record Voice'}</span>
                    </>
                  )}
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleUploadFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isDecoding || isRecordingMic}
                  className="px-3 py-1.5 rounded-md text-xs font-mono font-medium border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-[#585651]" />
                  <span>{isDecoding ? 'Decoding...' : uploadedAudio ? 'Replace File' : 'Upload Audio'}</span>
                </button>

                <span className="text-[11px] font-mono text-[#75736E] truncate ml-auto tabular-nums">
                  {sourceType === 'mic' && micAudio
                    ? micAudio.name
                    : sourceType === 'upload' && uploadedAudio
                    ? uploadedAudio.name
                    : `${baseband.durationSec.toFixed(1)}s · 3.2 kHz BW`}
                </span>
              </div>

              {/* Live Mic Level Bar when recording */}
              {isRecordingMic && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono text-[#585651]">
                    <span>Capturing microphone input</span>
                    <span className="tabular-nums">{Math.round(micRms * 100)}% level</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#EFEFEA] overflow-hidden">
                    <div
                      className="h-full bg-[#C85A32] transition-all duration-75"
                      style={{ width: `${Math.min(100, Math.round(micRms * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              {audioError && (
                <div className="p-2 rounded border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{audioError}</span>
                </div>
              )}
            </div>

            {/* Reference Baseband Preview + Volume/Loop */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#75736E]">
                <span>Clean Baseband Reference m(t)</span>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={loopPlayback}
                      onChange={(e) => setLoopPlayback(e.target.checked)}
                      className="accent-[#C85A32]"
                    />
                    <span>Loop</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-[#585651]" />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={channel.volume}
                      onChange={(e) =>
                        setChannel((prev) => ({ ...prev, volume: parseFloat(e.target.value) }))
                      }
                      aria-label="Master playback volume"
                      className="w-20 accent-[#C85A32] cursor-pointer"
                    />
                    <span className="tabular-nums w-8 text-right">
                      {Math.round(channel.volume * 100)}%
                    </span>
                  </div>
                </div>
              </div>
              <CompactSignalCanvas
                mode={previewMode}
                waveform={baseband.waveformPreview}
                spectrum={baseband.spectrumDb}
                accentColor={refAccent}
                isDark={isDark}
                height={76}
              />
            </div>
          </section>

          {/* Shared Channel Impairments Card */}
          <section className="lg:col-span-6 bg-white rounded-lg border border-[#E6E4DD] p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917]">
                <Radio className="w-4 h-4 text-[#C85A32]" />
                <span>Shared Channel &amp; LO Impairments</span>
              </div>
              <button
                type="button"
                onClick={handleResetAll}
                className="px-2.5 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-xs font-mono text-[#585651] hover:text-[#1A1917] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset All</span>
              </button>
            </div>

            {/* 3 Shared Channel Sliders */}
            <div className="space-y-3">
              {/* Channel AWGN Noise */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#585651]">Channel AWGN Noise (σₙ)</span>
                  <span className="font-semibold text-[#1A1917] tabular-nums">
                    {channel.noiseLevel.toFixed(2)}
                    <span className="text-[#75736E] ml-1.5">
                      ({channel.noiseLevel === 0 ? 'Clean' : `RF SNR ~${(20 * Math.log10(0.707 / (channel.noiseLevel * 0.75))).toFixed(1)} dB`})
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.01}
                  value={channel.noiseLevel}
                  onChange={(e) =>
                    setChannel((prev) => ({ ...prev, noiseLevel: parseFloat(e.target.value) }))
                  }
                  aria-label="Channel AWGN noise level"
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
              </div>

              {/* Carrier Frequency Offset Δf */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#585651]">Carrier Frequency Offset (Δf)</span>
                  <span className="font-semibold text-[#1A1917] tabular-nums">
                    {channel.freqOffsetHz > 0 ? `+${channel.freqOffsetHz}` : channel.freqOffsetHz} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={-250}
                  max={250}
                  step={5}
                  value={channel.freqOffsetHz}
                  onChange={(e) =>
                    setChannel((prev) => ({
                      ...prev,
                      freqOffsetHz: parseInt(e.target.value, 10),
                    }))
                  }
                  aria-label="Carrier frequency offset in Hz"
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
              </div>

              {/* Receiver Phase Error Δθ */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#585651]">Receiver LO Phase Error (Δθ)</span>
                  <span className="font-semibold text-[#1A1917] tabular-nums">
                    {channel.phaseErrorDeg > 0 ? `+${channel.phaseErrorDeg}` : channel.phaseErrorDeg}°
                    <span className="text-[#75736E] ml-1.5">
                      (cos Δθ = {cosTheta.toFixed(2)})
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={channel.phaseErrorDeg}
                  onChange={(e) =>
                    setChannel((prev) => ({
                      ...prev,
                      phaseErrorDeg: parseInt(e.target.value, 10),
                    }))
                  }
                  aria-label="Receiver phase error in degrees"
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
              </div>
            </div>

            {/* Channel Scenario Presets */}
            <div className="pt-2 border-t border-[#E6E4DD] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#75736E]">Test Scenarios:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setChannel((p) => ({ ...p, noiseLevel: 0, freqOffsetHz: 0, phaseErrorDeg: 0 }))
                  }
                  className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer whitespace-nowrap"
                >
                  Ideal
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setChannel((p) => ({ ...p, noiseLevel: 0.02, freqOffsetHz: 0, phaseErrorDeg: 90 }))
                  }
                  className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer whitespace-nowrap"
                >
                  90° Quad Null
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setChannel((p) => ({ ...p, noiseLevel: 0.02, freqOffsetHz: 85, phaseErrorDeg: 0 }))
                  }
                  className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer whitespace-nowrap"
                >
                  Δf = +85 Hz
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setChannel((p) => ({ ...p, noiseLevel: 0.28, freqOffsetHz: 0, phaseErrorDeg: 0 }))
                  }
                  className="px-2 py-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[11px] font-mono text-[#585651] hover:text-[#1A1917] cursor-pointer whitespace-nowrap"
                >
                  Noisy Channel
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* 3. Horizontal 6-Scheme Comparison Strip */}
        <div className="mt-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#1A1917]">
                Side-by-Side Modulation &amp; Demodulation Comparison
              </h2>
              <p className="text-xs text-[#585651]">
                Click Play Demodulated on any card for instant exclusive A/B listening. Scroll horizontally to inspect all 6 schemes.
              </p>
            </div>

            {/* Order + Waveform/Spectrum Controls */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div
                role="group"
                aria-label="Card ordering"
                className="inline-flex items-center gap-1 p-1 rounded-md bg-[#FAF9F6] border border-[#E6E4DD] shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setSortByRank(false)}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    !sortByRank
                      ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => setSortByRank(true)}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    sortByRank
                      ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Rank #1–#6
                </button>
              </div>

              <div
                role="group"
                aria-label="Card preview mode"
                className="inline-flex items-center gap-1 p-1 rounded-md bg-[#FAF9F6] border border-[#E6E4DD] shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setPreviewMode('waveform')}
                  className={`px-3 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    previewMode === 'waveform'
                      ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Waveform
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('spectrum')}
                  className={`px-3 py-1 rounded text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    previewMode === 'spectrum'
                      ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                      : 'text-[#585651] hover:text-[#1A1917]'
                  }`}
                >
                  Spectrum
                </button>
              </div>
            </div>
          </div>

          {/* Live Audio Quality Ranking Summary Strip */}
          <div className="rounded-lg border border-[#E6E4DD] bg-[#FAF9F6] px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#585651] shrink-0">
              Quality Ranking:
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 flex-1 min-w-0">
              {orderedIds.map((id, idx) => {
                const meta = SCHEMES.find((s) => s.id === id);
                const r = resultsByScheme[id];
                const isTop = idx === 0;
                const isPlayingItem = activeTarget === id;
                if (!meta) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleTogglePlay(id)}
                    title={`Play ${meta.title} (${r.qualityTier}, ${r.estimatedSnrDb.toFixed(1)} dB SNR)`}
                    className={`inline-flex items-center gap-1.5 text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                      isPlayingItem
                        ? 'text-[#C85A32] font-bold underline underline-offset-4'
                        : isTop
                        ? 'text-[#1A1917] font-semibold hover:text-[#C85A32]'
                        : 'text-[#585651] hover:text-[#1A1917]'
                    }`}
                  >
                    <span
                      className={`tabular-nums font-bold ${
                        isTop ? 'text-[#C85A32]' : 'text-[#75736E]'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <span>{meta.title}</span>
                    <span className="text-[10.5px] text-[#75736E] tabular-nums">
                      ({r.qualityTier})
                    </span>
                    {idx < orderedIds.length - 1 && (
                      <span aria-hidden="true" className="text-[#D1CFCE] ml-1.5">
                        ·
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Horizontal Scrollable Row of All 6 Scheme Cards */}
          <div className="flex flex-nowrap gap-4 overflow-x-auto pb-3 snap-x">
            {displayedSchemes.map((meta) => {
              const res = resultsByScheme[meta.id];
              const rank = rankByScheme[meta.id];
              const isPlayingCard = activeTarget === meta.id;
              const filledBars =
                res.qualityScore >= 82
                  ? 5
                  : res.qualityScore >= 65
                  ? 4
                  : res.qualityScore >= 45
                  ? 3
                  : res.qualityScore >= 25
                  ? 2
                  : res.qualityScore >= 8
                  ? 1
                  : 0;

              return (
                <article
                  key={meta.id}
                  className={`w-[296px] sm:w-[310px] shrink-0 snap-start rounded-lg border p-4 flex flex-col justify-between gap-3 transition-colors ${
                    isPlayingCard
                      ? 'bg-[#FBF4F0]/55 border-[#C85A32]'
                      : 'bg-white border-[#E6E4DD]'
                  }`}
                >
                  {/* Card Top: Scheme Identity, Audio Quality Rank & Status */}
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[#1A1917] leading-tight">
                          {meta.title}
                        </h3>
                        <p className="text-[11px] font-mono text-[#75736E] mt-0.5">
                          {meta.subtitle}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="flex items-center justify-end gap-1.5 font-mono">
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              rank === 1
                                ? 'text-[#C85A32]'
                                : rank <= 3
                                ? 'text-[#1A1917]'
                                : 'text-[#75736E]'
                            }`}
                          >
                            Rank #{rank}
                          </span>
                          <span className="text-[10px] text-[#75736E]">/ 6</span>
                        </div>
                        <div className="mt-1 flex items-center justify-end gap-1" aria-label={`Audio quality ${res.qualityTier}`}>
                          <span className="text-[10px] font-mono text-[#585651] mr-0.5">
                            {res.qualityTier}
                          </span>
                          {[1, 2, 3, 4, 5].map((barIdx) => (
                            <span
                              key={barIdx}
                              className={`w-1.5 rounded-xs ${
                                barIdx === 1
                                  ? 'h-1.5'
                                  : barIdx === 2
                                  ? 'h-2'
                                  : barIdx === 3
                                  ? 'h-2.5'
                                  : barIdx === 4
                                  ? 'h-3'
                                  : 'h-3.5'
                              } ${
                                barIdx <= filledBars
                                  ? filledBars >= 4
                                    ? 'bg-emerald-600 dark:bg-emerald-400'
                                    : filledBars >= 2
                                    ? 'bg-amber-600 dark:bg-amber-400'
                                    : 'bg-red-600 dark:bg-red-400'
                                  : 'bg-[#E6E4DD]'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Non-hue-only State Readout */}
                    <div
                      className={`flex items-center justify-between gap-2 text-[11px] font-mono font-medium ${
                        res.statusTone === 'alert'
                          ? 'text-red-600 dark:text-red-400'
                          : res.statusTone === 'warn'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        {res.statusTone === 'nominal' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{res.statusLabel}</span>
                      </span>
                      <span className="text-[10px] text-[#75736E] shrink-0 font-normal">
                        {meta.rxType}
                      </span>
                    </div>
                  </div>

                  {/* Play Demodulated CTA */}
                  <button
                    type="button"
                    onClick={() => handleTogglePlay(meta.id)}
                    className={`w-full py-2 px-3 rounded-md text-xs font-mono font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                      isPlayingCard
                        ? 'bg-[#C85A32] text-white'
                        : 'bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] hover:border-[#C85A32]/50'
                    }`}
                  >
                    {isPlayingCard ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Playing · Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current text-[#C85A32]" />
                        <span>Play Demodulated</span>
                      </>
                    )}
                  </button>

                  {/* Compact Waveform / Spectrum Preview */}
                  <div className="space-y-1">
                    <CompactSignalCanvas
                      mode={previewMode}
                      waveform={res.waveformPreview}
                      refWaveform={res.referencePreview}
                      spectrum={res.spectrumDb}
                      refSpectrum={res.refSpectrumDb}
                      accentColor={primaryAccent}
                      isDark={isDark}
                      height={92}
                    />
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#75736E]">
                      <span>{meta.formula}</span>
                      <span>{previewMode === 'waveform' ? 'Dashed: Orig' : 'Line: Orig'}</span>
                    </div>
                  </div>

                  {/* Per-Scheme Interactive Parameter Control */}
                  <div className="pt-2 border-t border-[#E6E4DD] space-y-2">
                    {meta.id === 'cam' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Mod Index (μ)</span>
                          <span className="font-semibold text-[#1A1917] tabular-nums">
                            {schemeParams.cam.modIndex.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.2}
                          max={1.8}
                          step={0.05}
                          value={schemeParams.cam.modIndex}
                          onChange={(e) =>
                            setSchemeParams((p) => ({
                              ...p,
                              cam: { modIndex: parseFloat(e.target.value) },
                            }))
                          }
                          aria-label="CAM modulation index mu"
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    )}

                    {meta.id === 'dsb-sc' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Demod LPF Cutoff</span>
                          <span className="font-semibold text-[#1A1917] tabular-nums">
                            {schemeParams['dsb-sc'].lpfCutoffHz} Hz
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1200}
                          max={4000}
                          step={100}
                          value={schemeParams['dsb-sc'].lpfCutoffHz}
                          onChange={(e) =>
                            setSchemeParams((p) => ({
                              ...p,
                              'dsb-sc': { lpfCutoffHz: parseInt(e.target.value, 10) },
                            }))
                          }
                          aria-label="DSB-SC LPF cutoff frequency"
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    )}

                    {meta.id === 'ssb' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Sideband Filter</span>
                          <span className="font-semibold text-[#1A1917]">
                            {schemeParams.ssb.sideband.toUpperCase()}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
                          {(['usb', 'lsb'] as SsbSidebandMode[]).map((side) => (
                            <button
                              key={side}
                              type="button"
                              onClick={() =>
                                setSchemeParams((p) => ({ ...p, ssb: { sideband: side } }))
                              }
                              className={`py-1 rounded text-[11px] font-mono font-semibold uppercase cursor-pointer transition-colors ${
                                schemeParams.ssb.sideband === side
                                  ? 'bg-white text-[#C85A32] border border-[#C85A32]/35 shadow-2xs'
                                  : 'text-[#585651] hover:text-[#1A1917]'
                              }`}
                            >
                              {side}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {meta.id === 'vsb' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Vestige Ratio (fv/W)</span>
                          <span className="font-semibold text-[#1A1917] tabular-nums">
                            {Math.round(schemeParams.vsb.vestigeRatio * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={0.5}
                          step={0.05}
                          value={schemeParams.vsb.vestigeRatio}
                          onChange={(e) =>
                            setSchemeParams((p) => ({
                              ...p,
                              vsb: { vestigeRatio: parseFloat(e.target.value) },
                            }))
                          }
                          aria-label="VSB vestige ratio"
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    )}

                    {meta.id === 'fm' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Freq Deviation (Δf_dev)</span>
                          <span className="font-semibold text-[#1A1917] tabular-nums">
                            {schemeParams.fm.deviationHz} Hz
                          </span>
                        </div>
                        <input
                          type="range"
                          min={400}
                          max={2800}
                          step={100}
                          value={schemeParams.fm.deviationHz}
                          onChange={(e) =>
                            setSchemeParams((p) => ({
                              ...p,
                              fm: { deviationHz: parseInt(e.target.value, 10) },
                            }))
                          }
                          aria-label="FM frequency deviation"
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    )}

                    {meta.id === 'pm' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono">
                          <span className="text-[#585651]">Phase Sensitivity (kp)</span>
                          <span className="font-semibold text-[#1A1917] tabular-nums">
                            {schemeParams.pm.sensitivityRad.toFixed(1)} rad
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={4.2}
                          step={0.1}
                          value={schemeParams.pm.sensitivityRad}
                          onChange={(e) =>
                            setSchemeParams((p) => ({
                              ...p,
                              pm: { sensitivityRad: parseFloat(e.target.value) },
                            }))
                          }
                          aria-label="PM sensitivity kp"
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    )}

                    {/* Quantitative Comparison Readouts */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10.5px] font-mono tabular-nums">
                      <div className="p-1.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
                        <div className="text-[#75736E]">Corr</div>
                        <div className="font-bold text-[#1A1917]">
                          {res.correlationPct.toFixed(0)}%
                        </div>
                      </div>
                      <div className="p-1.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
                        <div className="text-[#75736E]">NRMSE</div>
                        <div className="font-bold text-[#1A1917]">
                          {res.nrmsePct.toFixed(1)}%
                        </div>
                      </div>
                      <div className="p-1.5 rounded bg-[#FAF9F6] border border-[#E6E4DD]">
                        <div className="text-[#75736E]">Out SNR</div>
                        <div className="font-bold text-[#C85A32]">
                          {res.estimatedSnrDb.toFixed(1)} dB
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* 4. Analytical Comparison Summary (Matching Modules 2.1–2.6) */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 sm:p-5">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] mb-2 flex items-center gap-1.5 font-bold">
              <BookOpen className="w-3.5 h-3.5 text-[#585651]" />
              <span>Demodulation Sensitivity Relations</span>
            </div>
            <div className="text-xs text-[#585651] mb-2 font-medium">
              Coherent Attenuation vs. Angle &amp; Envelope Recovery
            </div>
            <div className="p-3 bg-white rounded border border-[#E6E4DD] text-xs font-semibold text-[#1A1917] overflow-x-auto">
              <MathView
                math={'\\hat{m}_{DSB}(t) = m(t)\\cos(2\\pi\\Delta f t + \\Delta\\theta), \\quad \\hat{m}_{CAM}(t) \\propto |1 + \\mu m(t)|'}
                displayMode={true}
              />
            </div>
          </div>

          <div className="bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] p-4 sm:p-5">
            <div className="text-xs font-mono uppercase tracking-wider text-[#75736E] mb-3 flex items-center gap-1.5 font-bold">
              <Layers className="w-3.5 h-3.5 text-[#585651]" />
              <span>A/B Listening Observations</span>
            </div>
            <ul className="space-y-2.5 text-xs text-[#484642] leading-snug">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1A1917]">90° Phase Error:</strong> DSB-SC collapses into quadrature null while SSB remains intelligible (phase dispersed) and CAM/FM ignore LO phase.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1A1917]">Carrier Offset Δf:</strong> DSB-SC creates tremolo beating, SSB shifts voice pitch linearly, whereas FM DC-blocking absorbs small Δf.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C85A32] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1A1917]">AWGN Noise &amp; Overmodulation:</strong> Wideband FM achieves quieting gain above threshold; CAM distorts whenever μ exceeds 1.0.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Module2_7_AudioComparison;
