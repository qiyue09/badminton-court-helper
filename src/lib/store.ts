/**
 * Global application state with real API integration.
 *
 * All data is fetched from the FastAPI backend.
 * WebSocket subscription provides real-time task status updates.
 */

import { create } from 'zustand'
import {
  api,
  wsClient,
  type CourtSlotDTO,
  type CourtPoolSlotDTO,
  type MonitorTaskDTO,
  type BookingDTO,
  type CreateTaskPayload,
  type WsMessage,
} from './api'

// ===== Frontend Interfaces =====

export interface Court {
  id: string           // composite key: stock_id + place_id
  date: string         // ISO date (YYYY-MM-DD) from query context
  time: string         // time range string from XJTU
  location: string     // venue name
  status: 'available' | 'booked'
  stockId: string
  placeId: string
  price: number
  serviceId: string
}

export interface MonitorTask {
  id: number
  status: 'monitoring' | 'success' | 'expired' | 'cancelled'
  targetDate: string     // ISO date (YYYY-MM-DD)
  date: string           // same as targetDate, for calendar matching
  timeRange: { start: string; end: string }
  duration: number
  locationPreference: string
  flexible: boolean
  deadline: string       // display string like "截止 17:00"
  deadlineTime: string   // raw HH:MM
  autoPay: boolean
  selectedCourts: number[]
}

export interface Booking {
  id: number
  date: string           // ISO date (YYYY-MM-DD)
  time: string
  location: string
  source: 'plan' | 'temp' | 'flexible' | 'auto' | 'sync'
  status: 'confirmed' | 'cancelled'
  price: number | null
  xjtuDetailStatus: number | null  // XJTU detail.status: 1=预订成功, 3=已使用
}

// ===== Mapping Functions (backend snake_case -> frontend camelCase) =====

function mapTaskDTO(dto: MonitorTaskDTO): MonitorTask {
  return {
    id: dto.id,
    status: dto.status as MonitorTask['status'],
    targetDate: dto.target_date,
    date: dto.target_date,
    timeRange: { start: dto.time_range_start, end: dto.time_range_end },
    duration: dto.duration,
    locationPreference: dto.location_preference,
    flexible: dto.flexible,
    deadline: dto.deadline_time ? `截止 ${dto.deadline_time}` : '',
    deadlineTime: dto.deadline_time || '',
    autoPay: dto.auto_pay,
    selectedCourts: dto.selected_courts || [],
  }
}

function mapBookingDTO(dto: BookingDTO): Booking {
  return {
    id: dto.id,
    date: dto.date,
    time: dto.time,
    location: dto.location,
    source: dto.source as Booking['source'],
    status: dto.status as Booking['status'],
    price: dto.price,
    xjtuDetailStatus: dto.xjtu_detail_status,
  }
}

function mapSlotDTO(dto: CourtSlotDTO, date: string): Court {
  return {
    id: `${dto.stock_id}-${dto.place_id}`,
    date,
    time: dto.time_range,
    location: dto.venue_name,
    status: dto.status === 1 ? 'available' : 'booked',
    stockId: dto.stock_id,
    placeId: dto.place_id,
    price: dto.price,
    serviceId: dto.service_id,
  }
}

function mapPoolSlotDTO(dto: CourtPoolSlotDTO): Court {
  return {
    id: `${dto.stock_id}-${dto.place_id}-${dto.date}`,
    date: dto.date,
    time: dto.time_range,
    location: dto.venue_name,
    status: dto.status === 1 ? 'available' : 'booked',
    stockId: dto.stock_id,
    placeId: dto.place_id,
    price: dto.price,
    serviceId: dto.service_id,
  }
}

// ===== Store =====

interface AppState {
  // Data
  availableCourts: Court[]
  monitorTasks: MonitorTask[]
  bookings: Booking[]

  // Loading states
  courtsLoading: boolean
  tasksLoading: boolean
  bookingsLoading: boolean

  // Current query context (for mapping slots back to dates)
  _lastQueryDate: string

  // Data fetching
  loadCourtPool: () => Promise<void>
  fetchCourts: () => Promise<void>
  fetchTasks: () => Promise<void>
  fetchBookings: () => Promise<void>
  syncBookings: () => Promise<{ success: boolean; synced: number }>

  // Actions
  addMonitorTask: (data: CreateTaskPayload) => Promise<void>
  removeMonitorTask: (id: number) => Promise<void>
  bookCourt: (court: Court) => Promise<void>
  cancelBooking: (bookingId: number) => Promise<void>

  // WebSocket
  initWebSocket: () => void
  _wsInitialized: boolean
}

