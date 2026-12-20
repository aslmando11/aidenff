"""Default fantasy scoring tables. Mirrors public/js/lib/scoring.js exactly."""

BASE = {
    "pass_yds": 0.04, "pass_td": 4, "pass_int": -1, "pass_2pt": 2,
    "rush_yds": 0.1, "rush_td": 6, "rush_2pt": 2,
    "rec": 0, "rec_yds": 0.1, "rec_td": 6, "rec_2pt": 2,
    "fum_lost": -2, "st_td": 6,
    "fg_0_19": 3, "fg_20_29": 3, "fg_30_39": 3, "fg_40_49": 4, "fg_50p": 5, "fg_miss": 0, "pat_made": 1, "pat_miss": 0,
    "def_sack": 1, "def_int": 2, "def_fr": 2, "def_td": 6, "def_safety": 2, "def_block": 2, "def_ret_td": 6,
    "pa_0": 10, "pa_1_6": 7, "pa_7_13": 4, "pa_14_20": 1, "pa_21_27": 0, "pa_28_34": -1, "pa_35p": -4,
}

FORMATS = {"PPR": 1.0, "HALF": 0.5, "STD": 0.0}


def values(fmt: str = "PPR") -> dict:
    v = dict(BASE)
    v["rec"] = FORMATS[fmt]
    return v


VALUES = {fmt: values(fmt) for fmt in FORMATS}


def points(line: dict, vals: dict) -> float:
    return float(sum(line.get(k, 0) * w for k, w in vals.items() if w))


PA_TIERS = [(0, 0, "pa_0"), (1, 6, "pa_1_6"), (7, 13, "pa_7_13"), (14, 20, "pa_14_20"),
            (21, 27, "pa_21_27"), (28, 34, "pa_28_34"), (35, 999, "pa_35p")]


def pa_tier(points_allowed: float) -> str:
    for lo, hi, key in PA_TIERS:
        if lo <= points_allowed <= hi:
            return key
    return "pa_35p"
