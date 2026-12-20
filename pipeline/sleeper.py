"""Sleeper public API: player list (ids, injuries), trending adds/drops and ADP."""
from sources import get_json, log

BASE = "https://api.sleeper.app"


def fetch(season: int):
    """Returns dict with keys players, trending_add, trending_drop, adp, state (any may be None)."""
    out = {"players": None, "trending_add": None, "trending_drop": None, "adp": None, "state": None}
    out["state"] = get_json(f"{BASE}/v1/state/nfl")
    out["players"] = get_json(f"{BASE}/v1/players/nfl", timeout=120)
    out["trending_add"] = get_json(f"{BASE}/v1/players/nfl/trending/add", params={"lookback_hours": 24, "limit": 40})
    out["trending_drop"] = get_json(f"{BASE}/v1/players/nfl/trending/drop", params={"lookback_hours": 24, "limit": 40})
    params = [("season_type", "regular"), ("order_by", "adp_ppr")] + [("position[]", p) for p in ("QB", "RB", "WR", "TE", "K", "DEF")]
    adp = get_json(f"{BASE}/projections/nfl/{season}", params=params, timeout=90)
    if isinstance(adp, list):
        out["adp"] = adp
    if out["players"] is None:
        log("Sleeper player list unavailable; continuing with nflverse data only")
    return out


def merge(players: dict, sl: dict) -> dict:
    """Adds Sleeper ids, live injury status and ADP to our players. Returns a summary."""
    summary = {"matched": 0, "adp": 0, "source": None}
    sp = sl.get("players") or {}
    by_gsis = {}
    for sid, info in sp.items():
        g = (info.get("gsis_id") or "").strip()
        if g:
            by_gsis[g] = sid
    by_sleeper = {p["sleeper_id"]: pid for pid, p in players.items() if p.get("sleeper_id")}
    for pid, p in players.items():
        if p["pos"] == "DEF":
            continue
        sid = p.get("sleeper_id") or by_gsis.get(pid)
        info = sp.get(sid) if sid else None
        if not info:
            continue
        summary["matched"] += 1
        p["sleeper_id"] = sid
        by_sleeper[sid] = pid
        if not p.get("yahoo_id") and info.get("yahoo_id"):
            p["yahoo_id"] = str(info["yahoo_id"])
        if not p.get("espn_id") and info.get("espn_id"):
            p["espn_id"] = str(info["espn_id"])
        status = info.get("injury_status")
        if status:
            from build import norm_injury  # local import avoids a cycle at module load
            p["injury"] = norm_injury(status) or p.get("injury")
            if info.get("injury_body_part"):
                p["injury_detail"] = info["injury_body_part"]
        elif p.get("injury") in ("Questionable", "Doubtful", "Out") and info.get("status") == "Active":
            # Sleeper shows no injury designation right now; trust its live status.
            p["injury"] = None
        if info.get("news_updated"):
            p["news_updated"] = info["news_updated"]
        if info.get("search_rank") and info["search_rank"] < 9999999:
            p["search_rank"] = info["search_rank"]
    adp = sl.get("adp") or []
    for row in adp:
        pid = by_sleeper.get(str(row.get("player_id")))
        st = row.get("stats") or {}
        if not pid:
            continue
        vals = {"PPR": st.get("adp_ppr"), "HALF": st.get("adp_half_ppr"), "STD": st.get("adp_std")}
        vals = {k: round(float(v), 1) for k, v in vals.items() if v and float(v) < 999}
        if vals:
            players[pid]["adp"] = vals
            summary["adp"] += 1
    if summary["adp"]:
        summary["source"] = "sleeper_adp"
    elif any(p.get("search_rank") for p in players.values()):
        summary["source"] = "sleeper_search_rank"
    return summary


def trending(players: dict, sl: dict) -> dict:
    by_sleeper = {p["sleeper_id"]: pid for pid, p in players.items() if p.get("sleeper_id")}
    def conv(rows):
        out = []
        for r in rows or []:
            pid = by_sleeper.get(str(r.get("player_id")))
            if pid:
                out.append({"id": pid, "count": int(r.get("count", 0))})
        return out
    return {"trending_add": conv(sl.get("trending_add")), "trending_drop": conv(sl.get("trending_drop"))}
