"""
空场池服务 —— 捡漏页面的实时空场模块
====================================

功能概述:
  服务启动后自动在后台轮询（默认每 2 分钟），查询未来 4 天的羽毛球空场数据，
  结果缓存在内存中。前端通过 HTTP 接口获取缓存数据，也可通过 WebSocket 实时接收推送。

数据源:
  直接请求交大体院系统 findOkArea.html 接口，无需登录。

对外接口:
  court_pool.get_cached_slots()   → 返回内存中的空场列表
  court_pool.refresh_now()        → 触发一次即时查询并返回结果
  court_pool.start()              → 启动后台轮询（lifespan 中调用）
  court_pool.stop()               → 停止后台轮询（lifespan 中调用）
"""

import asyncio
import datetime as dt
import logging
from dataclasses import dataclass, asdict
from typing import List, Dict, Any, Optional, Tuple

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

logger = logging.getLogger(__name__)

# ===== 常量配置 =====

# 交大体院系统地址
SPORTS_BASE = "http://202.117.17.144:8080"

# 查询的服务 ID（41=羽毛球一楼, 42=羽毛球二楼）
SERVICE_IDS = ["41", "42"]

# 轮询间隔（秒），默认 2 分钟
POLL_INTERVAL = 120

# 查询未来几天的数据
QUERY_DAYS_AHEAD = 4

# 请求超时（秒）
REQUEST_TIMEOUT = 15

# 移动端 User-Agent（与原始爬虫一致，避免被拦截）
USER_AGENT = "SWSuperApp/1.5.75 (iPhone; iOS 18.7; Scale/3.00)"


# ===== 数据结构 =====

@dataclass
class CourtSlot:
    """场地时段数据，比原始爬虫多一个 date 字段。"""
    date: str           # YYYY-MM-DD
    venue_name: str     # 场地名称，如 "场地3"
    time_range: str     # 时间段，如 "18:00-19:00"
    status: int         # 1=可用, 其他=不可用
    stock_id: str       # 库存 ID（下单用）
    place_id: str       # 场地 ID（下单用）
    price: float        # 价格
    service_id: str     # 服务 ID（"41" 或 "42"）

    @property
    def is_available(self) -> bool:
        return self.status == 1


# ===== 过滤函数 =====

def _parse_time_point(time_str: str) -> Optional[int]:
    """将 HH:MM 解析为从 0:00 起的分钟数。"""
    try:
        parts = time_str.strip().split(":")
        return int(parts[0]) * 60 + int(parts[1])
    except Exception:
        return None


def _parse_time_bounds(range_str: str) -> Optional[Tuple[int, int]]:
    """将 'HH:MM-HH:MM' 解析为 (起始分钟, 结束分钟)。"""
    try:
        start, end = range_str.split("-", 1)
        s = _parse_time_point(start)
        e = _parse_time_point(end)
        if s is None or e is None:
            return None
        return s, e
    except Exception:
        return None


def filter_slots(
    slots: List[CourtSlot],
    venue_keywords: Optional[List[str]] = None,
    place_ids: Optional[List[str]] = None,
    time_ranges: Optional[List[str]] = None,
    time_after: Optional[str] = None,
    time_before: Optional[str] = None,
) -> List[CourtSlot]:
    """
    过滤场地列表，只保留可用且满足条件的场地。

    参数:
      slots:           原始场地列表
      venue_keywords:  场馆名称关键词（任一匹配即可）
      place_ids:       指定场地 ID
      time_ranges:     指定时间段（精确匹配）
      time_after:      开始时间下限 (HH:MM)
      time_before:     结束时间上限 (HH:MM)
    """
    place_set = set(place_ids) if place_ids else set()
    time_set = set(time_ranges) if time_ranges else set()
    after_min = _parse_time_point(time_after) if time_after else None
    before_min = _parse_time_point(time_before) if time_before else None

    def _match(slot: CourtSlot) -> bool:
        if venue_keywords and not any(kw in slot.venue_name for kw in venue_keywords):
            return False
        if place_set and slot.place_id not in place_set:
            return False
        if time_set and slot.time_range not in time_set:
            return False
        if after_min is not None or before_min is not None:
            bounds = _parse_time_bounds(slot.time_range)
            if not bounds:
                return False
            start_min, end_min = bounds
            if after_min is not None and start_min < after_min:
                return False
            if before_min is not None and end_min > before_min:
                return False
        return True

    return [s for s in slots if s.is_available and _match(s)]


# ===== 核心服务 =====

