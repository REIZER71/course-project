"""
schemas.py — Pydantic v2 validation schemas for the Astronomy Monitoring System.

Each schema mirrors its ORM counterpart but adds field-level validation
and serialisation helpers.  Three layers are provided per entity:

  *Base   — shared fields / validators
  *Create — payload for INSERT (no id / server-set fields)
  *Read   — full response shape (includes id, relationships, etc.)
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# ──────────────────────────────────────────────────────────────────────────────
# Shared config mixin
# ──────────────────────────────────────────────────────────────────────────────

class _OrmBase(BaseModel):
    """Activates ORM mode so schemas work with SQLAlchemy model instances."""
    model_config = ConfigDict(from_attributes=True)


# ──────────────────────────────────────────────────────────────────────────────
# KBParameter
# ──────────────────────────────────────────────────────────────────────────────

class KBParameterBase(_OrmBase):
    name: str = Field(..., min_length=1, max_length=128, description="Parameter name")
    unit: Optional[str] = Field(None, max_length=32, description="Unit of measurement")
    data_type: Literal["numeric", "categorical"] = Field(
        "numeric", description="'numeric' or 'categorical'"
    )


class KBParameterCreate(KBParameterBase):
    """Payload for creating a new KB parameter."""
    pass


class KBParameterRead(KBParameterBase):
    id: int


# ──────────────────────────────────────────────────────────────────────────────
# KBState
# ──────────────────────────────────────────────────────────────────────────────

class KBStateBase(_OrmBase):
    name: str = Field(..., min_length=1, max_length=64)
    severity_level: int = Field(..., ge=1, le=4, description="Severity level 1-4")


class KBStateCreate(KBStateBase):
    pass


class KBStateRead(KBStateBase):
    id: int


# ──────────────────────────────────────────────────────────────────────────────
# KBSeverityMapping
# ──────────────────────────────────────────────────────────────────────────────

class KBSeverityMappingBase(_OrmBase):
    parameter_id: int = Field(..., gt=0)
    severity_level: int = Field(..., ge=1, le=4)
    min_val: Optional[float] = Field(None, description="Lower bound (numeric params)")
    max_val: Optional[float] = Field(None, description="Upper bound (numeric params)")
    categorical_value: Optional[str] = Field(None, max_length=128)

    @model_validator(mode="after")
    def check_value_consistency(self) -> "KBSeverityMappingBase":
        has_numeric = self.min_val is not None or self.max_val is not None
        has_categorical = self.categorical_value is not None
        if has_numeric and has_categorical:
            raise ValueError(
                "A mapping must use either numeric bounds OR a categorical value, not both."
            )
        if not has_numeric and not has_categorical:
            raise ValueError(
                "A mapping must define at least one of: numeric bounds or categorical_value."
            )
        if has_numeric:
            mn = self.min_val if self.min_val is not None else float("-inf")
            mx = self.max_val if self.max_val is not None else float("inf")
            if mn > mx:
                raise ValueError(f"min_val ({mn}) must be ≤ max_val ({mx}).")
        return self


class KBSeverityMappingCreate(KBSeverityMappingBase):
    pass


class KBSeverityMappingRead(KBSeverityMappingBase):
    id: int


# ──────────────────────────────────────────────────────────────────────────────
# Measurement
# ──────────────────────────────────────────────────────────────────────────────

class MeasurementBase(_OrmBase):
    timestamp: datetime
    parameter_id: int = Field(..., gt=0)
    value: str = Field(..., min_length=1, description="Raw value stored as string")


class MeasurementCreate(MeasurementBase):
    pass


class MeasurementRead(MeasurementBase):
    id: int

    # ── convenience helpers ──────────────────────────────────────────────────

    def as_float(self) -> float:
        """Parse value as float. Raises ValueError for categorical readings."""
        try:
            return float(self.value)
        except ValueError as exc:
            raise ValueError(
                f"Cannot convert value {self.value!r} to float "
                f"(measurement id={self.id})."
            ) from exc


# ──────────────────────────────────────────────────────────────────────────────
# History
# ──────────────────────────────────────────────────────────────────────────────

DYNAMICS_VALUES = Literal["improving", "stable", "worsening", "unknown"]


class HistoryBase(_OrmBase):
    timestamp: datetime
    state_id: int = Field(..., gt=0)
    dynamics: Optional[DYNAMICS_VALUES] = Field(None)
    evaluation: Optional[str] = Field(None, max_length=2048)

    @field_validator("dynamics", mode="before")
    @classmethod
    def normalise_dynamics(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        normalised = v.strip().lower()
        allowed = {"improving", "stable", "worsening", "unknown"}
        if normalised not in allowed:
            raise ValueError(f"dynamics must be one of {allowed}, got {v!r}")
        return normalised


class HistoryCreate(HistoryBase):
    pass


class HistoryRead(HistoryBase):
    id: int
    state: Optional[KBStateRead] = None   # populated when joined


# ──────────────────────────────────────────────────────────────────────────────
# Bulk / composite schemas
# ──────────────────────────────────────────────────────────────────────────────

class SeedReport(BaseModel):
    """Summary returned by seed.py after knowledge-base population."""
    states_created: int
    parameters_created: int
    mappings_created: int


class SynthesisReport(BaseModel):
    """Summary returned by synthesizer.py after CSV generation."""
    total_records: int
    anomaly_records: int
    anomaly_rate_pct: float
    output_file: str
    state_distribution: dict[str, int]
