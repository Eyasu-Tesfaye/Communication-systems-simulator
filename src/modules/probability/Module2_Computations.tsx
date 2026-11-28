import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Calculator,
  SlidersHorizontal,
  Sparkles,
  RotateCcw,
  PanelBottom,
  PanelTop,
  PanelLeft,
  PanelRight,
  TrendingUp,
  Activity,
} from 'lucide-react';
import { MathView } from '../../components/MathView';
import {
  normalPdf,
  normalCdf,
  binomialPmf,
  poissonPmf,
  exponentialPdf,
  exponentialCdf,
  uniformContPdf,
  uniformContCdf,
  uniformDiscPmf,
} from './math';
import {
  InteractiveChartViewport,
  computeAxisTicks,
  formatDynamicTick,
  PlotHoverPoint,
} from './InteractiveChartViewport';

type ComputationDist = 'normal' | 'binomial' | 'poisson' | 'exponential' | 'uniform';
type QueryOp = 'eq' | 'le' | 'lt' | 'ge' | 'gt' | 'between' | 'exterior';
type ControlsPosition = 'bottom' | 'top' | 'left' | 'right';

interface DiscreteDatum {
  k: number;
  pmf: number;
  cdf: number;
}

interface ContinuousDatum {
  x: number;
  pdf: number;
  cdf: number;
}

type DistributionData =
  | {
      kind: 'discrete';
      items: DiscreteDatum[];
      minK: number;
      maxK: number;
      peakY: number;
      tailMass: number;
    }
  | {
      kind: 'continuous';
      points: ContinuousDatum[];
      peakY: number;
    };

interface GuideLine {
  x: number;
  label: string;
}

interface HoverTooltipState {
  x: number;
  pdfPmf: number;
  cdf: number;
  normalApproxVal?: number;
  isInRegion: boolean;
  mouseX: number;
  mouseY: number;
  containerW: number;
  containerH: number;
}

