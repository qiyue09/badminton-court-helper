import React, { useState, useRef, useEffect } from 'react'
import { ChevronLeft, ChevronRight, X, AlertCircle, CalendarDays, Clock, MapPin, Settings, Repeat, Sun, Moon, Timer, Zap, RefreshCw } from 'lucide-react'
import { useStore, Booking, MonitorTask } from '../lib/store'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'
import { WheelPicker } from './PickupPage'

const timeItems = Array.from({ length: 48 }, (_, i) => {
  const hour = Math.floor(i / 2).toString().padStart(2, '0')
  const minute = (i % 2 === 0 ? '00' : '30')
  return `${hour}:${minute}`
})

// Helper function to format date as "M月D日 周X"
const formatDateLabel = (dateStr: string): string => {
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const weekDay = weekDays[date.getDay()]
  return `${month}月${day}日 ${weekDay}`
}

// Get upcoming N dates matching given weekday indices (0=Mon..6=Sun)
function getUpcomingDates(weekdays: number[], count: number = 4): string[] {
  const result: string[] = []
  const today = new Date()
  for (let i = 0; i < 60 && result.length < count; i++) {
    const d = new Date(today)
    d.setDate(today.getDate() + i)
    // JS getDay: 0=Sun, 1=Mon..6=Sat -> convert to 0=Mon..6=Sun
    const jsDay = d.getDay()
    const monIdx = jsDay === 0 ? 6 : jsDay - 1
    if (weekdays.includes(monIdx)) {
      const iso = `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')}`
      result.push(iso)
    }
  }
  return result
}

