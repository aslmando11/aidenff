"""AidenFF data pipeline.

Downloads free public data (nflverse + Sleeper), computes fantasy points and
projections, and writes compact JSON files to public/data/.

    python3 pipeline/run.py            # normal run
    PIPELINE_CACHE_HOURS=6 python3 pipeline/run.py   # reuse downloads for local testing

Optional: ODDS_API_KEY (The Odds API free tier) for fresher spreads/totals,
plus ODDS_PROPS=1 for player props. Both are off by default.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build  # noqa: E402
import extras  # noqa: E402
import sleeper  # noqa: E402
from sources import DP_PLAYERIDS, NFLDATA_GAMES, REPO, log, nflverse, read_csv  # noqa: E402
from build import norm_team  # noqa: E402

OUT = Path(os.environ.get("PIPELINE_OUT", REPO / "public" / "data"))
PBP_COLS = ["season_type", "week", "posteam", "yardline_100", "pass_attempt", "rush_attempt", "qb_dropback",
            "receiver_player_id", "rusher_player_id", "two_point_attempt"]


def write(name: str, obj) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    (OUT / name).write_text(text, encoding="utf-8")
    return len(text)


def clean(obj):
    """Replace NaN/inf with None so the JSON is valid."""
    if isinstance(obj, float):
        return None if obj != obj or obj in (float("inf"), float("-inf")) else obj
    if isinstance(obj, dict):
        return {k: clean(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [clean(v) for v in obj]
    return obj


def main() -> int:
    today = date.fromisoformat(os.environ["PIPELINE_TODAY"]) if os.environ.get("PIPELINE_TODAY") else date.today()
    season = build.detect_season(today)
    sources = {}

    games = read_csv(NFLDATA_GAMES, "games.csv")
    stats = read_csv(nflverse("stats_player", f"stats_player_week_{season}.csv"), f"stats_player_week_{season}.csv")
    if stats is None or games is None:
        log(f"No {season} stats yet; trying {season - 1}")
        season -= 1
        stats = read_csv(nflverse("stats_player", f"stats_player_week_{season}.csv"), f"stats_player_week_{season}.csv")
    if stats is None or games is None:
        log("Core data unavailable. Keeping the existing data files.")
        return 0 if (OUT / "meta.json").exists() else 1
    sources["nflverse_stats"] = "ok"

    prev_stats = read_csv(nflverse("stats_player", f"stats_player_week_{season - 1}.csv"), f"stats_player_week_{season - 1}.csv")
    team_stats = read_csv(nflverse("stats_team", f"stats_team_week_{season}.csv"), f"stats_team_week_{season}.csv")
    prev_team = read_csv(nflverse("stats_team", f"stats_team_week_{season - 1}.csv"), f"stats_team_week_{season - 1}.csv")
    roster = read_csv(nflverse("rosters", f"roster_{season}.csv"), f"roster_{season}.csv")
    injuries = read_csv(nflverse("injuries", f"injuries_{season}.csv"), f"injuries_{season}.csv")
    snaps = read_csv(nflverse("snap_counts", f"snap_counts_{season}.csv"), f"snap_counts_{season}.csv")
    pbp = read_csv(nflverse("pbp", f"play_by_play_{season}.csv.gz"), f"play_by_play_{season}.csv.gz", usecols=PBP_COLS)
    idmap = read_csv(DP_PLAYERIDS, "db_playerids.csv")
    for name, df in [("nflverse_rosters", roster), ("nflverse_injuries", injuries), ("nflverse_snaps", snaps),
                     ("nflverse_pbp", pbp), ("nflverse_team_stats", team_stats), ("id_crosswalk", idmap)]:
        sources[name] = "ok" if df is not None else "failed"

    sg = build.season_games(games, season)
    prev_sg = build.season_games(games, season - 1)
    week = build.current_week(sg)
    last_week = int(sg["week"].max()) if not sg.empty else 18
    byes = build.bye_weeks(sg)
    ppg = build.team_ppg(sg, prev_sg)
    log(f"season {season}, current week {week}")

    cur = pd.concat([build.player_lines(stats), build.defense_lines(team_stats, games)], ignore_index=True)
    prev = pd.concat([build.player_lines(prev_stats), build.defense_lines(prev_team, games)], ignore_index=True)
    defense = build.points_allowed(cur, prev)

    players = build.build_players(roster, cur, prev, injuries, idmap, byes, week, season, today)

    sl = sleeper.fetch(season)
    sl_summary = sleeper.merge(players, sl)
    sources["sleeper_players"] = "ok" if sl.get("players") else "failed"
    sources["sleeper_trending"] = "ok" if sl.get("trending_add") is not None else "failed"
    sources["sleeper_adp"] = "ok" if sl_summary["adp"] else ("fallback_search_rank" if sl_summary["source"] else "failed")

    schedule = build.schedule_json(sg)
    odds = extras.fetch_odds(schedule, week)
    sources["odds"] = "ok" if odds else ("off" if not os.environ.get("ODDS_API_KEY") else "failed")
    filled = extras.add_weather(schedule, week, today)
    sources["weather"] = f"ok ({filled} games)" if filled else "none"

    proj_weeks, projections = build.build_projections(players, cur, prev, schedule, week, last_week, defense, ppg)
    snap_map = build.snap_lookup(snaps, players)
    advanced = build.build_advanced(stats, team_stats, pbp, snap_map, players, cur)
    weekly = build.weekly_json(cur, snap_map)

    # Drop deep backups with no projection, no stats and no ADP to keep files small.
    keep = {pid for pid, p in players.items()
            if pid in projections or pid in weekly or p.get("adp") or p["pos"] == "DEF"
            or (p.get("team") and p["status"] in ("ACT", "RES"))}
    for pid in list(players):
        if pid not in keep:
            del players[pid]
    for p in players.values():
        p.pop("pfr_id", None)

    # Injury news: this week's report, most relevant players first.
    news = []
    for pid, p in players.items():
        if p.get("injury") and p["pos"] != "DEF":
            rel = projections.get(pid, {}).get("ros", {}).get("PPR", 0)
            news.append({"id": pid, "name": p["name"], "team": p.get("team"), "pos": p["pos"], "status": p["injury"],
                         "detail": p.get("injury_detail"), "practice": p.get("practice"),
                         "updated": p.get("news_updated"), "rel": rel})
    news.sort(key=lambda n: (-(n["updated"] or 0) / 1e12 if n["updated"] else 0, -n["rel"]))
    news = sorted(news, key=lambda n: -n["rel"])[:80]
    for n in news:
        n.pop("rel", None)

    trend = sleeper.trending(players, sl)
    if odds and odds.get("props"):
        from build import norm_injury  # noqa: F401
        name_to_id = {p["name"].lower(): pid for pid, p in players.items()}
        odds["props"] = {name_to_id[n.lower()]: v for n, v in odds["props"].items() if n.lower() in name_to_id}

    generated = datetime.now(timezone.utc)
    digest = hashlib.sha1(json.dumps([len(players), week, sorted(projections)[:50], generated.isoformat()]).encode()).hexdigest()[:8]
    version = f"{generated:%Y%m%d%H%M}-{digest}"

    files = {
        "players.json": {"version": version, "season": season, "players": sorted(players.values(), key=lambda p: (p["pos"], p["name"]))},
        "projections.json": {"version": version, "season": season, "week": week, "weeks": proj_weeks, "players": projections},
        "schedule.json": {"version": version, "season": season, "current_week": week, "games": schedule, "byes": byes,
                          "team_ppg": {k: round(v, 1) for k, v in ppg.items()}},
        "defense.json": {"version": version, "season": season, **defense},
        "weekly.json": {"version": version, "season": season, "players": weekly},
        "advanced.json": {"version": version, "season": season, "through_week": int(cur["week"].max()) if not cur.empty else 0,
                          "players": advanced},
        "news.json": {"version": version, "items": news},
        "sleeper.json": {"version": version, "adp_source": sl_summary["source"], **trend},
    }
    if odds:
        files["odds.json"] = {"version": version, **odds}
    elif (OUT / "odds.json").exists():
        (OUT / "odds.json").unlink()

    sizes = {}
    for name, obj in files.items():
        sizes[name] = write(name, clean(obj))
    meta = {
        "version": version, "generated_at": generated.isoformat(timespec="seconds"), "season": season,
        "current_week": week, "last_week": last_week, "proj_weeks": proj_weeks,
        "has_odds": bool(odds), "has_props": bool(odds and odds.get("props")),
        "sources": sources, "counts": {"players": len(players), "projections": len(projections), "advanced": len(advanced)},
        "files": sorted(files),
    }
    write("meta.json", meta)
    for name, size in sizes.items():
        log(f"wrote {name} ({size / 1024:.0f} KB)")
    log(f"done: version {version}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
