"""
models.py — SQLAlchemy ORM layer for the Astronomy Environment Monitoring System.

Architecture separates two logical databases:
  - Knowledge Base  : KBParameter, KBState, KBSeverityMapping
  - Monitoring Base : Measurement, History
Both are stored in a single SQLite file (astronomy.db) for simplicity.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
)
from sqlalchemy.orm import DeclarativeBase, relationship, sessionmaker


# ──────────────────────────────────────────────
# Base
# ──────────────────────────────────────────────

class Base(DeclarativeBase):
    # Allow classic Column()-style declarations alongside plain Python
    # type annotations (e.g. on relationship attributes).  Without this
    # flag SQLAlchemy 2.x raises ArgumentError for any non-Mapped[] hint.
    __allow_unmapped__ = True


# ──────────────────────────────────────────────
# Knowledge Base tables
# ──────────────────────────────────────────────

class KBParameter(Base):
    """
    Describes a measurable environmental parameter.

    data_type: 'numeric' | 'categorical'
    """
    __tablename__ = "kb_parameter"

    id: int = Column(Integer, primary_key=True, autoincrement=True)
    name: str = Column(String(128), nullable=False, unique=True)
    unit: str | None = Column(String(32), nullable=True)          # e.g. "°C", "%", or None
    data_type: str = Column(
        String(16),
        nullable=False,
        default="numeric",
    )

    __table_args__ = (
        CheckConstraint("data_type IN ('numeric', 'categorical')", name="ck_parameter_data_type"),
    )

    # relationships
    severity_mappings: list[KBSeverityMapping] = relationship(
        "KBSeverityMapping", back_populates="parameter", cascade="all, delete-orphan"
    )
    measurements: list[Measurement] = relationship(
        "Measurement", back_populates="parameter", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"<KBParameter id={self.id} name={self.name!r} type={self.data_type}>"


class KBState(Base):
    """
    Represents a qualitative observation state (severity level 1-4).

    severity_level:
      1 → Благоприятное   (Favourable)
      2 → Удовлетворительное (Satisfactory)
      3 → Неблагоприятное (Unfavourable)
      4 → Критическое     (Critical)
    """
    __tablename__ = "kb_state"

    id: int = Column(Integer, primary_key=True, autoincrement=True)
    name: str = Column(String(64), nullable=False, unique=True)
    severity_level: int = Column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint("severity_level BETWEEN 1 AND 4", name="ck_state_severity"),
    )

    # relationships
    # NOTE: KBSeverityMapping links by severity_level VALUE, not by FK to
    # kb_state.id, so no ORM relationship is defined here.  Use a session
    # query: session.query(KBSeverityMapping).filter_by(severity_level=state.severity_level)
    history_entries: list[History] = relationship(
        "History", back_populates="state"
    )

    def __repr__(self) -> str:
        return f"<KBState id={self.id} name={self.name!r} level={self.severity_level}>"


class KBSeverityMapping(Base):
    """
    Maps a parameter to a severity level, defining acceptable value ranges.

    For numeric parameters  : min_val and max_val are used.
    For categorical parameters: categorical_value holds the allowed string value.
    """
    __tablename__ = "kb_severity_mapping"

    id: int = Column(Integer, primary_key=True, autoincrement=True)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)
    severity_level: int = Column(Integer, nullable=False)
    # numeric range (inclusive bounds stored; half-open semantics are enforced in app logic)
    min_val: float | None = Column(Float, nullable=True)
    max_val: float | None = Column(Float, nullable=True)
    # categorical
    categorical_value: str | None = Column(String(128), nullable=True)

    __table_args__ = (
        CheckConstraint("severity_level BETWEEN 1 AND 4", name="ck_mapping_severity"),
    )

    # relationships
    parameter: KBParameter = relationship("KBParameter", back_populates="severity_mappings")

    def __repr__(self) -> str:
        if self.categorical_value is not None:
            return (
                f"<KBSeverityMapping param={self.parameter_id} "
                f"level={self.severity_level} val={self.categorical_value!r}>"
            )
        return (
            f"<KBSeverityMapping param={self.parameter_id} "
            f"level={self.severity_level} [{self.min_val}, {self.max_val}]>"
        )


class KBEvaluation(Base):
    __tablename__ = "kb_evaluation"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    name: str = Column(String(128), nullable=False, unique=True)

class KBClinicalPicture(Base):
    __tablename__ = "kb_clinical_picture"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    name: str = Column(String(128), nullable=False, unique=True)
    
class KBClinicalMapping(Base):
    __tablename__ = "kb_clinical_mapping"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    clinical_picture_id: int = Column(Integer, ForeignKey("kb_clinical_picture.id"), nullable=False)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)

class KBStateMapping(Base):
    __tablename__ = "kb_state_mapping"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    state_id: int = Column(Integer, ForeignKey("kb_state.id"), nullable=False)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)

class KBNormalValues(Base):
    __tablename__ = "kb_normal_values"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)
    min_val: float | None = Column(Float, nullable=True)
    max_val: float | None = Column(Float, nullable=True)

class KBPossibleValues(Base):
    __tablename__ = "kb_possible_values"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)
    min_val: float | None = Column(Float, nullable=True)
    max_val: float | None = Column(Float, nullable=True)

class KBSuitabilityValues(Base):
    __tablename__ = "kb_suitability_values"
    id: int = Column(Integer, primary_key=True, autoincrement=True)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)
    min_val: float | None = Column(Float, nullable=True)
    max_val: float | None = Column(Float, nullable=True)


# ──────────────────────────────────────────────
# Monitoring Base tables
# ──────────────────────────────────────────────

class Measurement(Base):
    """
    Stores a single sensor reading.

    value is persisted as TEXT for universality (works for both numeric and
    categorical readings). Numeric conversion is performed at the application layer.
    """
    __tablename__ = "measurement"

    id: int = Column(Integer, primary_key=True, autoincrement=True)
    timestamp: datetime = Column(DateTime, nullable=False, index=True)
    parameter_id: int = Column(Integer, ForeignKey("kb_parameter.id"), nullable=False)
    value: str = Column(Text, nullable=False)   # stored as string, cast on read

    # relationships
    parameter: KBParameter = relationship("KBParameter", back_populates="measurements")

    def numeric_value(self) -> float:
        """Return value as float. Raises ValueError for categorical parameters."""
        return float(self.value)

    def __repr__(self) -> str:
        return (
            f"<Measurement id={self.id} param={self.parameter_id} "
            f"ts={self.timestamp} val={self.value!r}>"
        )


class History(Base):
    """
    Records the diagnosed observation state at a given point in time.

    dynamics  : qualitative trend description (e.g. 'improving', 'stable', 'worsening')
    evaluation: free-text evaluation note
    """
    __tablename__ = "history"

    id: int = Column(Integer, primary_key=True, autoincrement=True)
    timestamp: datetime = Column(DateTime, nullable=False, index=True)
    state_id: int = Column(Integer, ForeignKey("kb_state.id"), nullable=False)
    dynamics: str | None = Column(String(32), nullable=True)
    evaluation: str | None = Column(Text, nullable=True)

    # relationships
    state: KBState = relationship("KBState", back_populates="history_entries")

    def __repr__(self) -> str:
        return (
            f"<History id={self.id} ts={self.timestamp} "
            f"state={self.state_id} dynamics={self.dynamics!r}>"
        )


# ──────────────────────────────────────────────
# Engine / session factory helpers
# ──────────────────────────────────────────────

DATABASE_URL = "sqlite:///astronomy.db"


def get_engine(url: str = DATABASE_URL):
    """Create and return an SQLAlchemy engine."""
    return create_engine(url, echo=False, connect_args={"check_same_thread": False})


def get_session_factory(engine=None):
    """Return a bound Session factory."""
    if engine is None:
        engine = get_engine()
    return sessionmaker(bind=engine, autoflush=False, autocommit=False)


def init_db(engine=None) -> None:
    """Create all tables in the database (idempotent)."""
    if engine is None:
        engine = get_engine()
    Base.metadata.create_all(engine)


if __name__ == "__main__":
    engine = get_engine()
    init_db(engine)
    print("✅  astronomy.db initialised — all tables created.")
