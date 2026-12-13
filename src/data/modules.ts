export interface SignalModule {
  id: string;
  moduleNumber: number;
  index: string;
  name: string;
  shortName: string;
  filename: string;
  path: string;
  legacyPaths: string[];
  description: string;
  tag: string;
  topics: [string, string, string];
  formula: string;
  formulaLabel: string;
  keywords: string[];
  parameterHighlights: string[];
}

export const MODULES: SignalModule[] = [
  {
    id: 'convolution',
    moduleNumber: 1,
    index: '01',
    name: 'Convolution & System Response',
    shortName: 'Convolution',
    filename: 'Module1_Convolution.jsx',
    path: '/convolution',
    legacyPaths: ['/module-1', '/module-4'],
    description: 'Explore input signals, impulse responses, output signals, convolution overlap, and LTI system properties.',
    tag: 'LTI Systems & Filtering',
    topics: [
      'Linear Time-Invariant (LTI) System Characterization',
      'Graphical Convolution Integral & Sliding Overlap',
      'Impulse Response h(t), Step Response, & Filter Causality'
    ],
    formula: 'y(t) = (x * h)(t) = \\int_{-\\infty}^{\\infty} x(\\tau) h(t - \\tau) \\, d\\tau',
    formulaLabel: 'Continuous Convolution Integral',
    keywords: [
      'convolution', 'impulse', 'response', 'lti', 'system', 'filter',
      'transfer function', 'step response', 'sliding', 'kernel', 'overlap'
    ],
    parameterHighlights: [
      'Time Shift (τ)',
      'Kernel Support Duration',
      'System Damping Factor (ζ)',
      'Cutoff Frequency (ωc)'
    ]
  },
  {
    id: 'fourier',
    moduleNumber: 2,
    index: '02',
    name: 'Fourier Analysis',
    shortName: 'Fourier Analysis',
    filename: 'Module2_Fourier.jsx',
    path: '/fourier',
    legacyPaths: ['/module-2'],
    description: 'Explore Fourier series, CTFT, DTFT, DFT/FFT, magnitude spectra, phase spectra, harmonic synthesis, and signal reconstruction.',
    tag: 'Frequency Domain Transforms',
    topics: [
      'Harmonic Decomposition & Orthogonal Basis Functions',
      'Magnitude & Phase Spectral Representations',
      'Signal Reconstruction & Gibbs Phenomenon Control'
    ],
    formula: 'X(j\\omega) = \\int_{-\\infty}^{\\infty} x(t) e^{-j\\omega t} \\, dt',
    formulaLabel: 'Continuous-Time Fourier Transform (CTFT)',
    keywords: [
      'fourier', 'spectrum', 'ctft', 'dtft', 'dft', 'fft', 'harmonics',
      'magnitude', 'phase', 'frequency', 'reconstruction', 'gibbs', 'bandwidth'
    ],
    parameterHighlights: [
      'Harmonic Index (k)',
      'Spectral Bandwidth (B)',
      'Sampling Rate (Fs)',
      'FFT Window Length (N)'
    ]
  },
  {
    id: 'random-processes',
    moduleNumber: 3,
    index: '03',
    name: 'Random Process Properties',
    shortName: 'Random Process',
    filename: 'Module3_RandomProcess.jsx',
    path: '/random-processes',
    legacyPaths: ['/module-3', '/module-6'],
    description: 'Explore random-process realizations, ensemble and time averages, mean and variance over time, SSS and WSS stationarity tests, and ergodicity and autocorrelation.',
    tag: 'Stationarity & Ergodicity',
    topics: [
      'Ensemble Realizations vs. Time-Series Trajectories',
      'Strict-Sense & Wide-Sense Stationarity (SSS vs. WSS)',
      'Ergodic Theorems & Autocorrelation Analysis'
    ],
    formula: '\\mathbb{E}[X(t)] = \\mu_X, \\quad R_X(t_1, t_2) = R_X(t_1 - t_2)',
    formulaLabel: 'Wide-Sense Stationarity (WSS) Conditions',
    keywords: [
      'random', 'process', 'stochastic', 'stationarity', 'ergodicity',
      'ensemble', 'realization', 'time average', 'wss', 'sss', 'autocorrelation', 'noise'
    ],
    parameterHighlights: [
      'Ensemble Realizations (M)',
      'Time Horizon (T)',
      'Stationarity Margin (Δμ)',
      'Correlation Lag (τ)'
    ]
  },
  {
    id: 'signals',
    moduleNumber: 4,
    index: '04',
    name: 'Signal Explorer',
    shortName: 'Signal Explorer',
    filename: 'Module4_SignalExplorer.jsx',
    path: '/signals',
    legacyPaths: ['/module-4', '/module-1'],
    description: 'Explore continuous-time and discrete-time signals, signal families, parameters, transformations, and sampling behavior.',
    tag: 'Continuous & Discrete Signals',
    topics: [
      'Continuous & Discrete Time Formulations',
      'Standard Signal Families (Sinusoid, Chirp, Sinc, Rect)',
      'Transformations, Symmetry & Energy vs. Power'
    ],
    formula: 'x(t) = A \\cos(2\\pi f_0 t + \\phi)',
    formulaLabel: 'Generalized Continuous-Time Harmonic',
    keywords: [
      'signal', 'continuous', 'discrete', 'waveform', 'sinusoid', 'chirp',
      'sinc', 'step', 'impulse', 'sampling', 'amplitude', 'frequency', 'phase', 'energy'
    ],
    parameterHighlights: [
      'Amplitude (A)',
      'Fundamental Frequency (f₀)',
      'Phase Offset (ϕ)',
      'Sampling Interval (Ts)'
    ]
  },
  {
    id: 'correlation-spectrum',
    moduleNumber: 5,
    index: '05',
    name: 'Correlation & Spectral Analysis',
    shortName: 'Correlation',
    filename: 'Module5_Correlation.jsx',
    path: '/correlation-spectrum',
    legacyPaths: ['/correlation', '/module-5', '/module-7'],
    description: 'Explore autocorrelation, cross-correlation, power spectral density, periodograms, Welch’s method, and the Wiener–Khinchin relationship.',
    tag: 'Spectral Estimation',
    topics: [
      'Autocorrelation Rxx(τ) & Cross-Correlation Rxy(τ)',
      'Wiener–Khinchin Theorem: Linking Correlation & PSD',
      'Nonparametric Spectral Estimation (Periodogram & Welch)'
    ],
    formula: 'S_{XX}(\\omega) = \\int_{-\\infty}^{\\infty} R_{XX}(\\tau) e^{-j\\omega \\tau} \\, d\\tau',
    formulaLabel: 'Wiener–Khinchin Transform Relation',
    keywords: [
      'correlation', 'autocorrelation', 'cross-correlation', 'psd',
      'spectral density', 'periodogram', 'welch', 'wiener-khinchin', 'lag'
    ],
    parameterHighlights: [
      'Maximum Lag (τ_max)',
      'Welch Segment Overlap (%)',
      'Spectral Window (Hamming/Hann)',
      'Resolution Bandwidth (Δf)'
    ]
  },
  {
    id: 'complex-signals',
    moduleNumber: 6,
    index: '06',
    name: 'Euler Identity & Complex Signals',
    shortName: 'Euler & Complex',
    filename: 'Module6_EulerSignals.jsx',
    path: '/complex-signals',
    legacyPaths: ['/module-6', '/module-3'],
    description: "Explore complex numbers, rectangular and polar forms, Euler's identity, rotating phasors, magnitude, and analytic signals.",
    tag: 'Phasors & Analytic Signals',
    topics: [
      "Euler's Geometric Identity & Phasor Rotation",
      'Cartesian (Re/Im) to Polar (r, θ) Coordinate Conversion',
      'Negative Frequencies & Analytic Signal Representation'
    ],
    formula: 'e^{j\\theta} = \\cos(\\theta) + j\\sin(\\theta)',
    formulaLabel: "Euler's Identity & Complex Exponential",
    keywords: [
      'euler', 'complex', 'phasor', 'imaginary', 'polar', 'cartesian',
      'magnitude', 'phase', 'rotation', 'hilbert', 'analytic'
    ],
    parameterHighlights: [
      'Modulus / Magnitude (|z|)',
      'Phase Angle (arg z / θ)',
      'Angular Velocity (ω)',
      'In-Phase & Quadrature (I/Q)'
    ]
  },
  {
    id: 'probability',
    moduleNumber: 7,
    index: '07',
    name: 'Probability & Statistics',
    shortName: 'Probability',
    filename: 'Module7_Probability.jsx',
    path: '/probability',
    legacyPaths: ['/module-7', '/module-5'],
    description: 'Explore fundamental concepts of probability, random variables, and statistical distributions through interactive visualizations.',
    tag: 'Interactive Education',
    topics: [
      'Probability Distributions (Normal, Binomial, Poisson, Exp, Uniform)',
      'Joint, Marginal & Conditional Probability (2D Matrix & Independence)',
      'Bayes\' Theorem & Natural Frequency Population Models'
    ],
    formula: 'P(A \\mid B) = \\frac{P(B \\mid A) \\cdot P(A)}{P(B)}',
    formulaLabel: 'Bayes\' Theorem & Continuous Distributions',
    keywords: [
      'probability', 'distributions', 'joint probability', 'bayes', 'clt',
      'central limit theorem', 'normal', 'binomial', 'poisson', 'exponential', 'uniform'
    ],
    parameterHighlights: [
      'Mean / Expectation (μ)',
      'Standard Deviation (σ)',
      'Confidence Interval (1-α)',
      'Sample Size (N)'
    ]
  }
];

