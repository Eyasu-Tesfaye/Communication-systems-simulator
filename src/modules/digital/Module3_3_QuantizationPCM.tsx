import React, { useState, useMemo } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  QuantizationPcmParams,
  DEFAULT_QUANTIZATION_PCM_PARAMS,
  QuantizerLaw,
  QuantizerTreadMode,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.3 — Quantization & PCM Lab
 * Controls for nq, input range, uniform/companded toggle, sample rate,
 * transfer-curve, error/waveform, codeword, SQNR, and PCM bit-rate readouts.
 */
export const Module3_3_QuantizationPCM: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[2];
  const [params, setParams] = useState<QuantizationPcmParams>(DEFAULT_QUANTIZATION_PCM_PARAMS);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const levelsL = Math.pow(2, params.bitDepthNq);
    const deltaV = (2 * params.inputRangeV) / levelsL;
    const theoreticalSqnrDb = 6.02 * params.bitDepthNq + 1.76;
    const pcmBitRateBps = params.bitDepthNq * params.sampleRateHz;
    const isOverloaded = params.signalAmpV > params.inputRangeV;
    return {
      levelsL,
      deltaV,
      theoreticalSqnrDb,
      pcmBitRateBps,
      isOverloaded,
    };
  }, [params]);

  // Quantize helper for scaffold preview & codeword readout
  const quantizeSample = (xRaw: number) => {
    const vmax = params.inputRangeV;
    const xClipped = Math.max(-vmax, Math.min(vmax, xRaw));
    const L = metrics.levelsL;

    // Companding compression u in [-1, 1]
    const norm = xClipped / vmax;
    let compressed = norm;
    if (params.quantizerLaw === 'mu-law') {
      const mu = params.compandingParam;
      compressed = Math.sign(norm) * (Math.log(1 + mu * Math.abs(norm)) / Math.log(1 + mu));
    } else if (params.quantizerLaw === 'a-law') {
      const A = Math.max(1.5, params.compandingParam);
      const absX = Math.abs(norm);
      compressed =
        Math.sign(norm) *
        (absX < 1 / A ? (A * absX) / (1 + Math.log(A)) : (1 + Math.log(A * absX)) / (1 + Math.log(A)));
    }

    const scaled = ((compressed + 1) / 2) * (L - 1);
    const codeIndex = Math.max(0, Math.min(L - 1, Math.round(scaled)));
    const qCompressed = (codeIndex / (L - 1)) * 2 - 1;

    let qExpanded = qCompressed;
    if (params.quantizerLaw === 'mu-law') {
      const mu = params.compandingParam;
      qExpanded = Math.sign(qCompressed) * ((Math.pow(1 + mu, Math.abs(qCompressed)) - 1) / mu);
    } else if (params.quantizerLaw === 'a-law') {
      const A = Math.max(1.5, params.compandingParam);
      const absY = Math.abs(qCompressed);
      const denom = 1 + Math.log(A);
      qExpanded =
        Math.sign(qCompressed) *
        (absY < 1 / denom ? (absY * denom) / A : Math.exp(absY * denom - 1) / A);
    }

    const xQuantized = qExpanded * vmax;
    const codeword = codeIndex.toString(2).padStart(params.bitDepthNq, '0');
    return { xClipped, xQuantized, error: xQuantized - xClipped, codeIndex, codeword };
  };

  const sampleRows = useMemo(() => {
    return Array.from({ length: 6 }, (_, n) => {
      const t = n / params.sampleRateHz;
      const val = params.signalAmpV * Math.sin(2 * Math.PI * params.signalFreqHz * t);
      const q = quantizeSample(val);
      return { n, t, val, ...q };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, metrics.levelsL]);

  const handleReset = () => {
    setParams(DEFAULT_QUANTIZATION_PCM_PARAMS);
    setPlaybackState('paused');
  };

  const controlSidebar = (
    <div className="space-y-3">
      {/* Bit Depth nq */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">01. Quantizer Resolution</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-nq" className="text-[#585651] font-medium">
              Bit Depth (n_q)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.bitDepthNq} bits ({metrics.levelsL} levels)
            </span>
          </div>
          <input
            id="pcm-nq"
            type="range"
            min={2}
            max={8}
            step={1}
            value={params.bitDepthNq}
            onChange={(e) =>
              setParams((p) => ({ ...p, bitDepthNq: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-vmax" className="text-[#585651] font-medium">
              Input Range (±V_max)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              ±{params.inputRangeV.toFixed(1)} V
            </span>
          </div>
          <input
            id="pcm-vmax"
            type="range"
            min={1.0}
            max={5.0}
            step={0.5}
            value={params.inputRangeV}
            onChange={(e) =>
              setParams((p) => ({ ...p, inputRangeV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>
      </div>

      {/* Uniform vs Companded Toggle & Tread Mode */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Companding &amp; Architecture</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'uniform', label: 'Uniform' },
              { id: 'mu-law', label: 'μ-Law' },
              { id: 'a-law', label: 'A-Law' },
            ] as Array<{ id: QuantizerLaw; label: string }>
          ).map((law) => (
            <button
              key={law.id}
              type="button"
              onClick={() =>
                setParams((p) => ({
                  ...p,
                  quantizerLaw: law.id,
                  compandingParam: law.id === 'a-law' ? 87.6 : 255,
                }))
              }
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                params.quantizerLaw === law.id
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {law.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1">
          {(
            [
              { id: 'mid-tread', label: 'Mid-Tread' },
              { id: 'mid-rise', label: 'Mid-Rise' },
            ] as Array<{ id: QuantizerTreadMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, treadMode: mode.id }))}
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
                params.treadMode === mode.id
                  ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* Input Signal & Sample Rate fs */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">03. Input &amp; PCM Sample Clock</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-amp" className="text-[#585651] font-medium">
              Signal Peak (A_m)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.signalAmpV.toFixed(1)} V
            </span>
          </div>
          <input
            id="pcm-amp"
            type="range"
            min={0.2}
            max={5.5}
            step={0.1}
            value={params.signalAmpV}
            onChange={(e) =>
              setParams((p) => ({ ...p, signalAmpV: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pcm-fs" className="text-[#585651] font-medium">
              Sample Rate (f_s)
            </label>
            <span className="font-mono font-bold text-[#059669] tabular-nums">
              {params.sampleRateHz} Hz
            </span>
          </div>
          <input
            id="pcm-fs"
            type="range"
            min={8}
            max={64}
            step={2}
            value={params.sampleRateHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, sampleRateHz: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#059669] cursor-pointer"
          />
        </div>
      </div>

      {/* Live PCM Readouts */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Step Size Δ:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">
            {metrics.deltaV.toFixed(3)} V
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Theo SQNR:</span>
          <span className="font-bold text-[#059669] tabular-nums">
            {metrics.theoreticalSqnrDb.toFixed(2)} dB
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">PCM Bit Rate R_b:</span>
          <span className="font-bold text-[#C85A32] tabular-nums">
            {metrics.pcmBitRateBps} bps
          </span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold transfer curve & waveform/error painters with
  // exact mid-rise / mid-tread staircase, empirical SQNR measurement, and
  // companded bin density visualization.
  // ============================================================================
  const renderTransferCurve = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const pad = 28;
    const size = Math.min(w - pad * 2, h - pad * 2);
    const ox = w / 2;
    const oy = h / 2;
    const half = size / 2;

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox - half, oy);
    ctx.lineTo(ox + half, oy);
    ctx.moveTo(ox, oy - half);
    ctx.lineTo(ox, oy + half);
    ctx.stroke();

    // Ideal y = x diagonal reference
    ctx.strokeStyle = palette.gridMajor;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(ox - half, oy + half);
    ctx.lineTo(ox + half, oy - half);
    ctx.stroke();
    ctx.setLineDash([]);

    // Quantizer Staircase Q(x)
    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const norm = (i / 180) * 2 - 1;
      const xVal = norm * params.inputRangeV;
      const q = quantizeSample(xVal).xQuantized / params.inputRangeV;
      const px = ox + norm * half;
      const py = oy - q * half;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`TODO: ${params.quantizerLaw} (${params.treadMode}) Q(x)`, 10, 14);
  };

  const renderWaveformAndError = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 38;
    const padR = 14;
    const padT = 18;
    const padB = 20;
    const plotW = w - padL - padR;
    const topH = (h - padT - padB) * 0.6;
    const errH = (h - padT - padB) * 0.34;
    const sigMid = padT + topH / 2;
    const errMid = padT + topH + 10 + errH / 2;
    const scaleY = (topH / 2 - 4) / Math.max(params.inputRangeV, params.signalAmpV);

    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, sigMid);
    ctx.lineTo(w - padR, sigMid);
    ctx.moveTo(padL, errMid);
    ctx.lineTo(w - padR, errMid);
    ctx.stroke();

    // Analog curve
    ctx.strokeStyle = palette.blue;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const t = i / 180;
      const val = params.signalAmpV * Math.sin(2 * Math.PI * params.signalFreqHz * t);
      const x = padL + t * plotW;
      const y = sigMid - val * scaleY;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Quantized hold + error stems
    const dt = 1 / params.sampleRateHz;
    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    for (let n = 0; n * dt <= 1.0; n++) {
      const t = n * dt;
      const val = params.signalAmpV * Math.sin(2 * Math.PI * params.signalFreqHz * t);
      const q = quantizeSample(val);
      const x0 = padL + t * plotW;
      const x1 = Math.min(w - padR, padL + (t + dt) * plotW);
      const qY = sigMid - q.xQuantized * scaleY;
      if (n === 0) ctx.moveTo(x0, qY);
      else ctx.lineTo(x0, qY);
      ctx.lineTo(x1, qY);
    }
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TODO: Sampled x(t), Q[x] & Error eq(t)', padL, 14);
  };

  const workbenchContent = (
    <div className="space-y-3">
      {/* KPI Readout Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Levels (2^nq)</div>
          <div className="text-base font-mono font-bold text-[#1A1917] tabular-nums">
            {metrics.levelsL} levels
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Step Size Δ</div>
          <div className="text-base font-mono font-bold text-[#C85A32] tabular-nums">
            {metrics.deltaV.toFixed(3)} V
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Theoretical SQNR</div>
          <div className="text-base font-mono font-bold text-[#059669] tabular-nums">
            {metrics.theoreticalSqnrDb.toFixed(2)} dB
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">PCM Bit Rate (R_b)</div>
          <div className="text-base font-mono font-bold text-[#0284C7] tabular-nums">
            {metrics.pcmBitRateBps} bps
          </div>
        </div>
      </div>

      {/* Transfer Curve + Sampled & Error Plot */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <DigitalPlotCanvas
          title="Quantizer Transfer Curve Q(x)"
          rightMeta={`${params.quantizerLaw} · ${params.treadMode}`}
          heightClass="h-56"
          ariaLabel="Quantizer input-output transfer characteristic curve"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderTransferCurve}
        />
        <DigitalPlotCanvas
          title="Quantized Waveform & Error e_q(t)"
          rightMeta={`±${params.inputRangeV.toFixed(1)}V Rail`}
          heightClass="h-56"
          ariaLabel="Quantized signal and quantization error waveform"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderWaveformAndError}
        />
      </div>

      {/* PCM Binary Codeword Readout Table */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-3.5 shadow-xs space-y-2">
        <div className="flex items-center justify-between border-b border-[#E6E4DD] pb-1.5">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#1A1917]">
            PCM Quantized Sample Codeword Stream
          </h2>
          <span className="text-[11px] font-mono text-[#75736E]">
            {params.bitDepthNq}-bit Binary Encoding
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px] font-mono tabular-nums">
            <thead>
              <tr className="text-[#75736E] border-b border-[#E6E4DD]">
                <th className="py-1.5 pr-3">Sample n</th>
                <th className="py-1.5 pr-3">x(nT_s)</th>
                <th className="py-1.5 pr-3">Q[x]</th>
                <th className="py-1.5 pr-3">Error e_q</th>
                <th className="py-1.5">PCM Codeword</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E4DD]">
              {sampleRows.map((row) => (
                <tr key={row.n}>
                  <td className="py-1.5 pr-3 font-semibold text-[#1A1917]">#{row.n}</td>
                  <td className="py-1.5 pr-3 text-[#0284C7]">{row.val.toFixed(3)} V</td>
                  <td className="py-1.5 pr-3 text-[#C85A32]">{row.xQuantized.toFixed(3)} V</td>
                  <td className="py-1.5 pr-3 text-[#585651]">{row.error.toFixed(3)} V</td>
                  <td className="py-1.5 font-bold text-[#059669]">{row.codeword}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={
        metrics.isOverloaded
          ? `Overload Clipping (A_m > V_max) · SQNR = ${metrics.theoreticalSqnrDb.toFixed(1)} dB`
          : `Granular Region · SQNR = ${metrics.theoreticalSqnrDb.toFixed(1)} dB`
      }
      statusTone={metrics.isOverloaded ? 'alert' : 'nominal'}
      statusIcon={
        metrics.isOverloaded ? (
          <AlertTriangle className="w-3.5 h-3.5" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5" />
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
      toolbarMeta={`nq=${params.bitDepthNq}b · ${params.quantizerLaw} · Rb=${metrics.pcmBitRateBps}bps`}
    />
  );
};

export default Module3_3_QuantizationPCM;
