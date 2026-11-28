import type { LudoColor } from './types.ts';

export const LUDO_COLOR_ORDER: LudoColor[] = ['red', 'green', 'yellow', 'blue'];

export interface LudoColorTheme {
  id: LudoColor;
  label: string;
  hex: string;
  darkHex: string;
  lightHex: string;
  ringClass: string;
  bgClass: string;
  textClass: string;
}

export const LUDO_COLORS: Record<LudoColor, LudoColorTheme> = {
  red: {
    id: 'red',
    label: 'Ruby Red',
    hex: '#dc2626',
    darkHex: '#991b1b',
    lightHex: '#fecaca',
    ringClass: 'ring-red-500',
    bgClass: 'bg-red-600',
    textClass: 'text-red-400',
  },
  green: {
    id: 'green',
    label: 'Emerald Green',
    hex: '#16a34a',
    darkHex: '#166534',
    lightHex: '#bbf7d0',
    ringClass: 'ring-emerald-500',
    bgClass: 'bg-emerald-600',
    textClass: 'text-emerald-400',
  },
  yellow: {
    id: 'yellow',
    label: 'Saffron Gold',
    hex: '#d97706',
    darkHex: '#92400e',
    lightHex: '#fde68a',
    ringClass: 'ring-amber-500',
    bgClass: 'bg-amber-500',
    textClass: 'text-amber-400',
  },
  blue: {
    id: 'blue',
    label: 'Royal Blue',
    hex: '#2563eb',
    darkHex: '#1e40af',
    lightHex: '#bfdbfe',
    ringClass: 'ring-blue-500',
    bgClass: 'bg-blue-600',
    textClass: 'text-blue-400',
  },
};

/**
 * Standard 15x15 Ludo board grid coordinates [col (0..14), row (0..14)].
 * Clockwise 52-cell outer loop starting at Red's start square (col 1, row 6):
 * - Top-left 6x6 (0..5, 0..5): Red Yard
 * - Top-right 6x6 (9..14, 0..5): Green Yard
 * - Bottom-right 6x6 (9..14, 9..14): Yellow Yard
 * - Bottom-left 6x6 (0..5, 9..14): Blue Yard
 * - Center 3x3 (6..8, 6..8): Home Finish Triangles
 */
export const TRACK_COORDS: ReadonlyArray<[number, number]> = [
  // 0..4: Red start arm moving right on row 6
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
  // 5..10: Up column 6
  [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
  // 11: Top center bridge
  [7, 0],
  // 12..17: Down column 8 (13 is Green start [8, 1])
  [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
  // 18..23: Right along row 6
  [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
  // 24: Right center bridge
  [14, 7],
  // 25..30: Left along row 8 (26 is Yellow start [13, 8])
  [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
  // 31..36: Down column 8
  [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
  // 37: Bottom center bridge
  [7, 14],
  // 38..43: Up column 6 (39 is Blue start [6, 13])
  [6, 14], [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
  // 44..49: Left along row 8
  [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  // 50: Left center bridge
  [0, 7],
  // 51: Back to Red entry column
  [0, 6],
];

export const START_TRACK_INDEX: Record<LudoColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

// Standard 8 safe squares on the 52-cell track (4 start squares + 4 star squares)
export const SAFE_TRACK_INDICES = new Set<number>([
  0,  // Red Start [1,6]
  8,  // Star [6,2]
  13, // Green Start [8,1]
  21, // Star [12,6]
  26, // Yellow Start [13,8]
  34, // Star [8,12]
  39, // Blue Start [6,13]
  47, // Star [2,8]
]);

export const STAR_ONLY_INDICES = new Set<number>([8, 21, 34, 47]);

// 5-cell colored home stretch columns (step 51..55)
export const HOME_STRETCH_COORDS: Record<LudoColor, ReadonlyArray<[number, number]>> = {
  red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};

// Home yard token slots (in 15x15 grid coordinates, centered neatly in each 6x6 yard)
export const YARD_TOKEN_COORDS: Record<LudoColor, ReadonlyArray<[number, number]>> = {
  red: [[1.75, 1.75], [3.25, 1.75], [1.75, 3.25], [3.25, 3.25]],
  green: [[10.75, 1.75], [12.25, 1.75], [10.75, 3.25], [12.25, 3.25]],
  yellow: [[10.75, 10.75], [12.25, 10.75], [10.75, 12.25], [12.25, 12.25]],
  blue: [[1.75, 10.75], [3.25, 10.75], [1.75, 12.25], [3.25, 12.25]],
};

// Finished center goal positions inside 3x3 center (6..8, 6..8)
export const GOAL_COORDS: Record<LudoColor, [number, number]> = {
  red: [6.2, 7.0],
  green: [7.0, 6.2],
  yellow: [7.8, 7.0],
  blue: [7.0, 7.8],
};

/**
 * Converts a player's token step (-1..56) to global outer track index (0..51) if on outer track, or null.
 */
export function getGlobalTrackIndex(color: LudoColor, step: number): number | null {
  if (step < 0 || step > 50) return null;
  return (START_TRACK_INDEX[color] + step) % 52;
}

/**
 * Returns exact [col, row] grid position (0..14) for rendering any token on the 15x15 board.
 */
export function getTokenBoardCoord(
  color: LudoColor,
  step: number,
  tokenIndex: number,
): [number, number] {
  if (step < 0) {
    return YARD_TOKEN_COORDS[color][tokenIndex] ?? YARD_TOKEN_COORDS[color][0];
  }
  if (step <= 50) {
    const globalIdx = getGlobalTrackIndex(color, step)!;
    return TRACK_COORDS[globalIdx];
  }
  if (step <= 55) {
    return HOME_STRETCH_COORDS[color][step - 51];
  }
  return GOAL_COORDS[color];
}
