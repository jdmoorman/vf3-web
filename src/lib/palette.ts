// Colorblind-safe correspondence palette (Okabe-Ito / Tol inspired) for pattern node IDs 0..k-1
export const PATTERN_PALETTE = [
  '#2563EB', // 0: Cobalt
  '#EA580C', // 1: Vermilion
  '#059669', // 2: Emerald
  '#E11D48', // 3: Rose
  '#0891B2', // 4: Cyan
  '#D97706', // 5: Amber
  '#4F46E5', // 6: Indigo
  '#65A30D', // 7: Olive
  '#0284C7', // 8: Sky
  '#C2410C', // 9: Rust
] as const

// Subtle tint backgrounds for correspondence badges/pills
export const PATTERN_TINTS = [
  '#EFF6FF',
  '#FFF7ED',
  '#ECFDF5',
  '#FFF1F2',
  '#ECFEFF',
  '#FFFBEB',
  '#EEF2FF',
  '#F7FEE7',
  '#F0F9FF',
  '#FFF7ED',
] as const

export const NODE_SHAPES = ['circle', 'square', 'diamond', 'triangle'] as const
export type NodeShapeName = (typeof NODE_SHAPES)[number]

export function patternColor(patternNodeId: number): string {
  return PATTERN_PALETTE[((patternNodeId % PATTERN_PALETTE.length) + PATTERN_PALETTE.length) % PATTERN_PALETTE.length]
}

export function patternTint(patternNodeId: number): string {
  return PATTERN_TINTS[((patternNodeId % PATTERN_TINTS.length) + PATTERN_TINTS.length) % PATTERN_TINTS.length]
}

export function shapeForNodeLabel(label: number): NodeShapeName {
  return NODE_SHAPES[((label % NODE_SHAPES.length) + NODE_SHAPES.length) % NODE_SHAPES.length]
}

// Neutral target node colors by label class when no match is dimming them
export const NEUTRAL_LABEL_COLORS = [
  '#475569', // slate-600
  '#334155', // slate-700
  '#64748B', // slate-500
  '#1E293B', // slate-800
] as const

export function neutralLabelColor(label: number): string {
  return NEUTRAL_LABEL_COLORS[((label % NEUTRAL_LABEL_COLORS.length) + NEUTRAL_LABEL_COLORS.length) % NEUTRAL_LABEL_COLORS.length]
}

// Subtle edge label tints for readability on white canvas
export const EDGE_LABEL_COLORS: Record<number, string> = {
  0: '#64748B',
  1: '#3B82F6',
  2: '#F97316',
  3: '#10B981',
  4: '#EF4444',
}

export function edgeBaseColor(label: number, useEdgeLabels: boolean): string {
  if (!useEdgeLabels) return '#94A3B8'
  return EDGE_LABEL_COLORS[label] ?? '#64748B'
}
