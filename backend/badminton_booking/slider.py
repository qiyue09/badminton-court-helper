"""Slider captcha helper utilities."""
from __future__ import annotations

import base64
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from random import choice, randint
from typing import List, Tuple

import cv2
import numpy as np
from numpy.typing import NDArray

TEMPLATE_DIR = Path(__file__).resolve().parent / "shadow"


def _load_templates() -> List[NDArray[np.uint8]]:
    templates: List[NDArray[np.uint8]] = []
    for idx in range(1, 7):
        path = TEMPLATE_DIR / f"shadow_part{idx}.png"
        if not path.exists():
            continue
        img = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        if img is not None:
            templates.append(img)
    if not templates:
        raise FileNotFoundError(
            f"Missing slider templates under {TEMPLATE_DIR}."
        )
    return templates


TEMPLATES = _load_templates()


@dataclass
class SliderCaptcha:
    bg_image_b64: str
    start_time_iso: str
    captcha_id: str


@dataclass
class SliderSolution:
    yzm_payload: str
    offset: int
    confidence: float


def base64_to_cv2_img(base64_data: str) -> NDArray[np.uint8]:
    img_bytes = base64.b64decode(base64_data)
    img_arr = np.frombuffer(img_bytes, np.uint8)
    return cv2.imdecode(img_arr, cv2.IMREAD_COLOR)


def _match_single(image: NDArray[np.uint8], template: NDArray[np.uint8]) -> Tuple[float, Tuple[int, int]]:
    result = cv2.matchTemplate(image, template, cv2.TM_CCOEFF_NORMED)
    _, max_val, _, max_loc = cv2.minMaxLoc(result)
    return max_val, max_loc


def find_offset(image: NDArray[np.uint8]) -> Tuple[int, float]:
    if len(image.shape) == 3:
        image = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    best_conf = -1.0
    best_loc = (0, 0)
    for tpl in TEMPLATES:
        conf, loc = _match_single(image, tpl)
        if conf > best_conf:
            best_conf = conf
            best_loc = loc
    raw_x = best_loc[0]
    scaled_x = int((raw_x / 590) * 260)
    return scaled_x, float(best_conf)


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def build_track(target_x: int, start_time_iso: str) -> Tuple[List[dict], str]:
    num_points = randint(20, 30)
    if target_x <= 1:
        x_points = [0, target_x]
    else:
        x_points = sorted({0, target_x} | set(np.random.randint(1, target_x, size=num_points - 2)))
    y_points = [0]
    for _ in range(1, len(x_points)):
        delta = choice([-1, 0, 1])
        y_points.append(max(0, min(15, y_points[-1] + delta)))
    t_start = randint(100, 200)
    t_inc = max(5, (randint(350, 450) - t_start) // max(len(x_points), 1))
    times = [t_start + i * t_inc for i in range(len(x_points))]
    start_dt = datetime.strptime(start_time_iso, "%Y-%m-%dT%H:%M:%S.%fZ")
    end_dt = start_dt + timedelta(milliseconds=times[-1])
    end_iso = end_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    track = []
    for x, y, t in zip(x_points, y_points, times):
        track.append({"x": int(x), "y": int(y), "type": "move", "t": int(t)})
    track[0]["type"] = "down"
    track[-1]["type"] = "up"
    return track, end_iso


def solve_slider(cap: SliderCaptcha) -> SliderSolution:
    bg_img = base64_to_cv2_img(cap.bg_image_b64)
    offset, confidence = find_offset(bg_img)
    track, end_time = build_track(offset, cap.start_time_iso)
    payload = {
        "bgImageWidth": 260,
        "bgImageHeight": 0,
        "sliderImageWidth": 0,
        "sliderImageHeight": 159,
        "startSlidingTime": cap.start_time_iso,
        "entSlidingTime": end_time,
        "trackList": track,
    }
    payload_str = json.dumps(payload, ensure_ascii=False)
    yzm = f"{payload_str}synjones{cap.captcha_id}synjoneshttp://202.117.17.144:8071"
    return SliderSolution(yzm_payload=yzm, offset=offset, confidence=confidence)
