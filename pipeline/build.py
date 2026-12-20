"""Turns raw nflverse tables into AidenFF's compact data files."""
from __future__ import annotations

import math
from datetime import date

import numpy as np
import pandas as pd

from scoring import VALUES, pa_tier
from teams import STADIUMS, TEAM_IDS, TEAM_NAMES, norm_team

FANTASY_POS = ["QB", "RB", "WR", "TE", "K"]
COLUMN_MAP = {
    "pass_att": "attempts", "pass_cmp": "completions", "pass_yds": "passing_yards", "pass_td": "passing_tds",
    "pass_int": "passing_interceptions", "pass_2pt": "passing_2pt_conversions", "pass_fd": "passing_first_downs",
    "rush_att": "carries", "rush_yds": "rushing_yards", "rush_td": "rushing_tds", "rush_2pt": "rushing_2pt_conversions",
    "rush_fd": "rushing_first_downs", "rec": "receptions", "tgt": "targets", "rec_yds": "receiving_yards",
    "rec_td": "receiving_tds", "rec_2pt": "receiving_2pt_conversions", "rec_fd": "receiving_first_downs",
    "st_td": "special_teams_tds", "fg_0_19": "fg_made_0_19", "fg_20_29": "fg_made_20_29", "fg_30_39": "fg_made_30_39",
    "fg_40_49": "fg_made_40_49", "fg_miss": "fg_missed", "pat_made": "pat_made", "pat_miss": "pat_missed",
}
PLAYER_KEYS = list(COLUMN_MAP) + ["fg_50p", "fum_lost"]
DEF_KEYS = ["def_sack", "def_int", "def_fr", "def_td", "def_safety", "def_block", "def_ret_td",
            "pa_0", "pa_1_6", "pa_7_13", "pa_14_20", "pa_21_27", "pa_28_34", "pa_35p"]
ALL_KEYS = PLAYER_KEYS + DEF_KEYS

INJ_NOW = {"Out": 0.0, "IR": 0.0, "PUP": 0.0, "Suspended": 0.0, "NFI": 0.0, "Doubtful": 0.25, "Questionable": 0.9}
INJ_LATER = {"Out": 0.85, "IR": 0.25, "PUP": 0.3, "Suspended": 0.5, "NFI": 0.3, "Doubtful": 0.97, "Questionable": 1.0}
DECAY = 0.88          # weight multiplier per game further back
PRIOR_SEASON = 0.55   # extra weight multiplier for last season's games


def detect_season(today: date) -> int:
    return today.year if today.month >= 6 else today.year - 1


def norm_injury(s) -> str | None:
    if s is None or (isinstance(s, float) and math.isnan(s)):
        return None
    t = str(s).strip()
    low = t.lower()
    if not low or low in ("nan", "none", "active", "na"):
        return None
    if low.startswith("q"):
        return "Questionable"
    if low.startswith("doubt"):
        return "Doubtful"
    if low.startswith("out") or low == "o":
        return "Out"
    if "reserve" in low or low.startswith("ir"):
        return "IR"
    if low.startswith("pup"):
        return "PUP"
    if low.startswith("sus"):
        return "Suspended"
    if low.startswith("nfi"):
        return "NFI"
    if low.startswith("dnr") or "covid" in low:
        return "Out"
    return t


def num(x, default=0.0):
    try:
        v = float(x)
        return default if math.isnan(v) else v
    except (TypeError, ValueError):
        return default


def r3(x):
    return round(float(x), 3)


# ---------------------------------------------------------------------------
# Weekly stat lines and fantasy points
# ---------------------------------------------------------------------------

def add_points(df: pd.DataFrame) -> pd.DataFrame:
    for fmt, vals in VALUES.items():
        keys = [k for k in vals if vals[k] and k in df.columns]
        df[fmt.lower()] = df[keys].to_numpy(dtype=float) @ np.array([vals[k] for k in keys], dtype=float)
    return df


