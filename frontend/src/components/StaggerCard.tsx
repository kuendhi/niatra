import type { CSSProperties, ReactNode } from 'react'
import { getStaggerStyle, STAGGER_MAX_INDEX } from '../utils/staggerAnimation'

interface StaggerCardProps {
  index?: number
  maxCap?: number
  as?: 'div' | 'section' | 'article'
  className?: string
  style?: CSSProperties
  children: ReactNode
}

/**
 * Pembungkus kartu opsional untuk efek muncul bertahap (fade + geser 12px GPU-only)
 * yang tampil sekali saat mount dan menghormati `prefers-reduced-motion`.
 */
export function StaggerCard({
  index = 0,
  maxCap = STAGGER_MAX_INDEX,
  as = 'div',
  className = '',
  style,
  children,
}: StaggerCardProps) {
  const Tag = as
  const mergedClass = className ? `anim-stagger-card ${className}` : 'anim-stagger-card'
  const mergedStyle: CSSProperties = {
    ...getStaggerStyle(index, maxCap),
    ...style,
  }

  return (
    <Tag className={mergedClass} style={mergedStyle}>
      {children}
    </Tag>
  )
}
