"""Builds schema/example-league.json: a made-up 12-team PPR Yahoo league.

Team names and managers are invented. Players come from AidenFF's own data
files (public/data) so the example matches real player IDs. One player is
deliberately unknown so the "fix matches" screen can be tested.

Run from the project folder:  python scripts/make_example_league.py
"""
import json
import random
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
OUT = ROOT / "schema" / "example-league.json"
PUBLIC_COPY = ROOT / "public" / "example" / "example-league.json"  # for the "Try the example league" button

rng = random.Random(2026)

players = json.loads((DATA / "players.json").read_text())["players"]
proj = json.loads((DATA / "projections.json").read_text())["players"]
weekly = json.loads((DATA / "weekly.json").read_text())["players"]
meta = json.loads((DATA / "meta.json").read_text())
season, week = meta["season"], meta["current_week"]

TEAMS = [
    ("Gridiron Gurus", "Aiden"), ("Fourth and Long", "Maya"), ("Red Zone Rascals", "Jordan"),
    ("Hail Mary Heroes", "Priya"), ("Blitz Brigade", "Sam"), ("Pocket Passers", "Leo"),
    ("Two-Minute Drill", "Nora"), ("Screen Pass Society", "Eli"), ("Audible Alerts", "Tess"),
    ("Pick Six Posse", "Omar"), ("Goal Line Stand", "Ivy"), ("Fair Catch Club", "Ben"),
]
N = len(TEAMS)
MY_TEAM = "1"
YAHOO_DEF_NAMES = {
    "ARI": "Arizona", "ATL": "Atlanta", "BAL": "Baltimore", "BUF": "Buffalo", "CAR": "Carolina", "CHI": "Chicago",
    "CIN": "Cincinnati", "CLE": "Cleveland", "DAL": "Dallas", "DEN": "Denver", "DET": "Detroit", "GB": "Green Bay",
    "HOU": "Houston", "IND": "Indianapolis", "JAX": "Jacksonville", "KC": "Kansas City", "LA": "Los Angeles",
    "LAC": "Los Angeles", "LV": "Las Vegas", "MIA": "Miami", "MIN": "Minnesota", "NE": "New England",
    "NO": "New Orleans", "NYG": "New York", "NYJ": "New York", "PHI": "Philadelphia", "PIT": "Pittsburgh",
    "SEA": "Seattle", "SF": "San Francisco", "TB": "Tampa Bay", "TEN": "Tennessee", "WAS": "Washington",
}
YAHOO_TEAM = {"LA": "LAR", "WAS": "Was"}


def ppr_week(pid, w):
    for r in weekly.get(pid, []):
        if r["w"] == w:
            return r["p"][0]
    return None


def season_pts(pid, upto):
    return round(sum(r["p"][0] for r in weekly.get(pid, []) if r["w"] <= upto), 2)


def draft_value(p):
    rows = [r["p"][0] for r in weekly.get(p["id"], []) if r["w"] < week]
    ppg = sum(rows) / len(rows) if rows else 0
    pr = proj.get(p["id"], {}).get("pts", {}).get("PPR", [0])[0]
    return ppg * 0.6 + pr * 0.4 + rng.uniform(-2.5, 2.5)


pool = [p for p in players if p["pos"] in ("QB", "RB", "WR", "TE", "K", "DEF") and p.get("team")]
pool.sort(key=draft_value, reverse=True)

ROSTER = {"QB": 1, "WR": 2, "RB": 2, "TE": 1, "W/R/T": 1, "K": 1, "DEF": 1, "BN": 6}
ROUNDS = 15
MAX = {"QB": 2, "RB": 6, "WR": 6, "TE": 2, "K": 1, "DEF": 1}

