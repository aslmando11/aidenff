"""Optional extras: game-day weather (Open-Meteo, free, no key) and betting odds
(The Odds API, only when ODDS_API_KEY is set; off by default)."""
import os
from datetime import date, datetime, timedelta

from sources import get_json, log
from teams import STADIUMS, TEAM_NAMES

WMO = {0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle",
       55: "Drizzle", 61: "Rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Snow",
       73: "Snow", 75: "Heavy snow", 77: "Snow", 80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers",
       86: "Snow showers", 95: "Thunderstorms", 96: "Thunderstorms", 99: "Thunderstorms"}


def add_weather(games: list, week: int, today: date) -> int:
    """Adds a 'weather' dict to this week's outdoor games. Returns how many were filled."""
    filled = 0
    for g in games:
        if g["week"] != week or g.get("home_score") is not None:
            continue
        roof = (g.get("roof") or "").lower()
        st = STADIUMS.get(g.get("stadium_id") or "")
        if not st or roof in ("dome", "closed") or (not roof and st[2] in ("dome",)):
            continue
        try:
            day = date.fromisoformat(g["day"])
        except (TypeError, ValueError):
            continue
        if not (today - timedelta(days=1) <= day <= today + timedelta(days=14)):
            continue
        lat, lon, _ = st
        data = get_json("https://api.open-meteo.com/v1/forecast", retries=2, params={
            "latitude": lat, "longitude": lon, "hourly": "temperature_2m,precipitation_probability,wind_speed_10m,weather_code",
            "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "timezone": "America/New_York",
            "start_date": day.isoformat(), "end_date": day.isoformat()})
        if not data or "hourly" not in data:
            continue
        hour = 13
        if g.get("time"):
            try:
                hour = min(23, int(g["time"].split(":")[0]) + 1)
            except ValueError:
                pass
        h = data["hourly"]
        idx = next((i for i, t in enumerate(h.get("time", [])) if t.endswith(f"T{hour:02d}:00")), None)
        if idx is None:
            continue
        g["weather"] = {
            "temp": round(h["temperature_2m"][idx]), "wind": round(h["wind_speed_10m"][idx]),
            "precip": h.get("precipitation_probability", [None] * (idx + 1))[idx],
            "desc": WMO.get(h.get("weather_code", [None] * (idx + 1))[idx], ""),
            "roof": roof or st[2],
        }
        filled += 1
    return filled


def fetch_odds(games: list, week: int):
    """Spreads and totals from The Odds API (needs ODDS_API_KEY). Returns odds dict or None."""
    key = os.environ.get("ODDS_API_KEY", "").strip()
    if not key:
        return None
    data = get_json("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds", retries=2, params={
        "apiKey": key, "regions": "us", "markets": "spreads,totals", "oddsFormat": "american"})
    if not isinstance(data, list):
        log("Odds API request failed; odds stay off")
        return None
    name_to_code = {v: k for k, v in TEAM_NAMES.items()}
    out = {"updated": datetime.utcnow().isoformat(timespec="seconds") + "Z", "games": {}, "props": {}}
    for ev in data:
        home, away = name_to_code.get(ev.get("home_team")), name_to_code.get(ev.get("away_team"))
        if not home or not away:
            continue
        book = (ev.get("bookmakers") or [None])[0]
        if not book:
            continue
        spread = total = None
        for m in book.get("markets", []):
            for o in m.get("outcomes", []):
                if m["key"] == "spreads" and o.get("name") == ev.get("home_team"):
                    spread = -float(o.get("point", 0))  # positive = home favoured, like nflverse
                if m["key"] == "totals" and o.get("name") == "Over":
                    total = float(o.get("point", 0))
        out["games"][f"{away}@{home}"] = {"spread": spread, "total": total, "book": book.get("title")}
    if os.environ.get("ODDS_PROPS", "").strip() == "1":
        out["props"] = fetch_props(key, data, week)
    # Apply fresher lines to this week's schedule.
    for g in games:
        o = out["games"].get(f"{g['away']}@{g['home']}")
        if o and g["week"] == week and o["spread"] is not None and o["total"] is not None:
            g["spread"], g["total"] = o["spread"], o["total"]
            g["home_implied"] = round((o["total"] + o["spread"]) / 2, 1)
            g["away_implied"] = round((o["total"] - o["spread"]) / 2, 1)
            g["odds_source"] = o["book"]
    return out


PROP_MARKETS = {"player_pass_yds": "pass_yds", "player_rush_yds": "rush_yds", "player_reception_yds": "rec_yds",
                "player_receptions": "rec"}


def fetch_props(key: str, events: list, week: int) -> dict:
    """Player prop lines by player name (matched to ids later). Costs extra API credits, so it only runs
    when ODDS_PROPS=1 is set as well as ODDS_API_KEY."""
    props = {}
    for ev in events[:16]:
        data = get_json(f"https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events/{ev.get('id')}/odds",
                        retries=1, params={"apiKey": key, "regions": "us", "oddsFormat": "american",
                                           "markets": ",".join(PROP_MARKETS)})
        if not data:
            continue
        book = (data.get("bookmakers") or [None])[0]
        if not book:
            continue
        for m in book.get("markets", []):
            stat = PROP_MARKETS.get(m.get("key"))
            for o in m.get("outcomes", []):
                if o.get("name") == "Over" and o.get("description"):
                    props.setdefault(o["description"], {})[stat] = o.get("point")
    return props
