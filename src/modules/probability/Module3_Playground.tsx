import React, { useState, useMemo } from 'react';
import confetti from 'canvas-confetti';
import {
  Sliders,
  SlidersHorizontal,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  CoreDistId,
  normalPdf,
  normalCdf,
  binomialPmf,
  binomialCdf,
  poissonPmf,
  poissonCdf,
  exponentialPdf,
  exponentialCdf,
  uniformContPdf,
  uniformContCdf,
  uniformDiscPmf,
  uniformDiscCdf,
  sampleDistributionSingle,
} from './math';
import {
  InteractiveChartViewport,
  computeAxisTicks,
  formatDynamicTick,
} from './InteractiveChartViewport';

type ControllerPos = 'below' | 'top' | 'right' | 'left';
type GraphDisplayMode = 'dual' | 'pdf' | 'cdf';

export const Module3_Playground: React.FC = () => {
  const [activeDist, setActiveDist] = useState<CoreDistId>('normal');
  const [uniformKind, setUniformKind] = useState<'continuous' | 'discrete'>('continuous');
  const [displayMode, setDisplayMode] = useState<GraphDisplayMode>('dual');
  const [controllerPos, setControllerPos] = useState<ControllerPos>('below');

  // Distribution parameters
  const [params, setParams] = useState<Record<string, number>>({
    mu: 0,
    sigma: 1,
    p_bern: 0.5,
    n_binom: 16,
    p_binom: 0.35,
    lambda_pois: 4,
    lambda_exp: 1,
    a_uni: -2,
    b_uni: 2,
  });

  // Cutoff Evaluator
  const [cutoffX, setCutoffX] = useState<number>(0);

  // Normal Empirical Rule
  const [empBand, setEmpBand] = useState<'none' | '68' | '95' | '99.7'>('none');

  // Monte Carlo samples
  const [samples, setSamples] = useState<number[]>([]);

  const isDiscrete =
    activeDist === 'bernoulli' ||
    activeDist === 'binomial' ||
    activeDist === 'poisson' ||
    (activeDist === 'uniform' && uniformKind === 'discrete');

  // Presets definition
  const applyPreset = (presetName: string) => {
    switch (presetName) {
      case 'bern_fair':
        setParams((prev) => ({ ...prev, p_bern: 0.5 }));
        break;
      case 'bern_roulette':
        setParams((prev) => ({ ...prev, p_bern: 18 / 37 }));
        break;
      case 'bern_rare':
        setParams((prev) => ({ ...prev, p_bern: 0.05 }));
        break;
      case 'binom_10':
        setParams((prev) => ({ ...prev, n_binom: 10, p_binom: 0.5 }));
        break;
      case 'binom_defect':
        setParams((prev) => ({ ...prev, n_binom: 50, p_binom: 0.04 }));
        break;
      case 'binom_qc':
        setParams((prev) => ({ ...prev, n_binom: 25, p_binom: 0.9 }));
        break;
      case 'pois_call':
        setParams((prev) => ({ ...prev, lambda_pois: 3 }));
        break;
      case 'pois_traffic':
        setParams((prev) => ({ ...prev, lambda_pois: 12 }));
        break;
      case 'exp_fast':
        setParams((prev) => ({ ...prev, lambda_exp: 1.8 }));
        break;
      case 'exp_halflife':
        setParams((prev) => ({ ...prev, lambda_exp: 0.15 }));
        break;
      case 'norm_iq':
        setParams((prev) => ({ ...prev, mu: 100, sigma: 15 }));
        setCutoffX(100);
        break;
      case 'norm_height':
        setParams((prev) => ({ ...prev, mu: 168, sigma: 7 }));
        setCutoffX(168);
        break;
      case 'norm_exam':
        setParams((prev) => ({ ...prev, mu: 75, sigma: 10 }));
        setCutoffX(75);
        break;
      case 'uni_die':
        setUniformKind('discrete');
        setParams((prev) => ({ ...prev, a_uni: 1, b_uni: 6 }));
        setCutoffX(3.5);
        break;
      case 'uni_wait':
        setUniformKind('continuous');
        setParams((prev) => ({ ...prev, a_uni: 0, b_uni: 15 }));
        setCutoffX(7.5);
        break;
    }
  };

  // Evaluate PDF/PMF
  const evalPdf = (x: number) => {
    switch (activeDist) {
      case 'bernoulli':
        return x === 1 ? params.p_bern : x === 0 ? 1 - params.p_bern : 0;
      case 'binomial':
        return binomialPmf(x, params.n_binom, params.p_binom);
      case 'poisson':
        return poissonPmf(x, params.lambda_pois);
      case 'exponential':
        return exponentialPdf(x, params.lambda_exp);
      case 'uniform':
        return uniformKind === 'continuous'
          ? uniformContPdf(x, params.a_uni, params.b_uni)
          : uniformDiscPmf(x, params.a_uni, params.b_uni);
      case 'normal':
        return normalPdf(x, params.mu, params.sigma);
    }
  };

  // Evaluate CDF
  const evalCdf = (x: number) => {
    switch (activeDist) {
      case 'bernoulli':
        return x < 0 ? 0 : x < 1 ? 1 - params.p_bern : 1;
      case 'binomial':
        return binomialCdf(x, params.n_binom, params.p_binom);
      case 'poisson':
        return poissonCdf(x, params.lambda_pois);
      case 'exponential':
        return exponentialCdf(x, params.lambda_exp);
      case 'uniform':
        return uniformKind === 'continuous'
          ? uniformContCdf(x, params.a_uni, params.b_uni)
          : uniformDiscCdf(x, params.a_uni, params.b_uni);
      case 'normal':
        return normalCdf(x, params.mu, params.sigma);
    }
  };

  // Theoretical moments
  const theoreticalMoments = useMemo(() => {
    switch (activeDist) {
      case 'bernoulli': {
        const p = params.p_bern;
        return { mean: p, variance: p * (1 - p), stdDev: Math.sqrt(p * (1 - p)) };
      }
      case 'binomial': {
        const n = params.n_binom;
        const p = params.p_binom;
        return { mean: n * p, variance: n * p * (1 - p), stdDev: Math.sqrt(n * p * (1 - p)) };
      }
      case 'poisson': {
        const l = params.lambda_pois;
        return { mean: l, variance: l, stdDev: Math.sqrt(l) };
      }
      case 'exponential': {
        const l = params.lambda_exp;
        return { mean: 1 / l, variance: 1 / (l * l), stdDev: 1 / l };
      }
      case 'uniform': {
        const a = params.a_uni;
        const b = params.b_uni;
        if (uniformKind === 'discrete') {
          const count = b - a + 1;
          const v = (count * count - 1) / 12;
          return { mean: (a + b) / 2, variance: v, stdDev: Math.sqrt(v) };
        }
        const v = Math.pow(b - a, 2) / 12;
        return { mean: (a + b) / 2, variance: v, stdDev: Math.sqrt(v) };
      }
      case 'normal': {
        return { mean: params.mu, variance: params.sigma * params.sigma, stdDev: params.sigma };
      }
    }
  }, [activeDist, params, uniformKind]);

  // Dynamic range domain
  const domain = useMemo(() => {
    switch (activeDist) {
      case 'bernoulli':
        return { min: -0.5, max: 1.5 };
      case 'binomial':
        return { min: -0.5, max: params.n_binom + 0.5 };
      case 'poisson': {
        const high = Math.max(10, params.lambda_pois + 3.8 * Math.sqrt(params.lambda_pois));
        return { min: -0.5, max: high };
      }
      case 'exponential':
        return { min: -0.2, max: Math.max(3, 4.5 / params.lambda_exp) };
      case 'uniform': {
        const span = Math.abs(params.b_uni - params.a_uni);
        return { min: params.a_uni - span * 0.25, max: params.b_uni + span * 0.25 };
      }
      case 'normal':
        return { min: params.mu - 3.8 * params.sigma, max: params.mu + 3.8 * params.sigma };
    }
  }, [activeDist, params, uniformKind]);

  // Simulation engine
  const addSamples = (count: number) => {
    const newItems = new Array(count);
    const paramObj: Record<string, number> =
      activeDist === 'bernoulli'
        ? { p: params.p_bern }
        : activeDist === 'binomial'
        ? { n: params.n_binom, p: params.p_binom }
        : activeDist === 'poisson'
        ? { lambda: params.lambda_pois }
        : activeDist === 'exponential'
        ? { lambda: params.lambda_exp }
        : activeDist === 'uniform'
        ? { a: params.a_uni, b: params.b_uni }
        : { mu: params.mu, sigma: params.sigma };

    for (let i = 0; i < count; i++) {
      newItems[i] = sampleDistributionSingle(activeDist, paramObj, uniformKind === 'discrete');
    }
    setSamples((prev) => [...prev, ...newItems]);

    // Confetti on large runs
    if (count >= 1000) {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.7 },
      });
    }
  };

  const clearSamples = () => setSamples([]);

  // Empirical stats
  const empiricalStats = useMemo(() => {
    if (samples.length === 0) return null;
    const n = samples.length;
    let sum = 0;
    for (const v of samples) sum += v;
    const mean = sum / n;
    let sumSq = 0;
    for (const v of samples) sumSq += Math.pow(v - mean, 2);
    const variance = n > 1 ? sumSq / (n - 1) : 0;
    return { mean, variance, stdDev: Math.sqrt(variance), n };
  }, [samples]);

  // Binned empirical counts for histogram overlay
  const empiricalBins = useMemo(() => {
    if (samples.length === 0) return null;
    const numBins = 28;
    const binW = (domain.max - domain.min) / numBins;
    const counts = new Array(numBins).fill(0);
    for (const v of samples) {
      if (v >= domain.min && v <= domain.max) {
        const idx = Math.min(numBins - 1, Math.max(0, Math.floor((v - domain.min) / binW)));
        counts[idx]++;
      }
    }
    return { counts, binW, total: samples.length };
  }, [samples, domain]);

  // Max PDF/PMF density for base Y domain
  const peakDensity = useMemo(() => {
    let top = 0;
    if (isDiscrete) {
      const kStart = Math.floor(domain.min);
      const kEnd = Math.ceil(domain.max);
      for (let k = kStart; k <= kEnd; k++) {
        const y = evalPdf(k);
        if (y > top) top = y;
      }
    } else {
      const steps = 140;
      for (let i = 0; i <= steps; i++) {
        const x = domain.min + (i / steps) * (domain.max - domain.min);
        const y = evalPdf(x);
        if (y > top) top = y;
      }
      if (activeDist === 'normal') {
        top = Math.max(top, normalPdf(params.mu, params.mu, params.sigma));
      } else if (activeDist === 'exponential') {
        top = Math.max(top, params.lambda_exp);
      } else if (activeDist === 'uniform' && params.b_uni > params.a_uni) {
        top = Math.max(top, 1 / (params.b_uni - params.a_uni));
      }
    }
    return Math.max(0.1, top * 1.15);
  }, [domain, activeDist, params, uniformKind, isDiscrete]);

  const chartPadding = useMemo(() => ({ top: 20, right: 20, bottom: 32, left: 48 }), []);
  const baseXDomain = useMemo<[number, number]>(() => [domain.min, domain.max], [domain.min, domain.max]);
  const basePdfYDomain = useMemo<[number, number]>(() => [0, peakDensity], [peakDensity]);
  const baseCdfYDomain = useMemo<[number, number]>(() => [0, 1], []);

  const snapCutoffFromPlot = (dataX: number) => {
    const clamped = Math.max(domain.min, Math.min(domain.max, dataX));
    setCutoffX(isDiscrete ? Math.round(clamped) : parseFloat(clamped.toFixed(2)));
  };

  const renderParameterBars = () => (
    /* EXACT IMAGE 1 PARAMETER CONTROLLING BAR */
    <div className="p-4 sm:p-5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] space-y-4">
      {/* Header with Title and Mode Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#75736E] font-semibold">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
          <span>Probability Playground Controls & Parameters</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Parameter Badge Capsule */}
          <div className="flex items-center bg-white p-0.5 rounded-md border border-[#E6E4DD] shadow-2xs">
            {activeDist === 'bernoulli' && (
              <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                p = {params.p_bern.toFixed(2)}
              </span>
            )}
            {activeDist === 'binomial' && (
              <>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                  n = {params.n_binom}
                </span>
                <span className="text-[#8A8882] text-xs">·</span>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                  p = {params.p_binom.toFixed(2)}
                </span>
              </>
            )}
            {activeDist === 'poisson' && (
              <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                λ = {params.lambda_pois.toFixed(1)}
              </span>
            )}
            {activeDist === 'exponential' && (
              <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                λ = {params.lambda_exp.toFixed(1)}
              </span>
            )}
            {activeDist === 'uniform' && (
              <>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                  a = {params.a_uni.toFixed(1)}
                </span>
                <span className="text-[#8A8882] text-xs">·</span>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                  b = {params.b_uni.toFixed(1)}
                </span>
              </>
            )}
            {activeDist === 'normal' && (
              <>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                  μ = {params.mu.toFixed(1)}
                </span>
                <span className="text-[#8A8882] text-xs">·</span>
                <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                  σ = {params.sigma.toFixed(1)}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (activeDist === 'bernoulli') setParams((p) => ({ ...p, p_bern: 0.5 }));
              else if (activeDist === 'binomial') setParams((p) => ({ ...p, n_binom: 16, p_binom: 0.35 }));
              else if (activeDist === 'poisson') setParams((p) => ({ ...p, lambda_pois: 4 }));
              else if (activeDist === 'exponential') setParams((p) => ({ ...p, lambda_exp: 1 }));
              else if (activeDist === 'uniform') setParams((p) => ({ ...p, a_uni: -2, b_uni: 2 }));
              else if (activeDist === 'normal') setParams((p) => ({ ...p, mu: 0, sigma: 1 }));
            }}
            className="px-2 py-1 text-xs font-mono text-[#75736E] hover:text-[#C85A32] hover:bg-white rounded border border-transparent hover:border-[#E6E4DD] flex items-center gap-1 cursor-pointer transition-colors"
            title="Reset distribution parameters"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Distribution Specific Slider Bars - formatted like Image 1 */}
      {activeDist === 'bernoulli' && (
        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Success Probability (p)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.p_bern.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={params.p_bern}
              onChange={(e) => setParams((p) => ({ ...p, p_bern: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>Failure P(0) = {(1 - params.p_bern).toFixed(2)}</span>
              <span className="font-semibold text-[#1A1917]">Success P(1) = {params.p_bern.toFixed(2)}</span>
              <span>1.00</span>
            </div>
          </div>
        </div>
      )}

      {activeDist === 'binomial' && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-3.5 ${
            controllerPos === 'left' || controllerPos === 'right' ? 'lg:grid-cols-1' : ''
          }`}
        >
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Number of Trials (n)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.n_binom}</span>
            </div>
            <input
              type="range"
              min="1"
              max="60"
              step="1"
              value={params.n_binom}
              onChange={(e) => setParams((p) => ({ ...p, n_binom: parseInt(e.target.value, 10) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>n = 1</span>
              <span className="font-semibold text-[#1A1917]">Mean μ = {(params.n_binom * params.p_binom).toFixed(1)}</span>
              <span>n = 60</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Success Probability (p)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.p_binom.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0.01"
              max="0.99"
              step="0.01"
              value={params.p_binom}
              onChange={(e) => setParams((p) => ({ ...p, p_binom: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>0.01</span>
              <span className="font-semibold text-[#1A1917]">Variance = {(params.n_binom * params.p_binom * (1 - params.p_binom)).toFixed(2)}</span>
              <span>0.99</span>
            </div>
          </div>
        </div>
      )}

      {activeDist === 'poisson' && (
        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Rate Parameter (λ)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.lambda_pois.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="0.2"
              max="15"
              step="0.2"
              value={params.lambda_pois}
              onChange={(e) => setParams((p) => ({ ...p, lambda_pois: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>Sparse (0.2)</span>
              <span className="font-semibold text-[#1A1917]">Mean = Variance = {params.lambda_pois.toFixed(1)}</span>
              <span>Dense (15.0)</span>
            </div>
          </div>
        </div>
      )}

      {activeDist === 'exponential' && (
        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Decay Rate (λ)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.lambda_exp.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="0.1"
              max="5"
              step="0.1"
              value={params.lambda_exp}
              onChange={(e) => setParams((p) => ({ ...p, lambda_exp: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>0.1 (Long memory)</span>
              <span className="font-semibold text-[#1A1917]">Expected value: {(1 / params.lambda_exp).toFixed(2)}</span>
              <span>5.0 (Fast extinction)</span>
            </div>
          </div>
        </div>
      )}

      {activeDist === 'uniform' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs pb-1 border-b border-[#E6E4DD]">
            <span className="font-medium text-[#1A1917]">Uniform Domain Type:</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setUniformKind('continuous')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-mono cursor-pointer border ${
                  uniformKind === 'continuous'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-white text-[#585651] border-[#E6E4DD]'
                }`}
              >
                Continuous
              </button>
              <button
                type="button"
                onClick={() => setUniformKind('discrete')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-mono cursor-pointer border ${
                  uniformKind === 'discrete'
                    ? 'bg-[#1A1917] text-white border-[#1A1917]'
                    : 'bg-white text-[#585651] border-[#E6E4DD]'
                }`}
              >
                Discrete
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-3.5 ${
              controllerPos === 'left' || controllerPos === 'right' ? 'lg:grid-cols-1' : ''
            }`}
          >
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-[#1A1917]">Lower Bound (a)</span>
                <span className="font-mono text-[#C85A32] font-semibold">{params.a_uni.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="-20"
                max={params.b_uni - 0.5}
                step="0.5"
                value={params.a_uni}
                onChange={(e) => setParams((p) => ({ ...p, a_uni: parseFloat(e.target.value) }))}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                <span>-20.0</span>
                <span className="font-semibold text-[#1A1917]">Min: {params.a_uni.toFixed(1)}</span>
                <span>{(params.b_uni - 0.5).toFixed(1)}</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-[#1A1917]">Upper Bound (b)</span>
                <span className="font-mono text-[#C85A32] font-semibold">{params.b_uni.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={params.a_uni + 0.5}
                max="20"
                step="0.5"
                value={params.b_uni}
                onChange={(e) => setParams((p) => ({ ...p, b_uni: parseFloat(e.target.value) }))}
                className="w-full accent-[#C85A32] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                <span>{(params.a_uni + 0.5).toFixed(1)}</span>
                <span className="font-semibold text-[#1A1917]">Max: {params.b_uni.toFixed(1)}</span>
                <span>+20.0</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeDist === 'normal' && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-3.5 ${
            controllerPos === 'left' || controllerPos === 'right' ? 'lg:grid-cols-1' : ''
          }`}
        >
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Mean (μ)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.mu.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="-20"
              max="20"
              step="0.2"
              value={params.mu}
              onChange={(e) => setParams((p) => ({ ...p, mu: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>-20.0</span>
              <span className="font-semibold text-[#1A1917]">Center: {params.mu.toFixed(1)}</span>
              <span>+20.0</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[#1A1917]">Standard Deviation (σ)</span>
              <span className="font-mono text-[#C85A32] font-semibold">{params.sigma.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="0.2"
              max="10"
              step="0.1"
              value={params.sigma}
              onChange={(e) => setParams((p) => ({ ...p, sigma: parseFloat(e.target.value) }))}
              className="w-full accent-[#C85A32] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
              <span>Sharp (0.2)</span>
              <span className="font-semibold text-[#1A1917]">Dispersion: {params.sigma.toFixed(1)}</span>
              <span>Diffuse (10.0)</span>
            </div>
          </div>
        </div>
      )}

      {/* Live Cutoff Evaluator Scrub Bar */}
      <div className="pt-2 border-t border-[#E6E4DD] space-y-2">
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="font-medium text-[#1A1917] flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#C85A32]" />
              <span>Interactive Cutoff Scrubber (x)</span>
            </span>
            <span className="font-mono text-[#C85A32] font-semibold">
              x = {cutoffX.toFixed(isDiscrete ? 0 : 2)}
            </span>
          </div>
          <input
            type="range"
            min={domain.min}
            max={domain.max}
            step={isDiscrete ? '1' : '0.1'}
            value={cutoffX}
            onChange={(e) => setCutoffX(parseFloat(e.target.value))}
            className="w-full accent-[#C85A32] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
            <span>{domain.min.toFixed(1)}</span>
            <span className="font-semibold text-[#1A1917]">Threshold: {cutoffX.toFixed(isDiscrete ? 0 : 2)}</span>
            <span>{domain.max.toFixed(1)}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="bg-white p-2 rounded-md border border-[#E6E4DD] text-center shadow-2xs">
            <span className="text-[10px] font-mono text-[#75736E] uppercase block">CDF F(x) = P(X ≤ x)</span>
            <span className="text-sm font-mono font-extrabold text-[#C85A32]">
              {evalCdf(cutoffX).toFixed(4)}
            </span>
          </div>
          <div className="bg-white p-2 rounded-md border border-[#E6E4DD] text-center shadow-2xs">
            <span className="text-[10px] font-mono text-[#75736E] uppercase block">Survival P(X &gt; x)</span>
            <span className="text-sm font-mono font-extrabold text-[#1A1917]">
              {(1 - evalCdf(cutoffX)).toFixed(4)}
            </span>
          </div>
        </div>
      </div>

      {/* Presets Row - Matching Image 1 */}
      <div className="pt-2 border-t border-[#E6E4DD]">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 text-xs text-[#75736E] font-mono mr-1">
            <Sparkles className="w-3.5 h-3.5 text-[#C85A32]" />
            <span>Presets:</span>
          </div>

          {activeDist === 'bernoulli' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('bern_fair')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Fair Coin (p=0.5)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('bern_roulette')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Roulette Red (18/37)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('bern_rare')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Rare Event (p=0.05)
              </button>
            </>
          )}

          {activeDist === 'binomial' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('binom_10')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                10 Flips (n=10, p=0.5)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('binom_defect')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Quality Inspection (n=50, p=0.04)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('binom_qc')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Reliability (n=25, p=0.9)
              </button>
            </>
          )}

          {activeDist === 'poisson' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('pois_call')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Call Center (λ=3)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('pois_traffic')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Packet Burst (λ=12)
              </button>
            </>
          )}

          {activeDist === 'exponential' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('exp_fast')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Fast Decay (λ=1.8)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('exp_halflife')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Long Half-life (λ=0.15)
              </button>
            </>
          )}

          {activeDist === 'uniform' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('uni_die')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Fair 6-Sided Die [1, 6]
              </button>
              <button
                type="button"
                onClick={() => applyPreset('uni_wait')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Bus Arrival Window [0, 15]
              </button>
            </>
          )}

          {activeDist === 'normal' && (
            <>
              <button
                type="button"
                onClick={() => applyPreset('norm_iq')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                IQ Distribution (100, 15)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('norm_height')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Height cm (168, 7)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('norm_exam')}
                className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
              >
                Exam Score (75, 10)
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  const isSideBySide = controllerPos === 'left' || controllerPos === 'right';

  const renderCharts = () => (
    <div
      className={`grid gap-5 ${displayMode === 'dual' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'} ${
        isSideBySide ? 'lg:h-full' : ''
      }`}
    >
      {/* Graph 1: Density / PMF */}
      {(displayMode === 'dual' || displayMode === 'pdf') && (
        <InteractiveChartViewport
          title={isDiscrete ? 'Probability Mass Function (PMF)' : 'Probability Density Function (PDF)'}
          subtitle="Click to snap cutoff x · Scroll or pinch to zoom · Drag to pan"
          headerExtra={
            <span className="text-xs font-mono text-[#75736E]">
              μ = {theoreticalMoments.mean.toFixed(2)} · σ = {theoreticalMoments.stdDev.toFixed(2)}
            </span>
          }
          baseXDomain={baseXDomain}
          baseYDomain={basePdfYDomain}
          padding={chartPadding}
          resetKey={`${activeDist}-${uniformKind}`}
          cardClassName={
            isSideBySide ? 'p-5 space-y-3 lg:h-full lg:overflow-hidden' : 'p-5 space-y-3'
          }
          plotClassName={isSideBySide ? 'h-56 lg:flex-1 lg:min-h-0' : 'h-56'}
          minHeight={190}
          onPlotClick={(dataX) => snapCutoffFromPlot(dataX)}
          onPlotScrub={(dataX, _dataY, phase) => {
            if (phase === 'start' || phase === 'move') snapCutoffFromPlot(dataX);
          }}
        >
          {(ctx) => {
            const { pad, plotW, plotH, xDomain, yDomain, xToPx, yToPx, clipId } = ctx;
            const xSpan = Math.max(1e-9, xDomain[1] - xDomain[0]);
            const ySpan = Math.max(1e-9, yDomain[1] - yDomain[0]);
            const yTicks = computeAxisTicks(
              yDomain[0],
              yDomain[1],
              Math.max(4, Math.min(6, Math.floor(plotH / 38)))
            );
            const xTicks = computeAxisTicks(
              xDomain[0],
              xDomain[1],
              Math.max(5, Math.min(10, Math.floor(plotW / 58))),
              isDiscrete
            );
            const baselineY = yToPx(0);

            // Dynamically resampled continuous curve & shaded integral up to cutoffX
            let pdfCurvePath = '';
            let shadedPath = '';
            let empBandPath = '';
            if (!isDiscrete) {
              const steps = 180;
              const pts: string[] = [];
              for (let i = 0; i <= steps; i++) {
                const xv = xDomain[0] + (i / steps) * xSpan;
                pts.push(`${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(evalPdf(xv)).toFixed(1)}`);
              }
              pdfCurvePath = pts.join(' ');

              const sEnd = Math.min(xDomain[1], Math.min(domain.max, cutoffX));
              const sStart = Math.max(xDomain[0], domain.min);
              if (sEnd > sStart + 1e-9) {
                const sSteps = 120;
                const sPts: string[] = [`M ${xToPx(sStart).toFixed(1)} ${baselineY.toFixed(1)}`];
                for (let i = 0; i <= sSteps; i++) {
                  const xv = sStart + (i / sSteps) * (sEnd - sStart);
                  sPts.push(`L ${xToPx(xv).toFixed(1)} ${yToPx(evalPdf(xv)).toFixed(1)}`);
                }
                sPts.push(`L ${xToPx(sEnd).toFixed(1)} ${baselineY.toFixed(1)} Z`);
                shadedPath = sPts.join(' ');
              }

              // Optional Normal Empirical Rule highlight band (±1σ / ±2σ / ±3σ)
              if (activeDist === 'normal' && empBand !== 'none') {
                const mult = empBand === '68' ? 1 : empBand === '95' ? 2 : 3;
                const bStart = Math.max(xDomain[0], params.mu - mult * params.sigma);
                const bEnd = Math.min(xDomain[1], params.mu + mult * params.sigma);
                if (bEnd > bStart + 1e-9) {
                  const bSteps = 100;
                  const bPts: string[] = [`M ${xToPx(bStart).toFixed(1)} ${baselineY.toFixed(1)}`];
                  for (let i = 0; i <= bSteps; i++) {
                    const xv = bStart + (i / bSteps) * (bEnd - bStart);
                    bPts.push(`L ${xToPx(xv).toFixed(1)} ${yToPx(evalPdf(xv)).toFixed(1)}`);
                  }
                  bPts.push(`L ${xToPx(bEnd).toFixed(1)} ${baselineY.toFixed(1)} Z`);
                  empBandPath = bPts.join(' ');
                }
              }
            }

            const kMin = Math.floor(Math.max(domain.min, xDomain[0] - 1));
            const kMax = Math.ceil(Math.min(domain.max, xDomain[1] + 1));
            const cutoffPx = xToPx(cutoffX);
            const meanPx = xToPx(theoreticalMoments.mean);

            return (
              <>
                {/* Horizontal Y Grid & Ticks */}
                {yTicks.map((val, idx) => {
                  const py = yToPx(val);
                  if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                  const isZero = Math.abs(val) < 1e-10;
                  return (
                    <g key={`pdf-y-${idx}`}>
                      <line
                        x1={pad.left}
                        y1={py}
                        x2={pad.left + plotW}
                        y2={py}
                        stroke={isZero ? '#8A8882' : '#E6E4DD'}
                        strokeWidth={isZero ? '1.5' : '1'}
                        strokeDasharray={isZero ? undefined : '2 3'}
                      />
                      <text
                        x={pad.left - 6}
                        y={py + 3}
                        fill="#75736E"
                        fontSize="9"
                        fontFamily="monospace"
                        textAnchor="end"
                      >
                        {formatDynamicTick(val, ySpan)}
                      </text>
                    </g>
                  );
                })}

                {/* Axes Spines */}
                <line
                  x1={pad.left}
                  y1={pad.top}
                  x2={pad.left}
                  y2={pad.top + plotH}
                  stroke="#8A8882"
                  strokeWidth="1.2"
                />
                <line
                  x1={pad.left}
                  y1={pad.top + plotH}
                  x2={pad.left + plotW}
                  y2={pad.top + plotH}
                  stroke="#8A8882"
                  strokeWidth="1.5"
                />

                {/* Clipped Data Layer */}
                <g clipPath={`url(#${clipId})`}>
                  {/* Empirical Histogram Bars if present */}
                  {empiricalBins &&
                    empiricalBins.counts.map((count, idx) => {
                      if (count === 0) return null;
                      const bStart = domain.min + idx * empiricalBins.binW;
                      const bEnd = bStart + empiricalBins.binW;
                      if (bEnd < xDomain[0] || bStart > xDomain[1]) return null;
                      const freq = count / (empiricalBins.total * empiricalBins.binW);
                      const px1 = xToPx(bStart);
                      const px2 = xToPx(bEnd);
                      const py = yToPx(freq);
                      const bH = Math.max(0, baselineY - py);
                      return (
                        <rect
                          key={idx}
                          x={px1}
                          y={py}
                          width={Math.max(1, px2 - px1 - 1)}
                          height={bH}
                          fill="rgba(37, 99, 235, 0.22)"
                          stroke="#2563EB"
                          strokeWidth="0.75"
                        />
                      );
                    })}

                  {/* Normal Empirical Rule Band */}
                  {empBandPath && (
                    <path d={empBandPath} fill="rgba(45, 106, 79, 0.16)" />
                  )}

                  {/* Shaded Integral up to cutoffX */}
                  {shadedPath && (
                    <path d={shadedPath} fill="rgba(200, 90, 50, 0.22)" />
                  )}

                  {/* Continuous Curve */}
                  {pdfCurvePath && (
                    <path d={pdfCurvePath} fill="none" stroke="#C85A32" strokeWidth="2.5" />
                  )}

                  {/* Discrete Stems */}
                  {isDiscrete &&
                    kMax >= kMin &&
                    Array.from({ length: Math.min(400, kMax - kMin + 1) }, (_, i) => {
                      const k = kMin + i;
                      const p = evalPdf(k);
                      if (p <= 0) return null;
                      const px = xToPx(k);
                      const py = yToPx(p);
                      const isHighlighted = k <= cutoffX;
                      return (
                        <g key={k}>
                          <line
                            x1={px}
                            y1={baselineY}
                            x2={px}
                            y2={py}
                            stroke={isHighlighted ? '#C85A32' : '#8A8882'}
                            strokeWidth={isHighlighted ? '2.5' : '1.5'}
                          />
                          <circle
                            cx={px}
                            cy={py}
                            r={isHighlighted ? '4.5' : '3'}
                            fill={isHighlighted ? '#C85A32' : '#8A8882'}
                          />
                        </g>
                      );
                    })}

                  {/* Mean Line */}
                  {meanPx >= pad.left - 1 && meanPx <= pad.left + plotW + 1 && (
                    <line
                      x1={meanPx}
                      y1={pad.top}
                      x2={meanPx}
                      y2={pad.top + plotH}
                      stroke="#C85A32"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                  )}

                  {/* Cutoff Indicator Line */}
                  {cutoffPx >= pad.left - 1 && cutoffPx <= pad.left + plotW + 1 && (
                    <>
                      <line
                        x1={cutoffPx}
                        y1={pad.top}
                        x2={cutoffPx}
                        y2={pad.top + plotH}
                        stroke="#1A1917"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                      <circle cx={cutoffPx} cy={Math.min(pad.top + plotH, Math.max(pad.top, baselineY))} r="3.5" fill="#1A1917" />
                    </>
                  )}
                </g>

                {/* Cutoff Label (kept readable above plot) */}
                {cutoffPx >= pad.left - 1 && cutoffPx <= pad.left + plotW + 1 && (
                  <text
                    x={Math.max(pad.left + 20, Math.min(pad.left + plotW - 20, cutoffPx))}
                    y={pad.top - 5}
                    fill="#1A1917"
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                    textAnchor="middle"
                  >
                    x={cutoffX.toFixed(isDiscrete ? 0 : 1)}
                  </text>
                )}

                {/* X-Axis Ticks & Labels */}
                {xTicks.map((val, idx) => {
                  const px = xToPx(val);
                  if (px < pad.left - 1 || px > pad.left + plotW + 1) return null;
                  return (
                    <g key={`pdf-x-${idx}`}>
                      <line
                        x1={px}
                        y1={pad.top + plotH}
                        x2={px}
                        y2={pad.top + plotH + 4}
                        stroke="#8A8882"
                        strokeWidth="1"
                      />
                      <text
                        x={px}
                        y={pad.top + plotH + 15}
                        fill="#75736E"
                        fontSize="9"
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        {formatDynamicTick(val, xSpan, isDiscrete)}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          }}
        </InteractiveChartViewport>
      )}

      {/* Graph 2: Cumulative Distribution Function (CDF) */}
      {(displayMode === 'dual' || displayMode === 'cdf') && (
        <InteractiveChartViewport
          title="Cumulative Distribution Function (CDF)"
          subtitle="Click to snap cutoff x · Scroll or pinch to zoom · Drag to pan"
          headerExtra={<span className="text-xs font-mono text-[#75736E]">F(x) = P(X ≤ x)</span>}
          baseXDomain={baseXDomain}
          baseYDomain={baseCdfYDomain}
          padding={chartPadding}
          resetKey={`${activeDist}-${uniformKind}`}
          cardClassName={
            isSideBySide ? 'p-5 space-y-3 lg:h-full lg:overflow-hidden' : 'p-5 space-y-3'
          }
          plotClassName={isSideBySide ? 'h-56 lg:flex-1 lg:min-h-0' : 'h-56'}
          minHeight={190}
          onPlotClick={(dataX) => snapCutoffFromPlot(dataX)}
          onPlotScrub={(dataX, _dataY, phase) => {
            if (phase === 'start' || phase === 'move') snapCutoffFromPlot(dataX);
          }}
        >
          {(ctx) => {
            const { pad, plotW, plotH, xDomain, yDomain, xToPx, yToPx, clipId } = ctx;
            const xSpan = Math.max(1e-9, xDomain[1] - xDomain[0]);
            const ySpan = Math.max(1e-9, yDomain[1] - yDomain[0]);
            const yTicks = computeAxisTicks(
              yDomain[0],
              yDomain[1],
              Math.max(4, Math.min(6, Math.floor(plotH / 38)))
            );
            const xTicks = computeAxisTicks(
              xDomain[0],
              xDomain[1],
              Math.max(5, Math.min(10, Math.floor(plotW / 58))),
              isDiscrete
            );

            // Dynamically resampled continuous CDF over active xDomain
            let cdfCurvePath = '';
            if (!isDiscrete) {
              const steps = 180;
              const pts: string[] = [];
              for (let i = 0; i <= steps; i++) {
                const xv = xDomain[0] + (i / steps) * xSpan;
                pts.push(`${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(evalCdf(xv)).toFixed(1)}`);
              }
              cdfCurvePath = pts.join(' ');
            }

            const kMin = Math.floor(xDomain[0] - 1);
            const kMax = Math.ceil(xDomain[1] + 1);
            const cutoffVal = evalCdf(cutoffX);
            const cutoffPx = xToPx(cutoffX);
            const cutoffPy = yToPx(cutoffVal);

            return (
              <>
                {/* Horizontal Y Grid & Ticks */}
                {yTicks.map((val, idx) => {
                  const py = yToPx(val);
                  if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                  const isZero = Math.abs(val) < 1e-10;
                  const isOne = Math.abs(val - 1) < 1e-10;
                  return (
                    <g key={`cdf-y-${idx}`}>
                      <line
                        x1={pad.left}
                        y1={py}
                        x2={pad.left + plotW}
                        y2={py}
                        stroke={isZero ? '#8A8882' : isOne ? '#C8C4B8' : '#E6E4DD'}
                        strokeWidth={isZero ? '1.5' : '1'}
                        strokeDasharray={isZero ? undefined : isOne ? '3 3' : '2 3'}
                      />
                      <text
                        x={pad.left - 6}
                        y={py + 3}
                        fill="#75736E"
                        fontSize="9"
                        fontFamily="monospace"
                        textAnchor="end"
                      >
                        {formatDynamicTick(val, ySpan)}
                      </text>
                    </g>
                  );
                })}

                {/* Axes Spines */}
                <line
                  x1={pad.left}
                  y1={pad.top}
                  x2={pad.left}
                  y2={pad.top + plotH}
                  stroke="#8A8882"
                  strokeWidth="1.2"
                />
                <line
                  x1={pad.left}
                  y1={pad.top + plotH}
                  x2={pad.left + plotW}
                  y2={pad.top + plotH}
                  stroke="#8A8882"
                  strokeWidth="1.5"
                />

                {/* Clipped Data Layer */}
                <g clipPath={`url(#${clipId})`}>
                  {/* Continuous Curve */}
                  {cdfCurvePath && (
                    <path d={cdfCurvePath} fill="none" stroke="#C85A32" strokeWidth="2.5" />
                  )}

                  {/* Discrete Staircase CDF */}
                  {isDiscrete &&
                    kMax >= kMin &&
                    Array.from({ length: Math.min(400, kMax - kMin + 1) }, (_, i) => {
                      const k = kMin + i;
                      const cdfVal = evalCdf(k);
                      const px1 = xToPx(k);
                      const px2 = xToPx(k + 1);
                      const py = yToPx(cdfVal);
                      return (
                        <g key={k}>
                          <line x1={px1} y1={py} x2={px2} y2={py} stroke="#C85A32" strokeWidth="2" />
                          <circle cx={px1} cy={py} r="2.5" fill="#C85A32" />
                        </g>
                      );
                    })}

                  {/* Cutoff Indicator Lines & Dot on CDF */}
                  {cutoffPx >= pad.left - 1 && cutoffPx <= pad.left + plotW + 1 && (
                    <line
                      x1={cutoffPx}
                      y1={pad.top}
                      x2={cutoffPx}
                      y2={pad.top + plotH}
                      stroke="#1A1917"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                  )}
                  {cutoffPy >= pad.top - 1 && cutoffPy <= pad.top + plotH + 1 && (
                    <line
                      x1={pad.left}
                      y1={cutoffPy}
                      x2={Math.min(pad.left + plotW, Math.max(pad.left, cutoffPx))}
                      y2={cutoffPy}
                      stroke="#1A1917"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                  )}
                  {cutoffPx >= pad.left - 4 &&
                    cutoffPx <= pad.left + plotW + 4 &&
                    cutoffPy >= pad.top - 4 &&
                    cutoffPy <= pad.top + plotH + 4 && (
                      <circle
                        cx={cutoffPx}
                        cy={cutoffPy}
                        r="4.5"
                        fill="#C85A32"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      />
                    )}
                </g>

                {/* Live F(x) Callout */}
                <text
                  x={pad.left + 8}
                  y={Math.min(pad.top + plotH - 8, Math.max(pad.top + 13, cutoffPy - 6))}
                  fill="#C85A32"
                  fontSize="10"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  F(x) = {cutoffVal.toFixed(3)}
                </text>

                {/* X-Axis Ticks & Labels */}
                {xTicks.map((val, idx) => {
                  const px = xToPx(val);
                  if (px < pad.left - 1 || px > pad.left + plotW + 1) return null;
                  return (
                    <g key={`cdf-x-${idx}`}>
                      <line
                        x1={px}
                        y1={pad.top + plotH}
                        x2={px}
                        y2={pad.top + plotH + 4}
                        stroke="#8A8882"
                        strokeWidth="1"
                      />
                      <text
                        x={px}
                        y={pad.top + plotH + 15}
                        fill="#75736E"
                        fontSize="9"
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        {formatDynamicTick(val, xSpan, isDiscrete)}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          }}
        </InteractiveChartViewport>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* 1. Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E6E4DD]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FBF4F0] text-[#C85A32] border border-[#C85A32]/20">
              MODULE 03
            </span>
            <span className="text-xs font-semibold text-[#75736E] uppercase tracking-wider font-mono">
              Distribution Playground
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
            6 Core Distributions & CDF Workbench
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#585651]">
            Explore continuous and discrete distributions, dual-view CDF & PDF representations, and live Monte Carlo empirical sampling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Controller Position Toggle */}
          <div className="inline-flex rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6] text-xs font-semibold">
            {(['below', 'top', 'left', 'right'] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => setControllerPos(pos)}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer text-[11px] font-mono ${
                  controllerPos === pos ? 'bg-white shadow-2xs text-[#1A1917]' : 'text-[#75736E] hover:text-[#1A1917]'
                }`}
              >
                {pos === 'below'
                  ? 'Bars: Below'
                  : pos === 'top'
                    ? 'Bars: Top'
                    : pos === 'left'
                      ? 'Bars: Left'
                      : 'Bars: Right'}
              </button>
            ))}
          </div>

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6] text-xs font-semibold">
            {(['dual', 'pdf', 'cdf'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDisplayMode(mode)}
                className={`px-3 py-1 rounded transition-colors cursor-pointer capitalize text-xs ${
                  displayMode === mode ? 'bg-white shadow-2xs text-[#1A1917]' : 'text-[#75736E] hover:text-[#1A1917]'
                }`}
              >
                {mode === 'dual' ? 'Dual View' : mode === 'pdf' ? 'PDF/PMF Only' : 'CDF Only'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Top Distribution Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-3 rounded-lg border border-[#E6E4DD] shadow-2xs">
        {(
          [
            { id: 'bernoulli', label: 'Bernoulli (p)' },
            { id: 'binomial', label: 'Binomial (n, p)' },
            { id: 'poisson', label: 'Poisson (λ)' },
            { id: 'uniform', label: 'Uniform (a, b)' },
            { id: 'exponential', label: 'Exponential (λ)' },
            { id: 'normal', label: 'Normal (μ, σ)' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveDist(item.id);
              setSamples([]);
              if (item.id === 'normal') setCutoffX(params.mu);
              else if (item.id === 'binomial') setCutoffX(Math.round(params.n_binom * params.p_binom));
              else if (item.id === 'poisson') setCutoffX(params.lambda_pois);
              else if (item.id === 'exponential') setCutoffX(1 / params.lambda_exp);
              else if (item.id === 'uniform') setCutoffX((params.a_uni + params.b_uni) / 2);
              else if (item.id === 'bernoulli') setCutoffX(0.5);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer border ${
              activeDist === item.id
                ? 'bg-[#C85A32] text-white border-[#C85A32] shadow-2xs'
                : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:bg-white hover:text-[#1A1917]'
            }`}
          >
            {item.label}
          </button>
        ))}

        {/* Real-World Presets Ribbon */}
        <div className="w-full pt-2.5 mt-2 border-t border-[#E6E4DD] flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] font-mono text-[#8A8882] font-bold uppercase mr-1">Presets:</span>
          {activeDist === 'bernoulli' && (
            <>
              <button onClick={() => applyPreset('bern_fair')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Fair Coin (p=0.5)</button>
              <button onClick={() => applyPreset('bern_roulette')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Roulette Red</button>
              <button onClick={() => applyPreset('bern_rare')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Rare Event (p=0.05)</button>
            </>
          )}
          {activeDist === 'binomial' && (
            <>
              <button onClick={() => applyPreset('binom_10')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">10 Coin Flips</button>
              <button onClick={() => applyPreset('binom_defect')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Defect Rate (n=50)</button>
              <button onClick={() => applyPreset('binom_qc')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Quality Control</button>
            </>
          )}
          {activeDist === 'poisson' && (
            <>
              <button onClick={() => applyPreset('pois_call')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Call Center (λ=3)</button>
              <button onClick={() => applyPreset('pois_traffic')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Traffic Arrivals (λ=12)</button>
            </>
          )}
          {activeDist === 'exponential' && (
            <>
              <button onClick={() => applyPreset('exp_fast')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Fast Decay (λ=1.8)</button>
              <button onClick={() => applyPreset('exp_halflife')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Radioactive Half-Life</button>
            </>
          )}
          {activeDist === 'uniform' && (
            <>
              <button onClick={() => applyPreset('uni_die')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">6-Sided Die [1, 6]</button>
              <button onClick={() => applyPreset('uni_wait')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Bus Wait Time [0, 15]</button>
            </>
          )}
          {activeDist === 'normal' && (
            <>
              <button onClick={() => applyPreset('norm_iq')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">IQ Scale (μ=100, σ=15)</button>
              <button onClick={() => applyPreset('norm_height')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Adult Height (μ=168, σ=7)</button>
              <button onClick={() => applyPreset('norm_exam')} className="px-2 py-0.5 rounded bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border border-[#E6E4DD] font-mono text-[11px] cursor-pointer">Exam Scores (μ=75, σ=10)</button>
            </>
          )}

          {/* Normal Empirical Rule Chips */}
          {activeDist === 'normal' && (
            <div className="ml-auto flex items-center gap-1">
              <span className="text-[10px] font-mono text-[#8A8882]">Rule:</span>
              {(['none', '68', '95', '99.7'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setEmpBand(r)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer border ${
                    empBand === r
                      ? 'bg-[#C85A32] text-white border-[#C85A32]'
                      : 'bg-white text-[#585651] border-[#E6E4DD] hover:bg-[#F3F2EC]'
                  }`}
                >
                  {r === 'none' ? 'Off' : `±${r === '68' ? '1σ' : r === '95' ? '2σ' : '3σ'} (${r}%)`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 3. Main Stage: Responsive Layout based on controllerPos */}
      {controllerPos === 'below' ? (
        <div className="space-y-5">
          {renderCharts()}
          {renderParameterBars()}
        </div>
      ) : controllerPos === 'top' ? (
        <div className="space-y-5">
          {renderParameterBars()}
          {renderCharts()}
        </div>
      ) : controllerPos === 'left' ? (
        <div className="flex flex-col gap-5 lg:h-[calc(100vh-280px)] lg:min-h-[540px] lg:grid lg:grid-cols-[minmax(0,35fr)_minmax(0,65fr)] lg:overflow-hidden">
          <div className="order-2 lg:order-1 min-w-0 space-y-4 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {renderParameterBars()}
          </div>
          <div className="order-1 lg:order-2 min-w-0 lg:h-full lg:overflow-hidden">
            {renderCharts()}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5 lg:h-[calc(100vh-280px)] lg:min-h-[540px] lg:grid lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:overflow-hidden">
          <div className="order-1 min-w-0 lg:h-full lg:overflow-hidden">
            {renderCharts()}
          </div>
          <div className="order-2 min-w-0 space-y-4 lg:h-full lg:overflow-y-auto lg:pr-1.5">
            {renderParameterBars()}
          </div>
        </div>
      )}

      {/* 4. Live Monte Carlo Simulation Workbench */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E6E4DD]">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="w-4 h-4 text-[#C85A32]" />
              <h3 className="text-sm font-bold text-[#1A1917]">
                Live Monte Carlo Simulation Engine
              </h3>
            </div>
            <p className="text-xs text-[#585651]">
              Draw pseudo-random realizations directly from the active probability model and watch empirical moments converge.
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => addSamples(1)}
              className="px-3 py-1.5 bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-semibold rounded-md shadow-2xs font-mono transition-colors cursor-pointer"
            >
              +1 Trial
            </button>
            <button
              type="button"
              onClick={() => addSamples(25)}
              className="px-3 py-1.5 bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-semibold rounded-md shadow-2xs font-mono transition-colors cursor-pointer"
            >
              +25
            </button>
            <button
              type="button"
              onClick={() => addSamples(250)}
              className="px-3 py-1.5 bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-semibold rounded-md shadow-2xs font-mono transition-colors cursor-pointer"
            >
              +250
            </button>
            <button
              type="button"
              onClick={() => addSamples(2000)}
              className="px-3.5 py-1.5 bg-[#1A1917] hover:bg-[#33322E] text-white text-xs font-semibold rounded-md shadow-2xs font-mono transition-colors cursor-pointer"
            >
              +2,000 Trials 🎉
            </button>
            {samples.length > 0 && (
              <button
                type="button"
                onClick={clearSamples}
                className="p-1.5 text-[#75736E] hover:text-rose-600 hover:bg-rose-50 rounded-md border border-[#E6E4DD] transition-colors cursor-pointer"
                title="Clear simulation data"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Theoretical vs Empirical Convergence Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
            <span className="text-[10px] font-mono text-[#75736E] uppercase">Total Samples (N)</span>
            <div className="text-xl font-mono font-bold text-[#1A1917] mt-0.5">
              {samples.length.toLocaleString()}
            </div>
            <div className="text-[10px] text-[#75736E]">Simulated Trials</div>
          </div>

          <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
            <span className="text-[10px] font-mono text-[#75736E] uppercase">E[X] vs Sample Mean (x̄)</span>
            <div className="flex items-baseline justify-between mt-0.5">
              <span className="text-xs text-[#585651]">μ: <strong className="font-mono text-[#1A1917]">{theoreticalMoments.mean.toFixed(2)}</strong></span>
              <span className="text-sm font-mono font-bold text-[#C85A32]">
                {empiricalStats ? empiricalStats.mean.toFixed(2) : '—'}
              </span>
            </div>
            <div className="text-[10px] font-mono text-[#8A8882] mt-0.5">
              {empiricalStats ? `|Δ| = ${Math.abs(theoreticalMoments.mean - empiricalStats.mean).toFixed(4)}` : 'Awaiting data'}
            </div>
          </div>

          <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
            <span className="text-[10px] font-mono text-[#75736E] uppercase">Var(X) vs Sample (s²)</span>
            <div className="flex items-baseline justify-between mt-0.5">
              <span className="text-xs text-[#585651]">σ²: <strong className="font-mono text-[#1A1917]">{theoreticalMoments.variance.toFixed(2)}</strong></span>
              <span className="text-sm font-mono font-bold text-[#C85A32]">
                {empiricalStats ? empiricalStats.variance.toFixed(2) : '—'}
              </span>
            </div>
            <div className="text-[10px] font-mono text-[#8A8882] mt-0.5">
              {empiricalStats ? `|Δ| = ${Math.abs(theoreticalMoments.variance - empiricalStats.variance).toFixed(4)}` : 'Awaiting data'}
            </div>
          </div>

          <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
            <span className="text-[10px] font-mono text-[#75736E] uppercase">Std Dev (σ vs s)</span>
            <div className="flex items-baseline justify-between mt-0.5">
              <span className="text-xs text-[#585651]">σ: <strong className="font-mono text-[#1A1917]">{theoreticalMoments.stdDev.toFixed(2)}</strong></span>
              <span className="text-sm font-mono font-bold text-[#C85A32]">
                {empiricalStats ? empiricalStats.stdDev.toFixed(2) : '—'}
              </span>
            </div>
            <div className="text-[10px] font-mono text-[#8A8882] mt-0.5">
              {empiricalStats ? `|Δ| = ${Math.abs(theoreticalMoments.stdDev - empiricalStats.stdDev).toFixed(4)}` : 'Awaiting data'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
