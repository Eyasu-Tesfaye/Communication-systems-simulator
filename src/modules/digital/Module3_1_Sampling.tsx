import React, { useState, useMemo } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  SamplingLabParams,
  DEFAULT_SAMPLING_PARAMS,
  SamplingMode,
  TestSignalType,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.1 — Sampling & Aliasing Lab
 * Scaffolded responsive split-workspace shell, state hooks, and canvas containers.
 */
export const Module3_1_Sampling: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[0];
  const [params, setParams] = useState<SamplingLabParams>(DEFAULT_SAMPLING_PARAMS);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const nyquistRateHz = 2 * params.signalFreqHz;
    const isAliasingRaw = params.samplingRateHz < nyquistRateHz;
    const isProtectedByLpf =
      params.antiAliasingLpfEnabled &&
      params.antiAliasingCutoffHz <= params.samplingRateHz / 2 &&
      params.signalFreqHz > params.antiAliasingCutoffHz;

    // Folded apparent alias frequency in [-fs/2, fs/2]
    const fs = Math.max(0.5, params.samplingRateHz);
    const kNearest = Math.round(params.signalFreqHz / fs);
    const aliasFreqHz = Math.abs(params.signalFreqHz - kNearest * fs);
    const oversamplingRatio = params.samplingRateHz / nyquistRateHz;

    return {
      nyquistRateHz,
      isAliasingRaw,
      isProtectedByLpf,
      aliasFreqHz,
      oversamplingRatio,
      samplePeriodMs: (1000 / fs).toFixed(1),
    };
  }, [params]);

  const statusLabel = metrics.isAliasingRaw
    ? metrics.isProtectedByLpf
      ? `Anti-Aliasing LPF Active (Attenuates ${params.signalFreqHz.toFixed(1)} Hz)`
      : `Aliasing Detected · f_alias = ${metrics.aliasFreqHz.toFixed(1)} Hz`
    : `Nyquist Satisfied (${metrics.oversamplingRatio.toFixed(2)}× Nyquist)`;

  const statusTone = metrics.isAliasingRaw
    ? metrics.isProtectedByLpf
      ? 'warning'
      : 'alert'
    : 'nominal';

  const handleReset = () => {
    setParams(DEFAULT_SAMPLING_PARAMS);
    setPlaybackState('paused');
  };

  const controlSidebar = (
    <div className="space-y-3">
      {/* Quick Presets */}
      <div>
        <div className="text-[10px] font-mono uppercase tracking-wider text-[#75736E] font-semibold mb-1.5">
          Nyquist Presets
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              setParams((p) => ({
                ...p,
                signalFreqHz: 4.0,
                samplingRateHz: 14.0,
                antiAliasingLpfEnabled: false,
              }))
            }
            className="px-2 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[11px] font-semibold text-[#1A1917] text-left cursor-pointer truncate"
          >
            01. Safe (fs ≥ 2W)
          </button>
          <button
            type="button"
            onClick={() =>
              setParams((p) => ({
                ...p,
                signalFreqHz: 9.0,
                samplingRateHz: 11.0,
                antiAliasingLpfEnabled: false,
              }))
            }
            className="px-2 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[11px] font-semibold text-[#1A1917] text-left cursor-pointer truncate"
          >
            02. Aliasing (fs &lt; 2W)
          </button>
        </div>
      </div>

      {/* Signal Source & Bandwidth W / f0 */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
        <div className="text-[11px] font-bold text-[#1A1917]">01. Analog Message Source x(t)</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'sine', label: 'Sine f₀' },
              { id: 'multitone', label: '2-Tone' },
              { id: 'sinc-bandlimited', label: 'Sinc BW' },
            ] as Array<{ id: TestSignalType; label: string }>
          ).map((sig) => (
            <button
              key={sig.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, signalType: sig.id }))}
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                params.signalType === sig.id
                  ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {sig.label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="samp-f0" className="text-[#585651] font-medium">
              Signal Freq / BW (W)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.signalFreqHz.toFixed(1)} Hz
            </span>
          </div>
          <input
            id="samp-f0"
            type="range"
            min={1.0}
            max={15.0}
            step={0.5}
            value={params.signalFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, signalFreqHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>
      </div>

      {/* Sampling Rate & Aperture Mode */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Sampler Clock &amp; Hold Mode</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="samp-fs" className="text-[#585651] font-medium">
              Sampling Rate (f_s)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.samplingRateHz.toFixed(1)} Hz
            </span>
          </div>
          <input
            id="samp-fs"
            type="range"
            min={4.0}
            max={40.0}
            step={0.5}
            value={params.samplingRateHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, samplingRateHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div>
          <div className="text-[11px] text-[#585651] font-medium mb-1">Sampling Mode</div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'ideal', label: 'Ideal δ' },
                { id: 'natural', label: 'Natural' },
                { id: 'flat-top', label: 'Flat-Top' },
              ] as Array<{ id: SamplingMode; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setParams((p) => ({ ...p, samplingMode: mode.id }))}
                className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                  params.samplingMode === mode.id
                    ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                    : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {params.samplingMode !== 'ideal' && (
          <div>
            <div className="flex justify-between text-[11px] mb-0.5">
              <label htmlFor="samp-duty" className="text-[#585651] font-medium">
                Aperture Duty (τ / T_s)
              </label>
              <span className="font-mono font-bold text-[#1A1917] tabular-nums">
                {params.dutyCyclePct}%
              </span>
            </div>
            <input
              id="samp-duty"
              type="range"
              min={10}
              max={85}
              step={5}
              value={params.dutyCyclePct}
              onChange={(e) =>
                setParams((p) => ({ ...p, dutyCyclePct: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-[#1A1917] cursor-pointer"
            />
          </div>
        )}
      </div>

      {/* Anti-Aliasing Pre-Filter */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <label className="flex items-center justify-between text-xs font-mono font-semibold text-[#1A1917] cursor-pointer select-none">
          <span>Anti-Aliasing LPF</span>
          <input
            type="checkbox"
            checked={params.antiAliasingLpfEnabled}
            onChange={(e) =>
              setParams((p) => ({ ...p, antiAliasingLpfEnabled: e.target.checked }))
            }
            className="accent-[#059669] w-4 h-4"
          />
        </label>

        {params.antiAliasingLpfEnabled && (
          <div>
            <div className="flex justify-between text-[11px] mb-0.5">
              <label htmlFor="samp-lpf" className="text-[#585651]">
                LPF Cutoff (f_c)
              </label>
              <span className="font-mono font-bold text-[#059669] tabular-nums">
                {params.antiAliasingCutoffHz.toFixed(1)} Hz
              </span>
            </div>
            <input
              id="samp-lpf"
              type="range"
              min={1.0}
              max={20.0}
              step={0.5}
              value={params.antiAliasingCutoffHz}
              onChange={(e) =>
                setParams((p) => ({ ...p, antiAliasingCutoffHz: parseFloat(e.target.value) }))
              }
              className="w-full accent-[#059669] cursor-pointer"
            />
          </div>
        )}

        <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
          <span>Overlay Spectral Replicas</span>
          <input
            type="checkbox"
            checked={params.showSpectralReplicas}
            onChange={(e) =>
              setParams((p) => ({ ...p, showSpectralReplicas: e.target.checked }))
            }
            className="accent-[#C85A32]"
          />
        </label>
      </div>

      {/* Live Telemetry Summary */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Nyquist Rate (2W):</span>
          <span className="font-bold text-[#1A1917] tabular-nums">
            {metrics.nyquistRateHz.toFixed(1)} Hz
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Sample Interval T_s:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">{metrics.samplePeriodMs} ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Apparent Alias f_a:</span>
          <span
            className={`font-bold tabular-nums ${
              metrics.isAliasingRaw && !metrics.isProtectedByLpf
                ? 'text-[#DC2626]'
                : 'text-[#059669]'
            }`}
          >
            {metrics.aliasFreqHz.toFixed(1)} Hz
          </span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold preview painters with full time-domain
  // sampler (ideal delta, natural gated, zero-order flat-top hold) & CTFT
  // periodic replica convolution engine.
  // ============================================================================
  const renderTimeDomainPreview = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 22;
    const plotW = w - padL - padR;
    const midY = padT + (h - padT - padB) / 2;
    const ampPx = (h - padT - padB) * 0.36;
    const durationSec = 1.0;

    // Axes
    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.moveTo(padL, midY);
    ctx.lineTo(w - padR, midY);
    ctx.stroke();

    // Continuous input signal x(t)
    const evalX = (t: number) => {
      if (params.signalType === 'multitone') {
        return 0.65 * Math.cos(2 * Math.PI * params.signalFreqHz * t) +
          0.35 * Math.cos(2 * Math.PI * (params.signalFreqHz * 0.5) * t);
      }
      if (params.signalType === 'sinc-bandlimited') {
        const u = 2 * params.signalFreqHz * (t - 0.5);
        return Math.abs(u) < 1e-4 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
      }
      return Math.cos(2 * Math.PI * params.signalFreqHz * t);
    };

    ctx.strokeStyle = palette.blue;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const t = (i / 240) * durationSec;
      const x = padL + (i / 240) * plotW;
      const y = midY - evalX(t) * ampPx;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Discrete samples / aperture pulses preview
    const Ts = 1 / params.samplingRateHz;
    const tauPx = Math.max(4, (params.dutyCyclePct / 100) * (Ts / durationSec) * plotW);
    for (let n = 0; n * Ts <= durationSec + 1e-6; n++) {
      const tn = n * Ts;
      const val = evalX(tn);
      const sx = padL + (tn / durationSec) * plotW;
      const sy = midY - val * ampPx;

      if (params.samplingMode === 'ideal') {
        ctx.strokeStyle = palette.terracotta;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, midY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.fillStyle = palette.terracotta;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = palette.terracottaSoft;
        ctx.strokeStyle = palette.terracotta;
        ctx.lineWidth = 1.3;
        const barW = Math.min(tauPx, w - padR - sx);
        if (barW > 0) {
          const top = Math.min(midY, sy);
          const barH = Math.abs(sy - midY);
          ctx.fillRect(sx, top, barW, barH);
          ctx.strokeRect(sx, top, barW, barH);
        }
      }
    }

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`TODO: Full ${params.samplingMode} sampler + sinc reconstruction`, padL + 6, padT + 10);
    ctx.textAlign = 'right';
    ctx.fillText('0s → 1.0s', w - padR, h - 6);
  };

  const renderSpectrumPreview = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 22;
    const plotW = w - padL - padR;
    const baseY = h - padB;
    const maxFreq = Math.max(30, params.samplingRateHz * 1.8);
    const freqToX = (f: number) => padL + ((f + maxFreq) / (2 * maxFreq)) * plotW;

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.moveTo(freqToX(0), padT);
    ctx.lineTo(freqToX(0), baseY);
    ctx.stroke();

    // Baseband & Spectral Replicas X(f - k*fs)
    const maxK = params.showSpectralReplicas ? 2 : 0;
    const triangleHalfW = params.signalFreqHz;
    for (let k = -maxK; k <= maxK; k++) {
      const centerF = k * params.samplingRateHz;
      const xL = freqToX(centerF - triangleHalfW);
      const xC = freqToX(centerF);
      const xR = freqToX(centerF + triangleHalfW);
      const peakH = (h - padT - padB) * (k === 0 ? 0.72 : 0.56);

      ctx.strokeStyle = k === 0 ? palette.blue : palette.terracotta;
      ctx.lineWidth = k === 0 ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.max(padL, xL), baseY);
      ctx.lineTo(xC, baseY - peakH);
      ctx.lineTo(Math.min(w - padR, xR), baseY);
      ctx.stroke();
    }

    // Ideal reconstruction / Anti-aliasing LPF cutoff ±fs/2 guides
    const fNyq = params.samplingRateHz / 2;
    ctx.strokeStyle = palette.emerald;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(freqToX(-fNyq), padT);
    ctx.lineTo(freqToX(-fNyq), baseY);
    ctx.moveTo(freqToX(fNyq), padT);
    ctx.lineTo(freqToX(fNyq), baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TODO: Spectral replicas X(f - k·fs) & sinc aperture roll-off', padL + 6, padT + 10);
    ctx.textAlign = 'right';
    ctx.fillText(`±${maxFreq.toFixed(0)} Hz`, w - padR, h - 6);
  };

  const workbenchContent = (
    <div className="space-y-3">
      <DigitalPlotCanvas
        title="Time-Domain Sampled Signal & Reconstruction"
        subtitle={`x(t) vs. x_s(t) (${params.samplingMode})`}
        rightMeta={`W=${params.signalFreqHz.toFixed(1)} Hz · fs=${params.samplingRateHz.toFixed(1)} Hz`}
        heightClass="h-52 sm:h-60"
        ariaLabel="Time-domain sampling and reconstruction canvas"
        deps={[params]}
        isGridVisible={isGridVisible}
        onRenderCanvas={renderTimeDomainPreview}
        footerLegend={
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[#0284C7] font-semibold">— Analog x(t)</span>
              <span className="text-[#C85A32] font-semibold">● Sampled x_s(t)</span>
              <span className="text-[#059669]">- - LPF Envelope</span>
            </div>
            <span className="tabular-nums">f_s / 2W = {metrics.oversamplingRatio.toFixed(2)}×</span>
          </>
        }
      />

      <DigitalPlotCanvas
        title="Sampled Spectrum |X_s(f)| & Spectral Replicas"
        subtitle="Baseband + k·fs replicas vs. ±fs/2 Nyquist boundary"
        rightMeta={metrics.isAliasingRaw ? 'Spectral Overlap' : 'Replica Separation OK'}
        heightClass="h-48 sm:h-56"
        ariaLabel="Sampled signal spectrum and spectral replicas canvas"
        deps={[params]}
        isGridVisible={isGridVisible}
        onRenderCanvas={renderSpectrumPreview}
        footerLegend={
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[#0284C7] font-semibold">▲ Baseband X(f)</span>
              <span className="text-[#C85A32] font-semibold">▲ Replicas X(f - k·fs)</span>
              <span className="text-[#059669] font-semibold">| ±fs/2 Fold Boundary</span>
            </div>
          </>
        }
      />
    </div>
  );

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
      onResetParameters={handleReset}
      controlSidebar={controlSidebar}
      workbenchContent={workbenchContent}
      playbackState={playbackState}
      onPlay={() => setPlaybackState('playing')}
      onPause={() => setPlaybackState('paused')}
      onResetPlayback={handleReset}
      speed={speed}
      onSpeedChange={setSpeed}
      isGridVisible={isGridVisible}
      onToggleGrid={() => setIsGridVisible((v) => !v)}
      isFullscreen={isFullscreen}
      onToggleFullscreen={setIsFullscreen}
      isLiveSimulationReady={false}
      toolbarMeta={`W=${params.signalFreqHz.toFixed(1)}Hz · fs=${params.samplingRateHz.toFixed(1)}Hz · ${params.samplingMode}`}
    />
  );
};

export default Module3_1_Sampling;