class CourtPoolService:
    """
    空场池服务。

    在服务启动时调用 start()，会自动在后台每隔 POLL_INTERVAL 秒
    查询未来 QUERY_DAYS_AHEAD 天的空场数据，结果缓存在内存中。
    """

    def __init__(self):
        self._session: requests.Session = self._create_session()
        self._cached_slots: List[Dict[str, Any]] = []
        self._task: Optional[asyncio.Task] = None
        self._last_update: Optional[dt.datetime] = None

    # ---------- 公开接口 ----------

    def get_cached_slots(self) -> List[Dict[str, Any]]:
        """返回内存中缓存的空场列表（只读副本）。"""
        return list(self._cached_slots)

    def get_last_update_time(self) -> Optional[dt.datetime]:
        """返回最后一次成功查询的时间。"""
        return self._last_update

    async def refresh_now(self) -> List[Dict[str, Any]]:
        """立即执行一次查询，更新缓存并返回结果。"""
        slots = await asyncio.to_thread(self._query_all_days)
        self._cached_slots = slots
        self._last_update = dt.datetime.now()
        logger.info(f"[CourtPool] 手动刷新完成，共 {len(slots)} 个空场")
        return slots

    async def start(self):
        """启动后台轮询任务（在 lifespan startup 中调用）。"""
        if self._task and not self._task.done():
            logger.warning("[CourtPool] 轮询已在运行")
            return
        self._task = asyncio.create_task(self._polling_loop())
        logger.info(f"[CourtPool] 轮询已启动，间隔 {POLL_INTERVAL}s，查询未来 {QUERY_DAYS_AHEAD} 天")

    async def stop(self):
        """停止后台轮询任务（在 lifespan shutdown 中调用）。"""
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        logger.info("[CourtPool] 轮询已停止")

    # ---------- 后台轮询 ----------

    async def _polling_loop(self):
        """后台轮询循环，每 POLL_INTERVAL 秒查询一次。"""
        logger.info("[CourtPool] 开始首次查询...")
        while True:
            try:
                slots = await asyncio.to_thread(self._query_all_days)
                old_count = len(self._cached_slots)
                self._cached_slots = slots
                self._last_update = dt.datetime.now()

                if slots:
                    logger.info(
                        f"[CourtPool] 查询完成: {len(slots)} 个空场 "
                        f"(上次 {old_count} 个)"
                    )
                    # 通过 WebSocket 推送给所有在线用户
                    await self._notify_ws(slots)
                else:
                    logger.info("[CourtPool] 查询完成: 当前无空场")

            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"[CourtPool] 轮询出错: {e}", exc_info=True)

            # 等待下一次轮询（可被 cancel 中断）
            await asyncio.sleep(POLL_INTERVAL)

    # ---------- HTTP 查询 ----------

    def _query_all_days(self) -> List[Dict[str, Any]]:
        """查询未来 QUERY_DAYS_AHEAD 天所有空场（同步方法，在线程池中运行）。"""
        today = dt.date.today()
        all_slots: List[CourtSlot] = []

        for day_offset in range(QUERY_DAYS_AHEAD):
            target_date = today + dt.timedelta(days=day_offset)
            for service_id in SERVICE_IDS:
                try:
                    slots = self._query_availability(target_date, service_id)
                    all_slots.extend(slots)
                except Exception as e:
                    logger.warning(
                        f"[CourtPool] 查询 {target_date} service={service_id} 失败: {e}"
                    )

        # 只保留可用场地
        available = filter_slots(all_slots)
        return [self._slot_to_dict(s) for s in available]

    def _query_availability(self, date: dt.date, service_id: str) -> List[CourtSlot]:
        """
        直接请求 findOkArea.html 查询某日某服务的场地数据。
        无需登录，只需一个轻量 HTTP GET。
        """
        resp = self._session.get(
            f"{SPORTS_BASE}/web/product/findOkArea.html",
            params={
                "s_date": date.strftime("%Y-%m-%d"),
                "serviceid": service_id,
            },
            timeout=REQUEST_TIMEOUT,
        )
        resp.raise_for_status()
        payload = resp.json()

        slots: List[CourtSlot] = []
        for item in payload.get("object", []):
            stock = item.get("stock", {})
            stock_id = (
                item.get("stockid")
                or stock.get("stockid", "")
            )
            slots.append(CourtSlot(
                date=date.strftime("%Y-%m-%d"),
                venue_name=item.get("sname", ""),
                time_range=stock.get("time_no", ""),
                status=item.get("status", -1),
                stock_id=str(stock_id),
                place_id=str(item.get("id", "")),
                price=float(stock.get("price", 0)),
                service_id=service_id,
            ))
        return slots

    # ---------- 辅助方法 ----------

    async def _notify_ws(self, slots: List[Dict[str, Any]]):
        """通过 WebSocket 广播空场数据给所有用户。"""
        try:
            from app.services.ws import ws_manager
            await ws_manager.broadcast_all({
                "type": "courts_available",
                "data": {
                    "slots": slots,
                    "updated_at": dt.datetime.now().isoformat(),
                },
            })
        except Exception as e:
            logger.warning(f"[CourtPool] WebSocket 推送失败: {e}")

    @staticmethod
    def _create_session() -> requests.Session:
        """创建轻量 HTTP Session，仅设置必要的重试和 UA，不涉及登录。"""
        sess = requests.Session()
        sess.trust_env = False

        # 自动重试（应对偶发的 5xx / 网络抖动）
        retry = Retry(
            total=2,
            connect=2,
            read=2,
            backoff_factor=0.5,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=["GET"],
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry)
        sess.mount("http://", adapter)
        sess.mount("https://", adapter)

        sess.headers.update({
            "User-Agent": USER_AGENT,
            "Accept-Language": "zh-CN,zh;q=0.9",
        })
        return sess

    @staticmethod
    def _slot_to_dict(slot: CourtSlot) -> Dict[str, Any]:
        return asdict(slot)


# ===== 单例 =====
court_pool = CourtPoolService()
