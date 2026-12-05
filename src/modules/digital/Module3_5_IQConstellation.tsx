import React, { useState, useMemo } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  IQConstellationParams,
  DEFAULT_IQ_CONSTELLATION_PARAMS,
  ConstellationScheme,
  getConstellationBitsPerSymbol,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.5 — I/Q Upconversion & Constellation Lab
 * Carrier/symbol/AWGN controls, baseband/passband spectrum containers,
 * interactive I/Q constellation canvas, and spectral efficiency readout.
 */
export const Module3_5_IQConstellation: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[4];
  const [params, setParams] = useState<IQConstellationParams>(DEFAULT_IQ_CONSTELLATION_PARAMS);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const k = getConstellationBitsPerSymbol(params.scheme);
    const M = Math.pow(2, k);
    const bitRateHz = k * params.symbolRateHz;
    const passbandBwHz = params.symbolRateHz * (1 + params.rollOffAlpha);
    const spectralEfficiency = k / (1 + params.rollOffAlpha);
    const isLowSnr = params.awgnEbN0Db < 7;
    return {
      k,
      M,
      bitRateHz,
      passbandBwHz,
      spectralEfficiency,
      isLowSnr,
    };
  }, [params]);

  const idealPoints = useMemo(() => {
    const pts: Array<{ i: number; q: number; label: string }> = [];
    if (params.scheme === 'BPSK') {
      pts.push({ i: -1, q: 0, label: '0' }, { i: 1, q: 0, label: '1' });
    } else if (params.scheme === 'QPSK') {
      const s = Math.SQRT1_2;
      pts.push(
        { i: s, q: s, label: '00' },
        { i: -s, q: s, label: '01' },
        { i: -s, q: -s, label: '11' },
        { i: s, q: -s, label: '10' }
      );
    } else if (params.scheme === '8-PSK') {
      for (let m = 0; m < 8; m++) {
        const ang = (m * Math.PI) / 4;
        pts.push({
          i: Math.cos(ang),
          q: Math.sin(ang),
          label: m.toString(2).padStart(3, '0'),
        });
      }
    } else {
      const levels = [-0.9, -0.3, 0.3, 0.9];
      let idx = 0;
      for (const q of levels) {
        for (const i of levels) {
          pts.push({ i, q, label: idx.toString(2).padStart(4, '0') });
          idx++;
        }
      }
    }
    return pts;
  }, [params.scheme]);

  const handleReset = () => {
    setParams(DEFAULT_IQ_CONSTELLATION_PARAMS);
    setPlaybackState('paused');
  };

  const controlSidebar = (
    <div className="space-y-3">
      {/* Constellation Order Selector */}
      <div className="space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">01. M-ary I/Q Constellation</div>
        <div className="grid grid-cols-2 gap-1">
          {(['BPSK', 'QPSK', '8-PSK', '16-QAM'] as ConstellationScheme[]).map((scheme) => (
            <button
              key={scheme}
              type="button"
              onClick={() => setParams((p) => ({ ...p, scheme }))}
              className={`py-1.5 px-2 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                params.scheme === scheme
                  ? 'bg-[#C85A32] text-white border-[#C85A32] font-bold'
                  : 'bg-[#FAF9F6] border-[#E6E4DD] text-[#585651] hover:text-[#1A1917]'
              }`}
            >
              {scheme}
            </button>
          ))}
        </div>
      </div>

      {/* Carrier, Symbol Rate, Roll-Off */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Upconversion &amp; Symbol Clock</div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="iq-fc" className="text-[#585651] font-medium">
              Carrier Freq (f_c)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.carrierFreqHz} Hz
            </span>
          </div>
          <input
            id="iq-fc"
            type="range"
            min={8}
            max={48}
            step={1}
            value={params.carrierFreqHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, carrierFreqHz: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#C85A32] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="iq-rs" className="text-[#585651] font-medium">
              Symbol Rate (R_s)
            </label>
            <span className="font-mono font-bold text-[#0284C7] tabular-nums">
              {params.symbolRateHz} sym/s
            </span>
          </div>
          <input
            id="iq-rs"
            type="range"
            min={1}
            max={12}
            step={0.5}
            value={params.symbolRateHz}
            onChange={(e) =>
              setParams((p) => ({ ...p, symbolRateHz: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#0284C7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="iq-alpha" className="text-[#585651] font-medium">
              Pulse Roll-Off (α)
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {params.rollOffAlpha.toFixed(2)}
            </span>
          </div>
          <input
            id="iq-alpha"
            type="range"
            min={0.0}
            max={1.0}
            step={0.05}
            value={params.rollOffAlpha}
            onChange={(e) =>
              setParams((p) => ({ ...p, rollOffAlpha: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>
      </div>

      {/* AWGN Channel & Phase Offset */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2">
        <div className="text-[11px] font-bold text-[#1A1917]">03. AWGN Channel &amp; Phase</div>
        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="iq-ebn0" className="text-[#585651] font-medium">
              Channel E_b/N_0
            </label>
            <span className="font-mono font-bold text-[#059669] tabular-nums">
              {params.awgnEbN0Db.toFixed(1)} dB
            </span>
          </div>
          <input
            id="iq-ebn0"
            type="range"
            min={0}
            max={24}
            step={0.5}
            value={params.awgnEbN0Db}
            onChange={(e) =>
              setParams((p) => ({ ...p, awgnEbN0Db: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#059669] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="iq-phi" className="text-[#585651] font-medium">
              Carrier Phase Offset
            </label>
            <span className="font-mono font-bold text-[#D97706] tabular-nums">
              {params.phaseOffsetDeg}°
            </span>
          </div>
          <input
            id="iq-phi"
            type="range"
            min={-45}
            max={45}
            step={1}
            value={params.phaseOffsetDeg}
            onChange={(e) =>
              setParams((p) => ({ ...p, phaseOffsetDeg: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#D97706] cursor-pointer"
          />
        </div>

        <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
          <span>Decision Boundaries</span>
          <input
            type="checkbox"
            checked={params.showDecisionBoundaries}
            onChange={(e) =>
              setParams((p) => ({ ...p, showDecisionBoundaries: e.target.checked }))
            }
            className="accent-[#C85A32]"
          />
        </label>
      </div>

      {/* Spectral Efficiency Readout */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Bit Rate R_b:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">{metrics.bitRateHz.toFixed(1)} bps</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Passband BW:</span>
          <span className="font-bold text-[#C85A32] tabular-nums">
            {metrics.passbandBwHz.toFixed(2)} Hz
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Efficiency η:</span>
          <span className="font-bold text-[#059669] tabular-nums">
            {metrics.spectralEfficiency.toFixed(2)} bps/Hz
          </span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold constellation scatter, baseband/passband
  // spectrum, and I/Q upconverted passband painter with Box-Muller AWGN sampler,
  // interactive constellation symbol injection, and FFT spectral analyzer.
  // ============================================================================
  const renderConstellationCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.min(w, h) * 0.36;

    // Decision axes / boundaries
    ctx.strokeStyle = params.showDecisionBoundaries ? palette.axisMuted : palette.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, cy);
    ctx.lineTo(w - 16, cy);
    ctx.moveTo(cx, 16);
    ctx.lineTo(cx, h - 16);
    ctx.stroke();

    // Unit circle guide
    ctx.strokeStyle = palette.gridMajor;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const sigma = 0.35 * Math.pow(10, -params.awgnEbN0Db / 20);
    const phiRad = (params.phaseOffsetDeg * Math.PI) / 180;
    const cosP = Math.cos(phiRad);
    const sinP = Math.sin(phiRad);

    // Deterministic scatter cloud around rotated constellation points
    idealPoints.forEach((pt, pIdx) => {
      const rotI = pt.i * cosP - pt.q * sinP;
      const rotQ = pt.i * sinP + pt.q * cosP;
      const px = cx + rotI * radius;
      const py = cy - rotQ * radius;

      ctx.fillStyle = palette.blue;
      for (let s = 0; s < 10; s++) {
        const ang = (s * 2.39996 + pIdx * 1.1) % (Math.PI * 2);
        const r = sigma * (0.4 + ((s * 7 + pIdx) % 5) * 0.25) * radius;
        ctx.globalAlpha = 0.42;
        ctx.beginPath();
        ctx.arc(px + Math.cos(ang) * r, py + Math.sin(ang) * r, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = palette.terracotta;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.ink;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pt.label, px, py - 8);
    });

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('I (In-Phase)', w - 14, cy - 6);
    ctx.textAlign = 'left';
    ctx.fillText('Q (Quadrature)', cx + 6, 18);
    ctx.fillText(`TODO: ${params.scheme} I/Q plane`, 10, h - 6);
  };

  const renderSpectraCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 36;
    const padR = 14;
    const plotW = w - padL - padR;
    const bbBaseY = h * 0.44;
    const pbBaseY = h * 0.88;
    const maxF = Math.max(40, params.carrierFreqHz + params.symbolRateHz * 3);
    const fToX = (f: number) => padL + (f / maxF) * plotW;

    // Baseband & Passband Baselines
    ctx.strokeStyle = palette.axisMuted;
    ctx.beginPath();
    ctx.moveTo(padL, bbBaseY);
    ctx.lineTo(w - padR, bbBaseY);
    ctx.moveTo(padL, pbBaseY);
    ctx.lineTo(w - padR, pbBaseY);
    ctx.stroke();

    const drawLobe = (centerF: number, baseY: number, color: string, heightPx: number) => {
      const halfBw = (params.symbolRateHz * (1 + params.rollOffAlpha)) / 2;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 80; i++) {
        const f = centerF - halfBw + (i / 80) * (2 * halfBw);
        if (f < 0 || f > maxF) continue;
        const norm = (f - centerF) / Math.max(0.2, halfBw);
        const mag = Math.max(0, Math.cos((norm * Math.PI) / 2));
        const x = fToX(f);
        const y = baseY - mag * heightPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawLobe(0, bbBaseY, palette.blue, h * 0.28);
    drawLobe(params.carrierFreqHz, pbBaseY, palette.terracotta, h * 0.28);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Baseband |S_BB(f)|', padL, 14);
    ctx.fillText(`Passband |S(f)| centered at fc=${params.carrierFreqHz}Hz`, padL, h * 0.54);
  };

  const workbenchContent = (
    <div className="space-y-3">
      {/* Spectral Efficiency KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Bits / Symbol</div>
          <div className="text-base font-mono font-bold text-[#1A1917] tabular-nums">
            {metrics.k} bits (M={metrics.M})
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Aggregate R_b</div>
          <div className="text-base font-mono font-bold text-[#0284C7] tabular-nums">
            {metrics.bitRateHz.toFixed(1)} bps
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Passband BW</div>
          <div className="text-base font-mono font-bold text-[#C85A32] tabular-nums">
            {metrics.passbandBwHz.toFixed(2)} Hz
          </div>
        </div>
        <div className="bg-white border border-[#E6E4DD] rounded-lg p-3">
          <div className="text-[10px] font-mono uppercase text-[#75736E]">Spectral Eff. η</div>
          <div className="text-base font-mono font-bold text-[#059669] tabular-nums">
            {metrics.spectralEfficiency.toFixed(2)} bps/Hz
          </div>
        </div>
      </div>

      {/* I/Q Constellation Canvas + Baseband/Passband Spectrum */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <DigitalPlotCanvas
          title="Interactive I/Q Constellation Diagram"
          subtitle={`${params.scheme} · θ=${params.phaseOffsetDeg}°`}
          rightMeta={`Eb/N0=${params.awgnEbN0Db.toFixed(1)} dB`}
          heightClass="h-64 sm:h-72"
          ariaLabel="Interactive I/Q constellation scatter diagram"
          deps={[params, idealPoints]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderConstellationCanvas}
        />
        <DigitalPlotCanvas
          title="Baseband vs. Passband Upconversion Spectrum"
          subtitle={`fc=${params.carrierFreqHz}Hz · Rs=${params.symbolRateHz}Hz`}
          heightClass="h-64 sm:h-72"
          ariaLabel="Baseband and passband spectrum comparison canvas"
          deps={[params]}
          isGridVisible={isGridVisible}
          onRenderCanvas={renderSpectraCanvas}
        />
      </div>
    </div>
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={
        metrics.isLowSnr
          ? `High AWGN Dispersion (Eb/N0 = ${params.awgnEbN0Db.toFixed(1)} dB)`
          : `${params.scheme} Upconversion · η = ${metrics.spectralEfficiency.toFixed(2)} bps/Hz`
      }
      statusTone={metrics.isLowSnr ? 'warning' : 'nominal'}
      statusIcon={
        metrics.isLowSnr ? (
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
      toolbarMeta={`${params.scheme} · fc=${params.carrierFreqHz}Hz · η=${metrics.spectralEfficiency.toFixed(2)} bps/Hz`}
    />
  );
};

export default Module3_5_IQConstellation;
