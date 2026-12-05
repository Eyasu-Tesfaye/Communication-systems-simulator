import React, { useState, useMemo } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { DIGITAL_MODULES } from '../../data/modules';
import { DigitalLabShell, DigitalPlotCanvas } from './DigitalLabShell';
import {
  DigitalLabProps,
  AnalogPulseParams,
  DEFAULT_ANALOG_PULSE_PARAMS,
  PulseMessageShape,
} from './types';
import { PlaybackState } from '../../components/SimulationToolbar';

/**
 * Module 3.2 — Analog Pulse Modulation Lab
 * Synchronized multi-trace time-axis containers for Message m(t), PAM, PWM, and PPM.
 */
export const Module3_2_PulseModulation: React.FC<DigitalLabProps> = ({
  onNavigateHome,
  onNavigateModule,
}) => {
  const subTopic = DIGITAL_MODULES[1];
  const [params, setParams] = useState<AnalogPulseParams>(DEFAULT_ANALOG_PULSE_PARAMS);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('paused');
  const [speed, setSpeed] = useState<string>('1×');
  const [isGridVisible, setIsGridVisible] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const metrics = useMemo(() => {
    const samplesPerCycle = params.pulseRateHz / Math.max(0.25, params.messageFreqHz);
    const maxDutyDev = params.nominalDutyPct * params.modulationSensitivity * 0.65;
    const isOverModulated =
      params.nominalDutyPct + maxDutyDev > 95 || params.nominalDutyPct - maxDutyDev < 5;
    return {
      samplesPerCycle,
      pulsePeriodMs: (1000 / params.pulseRateHz).toFixed(1),
      isOverModulated,
    };
  }, [params]);

  const handleReset = () => {
    setParams(DEFAULT_ANALOG_PULSE_PARAMS);
    setPlaybackState('paused');
  };

  const controlSidebar = (
    <div className="space-y-3">
      {/* Message Waveform Controls */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-bold text-[#1A1917]">01. Shared Message Signal m(t)</div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'sine', label: 'Sine' },
              { id: 'triangle', label: 'Triangle' },
              { id: 'twotone', label: '2-Tone' },
            ] as Array<{ id: PulseMessageShape; label: string }>
          ).map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => setParams((p) => ({ ...p, messageShape: wf.id }))}
              className={`py-1 px-1.5 rounded text-[10.5px] font-mono border transition-colors cursor-pointer ${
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
            max={4.0}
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
              Message Amplitude (A_m)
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
      </div>

      {/* Pulse Carrier & Timing Sensitivity */}
      <div className="pt-2.5 border-t border-[#E6E4DD] space-y-2.5">
        <div className="text-[11px] font-bold text-[#1A1917]">02. Pulse Clock &amp; Timing</div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-fs" className="text-[#585651] font-medium">
              Pulse Rate (f_s = 1/T_s)
            </label>
            <span className="font-mono font-bold text-[#C85A32] tabular-nums">
              {params.pulseRateHz} Hz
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
            <label htmlFor="pm-duty" className="text-[#585651] font-medium">
              Nominal Duty / Bias
            </label>
            <span className="font-mono font-bold text-[#1A1917] tabular-nums">
              {params.nominalDutyPct}%
            </span>
          </div>
          <input
            id="pm-duty"
            type="range"
            min={20}
            max={70}
            step={5}
            value={params.nominalDutyPct}
            onChange={(e) =>
              setParams((p) => ({ ...p, nominalDutyPct: parseInt(e.target.value, 10) }))
            }
            className="w-full accent-[#1A1917] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-0.5">
            <label htmlFor="pm-sens" className="text-[#585651] font-medium">
              Modulation Sensitivity (k)
            </label>
            <span className="font-mono font-bold text-[#D97706] tabular-nums">
              {params.modulationSensitivity.toFixed(2)}
            </span>
          </div>
          <input
            id="pm-sens"
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={params.modulationSensitivity}
            onChange={(e) =>
              setParams((p) => ({ ...p, modulationSensitivity: parseFloat(e.target.value) }))
            }
            className="w-full accent-[#D97706] cursor-pointer"
          />
        </div>

        <label className="flex items-center justify-between text-[11px] font-mono text-[#585651] cursor-pointer select-none">
          <span>Show T_s Clock Guides</span>
          <input
            type="checkbox"
            checked={params.syncSampleClockOverlay}
            onChange={(e) =>
              setParams((p) => ({ ...p, syncSampleClockOverlay: e.target.checked }))
            }
            className="accent-[#C85A32]"
          />
        </label>
      </div>

      {/* Live Pulse Metrics */}
      <div className="p-2.5 bg-[#FAF9F6] rounded border border-[#E6E4DD] space-y-1 text-[11px] font-mono">
        <div className="flex justify-between">
          <span className="text-[#75736E]">Period T_s:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">{metrics.pulsePeriodMs} ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Pulses / Cycle:</span>
          <span className="font-bold text-[#1A1917] tabular-nums">
            {metrics.samplesPerCycle.toFixed(1)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#75736E]">Frame Margin:</span>
          <span
            className={`font-bold ${metrics.isOverModulated ? 'text-[#D97706]' : 'text-[#059669]'}`}
          >
            {metrics.isOverModulated ? 'Near Saturation' : 'Within Frame'}
          </span>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // TODO: Replace scaffold synchronized multi-trace preview with exact
  // natural/flat-top PAM, trailing-edge PWM ramp comparator, and PPM pulse generator.
  // ============================================================================
  const renderMultiTraceCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: ReturnType<typeof import('../../context/ThemeContext').getCanvasTheme>
  ) => {
    const padL = 94;
    const padR = 14;
    const padT = 8;
    const padB = 22;
    const plotW = Math.max(80, w - padL - padR);
    const totalH = Math.max(120, h - padT - padB);
    const gap = 6;
    const laneH = (totalH - gap * 3) / 4;
    const durationSec = 1.0;

    const lanes = [
      { label: '01 m(t)', sub: 'Message', color: palette.blue },
      { label: '02 PAM', sub: 'Amplitude', color: palette.terracotta },
      { label: '03 PWM', sub: 'Width', color: palette.amber },
      { label: '04 PPM', sub: 'Position', color: palette.emerald },
    ];

    const evalMessage = (t: number) => {
      const p = params.messageFreqHz * t;
      if (params.messageShape === 'triangle') {
        const frac = p - Math.floor(p);
        return params.messageAmpV * (1 - 4 * Math.abs(frac - 0.5));
      }
      if (params.messageShape === 'twotone') {
        return (
          params.messageAmpV *
          (0.65 * Math.sin(2 * Math.PI * p) + 0.35 * Math.sin(4 * Math.PI * p))
        );
      }
      return params.messageAmpV * Math.sin(2 * Math.PI * p);
    };

    lanes.forEach((lane, idx) => {
      const top = padT + idx * (laneH + gap);
      const midY = top + laneH / 2;

      ctx.fillStyle = idx % 2 === 0 ? palette.surface : palette.bg;
      ctx.fillRect(4, top, w - 8, laneH);
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.strokeRect(4, top, w - 8, laneH);

      // Left gutter badge
      ctx.fillStyle = lane.color;
      ctx.fillRect(6, top + 4, 3, laneH - 8);
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(lane.label, 14, midY - 2);
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText(lane.sub, 14, midY + 10);

      // Baseline
      ctx.strokeStyle = palette.gridMajor;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();
    });

    const Ts = 1 / params.pulseRateHz;
    if (params.syncSampleClockOverlay) {
      ctx.save();
      ctx.strokeStyle = palette.axisMuted;
      ctx.setLineDash([3, 3]);
      for (let n = 0; n * Ts <= durationSec; n++) {
        const x = padL + ((n * Ts) / durationSec) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + totalH);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Trace 01: Continuous Message m(t)
    const lane0Mid = padT + laneH / 2;
    const lane0Amp = (laneH / 2 - 6) / Math.max(0.5, params.messageAmpV);
    ctx.strokeStyle = lanes[0].color;
    ctx.lineWidth = 1.85;
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const t = (i / 240) * durationSec;
      const x = padL + (i / 240) * plotW;
      const y = lane0Mid - evalMessage(t) * lane0Amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Traces 02–04: Synchronized PAM, PWM, PPM pulses
    const slotW = (Ts / durationSec) * plotW;
    for (let n = 0; n * Ts < durationSec - 1e-6; n++) {
      const tn = n * Ts;
      const x0 = padL + (tn / durationSec) * plotW;
      const mNorm = Math.max(-1, Math.min(1, evalMessage(tn) / Math.max(0.1, params.messageAmpV)));

      // PAM (lane 1)
      const pamTop = padT + (laneH + gap);
      const pamMid = pamTop + laneH / 2;
      const pamW = Math.max(3, slotW * 0.38);
      const pamH = (laneH / 2 - 6) * (0.5 + 0.45 * mNorm * params.modulationSensitivity);
      ctx.fillStyle = lanes[1].color;
      ctx.fillRect(x0, pamMid - pamH, Math.min(pamW, w - padR - x0), pamH);

      // PWM (lane 2)
      const pwmTop = padT + 2 * (laneH + gap);
      const pwmBase = pwmTop + laneH - 8;
      const dutyFrac = Math.max(
        0.08,
        Math.min(0.92, params.nominalDutyPct / 100 + 0.35 * mNorm * params.modulationSensitivity)
      );
      const pwmW = Math.max(3, slotW * dutyFrac);
      ctx.fillStyle = lanes[2].color;
      ctx.fillRect(x0, pwmTop + 10, Math.min(pwmW, w - padR - x0), pwmBase - (pwmTop + 10));

      // PPM (lane 3)
      const ppmTop = padT + 3 * (laneH + gap);
      const ppmBase = ppmTop + laneH - 8;
      const ppmW = Math.max(3, slotW * 0.14);
      const posFrac = Math.max(
        0.05,
        Math.min(0.84, params.nominalDutyPct / 100 + 0.35 * mNorm * params.modulationSensitivity)
      );
      const px = x0 + posFrac * slotW;
      if (px < w - padR) {
        ctx.fillStyle = lanes[3].color;
        ctx.fillRect(px, ppmTop + 10, Math.min(ppmW, w - padR - px), ppmBase - (ppmTop + 10));
      }
    }

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TODO: Full PAM / PWM / PPM DSP modulator + demodulator loop', padL, h - 6);
    ctx.textAlign = 'right';
    ctx.fillText('Sync Timebase: 0.00s → 1.00s', w - padR, h - 6);
  };

  const workbenchContent = (
    <DigitalPlotCanvas
      title="Synchronized Multi-Trace Analog Pulse Modulator"
      subtitle="Shared Time Axis · m(t), PAM, PWM & PPM"
      rightMeta={`fs=${params.pulseRateHz} Hz · fm=${params.messageFreqHz.toFixed(1)} Hz`}
      heightClass="h-[420px] sm:h-[460px]"
      ariaLabel="Synchronized multi-trace PAM PWM PPM time axis canvas"
      deps={[params]}
      isGridVisible={isGridVisible}
      onRenderCanvas={renderMultiTraceCanvas}
      footerLegend={
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#0284C7] font-semibold">— m(t)</span>
            <span className="text-[#C85A32] font-semibold">■ PAM (Amplitude)</span>
            <span className="text-[#D97706] font-semibold">■ PWM (Duty Width)</span>
            <span className="text-[#059669] font-semibold">■ PPM (Time Shift)</span>
          </div>
        </>
      }
    />
  );

  return (
    <DigitalLabShell
      subTopic={subTopic}
      statusLabel={
        metrics.isOverModulated
          ? 'Pulse Duty Near Frame Saturation'
          : `Synchronized Clock · ${metrics.samplesPerCycle.toFixed(1)} pulses/cycle`
      }
      statusTone={metrics.isOverModulated ? 'warning' : 'nominal'}
      statusIcon={
        metrics.isOverModulated ? (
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
      toolbarMeta={`fs=${params.pulseRateHz}Hz · Duty=${params.nominalDutyPct}% · k=${params.modulationSensitivity.toFixed(2)}`}
    />
  );
};

export default Module3_2_PulseModulation;
