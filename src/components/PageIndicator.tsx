import React from 'react'
import { motion } from 'framer-motion'

interface PageIndicatorProps {
  total: number
  current: number
  onChange: (index: number) => void
  labels?: string[]
}

export function PageIndicator({ total, current, onChange, labels }: PageIndicatorProps) {
  const tabLabels = labels || ['捡漏', '计划']

  return (
    <div className="px-4 py-3">
      <div className="relative flex bg-surface-hover rounded-xl p-1 shadow-inner">
        {/* Tabs */}
        {tabLabels.map((label, idx) => (
          <button
            key={idx}
            onClick={() => onChange(idx)}
            className={`flex-1 relative z-10 py-2 text-sm font-semibold transition-colors duration-200 rounded-lg ${
              idx === current ? 'text-brand-primary' : 'text-text-secondary'
            }`}
          >
            {label}
          </button>
        ))}

        {/* Sliding Background Pill - Moved after tabs to ensure correct stacking if needed, but z-index handles it */}
        <motion.div
          className="absolute top-1 bottom-1 bg-white rounded-lg shadow-sm pointer-events-none"
          initial={false}
          animate={{
            x: `calc(${current * 100}% / ${total} + 4px)`, // Account for p-1 (4px) padding
            width: `calc(100% / ${total} - 8px)`, // Account for p-1 (4px) padding on both sides
          }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        />
      </div>
    </div>
  )
}
