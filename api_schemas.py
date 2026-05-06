from typing import List, Optional

from pydantic import BaseModel, Field

class MeasurementInput(BaseModel):
    temperature: float = Field(..., description="Температура (°C)")
    humidity: float = Field(..., description="Влажность (%)")
    particles: float = Field(..., description="Концентрация частиц (µg/m³)")
    light_pollution: float = Field(..., description="Световое загрязнение (Bortle)")
    cloudiness: str = Field(..., description="Облачность")
    sun_position: str = Field(..., description="Положение Солнца")
    moon_position: str = Field(..., description="Положение Луны")
    moon_phase: str = Field(..., description="Фаза Луны")

    def to_russian_dict(self) -> dict:
        return {
            "Температура": self.temperature,
            "Влажность": self.humidity,
            "Концентрация частиц": self.particles,
            "Световое загрязнение": self.light_pollution,
            "Облачность": self.cloudiness,
            "Положение Солнца": self.sun_position,
            "Положение Луны": self.moon_position,
            "Фаза Луны": self.moon_phase,
        }

    def to_ml_dict(self) -> dict:
        return {
            "temperature": self.temperature,
            "humidity": self.humidity,
            "particles": self.particles,
            "light_pollution": self.light_pollution,
            "cloudiness": self.cloudiness,
            "sun_position": self.sun_position,
            "moon_position": self.moon_position,
            "moon_phase": self.moon_phase,
        }


class SymbolicResult(BaseModel):
    state_level: int = Field(..., description="Уровень состояния (1-4)")
    previous_level: Optional[int] = Field(None, description="Предыдущий уровень состояния")
    state_name: str = Field(..., description="Название состояния")
    dynamics: Optional[str] = Field(None, description="Динамика (Улучшение/Стабильно/Ухудшение/None)")
    explanation: str = Field(..., description="Объяснение экспертной системы")


class MLResult(BaseModel):
    predicted_state: int = Field(..., description="Предсказанный класс состояния (1-4)")
    confidence: float = Field(..., description="Уверенность сети в процентах")
    probabilities: List[float] = Field(..., description="Вероятности по классам")


class ClassificationResponse(BaseModel):
    symbolic_ai: SymbolicResult
    lstm_model: MLResult


class KBParameterSchema(BaseModel):
    id: int
    name: str
    unit: Optional[str] = None
    data_type: str


class KBStateSchema(BaseModel):
    id: int
    name: str
    severity_level: int
