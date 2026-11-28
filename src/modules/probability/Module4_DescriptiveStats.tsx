import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Plus,
  SlidersHorizontal,
  Sparkles,
  RotateCcw,
  Upload,
  GitCompare,
  ArrowUpDown,
  CheckCircle2,
  Info,
  Wand2,
} from 'lucide-react';
import { MathView } from '../../components/MathView';
import {
  computeDescriptiveStats,
  normalPdf,
  normalCdf,
  invNormalCdf,
  studentTCritical95,
  computeJarqueBera,
} from './math';
import {
  InteractiveChartViewport,
  computeAxisTicks,
  formatDynamicTick,
} from './InteractiveChartViewport';

type ControllerPos = 'below' | 'top' | 'left' | 'right';
type PlotViewTab = 'histogram' | 'ecdf' | 'qq';
type HistYMode = 'frequency' | 'density';
type TableSortMode = 'input' | 'ss_desc' | 'value_asc';
type DatasetPresetId = 'exam' | 'height' | 'stocks' | 'latency' | 'awgn' | 'snr';

const DATASET_PRESETS: Record<DatasetPresetId, { label: string; values: string }> = {
  exam: {
    label: 'Exam Scores (Outlier)',
    values: '88, 92, 79, 85, 94, 68, 90, 82, 87, 75, 96, 89, 84, 91, 78, 86, 93, 72, 88, 42',
  },
  height: {
    label: 'Adult Heights (Normal)',
    values: '165, 172, 168, 175, 170, 162, 178, 169, 171, 166, 174, 167, 173, 170, 164, 176, 169, 172',
  },
  stocks: {
    label: 'Stock Returns (Fat Tail)',
    values: '0.8, -1.2, 1.5, 0.4, -0.6, 2.1, -3.8, 0.5, 1.1, -0.2, 0.9, -1.8, 0.3, -4.5, 1.2, 0.7',
  },
  latency: {
    label: 'API Latency (Skewed)',
    values: '42, 45, 48, 44, 46, 52, 49, 43, 47, 55, 51, 48, 62, 78, 95, 142, 380',
  },
  awgn: {
    label: 'AWGN Noise Samples',
    values:
      '-0.42, 0.85, -1.14, 0.21, 1.38, -0.67, 0.09, -0.95, 0.54, 1.72, -0.18, 0.63, -1.49, 0.31, -0.08, 0.97, -0.76, 0.44, 1.12, -0.35, -1.03, 0.78, 0.15, -0.58, 1.26, -0.24, 0.49, -0.82',
  },
  snr: {
    label: 'Received SNR (dB)',
    values:
      '19.4, 21.2, 18.7, 20.5, 17.9, 22.1, 19.8, 16.4, 20.9, 18.2, 21.6, 17.3, 19.1, 20.2, 18.5, 15.8, 21.0, 19.6, 17.6, 22.4, 18.9, 14.5, 6.8, 4.2',
  },
};

function parseNumericString(text: string): number[] {
  return text
    .split(/[\s,;|\t\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s))
    .map((s) => parseFloat(s))
    .filter((n) => !isNaN(n) && isFinite(n));
}

function sturgesRuleBins(n: number): number {
  if (n <= 1) return 4;
  return Math.max(4, Math.min(40, Math.ceil(Math.log2(n) + 1)));
}

function sqrtRuleBins(n: number): number {
  return Math.max(4, Math.min(40, Math.ceil(Math.sqrt(Math.max(1, n)))));
}

function riceRuleBins(n: number): number {
  return Math.max(4, Math.min(40, Math.ceil(2 * Math.cbrt(Math.max(1, n)))));
}

function formatNumCompact(val: number): string {
  if (!isFinite(val)) return '0';
  if (Math.abs(val) < 1e-10) return '0';
  if (Number.isInteger(val)) return val.toString();
  const abs = Math.abs(val);
  if (abs >= 100) return val.toFixed(2);
  if (abs >= 1) return parseFloat(val.toFixed(3)).toString();
  return parseFloat(val.toFixed(4)).toString();
}

function formatDeltaBadge(filteredVal: number, fullVal: number) {
  const diff = filteredVal - fullVal;
  const sign = diff >= 0 ? '+' : '';
  return {
    filteredStr: filteredVal.toFixed(2),
    diffStr: `${sign}${diff.toFixed(2)}`,
    isShift: Math.abs(diff) >= 0.005,
  };
}

