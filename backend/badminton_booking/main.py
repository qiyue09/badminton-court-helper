import argparse
import datetime as dt
import json
import os
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

import requests
import smtplib
import ssl
from email.message import EmailMessage
from bs4 import BeautifulSoup
from Crypto.Cipher import PKCS1_v1_5
from Crypto.PublicKey import RSA
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from slider import SliderCaptcha, solve_slider

LOGIN_BASE = "https://login.xjtu.edu.cn"
SPORTS_BASE = "http://202.117.17.144:8080"
PAYMENT_BASE = "http://202.117.1.244:9001"
APP_ID = "com.supwisdom.xjtu"
CLIENT_ID = "f013d6253839a6535934f9258a5e5304"
OS_TYPE = "iOS"
USER_AGENT = "SWSuperApp/1.5.75 (iPhone; iOS 18.7; Scale/3.00)"
DEVICE_ID = os.environ.get("XJTU_DEVICE_ID", "BDF59603-A955-4032-B3DD-59867C5C22B5")
# Default badminton service ID (1F). Users can pass others via CLI.
DEFAULT_SERVICE_ID = "41"
SERVICE_ID_BADMINTON = DEFAULT_SERVICE_ID
DEFAULT_CONFIG_PATH = "config.json"
DEFAULT_TIMEOUT = 8.0
DEFAULT_RETRY_TOTAL = 3
DEFAULT_CAPTCHA_RETRY = 3
DEFAULT_NOTIFY_SMTP_HOST = "smtp.163.com"
DEFAULT_NOTIFY_SMTP_PORT = 465


class LoginError(RuntimeError):
    pass


@dataclass
class NotifySettings:
    smtp_host: str
    smtp_port: int
    sender_email: str
    sender_password: str
    to_email: str

    @property
    def enabled(self) -> bool:
        return bool(self.sender_email and self.sender_password and self.to_email)

    def missing_fields(self) -> List[str]:
        missing: List[str] = []
        if not self.sender_email:
            missing.append("sender_email / XJTU_NOTIFY_SENDER")
        if not self.sender_password:
            missing.append("password / XJTU_NOTIFY_PASSWORD")
        if not self.to_email:
            missing.append("to_email / XJTU_NOTIFY_TO")
        return missing


def _send_email_notification(
    smtp_host: str,
    smtp_port: int,
    sender_email: str,
    sender_password: str,
    to_email: str,
    subject: str,
    body: str,
) -> None:
    msg = EmailMessage()
    msg["From"] = sender_email
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body)

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL(smtp_host, int(smtp_port), context=context, timeout=10) as server:
        server.login(sender_email, sender_password)
        server.send_message(msg)


def _load_notify_settings(notify_cfg: Dict[str, Any]) -> NotifySettings:
    return NotifySettings(
        smtp_host=str(os.environ.get("XJTU_NOTIFY_SMTP_HOST") or notify_cfg.get("smtp_host") or DEFAULT_NOTIFY_SMTP_HOST),
        smtp_port=int(os.environ.get("XJTU_NOTIFY_SMTP_PORT") or notify_cfg.get("smtp_port") or DEFAULT_NOTIFY_SMTP_PORT),
        sender_email=str(os.environ.get("XJTU_NOTIFY_SENDER") or notify_cfg.get("sender_email") or ""),
        sender_password=str(os.environ.get("XJTU_NOTIFY_PASSWORD") or notify_cfg.get("password") or ""),
        to_email=str(os.environ.get("XJTU_NOTIFY_TO") or notify_cfg.get("to_email") or ""),
    )


@dataclass
class CourtSlot:
    venue_name: str
    time_range: str
    status: int
    stock_id: str
    place_id: str
    price: float
    service_id: str

    @property
    def is_available(self) -> bool:
        return self.status == 1


