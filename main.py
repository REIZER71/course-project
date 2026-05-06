import logging
from datetime import datetime
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from models import get_engine, get_session_factory, Measurement, KBParameter, KBState, History
from api_schemas import (
    MeasurementInput, ClassificationResponse, SymbolicResult, MLResult,
    KBParameterSchema, KBStateSchema
)
from expert_solver import AstronomyExpertSystem
from ml_solver import AstronomyLSTMPredictor

import logging
import pydantic.json_schema

# Monkeypatch for Pydantic 'custOm_error' bug
if not hasattr(pydantic.json_schema.GenerateJsonSchema, 'custOm_error_schema'):
    pydantic.json_schema.GenerateJsonSchema.custOm_error_schema = getattr(
        pydantic.json_schema.GenerateJsonSchema, 'custom_error_schema'
    )

logger = logging.getLogger(__name__)
# Global instances
expert_system: AstronomyExpertSystem = None
lstm_predictor: AstronomyLSTMPredictor = None
engine = get_engine()
SessionFactory = get_session_factory(engine)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global expert_system, lstm_predictor
    logger.info("Initializing AstronomyExpertSystem...")
    expert_system = AstronomyExpertSystem()
    # Force loading KB rules into memory
    _ = expert_system.правила

    logger.info("Initializing AstronomyLSTMPredictor...")
    lstm_predictor = AstronomyLSTMPredictor()
    
    yield
    # Cleanup if needed
    logger.info("Shutting down...")


app = FastAPI(
    title="Astronomy Environment Monitoring API",
    description="API for classifying astronomical observation conditions using Symbolic AI and LSTM.",
    version="1.0.0",
    lifespan=lifespan
)


def get_db():
    db = SessionFactory()
    try:
        yield db
    finally:
        db.close()


@app.post("/api/classify", response_model=ClassificationResponse)
def classify_measurements(input_data: MeasurementInput, db: Session = Depends(get_db)):
    """
    Принимает текущие измерения, сохраняет их в БД, и возвращает оценку
    от экспертной системы и предсказание от LSTM модели.
    """
    now = datetime.utcnow()
    ru_dict = input_data.to_russian_dict()
    en_dict = input_data.to_ml_dict()

    # 1. Загружаем параметры из БД для получения их ID
    parameters = db.query(KBParameter).all()
    param_name_to_id = {p.name: p.id for p in parameters}

    # 2. Сохраняем новые данные в таблицу measurements
    new_measurements = []
    for name_ru, value in ru_dict.items():
        param_id = param_name_to_id.get(name_ru)
        if param_id is None:
            continue
        new_measurements.append(
            Measurement(
                timestamp=now,
                parameter_id=param_id,
                value=str(value)
            )
        )
    if new_measurements:
        db.add_all(new_measurements)
        db.commit()

    # 3. Извлекаем из БД последние 5 измерений + 1 текущее (итого 6)
    timestamps_records = (
        db.query(Measurement.timestamp)
        .distinct()
        .order_by(Measurement.timestamp.desc())
        .limit(6)
        .all()
    )
    timestamps = [r[0] for r in timestamps_records]
    timestamps.sort()  # Сортируем по возрастанию времени для LSTM

    # Маппинг для конвертации русских названий в английские
    ru_to_en = {
        "Температура": "temperature",
        "Влажность": "humidity",
        "Концентрация частиц": "particles",
        "Световое загрязнение": "light_pollution",
        "Облачность": "cloudiness",
        "Положение Солнца": "sun_position",
        "Положение Луны": "moon_position",
        "Фаза Луны": "moon_phase",
    }

    window = []
    for ts in timestamps:
        meas_records = (
            db.query(Measurement)
            .join(KBParameter)
            .filter(Measurement.timestamp == ts)
            .all()
        )
        ts_dict = {}
        for m in meas_records:
            en_key = ru_to_en.get(m.parameter.name)
            if en_key:
                ts_dict[en_key] = m.numeric_value() if m.parameter.data_type == "numeric" else m.value
        window.append(ts_dict)

    # Паддинг, если измерений в БД меньше 6 (например, при самом первом запуске)
    while len(window) < 6:
        window.insert(0, window[0] if window else en_dict)

    # 4. Вызов экспертной системы
    last_history = db.query(History).order_by(History.timestamp.desc()).first()
    prev_state_level = last_history.state.severity_level if last_history else 1
    
    expert_result = expert_system.evaluate_state(
        current_measurements=ru_dict,
        previous_state_level=prev_state_level
    )

    # 5. Вызов LSTM модели
    lstm_result_raw = lstm_predictor.predict(window)

    # 6. Формирование ответа
    symbolic_res = SymbolicResult(
        state_level=expert_result.итоговый_уровень,
        state_name=expert_result.название_состояния,
        dynamics=expert_result.динамика,
        explanation=expert_result.объяснение
    )

    ml_res = MLResult(
        predicted_state=lstm_result_raw["состояние"],
        confidence=lstm_result_raw["уверенность_процент"],
        probabilities=lstm_result_raw["вероятности"]
    )

    return ClassificationResponse(symbolic_ai=symbolic_res, lstm_model=ml_res)


@app.get("/api/kb/parameters", response_model=list[KBParameterSchema])
def get_kb_parameters(db: Session = Depends(get_db)):
    """Вывод списка параметров базы знаний."""
    parameters = db.query(KBParameter).all()
    return parameters


@app.get("/api/kb/states", response_model=list[KBStateSchema])
def get_kb_states(db: Session = Depends(get_db)):
    """Вывод списка возможных состояний."""
    states = db.query(KBState).all()
    return states


@app.post("/api/kb/reload")
def reload_knowledge_base():
    """Принудительное обновление правил экспертной системы в памяти без перезагрузки сервера."""
    expert_system.сбросить_кэш()
    _ = expert_system.правила
    return {"status": "success", "message": "Knowledge base rules reloaded successfully."}

# Mount static files at the end to avoid shadowing API routes
app.mount("/", StaticFiles(directory="static", html=True), name="static")
