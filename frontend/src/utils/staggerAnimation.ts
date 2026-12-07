import type { CSSProperties } from 'react'

export const STAGGER_DURATION_MS = 350
export const STAGGER_STEP_MS = 60
export const STAGGER_OFFSET_PX = 12
export const STAGGER_MAX_INDEX = 8

/**
 * Menghasilkan CSS custom property `--stagger-index` dengan batas cap aman
 * agar kartu muncul berurutan secara ringan (compositor-only, tanpa layout reflow).
 */
export function getStaggerStyle(
  index: number,
  maxCap: number = STAGGER_MAX_INDEX,
): CSSProperties {
  const safeIndex = Math.min(Math.max(0, Math.floor(Number.isFinite(index) ? index : 0)), maxCap)
  return { '--stagger-index': safeIndex } as CSSProperties
}

export function getStaggerProps(
  index: number,
  baseClassName = '',
  maxCap: number = STAGGER_MAX_INDEX,
): { className: string; style: CSSProperties } {
  return {
    className: baseClassName ? `${baseClassName} anim-stagger-card` : 'anim-stagger-card',
    style: getStaggerStyle(index, maxCap),
  }
}
