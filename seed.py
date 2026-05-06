"""
seed.py — Populate the Knowledge Base tables of astronomy.db.

Run:
    python seed.py

Idempotent: safe to run multiple times; duplicates are skipped.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass, field
from typing import Optional

from models import (
    KBParameter,
    KBSeverityMapping,
    KBState,
    get_engine,
    get_session_factory,
    init_db,
)
from schemas import SeedReport


# ──────────────────────────────────────────────
# Static data definitions
# ──────────────────────────────────────────────

@dataclass
class _StateSpec:
    name: str
    severity_level: int


@dataclass
class _MapSpec:
    severity_level: int
    min_val: Optional[float] = None
    max_val: Optional[float] = None
    categorical_value: Optional[str] = None


@dataclass
class _ParamSpec:
    name: str
    unit: Optional[str]
    data_type: str
    mappings: list[_MapSpec] = field(default_factory=list)


STATES: list[_StateSpec] = [
    _StateSpec("Благоприятное",      1),
    _StateSpec("Удовлетворительное", 2),
    _StateSpec("Неблагоприятное",    3),
    _StateSpec("Критическое",        4),
]

PARAMETERS: list[_ParamSpec] = [

    _ParamSpec("Температура", "°C", "numeric", [
        _MapSpec(1, min_val=-10.0, max_val=5.0),
        _MapSpec(2, min_val=-15.0, max_val=-10.0),
        _MapSpec(2, min_val=5.0,   max_val=10.0),
        _MapSpec(3, min_val=-20.0, max_val=-15.0),
        _MapSpec(3, min_val=10.0,  max_val=20.0),
        _MapSpec(4, min_val=-30.0, max_val=-20.0),
        _MapSpec(4, min_val=20.0,  max_val=30.0),
    ]),

    _ParamSpec("Влажность", "%", "numeric", [
        _MapSpec(1, min_val=20.0,  max_val=40.0),
        _MapSpec(2, min_val=40.0,  max_val=60.0),
        _MapSpec(3, min_val=60.0,  max_val=80.0),
        _MapSpec(4, min_val=80.0,  max_val=100.0),
    ]),

    _ParamSpec("Концентрация частиц", "µg/m³", "numeric", [
        _MapSpec(1, min_val=0.0,  max_val=10.0),
        _MapSpec(2, min_val=10.0, max_val=15.0),
        _MapSpec(3, min_val=15.0, max_val=30.0),
        _MapSpec(4, min_val=30.0, max_val=70.0),
    ]),

    _ParamSpec("Световое загрязнение", "Bortle", "numeric", [
        _MapSpec(1, min_val=1.0, max_val=2.0),
        _MapSpec(2, min_val=2.0, max_val=3.0),
        _MapSpec(3, min_val=3.0, max_val=6.0),
        _MapSpec(4, min_val=6.0, max_val=9.0),
    ]),

    _ParamSpec("Облачность", None, "categorical", [
        _MapSpec(1, categorical_value="ясно"),
        _MapSpec(2, categorical_value="переменная облачность"),
        _MapSpec(3, categorical_value="облачно"),
        _MapSpec(4, categorical_value="пасмурно"),
    ]),

    _ParamSpec("Положение Солнца", None, "categorical", [
        _MapSpec(1, categorical_value="за горизонтом"),
        _MapSpec(2, categorical_value="за горизонтом"),
        _MapSpec(3, categorical_value="за горизонтом"),
        _MapSpec(4, categorical_value="над горизонтом"),
    ]),

    _ParamSpec("Положение Луны", None, "categorical", [
        _MapSpec(1, categorical_value="за горизонтом"),
        _MapSpec(2, categorical_value="над горизонтом"),
        _MapSpec(3, categorical_value="над горизонтом"),
        _MapSpec(4, categorical_value="над горизонтом"),
    ]),

    _ParamSpec("Фаза Луны", None, "categorical", [
        _MapSpec(2, categorical_value="новолуние"),
        _MapSpec(2, categorical_value="растущий серп"),
        _MapSpec(2, categorical_value="убывающий серп"),
        _MapSpec(3, categorical_value="первая четверть"),
        _MapSpec(3, categorical_value="последняя четверть"),
        _MapSpec(3, categorical_value="растущая Луна"),
        _MapSpec(3, categorical_value="полнолуние"),
        _MapSpec(3, categorical_value="убывающая Луна"),
    ]),
]


# ──────────────────────────────────────────────
# Seeding logic
# ──────────────────────────────────────────────

def _seed_states(session) -> int:
    created = 0
    for s in STATES:
        if not session.query(KBState).filter_by(severity_level=s.severity_level).first():
            session.add(KBState(name=s.name, severity_level=s.severity_level))
            created += 1
    session.flush()
    return created


def _seed_parameters(session) -> tuple[int, int]:
    params_created = mappings_created = 0
    for spec in PARAMETERS:
        obj = session.query(KBParameter).filter_by(name=spec.name).first()
        if not obj:
            obj = KBParameter(name=spec.name, unit=spec.unit, data_type=spec.data_type)
            session.add(obj)
            session.flush()
            params_created += 1

        for m in spec.mappings:
            dup = session.query(KBSeverityMapping).filter_by(
                parameter_id=obj.id,
                severity_level=m.severity_level,
                min_val=m.min_val,
                max_val=m.max_val,
                categorical_value=m.categorical_value,
            ).first()
            if not dup:
                session.add(KBSeverityMapping(
                    parameter_id=obj.id,
                    severity_level=m.severity_level,
                    min_val=m.min_val,
                    max_val=m.max_val,
                    categorical_value=m.categorical_value,
                ))
                mappings_created += 1

    return params_created, mappings_created


def seed() -> SeedReport:
    engine = get_engine()
    init_db(engine)
    Session = get_session_factory(engine)

    with Session() as session:
        _seed_states(session)
        _seed_parameters(session)
        session.commit()

    with Session() as session:
        report = SeedReport(
            states_created=session.query(KBState).count(),
            parameters_created=session.query(KBParameter).count(),
            mappings_created=session.query(KBSeverityMapping).count(),
        )
    return report


if __name__ == "__main__":
    report = seed()
    print("=" * 50)
    print("  ✅  Knowledge Base seeding complete")
    print("=" * 50)
    print(f"  States     in DB : {report.states_created}")
    print(f"  Parameters in DB : {report.parameters_created}")
    print(f"  Mappings   in DB : {report.mappings_created}")
    print("=" * 50)
