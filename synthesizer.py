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
# Матрица переходов состояний (Марковская цепь)
# ──────────────────────────────────────────────

МАТРИЦА_ПЕРЕХОДОВ = {
    1: {1: 0.90, 2: 0.08, 3: 0.02, 4: 0.00},
    2: {1: 0.08, 2: 0.85, 3: 0.05, 4: 0.02},
    3: {1: 0.02, 2: 0.10, 3: 0.80, 4: 0.08},
    4: {1: 0.00, 2: 0.02, 3: 0.18, 4: 0.80},
}

def _следующее_состояние(текущее: int) -> int:
    вероятности = МАТРИЦА_ПЕРЕХОДОВ[текущее]
    популяция = list(вероятности.keys())
    веса = list(вероятности.values())
    return random.choices(популяция, weights=веса, k=1)[0]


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
    текущее_состояние = 1
    
    # Инициализация предыдущих значений (центр 1-го состояния)
    предыдущие_числа = {p: NUMERIC_CONFIG[p][1][0] for p in NUMERIC_CONFIG}

    for i in range(n_records):
        текущее_состояние = _следующее_состояние(текущее_состояние)
        is_anomaly = random.random() < anomaly_rate

        row: dict = {}
        
        # 1. Числовые признаки (плавный дрейф)
        for param, level_cfg in NUMERIC_CONFIG.items():
            target_mean, sigma = level_cfg[текущее_состояние]
            
            if is_anomaly:
                val = _anomaly_numeric(param)
            else:
                # Шаг к цели (drift) + гауссовский шум
                drift = (target_mean - предыдущие_числа[param]) * 0.2
                noise = rng.normal(0, sigma * 0.3)
                val = предыдущие_числа[param] + drift + noise
                
                lo, hi = NUMERIC_BOUNDS[param]
                val = float(np.clip(val, lo, hi))
                предыдущие_числа[param] = val  # обновляем только если не аномалия
                
            row[param] = round(val, 2)
            
        # 2. Категориальные признаки
        for param, level_cfg in CATEGORICAL_CONFIG.items():
            options = level_cfg[текущее_состояние]
            val = random.choice(options)
            if is_anomaly:
                val = _anomaly_categorical(param)
            row[param] = val

        row["timestamp"] = current_time.strftime("%Y-%m-%d %H:%M:%S")
        row["state_id"]  = текущее_состояние
        row["is_anomaly"] = int(is_anomaly)

        records.append(row)
        state_counts[текущее_состояние] += 1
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
