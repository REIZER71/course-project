"""
synthesizer.py — Generate astronomy_data.csv (10 000 rows) for LSTM training.

Each row represents one hourly observation and contains all 8 parameters
plus a target label (state_id 1-4).

Run:
    python synthesizer.py

Output:
    astronomy_data.csv   — flat feature matrix + target
"""

from __future__ import annotations

import random
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from schemas import SynthesisReport

# ──────────────────────────────────────────────
# Reproducibility
# ──────────────────────────────────────────────
SEED = 42
rng = np.random.default_rng(SEED)
random.seed(SEED)

# ──────────────────────────────────────────────
# Configuration
# ──────────────────────────────────────────────
N_RECORDS    = 10_000
ANOMALY_RATE = 0.05          # 5 % of records get random noise injected
OUTPUT_FILE  = "astronomy_data.csv"
START_TIME   = datetime(2023, 1, 1, 0, 0, 0)
TIME_STEP    = timedelta(hours=1)


# ──────────────────────────────────────────────
# Base values per severity level
# ──────────────────────────────────────────────
# Each tuple is (centre, sigma) for Gaussian sampling.

NUMERIC_CONFIG: dict[str, dict[int, tuple[float, float]]] = {
    # parameter_name: {severity_level: (mean, sigma)}
    "temperature": {
        1: (-2.0,  2.5),   # [-10; 5]   centre ~-2
        2: (-12.0, 1.5),   # covers both sub-ranges; anomaly handles right branch
        3: (-17.0, 1.5),
        4: (-25.0, 2.0),
    },
    "humidity": {
        1: (30.0, 4.0),
        2: (50.0, 5.0),
        3: (70.0, 5.0),
        4: (90.0, 4.0),
    },
    "particles": {
        1: (5.0,  2.0),
        2: (12.5, 1.0),
        3: (22.0, 3.5),
        4: (50.0, 8.0),
    },
    "light_pollution": {
        1: (1.5,  0.3),
        2: (2.5,  0.3),
        3: (4.5,  0.7),
        4: (7.5,  0.8),
    },
}

# Categorical values: {param: {level: list_of_possible_values}}
CATEGORICAL_CONFIG: dict[str, dict[int, list[str]]] = {
    "cloudiness": {
        1: ["ясно"],
        2: ["переменная облачность"],
        3: ["облачно"],
        4: ["пасмурно"],
    },
    "sun_position": {
        1: ["за горизонтом"],
        2: ["за горизонтом"],
        3: ["за горизонтом"],
        4: ["над горизонтом"],
    },
    "moon_position": {
        1: ["за горизонтом"],
        2: ["над горизонтом"],
        3: ["над горизонтом"],
        4: ["над горизонтом"],
    },
    "moon_phase": {
        # level 1 has no explicit phase rule → use a benign "new moon"
        1: ["новолуние"],
        2: ["новолуние", "растущий серп", "убывающий серп"],
        3: ["первая четверть", "последняя четверть", "растущая Луна",
            "полнолуние", "убывающая Луна"],
        # level 4 has no explicit moon-phase rule → worst case
        4: ["полнолуние"],
    },
}

# Hard value bounds (clip after adding noise to stay in physical range)
NUMERIC_BOUNDS: dict[str, tuple[float, float]] = {
    "temperature":     (-30.0, 30.0),
    "humidity":        (0.0,  100.0),
    "particles":       (0.0,   70.0),
    "light_pollution": (1.0,    9.0),
}

# ──────────────────────────────────────────────
# Anomaly generation helpers
# ──────────────────────────────────────────────

ALL_CAT_VALUES: dict[str, list[str]] = {
    k: [v for options in vals.values() for v in options]
    for k, vals in CATEGORICAL_CONFIG.items()
}


def _anomaly_numeric(param: str) -> float:
    lo, hi = NUMERIC_BOUNDS[param]
    return float(rng.uniform(lo, hi))


def _anomaly_categorical(param: str) -> str:
    return random.choice(ALL_CAT_VALUES[param])


# ──────────────────────────────────────────────
# State distribution helper (realistic mix)
# ──────────────────────────────────────────────

# Weights: good conditions should appear more often than critical ones,
# matching real-world astronomical site statistics.
STATE_WEIGHTS = {1: 0.35, 2: 0.30, 3: 0.25, 4: 0.10}


def _draw_state() -> int:
    return random.choices(
        population=list(STATE_WEIGHTS.keys()),
        weights=list(STATE_WEIGHTS.values()),
        k=1,
    )[0]


# ──────────────────────────────────────────────
# Row generator
# ──────────────────────────────────────────────

def _generate_row(state_id: int, is_anomaly: bool) -> dict:
    row: dict = {}

    for param, level_cfg in NUMERIC_CONFIG.items():
        mean, sigma = level_cfg[state_id]
        val = float(rng.normal(mean, sigma))
        if is_anomaly:
            val = _anomaly_numeric(param)
        lo, hi = NUMERIC_BOUNDS[param]
        val = float(np.clip(val, lo, hi))
        row[param] = round(val, 2)

    for param, level_cfg in CATEGORICAL_CONFIG.items():
        options = level_cfg[state_id]
        val = random.choice(options)
        if is_anomaly:
            val = _anomaly_categorical(param)
        row[param] = val

    return row


# ──────────────────────────────────────────────
# Main synthesis function
# ──────────────────────────────────────────────

def synthesize(
    n_records: int = N_RECORDS,
    anomaly_rate: float = ANOMALY_RATE,
    output_file: str = OUTPUT_FILE,
) -> SynthesisReport:

    records: list[dict] = []
    anomaly_count = 0
    state_counts: dict[int, int] = {1: 0, 2: 0, 3: 0, 4: 0}

    current_time = START_TIME

    for i in range(n_records):
        state_id  = _draw_state()
        is_anomaly = random.random() < anomaly_rate

        row = _generate_row(state_id, is_anomaly)
        row["timestamp"] = current_time.strftime("%Y-%m-%d %H:%M:%S")
        row["state_id"]  = state_id
        row["is_anomaly"] = int(is_anomaly)

        records.append(row)
        state_counts[state_id] += 1
        if is_anomaly:
            anomaly_count += 1

        current_time += TIME_STEP

    df = pd.DataFrame(records, columns=[
        "timestamp",
        "temperature",
        "humidity",
        "particles",
        "light_pollution",
        "cloudiness",
        "sun_position",
        "moon_position",
        "moon_phase",
        "state_id",
        "is_anomaly",
    ])

    df.to_csv(output_file, index=False, encoding="utf-8-sig")

    report = SynthesisReport(
        total_records=n_records,
        anomaly_records=anomaly_count,
        anomaly_rate_pct=round(anomaly_count / n_records * 100, 2),
        output_file=output_file,
        state_distribution={f"state_{k}": v for k, v in state_counts.items()},
    )
    return report


# ──────────────────────────────────────────────
# Entry point
# ──────────────────────────────────────────────

if __name__ == "__main__":
    print("⏳  Generating synthetic time-series data …")
    report = synthesize()

    print("=" * 55)
    print("  ✅  Synthesis complete")
    print("=" * 55)
    print(f"  Output file    : {report.output_file}")
    print(f"  Total records  : {report.total_records:,}")
    print(f"  Anomaly records: {report.anomaly_records:,}  "
          f"({report.anomaly_rate_pct} %)")
    print("  State distribution:")
    for label, count in sorted(report.state_distribution.items()):
        pct = round(count / report.total_records * 100, 1)
        print(f"    {label}: {count:,}  ({pct} %)")
    print("=" * 55)