def player_lines(stats: pd.DataFrame | None) -> pd.DataFrame:
    if stats is None or stats.empty:
        return pd.DataFrame(columns=["player_id", "season", "week", "team", "opp", "pos"] + ALL_KEYS)
    s = stats[stats["season_type"] == "REG"].copy()
    s["position"] = s["position"].replace({"FB": "RB", "HB": "RB"})
    s = s[s["position"].isin(FANTASY_POS)]
    s = s.fillna({c: 0 for c in s.columns if s[c].dtype != object})
    out = pd.DataFrame({
        "player_id": s["player_id"], "season": s["season"].astype(int), "week": s["week"].astype(int),
        "team": s["team"].map(norm_team), "opp": s["opponent_team"].map(norm_team), "pos": s["position"],
        "name": s["player_display_name"],
    })
    for key, col in COLUMN_MAP.items():
        out[key] = s[col].astype(float) if col in s.columns else 0.0
    out["fg_50p"] = s.get("fg_made_50_59", 0).astype(float) + s.get("fg_made_60_", 0).astype(float)
    out["fum_lost"] = (s.get("rushing_fumbles_lost", 0) + s.get("receiving_fumbles_lost", 0) + s.get("sack_fumbles_lost", 0)).astype(float)
    for k in DEF_KEYS:
        out[k] = 0.0
    return add_points(out.reset_index(drop=True))


def points_against(games: pd.DataFrame) -> dict:
    """(season, week, team) -> points scored by the opponent."""
    pa = {}
    done = games.dropna(subset=["home_score", "away_score"])
    for g in done.itertuples():
        pa[(int(g.season), int(g.week), norm_team(g.home_team))] = float(g.away_score)
        pa[(int(g.season), int(g.week), norm_team(g.away_team))] = float(g.home_score)
    return pa


def defense_lines(team_stats: pd.DataFrame | None, games: pd.DataFrame) -> pd.DataFrame:
    if team_stats is None or team_stats.empty:
        return pd.DataFrame(columns=["player_id", "season", "week", "team", "opp", "pos"] + ALL_KEYS)
    t = team_stats[team_stats["season_type"] == "REG"].copy().fillna(0)
    pa = points_against(games)
    rows = []
    for r in t.itertuples():
        team = norm_team(r.team)
        key = (int(r.season), int(r.week), team)
        if key not in pa:
            continue
        line = {k: 0.0 for k in ALL_KEYS}
        line.update({
            "def_sack": num(r.def_sacks), "def_int": num(r.def_interceptions), "def_fr": num(r.fumble_recovery_opp),
            "def_td": num(r.def_tds), "def_safety": num(r.def_safeties),
            "def_block": num(r.def_fg_blocks) + num(r.def_punt_blocks) + num(getattr(r, "def_pat_blocks", 0)),
            "def_ret_td": num(r.special_teams_tds),
        })
        line[pa_tier(pa[key])] = 1.0
        line.update({"player_id": f"DEF-{team}", "season": key[0], "week": key[1], "team": team,
                     "opp": norm_team(r.opponent_team), "pos": "DEF", "name": TEAM_NAMES.get(team, team), "pa": pa[key]})
        rows.append(line)
    return add_points(pd.DataFrame(rows))


# ---------------------------------------------------------------------------
# Schedule, byes, team scoring, vegas lines
# ---------------------------------------------------------------------------

def season_games(games: pd.DataFrame, season: int) -> pd.DataFrame:
    g = games[(games["season"] == season) & (games["game_type"] == "REG")].copy()
    g["home_team"] = g["home_team"].map(norm_team)
    g["away_team"] = g["away_team"].map(norm_team)
    return g


def current_week(sg: pd.DataFrame) -> int:
    unplayed = sg[sg["home_score"].isna()]
    if unplayed.empty:
        return int(sg["week"].max()) if not sg.empty else 1
    return int(unplayed["week"].min())


def bye_weeks(sg: pd.DataFrame) -> dict:
    byes = {}
    weeks = sorted(sg["week"].unique())
    for team in TEAM_NAMES:
        played = set(sg.loc[(sg["home_team"] == team) | (sg["away_team"] == team), "week"])
        for w in weeks:
            if w not in played:
                byes[team] = int(w)
                break
    return byes


