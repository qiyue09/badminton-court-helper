import React, { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigate, useLocation } from 'react-router-dom'
import { PageIndicator } from './PageIndicator'

interface Page {
  path: string
  component: React.ComponentType
  title: string
}

interface SwipeNavigatorProps {
  pages: Page[]
}

export function SwipeNavigator({ pages }: SwipeNavigatorProps) {
  const navigate = useNavigate()
  const location = useLocation()
  
  // Find current page index
  const currentPageIndex = pages.findIndex(page => page.path === location.pathname)
  const [dragOffset, setDragOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [swipeDirection, setSwipeDirection] = useState<'left' | 'right' | null>(null)

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && currentPageIndex > 0) {
        e.preventDefault()
        navigate(pages[currentPageIndex - 1].path)
      } else if (e.key === 'ArrowRight' && currentPageIndex < pages.length - 1) {
        e.preventDefault()
        navigate(pages[currentPageIndex + 1].path)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [currentPageIndex, pages, navigate])

  const handlePageChange = useCallback((index: number) => {
    const direction = index > currentPageIndex ? 'left' : 'right'
    setSwipeDirection(direction)
    navigate(pages[index].path)
  }, [pages, navigate, currentPageIndex])

  const handleDragEnd = useCallback((offsetX: number, offsetY: number) => {
    const threshold = 120 // Increased from 80 to reduce accidental triggers
    const maxVerticalOffset = 30 // Ignore swipes that have too much vertical movement
    
    if (Math.abs(offsetY) > maxVerticalOffset) return

    if (offsetX > threshold && currentPageIndex > 0) {
      // Swipe right → go to previous page
      setSwipeDirection('right')
      navigate(pages[currentPageIndex - 1].path)
    } else if (offsetX < -threshold && currentPageIndex < pages.length - 1) {
      // Swipe left → go to next page
      setSwipeDirection('left')
      navigate(pages[currentPageIndex + 1].path)
    }
    
    setDragOffset(0)
    setIsDragging(false)
  }, [currentPageIndex, pages, navigate])

  const CurrentPageComponent = pages[currentPageIndex]?.component

  // Calculate animation direction
  const getAnimationX = (direction: 'left' | 'right' | null, isExit: boolean) => {
    if (!direction) return isExit ? -50 : 50
    const multiplier = direction === 'left' ? 1 : -1
    return isExit ? 50 * multiplier : -50 * multiplier
  }

  return (
    <div className="flex flex-col h-full">
      {/* Page Indicator */}
      <div className="bg-white/80 backdrop-blur-md border-b border-gray-100 shrink-0 z-50">
        <PageIndicator
          total={pages.length}
          current={currentPageIndex}
          onChange={handlePageChange}
          labels={pages.map(p => p.title)}
        />
      </div>

      {/* Swipeable Content Area */}
      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence mode="wait" custom={swipeDirection}>
          <motion.div
            key={location.pathname}
            initial={{ 
              opacity: 0, 
              x: swipeDirection === 'left' ? 300 : swipeDirection === 'right' ? -300 : 300 
            }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ 
              opacity: 0, 
              x: swipeDirection === 'left' ? -300 : swipeDirection === 'right' ? 300 : -300 
            }}
            transition={{ 
              type: 'spring', 
              stiffness: 300, 
              damping: 30
            }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.3}
            onDragStart={() => setIsDragging(true)}
            onDrag={(e, info) => setDragOffset(info.offset.x)}
            onDragEnd={(e, info) => handleDragEnd(info.offset.x, info.offset.y)}
            className="h-full overflow-y-auto no-scrollbar"
            style={{ touchAction: 'pan-y' }}
          >
            {CurrentPageComponent && <CurrentPageComponent />}
          </motion.div>
        </AnimatePresence>

        {/* Edge hint shadows (optional visual feedback) */}
        {!isDragging && (
          <>
            {currentPageIndex > 0 && (
              <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-black/5 to-transparent pointer-events-none z-10" />
            )}
            {currentPageIndex < pages.length - 1 && (
              <div className="absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-black/5 to-transparent pointer-events-none z-10" />
            )}
          </>
        )}
      </div>
    </div>
  )
}
