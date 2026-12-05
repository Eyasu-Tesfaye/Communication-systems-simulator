import React, { useState, useMemo } from 'react';
import { CheckCircle2, Shuffle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  BinaryPassbandParams,
  DEFAULT_BINARY_PASSBAND_PARAMS,
  DetectionArchitecture,
  sanitizeBitString,
  generatePrbsString,
  qFunction,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.6 — Binary Passband Lab
 * Bit-sequence, tone spacing (Δf), and SNR/Eb/N0 controls, plus side-by-side
 * containers for BASK/OOK, BFSK, and BPSK waveforms, spectra, detection, and BER curves.
 */
export const Module3_6_BinaryPassband: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[5];
  const [params, setParams] = useState<BinaryPassbandParams>(DEFAULT_BINARY_PASSBAND_PARAMS);
  const [rawBits, setRawBits] = useState<string>(DEFAULT_BINARY_PASSBAND_PARAMS.bitSequence);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const bits = sanitizeBitString(params.bitSequence, '10110100', 12);
    const snrLin = Math.pow(10, params.ebN0Db / 10);
    const berBpsk = qFunction(Math.sqrt(2 * snrLin));
    const berBfsk =
      params.detectionMode === 'coherent'
        ? qFunction(Math.sqrt(snrLin))
        : 0.5 * Math.exp(-0.5 * snrLin);
    const berBask =
      params.detectionMode === 'coherent'
        ? qFunction(Math.sqrt(0.5 * snrLin))
        : 0.5 * Math.exp(-0.25 * snrLin);
    const orthogonalityIndex = (2 * params.bfskToneSpacingHz) / Math.max(0.5, params.bitRateBps);
    return {
      bits,
      berBpsk,
      berBfsk,
      berBask,
      orthogonalityIndex,
    };
  }, [params]);

  const handleReset = () => {
    setParams(DEFAULT_BINARY_PASSBAND_PARAMS);
    setRawBits(DEFAULT_BINARY_PASSBAND_PARAMS.bitSequence);
    setPlaybackState('paused');
  };

  const applyBits = (val: string) => {
    setRawBits(val);
    setParams((p) => ({ ...p, bitSequence: sanitizeBitString(val, p.bitSequence, 12) }));
  };

  const formatBer = (p: number) => (p < 1e-4 ? p.toExponential(2) : p.toFixed(4));

  const controlSidebar = (
    <div className="space-y-3">
      {/* Bit Sequence Input */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-[#1A1917]">01. Bit Sequence Input</span>
          <button
            type="button"
            onClick={() => applyBits(generatePrbsString(8))}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#C85A32] hover:underline cursor-pointer"
          >
            <Shuffle className="w-3 h-3" />
            <span>PRBS</span>
          </button>
        </div>

        <input
          type="text"
          value={rawBits}
          maxLength={12}
          onChange={(e) => applyBits(e.target.value)}
          aria-label="Binary passband input bit sequence"
          className="w-full px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs font-bold tracking-widest text-[#1A1917] focus:outline-none focus:border-[#C85A32]"
        />
      </div>

      {/* Carrier, BFSK Tone Spacing & Bit Rate */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Carrier &amp; Tone Spacing</div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="bp-fc" className="text-[#585651] font-medium">
              Carrier Freq (f_c)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {params.carrierFreqHz} Hz
            </span>
          </div>
          <input
            id="bp-fc"
            type="range"
            min={8}
            max={32}
            step={1}
            value={params.carrierFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, carrierFreqHz: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="bp-df" className="text-[#585651] font-medium">
              BFSK Tone Spacing (Δf)
            </label>
            <span className="font-mono font-bold text-[#D97706] tabular-nums">
              {params.bfskToneSpacingHz.toFixed(1)} Hz
            </span>
          </div>
          <input
            id="bp-df"
            type="range"
            min={1}
            max={12}
            step={0.5}
            value={params.bfskToneSpacingHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, bfskToneSpacingHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#D97706] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="bp-rb" className="text-[#585651] font-medium">
              Bit Rate (R_b = 1/T_b)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.bitRateBps} bps
            </span>
          </div>
          <input
            id="bp-rb"
            type="range"
            min={1}
            max={6}
            step={0.5}
            value={params.bitRateBps}
            onChange={(e) =>
              setParams((p) => ({ ...p, bitRateBps: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>
      </div>

      {/* SNR / Eb/N0 & Detection Architecture */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">03. SNR &amp; Receiver Detection</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="bp-ebn0" className="text-[#585651] font-medium">
              SNR / E_b/N_0
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.ebN0Db.toFixed(1)} dB
            </span>
          </div>
          <input
            id="bp-ebn0"
            type="range"
            min={0}
            max={18}
            step={0.5}
            value={params.ebN0Db}
            onChange={(e) =>
              setParams((p) => ({ ...p, ebN0Db: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-2 gap-1">
          {(['coherent', 'noncoherent'] as DetectionArchitecture[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setParams((p) => ({ ...p, detectionMode: mode }))}
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border capitalize transition-colors cursor-pointer ${
                params.detectionMode === mode
                  ? 'bg-[#1A1917] text-white border-[#1A1917] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
          <span>Show Channel Noise</span>
          <input
            type="checkbox"
            checked={params.showNoiseOverlay}
            onChange={(e) =>
              setParams((p) => ({ ...p, showNoiseOverlay: e.target.checked }))
            }
            className="accent-[#C85A32]"
          />
        </label>
      </div>

      {/* Live BER Comparison Box */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">BASK/OOK BER:</span>
          <span className="font-bold text-[#0284C7] tabular-nums">{formatBer(metrics.berBask)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">BFSK BER:</span>
          <span className="font-bold text-[#D97706] tabular-nums">{formatBer(metrics.berBfsk)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">BPSK BER:</span>
          <span className="font-bold text-[#059669] tabular-nums">{formatBer(metrics.berBpsk)}</span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold BASK/BFSK/BPSK waveform, spectrum, and BER
  // plot painters with full matched-filter / correlator receiver + Monte Carlo BER.
  // ============================================================================
  const drawSchemeWaveform = (
    scheme: 'BASK/OOK' | 'BFSK' | 'BPSK',
    color: string
  ) => (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 12;
    const padR = 12;
    const plotW = w - padL - padR;
    const midY = h / 2;
    const amp = h * 0.32;
    const bits = metrics.bits.split('').map((b) => (b === '1' ? 1 : 0));
    const nBits = bits.length;

    ctx.strokeStyle = palette.gridMajor;
    ctx.beginPath();
    ctx.moveTo(padL, midY);
    ctx.lineTo(w - padR, midY);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const samples = 240;
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const bitIdx = Math.min(nBits - 1, Math.floor(u * nBits));
      const b = bits[bitIdx];
      const tNorm = u * (nBits / params.bitRateBps);
      let yVal = 0;
      if (scheme === 'BASK/OOK') {
        yVal = b ? Math.sin(2 * Math.PI * params.carrierFreqHz * tNorm) : 0;
      } else if (scheme === 'BFSK') {
        const f = b
          ? params.carrierFreqHz + params.bfskToneSpacingHz / 2
          : Math.max(2, params.carrierFreqHz - params.bfskToneSpacingHz / 2);
        yVal = Math.sin(2 * Math.PI * f * tNorm);
      } else {
        yVal = (b ? 1 : -1) * Math.sin(2 * Math.PI * params.carrierFreqHz * tNorm);
      }
      const x = padL + u * plotW;
      const y = midY - yVal * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`TODO: ${scheme} detection`, padL, h - 6);
  };

  const renderBerCurves = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.strokeStyle = palette.axisMuted;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.stroke();

    const drawCurve = (calc: (db: number) => number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const db = (i / 60) * 18;
        const ber = Math.max(1e-6, calc(db));
        const logNorm = (-Math.log10(ber)) / 6; // 10^0 down to 10^-6
        const x = padL + (db / 18) * plotW;
        const y = padT + Math.min(1, Math.max(0, logNorm)) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawCurve((db) => qFunction(Math.sqrt(0.5 * Math.pow(10, db / 10))), palette.blue);
    drawCurve((db) => qFunction(Math.sqrt(Math.pow(10, db / 10))), palette.amber);
    drawCurve((db) => qFunction(Math.sqrt(2 * Math.pow(10, db / 10))), palette.emerald);

    // Current Eb/N0 vertical cursor
    const curX = padL + (params.ebN0Db / 18) * plotW;
    ctx.strokeStyle = palette.terracotta;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, h - padB);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Log10 BER Curves (10⁰ → 10⁻⁶)', padL + 6, 13);
    ctx.textAlign = 'right';
    ctx.fillText(`Operating Eb/N0 = ${params.ebN0Db.toFixed(1)} dB`, w - padR, h - 5);
  };

  const renderSpectraComparison = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 32;
    const padR = 14;
    const baseY = h - 22;
    const plotW = w - padL - padR;
    const maxF = 44;
    const fToX = (f: number) => padL + (f / maxF) * plotW;

    ctx.strokeStyle = palette.axisMuted;
    ctx.beginPath();
    ctx.moveTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.stroke();

    // BPSK single mainlobe + BFSK dual-lobe markers
    const drawBell = (centerF: number, bw: number, color: string, peakPx: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const f = centerF - bw + (i / 60) * 2 * bw;
        if (f < 0 || f > maxF) continue;
        const mag = Math.cos(((f - centerF) / bw) * (Math.PI / 2));
        const x = fToX(f);
        const y = baseY - Math.max(0, mag) * peakPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawBell(params.carrierFreqHz, params.bitRateBps * 2, palette.emerald, h * 0.56);
    drawBell(
      Math.max(2, params.carrierFreqHz - params.bfskToneSpacingHz / 2),
      params.bitRateBps * 1.5,
      palette.amber,
      h * 0.42
    );
    drawBell(
      params.carrierFreqHz + params.bfskToneSpacingHz / 2,
      params.bitRateBps * 1.5,
      palette.amber,
      h * 0.42
    );

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TODO: Passband PSD |S(f)| Overlay', padL, 14);
  };

  const workbenchContent = (
    <div className="space-y-3">
      {/* Side-by-Side Waveform Containers: BASK/OOK, BFSK, BPSK */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <DigitalPlotCanvas
          title="BASK / OOK"
          rightMeta={`BER ${formatBer(metrics.berBask)}`}
          heightClass="h-44"
          ariaLabel="BASK OOK passband waveform container"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={drawSchemeWaveform('BASK/OOK', '#0284C7')}
        />
        <DigitalPlotCanvas
          title="BFSK"
          rightMeta={`Δf=${params.bfskToneSpacingHz.toFixed(1)}Hz`}
          heightClass="h-44"
          ariaLabel="BFSK passband waveform container"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={drawSchemeWaveform('BFSK', '#D97706')}
        />
        <DigitalPlotCanvas
          title="BPSK"
          rightMeta={`BER ${formatBer(metrics.berBpsk)}`}
          heightClass="h-44"
          ariaLabel="BPSK passband waveform container"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={drawSchemeWaveform('BPSK', '#059669')}
        />
      </div>

      {/* Side-by-Side Spectra & Error Performance Containers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <DigitalPlotCanvas
          title="Passband Spectra Comparison"
          subtitle={`BASK / BFSK (Δf=${params.bfskToneSpacingHz}Hz) / BPSK`}
          rightMeta={`2ΔfTb=${metrics.orthogonalityIndex.toFixed(2)}`}
          heightClass="h-52"
          ariaLabel="Passband spectra comparison plot"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderSpectraComparison}
        />
        <DigitalPlotCanvas
          title="AWGN Error Performance (BER vs. Eb/N0)"
          subtitle={`${params.detectionMode} detection`}
          heightClass="h-52"
          ariaLabel="Bit error rate performance curve"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderBerCurves}
        />
      </div>
    </div>
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={`${params.detectionMode} Detection · Eb/N0 = ${params.ebN0Db.toFixed(1)} dB · BPSK BER ${formatBer(metrics.berBpsk)}`}
      statusTone="nominal"
      statusIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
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
      toolbarMeta={`Bits=${metrics.bits} · Δf=${params.bfskToneSpacingHz}Hz · Eb/N0=${params.ebN0Db}dB`}
    />
  );
};

export default Module3_6_BinaryPassband;