export const Module2_Computations: React.FC = () => {
  const [dist, setDist] = useState<ComputationDist>('normal');
  const [controlsPosition, setControlsPosition] = useState<ControlsPosition>('right');
  const [uniformMode, setUniformMode] = useState<'continuous' | 'discrete'>('continuous');

  // Distribution parameters
  const [params, setParams] = useState({
    mu: 0,
    sigma: 1,
    n: 16,
    p: 0.5,
    lambda: 4,
    a: -2,
    b: 2,
  });

  // Query engine bounds
  const [queryOp, setQueryOp] = useState<QueryOp>('le');
  const [boundX, setBoundX] = useState<number>(0);
  const [boundA, setBoundA] = useState<number>(-1);
  const [boundB, setBoundB] = useState<number>(1);

  // Chart overlay toggles
  const [showCdfOverlay, setShowCdfOverlay] = useState<boolean>(false);
  const [showNormalApprox, setShowNormalApprox] = useState<boolean>(false);

  // Interactive hover & scrub refs
  const activeDragHandleRef = useRef<'x' | 'a' | 'b' | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverTooltipState | null>(null);

  const isDiscrete =
    dist === 'binomial' || dist === 'poisson' || (dist === 'uniform' && uniformMode === 'discrete');
  const supportsNormalApprox = dist === 'binomial' || dist === 'poisson';

  // Exact analytical moments (Mean & Std Dev) memoized strictly on distribution params
  const moments = useMemo(() => {
    switch (dist) {
      case 'normal':
        return { mean: params.mu, stdDev: params.sigma };
      case 'binomial': {
        const mean = params.n * params.p;
        const variance = params.n * params.p * (1 - params.p);
        return { mean, stdDev: Math.sqrt(Math.max(0, variance)) };
      }
      case 'poisson':
        return { mean: params.lambda, stdDev: Math.sqrt(Math.max(0, params.lambda)) };
      case 'exponential':
        return { mean: 1 / params.lambda, stdDev: 1 / params.lambda };
      case 'uniform': {
        if (uniformMode === 'discrete') {
          const low = Math.round(Math.min(params.a, params.b));
          const high = Math.round(Math.max(params.a, params.b));
          const count = high - low + 1;
          return {
            mean: (low + high) / 2,
            stdDev: Math.sqrt((count * count - 1) / 12),
          };
        }
        const low = Math.min(params.a, params.b);
        const high = Math.max(params.a, params.b);
        return {
          mean: (low + high) / 2,
          stdDev: (high - low) / Math.sqrt(12),
        };
      }
    }
  }, [dist, uniformMode, params.mu, params.sigma, params.n, params.p, params.lambda, params.a, params.b]);

  // Strict slider bounds (no -1 / n+1 padding for discrete distributions)
  const sliderBounds = useMemo(() => {
    switch (dist) {
      case 'normal': {
        const min = parseFloat((params.mu - 4 * params.sigma).toFixed(2));
        const max = parseFloat((params.mu + 4 * params.sigma).toFixed(2));
        return { min, max, step: 0.05 };
      }
      case 'binomial':
        return { min: 0, max: Math.max(1, Math.round(params.n)), step: 1 };
      case 'poisson': {
        const maxSupport = Math.max(12, Math.ceil(params.lambda + 4.5 * Math.sqrt(params.lambda)));
        return { min: 0, max: maxSupport, step: 1 };
      }
      case 'exponential': {
        const max = parseFloat(Math.max(4, 5 / params.lambda).toFixed(2));
        return { min: 0, max, step: 0.05 };
      }
      case 'uniform': {
        if (uniformMode === 'discrete') {
          const low = Math.round(Math.min(params.a, params.b));
          const high = Math.round(Math.max(params.a, params.b));
          return { min: low, max: high, step: 1 };
        }
        const span = Math.max(0.5, Math.abs(params.b - params.a));
        return {
          min: parseFloat((params.a - span * 0.3).toFixed(2)),
          max: parseFloat((params.b + span * 0.3).toFixed(2)),
          step: 0.05,
        };
      }
    }
  }, [dist, uniformMode, params.mu, params.sigma, params.n, params.lambda, params.a, params.b]);

  // Visual X-axis plot domain (keeps discrete edge bars & +-0.5 dashed lines comfortably inside the frame)
  const plotDomain = useMemo(() => {
    if (isDiscrete) {
      const span = Math.max(1, sliderBounds.max - sliderBounds.min);
      const edgePad = Math.max(0.6, span * 0.015);
      return {
        min: sliderBounds.min - edgePad,
        max: sliderBounds.max + edgePad,
      };
    }
    if (dist === 'exponential') {
      return { min: -0.2, max: sliderBounds.max };
    }
    return { min: sliderBounds.min, max: sliderBounds.max };
  }, [isDiscrete, dist, sliderBounds.min, sliderBounds.max]);

  // Automatically clamp cutoff bounds whenever support / n / distribution changes
  const clampToSlider = useCallback(
    (val: number, minB = sliderBounds.min, maxB = sliderBounds.max, discrete = isDiscrete) => {
      const clamped = Math.max(minB, Math.min(maxB, val));
      return discrete ? Math.round(clamped) : parseFloat(clamped.toFixed(2));
    },
    [sliderBounds.min, sliderBounds.max, isDiscrete]
  );

  useEffect(() => {
    setBoundX((prev) => clampToSlider(prev));
    setBoundA((prev) => clampToSlider(prev));
    setBoundB((prev) => clampToSlider(prev));
  }, [clampToSlider]);

  // Synchronous clamped active bounds so every render frame is guaranteed strictly in-bounds
  const activeBoundX = clampToSlider(boundX);
  const activeBoundA = clampToSlider(boundA);
  const activeBoundB = clampToSlider(boundB);

  // ==================== DECOUPLED MEMO 1: DISTRIBUTION WEIGHTS ====================
  // Memoized strictly on distribution parameters — never recomputes during cutoff scrubbing!
  const distributionData = useMemo<DistributionData>(() => {
    if (isDiscrete) {
      const minK = sliderBounds.min;
      const maxK = sliderBounds.max;
      const items: DiscreteDatum[] = [];
      let runningCdf = 0;
      let peakY = 0;

      for (let k = minK; k <= maxK; k++) {
        let pmf = 0;
        if (dist === 'binomial') {
          pmf = binomialPmf(k, params.n, params.p);
        } else if (dist === 'poisson') {
          pmf = poissonPmf(k, params.lambda);
        } else {
          pmf = uniformDiscPmf(k, params.a, params.b);
        }
        runningCdf = Math.min(1, runningCdf + pmf);
        if (pmf > peakY) peakY = pmf;
        items.push({ k, pmf, cdf: runningCdf });
      }

      const tailMass = dist === 'poisson' ? Math.max(0, 1 - runningCdf) : 0;
      return { kind: 'discrete', items, minK, maxK, peakY, tailMass };
    }

    // Continuous distribution sampling
    const steps = 240;
    const points: ContinuousDatum[] = [];
    let peakY = 0;
    const span = plotDomain.max - plotDomain.min;

    for (let i = 0; i <= steps; i++) {
      const x = plotDomain.min + (i / steps) * span;
      let pdf = 0;
      let cdf = 0;
      if (dist === 'normal') {
        pdf = normalPdf(x, params.mu, params.sigma);
        cdf = normalCdf(x, params.mu, params.sigma);
      } else if (dist === 'exponential') {
        pdf = exponentialPdf(x, params.lambda);
        cdf = exponentialCdf(x, params.lambda);
      } else {
        pdf = uniformContPdf(x, params.a, params.b);
        cdf = uniformContCdf(x, params.a, params.b);
      }
      if (pdf > peakY) peakY = pdf;
      points.push({ x, pdf, cdf });
    }

    // Ensure exact analytical peak is captured for sharp continuous distributions
    if (dist === 'normal') {
      peakY = Math.max(peakY, normalPdf(params.mu, params.mu, params.sigma));
    } else if (dist === 'exponential') {
      peakY = Math.max(peakY, params.lambda);
    } else if (dist === 'uniform' && params.b > params.a) {
      peakY = Math.max(peakY, 1 / (params.b - params.a));
    }

    return { kind: 'continuous', points, peakY };
  }, [
    dist,
    isDiscrete,
    params.mu,
    params.sigma,
    params.n,
    params.p,
    params.lambda,
    params.a,
    params.b,
    sliderBounds.min,
    sliderBounds.max,
    plotDomain.min,
    plotDomain.max,
  ]);

  // Normal approximation peak (curve points resampled dynamically across active zoomed xDomain)
  const normalApproxPeak = useMemo(() => {
    if (!showNormalApprox || !supportsNormalApprox || moments.stdDev <= 1e-4) return 0;
    return normalPdf(moments.mean, moments.mean, moments.stdDev);
  }, [showNormalApprox, supportsNormalApprox, moments.mean, moments.stdDev]);

  // Exact continuous evaluators for boundary points and tooltips
  const evalContinuousPdf = useCallback(
    (x: number) => {
      if (dist === 'normal') return normalPdf(x, params.mu, params.sigma);
      if (dist === 'exponential') return exponentialPdf(x, params.lambda);
      return uniformContPdf(x, params.a, params.b);
    },
    [dist, params.mu, params.sigma, params.lambda, params.a, params.b]
  );

  const evalContinuousCdf = useCallback(
    (x: number) => {
      if (dist === 'normal') return normalCdf(x, params.mu, params.sigma);
      if (dist === 'exponential') return exponentialCdf(x, params.lambda);
      return uniformContCdf(x, params.a, params.b);
    },
    [dist, params.mu, params.sigma, params.lambda, params.a, params.b]
  );

  // ==================== DECOUPLED MEMO 2: LIGHTWEIGHT CUTOFF EVALUATION ====================
  // Runs in O(n) arithmetic over memoized distributionData without recalculating lgamma/PMF weights
  const queryEvaluation = useMemo(() => {
    if (distributionData.kind === 'discrete') {
      const { items, minK, maxK, tailMass } = distributionData;
      const x = Math.round(activeBoundX);
      const low = Math.round(Math.min(activeBoundA, activeBoundB));
      const high = Math.round(Math.max(activeBoundA, activeBoundB));

      const shadedFlags = new Array<boolean>(items.length);
      let prob = 0;
      let latexLabel = '';
      let formulaText = '';
      let guideLines: GuideLine[] = [];

      for (let i = 0; i < items.length; i++) {
        const k = items[i].k;
        let match = false;
        switch (queryOp) {
          case 'eq':
            match = k === x;
            break;
          case 'le':
            match = k <= x;
            break;
          case 'lt':
            match = k < x;
            break;
          case 'ge':
            match = k >= x;
            break;
          case 'gt':
            match = k > x;
            break;
          case 'between':
            match = k >= low && k <= high;
            break;
          case 'exterior':
            match = k < low || k > high;
            break;
        }
        shadedFlags[i] = match;
        if (match) prob += items[i].pmf;
      }

      // Include analytical infinite-tail remainder for Poisson upper-tail queries
      if (dist === 'poisson' && (queryOp === 'ge' || queryOp === 'gt' || queryOp === 'exterior')) {
        prob += tailMass;
      }

      const upperSymbol = dist === 'poisson' ? '∞' : `${maxK}`;

      switch (queryOp) {
        case 'eq':
          latexLabel = `P(X = ${x})`;
          formulaText = `P(X = ${x})`;
          guideLines = [{ x, label: `x = ${x}` }];
          break;
        case 'le':
          latexLabel = `P(X \\le ${x})`;
          formulaText = `∑ P(X = k) for k = ${minK}..${x}`;
          guideLines = [{ x: x + 0.5, label: `x + 0.5` }];
          break;
        case 'lt':
          latexLabel = `P(X < ${x})`;
          formulaText =
            x > minK ? `∑ P(X = k) for k = ${minK}..${x - 1}` : `∅ (no integer k < ${minK})`;
          guideLines = [{ x: x - 0.5, label: `x - 0.5` }];
          break;
        case 'ge':
          latexLabel = `P(X \\ge ${x})`;
          formulaText = `∑ P(X = k) for k = ${x}..${upperSymbol}`;
          guideLines = [{ x: x - 0.5, label: `x - 0.5` }];
          break;
        case 'gt':
          latexLabel = `P(X > ${x})`;
          formulaText =
            dist === 'poisson' || x < maxK
              ? `∑ P(X = k) for k = ${x + 1}..${upperSymbol}`
              : `∅ (no integer k > ${maxK})`;
          guideLines = [{ x: x + 0.5, label: `x + 0.5` }];
          break;
        case 'between':
          latexLabel = `P(${low} \\le X \\le ${high})`;
          formulaText = `∑ P(X = k) for k = ${low}..${high}`;
          guideLines = [
            { x: low - 0.5, label: `a = ${low}` },
            { x: high + 0.5, label: `b = ${high}` },
          ];
          break;
        case 'exterior': {
          latexLabel = `P(X < ${low} \\text{ or } X > ${high})`;
          const parts: string[] = [];
          if (low > minK) parts.push(`k = ${minK}..${low - 1}`);
          if (dist === 'poisson' || high < maxK) parts.push(`k = ${high + 1}..${upperSymbol}`);
          formulaText =
            parts.length > 0 ? `∑ P(X = k) for ${parts.join(', ')}` : `∅ (all k within [${low}, ${high}])`;
          guideLines = [
            { x: low - 0.5, label: `a = ${low}` },
            { x: high + 0.5, label: `b = ${high}` },
          ];
          break;
        }
      }

      return {
        prob: Math.max(0, Math.min(1, prob)),
        latexLabel,
        formulaText,
        guideLines,
        shadedFlags,
      };
    }

    // Continuous probability evaluation
    const x = activeBoundX;
    const low = Math.min(activeBoundA, activeBoundB);
    const high = Math.max(activeBoundA, activeBoundB);
    const lowerInf = dist === 'exponential' ? '0' : '-∞';

    let prob = 0;
    let latexLabel = '';
    let formulaText = '';
    let guideLines: GuideLine[] = [];

    switch (queryOp) {
      case 'eq':
        prob = 0;
        latexLabel = `P(X = ${x.toFixed(2)}) = 0.0000`;
        formulaText = `∫[${x.toFixed(2)}, ${x.toFixed(2)}] f(t) dt = 0`;
        guideLines = [{ x, label: `x = ${x.toFixed(2)}` }];
        break;
      case 'le':
        prob = evalContinuousCdf(x);
        latexLabel = `P(X \\le ${x.toFixed(2)})`;
        formulaText = `∫(${lowerInf}, ${x.toFixed(2)}] f(t) dt = F(${x.toFixed(2)})`;
        guideLines = [{ x, label: `x = ${x.toFixed(2)}` }];
        break;
      case 'lt':
        prob = evalContinuousCdf(x);
        latexLabel = `P(X < ${x.toFixed(2)})`;
        formulaText = `∫(${lowerInf}, ${x.toFixed(2)}) f(t) dt = F(${x.toFixed(2)})`;
        guideLines = [{ x, label: `x = ${x.toFixed(2)}` }];
        break;
      case 'ge':
        prob = 1 - evalContinuousCdf(x);
        latexLabel = `P(X \\ge ${x.toFixed(2)})`;
        formulaText = `∫[${x.toFixed(2)}, +∞) f(t) dt = 1 - F(${x.toFixed(2)})`;
        guideLines = [{ x, label: `x = ${x.toFixed(2)}` }];
        break;
      case 'gt':
        prob = 1 - evalContinuousCdf(x);
        latexLabel = `P(X > ${x.toFixed(2)})`;
        formulaText = `∫(${x.toFixed(2)}, +∞) f(t) dt = 1 - F(${x.toFixed(2)})`;
        guideLines = [{ x, label: `x = ${x.toFixed(2)}` }];
        break;
      case 'between':
        prob = Math.max(0, evalContinuousCdf(high) - evalContinuousCdf(low));
        latexLabel = `P(${low.toFixed(2)} \\le X \\le ${high.toFixed(2)})`;
        formulaText = `∫[${low.toFixed(2)}, ${high.toFixed(2)}] f(t) dt = F(${high.toFixed(2)}) - F(${low.toFixed(2)})`;
        guideLines = [
          { x: low, label: `a = ${low.toFixed(2)}` },
          { x: high, label: `b = ${high.toFixed(2)}` },
        ];
        break;
      case 'exterior':
        prob = Math.max(0, evalContinuousCdf(low) + (1 - evalContinuousCdf(high)));
        latexLabel = `P(X < ${low.toFixed(2)} \\text{ or } X > ${high.toFixed(2)})`;
        formulaText = `1 - ∫[${low.toFixed(2)}, ${high.toFixed(2)}] f(t) dt`;
        guideLines = [
          { x: low, label: `a = ${low.toFixed(2)}` },
          { x: high, label: `b = ${high.toFixed(2)}` },
        ];
        break;
    }

    return {
      prob: Math.max(0, Math.min(1, prob)),
      latexLabel,
      formulaText,
      guideLines,
      shadedFlags: null as boolean[] | null,
    };
  }, [
    distributionData,
    queryOp,
    activeBoundX,
    activeBoundA,
    activeBoundB,
    dist,
    evalContinuousCdf,
  ]);

  // ==================== DYNAMIC VIEWPORT GEOMETRY & INTERACTION ====================
  const chartPadding = useMemo(
    () => ({
      top: 22,
      right: showCdfOverlay ? 54 : 24,
      bottom: 42,
      left: 56,
    }),
    [showCdfOverlay]
  );

  // Clean Y-axis max scaled from 0 to max(Y) * 1.15
  const yMax = useMemo(() => {
    let peak = distributionData.peakY;
    if (normalApproxPeak > 0 && moments.stdDev >= 0.35) {
      peak = Math.max(peak, normalApproxPeak);
    }
    return Math.max(0.005, peak * 1.15);
  }, [distributionData.peakY, normalApproxPeak, moments.stdDev]);

  const baseXDomain = useMemo<[number, number]>(
    () => [plotDomain.min, plotDomain.max],
    [plotDomain.min, plotDomain.max]
  );
  const baseYDomain = useMemo<[number, number]>(() => [0, yMax], [yMax]);

  // Conflict-free stationary click handler (works at 1x and while zoomed!)
  const handlePlotClick = useCallback(
    (dataX: number) => {
      const snapped = clampToSlider(dataX);
      if (queryOp === 'between' || queryOp === 'exterior') {
        const distToA = Math.abs(snapped - activeBoundA);
        const distToB = Math.abs(snapped - activeBoundB);
        if (distToA <= distToB) setBoundA(snapped);
        else setBoundB(snapped);
      } else {
        setBoundX(snapped);
      }
    },
    [clampToSlider, queryOp, activeBoundA, activeBoundB]
  );

  // Smooth threshold scrubbing at 1x (yields automatically to click-and-drag pan when zoomed)
  const handlePlotScrub = useCallback(
    (dataX: number, _dataY: number, phase: 'start' | 'move' | 'end') => {
      if (phase === 'end') {
        activeDragHandleRef.current = null;
        return;
      }
      const snapped = clampToSlider(dataX);
      if (phase === 'start') {
        if (queryOp === 'between' || queryOp === 'exterior') {
          const distToA = Math.abs(snapped - activeBoundA);
          const distToB = Math.abs(snapped - activeBoundB);
          if (distToA <= distToB) {
            activeDragHandleRef.current = 'a';
            setBoundA(snapped);
          } else {
            activeDragHandleRef.current = 'b';
            setBoundB(snapped);
          }
        } else {
          activeDragHandleRef.current = 'x';
          setBoundX(snapped);
        }
        return;
      }
      if (activeDragHandleRef.current === 'x') setBoundX(snapped);
      else if (activeDragHandleRef.current === 'a') setBoundA(snapped);
      else if (activeDragHandleRef.current === 'b') setBoundB(snapped);
    },
    [clampToSlider, queryOp, activeBoundA, activeBoundB]
  );

  // Hover tooltip synchronized to live zoomed/expanded plot coordinates
  const handlePlotHover = useCallback(
    (pt: PlotHoverPoint | null) => {
      if (!pt || !pt.isInsidePlot) {
        setHoverInfo(null);
        return;
      }

      if (distributionData.kind === 'discrete') {
        const k = Math.max(
          distributionData.minK,
          Math.min(distributionData.maxK, Math.round(pt.dataX))
        );
        const idx = k - distributionData.minK;
        const item = distributionData.items[idx];
        if (!item) {
          setHoverInfo(null);
          return;
        }
        const normalApproxVal =
          showNormalApprox && supportsNormalApprox && moments.stdDev > 1e-4
            ? normalPdf(k, moments.mean, moments.stdDev)
            : undefined;
        setHoverInfo({
          x: k,
          pdfPmf: item.pmf,
          cdf: item.cdf,
          normalApproxVal,
          isInRegion: Boolean(queryEvaluation.shadedFlags?.[idx]),
          mouseX: pt.pxX,
          mouseY: pt.pxY,
          containerW: pt.width,
          containerH: pt.height,
        });
      } else {
        const clampedX = Math.max(plotDomain.min, Math.min(plotDomain.max, pt.dataX));
        const pdf = evalContinuousPdf(clampedX);
        const cdf = evalContinuousCdf(clampedX);
        const low = Math.min(activeBoundA, activeBoundB);
        const high = Math.max(activeBoundA, activeBoundB);
        let inRegion = false;
        if (queryOp === 'le' || queryOp === 'lt') inRegion = clampedX <= activeBoundX;
        else if (queryOp === 'ge' || queryOp === 'gt') inRegion = clampedX >= activeBoundX;
        else if (queryOp === 'between') inRegion = clampedX >= low && clampedX <= high;
        else if (queryOp === 'exterior') inRegion = clampedX < low || clampedX > high;

        setHoverInfo({
          x: clampedX,
          pdfPmf: pdf,
          cdf,
          isInRegion: inRegion,
          mouseX: pt.pxX,
          mouseY: pt.pxY,
          containerW: pt.width,
          containerH: pt.height,
        });
      }
    },
    [
      distributionData,
      showNormalApprox,
      supportsNormalApprox,
      moments.mean,
      moments.stdDev,
      queryEvaluation.shadedFlags,
      plotDomain.min,
      plotDomain.max,
      evalContinuousPdf,
      evalContinuousCdf,
      activeBoundX,
      activeBoundA,
      activeBoundB,
      queryOp,
    ]
  );

  // Helper to update trials n and immediately clamp bounds
  const handleUpdateN = (newN: number) => {
    const safeN = Math.max(1, Math.min(500, Math.round(newN)));
    setParams((prev) => ({ ...prev, n: safeN }));
    setBoundX((prev) => Math.max(0, Math.min(safeN, Math.round(prev))));
    setBoundA((prev) => Math.max(0, Math.min(safeN, Math.round(prev))));
    setBoundB((prev) => Math.max(0, Math.min(safeN, Math.round(prev))));
  };

  // Helper for Binomial presets with immediate clamping
  const applyBinomialPreset = (newN: number, newP: number) => {
    setParams((prev) => ({ ...prev, n: newN, p: newP }));
    setBoundX((prev) => Math.max(0, Math.min(newN, Math.round(prev))));
    setBoundA((prev) => Math.max(0, Math.min(newN, Math.round(prev))));
    setBoundB((prev) => Math.max(0, Math.min(newN, Math.round(prev))));
  };

  // Dynamic chart title
  const chartTitle = isDiscrete
    ? 'Discrete PMF Summation & Probability Shading'
    : 'Definite Integral & Probability Shading';

  return (
    <div className="space-y-6">
      {/* 1. Header & Layout Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E6E4DD]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FBF4F0] text-[#C85A32] border border-[#C85A32]/20">
              MODULE 02
            </span>
            <span className="text-xs font-semibold text-[#75736E] uppercase tracking-wider font-mono">
              Analytical Query Engine
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
            PMF, CDF & PDF Computations
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#585651]">
            Compute cumulative probabilities, survival tails, discrete point masses, and definite integrals.
          </p>
        </div>

        {/* Layout Position Switcher */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-[#75736E] font-mono">Layout:</span>
          <div
            role="group"
            aria-label="Controls layout position"
            className="inline-flex rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6]"
          >
            {(
              [
                { id: 'bottom', label: 'Bottom', Icon: PanelBottom },
                { id: 'top', label: 'Top', Icon: PanelTop },
                { id: 'left', label: 'Left', Icon: PanelLeft },
                { id: 'right', label: 'Right', Icon: PanelRight },
              ] as const
            ).map(({ id, label, Icon }) => {
              const isActive = controlsPosition === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setControlsPosition(id)}
                  aria-pressed={isActive}
                  title={`Place controls on ${label.toLowerCase()}`}
                  className={`px-2 py-1 rounded text-[11px] font-mono flex items-center gap-1 font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white shadow-2xs text-[#C85A32] border border-[#E6E4DD]'
                      : 'text-[#75736E] hover:text-[#1A1917] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Distribution Selection Ribbon */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-3 rounded-lg border border-[#E6E4DD] shadow-2xs">
        <span className="text-xs font-mono font-bold text-[#8A8882] uppercase tracking-wider pl-2 pr-1">
          Distribution:
        </span>
        {(
          [
            { id: 'normal', label: 'Normal (μ, σ)' },
            { id: 'binomial', label: 'Binomial (n, p)' },
            { id: 'poisson', label: 'Poisson (λ)' },
            { id: 'exponential', label: 'Exponential (λ)' },
            { id: 'uniform', label: 'Uniform (a, b)' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setDist(item.id);
              setHoverInfo(null);
              if (item.id === 'normal') {
                setBoundX(params.mu);
                setBoundA(parseFloat((params.mu - params.sigma).toFixed(2)));
                setBoundB(parseFloat((params.mu + params.sigma).toFixed(2)));
              } else if (item.id === 'binomial') {
                const meanK = Math.max(0, Math.min(params.n, Math.round(params.n * params.p)));
                setBoundX(meanK);
                setBoundA(Math.max(0, meanK - 2));
                setBoundB(Math.min(params.n, meanK + 2));
              } else if (item.id === 'poisson') {
                const maxSup = Math.max(12, Math.ceil(params.lambda + 4.5 * Math.sqrt(params.lambda)));
                const meanK = Math.max(0, Math.min(maxSup, Math.round(params.lambda)));
                setBoundX(meanK);
                setBoundA(Math.max(0, meanK - 2));
                setBoundB(Math.min(maxSup, meanK + 2));
              } else if (item.id === 'exponential') {
                setBoundX(parseFloat((1 / params.lambda).toFixed(2)));
                setBoundA(0.5);
                setBoundB(parseFloat((2 / params.lambda).toFixed(2)));
              } else if (item.id === 'uniform') {
                const mid = (params.a + params.b) / 2;
                setBoundX(uniformMode === 'discrete' ? Math.round(mid) : parseFloat(mid.toFixed(2)));
                setBoundA(uniformMode === 'discrete' ? Math.round(params.a) : params.a);
                setBoundB(uniformMode === 'discrete' ? Math.round(params.b) : params.b);
              }
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer border ${
              dist === item.id
                ? 'bg-[#C85A32] text-white border-[#C85A32] shadow-2xs'
                : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:bg-white hover:text-[#1A1917]'
            }`}
          >
            {item.label}
          </button>
        ))}

        {dist === 'uniform' && (
          <div className="ml-auto flex items-center gap-1 border-l border-[#E6E4DD] pl-3">
            <button
              type="button"
              onClick={() => setUniformMode('continuous')}
              className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer border ${
                uniformMode === 'continuous'
                  ? 'bg-[#1A1917] text-white border-[#1A1917]'
                  : 'bg-white text-[#585651] border-[#E6E4DD]'
              }`}
            >
              Continuous
            </button>
            <button
              type="button"
              onClick={() => {
                setUniformMode('discrete');
                const intA = Math.round(params.a);
                const intB = Math.max(intA + 1, Math.round(params.b));
                setParams((p) => ({ ...p, a: intA, b: intB }));
              }}
              className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer border ${
                uniformMode === 'discrete'
                  ? 'bg-[#1A1917] text-white border-[#1A1917]'
                  : 'bg-white text-[#585651] border-[#E6E4DD]'
              }`}
            >
              Discrete
            </button>
          </div>
        )}
      </div>

      {/* 3. Main Stage (4-Position Flexible Layout) */}
      <div
        className={
          controlsPosition === 'right'
            ? 'flex flex-col gap-5 lg:h-[calc(100vh-260px)] lg:min-h-[560px] lg:grid lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] lg:overflow-hidden'
            : controlsPosition === 'left'
              ? 'flex flex-col gap-5 lg:h-[calc(100vh-260px)] lg:min-h-[560px] lg:grid lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)] lg:overflow-hidden'
              : 'flex flex-col gap-5'
        }
      >
        {/* Graph Display Area */}
        <div
          className={`min-w-0 ${
            controlsPosition === 'top'
              ? 'order-2'
              : controlsPosition === 'left'
                ? 'order-1 lg:order-2 lg:h-full lg:overflow-hidden'
                : controlsPosition === 'right'
                  ? 'order-1 lg:h-full lg:overflow-hidden'
                  : 'order-1'
          }`}
        >
          <InteractiveChartViewport
            title={chartTitle}
            subtitle="Click to snap threshold · Scroll or pinch to zoom · Drag to pan when zoomed"
            baseXDomain={baseXDomain}
            baseYDomain={baseYDomain}
            padding={chartPadding}
            resetKey={`${dist}-${uniformMode}`}
            cardClassName={
              controlsPosition === 'left' || controlsPosition === 'right'
                ? 'p-5 space-y-3 lg:h-full lg:overflow-hidden'
                : 'p-4 space-y-2.5'
            }
            plotClassName={
              controlsPosition === 'left' || controlsPosition === 'right'
                ? 'h-72 lg:flex-1 lg:min-h-0'
                : 'h-60 sm:h-64'
            }
            minHeight={220}
            onPlotClick={handlePlotClick}
            onPlotScrub={handlePlotScrub}
            onPlotHover={handlePlotHover}
            headerExtra={
              <>
                {/* CDF Overlay Toggle */}
                <button
                  type="button"
                  onClick={() => setShowCdfOverlay((prev) => !prev)}
                  aria-pressed={showCdfOverlay}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                    showCdfOverlay
                      ? 'bg-[#EEF5F9] text-[#2E6282] border-[#3B6E8C]/40'
                      : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917] hover:bg-white'
                  }`}
                  title="Overlay Cumulative Distribution Function F(x) on right-hand axis"
                >
                  <TrendingUp className="w-3 h-3" />
                  <span>CDF Overlay</span>
                </button>

                {/* Normal Approximation Toggle (Binomial & Poisson) */}
                {supportsNormalApprox && (
                  <button
                    type="button"
                    onClick={() => setShowNormalApprox((prev) => !prev)}
                    aria-pressed={showNormalApprox}
                    className={`px-2 py-1 rounded text-[11px] font-mono font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                      showNormalApprox
                        ? 'bg-[#EDF6F1] text-[#245A41] border-[#2D6A4F]/40'
                        : 'bg-[#FAF9F6] text-[#585651] border-[#E6E4DD] hover:text-[#1A1917] hover:bg-white'
                    }`}
                    title={`Overlay Gaussian PDF N(μ=${moments.mean.toFixed(2)}, σ²=${(moments.stdDev * moments.stdDev).toFixed(2)})`}
                  >
                    <Activity className="w-3 h-3" />
                    <span>Normal Approx</span>
                  </button>
                )}

                <span className="text-xs font-mono font-bold text-[#C85A32] bg-[#FBF4F0] px-2 py-0.5 rounded border border-[#C85A32]/20">
                  P = {queryEvaluation.prob.toFixed(4)}
                </span>
              </>
            }
            legendBar={
              showCdfOverlay || (showNormalApprox && supportsNormalApprox) ? (
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#585651]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#C85A32] inline-block" />
                    <span>{isDiscrete ? 'PMF P(X = k)' : 'PDF f(x)'}</span>
                  </span>
                  {showCdfOverlay && (
                    <span className="inline-flex items-center gap-1.5 text-[#2E6282]">
                      <span className="w-3.5 h-0.5 bg-[#3B6E8C] inline-block" />
                      <span>CDF F(x) [Right Axis]</span>
                    </span>
                  )}
                  {showNormalApprox && supportsNormalApprox && (
                    <span className="inline-flex items-center gap-1.5 text-[#245A41]">
                      <span className="w-3.5 h-0 border-t-2 border-dashed border-[#2D6A4F] inline-block" />
                      <span>
                        N({moments.mean.toFixed(2)}, {moments.stdDev.toFixed(2)}²)
                      </span>
                    </span>
                  )}
                </div>
              ) : undefined
            }
            renderOverlay={() =>
              hoverInfo ? (
                <div
                  className="absolute z-20 pointer-events-none bg-[#1A1917]/95 text-white text-[11px] rounded-md shadow-md py-1.5 px-2.5 font-mono border border-[#3E3C37] min-w-[154px]"
                  style={{
                    left: `${
                      hoverInfo.mouseX + 14 + 170 > hoverInfo.containerW
                        ? Math.max(8, hoverInfo.mouseX - 174)
                        : Math.max(8, hoverInfo.mouseX + 14)
                    }px`,
                    top: `${Math.max(8, Math.min(hoverInfo.containerH - 82, hoverInfo.mouseY - 52))}px`,
                  }}
                >
                  <div className="flex items-center justify-between gap-3 border-b border-[#3E3C37] pb-1 mb-1">
                    <span className="font-bold text-[#FAF9F6]">
                      {isDiscrete ? `k = ${hoverInfo.x}` : `x = ${hoverInfo.x.toFixed(2)}`}
                    </span>
                    <span
                      className={`text-[9.5px] font-semibold px-1 py-0.2 rounded ${
                        hoverInfo.isInRegion
                          ? 'bg-[#C85A32]/30 text-[#F5A88A]'
                          : 'bg-white/10 text-[#B8B5AD]'
                      }`}
                    >
                      {hoverInfo.isInRegion ? 'In Region' : 'Outside'}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex justify-between gap-3">
                      <span className="text-[#A8A59E]">
                        {isDiscrete ? `P(X = ${hoverInfo.x}):` : 'f(x):'}
                      </span>
                      <span className="font-semibold text-white">
                        {hoverInfo.pdfPmf.toFixed(4)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-[#A8A59E]">
                        {isDiscrete ? `P(X ≤ ${hoverInfo.x}):` : 'P(X ≤ x):'}
                      </span>
                      <span className="font-semibold text-[#F5A88A]">
                        {hoverInfo.cdf.toFixed(4)}
                      </span>
                    </div>
                    {hoverInfo.normalApproxVal !== undefined && (
                      <div className="flex justify-between gap-3 pt-0.5 border-t border-[#3E3C37]/80">
                        <span className="text-[#8BC9A8]">N(μ, σ²):</span>
                        <span className="font-semibold text-[#A7DFC0]">
                          {hoverInfo.normalApproxVal.toFixed(4)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : null
            }
          >
            {(ctx) => {
              const { pad, plotW, plotH, width, height, xDomain, yDomain, xToPx, yToPx, clipId } = ctx;
              const xSpan = Math.max(1e-9, xDomain[1] - xDomain[0]);
              const ySpan = Math.max(1e-9, yDomain[1] - yDomain[0]);
              const cdfYToPx = (c: number) =>
                pad.top + plotH - Math.max(0, Math.min(1, c)) * plotH;

              // Dynamic Y ticks matching live zoomed yDomain
              const yTicks = computeAxisTicks(
                yDomain[0],
                yDomain[1],
                Math.max(4, Math.min(7, Math.floor(plotH / 38)))
              );

              // Dynamic X ticks matching live zoomed xDomain
              const xTickCount = Math.max(5, Math.min(12, Math.floor(plotW / 58)));
              let xMajorTicks: number[] = [];
              let xMinorTicks: number[] = [];
              if (distributionData.kind === 'discrete') {
                const visMinK = Math.max(distributionData.minK, Math.ceil(xDomain[0]));
                const visMaxK = Math.min(distributionData.maxK, Math.floor(xDomain[1]));
                if (visMaxK >= visMinK) {
                  xMajorTicks = computeAxisTicks(visMinK, visMaxK, xTickCount, true).filter(
                    (k) => k >= distributionData.minK && k <= distributionData.maxK
                  );
                  const step =
                    xMajorTicks.length >= 2 ? Math.abs(xMajorTicks[1] - xMajorTicks[0]) : 1;
                  if (step > 1 && visMaxK - visMinK <= 60) {
                    const majorSet = new Set(xMajorTicks);
                    for (let k = visMinK; k <= visMaxK; k++) {
                      if (!majorSet.has(k)) xMinorTicks.push(k);
                    }
                  }
                }
              } else {
                xMajorTicks = computeAxisTicks(xDomain[0], xDomain[1], xTickCount);
              }

              // Dynamically resampled continuous curve & shaded regions over active xDomain
              let contCurvePath = '';
              const contShadedPaths: string[] = [];
              if (distributionData.kind === 'continuous') {
                const steps = 200;
                const curvePts: string[] = [];
                for (let i = 0; i <= steps; i++) {
                  const xv = xDomain[0] + (i / steps) * xSpan;
                  const yv = evalContinuousPdf(xv);
                  curvePts.push(`${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(yv).toFixed(1)}`);
                }
                contCurvePath = curvePts.join(' ');

                if (queryOp !== 'eq') {
                  const baseY = yToPx(0);
                  const buildInterval = (xStart: number, xEnd: number): string | null => {
                    const s = Math.max(xDomain[0], Math.max(plotDomain.min, xStart));
                    const e = Math.min(xDomain[1], Math.min(plotDomain.max, xEnd));
                    if (e <= s + 1e-9) return null;
                    const segSteps = 120;
                    let d = `M ${xToPx(s).toFixed(1)} ${baseY.toFixed(1)}`;
                    for (let i = 0; i <= segSteps; i++) {
                      const xv = s + (i / segSteps) * (e - s);
                      d += ` L ${xToPx(xv).toFixed(1)} ${yToPx(evalContinuousPdf(xv)).toFixed(1)}`;
                    }
                    d += ` L ${xToPx(e).toFixed(1)} ${baseY.toFixed(1)} Z`;
                    return d;
                  };

                  const low = Math.min(activeBoundA, activeBoundB);
                  const high = Math.max(activeBoundA, activeBoundB);
                  if (queryOp === 'le' || queryOp === 'lt') {
                    const p = buildInterval(plotDomain.min, activeBoundX);
                    if (p) contShadedPaths.push(p);
                  } else if (queryOp === 'ge' || queryOp === 'gt') {
                    const p = buildInterval(activeBoundX, plotDomain.max);
                    if (p) contShadedPaths.push(p);
                  } else if (queryOp === 'between') {
                    const p = buildInterval(low, high);
                    if (p) contShadedPaths.push(p);
                  } else if (queryOp === 'exterior') {
                    const pL = buildInterval(plotDomain.min, low);
                    const pR = buildInterval(high, plotDomain.max);
                    if (pL) contShadedPaths.push(pL);
                    if (pR) contShadedPaths.push(pR);
                  }
                }
              }

              // Discrete bar sizing scaled to active zoomed xDomain
              const unitPx = plotW / xSpan;
              const barWidth = Math.max(0.9, Math.min(48, unitPx * 0.72));
              const barStrokeWidth = barWidth < 3 ? 0 : barWidth < 6 ? 0.5 : 1;

              // Normal Approximation overlay resampled over active xDomain
              let normalApproxPathStr: string | null = null;
              if (showNormalApprox && supportsNormalApprox && moments.stdDev > 1e-4) {
                const steps = 160;
                const pts: string[] = [];
                for (let i = 0; i <= steps; i++) {
                  const xv = xDomain[0] + (i / steps) * xSpan;
                  const yv = normalPdf(xv, moments.mean, moments.stdDev);
                  pts.push(`${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(yv).toFixed(1)}`);
                }
                normalApproxPathStr = pts.join(' ');
              }

              // CDF Overlay path resampled over active xDomain
              let cdfPathStr: string | null = null;
              const cdfDots: Array<{ cx: number; cy: number }> = [];
              if (showCdfOverlay) {
                if (distributionData.kind === 'discrete') {
                  const { items, minK } = distributionData;
                  const visStartIdx = Math.max(0, Math.floor(xDomain[0]) - minK - 1);
                  const visEndIdx = Math.min(items.length - 1, Math.ceil(xDomain[1]) - minK + 1);
                  if (items.length > 0 && visStartIdx <= visEndIdx) {
                    const cmds: string[] = [];
                    const prevCdf = visStartIdx > 0 ? items[visStartIdx - 1].cdf : 0;
                    const startPx = xToPx(Math.min(xDomain[0], items[visStartIdx].k));
                    cmds.push(`M ${startPx.toFixed(1)} ${cdfYToPx(prevCdf).toFixed(1)}`);
                    for (let i = visStartIdx; i <= visEndIdx; i++) {
                      const item = items[i];
                      const x1 = xToPx(item.k);
                      const x2 = xToPx(item.k + 1);
                      const y = cdfYToPx(item.cdf);
                      cmds.push(`L ${x1.toFixed(1)} ${y.toFixed(1)} L ${x2.toFixed(1)} ${y.toFixed(1)}`);
                      if (visEndIdx - visStartIdx <= 45) {
                        cdfDots.push({ cx: x1, cy: y });
                      }
                    }
                    cdfPathStr = cmds.join(' ');
                  }
                } else {
                  const steps = 180;
                  const pts: string[] = [];
                  for (let i = 0; i <= steps; i++) {
                    const xv = xDomain[0] + (i / steps) * xSpan;
                    pts.push(
                      `${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${cdfYToPx(evalContinuousCdf(xv)).toFixed(1)}`
                    );
                  }
                  cdfPathStr = pts.join(' ');
                }
              }

              const baselineY = yToPx(0);

              return (
                <>
                  {/* Horizontal Grid Lines & Left Y-Axis Ticks */}
                  {yTicks.map((val, idx) => {
                    const py = yToPx(val);
                    if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                    const isZero = Math.abs(val) < 1e-10;
                    return (
                      <g key={`y-${idx}`}>
                        <line
                          x1={pad.left}
                          y1={py}
                          x2={pad.left + plotW}
                          y2={py}
                          stroke={isZero ? '#8A8882' : '#E6E4DD'}
                          strokeWidth={isZero ? '1.5' : '1'}
                          strokeDasharray={isZero ? undefined : '2 3'}
                        />
                        <line
                          x1={pad.left - 4}
                          y1={py}
                          x2={pad.left}
                          y2={py}
                          stroke="#8A8882"
                          strokeWidth="1"
                        />
                        <text
                          x={pad.left - 7}
                          y={py + 3}
                          fill="#75736E"
                          fontSize="9.5"
                          fontFamily="monospace"
                          textAnchor="end"
                        >
                          {formatDynamicTick(val, ySpan)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bottom X-Axis Spine */}
                  <line
                    x1={pad.left}
                    y1={pad.top + plotH}
                    x2={pad.left + plotW}
                    y2={pad.top + plotH}
                    stroke="#8A8882"
                    strokeWidth="1.5"
                  />

                  {/* Left Y-Axis Spine & Label */}
                  <line
                    x1={pad.left}
                    y1={pad.top}
                    x2={pad.left}
                    y2={pad.top + plotH}
                    stroke="#8A8882"
                    strokeWidth="1.25"
                  />
                  <text
                    x={14}
                    y={pad.top + plotH / 2}
                    fill="#585651"
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="600"
                    textAnchor="middle"
                    transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
                  >
                    {isDiscrete ? 'P(X = k)' : 'f(x)'}
                  </text>

                  {/* Secondary Right-Hand Y-Axis (0 to 1) when CDF Overlay is active */}
                  {showCdfOverlay && (
                    <g>
                      <line
                        x1={pad.left + plotW}
                        y1={pad.top}
                        x2={pad.left + plotW}
                        y2={pad.top + plotH}
                        stroke="#3B6E8C"
                        strokeWidth="1.25"
                      />
                      {[0, 0.25, 0.5, 0.75, 1].map((cVal) => {
                        const py = cdfYToPx(cVal);
                        return (
                          <g key={`cdf-y-${cVal}`}>
                            <line
                              x1={pad.left + plotW}
                              y1={py}
                              x2={pad.left + plotW + 4}
                              y2={py}
                              stroke="#3B6E8C"
                              strokeWidth="1"
                            />
                            <text
                              x={pad.left + plotW + 7}
                              y={py + 3}
                              fill="#2E6282"
                              fontSize="9"
                              fontFamily="monospace"
                              textAnchor="start"
                            >
                              {cVal.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}
                      <text
                        x={width - 10}
                        y={pad.top + plotH / 2}
                        fill="#2E6282"
                        fontSize="10"
                        fontFamily="monospace"
                        fontWeight="600"
                        textAnchor="middle"
                        transform={`rotate(90 ${width - 10} ${pad.top + plotH / 2})`}
                      >
                        F(x)
                      </text>
                    </g>
                  )}

                  {/* Clipped Plot Data Layer */}
                  <g clipPath={`url(#${clipId})`}>
                    {/* Shaded Continuous Integrals */}
                    {contShadedPaths.map((dStr, idx) => (
                      <path key={`shade-${idx}`} d={dStr} fill="rgba(200, 90, 50, 0.22)" />
                    ))}

                    {/* Continuous Curve */}
                    {contCurvePath && (
                      <path d={contCurvePath} fill="none" stroke="#C85A32" strokeWidth="2.25" />
                    )}

                    {/* Discrete Bars (viewport-culled for 60 FPS even at n = 500) */}
                    {distributionData.kind === 'discrete' &&
                      distributionData.items.map((item, idx) => {
                        if (item.k < xDomain[0] - 1 || item.k > xDomain[1] + 1) return null;
                        const px = xToPx(item.k);
                        const py = yToPx(item.pmf);
                        const barH = Math.max(0, baselineY - py);
                        const isShaded = Boolean(queryEvaluation.shadedFlags?.[idx]);
                        const isHovered = hoverInfo !== null && hoverInfo.x === item.k;
                        return (
                          <rect
                            key={item.k}
                            x={px - barWidth / 2}
                            y={py}
                            width={barWidth}
                            height={barH}
                            fill={
                              isShaded
                                ? isHovered
                                  ? '#B54E28'
                                  : '#C85A32'
                                : isHovered
                                  ? 'rgba(138, 136, 130, 0.45)'
                                  : 'rgba(138, 136, 130, 0.26)'
                            }
                            stroke={
                              isHovered
                                ? '#1A1917'
                                : isShaded
                                  ? '#B54E28'
                                  : '#8A8882'
                            }
                            strokeWidth={
                              isHovered ? Math.max(1, barStrokeWidth) : barStrokeWidth
                            }
                          />
                        );
                      })}

                    {/* Normal Approximation Overlay Curve (Binomial / Poisson) */}
                    {normalApproxPathStr && (
                      <path
                        d={normalApproxPathStr}
                        fill="none"
                        stroke="#2D6A4F"
                        strokeWidth="2"
                        strokeDasharray="5 3"
                      />
                    )}

                    {/* CDF Overlay Curve / Step Function */}
                    {cdfPathStr && (
                      <g>
                        <path
                          d={cdfPathStr}
                          fill="none"
                          stroke="#3B6E8C"
                          strokeWidth="1.75"
                        />
                        {cdfDots.map((pt, idx) => (
                          <circle
                            key={`cdf-dot-${idx}`}
                            cx={pt.cx}
                            cy={pt.cy}
                            r="2.2"
                            fill="#3B6E8C"
                          />
                        ))}
                      </g>
                    )}

                    {/* Hover Crosshair & Point Marker */}
                    {hoverInfo && (
                      <g pointerEvents="none">
                        {!isDiscrete && (
                          <line
                            x1={xToPx(hoverInfo.x)}
                            y1={pad.top}
                            x2={xToPx(hoverInfo.x)}
                            y2={pad.top + plotH}
                            stroke="#8A8882"
                            strokeWidth="1"
                            strokeDasharray="2 2"
                          />
                        )}
                        <circle
                          cx={xToPx(hoverInfo.x)}
                          cy={yToPx(hoverInfo.pdfPmf)}
                          r={isDiscrete ? 3 : 4}
                          fill={hoverInfo.isInRegion ? '#C85A32' : '#585651'}
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        />
                        {showCdfOverlay && (
                          <circle
                            cx={xToPx(hoverInfo.x)}
                            cy={cdfYToPx(hoverInfo.cdf)}
                            r="3.5"
                            fill="#3B6E8C"
                            stroke="#FFFFFF"
                            strokeWidth="1.5"
                          />
                        )}
                      </g>
                    )}
                  </g>

                  {/* Vertical Cutoff Guide Lines (exact discrete +-0.5 / centered alignment) */}
                  {queryEvaluation.guideLines.map((guide, idx) => {
                    const gx = xToPx(guide.x);
                    if (gx < pad.left - 1 || gx > pad.left + plotW + 1) return null;
                    const clampedLabelX = Math.max(
                      pad.left + 22,
                      Math.min(pad.left + plotW - 22, gx)
                    );
                    return (
                      <g key={`guide-${idx}`}>
                        <line
                          x1={gx}
                          y1={pad.top}
                          x2={gx}
                          y2={pad.top + plotH}
                          stroke="#1A1917"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                        />
                        <text
                          x={clampedLabelX}
                          y={pad.top - 6}
                          fill="#1A1917"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="600"
                          textAnchor="middle"
                        >
                          {guide.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-Axis Minor Ticks (discrete intermediate integers) */}
                  {xMinorTicks.map((val) => {
                    const px = xToPx(val);
                    if (px < pad.left - 1 || px > pad.left + plotW + 1) return null;
                    return (
                      <line
                        key={`xminor-${val}`}
                        x1={px}
                        y1={pad.top + plotH}
                        x2={px}
                        y2={pad.top + plotH + 3}
                        stroke="#C4C2B8"
                        strokeWidth="1"
                      />
                    );
                  })}

                  {/* X-Axis Major Ticks & Centered Labels */}
                  {xMajorTicks.map((val) => {
                    const px = xToPx(val);
                    if (px < pad.left - 2 || px > pad.left + plotW + 2) return null;
                    return (
                      <g key={`xmajor-${val}`}>
                        <line
                          x1={px}
                          y1={pad.top + plotH}
                          x2={px}
                          y2={pad.top + plotH + 5}
                          stroke="#8A8882"
                          strokeWidth="1"
                        />
                        <text
                          x={px}
                          y={pad.top + plotH + 16}
                          fill="#75736E"
                          fontSize="9.5"
                          fontFamily="monospace"
                          textAnchor="middle"
                        >
                          {formatDynamicTick(val, xSpan, isDiscrete)}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-Axis Label */}
                  <text
                    x={pad.left + plotW / 2}
                    y={height - 7}
                    fill="#585651"
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="600"
                    textAnchor="middle"
                  >
                    {isDiscrete ? 'k (Discrete Outcome)' : 'x (Random Variable)'}
                  </text>
                </>
              );
            }}
          </InteractiveChartViewport>
        </div>

        {/* Controllers & Query Engine Area */}
        <div
          className={`min-w-0 ${
            controlsPosition === 'top'
              ? 'order-1 grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch'
              : controlsPosition === 'bottom'
                ? 'order-2 grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch'
                : controlsPosition === 'left'
                  ? 'order-2 lg:order-1 space-y-4 lg:h-full lg:overflow-y-auto lg:pr-1.5'
                  : 'order-2 space-y-4 lg:h-full lg:overflow-y-auto lg:pr-1.5'
          }`}
        >
          {/* DISTRIBUTION PARAMETERS PANEL */}
          <div className="p-4 sm:p-5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] space-y-4">
            {/* Header with Title and Parameter Badge */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#75736E] font-semibold">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Distribution Parameters & Signal Controls</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center bg-white p-0.5 rounded-md border border-[#E6E4DD] shadow-2xs">
                  {dist === 'normal' && (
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
                  {dist === 'binomial' && (
                    <>
                      <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                        n = {params.n}
                      </span>
                      <span className="text-[#8A8882] text-xs">·</span>
                      <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                        p = {params.p.toFixed(2)}
                      </span>
                    </>
                  )}
                  {dist === 'poisson' && (
                    <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                      λ = {params.lambda.toFixed(1)}
                    </span>
                  )}
                  {dist === 'exponential' && (
                    <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                      λ = {params.lambda.toFixed(1)}
                    </span>
                  )}
                  {dist === 'uniform' && (
                    <>
                      <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                        a = {uniformMode === 'discrete' ? Math.round(params.a) : params.a.toFixed(1)}
                      </span>
                      <span className="text-[#8A8882] text-xs">·</span>
                      <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                        b = {uniformMode === 'discrete' ? Math.round(params.b) : params.b.toFixed(1)}
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (dist === 'normal') setParams((p) => ({ ...p, mu: 0, sigma: 1 }));
                    else if (dist === 'binomial') applyBinomialPreset(16, 0.5);
                    else if (dist === 'poisson') setParams((p) => ({ ...p, lambda: 4 }));
                    else if (dist === 'exponential') setParams((p) => ({ ...p, lambda: 1 }));
                    else if (dist === 'uniform') setParams((p) => ({ ...p, a: -2, b: 2 }));
                  }}
                  className="px-2 py-1 text-xs font-mono text-[#75736E] hover:text-[#C85A32] hover:bg-white rounded border border-transparent hover:border-[#E6E4DD] flex items-center gap-1 cursor-pointer transition-colors"
                  title="Reset distribution defaults"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              </div>
            </div>

            {/* Parameter Sliders */}
            {dist === 'normal' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Mean (μ)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.mu.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min="-10"
                    max="10"
                    step="0.1"
                    value={params.mu}
                    onChange={(e) => setParams((p) => ({ ...p, mu: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>-10.0</span>
                    <span className="font-semibold text-[#1A1917]">Center: {params.mu.toFixed(1)}</span>
                    <span>+10.0</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Std Dev (σ)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.sigma.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="8"
                    step="0.1"
                    value={params.sigma}
                    onChange={(e) => setParams((p) => ({ ...p, sigma: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>Sharp (0.2)</span>
                    <span className="font-semibold text-[#1A1917]">Spread: {params.sigma.toFixed(1)}</span>
                    <span>Diffuse (8.0)</span>
                  </div>
                </div>
              </div>
            )}

            {dist === 'binomial' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Trials (n)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.n}</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="500"
                    step="1"
                    value={params.n}
                    onChange={(e) => handleUpdateN(parseInt(e.target.value, 10))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>n = 1</span>
                    <span className="font-semibold text-[#1A1917]">Mean: {moments.mean.toFixed(2)}</span>
                    <span>n = 500</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Probability (p)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.p.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.01"
                    max="0.99"
                    step="0.01"
                    value={params.p}
                    onChange={(e) => setParams((p) => ({ ...p, p: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>0.01</span>
                    <span className="font-semibold text-[#1A1917]">
                      {params.p < 0.5 ? 'Right-skewed' : params.p > 0.5 ? 'Left-skewed' : 'Symmetric'}
                    </span>
                    <span>0.99</span>
                  </div>
                </div>
              </div>
            )}

            {dist === 'poisson' && (
              <div className="grid grid-cols-1 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Rate Parameter (λ)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.lambda.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="15"
                    step="0.2"
                    value={params.lambda}
                    onChange={(e) => setParams((p) => ({ ...p, lambda: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>Sparse arrivals (0.2)</span>
                    <span className="font-semibold text-[#1A1917]">μ = Var = {params.lambda.toFixed(2)}</span>
                    <span>Dense bursts (15.0)</span>
                  </div>
                </div>
              </div>
            )}

            {dist === 'exponential' && (
              <div className="grid grid-cols-1 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Decay Rate (λ)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">{params.lambda.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="5"
                    step="0.1"
                    value={params.lambda}
                    onChange={(e) => setParams((p) => ({ ...p, lambda: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>Slow tail (0.2)</span>
                    <span className="font-semibold text-[#1A1917]">
                      Mean lifetime = {(1 / params.lambda).toFixed(2)}s
                    </span>
                    <span>Rapid decay (5.0)</span>
                  </div>
                </div>
              </div>
            )}

            {dist === 'uniform' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Lower Bound (a)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">
                      {uniformMode === 'discrete' ? Math.round(params.a) : params.a.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-15"
                    max={uniformMode === 'discrete' ? Math.round(params.b) - 1 : params.b - 0.5}
                    step={uniformMode === 'discrete' ? '1' : '0.5'}
                    value={params.a}
                    onChange={(e) => setParams((p) => ({ ...p, a: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>-15</span>
                    <span className="font-semibold text-[#1A1917]">
                      Min: {uniformMode === 'discrete' ? Math.round(params.a) : params.a.toFixed(1)}
                    </span>
                    <span>{uniformMode === 'discrete' ? Math.round(params.b) - 1 : (params.b - 0.5).toFixed(1)}</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Upper Bound (b)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">
                      {uniformMode === 'discrete' ? Math.round(params.b) : params.b.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={uniformMode === 'discrete' ? Math.round(params.a) + 1 : params.a + 0.5}
                    max="15"
                    step={uniformMode === 'discrete' ? '1' : '0.5'}
                    value={params.b}
                    onChange={(e) => setParams((p) => ({ ...p, b: parseFloat(e.target.value) }))}
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>{uniformMode === 'discrete' ? Math.round(params.a) + 1 : (params.a + 0.5).toFixed(1)}</span>
                    <span className="font-semibold text-[#1A1917]">
                      Max: {uniformMode === 'discrete' ? Math.round(params.b) : params.b.toFixed(1)}
                    </span>
                    <span>+15</span>
                  </div>
                </div>
              </div>
            )}

            {/* Parameter Summary Metrics: Mean (μ) and Std Dev (σ) to 2 decimal places */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="px-3 py-2 rounded-md bg-white border border-[#E6E4DD] flex items-center justify-between shadow-2xs">
                <span className="text-[11px] font-mono text-[#75736E]">Mean (μ)</span>
                <span className="text-xs font-mono font-bold text-[#1A1917]">
                  μ = {moments.mean.toFixed(2)}
                </span>
              </div>
              <div className="px-3 py-2 rounded-md bg-white border border-[#E6E4DD] flex items-center justify-between shadow-2xs">
                <span className="text-[11px] font-mono text-[#75736E]">Std Dev (σ)</span>
                <span className="text-xs font-mono font-bold text-[#1A1917]">
                  σ = {moments.stdDev.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Presets Row */}
            <div className="pt-2 border-t border-[#E6E4DD]">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 text-xs text-[#75736E] font-mono mr-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#C85A32]" />
                  <span>Presets:</span>
                </div>

                {dist === 'normal' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, mu: 0, sigma: 1 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Standard Normal (0, 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, mu: 0, sigma: 0.5 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Sharp Peak (0, 0.5)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, mu: 5, sigma: 2 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Offset (5, 2)
                    </button>
                  </>
                )}

                {dist === 'binomial' && (
                  <>
                    <button
                      type="button"
                      onClick={() => applyBinomialPreset(16, 0.5)}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Fair Coin (16, 0.5)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBinomialPreset(30, 0.1)}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Rare Event (30, 0.1)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBinomialPreset(24, 0.85)}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      High Success (24, 0.85)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyBinomialPreset(16, 0.9)}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Packet Success (16, 0.90)
                    </button>
                  </>
                )}

                {dist === 'poisson' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 1 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Rare / Low Rate (λ = 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 4 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Medium (λ = 4)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 10 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      High Traffic (λ = 10)
                    </button>
                  </>
                )}

                {dist === 'exponential' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 1 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Unit Decay (λ = 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 2.5 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Rapid Decay (λ = 2.5)
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, lambda: 0.4 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Long Lifetime (λ = 0.4)
                    </button>
                  </>
                )}

                {dist === 'uniform' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, a: -2, b: 2 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Symmetric [-2, 2]
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, a: 0, b: 1 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Standard Unit [0, 1]
                    </button>
                    <button
                      type="button"
                      onClick={() => setParams((p) => ({ ...p, a: -5, b: 5 }))}
                      className="px-2.5 py-1 text-xs font-mono bg-white hover:bg-[#F3F2EC] text-[#1A1917] border border-[#E6E4DD] rounded shadow-2xs cursor-pointer transition-colors"
                    >
                      Wide [-5, 5]
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ANALYTICAL QUERY ENGINE & BOUNDS PANEL */}
          <div className="p-4 sm:p-5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#75736E] font-semibold">
                <Calculator className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Analytical Query Engine & Bounds</span>
              </div>
            </div>

            {/* Operator Buttons */}
            <div>
              <div className="text-[11px] font-mono text-[#75736E] uppercase mb-1.5">
                Evaluation Operator:
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] sm:text-xs font-mono">
                {[
                  { op: 'eq', label: 'P(X = x)' },
                  { op: 'le', label: 'P(X ≤ x)' },
                  { op: 'lt', label: 'P(X < x)' },
                  { op: 'ge', label: 'P(X ≥ x)' },
                  { op: 'gt', label: 'P(X > x)' },
                  { op: 'between', label: 'P(a ≤ X ≤ b)', span: 'sm:col-span-2' },
                  { op: 'exterior', label: 'Exterior' },
                ].map((item) => (
                  <button
                    key={item.op}
                    type="button"
                    onClick={() => setQueryOp(item.op as QueryOp)}
                    className={`py-1.5 px-1.5 sm:px-2 rounded-md text-center font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      item.span ?? ''
                    } ${
                      queryOp === item.op
                        ? 'bg-[#C85A32] text-white border-[#C85A32] shadow-2xs'
                        : 'bg-white text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Cutoff Sliders strictly clamped to [0, n] / [0, maxSupport] for discrete */}
            {queryOp === 'between' || queryOp === 'exterior' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Lower Bound (a)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">
                      {isDiscrete ? activeBoundA : activeBoundA.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={sliderBounds.min}
                    max={sliderBounds.max}
                    step={sliderBounds.step}
                    value={activeBoundA}
                    onChange={(e) =>
                      setBoundA(isDiscrete ? parseInt(e.target.value, 10) : parseFloat(e.target.value))
                    }
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>{isDiscrete ? sliderBounds.min : sliderBounds.min.toFixed(1)}</span>
                    <span className="font-semibold text-[#1A1917]">
                      a = {isDiscrete ? activeBoundA : activeBoundA.toFixed(2)}
                    </span>
                    <span>{isDiscrete ? sliderBounds.max : sliderBounds.max.toFixed(1)}</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1A1917]">Upper Bound (b)</span>
                    <span className="font-mono text-[#C85A32] font-semibold">
                      {isDiscrete ? activeBoundB : activeBoundB.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={sliderBounds.min}
                    max={sliderBounds.max}
                    step={sliderBounds.step}
                    value={activeBoundB}
                    onChange={(e) =>
                      setBoundB(isDiscrete ? parseInt(e.target.value, 10) : parseFloat(e.target.value))
                    }
                    className="w-full accent-[#C85A32] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                    <span>{isDiscrete ? sliderBounds.min : sliderBounds.min.toFixed(1)}</span>
                    <span className="font-semibold text-[#1A1917]">
                      b = {isDiscrete ? activeBoundB : activeBoundB.toFixed(2)}
                    </span>
                    <span>{isDiscrete ? sliderBounds.max : sliderBounds.max.toFixed(1)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="pt-1">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-[#1A1917]">Cutoff Value Bound (x)</span>
                  <span className="font-mono text-[#C85A32] font-semibold">
                    {isDiscrete ? activeBoundX : activeBoundX.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={sliderBounds.min}
                  max={sliderBounds.max}
                  step={sliderBounds.step}
                  value={activeBoundX}
                  onChange={(e) =>
                    setBoundX(isDiscrete ? parseInt(e.target.value, 10) : parseFloat(e.target.value))
                  }
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                  <span>{isDiscrete ? sliderBounds.min : sliderBounds.min.toFixed(1)}</span>
                  <span className="font-semibold text-[#1A1917]">
                    Active Cutoff: {isDiscrete ? activeBoundX : activeBoundX.toFixed(2)}
                  </span>
                  <span>{isDiscrete ? sliderBounds.max : sliderBounds.max.toFixed(1)}</span>
                </div>
              </div>
            )}

            {/* Result Display Banner with Evaluated Formula */}
            <div className="p-3.5 bg-white rounded-md border border-[#C85A32]/30 flex items-center justify-between gap-3 shadow-2xs">
              <div className="min-w-0">
                <span className="text-[11px] font-mono text-[#C85A32] uppercase block font-semibold">
                  Probability Result
                </span>
                <span className="text-sm font-mono font-bold text-[#1A1917]">
                  <MathView math={queryEvaluation.latexLabel} />
                </span>
                <span className="text-[11px] font-mono text-[#585651] block mt-1 break-words">
                  {queryEvaluation.formulaText}
                </span>
                {!isDiscrete && queryOp === 'eq' && (
                  <span className="text-[11px] text-[#75736E] block mt-0.5">
                    Point probability is 0 for continuous PDFs
                  </span>
                )}
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-mono font-extrabold text-[#C85A32]">
                  {queryEvaluation.prob.toFixed(4)}
                </span>
                <span className="text-xs font-mono text-[#75736E] block">
                  ({(queryEvaluation.prob * 100).toFixed(2)}%)
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