def team_ppg(sg: pd.DataFrame, prev: pd.DataFrame | None = None) -> dict:
    done = sg.dropna(subset=["home_score"])
    if len(done) < 32 and prev is not None:
        done = pd.concat([prev.dropna(subset=["home_score"]), done])
    pts = {}
    for t in TEAM_NAMES:
        scored = pd.concat([done.loc[done["home_team"] == t, "home_score"], done.loc[done["away_team"] == t, "away_score"]])
        pts[t] = float(scored.mean()) if len(scored) else 22.0
    return pts


def schedule_json(sg: pd.DataFrame) -> list:
    out = []
    for g in sg.sort_values(["week", "gameday", "gametime"]).itertuples():
        spread = num(g.spread_line, None)
        total = num(g.total_line, None)
        sid = g.stadium_id if isinstance(g.stadium_id, str) else None
        roof = g.roof if isinstance(g.roof, str) else (STADIUMS.get(sid, (0, 0, None))[2] if sid else None)
        item = {
            "id": g.game_id, "week": int(g.week), "day": g.gameday, "time": g.gametime if isinstance(g.gametime, str) else None,
            "away": g.away_team, "home": g.home_team,
            "away_score": None if pd.isna(g.away_score) else int(g.away_score),
            "home_score": None if pd.isna(g.home_score) else int(g.home_score),
            "spread": spread, "total": total, "roof": roof, "stadium": g.stadium if isinstance(g.stadium, str) else None,
            "stadium_id": sid,
        }
        if spread is not None and total is not None:
            item["home_implied"] = round((total + spread) / 2, 1)
            item["away_implied"] = round((total - spread) / 2, 1)
        out.append(item)
    return out


# ---------------------------------------------------------------------------
# Matchup strength: fantasy points allowed by each defense to each position
# ---------------------------------------------------------------------------

def points_allowed(lines: pd.DataFrame, prev_lines: pd.DataFrame | None = None) -> dict:
    df = lines
    if df["week"].nunique() < 3 and prev_lines is not None and not prev_lines.empty:
        df = pd.concat([prev_lines, lines])
    by = df.groupby(["opp", "pos", "season", "week"])["ppr"].sum().reset_index()
    avg = by.groupby(["opp", "pos"])["ppr"].mean()
    league = by.groupby("pos")["ppr"].mean().to_dict()
    allowed = {}
    for team in TEAM_NAMES:
        allowed[team] = {}
        for pos in FANTASY_POS + ["DEF"]:
            raw = float(avg.get((team, pos), league.get(pos, 0.0)))
            allowed[team][pos] = round(0.8 * raw + 0.2 * league.get(pos, raw), 2)
    ranks = {t: {} for t in TEAM_NAMES}
    for pos in FANTASY_POS + ["DEF"]:
        order = sorted(TEAM_NAMES, key=lambda t: -allowed[t][pos])
        for i, t in enumerate(order):
            ranks[t][pos] = i + 1  # 1 = gives up the most points (easiest matchup)
    return {"allowed": allowed, "avg": {k: round(v, 2) for k, v in league.items()}, "ranks": ranks}


# ---------------------------------------------------------------------------
# Players
# ---------------------------------------------------------------------------

