/**
 * High-DPI Canvas Plot Renderers for Module 3.6:
 * Binary Passband Lab (BASK/OOK, BFSK, BPSK)
 */

import { CanvasThemePalette } from '../../context/ThemeContext';
import {
  BinaryPassbandScheme,
  WaveformViewMode,
  WaveformPulseShape,
  PassbandWaveformResult,
  PassbandSpectrumResult,
  AwgnScatterSample,
  SequenceDetectionItem,
  DetectionAnalytics,
  MonteCarloPoint,
  theoreticalBerBpsk,
  theoreticalBerBfskCoherent,
  theoreticalBerOookCoherent,
} from './binaryPassbandEngine';

const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

// ============================================================================
// Sub-Tab 1, Plot A: Synchronized Time-Domain Waveform Stack
// ============================================================================

export function drawTimeDomainStack(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette,
  waveform: PassbandWaveformResult,
  viewMode: WaveformViewMode,
  carrierAmpV: number,
  pulseShape: WaveformPulseShape
): void {
  const padL = 58;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);
  const nBits = waveform.bits.length;

  const tToX = (t: number) => padL + (t / nBits) * plotW;

  // Vertical dashed bit-interval grid lines across all tracks
  ctx.save();
  ctx.strokeStyle = palette.gridMajor;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  for (let k = 0; k <= nBits; k++) {
    const x = tToX(k);
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, h - padB);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // X-axis bit-interval ticks at bottom
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `9.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  const tickStep = nBits > 12 ? 2 : 1;
  for (let k = 0; k <= nBits; k += tickStep) {
    const x = tToX(k);
    const label = k === 0 ? '0' : k === 1 ? 'Tb' : `${k}Tb`;
    ctx.fillText(label, x, h - 7);
  }

  // Track geometry
  type TrackDef = {
    id: 'nrz' | BinaryPassbandScheme;
    label: string;
    sublabel: string;
    color: string;
    weight: number;
  };

  const tracks: TrackDef[] =
    viewMode === 'all'
      ? [
          { id: 'nrz', label: 'b[k]', sublabel: 'NRZ', color: palette.ink, weight: 0.72 },
          { id: 'bask', label: 'BASK', sublabel: 'OOK', color: palette.blue, weight: 1.05 },
          { id: 'bfsk', label: 'BFSK', sublabel: 'f0/f1', color: palette.amber, weight: 1.05 },
          { id: 'bpsk', label: 'BPSK', sublabel: '0°/180°', color: palette.emerald, weight: 1.05 },
        ]
      : [
          { id: 'nrz', label: 'b[k]', sublabel: 'Baseband NRZ', color: palette.ink, weight: 0.55 },
          viewMode === 'bask'
            ? { id: 'bask', label: 'BASK/OOK', sublabel: 'ON / OFF', color: palette.blue, weight: 1.85 }
            : viewMode === 'bfsk'
            ? { id: 'bfsk', label: 'BFSK', sublabel: 'Const Env', color: palette.amber, weight: 1.85 }
            : { id: 'bpsk', label: 'BPSK', sublabel: '180° Flips', color: palette.emerald, weight: 1.85 },
        ];

  const totalWeight = tracks.reduce((sum, tr) => sum + tr.weight, 0);
  const gap = viewMode === 'all' ? 7 : 12;
  const usableH = plotH - gap * (tracks.length - 1);

  let curY = padT;
  const maxAmp = Math.max(0.5, waveform.maxAmp);

  for (let ti = 0; ti < tracks.length; ti++) {
    const tr = tracks[ti];
    const trackH = (tr.weight / totalWeight) * usableH;
    const topY = curY;
    const botY = curY + trackH;
    const midY = (topY + botY) / 2;

    // Subtle track separator baseline
    if (ti > 0) {
      ctx.strokeStyle = palette.gridMinor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, topY - gap / 2);
      ctx.lineTo(w - padR, topY - gap / 2);
      ctx.stroke();
    }

    // Left track label column
    ctx.fillStyle = tr.color;
    ctx.font = `bold 10px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(tr.label, padL - 7, midY - 1);
    ctx.fillStyle = palette.inkMuted;
    ctx.font = `8.5px ${FONT_MONO}`;
    ctx.fillText(tr.sublabel, padL - 7, midY + 10);

    if (tr.id === 'nrz') {
      const hiY = topY + trackH * 0.22;
      const loY = botY - trackH * 0.18;

      // Baseline at 0
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(padL, loY);
      ctx.lineTo(w - padR, loY);
      ctx.stroke();

      // Shaded fills for '1' bits and crisp centered bit digits
      for (let k = 0; k < nBits; k++) {
        const b = waveform.bits[k];
        const x0 = tToX(k);
        const x1 = tToX(k + 1);
        if (b === 1) {
          ctx.fillStyle = palette.terracottaSoft;
          ctx.fillRect(x0, hiY, x1 - x0, loY - hiY);
        }
        ctx.fillStyle = b === 1 ? palette.terracotta : palette.inkMuted;
        ctx.font = `bold 10.5px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(b), (x0 + x1) / 2, topY + Math.min(12, trackH * 0.34));
      }

      // Crisp NRZ step line
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let k = 0; k < nBits; k++) {
        const y = waveform.bits[k] === 1 ? hiY : loY;
        const x0 = tToX(k);
        const x1 = tToX(k + 1);
        if (k === 0) ctx.moveTo(x0, y);
        else ctx.lineTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
    } else {
      const ampPx = trackH * 0.41;

      // Zero axis line
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();

      // Voltage ticks in single focus mode
      if (viewMode !== 'all') {
        const aPx = (carrierAmpV / maxAmp) * ampPx;
        ctx.strokeStyle = palette.gridMinor;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, midY - aPx);
        ctx.lineTo(w - padR, midY - aPx);
        ctx.moveTo(padL, midY + aPx);
        ctx.lineTo(w - padR, midY + aPx);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = palette.inkMuted;
        ctx.font = `8.5px ${FONT_MONO}`;
        ctx.textAlign = 'left';
        ctx.fillText(`+${carrierAmpV.toFixed(1)}V`, padL + 4, midY - aPx - 3);
        ctx.fillText(`-${carrierAmpV.toFixed(1)}V`, padL + 4, midY + aPx + 10);
      }

      // Constant envelope rails for BFSK
      if (tr.id === 'bfsk') {
        const aPx = (carrierAmpV / maxAmp) * ampPx;
        ctx.save();
        ctx.strokeStyle = palette.amber;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, midY - aPx);
        ctx.lineTo(w - padR, midY - aPx);
        ctx.moveTo(padL, midY + aPx);
        ctx.lineTo(w - padR, midY + aPx);
        ctx.stroke();
        ctx.restore();

        // Subtle f0 / f1 tone labels per bit interval
        if (nBits <= 12) {
          ctx.font = `8.5px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          for (let k = 0; k < nBits; k++) {
            const cx = (tToX(k) + tToX(k + 1)) / 2;
            ctx.fillStyle = waveform.bits[k] === 1 ? palette.amber : palette.inkMuted;
            ctx.fillText(waveform.bits[k] === 1 ? 'f₁' : 'f₀', cx, topY + 9);
          }
        }
      }

      // Subtle envelope dashed guide for BASK when raised-cosine or single-focus
      if (tr.id === 'bask' && (pulseShape === 'rc' || viewMode !== 'all')) {
        ctx.save();
        ctx.strokeStyle = palette.blue;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (let i = 0; i < waveform.tBit.length; i += 2) {
          const x = tToX(waveform.tBit[i]);
          const y = midY - (waveform.baskEnv[i] / maxAmp) * ampPx;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i < waveform.tBit.length; i += 2) {
          const x = tToX(waveform.tBit[i]);
          const y = midY + (waveform.baskEnv[i] / maxAmp) * ampPx;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 180-degree phase reversal markers for BPSK
      if (tr.id === 'bpsk') {
        ctx.save();
        for (const k of waveform.phaseReversalBitIndices) {
          const rx = tToX(k);
          ctx.strokeStyle = palette.terracotta;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(rx, topY + 10);
          ctx.lineTo(rx, botY - 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = palette.terracotta;
          ctx.font = `bold 8.5px ${FONT_MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText('180°', rx, topY + 8.5);
        }
        ctx.restore();
      }

      // Draw modulated passband waveform
      const sig =
        tr.id === 'bask' ? waveform.bask : tr.id === 'bfsk' ? waveform.bfsk : waveform.bpsk;
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = viewMode === 'all' ? 1.45 : 1.75;
      ctx.beginPath();
      for (let i = 0; i < waveform.tBit.length; i++) {
        const x = tToX(waveform.tBit[i]);
        const y = midY - (sig[i] / maxAmp) * ampPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    curY += trackH + gap;
  }
}

// ============================================================================
// Sub-Tab 1, Plot B: Passband Magnitude Spectrum |S(f)|
// ============================================================================

export function drawPassbandSpectrum(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette,
  spec: PassbandSpectrumResult,
  viewMode: WaveformViewMode,
  bfskDeltaFOverRb: number,
  pulseShape: WaveformPulseShape
): void {
  const padL = 44;
  const padR = 16;
  const padT = 22;
  const padB = 28;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);
  const baseY = h - padB;

  const dfToX = (df: number) => padL + ((df + spec.fSpanRb) / (2 * spec.fSpanRb)) * plotW;

  // Normalize vertical scale against max continuous/impulse peak
  let maxVal = 0.01;
  for (let i = 0; i < spec.bpskMag.length; i++) {
    maxVal = Math.max(maxVal, spec.bpskMag[i], spec.bfskMag[i], spec.baskMag[i]);
  }
  maxVal = Math.max(maxVal, spec.baskCarrierImpulseAmp * 1.05);
  const valToY = (v: number) => baseY - (v / maxVal) * (plotH * 0.88);

  // Axes
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, baseY);
  ctx.lineTo(w - padR, baseY);
  ctx.stroke();

  // Subtle vertical carrier fc line
  const fcX = dfToX(0);
  ctx.strokeStyle = palette.gridMajor;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(fcX, padT);
  ctx.lineTo(fcX, baseY);
  ctx.stroke();
  ctx.setLineDash([]);

  // X-axis frequency ticks relative to fc
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `9px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  const maxTick = Math.floor(spec.fSpanRb);
  const stepTick = maxTick >= 5 ? 2 : 1;
  for (let k = -maxTick; k <= maxTick; k += stepTick) {
    const x = dfToX(k);
    ctx.strokeStyle = palette.axisMuted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, baseY + 4);
    ctx.stroke();
    const lbl = k === 0 ? 'f_c' : k > 0 ? `+${k}R_b` : `${k}R_b`;
    ctx.fillStyle = k === 0 ? palette.ink : palette.inkMuted;
    ctx.fillText(lbl, x, baseY + 15);
  }

  // Y-axis label
  ctx.save();
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `9px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText('|S(f)|', padL - 6, padT + 6);
  ctx.fillText('0', padL - 6, baseY + 3);
  ctx.restore();

  const drawCurve = (
    arr: Float64Array,
    color: string,
    lineWidth: number,
    alpha: number,
    fillAlpha: number,
    dashed = false
  ) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i < spec.freqOffsetRb.length; i++) {
      const x = dfToX(spec.freqOffsetRb[i]);
      const y = valToY(arr[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (fillAlpha > 0) {
      ctx.globalAlpha = fillAlpha;
      ctx.fillStyle = color;
      ctx.lineTo(dfToX(spec.freqOffsetRb[spec.freqOffsetRb.length - 1]), baseY);
      ctx.lineTo(dfToX(spec.freqOffsetRb[0]), baseY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  const drawImpulseArrow = (
    df: number,
    amp: number,
    color: string,
    label: string,
    alpha = 1
  ) => {
    if (amp <= 1e-4) return;
    const x = dfToX(df);
    const yTip = valToY(amp);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, yTip + 4);
    ctx.stroke();

    // Arrowhead
    ctx.beginPath();
    ctx.moveTo(x, yTip);
    ctx.lineTo(x - 4, yTip + 7);
    ctx.lineTo(x + 4, yTip + 7);
    ctx.closePath();
    ctx.fill();

    ctx.font = `bold 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 5, Math.max(padT + 8, yTip + 5));
    ctx.restore();
  };

  // Draw curves according to viewMode
  const showAll = viewMode === 'all';
  const focusBask = viewMode === 'bask';
  const focusBfsk = viewMode === 'bfsk';
  const focusBpsk = viewMode === 'bpsk';

  // BFSK Dual Lobes
  drawCurve(
    spec.bfskMag,
    palette.amber,
    focusBfsk ? 2.3 : showAll ? 1.85 : 1.1,
    focusBfsk ? 1 : showAll ? 0.92 : 0.22,
    focusBfsk ? 0.14 : showAll ? 0.06 : 0
  );

  // BPSK Main Lobe
  drawCurve(
    spec.bpskMag,
    palette.emerald,
    focusBpsk ? 2.3 : showAll ? 1.95 : 1.1,
    focusBpsk ? 1 : showAll ? 0.95 : 0.22,
    focusBpsk ? 0.14 : showAll ? 0.07 : 0
  );

  // BASK/OOK Main Lobe + Discrete Carrier Line
  drawCurve(
    spec.baskMag,
    palette.blue,
    focusBask ? 2.3 : showAll ? 1.8 : 1.1,
    focusBask ? 1 : showAll ? 0.9 : 0.22,
    focusBask ? 0.14 : showAll ? 0.05 : 0,
    showAll // subtle dashed continuous lobe in Compare All 3 so BASK & BPSK are both clear
  );

  if (showAll || focusBask) {
    drawImpulseArrow(
      0,
      spec.baskCarrierImpulseAmp,
      palette.blue,
      'BASK Carrier δ(f−f_c)',
      focusBask ? 1 : 0.95
    );
  }

  // BFSK f0 and f1 lobe center markers + 2Δf bracket
  if (showAll || focusBfsk) {
    const x0 = dfToX(-bfskDeltaFOverRb);
    const x1 = dfToX(bfskDeltaFOverRb);
    ctx.save();
    ctx.strokeStyle = palette.amber;
    ctx.fillStyle = palette.amber;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(x0, padT + 12);
    ctx.lineTo(x0, baseY);
    ctx.moveTo(x1, padT + 12);
    ctx.lineTo(x1, baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top span bar between f0 and f1
    const barY = padT + 9;
    ctx.beginPath();
    ctx.moveTo(x0, barY);
    ctx.lineTo(x1, barY);
    ctx.stroke();

    ctx.font = `bold 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('f₀', x0, padT + 6);
    ctx.fillText('f₁', x1, padT + 6);
    if (x1 - x0 > 46) {
      ctx.fillStyle = palette.bg;
      ctx.fillRect((x0 + x1) / 2 - 28, barY - 6, 56, 11);
      ctx.fillStyle = palette.amber;
      ctx.fillText(`2Δf=${(2 * bfskDeltaFOverRb).toFixed(1)}R_b`, (x0 + x1) / 2, barY + 3);
    }
    ctx.restore();
  }

  // BPSK suppressed carrier callout in focused BPSK mode
  if (focusBpsk) {
    ctx.fillStyle = palette.emerald;
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    const note =
      spec.bpskCarrierImpulseAmp < 1e-3
        ? 'Suppressed carrier at f_c (balanced bits)'
        : 'Suppressed carrier (minor bit imbalance residual)';
    ctx.fillText(note, fcX + 6, padT + 12);
  }

  // Pulse shape & bandwidth caption in top-right
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `9px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  const bwLabel =
    viewMode === 'bfsk'
      ? `BFSK BW ≈ ${spec.bwBfskRb.toFixed(2)} R_b`
      : viewMode === 'bask' || viewMode === 'bpsk'
      ? `${pulseShape === 'rect' ? 'Null-to-Null' : 'RC α=0.35'} BW = ${spec.bwBaskBpskRb.toFixed(2)} R_b`
      : `BASK/BPSK: ${spec.bwBaskBpskRb.toFixed(2)}R_b · BFSK: ${spec.bwBfskRb.toFixed(2)}R_b`;
  ctx.fillText(bwLabel, w - padR, padT - 6);
}

// ============================================================================
// Sub-Tab 2, Plot A: Interactive 1D/2D Constellation & Noisy AWGN Scatter
// ============================================================================

export function drawDetectionConstellation(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette,
  scheme: BinaryPassbandScheme,
  samples: AwgnScatterSample[],
  analytics: DetectionAnalytics
): void {
  const padL = 44;
  const padR = 24;
  const padT = 22;
  const padB = 28;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);

  // Choose clean coordinate ranges per scheme
  let xMin = -2.2;
  let xMax = 2.2;
  let yMin = -1.6;
  let yMax = 1.6;

  if (scheme === 'bask') {
    xMin = -0.95;
    xMax = analytics.ookAmpA + 0.95;
    yMin = -1.25;
    yMax = 1.25;
  } else if (scheme === 'bfsk') {
    xMin = -0.75;
    xMax = 1.85;
    yMin = -0.75;
    yMax = 1.85;
  } else {
    // BPSK
    xMin = -2.0;
    xMax = 2.0;
    yMin = -1.35;
    yMax = 1.35;
  }

  // Enforce equal aspect ratio so 45-deg BFSK line & circular AWGN clouds stay geometrically true!
  const spanX = xMax - xMin;
  const spanY = yMax - yMin;
  const scale = Math.min(plotW / spanX, plotH / spanY);
  const usedW = spanX * scale;
  const usedH = spanY * scale;
  const boxL = padL + (plotW - usedW) / 2;
  const boxT = padT + (plotH - usedH) / 2;
  const boxR = boxL + usedW;
  const boxB = boxT + usedH;

  const toX = (xv: number) => boxL + (xv - xMin) * scale;
  const toY = (yv: number) => boxB - (yv - yMin) * scale;

  // Shaded decision regions (very soft subtle tint)
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxL, boxT, usedW, usedH);
  ctx.clip();

  if (scheme === 'bask') {
    const gx = toX(analytics.thresholdValue);
    ctx.fillStyle = palette.blue;
    ctx.globalAlpha = 0.045;
    ctx.fillRect(gx, boxT, boxR - gx, usedH);
  } else if (scheme === 'bpsk') {
    const gx = toX(0);
    ctx.fillStyle = palette.emerald;
    ctx.globalAlpha = 0.045;
    ctx.fillRect(gx, boxT, boxR - gx, usedH);
  } else {
    // BFSK upper-left triangle (y1 > y0 => bit 1)
    ctx.fillStyle = palette.amber;
    ctx.globalAlpha = 0.05;
    ctx.beginPath();
    ctx.moveTo(toX(xMin), toY(xMin));
    ctx.lineTo(toX(xMax), toY(xMax));
    ctx.lineTo(boxL, boxT);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Plot frame border
  ctx.strokeStyle = palette.gridMajor;
  ctx.lineWidth = 1;
  ctx.strokeRect(boxL, boxT, usedW, usedH);

  // Coordinate Axes (x = 0 and y = 0)
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1;
  const zeroX = toX(0);
  const zeroY = toY(0);
  if (zeroX >= boxL && zeroX <= boxR) {
    ctx.beginPath();
    ctx.moveTo(zeroX, boxT);
    ctx.lineTo(zeroX, boxB);
    ctx.stroke();
  }
  if (zeroY >= boxT && zeroY <= boxB) {
    ctx.beginPath();
    ctx.moveTo(boxL, zeroY);
    ctx.lineTo(boxR, zeroY);
    ctx.stroke();
  }

  // Decision Boundary Line (dashed terracotta)
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxL, boxT, usedW, usedH);
  ctx.clip();
  ctx.strokeStyle = palette.terracotta;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  if (scheme === 'bask') {
    const gx = toX(analytics.thresholdValue);
    ctx.moveTo(gx, boxT);
    ctx.lineTo(gx, boxB);
  } else if (scheme === 'bpsk') {
    ctx.moveTo(zeroX, boxT);
    ctx.lineTo(zeroX, boxB);
  } else {
    // Diagonal 45° line y1 = y0
    const dMin = Math.max(xMin, yMin);
    const dMax = Math.min(xMax, yMax);
    ctx.moveTo(toX(dMin), toY(dMin));
    ctx.lineTo(toX(dMax), toY(dMax));
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Decision Boundary Label & Region Annotations
  ctx.font = `bold 9.5px ${FONT_MONO}`;
  if (scheme === 'bask') {
    const gx = toX(analytics.thresholdValue);
    ctx.fillStyle = palette.terracotta;
    ctx.textAlign = 'center';
    const frac = analytics.thresholdValue / analytics.ookAmpA;
    ctx.fillText(`γ = ${frac.toFixed(2)}A`, gx, boxT - 6);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('Decide b̂=0', boxL + 6, boxT + 13);
    ctx.textAlign = 'right';
    ctx.fillText('Decide b̂=1', boxR - 6, boxT + 13);
  } else if (scheme === 'bpsk') {
    ctx.fillStyle = palette.terracotta;
    ctx.textAlign = 'center';
    ctx.fillText('Boundary y = 0', zeroX, boxT - 6);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('Decide b̂=1', boxL + 6, boxT + 13);
    ctx.textAlign = 'right';
    ctx.fillText('Decide b̂=0', boxR - 6, boxT + 13);
  } else {
    ctx.fillStyle = palette.terracotta;
    ctx.textAlign = 'right';
    ctx.fillText('45° Boundary (y₁ = y₀)', boxR - 4, boxT - 6);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = `9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('Decide b̂=1 (Tone f₁)', boxL + 6, boxT + 13);
    ctx.textAlign = 'right';
    ctx.fillText('Decide b̂=0 (Tone f₀)', boxR - 6, boxB - 7);
  }

  // Plot Noisy Received Samples (clipped to plot box)
  const nominalColor =
    scheme === 'bask' ? palette.blue : scheme === 'bpsk' ? palette.emerald : palette.amber;

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxL, boxT, usedW, usedH);
  ctx.clip();

  // Pass 1: Correct samples
  for (const s of samples) {
    if (s.isError) continue;
    const px = toX(s.x);
    const py = toY(s.y);
    ctx.fillStyle = s.bit === 1 ? nominalColor : palette.slateBlue;
    ctx.globalAlpha = 0.48;
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pass 2: Error samples (red filled circle + crisp × cross for color-blind accessibility)
  ctx.globalAlpha = 0.92;
  for (const s of samples) {
    if (!s.isError) continue;
    const px = toX(s.x);
    const py = toY(s.y);
    ctx.fillStyle = palette.red;
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.halo;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px - 2, py - 2);
    ctx.lineTo(px + 2, py + 2);
    ctx.moveTo(px + 2, py - 2);
    ctx.lineTo(px - 2, py + 2);
    ctx.stroke();
  }
  ctx.restore();

  // Ideal Constellation Points + d_min distance indicator
  const drawIdealPoint = (
    ix: number,
    iy: number,
    coordLabel: string,
    bitLabel: string,
    color: string,
    labelAbove = false
  ) => {
    const px = toX(ix);
    const py = toY(iy);

    // 1-sigma AWGN contour ring around ideal point
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(px, py, analytics.noiseSigma * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = palette.halo;
    ctx.beginPath();
    ctx.arc(px, py, 6.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, 4.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.ink;
    ctx.font = `bold 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    const yOff = labelAbove ? -12 : 16;
    ctx.fillText(`${bitLabel} ${coordLabel}`, px, py + yOff);
  };

  if (scheme === 'bask') {
    drawIdealPoint(0, 0, '(0, 0)', 'b=0', palette.slateBlue, false);
    drawIdealPoint(analytics.ookAmpA, 0, '(+A, 0)', 'b=1', palette.blue, false);

    // d_min bracket below axis
    const yBr = Math.min(boxB - 14, zeroY + 32);
    ctx.strokeStyle = palette.inkSecondary;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(toX(0), yBr);
    ctx.lineTo(toX(analytics.ookAmpA), yBr);
    ctx.stroke();
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = `8.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('d_min = A = √(2E_b)', (toX(0) + toX(analytics.ookAmpA)) / 2, yBr + 10);
  } else if (scheme === 'bpsk') {
    drawIdealPoint(-1, 0, '(-√E_b, 0)', 'b=1', palette.emerald, false);
    drawIdealPoint(1, 0, '(+√E_b, 0)', 'b=0', palette.slateBlue, false);

    const yBr = Math.min(boxB - 14, zeroY + 32);
    ctx.strokeStyle = palette.inkSecondary;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(toX(-1), yBr);
    ctx.lineTo(toX(1), yBr);
    ctx.stroke();
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = `8.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('d_min = 2√E_b (Antipodal)', zeroX, yBr + 10);
  } else {
    drawIdealPoint(1, 0, '(√E_b, 0)', 'b=0', palette.slateBlue, false);
    drawIdealPoint(0, 1, '(0, √E_b)', 'b=1', palette.amber, true);

    // Diagonal d_min line between (1,0) and (0,1)
    ctx.save();
    ctx.strokeStyle = palette.inkSecondary;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(toX(1), toY(0));
    ctx.lineTo(toX(0), toY(1));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = `8.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('d_min = √(2E_b)', toX(0.54) + 5, toY(0.54) - 2);
  }

  // Axis Titles outside box
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = `bold 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  const xAxisTitle =
    scheme === 'bfsk'
      ? 'Correlator Tone f₀ Axis (φ₀)'
      : scheme === 'bask'
      ? 'In-Phase Matched Filter Output z (I)'
      : 'In-Phase Decision Variable y (I)';
  ctx.fillText(xAxisTitle, (boxL + boxR) / 2, h - 7);

  ctx.save();
  ctx.translate(13, (boxT + boxB) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText(scheme === 'bfsk' ? 'Correlator Tone f₁ (φ₁)' : 'Quadrature (Q)', 0, 0);
  ctx.restore();
}

// ============================================================================
// Sub-Tab 2, Plot B: Matched-Filter Decision Statistic Plot
// ============================================================================

export function drawDecisionStatisticStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette,
  scheme: BinaryPassbandScheme,
  items: SequenceDetectionItem[],
  analytics: DetectionAnalytics
): void {
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 22;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(50, h - padT - padB);
  const n = Math.max(1, items.length);

  // Determine symmetric/clean vertical range
  let yMin = -2.0;
  let yMax = 2.0;
  if (scheme === 'bask') {
    yMin = -0.8;
    yMax = analytics.ookAmpA + 0.9;
  } else if (scheme === 'bfsk') {
    yMin = -2.2;
    yMax = 2.2;
  }
  for (const it of items) {
    yMin = Math.min(yMin, it.decisionStat - 0.35);
    yMax = Math.max(yMax, it.decisionStat + 0.35);
  }

  const valToY = (v: number) => padT + ((yMax - v) / (yMax - yMin)) * plotH;
  const idxToX = (k: number) => padL + ((k + 0.5) / n) * plotW;

  // Vertical bit slot dividers
  ctx.strokeStyle = palette.gridMinor;
  ctx.lineWidth = 1;
  for (let k = 0; k <= n; k++) {
    const x = padL + (k / n) * plotW;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, h - padB);
    ctx.stroke();
  }

  // Ideal reference levels
  const idealLevels =
    scheme === 'bask'
      ? [
          { v: analytics.ookAmpA, lbl: '+A (1)' },
          { v: 0, lbl: '0 (0)' },
        ]
      : scheme === 'bpsk'
      ? [
          { v: 1, lbl: '+√Eb (0)' },
          { v: -1, lbl: '-√Eb (1)' },
        ]
      : [
          { v: 1, lbl: '+√Eb (1)' },
          { v: -1, lbl: '-√Eb (0)' },
        ];

  ctx.save();
  ctx.strokeStyle = palette.gridMajor;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.font = `8.5px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  for (const lv of idealLevels) {
    const y = valToY(lv.v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillStyle = palette.inkMuted;
    ctx.fillText(lv.lbl, padL - 5, y + 3);
  }
  ctx.restore();

  // Decision threshold dashed line
  const thrY = valToY(analytics.thresholdValue);
  ctx.save();
  ctx.strokeStyle = palette.terracotta;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, thrY);
  ctx.lineTo(w - padR, thrY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = palette.terracotta;
  ctx.font = `bold 8.5px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(scheme === 'bask' ? 'γ' : '0', padL - 5, thrY + 3);
  ctx.restore();

  // Sampled decision variable stems & markers
  const schemeColor =
    scheme === 'bask' ? palette.blue : scheme === 'bpsk' ? palette.emerald : palette.amber;

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const x = idxToX(k);
    const y = valToY(it.decisionStat);

    if (it.isError) {
      // Soft red column highlight for bit error
      ctx.fillStyle = palette.red;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(padL + (k / n) * plotW, padT, plotW / n, plotH);
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = it.isError ? palette.red : schemeColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, thrY);
    ctx.lineTo(x, y);
    ctx.stroke();

    ctx.fillStyle = it.isError ? palette.red : schemeColor;
    ctx.beginPath();
    ctx.arc(x, y, it.isError ? 4.8 : 4, 0, Math.PI * 2);
    ctx.fill();

    if (it.isError) {
      ctx.strokeStyle = palette.halo;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 2.2, y - 2.2);
      ctx.lineTo(x + 2.2, y + 2.2);
      ctx.moveTo(x + 2.2, y - 2.2);
      ctx.lineTo(x - 2.2, y + 2.2);
      ctx.stroke();
    }

    // Index label along bottom
    ctx.fillStyle = it.isError ? palette.red : palette.inkMuted;
    ctx.font = `${it.isError ? 'bold ' : ''}9px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`k=${k}`, x, h - 6);
  }
}

// ============================================================================
// Sub-Tab 3, Plot A: Semi-Logarithmic Waterfall BER Chart
// ============================================================================

export function drawBerWaterfallChart(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette,
  ebN0Db: number,
  showBfsk: boolean,
  showOok: boolean,
  showGainCallout: boolean,
  monteCarloPoints: MonteCarloPoint[]
): void {
  const padL = 52;
  const padR = 20;
  const padT = 22;
  const padB = 32;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(80, h - padT - padB);

  const minDb = 0;
  const maxDb = 12;
  const minExp = -6; // 10^-6
  const maxExp = 0; // 10^0

  const dbToX = (db: number) => padL + ((db - minDb) / (maxDb - minDb)) * plotW;
  const berToY = (ber: number) => {
    const clamped = Math.max(1e-6, Math.min(1, ber));
    const logVal = Math.log10(clamped);
    return padT + ((maxExp - logVal) / (maxExp - minExp)) * plotH;
  };

  // Logarithmic horizontal gridlines (10^0 down to 10^-6)
  ctx.font = `9px ${FONT_MONO}`;
  for (let exp = maxExp; exp >= minExp; exp--) {
    const y = padT + ((maxExp - exp) / (maxExp - minExp)) * plotH;
    ctx.strokeStyle = palette.gridMajor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();

    // Minor log subdivisions (2, 5)
    if (exp > minExp) {
      ctx.strokeStyle = palette.gridMinor;
      ctx.lineWidth = 0.7;
      for (const mult of [2, 5]) {
        const ySub = berToY(mult * Math.pow(10, exp - 1));
        ctx.beginPath();
        ctx.moveTo(padL, ySub);
        ctx.lineTo(w - padR, ySub);
        ctx.stroke();
      }
    }

    // Y-axis superscript label
    ctx.fillStyle = palette.inkSecondary;
    ctx.textAlign = 'right';
    const supMap: Record<number, string> = {
      0: '10⁰',
      [-1]: '10⁻¹',
      [-2]: '10⁻²',
      [-3]: '10⁻³',
      [-4]: '10⁻⁴',
      [-5]: '10⁻⁵',
      [-6]: '10⁻⁶',
    };
    ctx.fillText(supMap[exp] ?? `1e${exp}`, padL - 7, y + 3);
  }

  // Vertical gridlines every 2 dB (and light ticks every 1 dB)
  for (let db = minDb; db <= maxDb; db += 1) {
    const x = dbToX(db);
    ctx.strokeStyle = db % 2 === 0 ? palette.gridMajor : palette.gridMinor;
    ctx.lineWidth = db % 2 === 0 ? 1 : 0.7;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, h - padB);
    ctx.stroke();

    if (db % 2 === 0) {
      ctx.fillStyle = palette.inkSecondary;
      ctx.textAlign = 'center';
      ctx.fillText(`${db} dB`, x, h - padB + 14);
    }
  }

  // Axes frame
  ctx.strokeStyle = palette.axis;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, h - padB);
  ctx.lineTo(w - padR, h - padB);
  ctx.stroke();

  // Axis titles
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = `bold 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText('E_b / N_0 (dB)', padL + plotW / 2, h - 5);

  ctx.save();
  ctx.translate(12, padT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('Bit Error Probability P_b (log₁₀)', 0, 0);
  ctx.restore();

  // Clip curves to plot area
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  const plotCurve = (
    fn: (db: number) => number,
    color: string,
    lineWidth: number,
    dash: number[] = []
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const db = minDb + (i / steps) * (maxDb - minDb);
      const ber = fn(db);
      if (ber < 8e-7) continue;
      const x = dbToX(db);
      const y = berToY(ber);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  };

  // Reference comparison curves: Coherent BFSK & Coherent BASK/OOK
  if (showBfsk) {
    plotCurve(theoreticalBerBfskCoherent, palette.amber, 2.2, []);
  }
  if (showOok) {
    // Dashed overlay so both Coherent BFSK and Coherent OOK remain cleanly visible when both enabled
    plotCurve(
      (db) => theoreticalBerOookCoherent(db, 0.5),
      palette.blue,
      2.2,
      showBfsk ? [6, 5] : []
    );
  }

  // Primary Bold BPSK Waterfall Curve
  plotCurve(theoreticalBerBpsk, palette.terracotta, 2.8, []);

  // 3.01 dB Energy Efficiency Advantage Bracket at P_b = 10^-3
  if (showGainCallout && (showBfsk || showOok)) {
    const targetBer = 1e-3;
    // BPSK reaches 10^-3 at ~6.79 dB; BFSK/OOK reaches 10^-3 at ~9.80 dB
    const dbBpsk = 6.79;
    const dbRef = 9.8;
    const x1 = dbToX(dbBpsk);
    const x2 = dbToX(dbRef);
    const y = berToY(targetBer);

    ctx.strokeStyle = palette.emerald;
    ctx.fillStyle = palette.emerald;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1 + 3, y);
    ctx.lineTo(x2 - 3, y);
    ctx.stroke();

    // Left & right arrowheads
    ctx.beginPath();
    ctx.moveTo(x1 + 2, y);
    ctx.lineTo(x1 + 8, y - 3.5);
    ctx.lineTo(x1 + 8, y + 3.5);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x2 - 2, y);
    ctx.lineTo(x2 - 8, y - 3.5);
    ctx.lineTo(x2 - 8, y + 3.5);
    ctx.closePath();
    ctx.fill();

    // Label pill backdrop (clean canvas label)
    const midX = (x1 + x2) / 2;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(midX - 38, y - 18, 76, 13);
    ctx.fillStyle = palette.emerald;
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('3.01 dB Gain', midX, y - 8.5);
  }

  // Active Operating Point Crosshair (ebN0Db)
  const curX = dbToX(ebN0Db);
  const curBerBpsk = theoreticalBerBpsk(ebN0Db);
  const curYBpsk = berToY(curBerBpsk);

  ctx.strokeStyle = palette.terracotta;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(curX, padT);
  ctx.lineTo(curX, h - padB);
  if (curBerBpsk >= 1e-6) {
    ctx.moveTo(padL, curYBpsk);
    ctx.lineTo(curX, curYBpsk);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Reference marker dots at active Eb/N0
  if (showBfsk || showOok) {
    const curBerRef = theoreticalBerBfskCoherent(ebN0Db);
    if (curBerRef >= 1e-6) {
      const yr = berToY(curBerRef);
      ctx.fillStyle = palette.halo;
      ctx.beginPath();
      ctx.arc(curX, yr, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = showBfsk ? palette.amber : palette.blue;
      ctx.beginPath();
      ctx.arc(curX, yr, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Primary BPSK Active Crosshair Marker
  if (curBerBpsk >= 1e-6) {
    ctx.fillStyle = palette.halo;
    ctx.beginPath();
    ctx.arc(curX, curYBpsk, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.terracotta;
    ctx.beginPath();
    ctx.arc(curX, curYBpsk, 4.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Live Monte Carlo Simulated BER Dots
  for (let i = 0; i < monteCarloPoints.length; i++) {
    const pt = monteCarloPoints[i];
    const isLatest = i === monteCarloPoints.length - 1;
    const mx = dbToX(pt.ebN0Db);
    const plottedBer = pt.bpskBer > 0 ? pt.bpskBer : 1e-6;
    const my = berToY(plottedBer);

    // Draw diamond marker for Monte Carlo BPSK trial
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.PI / 4);
    const sz = isLatest ? 5.2 : 4.0;
    ctx.fillStyle = palette.halo;
    ctx.fillRect(-sz - 1.2, -sz - 1.2, (sz + 1.2) * 2, (sz + 1.2) * 2);
    ctx.fillStyle = pt.bpskBer === 0 ? palette.inkMuted : palette.emerald;
    ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
    ctx.restore();

    if (isLatest) {
      ctx.fillStyle = palette.ink;
      ctx.font = `bold 8.5px ${FONT_MONO}`;
      ctx.textAlign = mx > padL + plotW * 0.72 ? 'right' : 'left';
      const tx = mx > padL + plotW * 0.72 ? mx - 9 : mx + 9;
      const mcLbl =
        pt.bpskErrors === 0
          ? `MC: 0/10k (<10⁻⁴)`
          : `MC: ${pt.bpskBer.toExponential(2)} (${pt.bpskErrors}/10k)`;
      ctx.fillText(mcLbl, tx, Math.max(padT + 14, Math.min(h - padB - 8, my - 6)));
    }
  }

  ctx.restore();

  // Top-right operating readout
  ctx.fillStyle = palette.terracotta;
  ctx.font = `bold 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  const berTxt = curBerBpsk < 1e-4 ? curBerBpsk.toExponential(2) : curBerBpsk.toFixed(4);
  ctx.fillText(`Operating: ${ebN0Db.toFixed(1)} dB · BPSK P_b = ${berTxt}`, w - padR, padT - 7);
}

// ============================================================================
// Sub-Tab 3, Plot B: Antipodal vs. Orthogonal Signal-Space Distance Comparison
// ============================================================================

export function drawEnergyEfficiencyProofCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CanvasThemePalette
): void {
  const cols = 3;
  const colW = w / cols;
  const padT = 22;
  const padB = 22;
  const innerH = Math.max(40, h - padT - padB);
  const cy = padT + innerH * 0.54;

  const panels = [
    {
      title: 'BPSK (Antipodal)',
      color: palette.terracotta,
      dist: 'd_min = 2√E_b',
      sq: 'd² = 4E_b (0 dB ref)',
      type: 'bpsk' as const,
    },
    {
      title: 'Coherent BFSK (Orthogonal)',
      color: palette.amber,
      dist: 'd_min = √(2E_b)',
      sq: 'd² = 2E_b (−3.01 dB)',
      type: 'bfsk' as const,
    },
    {
      title: 'Coherent BASK / OOK',
      color: palette.blue,
      dist: 'd_min = √(2E_b)',
      sq: 'd² = 2E_b (−3.01 dB)',
      type: 'bask' as const,
    },
  ];

  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const left = i * colW;
    const cx = left + colW / 2;

    if (i > 0) {
      ctx.strokeStyle = palette.gridMajor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, 10);
      ctx.lineTo(left, h - 10);
      ctx.stroke();
    }

    ctx.fillStyle = p.color;
    ctx.font = `bold 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(p.title, cx, 15);

    const span = Math.min(colW * 0.3, innerH * 0.42);

    if (p.type === 'bpsk') {
      // Axis
      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - span * 1.35, cy);
      ctx.lineTo(cx + span * 1.35, cy);
      ctx.moveTo(cx, cy - span * 0.6);
      ctx.lineTo(cx, cy + span * 0.6);
      ctx.stroke();

      // Distance line
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - span, cy);
      ctx.lineTo(cx + span, cy);
      ctx.stroke();

      // Dots at -sqrt(Eb) and +sqrt(Eb)
      for (const sgn of [-1, 1]) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(cx + sgn * span, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = palette.inkMuted;
      ctx.font = `8.5px ${FONT_MONO}`;
      ctx.fillText('-√Eb', cx - span, cy - 9);
      ctx.fillText('+√Eb', cx + span, cy - 9);
    } else if (p.type === 'bfsk') {
      const ox = cx - span * 0.65;
      const oy = cy + span * 0.52;
      const len = span * 1.15;

      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - 10, oy);
      ctx.lineTo(ox + len + 12, oy);
      ctx.moveTo(ox, oy + 10);
      ctx.lineTo(ox, oy - len - 8);
      ctx.stroke();

      // Diagonal distance
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(ox + len, oy);
      ctx.lineTo(ox, oy - len);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(ox + len, oy, 4.5, 0, Math.PI * 2);
      ctx.arc(ox, oy - len, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.inkMuted;
      ctx.font = `8.5px ${FONT_MONO}`;
      ctx.fillText('φ₀', ox + len + 10, oy + 11);
      ctx.fillText('φ₁', ox - 11, oy - len + 3);
    } else {
      const ox = cx - span * 0.72;
      const len = span * 1.414;

      ctx.strokeStyle = palette.axisMuted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - 12, cy);
      ctx.lineTo(ox + len + 18, cy);
      ctx.moveTo(ox, cy - span * 0.6);
      ctx.lineTo(ox, cy + span * 0.6);
      ctx.stroke();

      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox, cy);
      ctx.lineTo(ox + len, cy);
      ctx.stroke();

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(ox, cy, 4.5, 0, Math.PI * 2);
      ctx.arc(ox + len, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.inkMuted;
      ctx.font = `8.5px ${FONT_MONO}`;
      ctx.fillText('0', ox, cy - 9);
      ctx.fillText('+√(2Eb)', ox + len, cy - 9);
    }

    ctx.fillStyle = palette.ink;
    ctx.font = `bold 9px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${p.dist} · ${p.sq}`, cx, h - 7);
  }
}
