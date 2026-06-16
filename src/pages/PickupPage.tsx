import React, { useState, useEffect } from 'react'
import { Plus, RefreshCw, MoreHorizontal, X, Clock, MapPin, CalendarDays, AlertCircle, ChevronDown, CheckCircle2, Timer, Zap, Search } from 'lucide-react'
import { useStore, Court, MonitorTask } from '../lib/store'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'

// Format ISO date to Chinese display: "2026-04-16" -> "4月16日 周三"
function formatISODate(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00')
  if (isNaN(d.getTime())) return isoDate
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekDays[d.getDay()]}`
}

// Get ISO date for a dateItems index
function getISODateAtIndex(index: number, items: string[]): string {
  const match = items[index]?.match(/(\d+)月(\d+)日/)
  if (!match) return ''
  const [, month, day] = match
  const year = new Date().getFullYear()
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

// Date data: Today + 4 days
const dateItems = Array.from({ length: 5 }, (_, i) => {
  const date = new Date()
  date.setDate(date.getDate() + i)
  const month = date.getMonth() + 1
  const day = date.getDate()
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const weekDay = weekDays[date.getDay()]
  return `${month}月${day}日 ${weekDay}`
})

// Time data: 00:00 to 23:30 every 30 mins
const timeItems = Array.from({ length: 48 }, (_, i) => {
  const hour = Math.floor(i / 2).toString().padStart(2, '0')
  const minute = (i % 2 === 0 ? '00' : '30')
  return `${hour}:${minute}`
})

export function WheelPicker({ 
  items, 
  selectedIndex, 
  onChange,
  label,
  centered 
}: { 
  items: string[]; 
  selectedIndex: number; 
  onChange: (index: number) => void;
  label?: string;
  centered?: boolean;
}) {
  const [showPicker, setShowPicker] = useState(false)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const [localIndex, setLocalIndex] = useState(selectedIndex)
  const scrollTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const ITEM_HEIGHT = 40 // px, matches h-10

  // Sync local index when picker opens
  useEffect(() => {
    if (showPicker) {
      setLocalIndex(selectedIndex)
      // Scroll to selected item after animation
      setTimeout(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollTop = selectedIndex * ITEM_HEIGHT
        }
      }, 300)
    }
  }, [showPicker, selectedIndex])

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop
    const newIndex = Math.round(scrollTop / ITEM_HEIGHT)
    if (newIndex !== localIndex && newIndex >= 0 && newIndex < items.length) {
      setLocalIndex(newIndex)
    }

    // Debounce: wait 150ms after scroll stops, then snap
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current)
    }
    scrollTimerRef.current = setTimeout(() => {
      if (!scrollRef.current) return
      const currentScroll = scrollRef.current.scrollTop
      const finalIndex = Math.round(currentScroll / ITEM_HEIGHT)
      const clampedIndex = Math.max(0, Math.min(items.length - 1, finalIndex))
      setLocalIndex(clampedIndex)
      // Snap to exact position
      scrollRef.current.scrollTo({
        top: clampedIndex * ITEM_HEIGHT,
        behavior: 'smooth',
      })
    }, 150)
  }

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current)
      }
    }
  }, [])

  const handleConfirm = () => {
    onChange(localIndex)
    setShowPicker(false)
  }

  return (
    <div className="flex flex-col items-center flex-1">
      {label && <span className="text-[10px] text-gray-400 mb-1">{label}</span>}
      <button
        onClick={() => setShowPicker(true)}
        className={`w-full py-3 px-4 bg-surface-hover rounded-xl border border-surface-border text-sm font-medium text-text-primary flex items-center active:scale-[0.98] transition-all duration-150 ${
          centered ? 'justify-center' : 'justify-between'
        }`}
      >
        <span>{items[selectedIndex]}</span>
        {!centered && <ChevronDown size={16} className="text-text-tertiary" />}
      </button>
      
      {showPicker && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowPicker(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
          />
          <motion.div 
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="relative bg-white w-full rounded-t-2xl max-w-md pb-6 shadow-drawer"
          >
            <div className="flex justify-center pt-2 pb-1">
              <div className="w-8 h-1 bg-gray-200 rounded-full" />
            </div>
            <div className="flex justify-between items-center px-5 pt-2 pb-3 border-b border-surface-border">
              <button onClick={() => setShowPicker(false)} className="text-sm text-text-secondary">取消</button>
              <span className="text-sm font-semibold text-text-primary">{label || (centered ? '选择日期' : '选择时间')}</span>
              <button onClick={handleConfirm} className="text-sm font-semibold text-brand-primary">确定</button>
            </div>
            
            {/* Scrollable picker wheel */}
            <div className="h-[260px] overflow-hidden relative">
              {/* Center highlight bar - moved behind text */}
              <div className="absolute top-[110px] left-4 right-4 h-10 bg-brand-primary-light/30 rounded-lg border border-brand-primary/10 pointer-events-none z-0" />
              
              {/* Gradient masks */}
              <div className="absolute top-0 left-0 right-0 h-[90px] bg-gradient-to-b from-white via-white/80 to-transparent pointer-events-none z-20" />
              <div className="absolute bottom-0 left-0 right-0 h-[90px] bg-gradient-to-t from-white via-white/80 to-transparent pointer-events-none z-20" />
              
              {/* Scrollable list */}
              <div
                ref={scrollRef}
                className="w-full h-full overflow-y-auto no-scrollbar snap-y snap-mandatory"
                style={{
                  scrollSnapType: 'y mandatory',
                  WebkitOverflowScrolling: 'touch',
                }}
                onScroll={handleScroll}
              >
                {/* Top spacer */}
                <div className="h-[110px]" />
                
                {items.map((item, index) => (
                  <div
                    key={index}
                    onClick={() => {
                      setLocalIndex(index)
                      if (scrollRef.current) {
                        scrollRef.current.scrollTo({
                          top: index * ITEM_HEIGHT,
                          behavior: 'smooth',
                        })
                      }
                    }}
                    className="h-10 flex items-center justify-center cursor-pointer snap-start transition-all mx-4 relative z-10"
                    style={{
                      scrollSnapAlign: 'center',
                    }}
                  >
                    <span
                      className={`transition-all duration-200 ${
                        index === localIndex
                          ? 'text-brand-primary font-bold text-base scale-110'
                          : 'text-text-secondary text-sm opacity-60'
                      }`}
                    >
                      {item}
                    </span>
                  </div>
                ))}
                
                {/* Bottom spacer */}
                <div className="h-[110px]" />
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  )
}

// 状态标签组件
function StatusBadge({ status }: { status: string }) {
  const config = {
    monitoring: { bg: 'bg-brand-primary-light', text: 'text-brand-primary', dot: 'bg-brand-primary', label: '监听中' },
    success: { bg: 'bg-blue-50', text: 'text-blue-600', dot: 'bg-blue-500', label: '已抢到' },
    expired: { bg: 'bg-gray-100', text: 'text-text-tertiary', dot: 'bg-gray-400', label: '已截止' },
  }
  const c = config[status as keyof typeof config] || config.expired
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${c.bg} ${c.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
      {c.label}
    </span>
  )
}

// 空状态组件
function EmptyState({ icon: Icon, title, description }: { icon: any; title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-6">
      <div className="w-14 h-14 rounded-2xl bg-brand-primary-bg flex items-center justify-center mb-4">
        <Icon size={28} className="text-brand-primary" />
      </div>
      <p className="text-base font-semibold text-text-primary mb-1">{title}</p>
      {description && <p className="text-sm text-text-tertiary">{description}</p>}
    </div>
  )
}

export default function PickupPage() {
  const { availableCourts, monitorTasks, bookCourt, removeMonitorTask, addMonitorTask, fetchTasks, fetchCourts, loadCourtPool, initWebSocket } = useStore()
  const [bookingCourt, setBookingCourt] = useState<Court | null>(null)
  const [showDrawer, setShowDrawer] = useState(false)
  const [targetDateIndex, setTargetDateIndex] = useState(0)
  const [startTimeIndex, setStartTimeIndex] = useState(36)
  const [endTimeIndex, setEndTimeIndex] = useState(40)
  const [duration, setDuration] = useState(2)
  const [location, setLocation] = useState('不限')
  const [selectedCourts, setSelectedCourts] = useState<number[]>([1, 2, 3, 4, 5, 6, 7, 8])
  const [flexible, setFlexible] = useState(true)
  const [autoPay, setAutoPay] = useState(false)
  const [deadlineTimeIndex, setDeadlineTimeIndex] = useState(34)
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null)
  const [showMenuTaskId, setShowMenuTaskId] = useState<number | null>(null)
  const [dynamicDateItems, setDynamicDateItems] = useState<string[]>(dateItems)

  // Quick monitor form state
  const [quickStartTimeIdx, setQuickStartTimeIdx] = useState(36)
  const [quickEndTimeIdx, setQuickEndTimeIdx] = useState(40)
  const [quickDuration, setQuickDuration] = useState(2)
  const [quickLocation, setQuickLocation] = useState('不限')
  const [quickFlexible, setQuickFlexible] = useState(true)
  const [quickAutoPay, setQuickAutoPay] = useState(false)
  const [quickDeadlineIdx, setQuickDeadlineIdx] = useState(34)

  const isEditing = editingTaskId !== null

  // Load data on mount + init WebSocket
  useEffect(() => {
    loadCourtPool()
    fetchTasks()
    initWebSocket()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleBook = async () => {
    if (bookingCourt) {
      try {
        await bookCourt(bookingCourt)
        toast.success('预约成功', { description: `${bookingCourt.time} ${bookingCourt.location}` })
      } catch (e: any) {
        toast.error('预约失败', { description: e.message || '请稍后重试' })
      }
      setBookingCourt(null)
    }
  }

  const handleCreateTask = async () => {
    const isoDate = getISODateAtIndex(targetDateIndex, dynamicDateItems)
    if (!isoDate) {
      toast.error('请选择有效的日期')
      return
    }

    const payload = {
      target_date: isoDate,
      time_range_start: timeItems[startTimeIndex],
      time_range_end: timeItems[endTimeIndex],
      duration,
      location_preference: location,
      flexible,
      auto_pay: autoPay,
      deadline_time: timeItems[deadlineTimeIndex],
      selected_courts: selectedCourts,
    }

    try {
      if (isEditing) {
        await removeMonitorTask(editingTaskId!)
        await addMonitorTask(payload)
        setEditingTaskId(null)
        toast.success('监听任务已更新')
      } else {
        await addMonitorTask(payload)
        toast.success('监听任务已创建')
      }
      setShowDrawer(false)
      resetDrawerForm()
    } catch (e: any) {
      toast.error('创建失败', { description: e.message || '请稍后重试' })
    }
  }

  const openEditDrawer = (task: MonitorTask) => {
    setEditingTaskId(task.id)

    let dateIdx = 0

    // task.targetDate is now ISO format like "2026-04-18", convert to display format to match dateItems
    const displayDate = formatISODate(task.targetDate)
    if (displayDate) {
      const existingIdx = dynamicDateItems.findIndex(d => d === displayDate)
      if (existingIdx >= 0) {
        dateIdx = existingIdx
      } else {
        setDynamicDateItems([displayDate, ...dateItems])
        dateIdx = 0
      }
    }

    setTargetDateIndex(dateIdx)
    
    const startIdx = timeItems.findIndex(t => t === task.timeRange.start)
    if (startIdx >= 0) setStartTimeIndex(startIdx)
    const endIdx = timeItems.findIndex(t => t === task.timeRange.end)
    if (endIdx >= 0) setEndTimeIndex(endIdx)
    setDuration(task.duration)
    setLocation(task.locationPreference)
    setFlexible(task.flexible)
    setAutoPay(task.autoPay)
    if (task.deadlineTime) {
      const dlIdx = timeItems.findIndex(t => t === task.deadlineTime)
      if (dlIdx >= 0) setDeadlineTimeIndex(dlIdx)
    }
    setShowDrawer(true)
  }

  const resetDrawerForm = () => {
    setTargetDateIndex(0)
    setStartTimeIndex(36)
    setEndTimeIndex(40)
    setDuration(2)
    setLocation('不限')
    setSelectedCourts([1, 2, 3, 4, 5, 6, 7, 8])
    setFlexible(true)
    setAutoPay(false)
    setDeadlineTimeIndex(34)
    setEditingTaskId(null)
    setDynamicDateItems(dateItems) // Reset to default date items
  }

  const handleQuickCancel = async (taskId: number) => {
    try {
      await removeMonitorTask(taskId)
      toast.success('监听已取消')
    } catch (e: any) {
      toast.error('取消失败', { description: e.message || '请稍后重试' })
    }
  }

  return (
    <div className="flex flex-col h-full bg-wechat-bg overflow-y-auto no-scrollbar pb-6">
      {/* ===== 实时空场 ===== */}
      <section className="px-4 pt-4 pb-2">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-page-title text-text-primary">捡漏</h1>
          <button
            onClick={() => {
              fetchCourts()
              toast.success('正在刷新场地数据...')
            }}
            className="w-9 h-9 rounded-xl bg-white shadow-card flex items-center justify-center text-text-secondary hover:shadow-card-hover active:scale-95 transition-all duration-150"
          >
            <RefreshCw size={18} />
          </button>
        </div>
        
        <div className="space-y-3">
          {availableCourts.length > 0 ? (
            availableCourts.map((court) => (
              <motion.div 
                key={court.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white rounded-xl shadow-card p-4 active:shadow-card-pressed transition-all duration-150"
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <CalendarDays size={14} className="text-text-tertiary shrink-0" />
                      <span className="text-xs text-text-secondary">{formatISODate(court.date)}</span>
                    </div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <Clock size={14} className="text-text-tertiary shrink-0" />
                      <span className="text-base font-bold text-text-primary">{court.time}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin size={14} className="text-text-tertiary shrink-0" />
                      <span className="text-sm text-text-secondary">{court.location}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 ml-3">
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-brand-primary-light text-brand-primary">
                      可预约
                    </span>
                    <button 
                      onClick={() => setBookingCourt(court)}
                      className="px-4 py-2 bg-brand-primary text-white rounded-lg text-sm font-semibold shadow-button active:scale-95 active:bg-brand-primary-dark transition-all duration-150"
                    >
                      立即预约
                    </button>
                  </div>
                </div>
              </motion.div>
            ))
          ) : (
            <EmptyState icon={Search} title="暂无空场" description="点击下方按钮实时监听新释放的空场" />
          )}
        </div>
      </section>

      {/* ===== 创建监听按钮 ===== */}
      <div className="px-4 py-3">
        <button 
          onClick={() => setShowDrawer(true)}
          className="w-full bg-brand-primary text-white py-4 rounded-xl flex items-center justify-center gap-2 font-bold shadow-button active:scale-[0.98] active:bg-brand-primary-dark transition-all duration-150"
        >
          <Plus size={22} />
          <span>创建监听</span>
        </button>
      </div>

      {/* ===== 我的监听任务 ===== */}
      <section className="px-4">
        <h2 className="text-section-title text-text-primary mb-3 flex items-center gap-2">
          <Timer size={18} className="text-brand-primary" />
          我的监听任务
        </h2>
        <div className="space-y-3">
          {monitorTasks.length > 0 ? (
            monitorTasks.map((task) => (
              <motion.div 
                key={task.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white rounded-xl shadow-card p-4"
              >
                <div className="flex items-start justify-between mb-3">
                  <StatusBadge status={task.status} />
                  <div className="flex items-center gap-2">
                    {task.status === 'monitoring' && (
                      <button 
                        onClick={() => handleQuickCancel(task.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-status-danger bg-red-50 active:bg-red-100 transition-colors"
                      >
                        取消监听
                      </button>
                    )}
                    <div className="relative">
                      <button 
                        onClick={() => setShowMenuTaskId(showMenuTaskId === task.id ? null : task.id)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-text-tertiary hover:bg-surface-hover active:bg-surface-pressed transition-colors"
                      >
                        <MoreHorizontal size={18} />
                      </button>
                      {showMenuTaskId === task.id && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setShowMenuTaskId(null)} />
                          <div className="absolute right-0 top-10 z-20 bg-white rounded-xl shadow-lg border border-surface-border py-1 w-32 overflow-hidden">
                            <button 
                              onClick={() => { openEditDrawer(task); setShowMenuTaskId(null) }}
                              className="w-full px-4 py-2.5 text-sm text-text-primary text-left hover:bg-surface-hover active:bg-surface-pressed transition-colors"
                            >
                              编辑任务
                            </button>
                            <button 
                              onClick={() => { handleQuickCancel(task.id); setShowMenuTaskId(null) }}
                              className="w-full px-4 py-2.5 text-sm text-status-danger text-left hover:bg-red-50 active:bg-red-100 transition-colors"
                            >
                              删除任务
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-y-2.5 text-sm">
                  <div>
                    <div className="text-caption text-text-tertiary mb-0.5">目标日期</div>
                    <div className="font-medium text-text-primary">{formatISODate(task.targetDate)}</div>
                  </div>
                  <div>
                    <div className="text-caption text-text-tertiary mb-0.5">期望时长</div>
                    <div className="font-medium text-text-primary">{task.duration}小时</div>
                  </div>
                  <div>
                    <div className="text-caption text-text-tertiary mb-0.5">时间范围</div>
                    <div className="font-medium text-text-primary">{task.timeRange.start}-{task.timeRange.end}</div>
                  </div>
                  <div>
                    <div className="text-caption text-text-tertiary mb-0.5">场地偏好</div>
                    <div className="font-medium text-text-primary">{task.locationPreference}</div>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-surface-border flex items-center justify-between text-caption text-text-tertiary">
                  <span>调剂：{task.flexible ? '开启' : '关闭'}</span>
                  <span>{task.deadline}</span>
                </div>
              </motion.div>
            ))
          ) : (
            <div className="bg-white rounded-xl shadow-card p-6">
              <EmptyState icon={Zap} title="暂无监听任务" description="点击上方按钮创建监听任务" />
            </div>
          )}
        </div>
      </section>

      {/* ===== 预约确认弹窗 ===== */}
      <AnimatePresence>
        {bookingCourt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setBookingCourt(null)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className="relative bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-modal"
            >
              <div className="p-6">
                <div className="text-center mb-5">
                  <div className="w-12 h-12 rounded-2xl bg-brand-primary-bg flex items-center justify-center mx-auto mb-3">
                    <CheckCircle2 size={24} className="text-brand-primary" />
                  </div>
                  <h3 className="text-lg font-bold text-text-primary">确认预约</h3>
                </div>
                <div className="bg-surface-hover p-4 rounded-xl space-y-3 mb-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-text-secondary">
                      <CalendarDays size={14} />
                      <span>日期</span>
                    </div>
                    <span className="text-sm font-medium text-text-primary">{formatISODate(bookingCourt.date)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-text-secondary">
                      <Clock size={14} />
                      <span>时间</span>
                    </div>
                    <span className="text-sm font-medium text-text-primary">{bookingCourt.time}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-text-secondary">
                      <MapPin size={14} />
                      <span>场地</span>
                    </div>
                    <span className="text-sm font-medium text-text-primary">{bookingCourt.location}</span>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button 
                    onClick={() => setBookingCourt(null)}
                    className="flex-1 py-3.5 bg-surface-hover text-text-secondary rounded-xl font-semibold text-sm active:bg-surface-pressed transition-colors"
                  >
                    取消
                  </button>
                  <button 
                    onClick={handleBook}
                    className="flex-1 py-3.5 bg-brand-primary text-white rounded-xl font-semibold text-sm shadow-button active:bg-brand-primary-dark transition-all duration-150"
                  >
                    立即预约
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ===== 创建/编辑监听抽屉 ===== */}
      <AnimatePresence>
        {showDrawer && (
          <div className="fixed inset-0 z-50">
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => { setShowDrawer(false); setEditingTaskId(null) }}
              className="absolute inset-0 bg-black/50"
            />
            <motion.div 
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-drawer"
            >
              {/* 拖拽指示条 */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-9 h-1 bg-gray-300 rounded-full" />
              </div>
              
              <div className="px-5 pb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-lg font-bold text-text-primary">{isEditing ? '编辑监听任务' : '创建监听任务'}</h3>
                  <button onClick={() => { setShowDrawer(false); setEditingTaskId(null) }} className="w-8 h-8 rounded-lg flex items-center justify-center text-text-tertiary hover:bg-surface-hover active:bg-surface-pressed transition-colors">
                    <X size={20} />
                  </button>
                </div>

                <div className="space-y-5">
                  {/* 目标日期 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <CalendarDays size={15} className="text-brand-primary" />
                      目标日期
                    </label>
                    <WheelPicker centered items={dynamicDateItems} selectedIndex={targetDateIndex} onChange={setTargetDateIndex} />
                  </div>

                  {/* 可打时间范围 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Clock size={15} className="text-brand-primary" />
                      可打时间范围
                    </label>
                    <div className="flex gap-3">
                      <WheelPicker items={timeItems} selectedIndex={startTimeIndex} onChange={setStartTimeIndex} />
                      <WheelPicker items={timeItems} selectedIndex={endTimeIndex} onChange={setEndTimeIndex} />
                    </div>
                  </div>

                  {/* 期望时长 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Timer size={15} className="text-brand-primary" />
                      期望时长
                    </label>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4].map(h => (
                        <button key={h} onClick={() => setDuration(h)}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                            duration === h ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                          }`}
                        >
                          {h}小时
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 场地位置 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <MapPin size={15} className="text-brand-primary" />
                      场地位置
                    </label>
                    <div className="flex gap-2 mb-3">
                      {['不限', '一楼', '三楼'].map(l => (
                        <button key={l} onClick={() => setLocation(l)}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                            location === l ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    {location !== '不限' && (
                      <div className="p-3.5 bg-surface-hover rounded-xl">
                        <div className="flex items-center gap-2 mb-2.5 pb-2.5 border-b border-surface-border">
                          <label className="flex items-center gap-2 text-xs font-semibold text-brand-primary cursor-pointer">
                            <input type="checkbox" checked={selectedCourts.length === 8} 
                              onChange={() => setSelectedCourts(selectedCourts.length === 8 ? [] : [1,2,3,4,5,6,7,8])}
                              className="accent-brand-primary w-4 h-4" />
                            全选
                          </label>
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          {[1,2,3,4,5,6,7,8].map(n => (
                            <label key={n} className="flex items-center gap-1.5 text-xs cursor-pointer">
                              <input type="checkbox" checked={selectedCourts.includes(n)}
                                onChange={() => setSelectedCourts(selectedCourts.includes(n) ? selectedCourts.filter(c => c !== n) : [...selectedCourts, n].sort())}
                                className="accent-brand-primary w-4 h-4" />
                              {n}号
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 接受调剂 - 仅当选择具体场地时显示 */}
                  {location !== '不限' && (
                    <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-text-primary">接受调剂</div>
                        <div className="text-xs text-text-tertiary mt-0.5">无目标场地时自动预约符合时间条件的场地</div>
                      </div>
                      <button onClick={() => setFlexible(!flexible)}
                        className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${flexible ? 'bg-brand-primary' : 'bg-gray-200'}`}
                      >
                        <motion.div animate={{ x: flexible ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                      </button>
                    </div>
                  )}

                  {/* 自动支付 */}
                  <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-text-primary">自动支付</div>
                      <div className="text-xs text-text-tertiary mt-0.5">抢场成功后自动完成支付</div>
                    </div>
                    <button onClick={() => setAutoPay(!autoPay)}
                      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${autoPay ? 'bg-brand-primary' : 'bg-gray-200'}`}
                    >
                      <motion.div animate={{ x: autoPay ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                    </button>
                  </div>

                  {/* 截止时间 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-1">
                      <AlertCircle size={15} className="text-text-tertiary" />
                      截止时间
                    </label>
                    <div className="text-caption text-text-tertiary mb-3">监听任务自动停止的时间</div>
                    <WheelPicker items={timeItems} selectedIndex={deadlineTimeIndex} onChange={setDeadlineTimeIndex} label="选择截止时间" />
                    <p className="text-xs text-text-tertiary mt-2">
                      截止至 {getISODateAtIndex(targetDateIndex, dynamicDateItems)} {timeItems[deadlineTimeIndex]}
                    </p>
                  </div>

                  <button onClick={handleCreateTask}
                    className="w-full bg-brand-primary text-white py-4 rounded-xl font-bold text-base shadow-button active:bg-brand-primary-dark active:scale-[0.98] transition-all duration-150 mt-2"
                  >
                    {isEditing ? '保存修改' : '开始监听'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