def build_players(roster, cur_lines, prev_lines, injuries, idmap, byes, cur_week, season, today):
    have_stats = set(cur_lines["player_id"]) | set(prev_lines["player_id"]) if prev_lines is not None else set(cur_lines["player_id"])
    recent = set(cur_lines.loc[cur_lines["week"] >= cur_week - 3, "player_id"])
    players = {}
    if roster is not None and not roster.empty:
        r = roster.copy()
        r["position"] = r["position"].replace({"FB": "RB", "HB": "RB"})
        r = r[r["position"].isin(FANTASY_POS) & r["gsis_id"].notna()]
        r = r.sort_values("week").drop_duplicates("gsis_id", keep="last")
        for p in r.itertuples():
            st = str(p.status)
            pid = p.gsis_id
            if st in ("RET",) or (st == "DEV" and pid not in have_stats):
                continue
            if st in ("CUT", "TRD", "TRC", "TRT") and pid not in recent:
                continue
            team = norm_team(p.team) if st not in ("CUT", "TRD", "TRC", "TRT") else None
            age = None
            if isinstance(p.birth_date, str) and len(p.birth_date) >= 10:
                try:
                    bd = date.fromisoformat(p.birth_date[:10])
                    age = round((today - bd).days / 365.25, 1)
                except ValueError:
                    pass
            def sid(v):
                if v is None or (isinstance(v, float) and math.isnan(v)):
                    return None
                s = str(v).strip()
                return s[:-2] if s.endswith(".0") else (s or None)
            players[pid] = {
                "id": pid, "name": p.full_name, "pos": p.position, "team": team, "status": st,
                "age": age, "exp": None if pd.isna(p.years_exp) else int(p.years_exp),
                "number": None if pd.isna(p.jersey_number) else int(p.jersey_number),
                "headshot": p.headshot_url if isinstance(p.headshot_url, str) else None,
                "sleeper_id": sid(p.sleeper_id), "yahoo_id": sid(p.yahoo_id), "espn_id": sid(p.espn_id),
                "pfr_id": sid(p.pfr_id),
                "injury": "IR" if st == "RES" else None, "injury_detail": None, "practice": None,
            }
    # Players with stats this season who are missing from the roster file.
    for row in cur_lines.drop_duplicates("player_id", keep="last").itertuples():
        if row.player_id not in players and row.pos in FANTASY_POS:
            players[row.player_id] = {
                "id": row.player_id, "name": row.name, "pos": row.pos, "team": row.team if row.player_id in recent else None,
                "status": "ACT", "age": None, "exp": None, "number": None, "headshot": None,
                "sleeper_id": None, "yahoo_id": None, "espn_id": None, "pfr_id": None, "injury": None,
                "injury_detail": None, "practice": None,
            }
    # Fill missing ids from the dynastyprocess crosswalk.
    if idmap is not None and not idmap.empty:
        im = idmap.dropna(subset=["gsis_id"]).drop_duplicates("gsis_id").set_index("gsis_id")
        for pid, p in players.items():
            if pid in im.index:
                row = im.loc[pid]
                for col in ("sleeper_id", "yahoo_id", "espn_id"):
                    if not p.get(col) and not pd.isna(row.get(col)):
                        v = str(row.get(col))
                        p[col] = v[:-2] if v.endswith(".0") else v
    # This week's injury report.
    if injuries is not None and not injuries.empty:
        inj = injuries[(injuries["season"] == season) & (injuries["week"] == cur_week)]
        for r in inj.itertuples():
            p = players.get(r.gsis_id)
            if not p:
                continue
            status = norm_injury(r.report_status)
            if status and p["injury"] != "IR":
                p["injury"] = status
            detail = r.report_primary_injury if isinstance(r.report_primary_injury, str) else (
                r.practice_primary_injury if isinstance(r.practice_primary_injury, str) else None)
            p["injury_detail"] = detail
            p["practice"] = r.practice_status if isinstance(r.practice_status, str) else None
    # Team defenses
    for team, name in TEAM_NAMES.items():
        tid = TEAM_IDS[team]
        players[f"DEF-{team}"] = {
            "id": f"DEF-{team}", "name": name, "pos": "DEF", "team": team, "status": "ACT", "age": None, "exp": None,
            "number": None, "headshot": None, "sleeper_id": team, "yahoo_id": str(100000 + tid), "espn_id": str(-16000 - tid),
            "pfr_id": None, "injury": None, "injury_detail": None, "practice": None,
        }
    for p in players.values():
        p["bye"] = byes.get(p["team"]) if p["team"] else None
    return players


# ---------------------------------------------------------------------------
# Projections
# ---------------------------------------------------------------------------

