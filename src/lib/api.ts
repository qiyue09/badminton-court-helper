/**
 * API client for Badminton Court Helper backend.
 *
 * Provides typed HTTP methods for all REST endpoints
 * and a WebSocket client for real-time status updates.
 */

// ===== Configuration =====

const API_BASE = import.meta.env.VITE_API_BASE || '';

// ===== DTO Interfaces (matching backend Pydantic schemas) =====

export interface CourtSlotDTO {
  venue_name: string;
  time_range: string;
  status: number; // 1: available, 0: unavailable
  stock_id: string;
  place_id: string;
  price: number;
  service_id: string;
}

export interface CourtPoolSlotDTO extends CourtSlotDTO {
  date: string; // YYYY-MM-DD, included by court pool backend
}

export interface MonitorTaskDTO {
  id: number;
  target_date: string;
  time_range_start: string;
  time_range_end: string;
  duration: number;
  location_preference: string;
  flexible: boolean;
  auto_pay: boolean;
  deadline_time: string | null;
  status: string;
  selected_courts: number[];
  created_at: string;
}

export interface BookingDTO {
  id: number;
  date: string;
  time: string;
  location: string;
  source: string;
  status: string;
  price: number | null;
  xjtu_detail_status: number | null; // XJTU detail.status: 1=预订成功, 3=已使用
  booked_at: string;
}

// ===== Request Payloads =====

export interface CreateTaskPayload {
  target_date: string;
  time_range_start: string;
  time_range_end: string;
  duration?: number;
  location_preference?: string;
  flexible?: boolean;
  auto_pay?: boolean;
  deadline_time?: string | null;
  selected_courts?: number[];
}

export interface QueryCourtsPayload {
  date: string;
  service_ids?: string[];
  venues?: string[];
  place_ids?: string[];
  time_after?: string | null;
  time_before?: string | null;
}

export interface CreateBookingPayload {
  task_id?: number | null;
  date: string;
  slot: CourtSlotDTO;
  service_id: string;
}

// ===== HTTP Client =====

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }

  return res.json();
}

export const api = {
  // Health
  health: () =>
    request<{ status: string; service: string }>('/health'),

  // Monitor Tasks
  createTask: (data: CreateTaskPayload) =>
    request<MonitorTaskDTO>('/api/monitor/create', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  cancelTask: (taskId: number) =>
    request<{ success: boolean; message: string }>(`/api/monitor/${taskId}/cancel`, {
      method: 'POST',
    }),

  listTasks: (status?: string) =>
    request<MonitorTaskDTO[]>(
      `/api/monitor/list${status ? `?status=${encodeURIComponent(status)}` : ''}`
    ),

  // Courts
  queryCourts: (data: QueryCourtsPayload) =>
    request<{ success: boolean; slots: CourtSlotDTO[]; message?: string }>(
      '/api/courts/query',
      { method: 'POST', body: JSON.stringify(data) }
    ),

  // Bookings
  createBooking: (data: CreateBookingPayload) =>
    request<{ success: boolean; booking_id?: number; message?: string; order_info?: Record<string, unknown> }>(
      '/api/booking/create',
      { method: 'POST', body: JSON.stringify(data) }
    ),

  listBookings: () =>
    request<{ bookings: BookingDTO[] }>('/api/booking/list'),

  syncBookings: () =>
    request<{ success: boolean; synced: number; bookings: BookingDTO[] }>(
      '/api/booking/sync'
    ),

  cancelBooking: (bookingId: number) =>
    request<{ success: boolean; message: string }>(`/api/booking/${bookingId}/cancel`, {
      method: 'POST',
    }),

  // Court Pool (空场池)
  courtPoolQuery: () =>
    request<{ success: boolean; slots: CourtPoolSlotDTO[]; updated_at: string | null }>(
      '/api/court-pool/query'
    ),

  courtPoolRefresh: () =>
    request<{ success: boolean; slots: CourtPoolSlotDTO[]; updated_at: string | null; message?: string }>(
      '/api/court-pool/refresh',
      { method: 'POST' }
    ),

  // Admin
  adminMigrate: () =>
    request<{ success: boolean; message: string }>('/api/admin/migrate', {
      method: 'POST',
    }),
};

// ===== WebSocket Client =====

export interface WsMessage {
  type: 'task_status' | 'courts_available' | 'booking_success' | 'error';
  data: Record<string, unknown>;
  timestamp?: string;
}

type WsHandler = (msg: WsMessage) => void;

class WsClient {
  private ws: WebSocket | null = null;
  private handlers: Set<WsHandler> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = true;

  connect(userId: number = 1) {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.shouldReconnect = true;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = API_BASE
      ? new URL(API_BASE).host
      : window.location.host;
    const wsUrl = `${protocol}//${host}/ws?user_id=${userId}`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        console.log('[WS] Connected');
      };

      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WsMessage;
          this.handlers.forEach((h) => h(msg));
        } catch {
          console.warn('[WS] Failed to parse message:', ev.data);
        }
      };

      this.ws.onclose = () => {
        console.log('[WS] Disconnected');
        if (this.shouldReconnect) {
          this.reconnectTimer = setTimeout(() => this.connect(userId), 3000);
        }
      };

      this.ws.onerror = () => {
        // onclose will fire after onerror, reconnect is handled there
      };
    } catch {
      console.warn('[WS] Failed to connect');
      if (this.shouldReconnect) {
        this.reconnectTimer = setTimeout(() => this.connect(userId), 3000);
      }
    }
  }

  disconnect() {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  subscribe(handler: WsHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }
}

export const wsClient = new WsClient();