# Snake draft -----------------------------------------------------------------
taken = set()
teams_players = {str(i + 1): [] for i in range(N)}
draft = []
for rnd in range(1, ROUNDS + 1):
    order = list(range(N)) if rnd % 2 else list(reversed(range(N)))
    for slot, t in enumerate(order):
        tid = str(t + 1)
        have = teams_players[tid]
        counts = {pos: sum(1 for x in have if x["pos"] == pos) for pos in MAX}
        left = ROUNDS - len(have)
        need_k = counts["K"] == 0
        need_def = counts["DEF"] == 0
        pick = None
        for p in pool[:80]:
            if p["id"] in taken or counts[p["pos"]] >= MAX[p["pos"]]:
                continue
            if p["pos"] in ("K", "DEF") and left > (need_k + need_def):
                continue
            if left <= (need_k + need_def) and p["pos"] not in (("K",) if need_k else ()) + (("DEF",) if need_def else ()):
                continue
            if rng.random() < 0.25:  # a little randomness
                continue
            pick = p
            break
        if pick is None:
            needed = (("K",) if need_k else ()) + (("DEF",) if need_def else ())
            must = left <= (need_k + need_def)
            pick = next(p for p in pool if p["id"] not in taken and counts[p["pos"]] < MAX[p["pos"]]
                        and (not must or p["pos"] in needed) and (must or p["pos"] not in ("K", "DEF") or left <= 2))
        taken.add(pick["id"])
        have.append(pick)
        draft.append({"round": rnd, "pick": (rnd - 1) * N + slot + 1, "team_id": tid, "player": pick["name"] if pick["pos"] != "DEF" else YAHOO_DEF_NAMES.get(pick["team"], pick["name"]), "yahoo_id": pick.get("yahoo_id") or ""})


def yid(p):
    return p.get("yahoo_id") or str(30000 + zlib.crc32(p["id"].encode()) % 9000)


# In-season moves: each team drops its weakest bench player for a free agent.
transactions = []
free = [p for p in pool if p["id"] not in taken and p["pos"] in ("RB", "WR", "TE", "QB")]
day = 3
for i, tid in enumerate(rng.sample(list(teams_players), 9)):
    have = teams_players[tid]
    drop = min((x for x in have if x["pos"] in ("RB", "WR", "TE")), key=lambda x: proj.get(x["id"], {}).get("ros", {}).get("PPR", 0))
    add = free.pop(rng.randrange(0, min(6, len(free))))
    have.remove(drop)
    have.append(add)
    date = f"{season}-{10 + i // 4:02d}-{day + (i * 5) % 24:02d}"
    transactions.append({"date": date, "type": "add", "team_id": tid, "player": add["name"], "yahoo_id": yid(add)})
    transactions.append({"date": date, "type": "drop", "team_id": tid, "player": drop["name"], "yahoo_id": yid(drop)})
# One trade between teams 4 and 7.
a = max((x for x in teams_players["4"] if x["pos"] == "WR"), key=draft_value)
b = max((x for x in teams_players["7"] if x["pos"] == "RB"), key=draft_value)
teams_players["4"].remove(a); teams_players["7"].remove(b)
teams_players["4"].append(b); teams_players["7"].append(a)
transactions.append({"date": f"{season}-11-12", "type": "trade", "team_id": "4", "player": b["name"], "yahoo_id": yid(b)})
transactions.append({"date": f"{season}-11-12", "type": "trade", "team_id": "7", "player": a["name"], "yahoo_id": yid(a)})
transactions.sort(key=lambda t: t["date"], reverse=True)


def assign_slots(have):
    """Best-by-projection lineup, with a deliberate mistake on my team."""
    def pr(p):
        return proj.get(p["id"], {}).get("pts", {}).get("PPR", [0])[0]
    rest = sorted(have, key=pr, reverse=True)
    out = []
    for slot, n in [("QB", 1), ("WR", 2), ("RB", 2), ("TE", 1), ("K", 1), ("DEF", 1)]:
        for _ in range(n):
            c = next((p for p in rest if p["pos"] == slot), None)
            if c:
                rest.remove(c)
                out.append((c, slot))
    c = next((p for p in rest if p["pos"] in ("RB", "WR", "TE")), None)
    if c:
        rest.remove(c)
        out.append((c, "W/R/T"))
    for p in rest:
        out.append((p, "BN"))
    return out


rosters, team_slots = [], {}
for tid, have in teams_players.items():
    slots = assign_slots(have)
    if tid == MY_TEAM:
        # Start a weaker bench player at flex, and an injured player if there is one, so
        # the lineup check has something to say.
        flex = next(i for i, (p, s) in enumerate(slots) if s == "W/R/T")
        bench = [i for i, (p, s) in enumerate(slots) if s == "BN" and p["pos"] in ("RB", "WR", "TE")]
        if bench:
            worst = min(bench, key=lambda i: proj.get(slots[i][0]["id"], {}).get("pts", {}).get("PPR", [0])[0])
            slots[flex], slots[worst] = (slots[worst][0], "W/R/T"), (slots[flex][0], "BN")
    team_slots[tid] = slots
    plist = []
    for p, slot in slots:
        inj = p.get("injury") or ""
        if inj and inj.lower().startswith(("ir", "injured reserve")) and slot == "BN":
            slot = "IR"
        pts_week = ppr_week(p["id"], week)
        plist.append({
            "yahoo_id": yid(p),
            "name": YAHOO_DEF_NAMES.get(p["team"], p["name"]) if p["pos"] == "DEF" else p["name"],
            "positions": [p["pos"]],
            "nfl_team": YAHOO_TEAM.get(p["team"], p["team"]),
            "slot": slot,
            "injury": {"Questionable": "Q", "Doubtful": "D", "Out": "O"}.get(inj, inj),
            "bye": p.get("bye") or 0,
            "points_week": pts_week if pts_week is not None else 0,
            "points_season": season_pts(p["id"], week),
        })
    rosters.append({"team_id": tid, "players": plist})