def _weighted(lines_df: pd.DataFrame, keys: list[str]):
    """Weighted recent average of each stat. lines_df sorted most recent first, with 'w' weights."""
    w = lines_df["w"].to_numpy()
    tot = w.sum()
    if tot <= 0:
        return None, 0.0
    mat = lines_df[keys].to_numpy(dtype=float)
    base = (mat * w[:, None]).sum(axis=0) / tot
    ppr = lines_df["ppr"].to_numpy(dtype=float)
    mean = (ppr * w).sum() / tot
    var = (w * (ppr - mean) ** 2).sum() / tot
    sd = math.sqrt(var) if len(ppr) >= 3 else 0.45 * mean
    sd = max(sd, 0.3 * mean)
    sd = min(sd, 0.9 * mean + 2.0)
    return dict(zip(keys, base)), sd


def build_projections(players, cur_lines, prev_lines, sched, cur_week, last_week, defense, ppg):
    proj_weeks = list(range(cur_week, last_week + 1))
    allowed, avg = defense["allowed"], defense["avg"]
    lg_ppg = float(np.mean(list(ppg.values()))) if ppg else 22.0
    games = {}
    for g in sched:
        games[(g["week"], g["home"])] = (g, True)
        games[(g["week"], g["away"])] = (g, False)

    frames = [cur_lines.assign(prior=False)]
    if prev_lines is not None and not prev_lines.empty:
        frames.append(prev_lines.assign(prior=True))
    allg = pd.concat(frames, ignore_index=True)
    allg = allg.sort_values(["season", "week"], ascending=False)
    grouped = {pid: df for pid, df in allg.groupby("player_id", sort=False)}

    out = {}
    for pid, p in players.items():
        df = grouped.get(pid)
        if df is None or df.empty:
            continue
        df = df.head(20).copy()
        df["w"] = [DECAY ** i * (PRIOR_SEASON if pr else 1.0) for i, pr in enumerate(df["prior"])]
        keys = DEF_KEYS if p["pos"] == "DEF" else PLAYER_KEYS
        base, sd = _weighted(df, keys)
        if base is None:
            continue
        team = p["team"]
        inj = p.get("injury")
        r, o = [], []
        opp0 = None
        for i, wk in enumerate(proj_weeks):
            gm = games.get((wk, team)) if team else None
            if not gm:
                r.append(0.0)
                o.append(None)
                continue
            g, is_home = gm
            opp = g["away"] if is_home else g["home"]
            if i == 0:
                opp0 = ("vs " if is_home else "@") + opp
            pos = p["pos"]
            lg = avg.get(pos) or 1.0
            opp_f = 1 + 0.5 * (allowed.get(opp, {}).get(pos, lg) / lg - 1) if lg else 1.0
            opp_f = min(1.2, max(0.8, opp_f))
            vegas_f = 1.0
            if g.get("home_implied") is not None:
                mine = g["home_implied"] if is_home else g["away_implied"]
                theirs = g["away_implied"] if is_home else g["home_implied"]
                if pos == "DEF":
                    vegas_f = min(1.2, max(0.8, 1 - 0.6 * (theirs / lg_ppg - 1)))
                else:
                    vegas_f = min(1.15, max(0.85, 1 + 0.5 * (mine / max(ppg.get(team, lg_ppg), 10) - 1)))
            inj_f = (INJ_NOW if i == 0 else INJ_LATER).get(inj, 1.0) if inj else 1.0
            r.append(round(opp_f * vegas_f * inj_f, 3))
            o.append(round(opp_f, 3))
        g_line = {k: r3(v * r[0]) for k, v in base.items() if abs(v * (r[0] if r else 0)) >= 0.005}
        b_line = {k: r3(v) for k, v in base.items() if abs(v) >= 0.005}
        rec = {"g": g_line, "b": b_line, "sd": round(sd, 2), "r": r, "o": o, "opp": opp0,
               "gp": int((~df["prior"]).sum())}
        rec["pts"], rec["ros"] = {}, {}
        ros_mult = sum(m for wk, m in zip(proj_weeks, r) if wk <= 17)
        for fmt, vals in VALUES.items():
            proj = sum(g_line.get(k, 0) * vals.get(k, 0) for k in g_line)
            basep = sum(b_line.get(k, 0) * vals.get(k, 0) for k in b_line)
            baseppr = sum(b_line.get(k, 0) * VALUES["PPR"].get(k, 0) for k in b_line)
            scale = basep / baseppr if baseppr > 0 else 1
            mult = proj / basep if basep > 0 else 0
            s = sd * scale * mult
            rec["pts"][fmt] = [round(proj, 2), round(max(0.0, proj - 0.85 * s), 2), round(proj + 1.15 * s, 2)]
            rec["ros"][fmt] = round(basep * ros_mult, 1)
        out[pid] = rec
    return proj_weeks, out