export interface AMSubTopic {
  id: string;
  code: string;
  moduleNumber: string;
  index: string;
  filename: string;
  name: string;
  shortName: string;
  path: string;
  legacyPaths: string[];
  description: string;
  tag: string;
  topics: [string, string, string];
  formula: string;
  formulaLabel: string;
  keywords: string[];
  parameterHighlights: string[];
}

export const AM_MODULES: AMSubTopic[] = [
  {
    id: 'cam',
    code: '01',
    moduleNumber: '2.1',
    index: '01',
    filename: 'Module2_1_CAM.tsx',
    name: 'Conventional Amplitude Modulation (CAM)',
    shortName: 'CAM (DSB-FC)',
    path: '/am/cam',
    legacyPaths: ['/cam', '/am', '/dsb-fc', '/amplitude-modulation'],
    description: 'Double-sideband full-carrier modulation. Explore carrier addition, modulation index μ, overmodulation envelope distortion, carrier power allocation, and envelope detection feasibility.',
    tag: 'Double Sideband Full Carrier',
    topics: [
      'Carrier Wave Superposition: s(t) = Ac[1 + μ m(t)] cos(2π fc t)',
      'Modulation Index Dynamics: Undermodulation (μ < 1) vs Overmodulation (μ > 1)',
      'Power Partition: Pt = Pc(1 + μ²/2) & Maximum Efficiency η_max = 33.3%'
    ],
    formula: 's_{AM}(t) = A_c \\left[1 + \\mu m(t)\\right] \\cos(2\\pi f_c t)',
    formulaLabel: 'Conventional AM Time-Domain Form (DSB-FC)',
    keywords: ['am', 'cam', 'carrier', 'envelope', 'modulation index', 'dsb-fc', 'efficiency', 'spectrum', 'overmodulation'],
    parameterHighlights: [
      'Modulation Index (μ = 0.0 to 1.5)',
      'Carrier Frequency (fc)',
      'Message Frequency (fm)',
      'Carrier Peak Amplitude (Ac)'
    ]
  },
  {
    id: 'dsb-sc',
    code: '02',
    moduleNumber: '2.2',
    index: '02',
    filename: 'Module2_2_DSBSC.tsx',
    name: 'Double Sideband Suppressed Carrier (DSB-SC)',
    shortName: 'DSB-SC',
    path: '/am/dsb-sc',
    legacyPaths: ['/dsb-sc', '/dsbsc', '/suppressed-carrier'],
    description: 'Multiplier-based balanced modulation eliminating the high-power carrier component and synchronous coherent demodulation with local oscillator phase/frequency tracking and low-pass filtering.',
    tag: 'Suppressed Carrier & Coherent Recovery',
    topics: [
      'Balanced Multiplier Formulation: s(t) = Ac m(t) cos(2π fc t)',
      'Phase Reversal Dynamics: 180° Phase Flip at Message Zero Crossings',
      'Coherent Product Demodulation, Quadrature Null (cos θ) & Ideal LPF Recovery'
    ],
    formula: 's_{DSB}(t) = A_c \\cdot m(t) \\cdot \\cos(2\\pi f_c t)',
    formulaLabel: 'DSB-SC Modulated Signal Representation',
    keywords: ['dsb-sc', 'balanced modulator', 'suppressed carrier', 'phase reversal', 'efficiency', 'coherent demodulation', 'quadrature null', 'lpf'],
    parameterHighlights: [
      'Message Frequency (fm) & Amp (Am)',
      'Carrier Frequency (fc) & Amp (Ac)',
      'LO Phase Error (θ) & Offset (Δf)',
      'Low-Pass Filter Cutoff (fcut)'
    ]
  },
  {
    id: 'ssb',
    code: '03',
    moduleNumber: '2.3',
    index: '03',
    filename: 'Module2_3_SSB.tsx',
    name: 'Single Sideband Modulation (SSB-SC)',
    shortName: 'SSB (USB/LSB)',
    path: '/am/ssb',
    legacyPaths: ['/ssb', '/ssb-sc', '/usb', '/lsb'],
    description: 'Spectral efficiency maximization by transmitting only one sideband (USB or LSB). Halves transmission bandwidth to B = W via Hilbert transform 90° phase shifting or sharp filtering.',
    tag: 'Spectral Efficiency (B = W)',
    topics: [
      'Canonical Form: s(t) = (Ac/2)[m(t) cos(2π fc t) ∓ m̂(t) sin(2π fc t)]',
      'Hilbert Transform m̂(t) & 90° Phase Shift Method (Hartley Modulator)',
      'Upper Sideband (USB) vs Lower Sideband (LSB) Spectral Slicing'
    ],
    formula: 's_{SSB}(t) = \\frac{A_c}{2} \\left[m(t)\\cos(2\\pi f_c t) \\mp \\widehat{m}(t)\\sin(2\\pi f_c t)\\right]',
    formulaLabel: 'SSB Time-Domain Analytic Form (Hilbert Transform)',
    keywords: ['ssb', 'usb', 'lsb', 'hilbert transform', 'phase shift', 'hartley', 'weaver', 'bandwidth'],
    parameterHighlights: [
      'Sideband Mode (USB vs LSB)',
      'Carrier Frequency (fc)',
      'Hilbert Phase Shift (90°)',
      'Bandwidth Savings (50%)'
    ]
  },
  {
    id: 'vsb',
    code: '04',
    moduleNumber: '2.4',
    index: '04',
    filename: 'Module2_4_VSB.tsx',
    name: 'Vestigial Sideband Modulation (VSB)',
    shortName: 'VSB',
    path: '/am/vsb',
    legacyPaths: ['/vsb', '/vestigial'],
    description: 'Practical compromise between DSB and SSB for baseband signals with significant low-frequency content (e.g. analog/digital television). Transmits one full sideband and a vestige of the other.',
    tag: 'Television & Video Modulation',
    topics: [
      'Nyquist Vestigial Filter Criterion: |H(f - fc)| + |H(f + fc)| = Constant',
      'Compromise Bandwidth Formulation: B_T = W + f_v (where f_v ≪ W)',
      'Vestigial Distortion Suppression & In-Phase/Quadrature Symmetry'
    ],
    formula: 'H(f - f_c) + H(f + f_c) = 1, \\quad \\text{for } |f| \\le W',
    formulaLabel: 'VSB Nyquist Filter Symmetry Condition',
    keywords: ['vsb', 'vestigial', 'nyquist slope', 'television', 'atsc', 'carrier vestige', 'video transmission'],
    parameterHighlights: [
      'Vestige Width (fv = 0.25W)',
      'Nyquist Slope Roll-off',
      'Total Bandwidth (W + fv)',
      'Quadrature Component Scale'
    ]
  },
  {
    id: 'fm',
    code: '05',
    moduleNumber: '2.5',
    index: '05',
    filename: 'Module2_5_FM.tsx',
    name: 'Frequency Modulation (FM)',
    shortName: 'FM',
    path: '/am/fm',
    legacyPaths: ['/fm', '/frequency-modulation', '/angle-modulation/fm'],
    description: 'Explore Angle Modulation where instantaneous carrier frequency deviates proportional to message amplitude. Experiment with frequency deviation Δf, modulation index β, Carson’s bandwidth rule, and Bessel function sideband distribution.',
    tag: 'Angle & Frequency Modulation',
    topics: [
      'Instantaneous Frequency: fi(t) = fc + kf m(t) & Phase Integral θ(t) = 2π fc t + 2π kf ∫ m(τ) dτ',
      'Modulation Index & Deviation: β = Δf / fm & Carson\'s Rule Bandwidth B_T = 2(Δf + fm)',
      'Spectral Bessel Series: s(t) = Ac ∑ Jn(β) cos[2π(fc + n fm)t] (Narrowband vs Wideband FM)'
    ],
    formula: 's_{FM}(t) = A_c \\cos\\left(2\\pi f_c t + 2\\pi k_f \\int_0^t m(\\tau) \\, d\\tau\\right) = A_c \\cos\\left(2\\pi f_c t + \\beta \\sin(2\\pi f_m t)\\right)',
    formulaLabel: 'Frequency Modulated Signal Formulation (Carson & Bessel Representation)',
    keywords: ['fm', 'frequency modulation', 'carson', 'bessel', 'deviation', 'narrowband', 'wideband', 'carrier', 'spectrum'],
    parameterHighlights: [
      'Modulation Index (β = 0.1 to 10)',
      'Frequency Deviation (Δf)',
      'Modulating Frequency (fm)',
      'Carson Bandwidth (2(Δf + fm))'
    ]
  },
  {
    id: 'am-pm',
    code: '06',
    moduleNumber: '2.6',
    index: '06',
    filename: 'Module2_6_AM_PM.tsx',
    name: 'Phase Modulation and Demodulation',
    shortName: 'PM & Demod',
    path: '/am/pm',
    legacyPaths: ['/pm', '/phase-modulation', '/am-pm', '/angle-modulation/pm', '/am/am-pm'],
    description: 'Interactive signal-processing workbench illustrating instantaneous phase encoding, constant-envelope transmission, PM vs. FM behavior, and real 4-stage frequency-discriminator recovery.',
    tag: 'Phase & Angle Modulation',
    topics: [
      'Phase Modulation Rule: s(t) = Ac cos(2π fc t + kp m(t)) with Phase Sensitivity kp',
      'Relationship between PM and FM: Instantaneous Frequency fi(t) = fc + (kp/2π) dm(t)/dt',
      '4-Stage Frequency Discriminator Demodulation: Differentiation, Envelope Detection, DC Blocking & Integration'
    ],
    formula: 's_{PM}(t) = A_c \\cos\\left(2\\pi f_c t + k_p m(t)\\right), \\quad f_i(t) = f_c + \\frac{k_p}{2\\pi}\\frac{dm(t)}{dt}',
    formulaLabel: 'Phase Modulated (PM) Signal & Instantaneous Frequency',
    keywords: ['pm', 'phase modulation', 'demodulation', 'discriminator', 'phase deviation', 'angle modulation', 'differentiator', 'integrator'],
    parameterHighlights: [
      'Phase Sensitivity (kp)',
      'Carrier Amplitude & Frequency (Ac, fc)',
      'Message Waveform & Slope (m(t), fm)',
      '4-Stage Discriminator Recovery'
    ]
  },
  {
    id: 'audio-comparison',
    code: '07',
    moduleNumber: '2.7',
    index: '07',
    filename: 'Module2_7_AudioComparison.tsx',
    name: 'Audio Demodulation Comparison',
    shortName: 'Audio Compare',
    path: '/am/audio-comparison',
    legacyPaths: ['/audio-comparison', '/am/2.7', '/2.7', '/module-2.7'],
    description: 'Side-by-side real-time DSP audio demodulation A/B comparison across CAM, DSB-SC, SSB, VSB, FM, and PM under shared channel noise, carrier offset, and phase error.',
    tag: '6-Scheme A/B Audio Bench',
    topics: [
      'Live Voice, Tone & File Input Conditioning (Baseband 3.2 kHz LPF)',
      'Shared Channel Impairments: AWGN Noise, Carrier Offset Δf & LO Phase Error Δθ',
      'Coherent vs. Envelope & Angle Discriminator Recovery Across All 6 Schemes'
    ],
    formula: '\\hat{m}_{\\text{DSB}}(t) = m(t)\\cos(2\\pi\\Delta f t + \\Delta\\theta), \\quad \\text{Rank}_{1..6}(\\text{SNR}, \\rho, \\text{NRMSE})',
    formulaLabel: 'Coherent Attenuation & Objective Audio Quality Ranking',
    keywords: ['audio', 'comparison', 'demodulation', 'cam', 'dsb-sc', 'ssb', 'vsb', 'fm', 'pm', 'a/b', 'microphone', 'quality', 'rank'],
    parameterHighlights: [
      'Mic / File / Voice Baseband Input',
      'Shared Channel AWGN, Δf & Δθ',
      '6-Card Horizontal A/B Audio Player',
      'Objective Audio Quality Rank (#1–#6)'
    ]
  }
];

