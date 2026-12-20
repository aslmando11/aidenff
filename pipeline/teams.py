"""NFL team reference data: names, Yahoo/ESPN team ids, stadium locations."""

TEAM_NAMES = {
    "ARI": "Arizona Cardinals", "ATL": "Atlanta Falcons", "BAL": "Baltimore Ravens", "BUF": "Buffalo Bills",
    "CAR": "Carolina Panthers", "CHI": "Chicago Bears", "CIN": "Cincinnati Bengals", "CLE": "Cleveland Browns",
    "DAL": "Dallas Cowboys", "DEN": "Denver Broncos", "DET": "Detroit Lions", "GB": "Green Bay Packers",
    "HOU": "Houston Texans", "IND": "Indianapolis Colts", "JAX": "Jacksonville Jaguars", "KC": "Kansas City Chiefs",
    "LA": "Los Angeles Rams", "LAC": "Los Angeles Chargers", "LV": "Las Vegas Raiders", "MIA": "Miami Dolphins",
    "MIN": "Minnesota Vikings", "NE": "New England Patriots", "NO": "New Orleans Saints", "NYG": "New York Giants",
    "NYJ": "New York Jets", "PHI": "Philadelphia Eagles", "PIT": "Pittsburgh Steelers", "SEA": "Seattle Seahawks",
    "SF": "San Francisco 49ers", "TB": "Tampa Bay Buccaneers", "TEN": "Tennessee Titans", "WAS": "Washington Commanders",
}

# Yahoo and ESPN share the same numeric team ids.
# Yahoo defense player id = 100000 + id; ESPN D/ST player id = -16000 - id.
TEAM_IDS = {
    "ATL": 1, "BUF": 2, "CHI": 3, "CIN": 4, "CLE": 5, "DAL": 6, "DEN": 7, "DET": 8, "GB": 9, "TEN": 10,
    "IND": 11, "KC": 12, "LV": 13, "LA": 14, "MIA": 15, "MIN": 16, "NE": 17, "NO": 18, "NYG": 19, "NYJ": 20,
    "PHI": 21, "ARI": 22, "PIT": 23, "LAC": 24, "SF": 25, "SEA": 26, "TB": 27, "WAS": 28, "CAR": 29, "JAX": 30,
    "BAL": 33, "HOU": 34,
}

# Normalise team codes used by other sites to nflverse codes.
TEAM_ALIASES = {"LAR": "LA", "JAC": "JAX", "WSH": "WAS", "KAN": "KC", "GNB": "GB", "NWE": "NE", "NOR": "NO",
                "SFO": "SF", "TAM": "TB", "OAK": "LV", "SD": "LAC", "STL": "LA", "LVR": "LV", "ARZ": "ARI", "HST": "HOU",
                "BLT": "BAL", "CLV": "CLE"}

# lat, lon, roof type for weather lookups ("outdoors" stadiums only need weather).
STADIUMS = {
    "ATL97": (33.755, -84.401, "retractable"), "BAL00": (39.278, -76.623, "outdoors"), "BOS00": (42.091, -71.264, "outdoors"),
    "BUF00": (42.774, -78.787, "outdoors"), "CAR00": (35.226, -80.853, "outdoors"), "CHI98": (41.862, -87.617, "outdoors"),
    "CIN00": (39.095, -84.516, "outdoors"), "CLE00": (41.506, -81.700, "outdoors"), "DAL00": (32.748, -97.093, "retractable"),
    "DEN00": (39.744, -105.020, "outdoors"), "DET00": (42.340, -83.046, "dome"), "GNB00": (44.501, -88.062, "outdoors"),
    "HOU00": (29.685, -95.411, "retractable"), "IND00": (39.760, -86.164, "retractable"), "JAX00": (30.324, -81.637, "outdoors"),
    "KAN00": (39.049, -94.484, "outdoors"), "LAX01": (33.953, -118.339, "dome"), "LON00": (51.556, -0.280, "outdoors"),
    "LON02": (51.604, -0.066, "retractable"), "MAD01": (40.453, -3.688, "retractable"), "MEL00": (-37.820, 144.983, "outdoors"),
    "MEX00": (19.303, -99.150, "outdoors"), "MIA00": (25.958, -80.239, "outdoors"), "MIN01": (44.974, -93.258, "dome"),
    "MUN01": (48.219, 11.625, "outdoors"), "NAS00": (36.166, -86.771, "outdoors"), "NOR00": (29.951, -90.081, "dome"),
    "NYC01": (40.814, -74.074, "outdoors"), "PAR00": (48.924, 2.360, "outdoors"), "PHI00": (39.901, -75.168, "outdoors"),
    "PHO00": (33.528, -112.263, "retractable"), "PIT00": (40.447, -80.016, "outdoors"), "RIO00": (-22.912, -43.230, "outdoors"),
    "SEA00": (47.595, -122.332, "outdoors"), "SFO01": (37.403, -121.970, "outdoors"), "TAM00": (27.976, -82.503, "outdoors"),
    "VEG00": (36.091, -115.184, "dome"), "WAS00": (38.908, -76.864, "outdoors"),
}


def norm_team(code):
    if code is None:
        return None
    c = str(code).strip().upper()
    return TEAM_ALIASES.get(c, c) or None