export const useStore = create<AppState>((set, get) => ({
  availableCourts: [],
  monitorTasks: [],
  bookings: [],
  courtsLoading: false,
  tasksLoading: false,
  bookingsLoading: false,
  _lastQueryDate: '',
  _wsInitialized: false,

  loadCourtPool: async () => {
    set({ courtsLoading: true })
    try {
      const res = await api.courtPoolQuery()
      if (res.success) {
        set({
          availableCourts: res.slots.map(mapPoolSlotDTO),
        })
      }
    } catch (e) {
      console.error('Failed to load court pool:', e)
    } finally {
      set({ courtsLoading: false })
    }
  },

  fetchCourts: async () => {
    set({ courtsLoading: true })
    try {
      const res = await api.courtPoolRefresh()
      if (res.success) {
        set({
          availableCourts: res.slots.map(mapPoolSlotDTO),
        })
      }
    } catch (e) {
      console.error('Failed to refresh courts:', e)
    } finally {
      set({ courtsLoading: false })
    }
  },

  fetchTasks: async () => {
    set({ tasksLoading: true })
    try {
      const tasks = await api.listTasks()
      // Filter out cancelled tasks so they don't reappear
      set({ monitorTasks: tasks.filter(t => t.status !== 'cancelled').map(mapTaskDTO) })
    } catch (e) {
      console.error('Failed to fetch tasks:', e)
    } finally {
      set({ tasksLoading: false })
    }
  },

  fetchBookings: async () => {
    set({ bookingsLoading: true })
    try {
      const res = await api.listBookings()
      set({ bookings: res.bookings.map(mapBookingDTO) })
    } catch (e) {
      console.error('Failed to fetch bookings:', e)
    } finally {
      set({ bookingsLoading: false })
    }
  },

  syncBookings: async () => {
    set({ bookingsLoading: true })
    try {
      const res = await api.syncBookings()
      set({ bookings: res.bookings.map(mapBookingDTO) })
      return { success: res.success, synced: res.synced }
    } catch (e) {
      console.error('Failed to sync bookings:', e)
      throw e
    } finally {
      set({ bookingsLoading: false })
    }
  },

  addMonitorTask: async (data) => {
    try {
      const task = await api.createTask(data)
      set((state) => ({
        monitorTasks: [mapTaskDTO(task), ...state.monitorTasks],
      }))
    } catch (e) {
      console.error('Failed to create task:', e)
      throw e
    }
  },

  removeMonitorTask: async (id) => {
    try {
      await api.cancelTask(id)
      set((state) => ({
        monitorTasks: state.monitorTasks.filter((t) => t.id !== id),
      }))
    } catch (e) {
      console.error('Failed to cancel task:', e)
      throw e
    }
  },

  bookCourt: async (court) => {
    try {
      const res = await api.createBooking({
        date: court.date,
        slot: {
          venue_name: court.location,
          time_range: court.time,
          status: 1,
          stock_id: court.stockId,
          place_id: court.placeId,
          price: court.price,
          service_id: court.serviceId,
        },
        service_id: court.serviceId,
      })

      if (res.success) {
        // After successful booking, sync with XJTU to get the latest data
        await get().syncBookings()
      } else {
        throw new Error(res.message || 'Booking failed')
      }
    } catch (e) {
      console.error('Failed to book court:', e)
      throw e
    }
  },

  cancelBooking: async (bookingId) => {
    try {
      await api.cancelBooking(bookingId)
      // After successful cancellation, sync with XJTU to get the latest data
      await get().syncBookings()
    } catch (e) {
      console.error('Failed to cancel booking:', e)
      throw e
    }
  },

  initWebSocket: () => {
    if (get()._wsInitialized) return
    set({ _wsInitialized: true })

    wsClient.connect()
    wsClient.subscribe((msg: WsMessage) => {
      switch (msg.type) {
        case 'task_status': {
          const { task_id, status } = msg.data as { task_id: number; status: string }
          set((state) => ({
            monitorTasks: state.monitorTasks.map((t) =>
              t.id === task_id
                ? { ...t, status: status as MonitorTask['status'] }
                : t
            ),
          }))
          break
        }
        case 'courts_available': {
          const { slots } = msg.data as {
            slots: CourtPoolSlotDTO[]
            updated_at?: string
          }
          set({
            availableCourts: slots.map(mapPoolSlotDTO),
          })
          break
        }
        case 'booking_success': {
          // Refetch bookings and tasks to get latest data
          get().fetchBookings()
          get().fetchTasks()
          break
        }
      }
    })
  },
}))
