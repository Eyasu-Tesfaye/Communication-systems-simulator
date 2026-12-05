import React, { useState, useMemo } from 'react';
import { CheckCircle2, Shuffle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  LineCodingParams,
  DEFAULT_LINE_CODING_PARAMS,
  LineCodeFormat,
  PulseShapeType,
  sanitizeBitString,
  generatePrbsString,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.4 — Baseband Line Coding & Pulse Shaping Lab
 * Multi-trace containers for Unipolar NRZ, Polar NRZ, Unipolar RZ, Bipolar AMI, and Manchester,
 * plus rectangular vs. raised-cosine pulse shaping (roll-off α).
 */
export const Module3_4_LineCoding: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[3];
  const [params, setParams] = useState<LineCodingParams>(DEFAULT_LINE_CODING_PARAMS);
  const [rawBitInput, setRawBitInput] = useState<string>(DEFAULT_LINE_CODING_PARAMS.bitSequence);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const bits = sanitizeBitString(params.bitSequence);
    const TbMs = 1000 / Math.max(1, params.bitRateBps);
    const nyquistBwHz = params.bitRateBps / 2;
    const occupiedBwHz =
      params.pulseShape === 'rectangular'
        ? params.bitRateBps
        : nyquistBwHz * (1 + params.rollOffAlpha);
    const onesCount = bits.split('').filter((b) => b === '1').length;
    return {
      bits,
      bitCount: bits.length,
      TbMs,
      nyquistBwHz,
      occupiedBwHz,
      onesRatioPct: Math.round((onesCount / bits.length) * 100),
    };
  }, [params]);

  const handleReset = () => {
    setParams(DEFAULT_LINE_CODING_PARAMS);
    setRawBitInput(DEFAULT_LINE_CODING_PARAMS.bitSequence);
    setPlaybackState('paused');
  };

  const applyBitSequence = (seq: string) => {
    setRawBitInput(seq);
    setParams((p) => ({ ...p, bitSequence: sanitizeBitString(seq, p.bitSequence, 16) }));
  };

  const lineCodeMeta: Array<{ id: LineCodeFormat; label: string; sub: string }> = [
    { id: 'unipolar-nrz', label: 'Unipolar NRZ', sub: '+A / 0' },
    { id: 'polar-nrz', label: 'Polar NRZ', sub: '+A / -A' },
    { id: 'unipolar-rz', label: 'Unipolar RZ', sub: '50% Return' },
    { id: 'bipolar-ami', label: 'Bipolar AMI', sub: '±A Alt / 0' },
    { id: 'manchester', label: 'Manchester', sub: 'Mid-Bit Edge' },
  ];

  const controlSidebar = (
    <div className="space-y-3">
      {/* Bit Sequence Input & Generator */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-[#1A1917]">01. Binary Bit Sequence</span>
          <button
            type="button"
            onClick={() => applyBitSequence(generatePrbsString(10))}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#C85A32] hover:underline cursor-pointer"
          >
            <Shuffle className="w-3 h-3" />
            <span>PRBS</span>
          </button>
        </div>

        <input
          type="text"
          value={rawBitInput}
          maxLength={16}
          onChange={(e) => applyBitSequence(e.target.value)}
          placeholder="e.g. 10110010"
          aria-label="Binary bit sequence input"
          className="w-full px-2.5 py-1.5 rounded border border-[#E6E4DD] bg-[#FAF9F6] font-mono text-xs font-bold tracking-widest text-[#1A1917] focus:outline-none focus:border-[#C85A32]"
        />

        <div className="grid grid-cols-3 gap-1">
          {[
            { label: 'Default', seq: '10110010' },
            { label: 'Run 0s', seq: '10000100' },
            { label: 'Alt 10', seq: '10101010' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyBitSequence(preset.seq)}
              className="py-1 px-1.5 rounded text-[10px] font-mono border border-[#E6E4DD] bg-[#FAF9F6] hover:bg-white text-[#585651] hover:text-[#1A1917] cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pulse Shaping Controls */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Pulse Shaping Filter p(t)</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'rectangular', label: 'Rect' },
              { id: 'raised-cosine', label: 'Raised Cos' },
              { id: 'sinc', label: 'Ideal Sinc' },
            ] as Array<{ id: PulseShapeType; label: string }>
          ).map((shape) => (
            <button
              key={shape.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, pulseShape: shape.id }))}
              className={`py-1 px-1 rounded text-[10.5px] font-mono border transition-colors cursor-pointer truncate ${
                params.pulseShape === shape.id
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {shape.label}
            </button>
          ))}
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="lc-alpha" className="text-[#585651] font-medium">
              Roll-Off Factor (α)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.rollOffAlpha.toFixed(2)}
            </span>
          </div>
          <input
            id="lc-alpha"
            type="range"
            min={0.0}
            max={1.0}
            step={0.05}
            disabled={params.pulseShape !== 'raised-cosine'}
            value={params.rollOffAlpha}
            onChange={(e) =>
              setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer disabled:opacity-50"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="lc-rb" className="text-[#585651] font-medium">
              Bit Rate (R_b)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.bitRateBps} bps
            </span>
          </div>
          <input
            id="lc-rb"
            type="range"
            min={200}
            max={4000}
            step={100}
            value={params.bitRateBps}
            onChange={(e) =>
              setParams((p) => ({ ...p, bitRateBps: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>
      </div>

      {/* Trace Visibility Toggles */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-1.5">
        <div className="text-[11px] font-bold text-[#1A1917]">03. Active Line Code Traces</div>
        {lineCodeMeta.map((code) => (
          <label
            key={code.id}
            className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none"
          >
            <span>{code.label}</span>
            <input
              type="checkbox"
              checked={params.highlightedCodes[code.id]}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  highlightedCodes: {
                    ...p.highlightedCodes,
                    [code.id]: e.target.checked,
                  },
                }))
              }
              className="accent-[#C85A32]"
            />
          </label>
        ))}
      </div>

      {/* Readouts */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Bit Period T_b:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">{metrics.TbMs.toFixed(2)} ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Nyquist B_min:</span>
          <span className="font-bold text-[#0284C7] tabular-nums">{metrics.nyquistBwHz} Hz</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Shaped B_T:</span>
          <span className="font-bold text-[#C85A32] tabular-nums">
            {metrics.occupiedBwHz.toFixed(0)} Hz
          </span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold 5-trace line code waveforms & raised-cosine
  // pulse shaping convolution with exact multi-format encoder + PSD & Eye diagram.
  // ============================================================================
  const renderLineCodesMultiTrace = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const activeCodes = lineCodeMeta.filter((c) => params.highlightedCodes[c.id]);
    const list = activeCodes.length > 0 ? activeCodes : lineCodeMeta;
    const padL = 104;
    const padR = 14;
    const padT = 20;
    const padB = 18;
    const plotW = Math.max(80, w - padL - padR);
    const totalH = Math.max(100, h - padT - padB);
    const gap = 5;
    const laneH = (totalH - gap * (list.length - 1)) / list.length;

    const bits = metrics.bits.split('').map((b) => (b === '1' ? 1 : 0));
    const nBits = bits.length;
    const bitW = plotW / nBits;

    // Bit headers across top
    ctx.fillStyle = palette.ink;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < nBits; i++) {
      ctx.fillText(String(bits[i]), padL + (i + 0.5) * bitW, 13);
    }

    const traceColors = [
      palette.blue,
      palette.terracotta,
      palette.amber,
      palette.emerald,
      palette.slateBlue,
    ];

    list.forEach((code, idx) => {
      const top = padT + idx * (laneH + gap);
      const midY = top + laneH / 2;
      const amp = laneH * 0.34;
      const color = traceColors[idx % traceColors.length];

      ctx.fillStyle = idx % 2 === 0 ? palette.surface : palette.bg;
      ctx.fillRect(4, top, w - 8, laneH);
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.strokeRect(4, top, w - 8, laneH);

      ctx.fillStyle = color;
      ctx.fillRect(6, top + 4, 3, Math.max(8, laneH - 8));
      ctx.textAlign = 'left';
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.fillText(code.label, 14, midY - 1);
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '8.5px "JetBrains Mono", monospace';
      ctx.fillText(code.sub, 14, midY + 9);

      // 0V baseline
      ctx.strokeStyle = palette.gridMajor;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();

      // Encode each bit segment
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.85;
      ctx.beginPath();
      let amiPolarity = 1;
      for (let i = 0; i < nBits; i++) {
        const b = bits[i];
        const x0 = padL + i * bitW;
        const xMid = x0 + bitW / 2;
        const x1 = x0 + bitW;

        let yFirst = midY;
        let ySecond = midY;
        if (code.id === 'unipolar-nrz') {
          yFirst = ySecond = b ? midY - amp : midY;
        } else if (code.id === 'polar-nrz') {
          yFirst = ySecond = b ? midY - amp : midY + amp;
        } else if (code.id === 'unipolar-rz') {
          yFirst = b ? midY - amp : midY;
          ySecond = midY;
        } else if (code.id === 'bipolar-ami') {
          if (b === 1) {
            yFirst = ySecond = midY - amiPolarity * amp;
            amiPolarity *= -1;
          } else {
            yFirst = ySecond = midY;
          }
        } else if (code.id === 'manchester') {
          yFirst = b ? midY - amp : midY + amp;
          ySecond = b ? midY + amp : midY - amp;
        }

        if (i === 0) ctx.moveTo(x0, yFirst);
        else ctx.lineTo(x0, yFirst);
        ctx.lineTo(xMid, yFirst);
        if (ySecond !== yFirst) {
          ctx.lineTo(xMid, ySecond);
        }
        ctx.lineTo(x1, ySecond);
      }
      ctx.stroke();
    });

    // Vertical bit boundary guides
    ctx.save();
    ctx.strokeStyle = palette.axisMuted;
    ctx.setLineDash([2, 3]);
    for (let i = 1; i < nBits; i++) {
      const x = padL + i * bitW;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + totalH);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TODO: Apply raised-cosine convolution + PSD estimator', padL, h - 4);
  };

  const renderPulseShapePreview = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 34;
    const padR = 14;
    const baseY = h * 0.72;
    const plotW = w - padL - padR;
    const amp = h * 0.48;

    ctx.strokeStyle = palette.axisMuted;
    ctx.beginPath();
    ctx.moveTo(padL, baseY);
    ctx.lineTo(w - padR, baseY);
    ctx.moveTo(w / 2, 16);
    ctx.lineTo(w / 2, h - 18);
    ctx.stroke();

    ctx.strokeStyle = palette.terracotta;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const alpha = params.pulseShape === 'sinc' ? 0 : params.rollOffAlpha;
    for (let i = 0; i <= 180; i++) {
      const u = (i / 180) * 6 - 3; // normalized t / Tb in [-3, 3]
      let yNorm = 0;
      if (params.pulseShape === 'rectangular') {
        yNorm = Math.abs(u) <= 0.5 ? 1 : 0;
      } else {
        const sinc = Math.abs(u) < 1e-4 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
        const denom = 1 - Math.pow(2 * alpha * u, 2);
        const rollFactor =
          Math.abs(denom) < 1e-3 ? Math.PI / 4 : Math.cos(Math.PI * alpha * u) / denom;
        yNorm = sinc * rollFactor;
      }
      const x = padL + (i / 180) * plotW;
      const y = baseY - yNorm * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `Pulse p(t): ${params.pulseShape} (α=${params.rollOffAlpha.toFixed(2)})`,
      padL,
      14
    );
  };

  const workbenchContent = (
    <div className="space-y-3">
      <DigitalPlotCanvas
        title="Baseband Line Coding Comparison (5 Formats)"
        subtitle={`Sequence: ${metrics.bits} · ${metrics.bitCount} bits`}
        rightMeta={`Tb=${metrics.TbMs.toFixed(2)} ms · 1s=${metrics.onesRatioPct}%`}
        heightClass="h-[310px] sm:h-[340px]"
        ariaLabel="Multi-trace baseband line coding canvas"
        deps={[params]}
        isGridVisible={isGridVisible}
        onRenderCanvas={renderLineCodesMultiTrace}
      />

      <DigitalPlotCanvas
        title="Pulse Shaping Kernel p(t) & Roll-Off Excess Bandwidth"
        subtitle={`Occupied B_T = ${metrics.occupiedBwHz.toFixed(0)} Hz`}
        heightClass="h-44"
        ariaLabel="Pulse shaping impulse response and raised-cosine roll-off preview"
        deps={[params]}
        isGridVisible={isGridVisible}
        onRenderCanvas={renderPulseShapePreview}
      />
    </div>
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={`${params.pulseShape === 'raised-cosine' ? `RC α=${params.rollOffAlpha.toFixed(2)}` : params.pulseShape} · B_T = ${metrics.occupiedBwHz.toFixed(0)} Hz`}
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
      toolbarMeta={`Bits=${metrics.bits} · Rb=${params.bitRateBps}bps · α=${params.rollOffAlpha.toFixed(2)}`}
    />
  );
};

export default Module3_4_LineCoding;
