/**
 * Distinct, high-contrast dual-theme color palettes for constellation symbols
 * in Modules 3.7 (M-ASK, M-FSK, M-PSK) and 3.8 (QPSK, 16-QAM, 64-QAM).
 */

const LIGHT_SYMBOL_PALETTE_16 = [
  '#C85A32', // 0: Terracotta
  '#2563EB', // 1: Royal Blue
  '#059669', // 2: Emerald
  '#9333EA', // 3: Purple
  '#D97706', // 4: Amber
  '#0891B2', // 5: Cyan
  '#DB2777', // 6: Magenta/Pink
  '#4F46E5', // 7: Indigo
  '#65A30D', // 8: Lime
  '#DC2626', // 9: Crimson
  '#0D9488', // 10: Teal
  '#B45309', // 11: Ochre
  '#7C3AED', // 12: Violet
  '#0284C7', // 13: Sky Blue
  '#BE185D', // 14: Rose
  '#3F6212', // 15: Olive
];

const DARK_SYMBOL_PALETTE_16 = [
  '#F28B66', // 0: Warm Coral
  '#60A5FA', // 1: Sky Blue
  '#34D399', // 2: Mint Emerald
  '#C084FC', // 3: Lavender Purple
  '#FBBF24', // 4: Bright Amber
  '#22D3EE', // 5: Cyan
  '#F472B6', // 6: Pink
  '#818CF8', // 7: Soft Indigo
  '#A3E635', // 8: Bright Lime
  '#FB7185', // 9: Coral Rose
  '#2DD4BF', // 10: Bright Teal
  '#F59E0B', // 11: Gold
  '#A78BFA', // 12: Violet
  '#38BDF8', // 13: Azure
  '#E879F9', // 14: Fuchsia
  '#84CC16', // 15: Chartreuse
];

// Curated subset order so M=2, 4, 8 all pick maximally separated colors
const INDEX_ORDER_2 = [0, 1];
const INDEX_ORDER_4 = [0, 1, 2, 3];
const INDEX_ORDER_8 = [0, 2, 5, 1, 3, 6, 9, 4];

/**
 * Returns a distinct, theme-aware color for a 1D or cyclic M-ary symbol index.
 */
export function getMarySymbolColor(index: number, orderM: number, isDark: boolean): string {
  const palette = isDark ? DARK_SYMBOL_PALETTE_16 : LIGHT_SYMBOL_PALETTE_16;
  const safeIdx = ((index % orderM) + orderM) % orderM;
  if (orderM === 2) return palette[INDEX_ORDER_2[safeIdx]];
  if (orderM === 4) return palette[INDEX_ORDER_4[safeIdx]];
  if (orderM === 8) return palette[INDEX_ORDER_8[safeIdx]];
  return palette[safeIdx % palette.length];
}

/**
 * Returns a distinct, theme-aware color for a square QAM constellation point.
 * - QPSK (4): 4 bold quadrant colors
 * - 16-QAM (16): 16 maximally separated colors
 * - 64-QAM (64): Quadrant-organized hues with smooth lightness/saturation variation
 */
export function getQamSymbolColor(
  index: number,
  row: number,
  col: number,
  orderM: number,
  gridSide: number,
  isDark: boolean
): string {
  const palette = isDark ? DARK_SYMBOL_PALETTE_16 : LIGHT_SYMBOL_PALETTE_16;
  if (orderM === 4) {
    // 4 unmistakable quadrant colors
    return palette[index % 4];
  }
  if (orderM === 16) {
    // Permute rows/cols so immediate neighbors stay sharply contrasting
    const remap = (row * 5 + col * 3 + (row >= 2 ? 2 : 0)) % 16;
    return palette[remap];
  }
  // 64-QAM: golden-angle angular hue across grid + subtle radial lightness ring
  const nx = col - (gridSide - 1) / 2;
  const ny = (gridSide - 1) / 2 - row;
  const angleDeg = ((Math.atan2(ny, nx) * 180) / Math.PI + 360) % 360;
  const radius = Math.hypot(nx, ny) / Math.hypot((gridSide - 1) / 2, (gridSide - 1) / 2);
  const lightness = isDark
    ? 52 + Math.round(radius * 22)
    : 34 + Math.round(radius * 18);
  const saturation = isDark ? 82 : 76;
  // Slight offset by row+col index so close neighbors remain distinguishable
  const hue = Math.round((angleDeg + ((row + col) % 2) * 14) % 360);
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

/**
 * Returns a CSS rgba string with the given alpha for a hex or hsl color string.
 */
export function colorWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (color.startsWith('hsl(')) {
    return color.replace('hsl(', 'hsla(').replace(')', `, ${a})`);
  }
  return color;
}

/**
 * Preset colors for comparison curves on the Eb/N0 plot (by order index).
 */
export function getCurveColor(orderKey: string | number, isDark: boolean): string {
  switch (String(orderKey)) {
    case '2':
    case '4':
    case 'QPSK':
      return isDark ? '#60A5FA' : '#2563EB';
    case '8':
    case '16':
    case '16-QAM':
      return isDark ? '#F28B66' : '#C85A32';
    case '64':
    case '64-QAM':
      return isDark ? '#C084FC' : '#7C3AED';
    case 'binary':
      return isDark ? '#FBBF24' : '#D97706';
    case 'gray':
      return isDark ? '#34D399' : '#059669';
    default:
      return isDark ? '#34D399' : '#059669';
  }
}

export const REALIZATION_PRESETS = [500, 2000, 10000, 50000] as const;

export function formatCountCompact(n: number): string {
  if (n >= 1000) {
    const k = n / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(n);
}