# ---------------------------------------------------------------------------
# Advanced stats (season to date)
# ---------------------------------------------------------------------------

def build_advanced(stats, team_stats, pbp, snap_map, players, cur_lines):
    if stats is None or stats.empty:
        return {}
    s = stats[(stats["season_type"] == "REG")].copy()
    s["position"] = s["position"].replace({"FB": "RB"})
    s = s[s["position"].isin(["QB", "RB", "WR", "TE"])].fillna({c: 0 for c in s.columns if s[c].dtype != object})
    s["team"] = s["team"].map(norm_team)

    tw = {}
    if team_stats is not None and not team_stats.empty:
        t = team_stats[team_stats["season_type"] == "REG"].fillna(0)
        for r in t.itertuples():
            tw[(int(r.week), norm_team(r.team))] = {"tgt": num(r.targets), "air": num(r.receiving_air_yards), "car": num(r.carries)}

    rz_player, team_play = {}, {}
    if pbp is not None and not pbp.empty:
        d = pbp[(pbp["season_type"] == "REG")].copy()
        d = d[(d["two_point_attempt"] != 1)]
        d["posteam"] = d["posteam"].map(norm_team)
        plays = d[(d["pass_attempt"] == 1) | (d["rush_attempt"] == 1)]
        for (wk, tm), grp in plays.groupby(["week", "posteam"]):
            team_play[(int(wk), tm)] = {
                "plays": float(len(grp)),
                "dropbacks": float(grp["qb_dropback"].fillna(0).sum()),
                "rz": float((grp["yardline_100"] <= 20).sum()),
            }
        rz = plays[plays["yardline_100"] <= 20]
        for (wk, pid), n in rz[rz["pass_attempt"] == 1].groupby(["week", "receiver_player_id"]).size().items():
            rz_player.setdefault((int(wk), pid), [0, 0])[0] += int(n)
        for (wk, pid), n in rz[rz["rush_attempt"] == 1].groupby(["week", "rusher_player_id"]).size().items():
            rz_player.setdefault((int(wk), pid), [0, 0])[1] += int(n)

    ppr_by = cur_lines.set_index(["player_id", "week"])["ppr"].to_dict() if not cur_lines.empty else {}
    out = {}
    for pid, grp in s.groupby("player_id"):
        if pid not in players:
            continue
        pos = players[pid]["pos"]
        g = len(grp)
        tot = lambda c: float(grp[c].sum()) if c in grp else 0.0  # noqa: E731
        team_tgt = team_air = team_car = team_rz = 0.0
        rz_t = rz_c = 0
        routes = 0.0
        snaps_pct = []
        for r in grp.itertuples():
            wk, tm = int(r.week), r.team
            tt = tw.get((wk, tm), {})
            team_tgt += tt.get("tgt", 0)
            team_air += tt.get("air", 0)
            team_car += tt.get("car", 0)
            tp = team_play.get((wk, tm))
            if tp:
                team_rz += tp["rz"]
            rzp = rz_player.get((wk, pid))
            if rzp:
                rz_t += rzp[0]
                rz_c += rzp[1]
            sp = snap_map.get((wk, pid))
            if sp:
                snaps_pct.append(sp[1])
                if tp and tp["plays"]:
                    routes += sp[0] * tp["dropbacks"] / tp["plays"]
        tgt, air, car = tot("targets"), tot("receiving_air_yards"), tot("carries")
        rec_yds, att = tot("receiving_yards"), tot("attempts")
        ppr = [ppr_by.get((pid, int(w)), 0.0) for w in grp["week"]]
        row = {
            "g": g, "snap": round(float(np.mean(snaps_pct)), 3) if snaps_pct else None,
            "tgt": int(tgt), "tgt_sh": round(tgt / team_tgt, 3) if team_tgt else None,
            "rec": int(tot("receptions")), "rec_yds": int(rec_yds), "rec_td": int(tot("receiving_tds")),
            "air": int(air), "air_sh": round(air / team_air, 3) if team_air else None,
            "adot": round(air / tgt, 1) if tgt else None,
            "car": int(car), "rush_sh": round(car / team_car, 3) if team_car else None,
            "rush_yds": int(tot("rushing_yards")), "rush_td": int(tot("rushing_tds")),
            "ypc": round(tot("rushing_yards") / car, 2) if car else None,
            "rz_tgt": rz_t, "rz_car": rz_c, "rz_sh": round((rz_t + rz_c) / team_rz, 3) if team_rz else None,
            "catch": round(tot("receptions") / tgt, 3) if tgt else None,
            "ppg": round(float(np.mean(ppr)), 2) if ppr else None, "fpts": round(float(np.sum(ppr)), 1),
        }
        if row["tgt_sh"] is not None and row["air_sh"] is not None:
            row["wopr"] = round(1.5 * row["tgt_sh"] + 0.7 * row["air_sh"], 3)
        if pos in ("WR", "TE", "RB") and routes >= 20:
            row["routes"] = int(round(routes))
            row["yprr"] = round(rec_yds / routes, 2)
        if pos == "QB" or att >= 20:
            cpoe = grp["passing_cpoe"].astype(float)
            row.update({
                "att": int(att), "cmp_pct": round(tot("completions") / att, 3) if att else None,
                "pass_yds": int(tot("passing_yards")), "pass_td": int(tot("passing_tds")),
                "int": int(tot("passing_interceptions")), "ypa": round(tot("passing_yards") / att, 2) if att else None,
                "cpoe": round(float((cpoe * grp["attempts"]).sum() / att), 1) if att else None,
                "epa_db": round(tot("passing_epa") / (att + tot("sacks_suffered")), 3) if att else None,
            })
        out[pid] = {k: v for k, v in row.items() if v is not None}
    return out