export const Module4_DescriptiveStats: React.FC = () => {
  const [rawText, setRawText] = useState<string>(DATASET_PRESETS.exam.values);
  const [importNotice, setImportNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parameter Controlling Bars State
  const [controllerPos, setControllerPos] = useState<ControllerPos>('right');
  const [tukeyK, setTukeyK] = useState<number>(1.5);
  const [binCount, setBinCount] = useState<number>(() =>
    sturgesRuleBins(parseNumericString(DATASET_PRESETS.exam.values).length)
  );
  const [enableTransform, setEnableTransform] = useState<boolean>(false);
  const [scaleA, setScaleA] = useState<number>(1);
  const [shiftB, setShiftB] = useState<number>(0);

  // New Analysis & View States
  const [compareWithoutOutliers, setCompareWithoutOutliers] = useState<boolean>(false);
  const [plotView, setPlotView] = useState<PlotViewTab>('histogram');
  const [histYMode, setHistYMode] = useState<HistYMode>('frequency');
  const [tableSort, setTableSort] = useState<TableSortMode>('input');

  // Parse raw text into array of numbers
  const parsedNumbers = useMemo(() => parseNumericString(rawText), [rawText]);

  // Automatically default binCount via Sturges Rule whenever a new dataset length is loaded
  const prevParsedCountRef = useRef<number>(parsedNumbers.length);
  useEffect(() => {
    if (parsedNumbers.length !== prevParsedCountRef.current) {
      prevParsedCountRef.current = parsedNumbers.length;
      if (parsedNumbers.length >= 2) {
        setBinCount(sturgesRuleBins(parsedNumbers.length));
      }
    }
  }, [parsedNumbers.length]);

  // Untransformed stats (used by Standardize Z-Score preset so it always computes exact a = 1/s, b = -mean/s)
  const baseStats = useMemo(() => computeDescriptiveStats(parsedNumbers, tukeyK), [parsedNumbers, tukeyK]);

  // Transformed active numbers if linear transformation enabled
  const activeNumbers = useMemo(() => {
    if (!enableTransform) return parsedNumbers;
    const safeA = isFinite(scaleA) ? scaleA : 1;
    const safeB = isFinite(shiftB) ? shiftB : 0;
    return parsedNumbers.map((x) => safeA * x + safeB);
  }, [parsedNumbers, enableTransform, scaleA, shiftB]);

  // Compute all metrics with adjustable Tukey multiplier
  const stats = useMemo(() => computeDescriptiveStats(activeNumbers, tukeyK), [activeNumbers, tukeyK]);

  // Outlier-filtered stats for "Compare Without Outliers" mode
  const filteredStats = useMemo(() => {
    if (!stats || stats.outliers.length === 0) return null;
    const inliers = activeNumbers.filter((v) => v >= stats.lowerFence && v <= stats.upperFence);
    if (inliers.length < 2) return null;
    return computeDescriptiveStats(inliers, tukeyK);
  }, [stats, activeNumbers, tukeyK]);

  // Inference & Fit metrics (95% CI for μ and Jarque-Bera Normality Check)
  const inference = useMemo(() => {
    if (!stats || stats.n < 2) return null;
    const df = stats.n - 1;
    const tCrit = studentTCritical95(df);
    const margin = tCrit * stats.standardError;
    const ciLow = stats.mean - margin;
    const ciHigh = stats.mean + margin;
    const jb = computeJarqueBera(activeNumbers);
    return { df, tCrit, margin, ciLow, ciHigh, jb };
  }, [stats, activeNumbers]);

  // Presets loader (always resets bin count to Sturges rule for the loaded preset)
  const loadPreset = (preset: DatasetPresetId) => {
    const nextText = DATASET_PRESETS[preset].values;
    const nextNums = parseNumericString(nextText);
    setRawText(nextText);
    setBinCount(sturgesRuleBins(nextNums.length));
    prevParsedCountRef.current = nextNums.length;
    setImportNotice(null);
    if (enableTransform) {
      setScaleA(1);
      setShiftB(0);
    }
  };

  // CSV / TXT file import handler
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const nums = parseNumericString(content);
      if (nums.length === 0) {
        setImportNotice({ type: 'err', text: `No valid numbers found in "${file.name}".` });
      } else {
        setRawText(nums.join(', '));
        setBinCount(sturgesRuleBins(nums.length));
        prevParsedCountRef.current = nums.length;
        setImportNotice({ type: 'ok', text: `Imported ${nums.length} numbers from "${file.name}".` });
      }
    };
    reader.onerror = () => {
      setImportNotice({ type: 'err', text: `Unable to read "${file.name}".` });
    };
    reader.readAsText(file);
    // Reset input value so re-importing the same file triggers onChange
    e.target.value = '';
  };

  const appendRandomPoints = () => {
    const currentMean = baseStats ? baseStats.mean : 50;
    const currentStd = baseStats && baseStats.sampleStdDev > 0 ? baseStats.sampleStdDev : 10;
    const pts = Array.from({ length: 10 }, () => {
      const u1 = Math.max(1e-6, Math.random());
      const u2 = Math.random();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return Math.round((currentMean + z * currentStd) * 10) / 10;
    });
    const nextText = rawText.trim() ? `${rawText.trim()}, ${pts.join(', ')}` : pts.join(', ');
    setRawText(nextText);
    setImportNotice(null);
  };

  const clearData = () => {
    setRawText('');
    setImportNotice(null);
  };

  // Standardize (Z-Score) linear transform preset: a = 1 / s, b = -mean / s
  const applyStandardizeTransform = () => {
    if (!baseStats || baseStats.sampleStdDev <= 1e-12) return;
    const a = 1 / baseStats.sampleStdDev;
    const b = -baseStats.mean / baseStats.sampleStdDev;
    setEnableTransform(true);
    setScaleA(parseFloat(a.toFixed(6)));
    setShiftB(parseFloat(b.toFixed(6)));
  };

  // ==================== SHARED SYNCHRONIZED AXES DATA MODELS ====================
  const boxPadding = useMemo(() => ({ top: 20, right: 24, bottom: 28, left: 58 }), []);
  const distPadding = useMemo(() => ({ top: 20, right: 24, bottom: 38, left: 58 }), []);
  const boxBaseYDomain = useMemo<[number, number]>(() => [0, 1], []);

  // Shared numeric X-domain across Box Plot, Histogram, and ECDF
  const sharedXAxis = useMemo(() => {
    if (!stats) return null;
    const { min, max, lowerFence, upperFence } = stats;
    const baseSpan = max > min ? max - min : Math.max(1, Math.abs(min) * 0.2 || 1);
    const fenceMarginCap = baseSpan * 0.35;
    const rawMin = Math.min(min, Math.max(min - fenceMarginCap, lowerFence));
    const rawMax = Math.max(max, Math.min(max + fenceMarginCap, upperFence));
    const effSpan = Math.max(1e-6, rawMax - rawMin);
    const domainMin = rawMin - effSpan * 0.08;
    const domainMax = rawMax + effSpan * 0.08;

    return {
      domainMin,
      domainMax,
      domain: [domainMin, domainMax] as [number, number],
      lowerFence,
      upperFence,
    };
  }, [stats]);

  // Box & Whisker Plot pure data model
  const boxPlotData = useMemo(() => {
    if (!stats || !sharedXAxis) return null;
    const { min, max, q1, median, q3, lowerFence, upperFence, outliers } = stats;
    const nonOutliers = activeNumbers.filter((v) => v >= lowerFence && v <= upperFence);
    const whiskerMin = nonOutliers.length > 0 ? Math.min(...nonOutliers) : min;
    const whiskerMax = nonOutliers.length > 0 ? Math.max(...nonOutliers) : max;
    return { whiskerMin, whiskerMax, q1, median, q3, outliers };
  }, [stats, sharedXAxis, activeNumbers]);

  // Histogram + Area-Matched Normal Fit pure data model (supports both Frequency and Density Y-axes)
  const histogramModel = useMemo(() => {
    if (!stats || !sharedXAxis || stats.n < 3) return null;
    const { min, max, mean, sampleStdDev, n } = stats;

    const numBins = Math.min(40, Math.max(4, binCount));
    const dataSpan = max > min ? max - min : Math.max(1, Math.abs(min) * 0.2 || 1);
    const binOrigin = max > min ? min : min - dataSpan / 2;
    const binW = dataSpan / numBins;
    const counts = new Array<number>(numBins).fill(0);

    for (const v of activeNumbers) {
      const idx = Math.min(numBins - 1, Math.max(0, Math.floor((v - binOrigin) / binW)));
      counts[idx]++;
    }

    const barValues = counts.map((c) => (histYMode === 'frequency' ? c : c / (n * binW)));
    const maxBarY = Math.max(...barValues, 0.001);

    const sd = Math.max(1e-6, sampleStdDev);
    const normFactor = histYMode === 'frequency' ? n * binW : 1;
    const normPeak = sampleStdDev > 1e-6 ? normalPdf(mean, mean, sd) * normFactor : 0;
    const yMax = Math.max(maxBarY, normPeak) * 1.15;

    return {
      counts,
      barValues,
      binOrigin,
      binW,
      yMax,
      normFactor,
      sd,
    };
  }, [stats, sharedXAxis, activeNumbers, binCount, histYMode]);

  // Empirical CDF (ECDF) pure data model
  const ecdfModel = useMemo(() => {
    if (!stats || !sharedXAxis || stats.n < 2) return null;
    const sorted = [...activeNumbers].sort((a, b) => a - b);
    const n = sorted.length;

    const stepPoints: Array<{ x: number; cdfBefore: number; cdfAfter: number; isOutlier: boolean }> = [];
    let i = 0;
    while (i < n) {
      const val = sorted[i];
      let j = i;
      while (j + 1 < n && sorted[j + 1] === val) j++;
      stepPoints.push({
        x: val,
        cdfBefore: i / n,
        cdfAfter: (j + 1) / n,
        isOutlier: val < stats.lowerFence || val > stats.upperFence,
      });
      i = j + 1;
    }

    return { stepPoints };
  }, [stats, sharedXAxis, activeNumbers]);

  // Normal Q-Q Plot pure data model
  const qqModel = useMemo(() => {
    if (!stats || stats.n < 3) return null;
    const sorted = [...activeNumbers].sort((a, b) => a - b);
    const n = sorted.length;

    const pairs = sorted.map((val, idx) => {
      const p = (idx + 0.5) / n;
      const z = invNormalCdf(p, 0, 1);
      return {
        z,
        y: val,
        isOutlier: val < stats.lowerFence || val > stats.upperFence,
      };
    });

    const minZ = Math.min(-2.2, pairs[0].z - 0.3);
    const maxZ = Math.max(2.2, pairs[pairs.length - 1].z + 0.3);

    const refY1 = stats.mean + stats.sampleStdDev * minZ;
    const refY2 = stats.mean + stats.sampleStdDev * maxZ;

    const rawMinY = Math.min(sorted[0], refY1);
    const rawMaxY = Math.max(sorted[n - 1], refY2);
    const ySpan = Math.max(1e-6, rawMaxY - rawMinY);
    const yMin = rawMinY - ySpan * 0.1;
    const yMax = rawMaxY + ySpan * 0.1;

    return {
      pairs,
      xDomain: [minZ, maxZ] as [number, number],
      yDomain: [yMin, yMax] as [number, number],
      mean: stats.mean,
      sd: stats.sampleStdDev,
    };
  }, [stats, activeNumbers]);

  // Active Multi-View Chart Domains
  const activeDistXDomain = useMemo<[number, number]>(() => {
    if (plotView === 'qq' && qqModel) return qqModel.xDomain;
    return sharedXAxis ? sharedXAxis.domain : [0, 1];
  }, [plotView, qqModel, sharedXAxis]);

  const activeDistYDomain = useMemo<[number, number]>(() => {
    if (plotView === 'qq' && qqModel) return qqModel.yDomain;
    if (plotView === 'ecdf') return [0, 1];
    return [0, histogramModel ? histogramModel.yMax : 1];
  }, [plotView, qqModel, histogramModel]);

  // Sorted Sum of Squares rows with Z-Score and % of Total SS
  const sortedTableRows = useMemo(() => {
    if (!stats) return [];
    const sd = stats.sampleStdDev;
    const totalSS = stats.sumSquares;

    const enriched = stats.rows.map((row) => ({
      ...row,
      zScore: sd > 1e-12 ? row.deviation / sd : 0,
      ssPercent: totalSS > 1e-12 ? (row.deviationSq / totalSS) * 100 : 0,
      isOutlier: row.x < stats.lowerFence || row.x > stats.upperFence,
    }));

    if (tableSort === 'ss_desc') {
      return [...enriched].sort((a, b) => b.deviationSq - a.deviationSq);
    }
    if (tableSort === 'value_asc') {
      return [...enriched].sort((a, b) => a.x - b.x);
    }
    return enriched;
  }, [stats, tableSort]);

  const showComparison = Boolean(compareWithoutOutliers && stats && stats.outliers.length > 0 && filteredStats);

  // Dynamic shift slider bounds so standardized shifts (like -39.5) stay comfortably on-track
  const shiftSliderMin = Math.min(-50, Math.floor(shiftB - 20));
  const shiftSliderMax = Math.max(50, Math.ceil(shiftB + 20));
  const scaleSliderMin = Math.min(-4, Math.floor(scaleA - 1));
  const scaleSliderMax = Math.max(4, Math.ceil(scaleA + 1));

  return (
    <div className="space-y-6">
      {/* 1. Header */}
      <div className="pb-4 border-b border-[#E6E4DD]">
        <div className="flex items-center gap-2 mb-1">
          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FBF4F0] text-[#C85A32] border border-[#C85A32]/20">
            MODULE 04
          </span>
          <span className="text-xs font-semibold text-[#75736E] uppercase tracking-wider font-mono">
            Empirical Exploratory Analysis
          </span>
        </div>
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1917]">
          Descriptive Stats & Moment Engine
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-[#585651]">
          Compute summary statistics, detect Tukey box-plot outliers, check normality, and inspect sum of squared deviations.
        </p>
      </div>

      {/* 2. Raw Data Input & Dataset Presets */}
      <div className="bg-white rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 pb-3 border-b border-[#E6E4DD]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#1A1917]">Raw Data Input Textarea</h3>
              <span className="text-[11px] text-[#75736E] font-mono">
                Delimited by commas, spaces, semicolons, or newlines
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={handleFileImport}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1.5 bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#1A1917] text-xs font-semibold font-mono rounded-md border border-[#E6E4DD] shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Import numerical values from a .csv or .txt file"
              >
                <Upload className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Import .csv / .txt</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-mono text-[#8A8882] font-bold uppercase mr-1">Presets:</span>
            {(Object.keys(DATASET_PRESETS) as DatasetPresetId[]).map((presetKey) => {
              const isComm = presetKey === 'awgn' || presetKey === 'snr';
              return (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => loadPreset(presetKey)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                    isComm
                      ? 'bg-[#FBF4F0]/60 hover:bg-[#FBF4F0] text-[#9A4020] border-[#C85A32]/25'
                      : 'bg-white hover:bg-[#F3F2EC] text-[#585651] hover:text-[#1A1917] border-[#E6E4DD]'
                  }`}
                >
                  {DATASET_PRESETS[presetKey].label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          rows={3}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            if (importNotice) setImportNotice(null);
          }}
          placeholder="Paste or type numbers here..."
          className="w-full bg-[#FAF9F6] border border-[#E6E4DD] rounded-md p-3 text-xs font-mono text-[#1A1917] focus:outline-none focus:ring-1 focus:ring-[#C85A32] transition-colors"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-mono text-[#75736E]">
              Parsed: <strong className="text-[#1A1917]">{parsedNumbers.length}</strong> valid numerical points
            </span>
            {importNotice && (
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                  importNotice.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {importNotice.text}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={appendRandomPoints}
              className="px-3 py-1.5 bg-[#C85A32] hover:bg-[#B54E28] text-white text-xs font-semibold rounded-md shadow-2xs font-mono flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+10 Random Points</span>
            </button>
            <button
              type="button"
              onClick={clearData}
              className="px-3 py-1.5 bg-white border border-[#E6E4DD] hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-[#585651] text-xs font-semibold rounded-md transition-colors cursor-pointer"
            >
              Clear Data
            </button>
          </div>
        </div>
      </div>

      {/* 3. Tukey Outlier Warning Banner with Compare Without Outliers Toggle */}
      {stats && stats.outliers.length > 0 && (
        <div className="p-4 bg-[#FBF4F0] border border-[#C85A32]/30 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-[#C85A32] shrink-0 mt-0.5" />
            <div className="text-xs text-[#1A1917] space-y-1 min-w-0">
              <span className="font-bold block text-[#B54E28]">
                Tukey Outlier Detected ({stats.outliers.length} point{stats.outliers.length > 1 ? 's' : ''}):
              </span>
              <p className="text-[#585651] break-words">
                Values falling beyond{' '}
                <MathView math={`[Q_1 - ${tukeyK.toFixed(1)}\\text{IQR}, \\, Q_3 + ${tukeyK.toFixed(1)}\\text{IQR}]`} />:{' '}
                <strong className="font-mono text-[#1A1917]">
                  {stats.outliers.map((o) => formatNumCompact(o)).join(', ')}
                </strong>{' '}
                (Fences: [{stats.lowerFence.toFixed(2)}, {stats.upperFence.toFixed(2)}]).
              </p>
            </div>
          </div>

          {filteredStats && (
            <button
              type="button"
              onClick={() => setCompareWithoutOutliers((prev) => !prev)}
              aria-pressed={compareWithoutOutliers}
              className={`shrink-0 px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer self-start sm:self-center ${
                compareWithoutOutliers
                  ? 'bg-[#C85A32] text-white border-[#C85A32] shadow-2xs'
                  : 'bg-white text-[#B54E28] border-[#C85A32]/35 hover:bg-[#FAF9F6]'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Compare Without Outliers</span>
            </button>
          )}
        </div>
      )}

      {/* 4. Comprehensive Metrics Grid + Inference & Fit Strip */}
      {stats && (
        <div className="bg-white rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#75736E]">
              Comprehensive Summary Statistics
            </h3>
            {showComparison && filteredStats && (
              <span className="text-[11px] font-mono text-[#B54E28] bg-[#FBF4F0] border border-[#C85A32]/25 px-2 py-0.5 rounded">
                Comparing Full (n = {stats.n}) vs. Outlier-Filtered (n = {filteredStats.n})
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {/* Sample Mean */}
            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Sample Mean (x̄)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.mean.toFixed(2)}</div>
              {showComparison && filteredStats && (() => {
                const d = formatDeltaBadge(filteredStats.mean, stats.mean);
                return (
                  <div className="mt-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/20 truncate" title={`Without outliers: ${d.filteredStr} (Δ ${d.diffStr})`}>
                    No out: <strong>{d.filteredStr}</strong> ({d.diffStr})
                  </div>
                );
              })()}
            </div>

            {/* Median */}
            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Median (Q₂)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.median.toFixed(2)}</div>
              {showComparison && filteredStats && (() => {
                const d = formatDeltaBadge(filteredStats.median, stats.median);
                return (
                  <div className="mt-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/20 truncate" title={`Without outliers: ${d.filteredStr} (Δ ${d.diffStr})`}>
                    No out: <strong>{d.filteredStr}</strong> ({d.diffStr})
                  </div>
                );
              })()}
            </div>

            {/* Sample SD */}
            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Sample SD (s)</span>
              <div className="text-base font-mono font-bold text-[#C85A32] mt-0.5">{stats.sampleStdDev.toFixed(2)}</div>
              {showComparison && filteredStats && (() => {
                const d = formatDeltaBadge(filteredStats.sampleStdDev, stats.sampleStdDev);
                return (
                  <div className="mt-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/20 truncate" title={`Without outliers: ${d.filteredStr} (Δ ${d.diffStr})`}>
                    No out: <strong>{d.filteredStr}</strong> ({d.diffStr})
                  </div>
                );
              })()}
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Sample Variance (s²)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.sampleVariance.toFixed(2)}</div>
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">IQR (Q₃ - Q₁)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.iqr.toFixed(2)}</div>
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Std Error (SE)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.standardError.toFixed(2)}</div>
            </div>

            {/* Skewness */}
            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Skewness (γ₁)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.skewness.toFixed(2)}</div>
              {showComparison && filteredStats && (() => {
                const d = formatDeltaBadge(filteredStats.skewness, stats.skewness);
                return (
                  <div className="mt-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/20 truncate" title={`Without outliers: ${d.filteredStr} (Δ ${d.diffStr})`}>
                    No out: <strong>{d.filteredStr}</strong> ({d.diffStr})
                  </div>
                );
              })()}
            </div>

            {/* Excess Kurtosis */}
            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Excess Kurtosis</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.kurtosis.toFixed(2)}</div>
              {showComparison && filteredStats && (() => {
                const d = formatDeltaBadge(filteredStats.kurtosis, stats.kurtosis);
                return (
                  <div className="mt-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/20 truncate" title={`Without outliers: ${d.filteredStr} (Δ ${d.diffStr})`}>
                    No out: <strong>{d.filteredStr}</strong> ({d.diffStr})
                  </div>
                );
              })()}
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Range (Max - Min)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.range.toFixed(2)}</div>
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Population SD (σ)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.popStdDev.toFixed(2)}</div>
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Population Var (σ²)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5">{stats.popVariance.toFixed(2)}</div>
            </div>

            <div className="p-3 bg-[#FAF9F6] rounded-md border border-[#E6E4DD]">
              <span className="text-[10px] font-mono text-[#75736E] uppercase">Mode(s)</span>
              <div className="text-base font-mono font-bold text-[#1A1917] mt-0.5 truncate">
                {stats.modes.length > 0 ? stats.modes.map((m) => formatNumCompact(m)).join(', ') : 'None'}
              </div>
            </div>
          </div>

          {/* Compact Inference & Fit Strip */}
          {inference && (
            <div className="pt-3 border-t border-[#E6E4DD] flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* 95% Confidence Interval for μ */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="text-[10px] uppercase font-bold tracking-wider text-[#75736E] bg-[#FAF9F6] border border-[#E6E4DD] px-2 py-0.5 rounded">
                  95% CI for μ
                </span>
                <span className="font-bold text-[#1A1917]">
                  [{inference.ciLow.toFixed(2)}, {inference.ciHigh.toFixed(2)}]
                </span>
                <span className="text-[#75736E] text-[11px]">
                  ({stats.mean.toFixed(2)} ± {inference.margin.toFixed(2)}, t<sub>0.975,{inference.df}</sub> = {inference.tCrit.toFixed(2)})
                </span>
              </div>

              {/* Jarque-Bera Normality Check Badge */}
              {inference.jb && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#75736E]">
                    Jarque–Bera:
                  </span>
                  {inference.jb.lowSampleSize ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#FAF9F6] text-[#585651] border border-[#E6E4DD]">
                      <Info className="w-3 h-3 text-[#8A8882]" />
                      <span>Small Sample (n = {stats.n})</span>
                    </span>
                  ) : inference.jb.isNormal ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      <span>Consistent with Normal</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#FBF4F0] text-[#B54E28] border border-[#C85A32]/30">
                      <AlertTriangle className="w-3 h-3 text-[#C85A32]" />
                      <span>Non-Normal (p &lt; 0.05)</span>
                    </span>
                  )}
                  <span className="text-[11px] text-[#75736E]">
                    JB = {inference.jb.statistic.toFixed(2)}, p ={' '}
                    {inference.jb.pValue < 0.001 ? '<0.001' : inference.jb.pValue.toFixed(3)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. Visual Distribution & Outlier Workbench */}
      {(() => {
        const isSideBySide = controllerPos === 'left' || controllerPos === 'right';
        const nVal = activeNumbers.length || 10;
        const sqrtK = sqrtRuleBins(nVal);
        const sturgesK = sturgesRuleBins(nVal);
        const riceK = riceRuleBins(nVal);

        const controlsCard = (
          <div className="p-4 sm:p-5 rounded-lg bg-[#FAF9F6] border border-[#E6E4DD] space-y-4">
            {/* Header with Title and Mode Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#E6E4DD]">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#75736E] font-semibold">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#C85A32]" />
                <span>Descriptive Analysis Controls & Hyperparameters</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center bg-white p-0.5 rounded-md border border-[#E6E4DD] shadow-2xs">
                  <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#C85A32]">
                    k = {binCount} bins
                  </span>
                  <span className="text-[#8A8882] text-xs">·</span>
                  <span className="px-2 py-0.5 text-xs font-mono font-bold text-[#1A1917]">
                    Tukey = {tukeyK.toFixed(1)}×
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setTukeyK(1.5);
                    setBinCount(sturgesRuleBins(activeNumbers.length));
                    setEnableTransform(false);
                    setScaleA(1);
                    setShiftB(0);
                  }}
                  className="px-2 py-1 text-xs font-mono text-[#75736E] hover:text-[#C85A32] hover:bg-white rounded border border-transparent hover:border-[#E6E4DD] flex items-center gap-1 cursor-pointer transition-colors"
                  title="Reset parameters to defaults"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              </div>
            </div>

            {/* Parameter Sliders Grid */}
            <div
              className={`grid gap-4 ${
                isSideBySide ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {/* 1. Histogram Bin Count (k) */}
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-[#1A1917]">Histogram Bin Count (k)</span>
                  <span className="font-mono text-[#C85A32] font-semibold">{binCount} bins</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="40"
                  step="1"
                  value={binCount}
                  onChange={(e) => setBinCount(parseInt(e.target.value, 10))}
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                  <span>Coarse (4)</span>
                  <span className="font-semibold text-[#1A1917]">Sturges: {sturgesK}</span>
                  <span>Fine (40)</span>
                </div>
              </div>

              {/* 2. Tukey Fence Multiplier (k) */}
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-[#1A1917]">Tukey Fence Multiplier (k)</span>
                  <span className="font-mono text-[#C85A32] font-semibold">k = {tukeyK.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="3.5"
                  step="0.1"
                  value={tukeyK}
                  onChange={(e) => setTukeyK(parseFloat(e.target.value))}
                  className="w-full accent-[#C85A32] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-[#8A8882] mt-0.5">
                  <span>Strict (0.5×)</span>
                  <span className="font-semibold text-[#1A1917]">Threshold: {tukeyK.toFixed(1)}× IQR</span>
                  <span>Permissive (3.5×)</span>
                </div>
              </div>

              {/* 3. Linear Transformation (Y = aX + b) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1A1917]">Linear Transform (Y = aX + b)</span>
                  <button
                    type="button"
                    onClick={() => setEnableTransform((v) => !v)}
                    aria-pressed={enableTransform}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer border transition-colors ${
                      enableTransform
                        ? 'bg-[#C85A32] text-white border-[#C85A32]'
                        : 'bg-white text-[#585651] border-[#E6E4DD] hover:text-[#1A1917]'
                    }`}
                  >
                    {enableTransform ? 'Active' : 'Bypass'}
                  </button>
                </div>

                {enableTransform ? (
                  <div className="space-y-2.5 p-2.5 rounded-md bg-white border border-[#E6E4DD]">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <div className="flex items-center justify-between gap-1 text-[11px] mb-1">
                          <label htmlFor="scale-a-input" className="font-mono text-[#585651]">
                            Scale (a)
                          </label>
                          <input
                            id="scale-a-input"
                            type="number"
                            step="0.01"
                            value={scaleA}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              setScaleA(isNaN(parsed) ? 0 : parsed);
                            }}
                            className="w-16 px-1.5 py-0.5 text-right font-mono text-[11px] font-semibold text-[#C85A32] bg-[#FAF9F6] border border-[#E6E4DD] rounded focus:outline-none focus:ring-1 focus:ring-[#C85A32]"
                          />
                        </div>
                        <input
                          type="range"
                          min={scaleSliderMin}
                          max={scaleSliderMax}
                          step="0.01"
                          value={scaleA}
                          onChange={(e) => setScaleA(parseFloat(e.target.value))}
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-1 text-[11px] mb-1">
                          <label htmlFor="shift-b-input" className="font-mono text-[#585651]">
                            Shift (b)
                          </label>
                          <input
                            id="shift-b-input"
                            type="number"
                            step="0.1"
                            value={shiftB}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              setShiftB(isNaN(parsed) ? 0 : parsed);
                            }}
                            className="w-16 px-1.5 py-0.5 text-right font-mono text-[11px] font-semibold text-[#C85A32] bg-[#FAF9F6] border border-[#E6E4DD] rounded focus:outline-none focus:ring-1 focus:ring-[#C85A32]"
                          />
                        </div>
                        <input
                          type="range"
                          min={shiftSliderMin}
                          max={shiftSliderMax}
                          step="0.1"
                          value={shiftB}
                          onChange={(e) => setShiftB(parseFloat(e.target.value))}
                          className="w-full accent-[#C85A32] cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E6E4DD]/80">
                      <button
                        type="button"
                        onClick={applyStandardizeTransform}
                        disabled={!baseStats || baseStats.sampleStdDev <= 1e-12}
                        className="px-2 py-1 text-[11px] font-mono font-semibold bg-[#FBF4F0] hover:bg-[#C85A32] text-[#B54E28] hover:text-white border border-[#C85A32]/30 rounded flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Set a = 1 / s and b = -mean / s so Y has mean 0 and SD 1"
                      >
                        <Wand2 className="w-3 h-3" />
                        <span>Standardize (Z-Score)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScaleA(1);
                          setShiftB(0);
                        }}
                        className="px-2 py-1 text-[11px] font-mono bg-[#FAF9F6] hover:bg-[#F3F2EC] text-[#585651] border border-[#E6E4DD] rounded cursor-pointer transition-colors"
                      >
                        Identity (1, 0)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="min-h-10 flex items-center">
                    <p className="text-[11px] text-[#75736E] leading-snug">
                      Enable to dynamically scale & shift:{' '}
                      <MathView math="\bar{y} = a\bar{x} + b" /> and <MathView math="s_y = |a|s_x" />.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Two Clearly Labeled Preset Sub-Groups */}
            <div className="pt-3 border-t border-[#E6E4DD] grid grid-cols-1 gap-3">
              {/* Sub-Group 1: Binning Rules */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-[11px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
                  <Sparkles className="w-3 h-3 text-[#C85A32]" />
                  <span>Binning Rules</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBinCount(sqrtK)}
                    className={`px-2.5 py-1 text-xs font-mono rounded shadow-2xs cursor-pointer transition-colors border ${
                      binCount === sqrtK
                        ? 'bg-[#C85A32] text-white border-[#C85A32]'
                        : 'bg-white hover:bg-[#F3F2EC] text-[#1A1917] border-[#E6E4DD]'
                    }`}
                    title="Square-root rule: k = ceil(sqrt(n))"
                  >
                    √n Rule ({sqrtK})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBinCount(sturgesK)}
                    className={`px-2.5 py-1 text-xs font-mono rounded shadow-2xs cursor-pointer transition-colors border ${
                      binCount === sturgesK
                        ? 'bg-[#C85A32] text-white border-[#C85A32]'
                        : 'bg-white hover:bg-[#F3F2EC] text-[#1A1917] border-[#E6E4DD]'
                    }`}
                    title="Sturges rule: k = ceil(log2(n) + 1)"
                  >
                    Sturges Rule ({sturgesK})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBinCount(riceK)}
                    className={`px-2.5 py-1 text-xs font-mono rounded shadow-2xs cursor-pointer transition-colors border ${
                      binCount === riceK
                        ? 'bg-[#C85A32] text-white border-[#C85A32]'
                        : 'bg-white hover:bg-[#F3F2EC] text-[#1A1917] border-[#E6E4DD]'
                    }`}
                    title="Rice rule: k = ceil(2 * n^(1/3))"
                  >
                    Rice Rule ({riceK})
                  </button>
                </div>
              </div>

              {/* Sub-Group 2: Tukey Fence Multipliers */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-[11px] font-mono font-bold uppercase tracking-wider text-[#75736E]">
                  <SlidersHorizontal className="w-3 h-3 text-[#C85A32]" />
                  <span>Tukey Fence Multipliers</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { k: 1.0, label: 'Strict 1.0×' },
                    { k: 1.5, label: 'Standard 1.5×' },
                    { k: 3.0, label: 'Extreme 3.0×' },
                  ].map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => setTukeyK(item.k)}
                      className={`px-2.5 py-1 text-xs font-mono rounded shadow-2xs cursor-pointer transition-colors border ${
                        Math.abs(tukeyK - item.k) < 1e-6
                          ? 'bg-[#C85A32] text-white border-[#C85A32]'
                          : 'bg-white hover:bg-[#F3F2EC] text-[#1A1917] border-[#E6E4DD]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );

        const graphsStack = (
          <div className={isSideBySide ? 'flex flex-col gap-4 lg:h-full lg:overflow-hidden' : 'space-y-4'}>
            {/* Interactive Tukey Box & Whisker Plot (Shared Synchronized X-Axis) */}
            {boxPlotData && sharedXAxis && stats ? (
              <InteractiveChartViewport
                title={
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Tukey Box & Whisker Plot</span>
                    <span className="text-[10px] font-mono font-semibold text-[#B54E28] bg-[#FBF4F0] border border-[#C85A32]/20 px-1.5 py-0.5 rounded">
                      Fences: [{stats.lowerFence.toFixed(1)}, {stats.upperFence.toFixed(1)}]
                    </span>
                  </div>
                }
                headerExtra={
                  <span className="text-xs font-mono text-[#75736E]">
                    Q₁ = {stats.q1.toFixed(2)} · Med = {stats.median.toFixed(2)} · Q₃ = {stats.q3.toFixed(2)}
                  </span>
                }
                baseXDomain={sharedXAxis.domain}
                baseYDomain={boxBaseYDomain}
                zoomY={false}
                padding={boxPadding}
                cardClassName="p-4 space-y-2.5 shrink-0"
                plotClassName="h-36"
                minHeight={136}
              >
                {(ctx) => {
                  const { pad, plotW, plotH, xDomain, xToPx, clipId } = ctx;
                  const xSpan = Math.max(1e-9, xDomain[1] - xDomain[0]);
                  const xTicks = computeAxisTicks(
                    xDomain[0],
                    xDomain[1],
                    Math.max(5, Math.min(12, Math.floor(plotW / 72)))
                  );

                  const axisY = pad.top + plotH;
                  const boxH = Math.min(54, Math.max(28, plotH * 0.42));
                  const midY = pad.top + plotH * 0.47;
                  const boxTop = midY - boxH / 2;
                  const boxBottom = midY + boxH / 2;
                  const whiskerCapHalf = boxH * 0.32;

                  const whiskerMinPx = xToPx(boxPlotData.whiskerMin);
                  const whiskerMaxPx = xToPx(boxPlotData.whiskerMax);
                  const q1Px = xToPx(boxPlotData.q1);
                  const medPx = xToPx(boxPlotData.median);
                  const q3Px = xToPx(boxPlotData.q3);
                  const lfPx = xToPx(sharedXAxis.lowerFence);
                  const ufPx = xToPx(sharedXAxis.upperFence);

                  const isNarrowBox = q3Px - q1Px < 36;
                  const q1LabelX = isNarrowBox ? Math.max(pad.left + 16, q1Px - 5) : q1Px;
                  const q3LabelX = isNarrowBox ? Math.min(pad.left + plotW - 16, q3Px + 5) : q3Px;
                  const q1Anchor: 'middle' | 'end' = isNarrowBox ? 'end' : 'middle';
                  const q3Anchor: 'middle' | 'start' = isNarrowBox ? 'start' : 'middle';

                  return (
                    <>
                      {/* Vertical tick guides synchronized with Histogram */}
                      {xTicks.map((t, idx) => {
                        const tx = xToPx(t);
                        if (tx < pad.left - 1 || tx > pad.left + plotW + 1) return null;
                        return (
                          <line
                            key={`box-grid-${idx}`}
                            x1={tx}
                            y1={pad.top}
                            x2={tx}
                            y2={axisY}
                            stroke="#ECEAE2"
                            strokeWidth="1"
                          />
                        );
                      })}

                      {/* Vertical Dashed Tukey Fence Lines */}
                      {lfPx >= pad.left - 1 && lfPx <= pad.left + plotW + 1 && (
                        <g>
                          <line
                            x1={lfPx}
                            y1={pad.top}
                            x2={lfPx}
                            y2={axisY}
                            stroke="#C85A32"
                            strokeOpacity="0.65"
                            strokeWidth="1.25"
                            strokeDasharray="4 3"
                          />
                          <text
                            x={Math.max(pad.left + 12, Math.min(pad.left + plotW - 12, lfPx))}
                            y={pad.top - 5}
                            fill="#B54E28"
                            fontSize="8.5"
                            fontFamily="monospace"
                            fontWeight="600"
                            textAnchor="middle"
                          >
                            LF
                          </text>
                        </g>
                      )}
                      {ufPx >= pad.left - 1 && ufPx <= pad.left + plotW + 1 && (
                        <g>
                          <line
                            x1={ufPx}
                            y1={pad.top}
                            x2={ufPx}
                            y2={axisY}
                            stroke="#C85A32"
                            strokeOpacity="0.65"
                            strokeWidth="1.25"
                            strokeDasharray="4 3"
                          />
                          <text
                            x={Math.max(pad.left + 12, Math.min(pad.left + plotW - 12, ufPx))}
                            y={pad.top - 5}
                            fill="#B54E28"
                            fontSize="8.5"
                            fontFamily="monospace"
                            fontWeight="600"
                            textAnchor="middle"
                          >
                            UF
                          </text>
                        </g>
                      )}

                      {/* Clipped Box, Whiskers & Outlier Geometry */}
                      <g clipPath={`url(#${clipId})`}>
                        {/* Whiskers */}
                        <line
                          x1={whiskerMinPx}
                          y1={midY}
                          x2={whiskerMaxPx}
                          y2={midY}
                          stroke="#75736E"
                          strokeWidth="1.5"
                        />
                        <line
                          x1={whiskerMinPx}
                          y1={midY - whiskerCapHalf}
                          x2={whiskerMinPx}
                          y2={midY + whiskerCapHalf}
                          stroke="#75736E"
                          strokeWidth="1.5"
                        />
                        <line
                          x1={whiskerMaxPx}
                          y1={midY - whiskerCapHalf}
                          x2={whiskerMaxPx}
                          y2={midY + whiskerCapHalf}
                          stroke="#75736E"
                          strokeWidth="1.5"
                        />

                        {/* IQR Box */}
                        <rect
                          x={q1Px}
                          y={boxTop}
                          width={Math.max(2, q3Px - q1Px)}
                          height={boxH}
                          fill="rgba(200, 90, 50, 0.22)"
                          stroke="#C85A32"
                          strokeWidth="1.5"
                          rx="2"
                        />

                        {/* Median Line */}
                        <line
                          x1={medPx}
                          y1={boxTop}
                          x2={medPx}
                          y2={boxBottom}
                          stroke="#1A1917"
                          strokeWidth="2.5"
                        />
                        <line
                          x1={medPx}
                          y1={boxTop - 6}
                          x2={medPx}
                          y2={boxTop - 1}
                          stroke="#1A1917"
                          strokeWidth="1"
                        />

                        {/* Median Above-Box Non-Overlapping Label */}
                        {medPx >= pad.left - 10 && medPx <= pad.left + plotW + 10 && (
                          <text
                            x={Math.max(pad.left + 24, Math.min(pad.left + plotW - 24, medPx))}
                            y={Math.max(pad.top + 9, boxTop - 9)}
                            fill="#1A1917"
                            fontSize="9.5"
                            fontFamily="monospace"
                            fontWeight="bold"
                            textAnchor="middle"
                          >
                            Median
                          </text>
                        )}

                        {/* Q1 and Q3 Labels Below Box with Collision Avoidance */}
                        {isNarrowBox && (
                          <>
                            <line
                              x1={q1Px}
                              y1={boxBottom + 2}
                              x2={q1LabelX + 2}
                              y2={boxBottom + 8}
                              stroke="#8A8882"
                              strokeWidth="0.9"
                            />
                            <line
                              x1={q3Px}
                              y1={boxBottom + 2}
                              x2={q3LabelX - 2}
                              y2={boxBottom + 8}
                              stroke="#8A8882"
                              strokeWidth="0.9"
                            />
                          </>
                        )}
                        {q1Px >= pad.left - 10 && q1Px <= pad.left + plotW + 10 && (
                          <text
                            x={q1LabelX}
                            y={Math.min(axisY - 4, boxBottom + 16)}
                            fill="#585651"
                            fontSize="9.5"
                            fontFamily="monospace"
                            fontWeight="600"
                            textAnchor={q1Anchor}
                          >
                            Q₁
                          </text>
                        )}
                        {q3Px >= pad.left - 10 && q3Px <= pad.left + plotW + 10 && (
                          <text
                            x={q3LabelX}
                            y={Math.min(axisY - 4, boxBottom + 16)}
                            fill="#585651"
                            fontSize="9.5"
                            fontFamily="monospace"
                            fontWeight="600"
                            textAnchor={q3Anchor}
                          >
                            Q₃
                          </text>
                        )}

                        {/* Outlier Dots */}
                        {boxPlotData.outliers.map((val, idx) => (
                          <circle
                            key={`out-${idx}`}
                            cx={xToPx(val)}
                            cy={midY}
                            r="4.5"
                            fill="#B54E28"
                            stroke="#FFFFFF"
                            strokeWidth="1.5"
                          >
                            <title>Outlier: {formatNumCompact(val)}</title>
                          </circle>
                        ))}
                      </g>

                      {/* Shared Synchronized X-Axis */}
                      <line
                        x1={pad.left}
                        y1={axisY}
                        x2={pad.left + plotW}
                        y2={axisY}
                        stroke="#8A8882"
                        strokeWidth="1.25"
                      />
                      {xTicks.map((t, idx) => {
                        const tx = xToPx(t);
                        if (tx < pad.left - 1 || tx > pad.left + plotW + 1) return null;
                        return (
                          <g key={`box-xtick-${idx}`}>
                            <line x1={tx} y1={axisY} x2={tx} y2={axisY + 5} stroke="#8A8882" strokeWidth="1" />
                            <text
                              x={tx}
                              y={axisY + 16}
                              fill="#75736E"
                              fontSize="9.5"
                              fontFamily="monospace"
                              textAnchor="middle"
                            >
                              {formatDynamicTick(t, xSpan)}
                            </text>
                          </g>
                        );
                      })}
                    </>
                  );
                }}
              </InteractiveChartViewport>
            ) : (
              <div className="p-4 bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] text-xs font-mono text-[#75736E]">
                Enter numerical values above to render the Tukey Box & Whisker Plot.
              </div>
            )}

            {/* Multi-View Distribution Card: Histogram + Normal Fit / Empirical CDF / Normal Q-Q */}
            {stats && stats.n >= 3 && sharedXAxis ? (
              <InteractiveChartViewport
                title={
                  <div
                    role="tablist"
                    aria-label="Distribution chart view"
                    className="inline-flex flex-wrap rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6]"
                  >
                    {(
                      [
                        { id: 'histogram', label: 'Histogram + Normal Fit' },
                        { id: 'ecdf', label: 'Empirical CDF (ECDF)' },
                        { id: 'qq', label: 'Normal Q-Q Plot' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={plotView === tab.id}
                        onClick={() => setPlotView(tab.id)}
                        className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                          plotView === tab.id
                            ? 'bg-white text-[#C85A32] shadow-2xs border border-[#E6E4DD]'
                            : 'text-[#75736E] hover:text-[#1A1917] border border-transparent'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                }
                headerExtra={
                  <>
                    {plotView === 'histogram' && (
                      <div className="inline-flex items-center gap-1 rounded border border-[#E6E4DD] bg-[#FAF9F6] p-0.5">
                        {(['frequency', 'density'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setHistYMode(m)}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer transition-colors ${
                              histYMode === m
                                ? 'bg-[#1A1917] text-white'
                                : 'text-[#75736E] hover:text-[#1A1917]'
                            }`}
                          >
                            {m === 'frequency' ? 'Frequency' : 'Density'}
                          </button>
                        ))}
                      </div>
                    )}
                    {plotView === 'ecdf' && (
                      <div className="flex items-center gap-2.5 text-[10px] font-mono text-[#585651]">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-0.5 bg-[#2563EB] inline-block" />
                          <span>ECDF</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-0 border-t-2 border-dashed border-[#C85A32] inline-block" />
                          <span>Normal CDF</span>
                        </span>
                      </div>
                    )}
                    {plotView === 'qq' && (
                      <div className="flex items-center gap-2.5 text-[10px] font-mono text-[#585651]">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-[#2563EB] inline-block" />
                          <span>Sample</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-3 h-0 border-t-2 border-dashed border-[#C85A32] inline-block" />
                          <span>y = x̄ + s·z</span>
                        </span>
                      </div>
                    )}
                  </>
                }
                baseXDomain={activeDistXDomain}
                baseYDomain={activeDistYDomain}
                padding={distPadding}
                resetKey={plotView}
                cardClassName={
                  isSideBySide
                    ? 'p-4 space-y-2.5 lg:flex-1 lg:min-h-0 lg:overflow-hidden'
                    : 'p-4 space-y-2.5'
                }
                plotClassName={isSideBySide ? 'h-56 lg:flex-1 lg:min-h-0' : 'h-56 sm:h-60'}
                minHeight={200}
              >
                {(ctx) => {
                  const { pad, plotW, plotH, height, xDomain, yDomain, xToPx, yToPx, clipId } = ctx;
                  const xSpan = Math.max(1e-9, xDomain[1] - xDomain[0]);
                  const ySpan = Math.max(1e-9, yDomain[1] - yDomain[0]);
                  const xTicks = computeAxisTicks(
                    xDomain[0],
                    xDomain[1],
                    Math.max(5, Math.min(12, Math.floor(plotW / 72)))
                  );
                  const yTicks = computeAxisTicks(
                    yDomain[0],
                    yDomain[1],
                    Math.max(4, Math.min(7, Math.floor(plotH / 38)))
                  );

                  const lfPx = xToPx(sharedXAxis.lowerFence);
                  const ufPx = xToPx(sharedXAxis.upperFence);

                  // VIEW 1: HISTOGRAM + NORMAL FIT
                  if (plotView === 'histogram' && histogramModel) {
                    const baselineY = yToPx(0);
                    let normPath = '';
                    if (stats.sampleStdDev > 1e-6) {
                      const steps = 160;
                      const pts: string[] = [];
                      for (let i = 0; i <= steps; i++) {
                        const xv = xDomain[0] + (i / steps) * xSpan;
                        const yv = normalPdf(xv, stats.mean, histogramModel.sd) * histogramModel.normFactor;
                        pts.push(`${i === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(yv).toFixed(1)}`);
                      }
                      normPath = pts.join(' ');
                    }

                    return (
                      <>
                        {/* Horizontal Y Grid & Left Y-Axis Ticks */}
                        {yTicks.map((val, idx) => {
                          const py = yToPx(val);
                          if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                          const isZero = Math.abs(val) < 1e-10;
                          return (
                            <g key={`hy-${idx}`}>
                              <line
                                x1={pad.left}
                                y1={py}
                                x2={pad.left + plotW}
                                y2={py}
                                stroke={isZero ? '#8A8882' : '#E6E4DD'}
                                strokeWidth={isZero ? '1.5' : '1'}
                                strokeDasharray={isZero ? undefined : '2 3'}
                              />
                              <line x1={pad.left - 4} y1={py} x2={pad.left} y2={py} stroke="#8A8882" strokeWidth="1" />
                              <text
                                x={pad.left - 7}
                                y={py + 3}
                                fill="#75736E"
                                fontSize="9.5"
                                fontFamily="monospace"
                                textAnchor="end"
                              >
                                {formatDynamicTick(val, ySpan, histYMode === 'frequency')}
                              </text>
                            </g>
                          );
                        })}

                        {/* Axes Spines & Y Label */}
                        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.25" />
                        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.5" />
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
                          {histYMode === 'frequency' ? 'Frequency' : 'Density'}
                        </text>

                        {/* Clipped Bars, Fence Lines & Normal Curve */}
                        <g clipPath={`url(#${clipId})`}>
                          {lfPx >= pad.left - 1 && lfPx <= pad.left + plotW + 1 && (
                            <line
                              x1={lfPx}
                              y1={pad.top}
                              x2={lfPx}
                              y2={pad.top + plotH}
                              stroke="#C85A32"
                              strokeOpacity="0.65"
                              strokeWidth="1.25"
                              strokeDasharray="4 3"
                            />
                          )}
                          {ufPx >= pad.left - 1 && ufPx <= pad.left + plotW + 1 && (
                            <line
                              x1={ufPx}
                              y1={pad.top}
                              x2={ufPx}
                              y2={pad.top + plotH}
                              stroke="#C85A32"
                              strokeOpacity="0.65"
                              strokeWidth="1.25"
                              strokeDasharray="4 3"
                            />
                          )}

                          {histogramModel.barValues.map((barVal, idx) => {
                            const bStart = histogramModel.binOrigin + idx * histogramModel.binW;
                            const bEnd = bStart + histogramModel.binW;
                            if (bEnd < xDomain[0] || bStart > xDomain[1]) return null;
                            const px1 = xToPx(bStart);
                            const px2 = xToPx(bEnd);
                            const py = yToPx(barVal);
                            const bH = Math.max(0, baselineY - py);
                            return (
                              <rect
                                key={`bin-${idx}`}
                                x={px1}
                                y={py}
                                width={Math.max(1, px2 - px1 - 1)}
                                height={bH}
                                fill="rgba(37, 99, 235, 0.22)"
                                stroke="#2563EB"
                                strokeWidth="0.75"
                              >
                                <title>
                                  [{bStart.toFixed(2)}, {bEnd.toFixed(2)}): count = {histogramModel.counts[idx]}
                                  {histYMode === 'density' ? `, density = ${barVal.toFixed(4)}` : ''}
                                </title>
                              </rect>
                            );
                          })}

                          {normPath && (
                            <path d={normPath} fill="none" stroke="#C85A32" strokeWidth="2.25" />
                          )}
                        </g>

                        {/* X-Axis Ticks & Label */}
                        {xTicks.map((t, idx) => {
                          const tx = xToPx(t);
                          if (tx < pad.left - 1 || tx > pad.left + plotW + 1) return null;
                          return (
                            <g key={`hx-${idx}`}>
                              <line x1={tx} y1={pad.top + plotH} x2={tx} y2={pad.top + plotH + 5} stroke="#8A8882" strokeWidth="1" />
                              <text
                                x={tx}
                                y={pad.top + plotH + 16}
                                fill="#75736E"
                                fontSize="9.5"
                                fontFamily="monospace"
                                textAnchor="middle"
                              >
                                {formatDynamicTick(t, xSpan)}
                              </text>
                            </g>
                          );
                        })}
                        <text
                          x={pad.left + plotW / 2}
                          y={height - 6}
                          fill="#585651"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="600"
                          textAnchor="middle"
                        >
                          {enableTransform ? 'Transformed Value (Y = aX + b)' : 'Sample Value (x)'}
                        </text>
                      </>
                    );
                  }

                  // VIEW 2: EMPIRICAL CDF (ECDF)
                  if (plotView === 'ecdf' && ecdfModel) {
                    const cmds: string[] = [
                      `M ${xToPx(Math.min(xDomain[0], sharedXAxis.domainMin)).toFixed(1)} ${yToPx(0).toFixed(1)}`,
                    ];
                    for (let i = 0; i < ecdfModel.stepPoints.length; i++) {
                      const pt = ecdfModel.stepPoints[i];
                      const px = xToPx(pt.x);
                      cmds.push(`L ${px.toFixed(1)} ${yToPx(pt.cdfBefore).toFixed(1)}`);
                      cmds.push(`L ${px.toFixed(1)} ${yToPx(pt.cdfAfter).toFixed(1)}`);
                    }
                    cmds.push(
                      `L ${xToPx(Math.max(xDomain[1], sharedXAxis.domainMax)).toFixed(1)} ${yToPx(1).toFixed(1)}`
                    );
                    const ecdfPath = cmds.join(' ');

                    let normCdfPath = '';
                    if (stats.sampleStdDev > 1e-6) {
                      const steps = 160;
                      const pts: string[] = [];
                      for (let s = 0; s <= steps; s++) {
                        const xv = xDomain[0] + (s / steps) * xSpan;
                        const yv = normalCdf(xv, stats.mean, stats.sampleStdDev);
                        pts.push(`${s === 0 ? 'M' : 'L'} ${xToPx(xv).toFixed(1)} ${yToPx(yv).toFixed(1)}`);
                      }
                      normCdfPath = pts.join(' ');
                    }

                    return (
                      <>
                        {/* Y Grid & Ticks */}
                        {yTicks.map((pVal, idx) => {
                          const py = yToPx(pVal);
                          if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                          const isZero = Math.abs(pVal) < 1e-10;
                          return (
                            <g key={`ey-${idx}`}>
                              <line
                                x1={pad.left}
                                y1={py}
                                x2={pad.left + plotW}
                                y2={py}
                                stroke={isZero ? '#8A8882' : '#E6E4DD'}
                                strokeWidth={isZero ? '1.5' : '1'}
                                strokeDasharray={isZero ? undefined : '2 3'}
                              />
                              <line x1={pad.left - 4} y1={py} x2={pad.left} y2={py} stroke="#8A8882" strokeWidth="1" />
                              <text
                                x={pad.left - 7}
                                y={py + 3}
                                fill="#75736E"
                                fontSize="9.5"
                                fontFamily="monospace"
                                textAnchor="end"
                              >
                                {formatDynamicTick(pVal, ySpan)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Axes Spines & Label */}
                        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.25" />
                        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.5" />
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
                          ECDF F̂(x)
                        </text>

                        {/* Clipped ECDF Data */}
                        <g clipPath={`url(#${clipId})`}>
                          {lfPx >= pad.left - 1 && lfPx <= pad.left + plotW + 1 && (
                            <line
                              x1={lfPx}
                              y1={pad.top}
                              x2={lfPx}
                              y2={pad.top + plotH}
                              stroke="#C85A32"
                              strokeOpacity="0.6"
                              strokeWidth="1.25"
                              strokeDasharray="4 3"
                            />
                          )}
                          {ufPx >= pad.left - 1 && ufPx <= pad.left + plotW + 1 && (
                            <line
                              x1={ufPx}
                              y1={pad.top}
                              x2={ufPx}
                              y2={pad.top + plotH}
                              stroke="#C85A32"
                              strokeOpacity="0.6"
                              strokeWidth="1.25"
                              strokeDasharray="4 3"
                            />
                          )}
                          {normCdfPath && (
                            <path
                              d={normCdfPath}
                              fill="none"
                              stroke="#C85A32"
                              strokeWidth="1.75"
                              strokeDasharray="5 3"
                            />
                          )}
                          <path d={ecdfPath} fill="none" stroke="#2563EB" strokeWidth="2" />
                          {ecdfModel.stepPoints.length <= 60 &&
                            ecdfModel.stepPoints.map((pt, idx) => (
                              <circle
                                key={`ecdf-pt-${idx}`}
                                cx={xToPx(pt.x)}
                                cy={yToPx(pt.cdfAfter)}
                                r="2.6"
                                fill={pt.isOutlier ? '#B54E28' : '#2563EB'}
                                stroke="#FFFFFF"
                                strokeWidth="0.9"
                              >
                                <title>
                                  x = {formatNumCompact(pt.x)}, F̂(x) = {pt.cdfAfter.toFixed(3)}
                                </title>
                              </circle>
                            ))}
                        </g>

                        {/* X-Axis Ticks & Label */}
                        {xTicks.map((t, idx) => {
                          const tx = xToPx(t);
                          if (tx < pad.left - 1 || tx > pad.left + plotW + 1) return null;
                          return (
                            <g key={`ex-${idx}`}>
                              <line x1={tx} y1={pad.top + plotH} x2={tx} y2={pad.top + plotH + 5} stroke="#8A8882" strokeWidth="1" />
                              <text
                                x={tx}
                                y={pad.top + plotH + 16}
                                fill="#75736E"
                                fontSize="9.5"
                                fontFamily="monospace"
                                textAnchor="middle"
                              >
                                {formatDynamicTick(t, xSpan)}
                              </text>
                            </g>
                          );
                        })}
                        <text
                          x={pad.left + plotW / 2}
                          y={height - 6}
                          fill="#585651"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="600"
                          textAnchor="middle"
                        >
                          {enableTransform ? 'Transformed Value (Y = aX + b)' : 'Sample Value (x)'}
                        </text>
                      </>
                    );
                  }

                  // VIEW 3: NORMAL Q-Q PLOT
                  if (plotView === 'qq' && qqModel) {
                    const refYStart = qqModel.mean + qqModel.sd * xDomain[0];
                    const refYEnd = qqModel.mean + qqModel.sd * xDomain[1];

                    return (
                      <>
                        {/* Horizontal Y Grid & Sample Quantile Ticks */}
                        {yTicks.map((val, idx) => {
                          const py = yToPx(val);
                          if (py < pad.top - 1 || py > pad.top + plotH + 1) return null;
                          return (
                            <g key={`qqy-${idx}`}>
                              <line
                                x1={pad.left}
                                y1={py}
                                x2={pad.left + plotW}
                                y2={py}
                                stroke="#E6E4DD"
                                strokeWidth="1"
                                strokeDasharray="2 3"
                              />
                              <line x1={pad.left - 4} y1={py} x2={pad.left} y2={py} stroke="#8A8882" strokeWidth="1" />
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

                        {/* Vertical X Grid & Theoretical z Ticks */}
                        {xTicks.map((val, idx) => {
                          const px = xToPx(val);
                          if (px < pad.left - 1 || px > pad.left + plotW + 1) return null;
                          return (
                            <g key={`qqx-${idx}`}>
                              <line
                                x1={px}
                                y1={pad.top}
                                x2={px}
                                y2={pad.top + plotH}
                                stroke="#E6E4DD"
                                strokeWidth="1"
                                strokeDasharray="2 3"
                              />
                              <line x1={px} y1={pad.top + plotH} x2={px} y2={pad.top + plotH + 5} stroke="#8A8882" strokeWidth="1" />
                              <text
                                x={px}
                                y={pad.top + plotH + 16}
                                fill="#75736E"
                                fontSize="9.5"
                                fontFamily="monospace"
                                textAnchor="middle"
                              >
                                {formatDynamicTick(val, xSpan)}
                              </text>
                            </g>
                          );
                        })}

                        {/* Axes Spines */}
                        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.25" />
                        <line x1={pad.left} y1={pad.top + plotH} x2={pad.left + plotW} y2={pad.top + plotH} stroke="#8A8882" strokeWidth="1.5" />

                        {/* Clipped Reference Line & Scatter Points */}
                        <g clipPath={`url(#${clipId})`}>
                          <line
                            x1={xToPx(xDomain[0])}
                            y1={yToPx(refYStart)}
                            x2={xToPx(xDomain[1])}
                            y2={yToPx(refYEnd)}
                            stroke="#C85A32"
                            strokeWidth="1.75"
                            strokeDasharray="5 3"
                          />
                          {qqModel.pairs.map((pt, idx) => (
                            <circle
                              key={`qq-pt-${idx}`}
                              cx={xToPx(pt.z)}
                              cy={yToPx(pt.y)}
                              r={pt.isOutlier ? 4.2 : 3.4}
                              fill={pt.isOutlier ? '#B54E28' : '#2563EB'}
                              stroke="#FFFFFF"
                              strokeWidth="1.1"
                            >
                              <title>
                                z = {pt.z.toFixed(2)}, x = {formatNumCompact(pt.y)}
                                {pt.isOutlier ? ' (Tukey Outlier)' : ''}
                              </title>
                            </circle>
                          ))}
                        </g>

                        {/* Axis Labels */}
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
                          Sample Quantiles
                        </text>
                        <text
                          x={pad.left + plotW / 2}
                          y={height - 6}
                          fill="#585651"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="600"
                          textAnchor="middle"
                        >
                          Theoretical Normal Quantiles (z)
                        </text>
                      </>
                    );
                  }

                  return null;
                }}
              </InteractiveChartViewport>
            ) : (
              <div className="p-4 bg-[#FAF9F6] rounded-lg border border-[#E6E4DD] text-xs font-mono text-[#75736E]">
                Enter at least 3 valid numbers above to render the Histogram, ECDF, and Normal Q-Q plots.
              </div>
            )}
          </div>
        );

        return (
          <div className="bg-white rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-4">
            {/* Workbench Header with 4-position layout switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E6E4DD]">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <BarChart3 className="w-4 h-4 text-[#C85A32]" />
                  <h3 className="text-sm font-bold text-[#1A1917]">
                    Visual Distribution & Outlier Workbench
                  </h3>
                </div>
                <p className="text-xs text-[#585651]">
                  Synchronized box plot, histogram/ECDF/Q-Q views, Tukey fences, and linear scaling controls.
                </p>
              </div>

              <div
                role="group"
                aria-label="Workbench controls position"
                className="inline-flex rounded-md border border-[#E6E4DD] p-0.5 bg-[#FAF9F6] text-xs font-semibold shrink-0 self-start sm:self-auto"
              >
                {(['below', 'top', 'left', 'right'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setControllerPos(pos)}
                    aria-pressed={controllerPos === pos}
                    className={`px-2.5 py-1 rounded transition-colors cursor-pointer text-[11px] font-mono ${
                      controllerPos === pos
                        ? 'bg-white shadow-2xs text-[#1A1917]'
                        : 'text-[#75736E] hover:text-[#1A1917]'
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
            </div>

            {/* Flexible Workbench Content */}
            {controllerPos === 'below' ? (
              <div className="space-y-4">
                {graphsStack}
                {controlsCard}
              </div>
            ) : controllerPos === 'top' ? (
              <div className="space-y-4">
                {controlsCard}
                {graphsStack}
              </div>
            ) : controllerPos === 'left' ? (
              <div className="flex flex-col gap-4 lg:h-[calc(100vh-240px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,36fr)_minmax(0,64fr)] lg:overflow-hidden">
                <div className="order-2 lg:order-1 min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1.5">
                  {controlsCard}
                </div>
                <div className="order-1 lg:order-2 min-w-0 lg:h-full lg:overflow-hidden">
                  {graphsStack}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4 lg:h-[calc(100vh-240px)] lg:min-h-[600px] lg:grid lg:grid-cols-[minmax(0,64fr)_minmax(0,36fr)] lg:overflow-hidden">
                <div className="order-1 min-w-0 lg:h-full lg:overflow-hidden">
                  {graphsStack}
                </div>
                <div className="order-2 min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1.5">
                  {controlsCard}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 6. Enhanced Sum of Squares & Z-Score Breakdown Table */}
      {stats && (
        <div className="bg-white rounded-lg border border-[#E6E4DD] p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[#E6E4DD]">
            <div>
              <h3 className="text-sm font-bold text-[#1A1917]">Sum of Squares & Z-Score Breakdown Table</h3>
              <p className="text-[11px] text-[#75736E] font-mono">
                Step-by-step deviations, standardized scores, and variance share:{' '}
                <MathView math="\text{SS} = \sum (x_i - \bar{x})^2" />
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Sort Dropdown */}
              <div className="flex items-center gap-1.5 bg-[#FAF9F6] border border-[#E6E4DD] rounded-md px-2 py-1">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#75736E]" />
                <label htmlFor="ss-sort-select" className="text-[11px] font-mono text-[#75736E]">
                  Sort:
                </label>
                <select
                  id="ss-sort-select"
                  value={tableSort}
                  onChange={(e) => setTableSort(e.target.value as TableSortMode)}
                  className="text-xs font-mono font-semibold text-[#1A1917] bg-transparent focus:outline-none cursor-pointer"
                >
                  <option value="input">Input Order</option>
                  <option value="ss_desc">Highest SS Contribution</option>
                  <option value="value_asc">Value Ascending</option>
                </select>
              </div>

              <div className="text-xs font-mono font-bold text-[#C85A32] bg-[#FBF4F0] px-2.5 py-1 rounded-md border border-[#C85A32]/20">
                Total SS = {stats.sumSquares.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto overflow-x-auto rounded-md border border-[#E6E4DD]">
            <table className="w-full text-xs text-left border-collapse min-w-[600px]">
              <thead className="bg-[#FAF9F6] text-[#75736E] font-mono text-[11px] sticky top-0 z-10 border-b border-[#E6E4DD]">
                <tr>
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Value (x_i)</th>
                  <th className="py-2 px-3">Deviation (x_i - x̄)</th>
                  <th className="py-2 px-3">Z-Score ((x_i - x̄) / s)</th>
                  <th className="py-2 px-3">Squared Dev. (x_i - x̄)²</th>
                  <th className="py-2 px-3 w-40">% of Total SS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E4DD] font-mono">
                {sortedTableRows.map((row) => (
                  <tr
                    key={row.index}
                    className={`hover:bg-[#FAF9F6] transition-colors ${
                      row.isOutlier ? 'bg-[#FBF4F0]/55' : ''
                    }`}
                  >
                    <td className="py-1.5 px-3 text-[#8A8882]">{row.index}</td>
                    <td className="py-1.5 px-3 font-semibold text-[#1A1917]">
                      <span>{formatNumCompact(row.x)}</span>
                      {row.isOutlier && (
                        <span className="ml-1.5 text-[9px] font-bold uppercase px-1 py-0.2 rounded bg-[#C85A32]/15 text-[#B54E28]">
                          Outlier
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 text-[#585651]">
                      {row.deviation >= 0 ? `+${row.deviation.toFixed(2)}` : row.deviation.toFixed(2)}
                    </td>
                    <td
                      className={`py-1.5 px-3 font-semibold ${
                        Math.abs(row.zScore) >= 2 ? 'text-[#C85A32]' : 'text-[#585651]'
                      }`}
                    >
                      {row.zScore >= 0 ? `+${row.zScore.toFixed(2)}` : row.zScore.toFixed(2)}
                    </td>
                    <td className="py-1.5 px-3 text-[#C85A32] font-bold">{row.deviationSq.toFixed(2)}</td>
                    <td className="py-1.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-[#EBEAE3] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#C85A32] rounded-full transition-all"
                            style={{ width: `${Math.min(100, Math.max(0.5, row.ssPercent))}%` }}
                          />
                        </div>
                        <span className="w-11 text-right text-[11px] text-[#585651]">
                          {row.ssPercent.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
