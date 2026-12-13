/**
 * MODULE 3.1 — SAMPLING & ALIASING LAB
 * Matches Module 2.3 (SSB) & 2.4 (VSB) layout and style:
 * - Compact Header with MODULE 3.1 badge, Prev/Next navigation, no long intro box
 * - 3-Tab Row: "Sampling & Nyquist" | "Spectrum & Aliasing" | "Practical Sampling"
 * - One Controls Panel with Defaults button + One Live Readout Card
 * - Proportional responsive plots + KaTeX formula cards
 * - Dark mode & phone-width (375px) compatible with zero horizontal scrolling
 *
 * Strictly scoped to class slides:
 * Uniform sampling x[n] = x(n Ts), fs = 1/Ts; Nyquist fs >= 2W;
 * Spectral copies Xs(f) = fs sum X(f - m fs); aliasing overlap;
 * Undersampling/Nyquist/Oversampling; f_alias = |f0 - fs|;
 * Ideal, natural, flat-top sampling; anti-alias LPF & sample-and-hold.
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  SlidersHorizontal,
  RotateCcw,
  Activity,
  BarChart3,
  Cpu,
} from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { ModuleGlyph } from '../../components/ModuleGlyphs';
import { MathView } from '../../components/MathView';
import { SimulationToolbar, PlaybackState } from '../../components/SimulationToolbar';
import { DigitalLabProps } from './types';
import {
  SamplingTabId,
  SamplingLabConfig,
  DEFAULT_SAMPLING_CONFIG,
  TIME_WINDOW_MS,
  NyquistMessageMode,
  PracticalSamplingType,
  generateNyquistSimulation,
  generateSpectrumSimulation,
  generatePracticalSimulation,
  runSamplingVerificationChecks,
} from './sampling/samplingMathEngine';
import {
  SamplingNyquistSection,
  SpectrumAliasingSection,
  PracticalSamplingSection,
  SamplingVerificationCard,
} from './sampling/SamplingSections';

interface TabMeta {
  id: SamplingTabId;
  label: string;
  icon: React.ReactNode;
}

const TABS: TabMeta[] = [
  {
    id: 'nyquist',
    label: 'Sampling & Nyquist',
    icon: <Activity className="w-3.5 h-3.5" />,
  },
  {
    id: 'spectrum',
    label: 'Spectrum & Aliasing',
    icon: <BarChart3 className="w-3.5 h-3.5" />,
  },
  {
    id: 'practical',
    label: 'Practical Sampling',
    icon: <Cpu className="w-3.5 h-3.5" />,
  },
];

const TEX = {
  f0: 'f_0',
  f2: 'f_2',
  fs: 'f_s',
  W: 'W',
  fc: 'f_c',
  twoW: '2W',
  fsOver2W: 'f_s / (2W)',
  fAlias: 'f_{\\text{alias}}',
  nyquistEq: 'f_s = 2W',
};

function parseSpeedMultiplier(speed: string): number {
  const numeric = parseFloat(speed.replace('×', ''));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

export const Module3_1_Sampling: React.FC<DigitalLabProps> = ({
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[0]; // Module 3.1 Sampling & Aliasing

  const [activeTab, setActiveTab] = useState<SamplingTabId>('nyquist');
  const [config, setConfig] = useState<SamplingLabConfig>(DEFAULT_SAMPLING_CONFIG);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [cursorMs, setCursorMs] = useState<number>(0.25);
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);

  const updateConfig = useCallback((patch: Partial<SamplingLabConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const nyquistSim = useMemo(() => generateNyquistSimulation(config), [config]);
  const spectrumSim = useMemo(() => generateSpectrumSimulation(config), [config]);
  const practicalSim = useMemo(() => generatePracticalSimulation(config), [config]);
  const verificationChecks = useMemo(() => runSamplingVerificationChecks(), []);

  // Escape key exits fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen]);

  // Lock body scroll in fullscreen mode
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Cursor animation loop on Tab 1
  useEffect(() => {
    if (playbackState !== 'playing') {
      lastFrameTimeRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const mult = parseSpeedMultiplier(speed);
    const tick = (now: number) => {
      if (lastFrameTimeRef.current !== null) {
        const dtSec = Math.min(0.08, (now - lastFrameTimeRef.current) / 1000);
        setCursorMs((prev) => {
          const next = prev + dtSec * mult * 0.22;
          return next > TIME_WINDOW_MS ? next % TIME_WINDOW_MS : next;
        });
      }
      lastFrameTimeRef.current = now;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameTimeRef.current = null;
    };
  }, [playbackState, speed]);

  const handlePlay = useCallback(() => {
    setPlaybackState('playing');
  }, []);

  const handlePause = useCallback(() => {
    setPlaybackState('paused');
  }, []);

  const handleResetPlayback = useCallback(() => {
    setPlaybackState('reset');
    setCursorMs(0);
  }, []);

  const handleDefaults = useCallback(() => {
    setConfig(DEFAULT_SAMPLING_CONFIG);
    setCursorMs(0.25);
    setPlaybackState('paused');
  }, []);

  const handleSeekMs = useCallback((tMs: number) => {
    setCursorMs(Math.max(0, Math.min(TIME_WINDOW_MS, tMs)));
  }, []);

  // Unified Left Controls Panel + Live Readout Card
  const renderControlPanel = () => (
    <aside className="bg-white dark:bg-[#1A1917] rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27] p-4 shadow-2xs space-y-4">
      <div className="flex items-center justify-between pb-2.5 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#C85A32]" />
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
            Sampling Controls
          </h2>
        </div>
        <button
          type="button"
          onClick={handleDefaults}
          className="text-[11px] font-mono text-[#75736E] hover:text-[#C85A32] flex items-center gap-1 cursor-pointer"
          title="Restore default Sampling Lab parameters"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Defaults</span>
        </button>
      </div>

      {/* TAB 1 CONTROLS: SAMPLING & NYQUIST */}
      {activeTab === 'nyquist' && (
        <div className="space-y-3">
          {/* Worked Example Presets */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Worked Example Presets
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    messageMode: 'one_tone',
                    f0Khz: 3.0,
                    fsKhz: 8.0,
                  })
                }
                className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                  config.messageMode === 'one_tone' &&
                  Math.abs(config.f0Khz - 3.0) < 0.05 &&
                  Math.abs(config.fsKhz - 8.0) < 0.05
                    ? 'bg-[#FBF4F0] dark:bg-[#C85A32]/20 border-[#C85A32] text-[#C85A32] dark:text-[#E2734A]'
                    : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white'
                }`}
              >
                3 kHz @ 8 kHz
              </button>
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    messageMode: 'one_tone',
                    f0Khz: 3.0,
                    fsKhz: 5.0,
                  })
                }
                className={`py-1.5 px-2 rounded text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                  config.messageMode === 'one_tone' &&
                  Math.abs(config.f0Khz - 3.0) < 0.05 &&
                  Math.abs(config.fsKhz - 5.0) < 0.05
                    ? 'bg-[#FEF2F2] dark:bg-red-950/40 border-[#EF4444]/60 text-[#DC2626] dark:text-red-300'
                    : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white'
                }`}
              >
                3 kHz @ 5 kHz
              </button>
            </div>
          </div>

          {/* Message Type: 1-Tone vs 2-Tone */}
          <div className="pt-2.5 border-t border-[#E6E4DD] dark:border-[#2F2C27] space-y-1.5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#1A1917] dark:text-[#F3F1EA]">
              Message Signal x(t)
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27]">
              {(
                [
                  { id: 'one_tone', label: '1-Tone' },
                  { id: 'two_tone', label: '2-Tone' },
                ] as Array<{ id: NyquistMessageMode; label: string }>
              ).map((m) => {
                const active = config.messageMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateConfig({ messageMode: m.id })}
                    className={`py-1.5 px-2 rounded text-xs font-mono font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1A1917] dark:bg-[#F3F1EA] text-white dark:text-[#1A1917]'
                        : 'text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* f0 slider */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-mono">
              <label htmlFor="samp-f0-tab1" className="text-[#585651] dark:text-[#C0BBB0]">
                Tone Frequency <MathView math={TEX.f0} />
              </label>
              <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                {config.f0Khz.toFixed(1)} kHz
              </span>
            </div>
            <input
              id="samp-f0-tab1"
              type="range"
              min={0.5}
              max={8.0}
              step={0.5}
              value={config.f0Khz}
              onChange={(e) => updateConfig({ f0Khz: parseFloat(e.target.value) })}
              className="w-full accent-[#0284C7] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#75736E]">
              <span>0.5 kHz</span>
              <span>8.0 kHz</span>
            </div>
          </div>

          {/* Second tone slider (2-tone mode) */}
          {config.messageMode === 'two_tone' && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-f2-tab1" className="text-[#585651] dark:text-[#C0BBB0]">
                  Second Tone <MathView math={TEX.f2} />
                </label>
                <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                  {config.f2Khz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-f2-tab1"
                type="range"
                min={0.5}
                max={8.0}
                step={0.5}
                value={config.f2Khz}
                onChange={(e) => updateConfig({ f2Khz: parseFloat(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
            </div>
          )}

          {/* Sampling Rate fs slider */}
          <div className="space-y-1 pt-2 border-t border-[#E6E4DD] dark:border-[#2F2C27]">
            <div className="flex justify-between text-xs font-mono">
              <label htmlFor="samp-fs-tab1" className="text-[#585651] dark:text-[#C0BBB0]">
                Sampling Rate <MathView math={TEX.fs} />
              </label>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {config.fsKhz.toFixed(1)} kHz
              </span>
            </div>
            <input
              id="samp-fs-tab1"
              type="range"
              min={2.0}
              max={20.0}
              step={0.5}
              value={config.fsKhz}
              onChange={(e) => updateConfig({ fsKhz: parseFloat(e.target.value) })}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#75736E]">
              <span>2.0 kHz</span>
              <span>20.0 kHz</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2 CONTROLS: SPECTRUM & ALIASING */}
      {activeTab === 'spectrum' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Sampling Regime Presets
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    spectrumFsKhz: Math.max(2.0, parseFloat((config.bandwidthWKhz * 1.4).toFixed(1))),
                  })
                }
                className={`py-1.5 px-2.5 rounded text-xs font-mono font-semibold border text-left transition-colors cursor-pointer ${
                  spectrumSim.regime === 'undersampled'
                    ? 'bg-[#FEF2F2] dark:bg-red-950/40 border-[#EF4444]/60 text-[#DC2626] dark:text-red-300'
                    : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0]'
                }`}
              >
                Undersampling (fs &lt; 2W)
              </button>
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    spectrumFsKhz: parseFloat((2 * config.bandwidthWKhz).toFixed(1)),
                  })
                }
                className={`py-1.5 px-2.5 rounded text-xs font-mono font-semibold border text-left transition-colors cursor-pointer ${
                  spectrumSim.regime === 'nyquist'
                    ? 'bg-[#FFFBEB] dark:bg-amber-950/40 border-[#D97706]/60 text-[#B45309] dark:text-amber-300'
                    : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0]'
                }`}
              >
                Nyquist (<MathView math={TEX.nyquistEq} />)
              </button>
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    spectrumFsKhz: Math.min(20.0, parseFloat((2 * config.bandwidthWKhz + 3.0).toFixed(1))),
                  })
                }
                className={`py-1.5 px-2.5 rounded text-xs font-mono font-semibold border text-left transition-colors cursor-pointer ${
                  spectrumSim.regime === 'oversampled'
                    ? 'bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#10B981]/60 text-[#059669] dark:text-emerald-300'
                    : 'bg-[#FAF9F6] dark:bg-[#141311] border-[#E6E4DD] dark:border-[#2F2C27] text-[#585651] dark:text-[#C0BBB0]'
                }`}
              >
                Oversampling (fs &gt; 2W)
              </button>
            </div>
          </div>

          <div className="pt-2.5 border-t border-[#E6E4DD] dark:border-[#2F2C27] space-y-3">
            {/* Bandwidth W slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-w-tab2" className="text-[#585651] dark:text-[#C0BBB0]">
                  One-Sided BW <MathView math={TEX.W} />
                </label>
                <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                  {config.bandwidthWKhz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-w-tab2"
                type="range"
                min={1.0}
                max={6.0}
                step={0.5}
                value={config.bandwidthWKhz}
                onChange={(e) => updateConfig({ bandwidthWKhz: parseFloat(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#75736E]">
                <span>1.0 kHz</span>
                <span>6.0 kHz</span>
              </div>
            </div>

            {/* Sampling Rate fs slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-fs-tab2" className="text-[#585651] dark:text-[#C0BBB0]">
                  Sampling Rate <MathView math={TEX.fs} />
                </label>
                <span className="font-bold text-[#C85A32] tabular-nums">
                  {config.spectrumFsKhz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-fs-tab2"
                type="range"
                min={2.0}
                max={20.0}
                step={0.5}
                value={config.spectrumFsKhz}
                onChange={(e) => updateConfig({ spectrumFsKhz: parseFloat(e.target.value) })}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#75736E]">
                <span>2.0 kHz</span>
                <span>20.0 kHz</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3 CONTROLS: PRACTICAL SAMPLING */}
      {activeTab === 'practical' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Sampling Aperture Method
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27]">
              {(
                [
                  { id: 'ideal', label: 'Ideal' },
                  { id: 'natural', label: 'Natural' },
                  { id: 'flat-top', label: 'Flat-top' },
                ] as Array<{ id: PracticalSamplingType; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateConfig({ practicalType: m.id })}
                  className={`py-1.5 px-1 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                    config.practicalType === m.id
                      ? 'bg-[#C85A32] text-white'
                      : 'text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#E6E4DD] dark:border-[#2F2C27] space-y-2.5">
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-fs-tab3" className="text-[#585651] dark:text-[#C0BBB0]">
                  Sampling Rate <MathView math={TEX.fs} />
                </label>
                <span className="font-bold text-[#C85A32] tabular-nums">
                  {config.practicalFsKhz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-fs-tab3"
                type="range"
                min={6.0}
                max={16.0}
                step={0.5}
                value={config.practicalFsKhz}
                onChange={(e) => updateConfig({ practicalFsKhz: parseFloat(e.target.value) })}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-msg-tab3" className="text-[#585651] dark:text-[#C0BBB0]">
                  Message Tone
                </label>
                <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                  {practicalSim.msgFreqKhz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-msg-tab3"
                type="range"
                min={1.0}
                max={4.0}
                step={0.5}
                value={config.practicalMsgKhz}
                onChange={(e) => updateConfig({ practicalMsgKhz: parseFloat(e.target.value) })}
                className="w-full accent-[#0284C7] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs font-mono">
                <label htmlFor="samp-unwanted-tab3" className="text-[#585651] dark:text-[#C0BBB0]">
                  Unwanted Tone (&gt; fs/2)
                </label>
                <span className="font-bold text-[#D97706] dark:text-amber-400 tabular-nums">
                  {practicalSim.unwantedFreqKhz.toFixed(1)} kHz
                </span>
              </div>
              <input
                id="samp-unwanted-tab3"
                type="range"
                min={4.5}
                max={12.0}
                step={0.5}
                value={config.unwantedFreqKhz}
                onChange={(e) => updateConfig({ unwantedFreqKhz: parseFloat(e.target.value) })}
                className="w-full accent-[#D97706] cursor-pointer"
              />
            </div>

            <div className="space-y-1 pt-2 border-t border-[#E6E4DD] dark:border-[#2F2C27]">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[#585651] dark:text-[#C0BBB0]">Anti-alias LPF</span>
                <button
                  type="button"
                  onClick={() => updateConfig({ antiAliasEnabled: !config.antiAliasEnabled })}
                  className={`px-2.5 py-0.5 rounded font-bold border cursor-pointer transition-colors ${
                    config.antiAliasEnabled
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-[#FAF9F6] dark:bg-[#141311] text-[#585651] dark:text-[#C0BBB0] border-[#E6E4DD] dark:border-[#2F2C27]'
                  }`}
                >
                  {config.antiAliasEnabled ? 'On' : 'Off'}
                </button>
              </div>
              {config.antiAliasEnabled && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <label htmlFor="samp-fc-tab3" className="text-[#585651] dark:text-[#C0BBB0]">
                      Cutoff <MathView math={TEX.fc} />
                    </label>
                    <span className="font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
                      {practicalSim.cutoffKhz.toFixed(1)} kHz
                    </span>
                  </div>
                  <input
                    id="samp-fc-tab3"
                    type="range"
                    min={1.0}
                    max={10.0}
                    step={0.5}
                    value={config.antiAliasCutoffKhz}
                    onChange={(e) => updateConfig({ antiAliasCutoffKhz: parseFloat(e.target.value) })}
                    className="w-full accent-[#059669] cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* One Live Signal Readout Card */}
      <div className="p-3 bg-[#FAF9F6] dark:bg-[#141311] rounded-md border border-[#E6E4DD] dark:border-[#2F2C27] space-y-1.5 text-[11px] font-mono">
        <div className="font-bold text-[#1A1917] dark:text-[#F3F1EA] uppercase tracking-wider text-[10px] pb-1 border-b border-[#E6E4DD] dark:border-[#2F2C27]">
          Live Sampling Readout
        </div>

        {activeTab === 'nyquist' && (
          <>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Sample Period Ts:</span>
              <span className="font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
                {nyquistSim.tsMs.toFixed(3)} ms
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">
                Sampling Rate <MathView math={TEX.fs} />:
              </span>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {nyquistSim.fsKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">
                Nyquist Rate <MathView math={TEX.twoW} />:
              </span>
              <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                {nyquistSim.nyquistRateKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Status:</span>
              <span
                className={`font-bold ${
                  nyquistSim.regime === 'undersampled'
                    ? 'text-[#DC2626] dark:text-red-400'
                    : nyquistSim.regime === 'nyquist'
                    ? 'text-[#D97706] dark:text-amber-400'
                    : 'text-[#059669] dark:text-emerald-400'
                }`}
              >
                {nyquistSim.regime === 'undersampled'
                  ? 'Undersampled'
                  : nyquistSim.regime === 'nyquist'
                  ? 'Nyquist'
                  : 'Oversampled'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Data Rate:</span>
              <span className="font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
                {nyquistSim.samplesPerSec.toLocaleString()} samples/s
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">
                Ratio <MathView math={TEX.fsOver2W} />:
              </span>
              <span className="font-bold text-[#C85A32] tabular-nums">
                {nyquistSim.oversamplingRatio.toFixed(2)}×
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Ideal LPF RMSE:</span>
              <span
                className={`font-bold tabular-nums ${
                  nyquistSim.reconstructionRmse > 0.05
                    ? 'text-[#DC2626] dark:text-red-400'
                    : 'text-[#059669] dark:text-emerald-400'
                }`}
              >
                {nyquistSim.reconstructionRmse.toFixed(3)}
              </span>
            </div>
            {nyquistSim.anyAliasing && (
              <div className="flex justify-between pt-1 border-t border-[#E6E4DD] dark:border-[#2F2C27]">
                <span className="text-[#DC2626] dark:text-red-400">
                  <MathView math={TEX.fAlias} />:
                </span>
                <span className="font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                  {(nyquistSim.primaryAlias.isAliased
                    ? nyquistSim.primaryAlias.aliasFreqKhz
                    : nyquistSim.secondAlias?.aliasFreqKhz ?? 0
                  ).toFixed(1)}{' '}
                  kHz
                </span>
              </div>
            )}
          </>
        )}

        {activeTab === 'spectrum' && (
          <>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Edge (fs − W):</span>
              <span className="font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
                {spectrumSim.nearestReplicaLowerEdgeKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Nyquist Rate (2W):</span>
              <span className="font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                {spectrumSim.nyquistRateKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Guard Band (fs − 2W):</span>
              <span
                className={`font-bold tabular-nums ${
                  spectrumSim.guardBandKhz >= 0
                    ? 'text-[#059669] dark:text-emerald-400'
                    : 'text-[#DC2626] dark:text-red-400'
                }`}
              >
                {spectrumSim.guardBandKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Condition:</span>
              <span
                className={`font-bold ${
                  spectrumSim.isAliasing
                    ? 'text-[#DC2626] dark:text-red-400'
                    : 'text-[#059669] dark:text-emerald-400'
                }`}
              >
                {spectrumSim.isAliasing ? 'Aliasing' : 'No aliasing'}
              </span>
            </div>
          </>
        )}

        {activeTab === 'practical' && (
          <>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Method:</span>
              <span className="font-bold text-[#C85A32] capitalize">
                {practicalSim.samplingType}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Nyquist Boundary (fs/2):</span>
              <span className="font-bold text-[#1A1917] dark:text-[#F3F1EA] tabular-nums">
                {practicalSim.nyquistBoundaryKhz.toFixed(1)} kHz
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Unwanted Gain |H|:</span>
              <span
                className={`font-bold tabular-nums ${
                  practicalSim.unwantedStopGain < 0.25
                    ? 'text-[#059669] dark:text-emerald-400'
                    : 'text-[#DC2626] dark:text-red-400'
                }`}
              >
                {practicalSim.unwantedStopGain.toFixed(2)}×
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#75736E]">Aliased Tone:</span>
              <span
                className={`font-bold tabular-nums ${
                  practicalSim.unwantedStopGain * 0.85 > 0.12
                    ? 'text-[#DC2626] dark:text-red-400'
                    : 'text-[#059669] dark:text-emerald-400'
                }`}
              >
                {practicalSim.unwantedStopGain * 0.85 > 0.12
                  ? `${practicalSim.unwantedAlias.aliasFreqKhz.toFixed(1)} kHz`
                  : 'Suppressed'}
              </span>
            </div>
          </>
        )}
      </div>
    </aside>
  );

  // Tab Row (shared across normal and fullscreen modes)
  const renderTabRow = () => (
    <div
      role="tablist"
      aria-label="Sampling lab sections"
      className="flex flex-wrap items-center gap-2 bg-[#FAF9F6] dark:bg-[#141311] p-2 rounded-lg border border-[#E6E4DD] dark:border-[#2F2C27]"
    >
      {TABS.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors cursor-pointer ${
              active
                ? 'bg-[#C85A32] text-white border-[#C85A32] shadow-2xs'
                : 'bg-white dark:bg-[#1A1917] text-[#585651] dark:text-[#C0BBB0] border-[#E6E4DD] dark:border-[#2F2C27] hover:text-[#1A1917] dark:hover:text-white'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderActiveSection = () => {
    switch (activeTab) {
      case 'nyquist':
        return (
          <SamplingNyquistSection
            config={config}
            sim={nyquistSim}
            cursorMs={cursorMs}
            onSeekMs={handleSeekMs}
            isGridVisible={isGridVisible}
          />
        );
      case 'spectrum':
        return <SpectrumAliasingSection sim={spectrumSim} isGridVisible={isGridVisible} />;
      case 'practical':
        return (
          <PracticalSamplingSection
            config={config}
            sim={practicalSim}
            isGridVisible={isGridVisible}
            onUpdateConfig={updateConfig}
          />
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Module Header Bar (Matching Module 2.3 SSB / 2.4 VSB, no long intro box) */}
      <div className="pb-4 border-b border-[#E6E4DD] dark:border-[#2F2C27] flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className="text-xs font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] dark:bg-[#C85A32]/15 px-2 py-0.5 rounded border border-[#C85A32]/25">
              MODULE 3.1
            </span>
            <span className="text-xs text-[#75736E] font-medium font-mono">
              {subTopic.tag}
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1917] dark:text-[#F3F1EA] flex items-center gap-2.5">
            <ModuleGlyph id="sampling" className="w-6 h-6 shrink-0" accent={true} />
            <span>{subTopic.name}</span>
          </h1>
          <p className="mt-1 text-sm text-[#585651] dark:text-[#C0BBB0] max-w-3xl leading-relaxed">
            Uniform sampling, Nyquist criterion, periodic spectral copies, aliasing distortion, and anti-alias filtering.
          </p>
        </div>

        {/* Previous / Next Module Switcher */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigateModule('/am/audio-comparison')}
            className="px-3 py-1.5 border border-[#E6E4DD] dark:border-[#2F2C27] hover:bg-[#FAF9F6] dark:hover:bg-[#24221F] text-xs font-medium text-[#585651] dark:text-[#C0BBB0] hover:text-[#1A1917] dark:hover:text-white rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Previous: Audio Compare (2.7)"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>Audio Compare (2.7)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateModule('/digital/pulse-modulation')}
            className="px-3 py-1.5 border border-[#E6E4DD] dark:border-[#2F2C27] hover:bg-[#FAF9F6] dark:hover:bg-[#24221F] text-xs font-semibold text-[#1A1917] dark:text-[#F3F1EA] hover:border-[#C85A32]/40 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Next: PAM / PWM / PPM (3.2)"
          >
            <span>Next: PAM / PWM / PPM (3.2)</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 2. 3-Tab Navigation Row */}
      {renderTabRow()}

      {/* 3. Main Side-by-Side Interactive Simulator (Sticky Controls + Plots Stage) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-4 min-w-0">
          {renderControlPanel()}
        </div>

        <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-4">
          <SimulationToolbar
            playbackState={playbackState}
            onPlay={handlePlay}
            onPause={handlePause}
            onReset={handleResetPlayback}
            speed={speed}
            onSpeedChange={setSpeed}
            isGridVisible={isGridVisible}
            onToggleGrid={() => setIsGridVisible((g) => !g)}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen((f) => !f)}
            isLiveSimulationReady={true}
          />

          {renderActiveSection()}

          <SamplingVerificationCard checks={verificationChecks} />
        </div>
      </div>

      {/* 4. Fullscreen Split-Pane Workspace Modal */}
      {isFullscreen && (
        <div
          className="fixed inset-0 z-50 bg-[#FAF9F6] dark:bg-[#141311] flex flex-col overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Sampling & Aliasing Lab Fullscreen Workspace"
        >
          <div className="px-4 py-2.5 bg-white dark:bg-[#1A1917] border-b border-[#E6E4DD] dark:border-[#2F2C27] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-mono font-bold tracking-wider text-[#C85A32] bg-[#FBF4F0] dark:bg-[#C85A32]/15 px-2 py-0.5 rounded border border-[#C85A32]/25">
                MODULE 3.1 · SAMPLING
              </span>
              {renderTabRow()}
            </div>

            <SimulationToolbar
              playbackState={playbackState}
              onPlay={handlePlay}
              onPause={handlePause}
              onReset={handleResetPlayback}
              speed={speed}
              onSpeedChange={setSpeed}
              isGridVisible={isGridVisible}
              onToggleGrid={() => setIsGridVisible((g) => !g)}
              isFullscreen={true}
              onToggleFullscreen={() => setIsFullscreen(false)}
              isLiveSimulationReady={true}
            />
          </div>

          <div className="flex-1 overflow-y-auto lg:overflow-hidden p-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:h-full">
              <div className="lg:col-span-4 xl:col-span-3 lg:h-full lg:overflow-y-auto pr-0.5 min-w-0">
                {renderControlPanel()}
              </div>
              <div className="lg:col-span-8 xl:col-span-9 lg:h-full lg:overflow-y-auto pr-0.5 space-y-4 min-w-0">
                {renderActiveSection()}
                <SamplingVerificationCard checks={verificationChecks} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Module3_1_Sampling;