class XJTUClient:
    def __init__(
        self,
        timeout: float = DEFAULT_TIMEOUT,
        retry_total: int = DEFAULT_RETRY_TOTAL,
        use_env_proxy: bool = False,
    ) -> None:
        self.timeout = max(1.0, float(timeout))
        self.retry_total = max(0, int(retry_total))
        self.use_env_proxy = bool(use_env_proxy)
        self.session = requests.Session()
        self.session.trust_env = self.use_env_proxy
        self._configure_session(self.session)
        self.session.headers.update({
            "User-Agent": USER_AGENT,
            "Accept-Language": "zh-CN,zh;q=0.9",
        })
        self.id_token: Optional[str] = None

    def _configure_session(self, sess: requests.Session) -> None:
        retry = Retry(
            total=self.retry_total,
            connect=self.retry_total,
            read=self.retry_total,
            backoff_factor=0.5,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"],
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry)
        sess.mount("http://", adapter)
        sess.mount("https://", adapter)

    def _request(self, method: str, url: str, **kwargs: Any) -> requests.Response:
        kwargs.setdefault("timeout", self.timeout)
        return self.session.request(method, url, **kwargs)

    def _rsa_encrypt(self, text: str, public_key_pem: str) -> str:
        key = RSA.import_key(public_key_pem)
        cipher = PKCS1_v1_5.new(key)
        encrypted = cipher.encrypt(text.encode("utf-8"))
        return "__RSA__" + base64_encode(encrypted)

    def _fetch_public_key(self) -> str:
        resp = self._request("GET", f"{LOGIN_BASE}/token/jwt/publicKey")
        resp.raise_for_status()
        return resp.text

    def _detect_mfa(self, username_enc: str, password_enc: str) -> str:
        payload = {
            "username": username_enc,
            "password": password_enc,
            "deviceId": DEVICE_ID,
            "appId": APP_ID,
        }
        resp = self._request(
            "POST",
            f"{LOGIN_BASE}/token/mfa/detect",
            data=payload,
            headers=self._mobile_headers(),
        )
        data = resp.json()
        if data.get("code") != 0:
            raise LoginError(f"MFA detect failed: {data}")
        return data["data"]["state"]

    def login(self, username: str, password: str) -> str:
        public_key = self._fetch_public_key()
        username_enc = self._rsa_encrypt(username, public_key)
        password_enc = self._rsa_encrypt(password, public_key)
        mfa_state = self._detect_mfa(username_enc, password_enc)

        payload = {
            "username": username_enc,
            "password": password_enc,
            "deviceId": DEVICE_ID,
            "appId": APP_ID,
            "mfaState": mfa_state,
        }
        resp = self._request(
            "POST",
            f"{LOGIN_BASE}/token/password/passwordLogin",
            data=payload,
            headers=self._mobile_headers(),
        )
        data = resp.json()
        if data.get("code") != 0:
            raise LoginError(f"Login failed: {data}")
        self.id_token = data["data"]["idToken"]
        return self.id_token

    def bootstrap_sports_session(self) -> str:
        if not self.id_token:
            raise LoginError("Call login() first")
        params = {
            "response_type": "code",
            "client_id": "1659",
            "redirect_uri": "https://org.xjtu.edu.cn/openplatform/oauth/authorizesw?redirect_uri=http://202.117.17.144:8080/web/cas/oauth2url.html",
            "state": "1234",
        }
        headers = {"x-id-token": self.id_token, "usertoken": self.id_token}
        resp = self._request(
            "GET",
            f"{LOGIN_BASE}/cas/oauth2.0/authorize",
            params=params,
            headers=headers,
            allow_redirects=True,
        )
        resp.raise_for_status()
        for cookie in self.session.cookies:
            if cookie.domain == "202.117.17.144" and cookie.name == "SESSION":
                return cookie.value
        raise RuntimeError("Failed to obtain sports SESSION cookie")

    def get_availability(self, date: dt.date, service_id: str) -> List[CourtSlot]:
        resp = self._request(
            "GET",
            f"{SPORTS_BASE}/web/product/findOkArea.html",
            params={"s_date": date.strftime("%Y-%m-%d"), "serviceid": service_id},
        )
        resp.raise_for_status()
        payload = resp.json()
        slots: List[CourtSlot] = []
        for item in payload.get("object", []):
            stock = item.get("stock", {})
            stock_id = item.get("stockid") or stock.get("stockid") or stock.get("stockid", "")
            slots.append(
                CourtSlot(
                    venue_name=item.get("sname", ""),
                    time_range=stock.get("time_no", ""),
                    status=item.get("status", -1),
                    stock_id=str(stock_id or ""),
                    place_id=str(item.get("id", "")),
                    price=float(stock.get("price", 0)),
                    service_id=service_id,
                )
            )
        return slots

    def search_orders(
        self,
        page: int = 1,
        rows: int = 20,
        status: str = "",
    ) -> List[Dict[str, Any]]:
        """Query user's order list from XJTU sports system.

        Args:
            page: Page number (1-based).
            rows: Number of results per page.
            status: Order status filter ("" for all, "1" pending, "2" completed).

        Returns:
            List of order dicts from the XJTU API.
        """
        resp = self._request(
            "GET",
            f"{SPORTS_BASE}/web/yyuser/searchorder.html",
            params={"page": page, "rows": rows, "status": status},
        )
        resp.raise_for_status()
        return resp.json()

    def fetch_all_orders(self, rows_per_page: int = 20) -> List[Dict[str, Any]]:
        """Fetch all orders by paginating through search_orders()."""
        all_orders: List[Dict[str, Any]] = []
        page = 1
        while True:
            orders = self.search_orders(page=page, rows=rows_per_page)
            if not orders:
                break
            all_orders.extend(orders)
            if len(orders) < rows_per_page:
                break
            page += 1
        return all_orders

    def cancel_order(self, order_id: str) -> Dict[str, Any]:
        """Cancel an order on XJTU sports system.

        Args:
            order_id: The orderid value (NOT the composite orderid-detailid).

        Returns:
            Response dict from XJTU API. result="1" means success.
        """
        resp = self._request(
            "POST",
            f"{SPORTS_BASE}/web/order/delorder.html",
            data={"orderid": str(order_id), "json": "true"},
            headers={
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "X-Requested-With": "XMLHttpRequest",
                "Referer": f"{SPORTS_BASE}/web/yyuser/personal.html",
            },
        )
        resp.raise_for_status()
        return resp.json()

    def fetch_slider_captcha(self) -> SliderCaptcha:
        resp = self._request("GET", f"{SPORTS_BASE}/gen")
        resp.raise_for_status()
        data = resp.json()
        bg_uri = data.get("captcha", {}).get("backgroundImage", "")
        bg_b64 = bg_uri.split(",", 1)[1] if "," in bg_uri else bg_uri
        return SliderCaptcha(bg_b64, _now_iso(), data.get("id", ""))

    def create_order(
        self,
        slots: List[CourtSlot],
        service_id: str = SERVICE_ID_BADMINTON,
        remark: str = "",
        venue_reason: str = "",
    ) -> Dict[str, Any]:
        if not slots:
            raise ValueError("create_order requires at least one slot")
        stockdetail = {slot.stock_id: slot.place_id for slot in slots}
        param = json.dumps(
            {
                "stockdetail": stockdetail,
                "venueReason": venue_reason,
                "fileUrl": "",
                "address": service_id,
                "remark": remark,
            },
            ensure_ascii=False,
        )

        last_data: Optional[Dict[str, Any]] = None
        for attempt in range(1, DEFAULT_CAPTCHA_RETRY + 2):
            t0 = time.monotonic()
            slider = self.fetch_slider_captcha()
            t1 = time.monotonic()
            solution = solve_slider(slider)
            t2 = time.monotonic()
            yzm = solution.yzm_payload or ""
            yzm_len = len(yzm)
            yzm_head = yzm[:80].replace("\n", "\\n")
            yzm_tail = yzm[-80:].replace("\n", "\\n") if yzm_len > 80 else ""

            print(json.dumps(
                {
                    "event": "slider_captcha_prepared",
                    "attempt": attempt,
                    "service_id": service_id,
                    "captcha_id": slider.captcha_id or "",
                    "start_time": slider.start_time_iso,
                    "offset": solution.offset,
                    "confidence": round(float(solution.confidence), 6),
                    "gen_ms": int((t1 - t0) * 1000),
                    "solve_ms": int((t2 - t1) * 1000),
                    "yzm_len": yzm_len,
                },
                ensure_ascii=False
            ))

            t3 = time.monotonic()
            resp = self._request(
                "POST",
                f"{SPORTS_BASE}/web/order/tobook.html",
                data={"param": param, "yzm": yzm, "json": "true"},
            )
            t4 = time.monotonic()
            if resp.status_code != 200:
                raise LoginError(
                    f"Booking failed ({resp.status_code}): {resp.text[:200]}"
                )

            data = resp.json()
            if isinstance(data, dict):
                last_data = data

            pay_info = data.get("object", {}) if isinstance(data, dict) else None
            if pay_info is None or not isinstance(pay_info, dict):
                payload = json.dumps(data, ensure_ascii=False, indent=2)
                message = (data.get("message") if isinstance(data, dict) else "") or ""
                result = (data.get("result") if isinstance(data, dict) else "") or ""

                print(
                    "[!] tobook 失败上下文: "
                    f"attempt={attempt}, "
                    f"service_id={service_id}, "
                    f"captcha_id={slider.captcha_id or '<empty>'}, "
                    f"start={slider.start_time_iso}, "
                    f"offset={solution.offset}, "
                    f"confidence={solution.confidence:.6f}, "
                    f"post_ms={int((t4 - t3) * 1000)}, "
                    f"total_ms={int((t4 - t0) * 1000)}, "
                    f"yzm_len={yzm_len}, "
                    f"yzm_head={yzm_head!r}, "
                    f"yzm_tail={yzm_tail!r}, "
                    f"result={result!r}, "
                    f"message={message!r}"
                )
                print(f"[!] tobook 返回异常 object（None 或非 dict），完整响应:\n{payload}")

                if "验证码" in message and "误" in message and attempt <= DEFAULT_CAPTCHA_RETRY:
                    print(f"[i] Captcha rejected; retrying ({attempt}/{DEFAULT_CAPTCHA_RETRY}) ...")
                    time.sleep(0.3)
                    continue

                raise LoginError(
                    "预约接口返回的 object 无效（None 或非字典），无法解析 orderid；请查看上方完整响应。"
                )

            pay_order_id = pay_info.get("orderid")
            if pay_order_id:
                payment_result = self.pay_for_order(pay_order_id)
                data["payment"] = payment_result
            data["requested_slots"] = [
                {
                    "service_id": slot.service_id,
                    "venue": slot.venue_name,
                    "time": slot.time_range,
                    "stock_id": slot.stock_id,
                    "place_id": slot.place_id,
                }
                for slot in slots
            ]
            return data

        raise LoginError(
            f"验证码连续失败超过重试次数（{DEFAULT_CAPTCHA_RETRY}）；最后一次响应：{last_data}"
        )

    def pay_for_order(self, sports_order_id: str, pay_id: int = 6) -> Dict[str, Any]:
        fields, pay_method = self._fetch_payment_fields(sports_order_id, pay_id)
        payment_session = requests.Session()
        payment_session.trust_env = self.use_env_proxy
        self._configure_session(payment_session)
        payment_session.headers.update({
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Origin": SPORTS_BASE,
            "Referer": f"{SPORTS_BASE}/web/pay/show.html?id={sports_order_id}&&type=sport",
        })
        create_resp = payment_session.post(
            f"{PAYMENT_BASE}/Order/CreateOrder", data=fields, timeout=self.timeout
        )
        create_resp.raise_for_status()
        form_values = _extract_form(create_resp.text, "form1")
        campus_order_id = form_values.get("orderid") or form_values.get("txtorderid")
        if not campus_order_id:
            raise RuntimeError("Failed to extract payment order id")
        payload = {
            "orderid": campus_order_id,
            "payid": pay_method.get("payid") or form_values.get("payid") or "1",
            "param1": pay_method.get("param1") or form_values.get("param1") or "000",
            "passwd": "",
            "paytype": pay_method.get("paytype") or form_values.get("paytype") or "phonep",
            "isnotice": form_values.get("isnotice") or "",
        }
        pay_resp = payment_session.post(
            f"{PAYMENT_BASE}/Pay/CommonMobilePay",
            data=payload,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Origin": PAYMENT_BASE,
                "Referer": f"{PAYMENT_BASE}/Order/CreateOrder",
            },
            timeout=self.timeout,
        )
        pay_resp.raise_for_status()
        return {
            "orderid": campus_order_id,
            "status_code": pay_resp.status_code,
            "response_snippet": pay_resp.text[:500],
        }

    def _fetch_payment_fields(self, sports_order_id: str, pay_id: int) -> tuple[Dict[str, str], Dict[str, str]]:
        resp = self._request(
            "GET",
            f"{SPORTS_BASE}/web/pay/paymentPlatform/showpay.html",
            params={"orderid": sports_order_id, "payid": str(pay_id)},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "Referer": f"{SPORTS_BASE}/web/pay/show.html?id={sports_order_id}&&type=sport",
                "Accept": "text/html, */*; q=0.01",
            },
        )
        resp.raise_for_status()
        fields = _extract_form(resp.text, "form")
        if not fields:
            raise RuntimeError("Failed to parse payment bootstrap form")
        soup = BeautifulSoup(resp.text, "html.parser")
        pay_span = soup.select_one(".payitem span")
        pay_method = {
            "payid": pay_span.get("payid") if pay_span else "",
            "param1": pay_span.get("tag") if pay_span else "",
            "paytype": pay_span.get("intername") if pay_span else "",
        }
        return fields, pay_method

    def _mobile_headers(self, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        headers = {
            "Content-Type": "application/x-www-form-urlencoded",
            "x-device-infos": f"packagename={APP_ID};version=1.5.75;system=iOS",
            "appId": APP_ID,
            "clientId": CLIENT_ID,
            "deviceId": DEVICE_ID,
            "osType": OS_TYPE,
            "User-Agent": USER_AGENT,
        }
        if extra:
            headers.update(extra)
        return headers


def base64_encode(data: bytes) -> str:
    import base64

    return base64.b64encode(data).decode()


def _now_iso() -> str:
    return dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _extract_form(html: str, form_id: str) -> Dict[str, str]:
    soup = BeautifulSoup(html, "html.parser")
    form = soup.find("form", id=form_id)
    outputs: Dict[str, str] = {}
    if not form:
        return outputs
    for field in form.find_all("input"):
        name = field.get("name") or field.get("id")
        if not name:
            continue
        outputs[name] = field.get("value", "")
    return outputs


def load_config(path: str) -> Dict[str, Any]:
    if not os.path.exists(path):
        return {}
    with open(path, "r", encoding="utf-8") as fp:
        data = json.load(fp)
    if not isinstance(data, dict):
        raise ValueError(f"Config file must be a JSON object: {path}")
    return data


def parse_time_point(value: Optional[str]) -> Optional[int]:
    if not value:
        return None
    token = str(value).strip()
    if not token:
        return None
    try:
        hours_str, minutes_str = token.split(":", 1)
        hours = int(hours_str)
        minutes = int(minutes_str)
    except Exception:
        return None
    if hours < 0 or hours > 23 or minutes < 0 or minutes > 59:
        return None
    return hours * 60 + minutes


def parse_time_range(range_str: str) -> Optional[int]:
    try:
        start, _ = range_str.split("-", 1)
        return parse_time_point(start)
    except Exception:
        return None


def parse_time_bounds(range_str: str) -> Optional[Tuple[int, int]]:
    try:
        start, end = range_str.split("-", 1)
        start_min = parse_time_point(start)
        end_min = parse_time_point(end)
        if start_min is None or end_min is None:
            return None
        return start_min, end_min
    except Exception:
        return None


def filter_slots(
    slots: List[CourtSlot],
    venue_keywords: List[str],
    place_ids: List[str],
    time_ranges: List[str],
    time_after: Optional[str],
    time_before: Optional[str],
) -> List[CourtSlot]:
    place_set = set(place_ids)
    time_set = set(time_ranges)
    after_min = parse_time_point(time_after)
    before_min = parse_time_point(time_before)

    def _match(slot: CourtSlot) -> bool:
        if venue_keywords and not any(keyword in slot.venue_name for keyword in venue_keywords):
            return False
        if place_set and slot.place_id not in place_set:
            return False
        if time_set and slot.time_range not in time_set:
            return False
        if after_min is not None or before_min is not None:
            bounds = parse_time_bounds(slot.time_range)
            if not bounds:
                return False
            start_min, end_min = bounds
            if after_min is not None and start_min < after_min:
                return False
            if before_min is not None and end_min > before_min:
                return False
        return True

    return [slot for slot in slots if slot.is_available and _match(slot)]


def select_slots_for_booking(slots: List[CourtSlot], count: int, allow_same_time: bool = False) -> List[CourtSlot]:
    count = max(1, count)
    time_used: set[str] = set()
    sorted_slots = sorted(
        slots,
        key=lambda s: (parse_time_range(s.time_range) or 9999, s.service_id, s.venue_name),
    )
    selected: List[CourtSlot] = []
    for slot in sorted_slots:
        if not allow_same_time and slot.time_range in time_used:
            continue
        selected.append(slot)
        if not allow_same_time:
            time_used.add(slot.time_range)
        if len(selected) >= count:
            break
    return selected


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Query XJTU badminton availability")
    parser.add_argument(
        "--config",
        default=os.environ.get("XJTU_CONFIG", DEFAULT_CONFIG_PATH),
        help=f"Config file path (default: {DEFAULT_CONFIG_PATH})",
    )
    parser.add_argument("--username", default=os.environ.get("XJTU_USERNAME"))
    parser.add_argument("--password", default=os.environ.get("XJTU_PASSWORD"))
    parser.add_argument("--date")
    parser.add_argument("--service-id", help="(legacy) single service ID to query")
    parser.add_argument(
        "--service-ids",
        help="Comma-separated list of service IDs (e.g. '41,42,53') to query",
    )
    parser.add_argument(
        "--venues",
        help="Comma-separated keywords to match desired venue names (e.g. '场地3,场地5')",
    )
    parser.add_argument(
        "--place-ids",
        help="Comma-separated exact place IDs to include (e.g. '4014899,4014900')",
    )
    parser.add_argument(
        "--time-slots",
        help="Comma-separated time ranges to include (e.g. '18:01-19:00,19:01-20:00')",
    )
    parser.add_argument(
        "--time-after",
        help="Include slots starting at or after this time (HH:MM)",
    )
    parser.add_argument(
        "--time-before",
        help="Include slots ending at or before this time (HH:MM)",
    )
    parser.add_argument(
        "--book-count",
        type=int,
        help="Number of matching slots to book",
    )
    parser.set_defaults(book_first=None)
    parser.add_argument(
        "--book-first",
        action="store_true",
        help="Attempt to book the first available slot",
    )
    parser.add_argument(
        "--no-book-first",
        action="store_false",
        dest="book_first",
        help="Disable booking and only query availability",
    )
    parser.add_argument(
        "--poll-interval",
        type=float,
        help="Seconds between availability polls when waiting for slots (default: 60)",
    )
    parser.add_argument(
        "--max-attempts",
        type=int,
        help="Maximum polling attempts before exiting (0 means infinite)",
    )
    parser.set_defaults(allow_same_time=None)
    parser.add_argument(
        "--allow-same-time",
        action="store_true",
        dest="allow_same_time",
        help="Allow booking multiple courts in the same time range",
    )
    parser.add_argument(
        "--disallow-same-time",
        action="store_false",
        dest="allow_same_time",
        help="Require booked courts to use distinct time ranges",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        help=f"HTTP timeout in seconds (default: {DEFAULT_TIMEOUT})",
    )
    parser.add_argument(
        "--retry-total",
        type=int,
        help=f"HTTP retries for transient failures (default: {DEFAULT_RETRY_TOTAL})",
    )
    parser.add_argument(
        "--use-env-proxy",
        action="store_true",
        help="Use HTTP(S)_PROXY from environment (disabled by default)",
    )
    return parser.parse_args()


def split_csv(value: Optional[Any]) -> List[str]:
    if not value:
        return []
    if isinstance(value, list):
        return [str(token).strip() for token in value if str(token).strip()]
    if isinstance(value, tuple):
        return [str(token).strip() for token in value if str(token).strip()]
    return [token.strip() for token in value.split(",") if token.strip()]


def normalize_time_field(value: Optional[Any]) -> Optional[str]:
    if value is None:
        return None
    token = str(value).strip()
    return token or None


def slot_key(slot: CourtSlot) -> Tuple[str, str]:
    return slot.stock_id, slot.place_id


def main() -> None:
    args = parse_args()
    config = load_config(args.config)
    account_cfg = config.get("account", {})
    query_cfg = config.get("query", {})
    booking_cfg = config.get("booking", {})
    notify_cfg = config.get("notify", {}) if isinstance(config.get("notify", {}), dict) else {}
    notify_settings = _load_notify_settings(notify_cfg)

    username = args.username or account_cfg.get("username")
    password = args.password or account_cfg.get("password")
    if not username or not password:
        raise SystemExit("username/password required via args or env vars")

    date_str = args.date or query_cfg.get("date")
    if not date_str:
        raise SystemExit("date required via --date or config file")

    target_date = dt.datetime.strptime(date_str, "%Y-%m-%d").date()
    timeout = args.timeout if args.timeout is not None else float(config.get("network", {}).get("timeout", DEFAULT_TIMEOUT))
    retry_total = args.retry_total if args.retry_total is not None else int(config.get("network", {}).get("retry_total", DEFAULT_RETRY_TOTAL))
    use_env_proxy = bool(args.use_env_proxy or config.get("network", {}).get("use_env_proxy", False))

    if notify_settings.enabled:
        print(f"[i] Email notifications enabled: {notify_settings.to_email} via {notify_settings.smtp_host}:{notify_settings.smtp_port}")
    else:
        missing = ", ".join(notify_settings.missing_fields()) or "notify config"
        print(f"[i] Email notifications disabled: missing {missing}")

    service_ids: List[str] = []

    def try_send_notification(subject: str, body: str) -> None:
        if not notify_settings.enabled:
            return
        try:
            _send_email_notification(
                smtp_host=notify_settings.smtp_host,
                smtp_port=notify_settings.smtp_port,
                sender_email=notify_settings.sender_email,
                sender_password=notify_settings.sender_password,
                to_email=notify_settings.to_email,
                subject=subject,
                body=body,
            )
            print(f"[+] Email notification sent to {notify_settings.to_email}")
        except Exception as exc:
            print(f"[!] Failed to send email notification: {exc}")

    def notify_failure(reason: str) -> None:
        subject = f"[羽毛球预约] 运行失败 {target_date}"
        body = "\n".join([
            f"日期：{target_date}",
            f"服务ID：{', '.join(service_ids) if service_ids else '（未初始化）'}",
            "",
            "失败原因：",
            reason,
        ])
        try_send_notification(subject, body)

    client = XJTUClient(timeout=timeout, retry_total=retry_total, use_env_proxy=use_env_proxy)
    sports_session = ""
    max_login_attempts = max(1, int(config.get("network", {}).get("login_attempts", 3)))
    try:
        for i in range(1, max_login_attempts + 1):
            try:
                print(f"[+] Logging in... (attempt {i}/{max_login_attempts})")
                client.login(username, password)
                print("[+] Obtaining sports SESSION cookie via CAS redirect...")
                sports_session = client.bootstrap_sports_session()
                print(f"[+] SESSION acquired: {sports_session}")
                break
            except requests.RequestException as exc:
                if i >= max_login_attempts:
                    raise SystemExit(f"[!] Network error during login after {max_login_attempts} attempts: {exc}") from exc
                print(f"[!] Network error during login: {exc}. Retrying in 2 seconds...")
                time.sleep(2)

        service_ids = split_csv(args.service_ids or query_cfg.get("service_ids"))
        if not service_ids:
            legacy_ids = split_csv(args.service_id or query_cfg.get("service_id"))
            service_ids = legacy_ids or [str(DEFAULT_SERVICE_ID)]

        venues_filter = split_csv(args.venues or query_cfg.get("venues"))
        place_filter = split_csv(args.place_ids or query_cfg.get("place_ids"))
        time_filter = split_csv(args.time_slots or query_cfg.get("time_slots"))
        time_after_raw = normalize_time_field(args.time_after if args.time_after is not None else query_cfg.get("time_after"))
        time_before_raw = normalize_time_field(args.time_before if args.time_before is not None else query_cfg.get("time_before"))
        if time_after_raw is not None and parse_time_point(time_after_raw) is None:
            raise SystemExit("Invalid time format for --time-after / query.time_after (expected HH:MM)")
        if time_before_raw is not None and parse_time_point(time_before_raw) is None:
            raise SystemExit("Invalid time format for --time-before / query.time_before (expected HH:MM)")
        book_first = args.book_first if args.book_first is not None else bool(booking_cfg.get("book_first", False))
        book_count = args.book_count if args.book_count is not None else int(booking_cfg.get("book_count", 1))
        poll_interval = args.poll_interval if args.poll_interval is not None else float(booking_cfg.get("poll_interval", 60.0))
        max_attempts = args.max_attempts if args.max_attempts is not None else int(booking_cfg.get("max_attempts", 0))
        allow_same_time = (
            args.allow_same_time
            if args.allow_same_time is not None
            else bool(booking_cfg.get("allow_same_time", False))
        )

        def fetch_filtered() -> List[CourtSlot]:
            all_slots: List[CourtSlot] = []
            for service_id in service_ids:
                slots = client.get_availability(target_date, service_id)
                all_slots.extend(slots)
            return filter_slots(all_slots, venues_filter, place_filter, time_filter, time_after_raw, time_before_raw)

        def print_slots(slots_to_print: List[CourtSlot]) -> None:
            print(json.dumps([
                {
                    "service_id": s.service_id,
                    "venue": s.venue_name,
                    "time": s.time_range,
                    "stock_id": s.stock_id,
                    "place_id": s.place_id,
                    "price": s.price,
                }
                for s in slots_to_print
            ], ensure_ascii=False, indent=2))

        if not book_first:
            print(f"[+] Fetching availability for {target_date} (services: {', '.join(service_ids)})")
            filtered_slots = fetch_filtered()
            print_slots(filtered_slots)
            return

        attempt = 0
        remaining = max(1, book_count)
        booked_results: List[Dict[str, Any]] = []
        booked_slot_keys: set[Tuple[str, str]] = set()
        booked_times: set[str] = set()
        while True:
            attempt += 1
            print(f"[+] Attempt #{attempt}: fetching availability for {target_date} (services: {', '.join(service_ids)})")
            filtered_slots = []
            for slot in fetch_filtered():
                if slot_key(slot) in booked_slot_keys:
                    continue
                if not allow_same_time and slot.time_range in booked_times:
                    continue
                filtered_slots.append(slot)
            print_slots(filtered_slots)

            if filtered_slots:
                to_book = select_slots_for_booking(filtered_slots, remaining, allow_same_time=allow_same_time)
                if to_book:
                    print(f"[+] Found {len(to_book)} matching slot(s); booking up to remaining {remaining} ...")
                    grouped_slots: Dict[str, List[CourtSlot]] = {}
                    for slot in to_book:
                        grouped_slots.setdefault(slot.service_id, []).append(slot)
                    for service_id, slots_group in grouped_slots.items():
                        if remaining <= 0:
                            break
                        print(f"    - Booking service {service_id} with {len(slots_group)} slot(s) in one request:")
                        for slot in slots_group:
                            print(f"      * {slot.venue_name} {slot.time_range} (stock {slot.stock_id})")
                        booked_results.append(client.create_order(slots_group, service_id))
                        for slot in slots_group:
                            booked_slot_keys.add(slot_key(slot))
                            if not allow_same_time:
                                booked_times.add(slot.time_range)
                        remaining -= len(slots_group)
                    if booked_results:
                        print(json.dumps(booked_results, ensure_ascii=False, indent=2))
                    if remaining <= 0:
                        print("[+] Desired number of bookings completed.")
                        order_ids: List[str] = []
                        slot_lines: List[str] = []
                        for r in booked_results:
                            if not isinstance(r, dict):
                                continue
                            obj = r.get("object") if isinstance(r.get("object"), dict) else {}
                            oid = obj.get("orderid") if isinstance(obj, dict) else None
                            if oid:
                                order_ids.append(str(oid))
                            for s in r.get("requested_slots") or []:
                                if not isinstance(s, dict):
                                    continue
                                slot_lines.append(
                                    f"- {s.get('service_id','')} {s.get('venue','')} {s.get('time','')} (stock {s.get('stock_id','')})"
                                )

                        subject = f"[羽毛球预约] 下单成功 {target_date} 共{len(booked_results)}单"
                        body = "\n".join([
                            f"日期：{target_date}",
                            f"服务ID：{', '.join(service_ids)}",
                            f"订单号：{', '.join(order_ids) if order_ids else '（未解析到）'}",
                            "",
                            "场地：",
                            *slot_lines,
                        ])
                        try_send_notification(subject, body)
                        break
                    print(f"[-] Need {remaining} more slot(s); continuing to poll ...")
                else:
                    print("[-] Matching slots exist but violate current time-range constraint; waiting...")
            else:
                print("[-] No matching slots currently available; waiting...")

            if max_attempts and attempt >= max_attempts:
                reason = f"达到最大轮询次数 {max_attempts}，仍未完成预约。"
                print(f"[!] {reason}")
                notify_failure(reason)
                break
            print(f"[i] Sleeping for {poll_interval} seconds before next attempt ...")
            time.sleep(max(1.0, poll_interval))
    except SystemExit as exc:
        message = str(exc)
        if message:
            print(message)
            notify_failure(message)
        raise
    except Exception as exc:
        message = f"{type(exc).__name__}: {exc}"
        print(f"[!] Unhandled error: {message}")
        notify_failure(message)
        raise


if __name__ == "__main__":
    main()