def snap_lookup(snaps, players) -> dict:
    """(week, gsis_id) -> (offense snaps, offense snap share 0-1)."""
    snap_map = {}
    if snaps is None or snaps.empty:
        return snap_map
    pfr_to_gsis = {p.get("pfr_id"): pid for pid, p in players.items() if p.get("pfr_id")}
    sn = snaps[snaps["game_type"] == "REG"]
    for r in sn.itertuples():
        gid = pfr_to_gsis.get(r.pfr_player_id)
        if gid:
            pct = num(r.offense_pct)
            snap_map[(int(r.week), gid)] = (num(r.offense_snaps), pct / 100 if pct > 1.5 else pct)
    return snap_map


def weekly_json(cur_lines: pd.DataFrame, snaps_by: dict) -> dict:
    out = {}
    if cur_lines.empty:
        return out
    for pid, grp in cur_lines.sort_values("week").groupby("player_id"):
        rows = []
        for r in grp.itertuples():
            stats = {}
            for k in ALL_KEYS:
                v = getattr(r, k)
                if v:
                    stats[k] = int(v) if float(v).is_integer() else round(float(v), 2)
            row = {"w": int(r.week), "o": r.opp, "p": [round(r.ppr, 2), round(r.half, 2), round(r.std, 2)], "s": stats}
            sn = snaps_by.get((int(r.week), pid))
            if sn:
                row["snap"] = round(sn[1], 3)
            if r.pos == "DEF" and hasattr(r, "pa") and not pd.isna(r.pa):
                row["pa"] = int(r.pa)
            rows.append(row)
        out[pid] = rows
    return out