# Spelling and matching tests: a suffix-less name, and one player AidenFF can't know.
mine = next(r for r in rosters if r["team_id"] == MY_TEAM)
mine["players"].append({"yahoo_id": "40999", "name": "Jordan Example", "positions": ["WR"], "nfl_team": "NYJ", "slot": "BN", "injury": "", "bye": 9, "points_week": 0, "points_season": 3.2})
for r in rosters:
    for pl in r["players"]:
        if pl["name"].endswith((" Jr.", " III", " II", " Sr.")):
            pl["name"] = pl["name"].rsplit(" ", 1)[0]
            pl["yahoo_id"] = ""  # forces name + team + position matching
            break

# Schedule (circle method) and scores ----------------------------------------
ids = [str(i + 1) for i in range(N)]


def pairings(w):
    arr = ids[:]
    r = (w - 1) % (N - 1)
    rot = arr[1:]
    rot = rot[-r:] + rot[:-r] if r else rot
    arr = [arr[0]] + rot
    return [(arr[i], arr[N - 1 - i]) for i in range(N // 2)]


def team_week_score(tid, w):
    total = 0.0
    for p, slot in team_slots[tid]:
        if slot in ("BN", "IR"):
            continue
        v = ppr_week(p["id"], w)
        total += v if v is not None else rng.uniform(4, 9)
    return round(total * rng.uniform(0.9, 1.05), 2)


def team_proj(tid):
    total = 0.0
    for p, slot in team_slots[tid]:
        if slot not in ("BN", "IR"):
            total += proj.get(p["id"], {}).get("pts", {}).get("PPR", [0])[0]
    return round(total, 2)


matchups = []
for w in range(1, week + 1):
    for a_id, b_id in pairings(w):
        m = {"week": w, "team_a": a_id, "team_b": b_id}
        if w < week:
            m["score_a"], m["score_b"] = team_week_score(a_id, w), team_week_score(b_id, w)
        else:
            # This week: some games are done, the rest are projected.
            sa = sum((pl["points_week"] or 0) for r in rosters if r["team_id"] == a_id for pl in r["players"] if pl["slot"] not in ("BN", "IR"))
            sb = sum((pl["points_week"] or 0) for r in rosters if r["team_id"] == b_id for pl in r["players"] if pl["slot"] not in ("BN", "IR"))
            m["score_a"], m["score_b"] = round(sa, 2), round(sb, 2)
            m["projected_a"], m["projected_b"] = round(max(sa, team_proj(a_id)), 2), round(max(sb, team_proj(b_id)), 2)
        matchups.append(m)

# Standings from the finished weeks.
rec = {t: {"wins": 0, "losses": 0, "ties": 0, "pf": 0.0, "pa": 0.0, "results": []} for t in ids}
for m in matchups:
    if m["week"] >= week:
        continue
    a_id, b_id, sa, sb = m["team_a"], m["team_b"], m["score_a"], m["score_b"]
    rec[a_id]["pf"] += sa; rec[a_id]["pa"] += sb; rec[b_id]["pf"] += sb; rec[b_id]["pa"] += sa
    if sa > sb:
        rec[a_id]["wins"] += 1; rec[b_id]["losses"] += 1; rec[a_id]["results"].append("W"); rec[b_id]["results"].append("L")
    elif sb > sa:
        rec[b_id]["wins"] += 1; rec[a_id]["losses"] += 1; rec[b_id]["results"].append("W"); rec[a_id]["results"].append("L")
    else:
        rec[a_id]["ties"] += 1; rec[b_id]["ties"] += 1; rec[a_id]["results"].append("T"); rec[b_id]["results"].append("T")
order = sorted(ids, key=lambda t: (rec[t]["wins"] + rec[t]["ties"] / 2, rec[t]["pf"]), reverse=True)
teams = []
for t in ids:
    r = rec[t]
    res = r["results"]
    streak = f"{res[-1]}-{len(res) - len(''.join(res).rstrip(res[-1]))}" if res else ""
    name, manager = TEAMS[int(t) - 1]
    teams.append({
        "team_id": t, "name": name, "manager": manager, "logo_url": "",
        "wins": r["wins"], "losses": r["losses"], "ties": r["ties"],
        "points_for": round(r["pf"], 2), "points_against": round(r["pa"], 2),
        "rank": order.index(t) + 1, "streak": streak,
        "waiver_priority": N - order.index(t), "faab_left": rng.randrange(8, 100),
    })

# Yahoo-style rankings (made up: AidenFF's projections plus noise) ------------
owner = {}
for r in rosters:
    for pl in r["players"]:
        owner[pl["yahoo_id"]] = r["team_id"]
by_pid_owner = {}
for tid, have in teams_players.items():
    for p in have:
        by_pid_owner[p["id"]] = tid
rankings = []
TOP = {"QB": 30, "RB": 50, "WR": 60, "TE": 30, "K": 20, "DEF": 20}
for view in ("ros_projected", "week_projected", "season_actual"):
    for pos, n in TOP.items():
        cands = [p for p in players if p["pos"] == pos and p.get("team")]
        if view == "ros_projected":
            key = lambda p: proj.get(p["id"], {}).get("ros", {}).get("PPR", 0) * rng.uniform(0.85, 1.15)
        elif view == "week_projected":
            key = lambda p: proj.get(p["id"], {}).get("pts", {}).get("PPR", [0])[0] * rng.uniform(0.85, 1.15)
        else:
            key = lambda p: season_pts(p["id"], week)
        cands.sort(key=key, reverse=True)
        for i, p in enumerate(cands[:n]):
            rankings.append({
                "view": view, "position": pos, "rank": i + 1, "yahoo_id": yid(p),
                "name": YAHOO_DEF_NAMES.get(p["team"], p["name"]) if pos == "DEF" else p["name"],
                "nfl_team": YAHOO_TEAM.get(p["team"], p["team"]),
                "owner_team_id": by_pid_owner.get(p["id"], "free agent"),
            })

league = {
    "league": {
        "league_id": "424242", "name": "Sunday Funday League (example)", "season": season, "current_week": week,
        "scoring_format": "PPR",
        "stat_values": {
            "Offense": {
                "Passing Yards": "25 yards per point", "Passing Touchdowns": 4, "Interceptions": -1,
                "Rushing Yards": "10 yards per point", "Rushing Touchdowns": 6, "Receptions": 1,
                "Receiving Yards": "10 yards per point", "Receiving Touchdowns": 6, "Return Touchdowns": 6,
                "2-Point Conversions": 2, "Fumbles Lost": -2, "Offensive Fumble Return TD": 6,
            },
            "Kickers": {
                "Field Goals 0-19 Yards": 3, "Field Goals 20-29 Yards": 3, "Field Goals 30-39 Yards": 3,
                "Field Goals 40-49 Yards": 4, "Field Goals 50+ Yards": 5, "Point After Attempt Made": 1,
            },
            "Defense/Special Teams": {
                "Sack": 1, "Interception": 2, "Fumble Recovery": 2, "Touchdown": 6, "Safety": 2, "Block Kick": 2,
                "Kickoff and Punt Return Touchdowns": 6, "Points Allowed 0 points": 10, "Points Allowed 1-6 points": 7,
                "Points Allowed 7-13 points": 4, "Points Allowed 14-20 points": 1, "Points Allowed 21-27 points": 0,
                "Points Allowed 28-34 points": -1, "Points Allowed 35+ points": -4,
            },
        },
        "roster_slots": ["QB", "WR", "WR", "RB", "RB", "TE", "W/R/T", "K", "DEF", "BN", "BN", "BN", "BN", "BN", "BN", "IR"],
        "num_teams": N, "faab_budget": 100, "trade_deadline": f"{season}-11-21",
        "playoff_weeks": [week + 1, week + 2], "my_team_id": MY_TEAM,
    },
    "teams": teams,
    "rosters": rosters,
    "matchups": matchups,
    "transactions": transactions,
    "draft": draft,
    "rankings": rankings,
}
OUT.write_text(json.dumps(league, indent=1))
PUBLIC_COPY.parent.mkdir(parents=True, exist_ok=True)
PUBLIC_COPY.write_text(json.dumps(league, separators=(",", ":")))
print(f"Wrote {OUT} ({OUT.stat().st_size // 1024} KB): {N} teams, {sum(len(r['players']) for r in rosters)} roster players, "
      f"{len(matchups)} matchups, {len(transactions)} transactions, {len(draft)} picks, {len(rankings)} rankings")