export interface DigitalSubTopic {
  id: string;
  code: string;
  moduleNumber: string;
  index: string;
  filename: string;
  name: string;
  shortName: string;
  chapterRef: string;
  path: string;
  legacyPaths: string[];
  description: string;
  tag: string;
  topics: [string, string, string];
  formula: string;
  formulaLabel: string;
  keywords: string[];
  parameterHighlights: string[];
}

export const DIGITAL_MODULES: DigitalSubTopic[] = [
  {
    id: 'sampling',
    code: '01',
    moduleNumber: '3.1',
    index: '01',
    filename: 'Module3_1_Sampling.tsx',
    name: 'Sampling & Aliasing Lab',
    shortName: 'Sampling & Aliasing',
    chapterRef: 'Chapter 5 · pp. 1–12',
    path: '/digital/sampling',
    legacyPaths: ['/sampling', '/digital', '/digital/3.1', '/3.1', '/module-3.1'],
    description: 'Explore continuous-to-discrete sampling, Nyquist rate thresholds, spectral replication, aliasing distortion, ideal impulse vs. natural/flat-top aperture effects, and anti-aliasing low-pass filtering.',
    tag: 'Sampling Theorem & Aliasing',
    topics: [
      'Nyquist-Shannon Criterion: fs ≥ 2W & Spectral Replica Spacing at k·fs',
      'Sampling Modes: Ideal Impulse Train, Natural Gated & Flat-Top Hold (Sinc Roll-off)',
      'Anti-Aliasing Pre-Filter Protection & Low-Pass Sinc Interpolation Recovery'
    ],
    formula: 'X_s(f) = f_s \\sum_{k=-\\infty}^{\\infty} X(f - k f_s), \\quad f_s \\ge 2W',
    formulaLabel: 'Sampled Signal Spectrum & Nyquist Condition',
    keywords: ['sampling', 'nyquist', 'aliasing', 'flat-top', 'natural sampling', 'impulse train', 'anti-aliasing', 'spectral replicas'],
    parameterHighlights: [
      'Signal Bandwidth / Freq (W / f₀)',
      'Sampling Rate (fs)',
      'Sampling Mode (Ideal / Natural / Flat-Top)',
      'Anti-Aliasing LPF Toggle'
    ]
  },
  {
    id: 'analog-pulse',
    code: '02',
    moduleNumber: '3.2',
    index: '02',
    filename: 'Module3_2_PulseModulation.tsx',
    name: 'Analog Pulse Modulation Lab',
    shortName: 'PAM / PWM / PPM',
    chapterRef: 'Chapter 5 · pp. 13–21',
    path: '/digital/pulse-modulation',
    legacyPaths: ['/pulse-modulation', '/pam', '/pwm', '/ppm', '/digital/3.2', '/3.2', '/module-3.2'],
    description: 'Compare synchronized time-domain analog pulse modulation schemes—Pulse Amplitude (PAM), Pulse Width (PWM), and Pulse Position (PPM)—sharing a common message waveform and sampling clock.',
    tag: 'PAM · PWM · PPM Time-Axis Lab',
    topics: [
      'Pulse Amplitude Modulation (PAM): Sampled Envelope Scaling vs. Flat-Top Aperture',
      'Pulse Width Modulation (PWM): Leading/Trailing Edge Duty-Cycle Encoding',
      'Pulse Position Modulation (PPM): Constant-Energy Time-Shift Encoding & Noise Immunity'
    ],
    formula: 's_{PAM}(t) = \\sum_{n} m(nT_s)\\, p(t - nT_s), \\quad \\tau_n = \\tau_0 + k_w m(nT_s)',
    formulaLabel: 'Synchronized PAM Amplitude & PWM/PPM Timing Laws',
    keywords: ['pam', 'pwm', 'ppm', 'pulse modulation', 'duty cycle', 'pulse position', 'sample clock', 'time-domain'],
    parameterHighlights: [
      'Message Shape & Frequency (fm)',
      'Message Amplitude (Am)',
      'Pulse Repetition Rate (fs)',
      'Modulation Sensitivity / Duty Bias'
    ]
  },
  {
    id: 'quantization-pcm',
    code: '03',
    moduleNumber: '3.3',
    index: '03',
    filename: 'Module3_3_QuantizationPCM.tsx',
    name: 'Quantization & PCM Lab',
    shortName: 'Quantization & PCM',
    chapterRef: 'Chapter 5 · pp. 22–32',
    path: '/digital/pcm',
    legacyPaths: ['/pcm', '/quantization', '/digital/3.3', '/3.3', '/module-3.3'],
    description: 'Analyze uniform vs. companded (μ-law / A-law) mid-rise and mid-tread quantizers, quantization error signals, nq-bit binary PCM codewords, theoretical SQNR, and output serial bit rate.',
    tag: 'Uniform & Companded PCM',
    topics: [
      'Uniform Quantization Staircase: L = 2^{nq} Levels & Step Size Δ = 2V_max / L',
      'Non-Uniform Companding (μ-Law / A-Law) for Low-Amplitude Dynamic Range Gain',
      'Signal-to-Quantization-Noise Ratio (SQNR ≈ 6.02 nq + 1.76 dB) & Bit Rate Rb = nq fs'
    ],
    formula: '\\text{SQNR}_{\\text{dB}} \\approx 6.02\\, n_q + 1.76\\text{ dB}, \\quad R_b = n_q f_s',
    formulaLabel: 'Uniform PCM SQNR & Serial Bit-Rate Law',
    keywords: ['pcm', 'quantization', 'sqnr', 'companding', 'mu-law', 'a-law', 'bit depth', 'codeword', 'step size'],
    parameterHighlights: [
      'Bit Depth (nq = 2 to 8 bits)',
      'Input Dynamic Range (±Vmax)',
      'Quantizer Law (Uniform / μ-Law / A-Law)',
      'Sampling Rate (fs)'
    ]
  },
  {
    id: 'line-coding',
    code: '04',
    moduleNumber: '3.4',
    index: '04',
    filename: 'Module3_4_LineCoding.tsx',
    name: 'Baseband Line Coding & Pulse Shaping Lab',
    shortName: 'Line Coding & Shaping',
    chapterRef: 'Chapter 5 · pp. 33–41',
    path: '/digital/line-coding',
    legacyPaths: ['/line-coding', '/pulse-shaping', '/digital/3.4', '/3.4', '/module-3.4'],
    description: 'Inspect baseband binary encoding formats—Unipolar NRZ, Polar NRZ, Unipolar RZ, Bipolar AMI, and Manchester—alongside rectangular vs. raised-cosine pulse shaping (roll-off α) for ISI control.',
    tag: 'Line Codes & Nyquist Pulse Shaping',
    topics: [
      'Multi-Format Line Coding: DC Component, Clock Recovery Transitions & Bipolar Parity',
      'Nyquist Zero-ISI Criterion & Raised-Cosine Roll-off Factor (α = 0.0 to 1.0)',
      'Excess Bandwidth Trade-off: B_T = R_b(1 + α)/2 vs. Time-Domain Sidelobe Decay'
    ],
    formula: 'H_{RC}(f) \\;\\leftrightarrow\\; p(t) = \\text{sinc}\\!\\left(\\frac{t}{T_b}\\right)\\frac{\\cos(\\pi \\alpha t / T_b)}{1 - (2\\alpha t / T_b)^2}',
    formulaLabel: 'Raised-Cosine Zero-ISI Pulse Shaping Impulse Response',
    keywords: ['line coding', 'nrz', 'rz', 'ami', 'manchester', 'raised cosine', 'roll-off', 'isi', 'pulse shaping'],
    parameterHighlights: [
      'Bit Sequence / PRBS Pattern',
      'Pulse Shape (Rectangular vs. Raised-Cosine)',
      'Roll-Off Factor (α = 0.0 to 1.0)',
      'Bit Rate (Rb)'
    ]
  },
  {
    id: 'iq-constellation',
    code: '05',
    moduleNumber: '3.5',
    index: '05',
    filename: 'Module3_5_IQConstellation.tsx',
    name: 'I/Q Upconversion & Constellation Lab',
    shortName: 'I/Q & Constellation',
    chapterRef: 'Chapter 5 · pp. 42–49',
    path: '/digital/iq-constellation',
    legacyPaths: ['/iq-constellation', '/constellation', '/qam', '/digital/3.5', '/3.5', '/module-3.5'],
    description: 'Visualize quadrature carrier upconversion s(t) = I(t)cos(2πfct) − Q(t)sin(2πfct), baseband vs. passband spectra, AWGN constellation scatter, and M-ary spectral efficiency.',
    tag: 'Quadrature Upconversion & I/Q Plane',
    topics: [
      'Quadrature Carrier Mapping: In-Phase (I) & Quadrature (Q) Orthogonal Basis',
      'Baseband-to-Passband Spectral Translation & Occupied Passband Bandwidth',
      'AWGN Channel Cloud Dispersion (Eb/N0) & Spectral Efficiency η = log₂(M)/(1+α)'
    ],
    formula: 's(t) = I(t)\\cos(2\\pi f_c t) - Q(t)\\sin(2\\pi f_c t), \\quad \\eta = \\frac{\\log_2 M}{1 + \\alpha}',
    formulaLabel: 'Quadrature Passband Upconversion & Spectral Efficiency',
    keywords: ['iq', 'constellation', 'upconversion', 'qpsk', 'qam', 'awgn', 'spectral efficiency', 'symbol rate'],
    parameterHighlights: [
      'Constellation Order (BPSK / QPSK / 16-QAM)',
      'Carrier Frequency (fc) & Symbol Rate (Rs)',
      'AWGN Noise Level (Eb/N0)',
      'Roll-off Factor (α)'
    ]
  },
  {
    id: 'binary-passband',
    code: '06',
    moduleNumber: '3.6',
    index: '06',
    filename: 'Module3_6_BinaryPassband.tsx',
    name: 'Binary Passband Lab (BASK/OOK, BFSK, BPSK)',
    shortName: 'BASK / BFSK / BPSK',
    chapterRef: 'Chapter 5 · pp. 50–58',
    path: '/digital/binary-passband',
    legacyPaths: ['/binary-passband', '/bask', '/bfsk', '/bpsk', '/digital/3.6', '/3.6', '/module-3.6'],
    description: 'Interactive binary passband communication lab comparing BASK/OOK, BFSK, and BPSK across synchronized time-domain waveforms, passband spectra, coherent/threshold AWGN constellation detection, and waterfall BER curves.',
    tag: 'BASK · BFSK · BPSK Lab',
    topics: [
      'Waveform & Spectrum Comparison: Envelope On-Off vs. Dual-Tone Δf vs. 180° Phase Reversal',
      'Coherent / Threshold Detection, Matched-Filter Decision Statistics & AWGN Constellations',
      'Waterfall BER Performance P_b = Q(√(2E_b/N_0)) & 3 dB BPSK Antipodal Energy Advantage'
    ],
    formula: 'P_{b,\\text{BPSK}} = Q\\!\\left(\\sqrt{\\frac{2E_b}{N_0}}\\right), \\quad P_{b,\\text{BFSK}} = P_{b,\\text{OOK}} = Q\\!\\left(\\sqrt{\\frac{E_b}{N_0}}\\right)',
    formulaLabel: 'Coherent Binary Passband Bit-Error-Rate Hierarchy (Equal Average E_b)',
    keywords: ['bask', 'ook', 'bfsk', 'bpsk', 'passband', 'ber', 'eb/n0', 'tone spacing', 'detection', 'constellation'],
    parameterHighlights: [
      'Shared 8–16 Bit Binary Sequence',
      'Carrier Amplitude A, Cycles/Bit & BFSK Δf',
      'AWGN E_b/N_0 & Threshold Detection',
      'Waterfall BER & 10,000-Bit Monte Carlo'
    ]
  },
  {
    id: 'm-ary-passband',
    code: '07',
    moduleNumber: '3.7',
    index: '07',
    filename: 'Module3_7_MaryPassband.tsx',
    name: 'M-ASK, M-FSK & M-PSK Lab',
    shortName: 'M-ASK / M-FSK / M-PSK',
    chapterRef: 'Chapter 5 · pp. 58–64',
    path: '/digital/m-ary-passband',
    legacyPaths: ['/m-ary-passband', '/m-ask', '/m-fsk', '/m-psk', '/digital/3.7', '/3.7', '/module-3.7'],
    description: 'Group m = log₂(M) bits per symbol across multi-level M-ASK, multi-tone orthogonal M-FSK, and unit-circle M-PSK to inspect waveforms, spectral bandwidth, signal-space geometry, and AWGN symbol errors.',
    tag: 'M-ary Passband Modulation',
    topics: [
      'M-ASK: Unipolar Levels {0, A, …, (M−1)A}, ML Thresholds & Average Level Energy E[a_k²]',
      'M-FSK: Orthogonal Tones f_i = f_c + (2i − M + 1)Δf, Spacing 2Δf & Constant-Envelope Bandwidth Growth',
      'M-PSK: Unit-Circle States a_i = e^{j(θ₀ + 2πi/M)}, Minimum Distance d_min = 2 sin(π/M) & Phase Noise Sensitivity'
    ],
    formula: 'a_i = e^{j(\\theta_0 + 2\\pi i / M)}, \\quad d_{\\min} = 2\\sin\\!\\left(\\frac{\\pi}{M}\\right), \\quad \\eta = \\frac{\\log_2 M}{1 + \\alpha}',
    formulaLabel: 'M-PSK Constellation Geometry & Rate-Bandwidth Efficiency',
    keywords: ['m-ask', 'm-fsk', 'm-psk', '8-psk', '4-ask', '4-fsk', 'd_min', 'spectral efficiency', 'symbol rate', 'awgn'],
    parameterHighlights: [
      'Scheme Switcher (M-ASK / M-FSK / M-PSK)',
      'Order M = 2, 4, 8, 16 & Bit Grouping m=log₂M',
      '1D / Tone-Bank / Unit-Circle Signal Space',
      'Live R_b, B, η, E[a_k²], 2Δf & d_min Readouts'
    ]
  },
  {
    id: 'qpsk-qam',
    code: '08',
    moduleNumber: '3.8',
    index: '08',
    filename: 'Module3_8_QpskQam.tsx',
    name: 'QPSK & M-QAM Lab',
    shortName: 'QPSK & M-QAM',
    chapterRef: 'Chapter 5 · pp. 64–69',
    path: '/digital/qpsk-qam',
    legacyPaths: ['/qpsk-qam', '/qpsk', '/m-qam', '/16-qam', '/64-qam', '/digital/3.8', '/3.8', '/module-3.8'],
    description: 'Interactive quadrature baseband I(t)/Q(t) synthesis, passband upconversion s(t), Gray-coded square QAM constellations (QPSK, 16-QAM, 64-QAM) normalized to E_s = 1, and equal-energy SNR vs. linearity trade-offs.',
    tag: 'Quadrature & Square QAM Lab',
    topics: [
      'Quadrature Upconversion: s(t) = I(t)cos(2πf_c t) − Q(t)sin(2πf_c t) & Same Occupied Bandwidth B = (1+α)R_s',
      'Normalized Square Constellations: QPSK (±1±j)/√2 & 16-QAM {±1,±3}/√10 Keeping E[|a_k|²] = 1',
      'Equal-E_s Distance Scaling d_min = √(6E_s/(M−1)), Gray Mapping Gain & Amplifier PAPR Sensitivity'
    ],
    formula: 'd_{\\min} = \\sqrt{\\frac{6E_s}{M - 1}}, \\quad I_k, Q_k \\in \\frac{\\{\\pm 1, \\pm 3\\}}{\\sqrt{10}}, \\quad \\eta = \\frac{\\log_2 M}{1 + \\alpha}',
    formulaLabel: 'Normalized Square M-QAM Minimum Distance & Quadrature Efficiency',
    keywords: ['qpsk', 'qam', '16-qam', '64-qam', 'gray code', 'constellation', 'd_min', 'papr', 'quadrature', 'equal-es'],
    parameterHighlights: [
      'QPSK, 16-QAM & 64-QAM Switcher',
      'Gray Coding & Equal-E_s QPSK Overlay',
      'Synchronized I(t), Q(t) & Passband s(t)',
      'Interactive Hover Constellation & Decision Grid'
    ]
  }
];

