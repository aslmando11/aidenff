"""Downloads with retries and an optional local cache (.pipeline-cache/)."""
import os
import time
from pathlib import Path

import pandas as pd
import requests

REPO = Path(__file__).resolve().parent.parent
CACHE_DIR = Path(os.environ.get("PIPELINE_CACHE", REPO / ".pipeline-cache"))
CACHE_HOURS = float(os.environ.get("PIPELINE_CACHE_HOURS", "0"))  # 0 = always download fresh
NFLVERSE = "https://github.com/nflverse/nflverse-data/releases/download"
NFLDATA_GAMES = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
DP_PLAYERIDS = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"

session = requests.Session()
session.headers["User-Agent"] = "AidenFF-data-pipeline/1.0"
if os.environ.get("REQUESTS_CA_BUNDLE") is None and Path("/root/.ccr/ca-bundle.crt").exists():
    session.verify = "/root/.ccr/ca-bundle.crt"

status = {}


def log(msg):
    print(f"[pipeline] {msg}", flush=True)


def nflverse(tag, filename):
    return f"{NFLVERSE}/{tag}/{filename}"


def download(url, name, timeout=180, retries=3):
    """Return a local Path for url, or None if it could not be downloaded."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / name
    if CACHE_HOURS > 0 and path.exists() and (time.time() - path.stat().st_mtime) < CACHE_HOURS * 3600:
        return path
    last = None
    for attempt in range(retries):
        try:
            with session.get(url, timeout=timeout, stream=True) as r:
                if r.status_code == 404:
                    log(f"not found: {url}")
                    return None
                r.raise_for_status()
                tmp = path.with_suffix(path.suffix + ".part")
                with open(tmp, "wb") as fh:
                    for chunk in r.iter_content(1 << 16):
                        fh.write(chunk)
                tmp.replace(path)
                return path
        except Exception as err:  # noqa: BLE001 - network errors of any kind
            last = err
            time.sleep(2 * (attempt + 1))
    log(f"download failed: {url} ({last})")
    return path if path.exists() else None


def read_csv(url, name, **kw):
    path = download(url, name)
    if path is None:
        return None
    try:
        return pd.read_csv(path, low_memory=False, **kw)
    except Exception as err:  # noqa: BLE001
        log(f"could not read {name}: {err}")
        return None


def get_json(url, timeout=60, retries=3, params=None):
    last = None
    for attempt in range(retries):
        try:
            r = session.get(url, timeout=timeout, params=params)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.json()
        except Exception as err:  # noqa: BLE001
            last = err
            time.sleep(1.5 * (attempt + 1))
    log(f"request failed: {url} ({last})")
    return None