export default function PlanPage() {
  const { bookings, cancelBooking, monitorTasks, addMonitorTask, fetchTasks, fetchBookings, syncBookings, bookingsLoading, initWebSocket } = useStore()
  const [currentMonth, setCurrentMonth] = useState(5) // 0-indexed, 5 = June
  const [currentYear, setCurrentYear] = useState(2026)
  const [selectedDate, setSelectedDate] = useState('2026-06-12')
  const [showAutoPlan, setShowAutoPlan] = useState(true)
  const [cancellingBooking, setCancellingBooking] = useState<Booking | null>(null)
  const [showExclusiveModal, setShowExclusiveModal] = useState<string | null>(null)
  const [showQuickMonitor, setShowQuickMonitor] = useState(false)

  const [selectedDays, setSelectedDays] = useState<number[]>([1, 3, 5])
  const [defaultStartTimeIdx, setDefaultStartTimeIdx] = useState(36)
  const [defaultEndTimeIdx, setDefaultEndTimeIdx] = useState(44)
  const [defaultDuration, setDefaultDuration] = useState(2)
  const [planLocation, setPlanLocation] = useState('不限')
  const [planCourts, setPlanCourts] = useState<number[]>([1, 2, 3, 4, 5, 6, 7, 8])
  const [planFlexible, setPlanFlexible] = useState(true)
  const [planAutoPay, setPlanAutoPay] = useState(false)

  const [exclStartTimeIdx, setExclStartTimeIdx] = useState(16)
  const [exclEndTimeIdx, setExclEndTimeIdx] = useState(24)
  const [exclDuration, setExclDuration] = useState(2)

  // Quick monitor form state
  const [quickStartTimeIdx, setQuickStartTimeIdx] = useState(36)
  const [quickEndTimeIdx, setQuickEndTimeIdx] = useState(40)
  const [quickDuration, setQuickDuration] = useState(2)
  const [quickLocation, setQuickLocation] = useState('不限')
  const [quickFlexible, setQuickFlexible] = useState(true)
  const [quickAutoPay, setQuickAutoPay] = useState(false)
  const [quickDeadlineIdx, setQuickDeadlineIdx] = useState(34)

  const [syncing, setSyncing] = useState(false)

  const handleSync = async () => {
    setSyncing(true)
    try {
      const res = await syncBookings()
      toast.success(res.synced > 0 ? `同步成功，新增 ${res.synced} 条预约` : '预约数据已是最新')
    } catch {
      toast.error('同步失败，请检查网络连接')
    } finally {
      setSyncing(false)
    }
  }

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const daysLabels = ['一', '二', '三', '四', '五', '六', '日']

  // Load data on mount
  useEffect(() => {
    fetchTasks()
    fetchBookings()
    initWebSocket()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Initialize selectedDate to today
  useEffect(() => {
    const today = new Date()
    const iso = `${today.getFullYear()}-${(today.getMonth()+1).toString().padStart(2,'0')}-${today.getDate().toString().padStart(2,'0')}`
    setSelectedDate(iso)
    setCurrentMonth(today.getMonth())
    setCurrentYear(today.getFullYear())
  }, [])
  
  // Generate calendar dates for current month
  const generateCalendarDates = () => {
    const firstDay = new Date(currentYear, currentMonth, 1)
    const lastDay = new Date(currentYear, currentMonth + 1, 0)
    const startPadding = firstDay.getDay() // 0 = Sunday
    
    const dates: (number | null)[] = []
    
    // Add padding days from previous month
    for (let i = 0; i < startPadding; i++) {
      dates.push(null)
    }
    
    // Add actual days of current month
    for (let day = 1; day <= lastDay.getDate(); day++) {
      dates.push(day)
    }
    
    // Fill remaining cells to make complete weeks
    while (dates.length % 7 !== 0) {
      dates.push(null)
    }
    
    return dates
  }
  
  const dates = generateCalendarDates()
  
  const monthNames = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
  
  const goToPreviousMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11)
      setCurrentYear(currentYear - 1)
    } else {
      setCurrentMonth(currentMonth - 1)
    }
  }
  
  const goToNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0)
      setCurrentYear(currentYear + 1)
    } else {
      setCurrentMonth(currentMonth + 1)
    }
  }

  const bookingsForSelected = bookings.filter(
    b => b.date === selectedDate && b.status !== 'cancelled'
  )
  const monitorTasksForSelected = monitorTasks.filter(t => t.date === selectedDate && t.status === 'monitoring')

  const handleCancel = async () => {
    if (cancellingBooking) {
      try {
        await cancelBooking(cancellingBooking.id)
        toast.success('预约已取消')
      } catch (e: any) {
        toast.error('取消失败', { description: e.message || '请稍后重试' })
      }
      setCancellingBooking(null)
    }
  }

  const toggleDay = (idx: number) => {
    setSelectedDays(prev => prev.includes(idx) ? prev.filter(d => d !== idx) : [...prev, idx].sort())
  }

  const toggleCourt = (n: number) => {
    setPlanCourts(prev => prev.includes(n) ? prev.filter(c => c !== n) : [...prev, n].sort())
  }

  const toggleAllCourts = () => {
    setPlanCourts(prev => prev.length === 8 ? [] : [1, 2, 3, 4, 5, 6, 7, 8])
  }

  return (
    <div className="flex flex-col h-full bg-wechat-bg overflow-y-auto no-scrollbar pb-6">
      {/* ===== 页面标题 ===== */}
      <div className="px-4 pt-4 pb-2">
        <h1 className="text-page-title text-text-primary">计划</h1>
      </div>

      {/* ===== 场地日历卡片 ===== */}
      <div className="mx-4 bg-white rounded-xl shadow-card p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-section-title text-text-primary flex items-center gap-2">
            <CalendarDays size={18} className="text-brand-primary" />
            我的场地
            <button
              onClick={handleSync}
              disabled={syncing || bookingsLoading}
              className="ml-1 w-6 h-6 rounded-lg flex items-center justify-center hover:bg-surface-hover active:scale-90 transition-all disabled:opacity-50"
              title="从学校系统同步预约"
            >
              <RefreshCw size={14} className={`text-text-tertiary ${syncing ? 'animate-spin' : ''}`} />
            </button>
          </h2>
          <div className="flex items-center gap-3 text-sm font-medium text-text-secondary">
            <button onClick={goToPreviousMonth} className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-surface-hover active:scale-90 transition-all">
              <ChevronLeft size={18} className="text-text-tertiary" />
            </button>
            <span className="min-w-[80px] text-center">{currentYear}年{monthNames[currentMonth]}</span>
            <button onClick={goToNextMonth} className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-surface-hover active:scale-90 transition-all">
              <ChevronRight size={18} className="text-text-tertiary" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 text-center mb-1">
          {['日', '一', '二', '三', '四', '五', '六'].map(d => (
            <div key={d} className="text-caption text-text-tertiary py-1.5 font-medium">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {dates.map((d, i) => {
            if (!d) return <div key={i} />
            const dateStr = `${currentYear}-${(currentMonth + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`
            const isSelected = selectedDate === dateStr
            
            // Check if this cell is today's actual date
            const now = new Date()
            const isToday = (
              d === now.getDate() &&
              currentMonth === now.getMonth() &&
              currentYear === now.getFullYear()
            )
            
            const hasBooking = bookings.some(b => b.date === dateStr && b.status !== 'cancelled')
            const hasMonitorTask = monitorTasks.some(t => t.date === dateStr && t.status === 'monitoring')
            return (
              <div key={i} onClick={() => setSelectedDate(dateStr)}
                className="aspect-square flex flex-col items-center justify-center relative cursor-pointer"
              >
                <div className={`w-8 h-8 flex items-center justify-center rounded-full text-sm transition-all duration-150 ${
                  isSelected ? 'bg-brand-primary text-white font-bold scale-110 ring-2 ring-brand-primary ring-offset-1' 
                  : isToday ? 'bg-orange-50 text-orange-600 font-semibold border-2 border-orange-300'
                  : hasBooking ? 'bg-brand-primary-light text-brand-primary font-bold border border-brand-primary/30' 
                  : hasMonitorTask ? 'bg-blue-50 text-blue-600 font-semibold border border-blue-200'
                  : 'text-text-secondary hover:bg-surface-hover'
                }`}>
                  {d}
                </div>
                {/* Today indicator */}
                {isToday && !isSelected && (
                  <span className="absolute -bottom-1 text-[9px] font-bold text-orange-500">今天</span>
                )}
                {/* Booking green dot */}
                {hasBooking && !isSelected && (
                  <div className="absolute -bottom-0.5 w-1.5 h-1.5 bg-brand-primary rounded-full" />
                )}
                {/* Monitor task blue dot */}
                {hasMonitorTask && !isSelected && !hasBooking && (
                  <div className="absolute -bottom-0.5 w-1.5 h-1.5 bg-blue-500 rounded-full" />
                )}
              </div>
            )
          })}
        </div>

        {/* 预约详情 */}
        <div className="mt-4 pt-4 border-t border-surface-border">
          <AnimatePresence mode="wait">
            {bookingsForSelected.length > 0 || monitorTasksForSelected.length > 0 ? (
              <motion.div key="bookings" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2.5">
                {/* 显示预约 */}
                {bookingsForSelected.map(b => (
                  <motion.div 
                    key={b.id}
                    layout
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="bg-surface-hover p-3.5 rounded-xl flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Clock size={13} className="text-text-tertiary shrink-0" />
                        <span className="text-base font-semibold text-text-primary shrink-0">{b.time}</span>
                        {b.source === 'sync' ? (
                          b.xjtuDetailStatus === 3 ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-600 shrink-0">已使用</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-green-50 text-green-600 shrink-0">已预约</span>
                          )
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-primary-light text-brand-primary shrink-0">已持有</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 ml-0.5">
                        <MapPin size={12} className="text-text-tertiary shrink-0" />
                        <span className="text-sm text-text-secondary truncate">{b.location}</span>
                      </div>
                    </div>
                    {b.status !== 'cancelled' && b.xjtuDetailStatus !== 3 && (
                      <button onClick={() => setCancellingBooking(b)}
                        className="px-3 py-2 rounded-lg text-xs font-medium text-status-danger bg-red-50 active:bg-red-100 shrink-0 transition-colors"
                      >
                        取消预约
                      </button>
                    )}
                  </motion.div>
                ))}
                
                {/* 显示监听任务 */}
                {monitorTasksForSelected.map(t => (
                  <motion.div 
                    key={t.id}
                    layout
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="bg-blue-50 p-3.5 rounded-xl flex items-center justify-between gap-2 border border-blue-100"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Zap size={13} className="text-blue-500 shrink-0" />
                        <span className="text-base font-semibold text-blue-600 shrink-0">{t.timeRange.start}-{t.timeRange.end}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-600 shrink-0">监听中</span>
                      </div>
                      <div className="flex items-center gap-1.5 ml-0.5">
                        <Timer size={12} className="text-blue-400 shrink-0" />
                        <span className="text-sm text-blue-500">{t.duration}小时 · {t.locationPreference}</span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            ) : (
              <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} 
                className="py-6 text-center">
                <CalendarDays size={24} className="mx-auto text-text-tertiary mb-2" />
                <p className="text-sm font-semibold text-text-primary mb-1">{formatDateLabel(selectedDate)}</p>
                <p className="text-sm text-text-tertiary mb-3">当天暂无预约</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 一键监听按钮 - 始终显示 */}
          <div className="mt-4 flex justify-center">
            <button 
              onClick={() => setShowQuickMonitor(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-semibold shadow-button active:scale-95 active:bg-brand-primary-dark transition-all duration-150"
            >
              <Zap size={16} />
              <span>一键监听</span>
            </button>
          </div>
        </div>
      </div>

      {/* ===== 计划抢场 + 配置区（同一卡片） ===== */}
      <div className="mx-4 mt-4">
        <div className="bg-white rounded-xl shadow-card p-4">
          {/* 标题行 */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Repeat size={18} className="text-brand-primary" />
              <span className="text-section-title text-text-primary">计划抢场</span>
            </div>
            <button onClick={() => setShowAutoPlan(!showAutoPlan)}
              className={`w-11 h-6 rounded-full transition-colors relative ${showAutoPlan ? 'bg-brand-primary' : 'bg-gray-200'}`}
            >
              <motion.div animate={{ x: showAutoPlan ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
            </button>
          </div>

          {/* 配置区 */}
          {showAutoPlan && (
            <motion.div 
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="mt-5 space-y-5"
            >
              {/* 1. 重复日期 */}
              <div>
                <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                  <Repeat size={14} className="text-brand-primary" />
                  重复日期
                </label>
                <div className="grid grid-cols-7 gap-2">
                  {daysLabels.map((day, idx) => (
                    <button key={idx}
                      onClick={() => toggleDay(idx)}
                      onContextMenu={(e) => { e.preventDefault(); setShowExclusiveModal(`周${day}`) }}
                      onPointerDown={(e) => { 
                        // 只处理主键点击，防止滚动时触发
                        if (e.button === 0 && e.pointerType !== 'mouse') {
                          longPressTimer.current = setTimeout(() => setShowExclusiveModal(`周${day}`), 600)
                        }
                      }}
                      onPointerUp={() => { 
                        if (longPressTimer.current) { 
                          clearTimeout(longPressTimer.current); 
                          longPressTimer.current = null 
                        } 
                      }}
                      onPointerLeave={() => { 
                        if (longPressTimer.current) { 
                          clearTimeout(longPressTimer.current); 
                          longPressTimer.current = null 
                        } 
                      }}
                      className={`py-2.5 rounded-xl text-sm font-medium transition-all duration-150 active:scale-90 select-none touch-manipulation ${
                        selectedDays.includes(idx) ? 'bg-brand-primary text-white font-bold shadow-sm' : 'bg-surface-hover text-text-secondary'
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                </div>
                <p className="text-caption text-text-tertiary mt-1.5">长按可设置专属时段</p>
              </div>

              {/* 2. 默认时间段 */}
              <div>
                <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                  <Clock size={14} className="text-brand-primary" />
                  默认时间段
                </label>
                <div className="mb-2">
                  <span className="text-caption text-text-tertiary font-medium">可打时间范围</span>
                </div>
                <div className="flex gap-3 mb-4">
                  <WheelPicker items={timeItems} selectedIndex={defaultStartTimeIdx} onChange={setDefaultStartTimeIdx} />
                  <WheelPicker items={timeItems} selectedIndex={defaultEndTimeIdx} onChange={setDefaultEndTimeIdx} />
                </div>
                <div className="mb-2">
                  <span className="text-caption text-text-tertiary font-medium">期望时长</span>
                </div>
                <div className="flex gap-2">
                  {[1, 2, 3, 4].map(h => (
                    <button key={h} onClick={() => setDefaultDuration(h)}
                      className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                        defaultDuration === h ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                      }`}
                    >
                      {h}小时
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. 场地位置 */}
              <div>
                <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                  <MapPin size={14} className="text-brand-primary" />
                  场地位置
                </label>
                <div className="flex gap-2 mb-3">
                  {['不限', '一楼', '三楼'].map(l => (
                    <button key={l} onClick={() => setPlanLocation(l)}
                      className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                        planLocation === l ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {planLocation !== '不限' && (
                  <div className="p-3.5 bg-surface-hover rounded-xl">
                    <div className="flex items-center gap-2 mb-2.5 pb-2.5 border-b border-surface-border">
                      <label className="flex items-center gap-2 text-xs font-semibold text-brand-primary cursor-pointer">
                        <input type="checkbox" checked={planCourts.length === 8} onChange={toggleAllCourts} className="accent-brand-primary w-4 h-4" />
                        全选
                      </label>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {[1,2,3,4,5,6,7,8].map(n => (
                        <label key={n} className="flex items-center gap-1.5 text-xs cursor-pointer">
                          <input type="checkbox" checked={planCourts.includes(n)} onChange={() => toggleCourt(n)} className="accent-brand-primary w-4 h-4" />
                          {n}号
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. 接受调剂 - 仅当选择具体场地时显示 */}
              {planLocation !== '不限' && (
                <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-text-primary">接受调剂</div>
                    <div className="text-xs text-text-tertiary mt-0.5">无偏好场地时自动预约符合时间条件的场地</div>
                  </div>
                  <button onClick={() => setPlanFlexible(!planFlexible)}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${planFlexible ? 'bg-brand-primary' : 'bg-gray-200'}`}
                  >
                    <motion.div animate={{ x: planFlexible ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                  </button>
                </div>
              )}

              {/* 5. 自动支付 */}
              <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-text-primary">自动支付</div>
                  <div className="text-xs text-text-tertiary mt-0.5">抢场成功后自动完成支付</div>
                </div>
                <button onClick={() => setPlanAutoPay(!planAutoPay)}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${planAutoPay ? 'bg-brand-primary' : 'bg-gray-200'}`}
                >
                  <motion.div animate={{ x: planAutoPay ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                </button>
              </div>

              {/* 保存按钮 */}
              <button onClick={async () => {
                if (selectedDays.length === 0) {
                  toast.error('请至少选择一个重复日期')
                  return
                }
                const dates = getUpcomingDates(selectedDays, 4)
                try {
                  for (const date of dates) {
                    await addMonitorTask({
                      target_date: date,
                      time_range_start: timeItems[defaultStartTimeIdx],
                      time_range_end: timeItems[defaultEndTimeIdx],
                      duration: defaultDuration,
                      location_preference: planLocation,
                      flexible: planFlexible,
                      auto_pay: planAutoPay,
                      selected_courts: planCourts,
                    })
                  }
                  toast.success(`已为 ${dates.length} 个日期创建监听任务`)
                } catch (e: any) {
                  toast.error('保存失败', { description: e.message || '请稍后重试' })
                }
              }}
                className="w-full bg-brand-primary text-white py-4 rounded-xl font-bold text-base shadow-button active:bg-brand-primary-dark active:scale-[0.98] transition-all duration-150"
              >
                保存计划
              </button>
            </motion.div>
          )}
        </div>
      </div>

      {/* 取消确认弹窗 */}
      <AnimatePresence>
        {cancellingBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setCancellingBooking(null)} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className="relative bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-modal"
            >
              <div className="p-6 text-center">
                <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <AlertCircle size={24} className="text-status-danger" />
                </div>
                <h3 className="text-lg font-bold text-text-primary mb-2">确认取消预约？</h3>
                <p className="text-sm text-text-secondary mb-6">
                  {cancellingBooking.source === 'sync'
                    ? '将同步取消学校系统的预约，取消后名额将立即释放'
                    : '取消后名额将立即释放，可能无法再次预约'}
                </p>
                <div className="flex gap-3">
                  <button onClick={() => setCancellingBooking(null)}
                    className="flex-1 py-3.5 bg-surface-hover text-text-secondary rounded-xl font-semibold text-sm active:bg-surface-pressed transition-colors"
                  >
                    暂不取消
                  </button>
                  <button onClick={handleCancel}
                    className="flex-1 py-3.5 bg-status-danger text-white rounded-xl font-semibold text-sm active:opacity-90 transition-all"
                  >
                    确认取消
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 专属时段弹窗 */}
      <AnimatePresence>
        {showExclusiveModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowExclusiveModal(null)} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className="relative bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-modal"
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-5">
                  <h3 className="text-lg font-bold text-text-primary">{showExclusiveModal} 专属时段</h3>
                  <button onClick={() => setShowExclusiveModal(null)} className="w-8 h-8 rounded-lg flex items-center justify-center text-text-tertiary hover:bg-surface-hover transition-colors">
                    <X size={20} />
                  </button>
                </div>
                <div className="space-y-5 mb-6">
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Clock size={14} className="text-brand-primary" />
                      可打时间范围
                    </label>
                    <div className="flex gap-3">
                      <WheelPicker items={timeItems} selectedIndex={exclStartTimeIdx} onChange={setExclStartTimeIdx} />
                      <WheelPicker items={timeItems} selectedIndex={exclEndTimeIdx} onChange={setExclEndTimeIdx} />
                    </div>
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Timer size={14} className="text-brand-primary" />
                      期望时长
                    </label>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4].map(h => (
                        <button key={h} onClick={() => setExclDuration(h)}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                            exclDuration === h ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                          }`}
                        >
                          {h}小时
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <button onClick={() => { toast.success(`${showExclusiveModal} 专属时段已更新`); setShowExclusiveModal(null) }}
                  className="w-full bg-brand-primary text-white py-3.5 rounded-xl font-semibold text-base shadow-button active:bg-brand-primary-dark active:scale-[0.98] transition-all duration-150"
                >
                  确认保存
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 快速监听弹窗 */}
      <AnimatePresence>
        {showQuickMonitor && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowQuickMonitor(false)} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className="relative bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-modal max-h-[90vh] overflow-y-auto"
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3 className="text-lg font-bold text-text-primary">快速监听</h3>
                    <p className="text-xs text-text-tertiary mt-1">{formatDateLabel(selectedDate)}</p>
                  </div>
                  <button onClick={() => setShowQuickMonitor(false)} className="w-8 h-8 rounded-lg flex items-center justify-center text-text-tertiary hover:bg-surface-hover transition-colors">
                    <X size={20} />
                  </button>
                </div>
                
                <div className="space-y-5 mb-6">
                  {/* 时间范围 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Clock size={14} className="text-brand-primary" />
                      可打时间范围
                    </label>
                    <div className="flex gap-3">
                      <WheelPicker items={timeItems} selectedIndex={quickStartTimeIdx} onChange={setQuickStartTimeIdx} />
                      <WheelPicker items={timeItems} selectedIndex={quickEndTimeIdx} onChange={setQuickEndTimeIdx} />
                    </div>
                  </div>

                  {/* 期望时长 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <Timer size={14} className="text-brand-primary" />
                      期望时长
                    </label>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4].map(h => (
                        <button key={h} onClick={() => setQuickDuration(h)}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                            quickDuration === h ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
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
                      <MapPin size={14} className="text-brand-primary" />
                      场地位置
                    </label>
                    <div className="flex gap-2">
                      {['不限', '一楼', '三楼'].map(l => (
                        <button key={l} onClick={() => setQuickLocation(l)}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150 active:scale-95 ${
                            quickLocation === l ? 'bg-brand-primary-light border-brand-primary text-brand-primary' : 'bg-surface-hover border-transparent text-text-secondary'
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 接受调剂 - 仅当选择具体场地时显示 */}
                  {quickLocation !== '不限' && (
                    <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-text-primary">接受调剂</div>
                        <div className="text-xs text-text-tertiary mt-0.5">自动预约符合条件的场地</div>
                      </div>
                      <button onClick={() => setQuickFlexible(!quickFlexible)}
                        className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${quickFlexible ? 'bg-brand-primary' : 'bg-gray-200'}`}
                      >
                        <motion.div animate={{ x: quickFlexible ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                      </button>
                    </div>
                  )}

                  {/* 截止时间 */}
                  <div>
                    <label className="flex items-center gap-1.5 text-sm font-semibold text-text-primary mb-3">
                      <AlertCircle size={14} className="text-text-tertiary" />
                      截止时间
                    </label>
                    <WheelPicker items={timeItems} selectedIndex={quickDeadlineIdx} onChange={setQuickDeadlineIdx} label="选择截止时间" centered />
                    <p className="text-xs text-text-tertiary mt-2">
                      截止至 {selectedDate} {timeItems[quickDeadlineIdx]}
                    </p>
                  </div>

                  {/* 自动支付 */}
                  <div className="flex items-center justify-between bg-surface-hover p-4 rounded-xl">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-text-primary">自动支付</div>
                      <div className="text-xs text-text-tertiary mt-0.5">抢场成功后自动完成支付</div>
                    </div>
                    <button onClick={() => setQuickAutoPay(!quickAutoPay)}
                      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ml-3 ${quickAutoPay ? 'bg-brand-primary' : 'bg-gray-200'}`}
                    >
                      <motion.div animate={{ x: quickAutoPay ? 24 : 2 }} className="absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                    </button>
                  </div>
                </div>

                <button
                  onClick={async () => {
                    try {
                      await addMonitorTask({
                        target_date: selectedDate,
                        time_range_start: timeItems[quickStartTimeIdx],
                        time_range_end: timeItems[quickEndTimeIdx],
                        duration: quickDuration,
                        location_preference: quickLocation,
                        flexible: quickFlexible,
                        auto_pay: quickAutoPay,
                        deadline_time: timeItems[quickDeadlineIdx],
                      })
                      toast.success('监听任务已创建')
                      setShowQuickMonitor(false)

                      // Reset form
                      setQuickStartTimeIdx(36)
                      setQuickEndTimeIdx(40)
                      setQuickDuration(2)
                      setQuickLocation('不限')
                      setQuickFlexible(true)
                      setQuickAutoPay(false)
                      setQuickDeadlineIdx(34)
                    } catch (e: any) {
                      toast.error('创建失败', { description: e.message || '请稍后重试' })
                    }
                  }}
                  className="w-full bg-brand-primary text-white py-3.5 rounded-xl font-semibold text-base shadow-button active:bg-brand-primary-dark active:scale-[0.98] transition-all duration-150"
                >
                  开始监听
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