export function findModuleByPathOrId(pathOrId: string): SignalModule | undefined {
  const clean = pathOrId.trim().replace(/\/+$/, '') || '/';
  return MODULES.find(
    (m) =>
      m.id === clean ||
      m.path === clean ||
      m.filename === clean ||
      m.legacyPaths.includes(clean)
  );
}

export function findAMModuleByPathOrId(pathOrId: string): AMSubTopic | undefined {
  const clean = pathOrId.trim().replace(/\/+$/, '') || '/';
  return AM_MODULES.find(
    (m) =>
      m.id === clean ||
      m.code.toLowerCase() === clean.toLowerCase() ||
      m.path === clean ||
      m.legacyPaths.includes(clean)
  );
}

export function findDigitalModuleByPathOrId(pathOrId: string): DigitalSubTopic | undefined {
  const clean = pathOrId.trim().replace(/\/+$/, '') || '/';
  return DIGITAL_MODULES.find(
    (m) =>
      m.id === clean ||
      m.moduleNumber === clean ||
      m.code.toLowerCase() === clean.toLowerCase() ||
      m.path === clean ||
      m.legacyPaths.includes(clean)
  );
}

export type AnyLabModule =
  | { type: 'signals'; module: SignalModule }
  | { type: 'am'; module: AMSubTopic }
  | { type: 'digital'; module: DigitalSubTopic };

export function findAnyModuleByPathOrId(pathOrId: string): AnyLabModule | undefined {
  const sig = findModuleByPathOrId(pathOrId);
  if (sig) return { type: 'signals', module: sig };
  const am = findAMModuleByPathOrId(pathOrId);
  if (am) return { type: 'am', module: am };
  const dig = findDigitalModuleByPathOrId(pathOrId);
  if (dig) return { type: 'digital', module: dig };
  return undefined;
}

