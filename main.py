import logging
import datetime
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
    from models import get_engine, init_db
    init_db(get_engine())

    global expert_system, lstm_predictor
    logger.info("Initializing AstronomyExpertSystem...")
    expert_system = AstronomyExpertSystem()
    # Force loading KB rules into memory
    _ = expert_system.правила

    logger.info("Initializing AstronomyLSTMPredictor...")
    lstm_predictor = AstronomyLSTMPredictor()

    # Seed KBEvaluations if empty or if it has old values
    from models import KBEvaluation, KBState
    db = SessionFactory()
    existing_evals = db.query(KBEvaluation).count()
    if existing_evals != 2:
        db.query(KBEvaluation).delete()
        db.add_all([
            KBEvaluation(name="пригодна"),
            KBEvaluation(name="есть помехи для наблюдения")
        ])
        db.commit()
    
    # Ensure KBState level 1 exists and has correct name
    state1 = db.query(KBState).filter_by(severity_level=1).first()
    if state1:
        if state1.name != "Благоприятное":
            try:
                state1.name = "Благоприятное"
                db.commit()
            except Exception:
                db.rollback()
    else:
        existing = db.query(KBState).filter_by(name="Благоприятное").first()
        if existing:
            existing.severity_level = 1
        else:
            db.add(KBState(name="Благоприятное", severity_level=1))
        try:
            db.commit()
        except Exception:
            db.rollback()
    
    db.close()
    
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
    now = datetime.datetime.utcnow()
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
        previous_level=prev_state_level,
        state_name=expert_result.название_состояния,
        dynamics=expert_result.динамика,
        explanation=expert_result.объяснение
    )

    ml_res = MLResult(
        predicted_state=lstm_result_raw["состояние"],
        confidence=lstm_result_raw["уверенность_процент"],
        probabilities=lstm_result_raw["вероятности"]
    )

    # Save to history
    # Determine evaluation
    evaluation_str = "Пригодна" if expert_result.итоговый_уровень <= 2 else "Непригодна"

    current_state_obj = db.query(KBState).filter(KBState.severity_level == expert_result.итоговый_уровень).first()
    if not current_state_obj:
        current_state_obj = db.query(KBState).first()
    
    if current_state_obj:
        new_history = History(
            timestamp=datetime.datetime.now(),
            state_id=current_state_obj.id,
            dynamics=expert_result.динамика,
            evaluation=evaluation_str
        )
        db.add(new_history)
        db.commit()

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

@app.get("/api/history")
def get_history(db: Session = Depends(get_db)):
    """Получение журнала последних 5 оценок."""
    history_records = db.query(History).order_by(History.timestamp.desc()).limit(5).all()
    result = []
    for h in history_records:
        result.append({
            "timestamp": h.timestamp.isoformat(),
            "state_level": h.state.severity_level if h.state else 0,
            "state_name": h.state.name if h.state else "Удаленное состояние",
            "dynamics": h.dynamics,
            "evaluation": h.evaluation
        })
    return result

@app.get("/api/kb/mappings")
def get_kb_mappings(db: Session = Depends(get_db)):
    """Получение всех правил (mappings)."""
    from models import KBSeverityMapping
    mappings = db.query(KBSeverityMapping).all()
    result = []
    for m in mappings:
        result.append({
            "id": m.id,
            "parameter_id": m.parameter_id,
            "parameter_name": m.parameter.name,
            "severity_level": m.severity_level,
            "min_val": m.min_val,
            "max_val": m.max_val,
            "categorical_value": m.categorical_value
        })
    return result

from pydantic import BaseModel
class MappingCreate(BaseModel):
    parameter_id: int
    severity_level: int
    min_val: float | None = None
    max_val: float | None = None
    categorical_value: str | None = None

@app.post("/api/kb/mappings")
def add_kb_mapping(mapping: MappingCreate, db: Session = Depends(get_db)):
    from models import KBSeverityMapping
    new_mapping = KBSeverityMapping(
        parameter_id=mapping.parameter_id,
        severity_level=mapping.severity_level,
        min_val=mapping.min_val,
        max_val=mapping.max_val,
        categorical_value=mapping.categorical_value
    )
    db.add(new_mapping)
    db.commit()
    return {"status": "success"}

@app.delete("/api/kb/mappings/{mapping_id}")
def delete_kb_mapping(mapping_id: int, db: Session = Depends(get_db)):
    from models import KBSeverityMapping
    obj = db.query(KBSeverityMapping).filter(KBSeverityMapping.id == mapping_id).first()
    if obj:
        db.delete(obj)
        db.commit()
    return {"status": "success"}

@app.post("/api/kb/table/{table_type}")
def add_kb_table_row(table_type: str, mapping: MappingCreate, db: Session = Depends(get_db)):
    from models import KBNormalValues, KBPossibleValues, KBSuitabilityValues
    ModelClass = None
    if table_type == "kb-normal": ModelClass = KBNormalValues
    elif table_type == "kb-possible": ModelClass = KBPossibleValues
    elif table_type == "kb-suitability": ModelClass = KBSuitabilityValues
    
    if ModelClass:
        db.add(ModelClass(
            parameter_id=mapping.parameter_id,
            min_val=mapping.min_val,
            max_val=mapping.max_val
        ))
        db.commit()
    return {"status": "success"}

@app.delete("/api/kb/table/{table_type}/{mapping_id}")
def delete_kb_table_row(table_type: str, mapping_id: int, db: Session = Depends(get_db)):
    from models import KBNormalValues, KBPossibleValues, KBSuitabilityValues
    ModelClass = None
    if table_type == "kb-normal": ModelClass = KBNormalValues
    elif table_type == "kb-possible": ModelClass = KBPossibleValues
    elif table_type == "kb-suitability": ModelClass = KBSuitabilityValues
    
    if ModelClass:
        obj = db.query(ModelClass).filter(ModelClass.id == mapping_id).first()
        if obj:
            db.delete(obj)
            db.commit()
    return {"status": "success"}

@app.get("/api/kb/table/{table_type}")
def get_kb_table_rows(table_type: str, db: Session = Depends(get_db)):
    from models import KBNormalValues, KBPossibleValues, KBSuitabilityValues
    ModelClass = None
    if table_type == "kb-normal": ModelClass = KBNormalValues
    elif table_type == "kb-possible": ModelClass = KBPossibleValues
    elif table_type == "kb-suitability": ModelClass = KBSuitabilityValues
    
    if not ModelClass: return []
    
    mappings = db.query(ModelClass).all()
    return [{
        "id": m.id,
        "parameter_id": m.parameter_id,
        "min_val": m.min_val,
        "max_val": m.max_val
    } for m in mappings]

@app.get("/api/kb/check")
def check_kb_completeness(db: Session = Depends(get_db)):
    """Проверка полноты знаний (разрывы в числовых диапазонах)."""
    from models import KBSeverityMapping
    parameters = db.query(KBParameter).filter(KBParameter.data_type == 'numeric').all()
    reports = []
    
    for p in parameters:
        mappings = db.query(KBSeverityMapping).filter(KBSeverityMapping.parameter_id == p.id).all()
        # Сортируем интервалы по min_val
        intervals = []
        for m in mappings:
            # Для проверки примем None как бесконечность
            min_v = m.min_val if m.min_val is not None else float('-inf')
            max_v = m.max_val if m.max_val is not None else float('inf')
            intervals.append((min_v, max_v))
            
        intervals.sort(key=lambda x: x[0])
        
        gaps = []
        if not intervals:
            reports.append(f"Параметр [{p.name}]: нет правил.")
            continue
            
        current_max = intervals[0][1]
        for i in range(1, len(intervals)):
            min_v, max_v = intervals[i]
            if min_v > current_max:
                # Разрыв
                gaps.append(f"({current_max} - {min_v})")
            current_max = max(current_max, max_v)
            
        if gaps:
            reports.append(f"Параметр [{p.name}]: обнаружен разрыв в диапазоне {', '.join(gaps)}")
            
    if not reports:
        reports.append("База знаний полна и непротиворечива.")
        
    return {"report": reports}

class SimpleNameCreate(BaseModel):
    name: str

@app.post("/api/kb/parameters")
def add_kb_parameter(item: SimpleNameCreate, db: Session = Depends(get_db)):
    db.add(KBParameter(name=item.name, data_type="numeric"))
    db.commit()
    return {"status": "success"}

@app.delete("/api/kb/parameters/{id}")
def delete_kb_parameter(id: int, db: Session = Depends(get_db)):
    obj = db.query(KBParameter).filter(KBParameter.id == id).first()
    if obj:
        # related mappings are cascade deleted
        db.delete(obj)
        db.commit()
    return {"status": "success"}

@app.post("/api/kb/states")
def add_kb_state(item: SimpleNameCreate, db: Session = Depends(get_db)):
    states = db.query(KBState).all()
    max_val = max([s.severity_level for s in states] + [0])
    new_level = min(max_val + 1, 4)
    db.add(KBState(name=item.name, severity_level=new_level))
    db.commit()
    return {"status": "success"}

@app.delete("/api/kb/states/{id}")
def delete_kb_state(id: int, db: Session = Depends(get_db)):
    obj = db.query(KBState).filter(KBState.id == id).first()
    if obj:
        db.delete(obj)
        db.commit()
    return {"status": "success"}

@app.get("/api/kb/evaluations")
def get_kb_evaluations(db: Session = Depends(get_db)):
    from models import KBEvaluation
    return db.query(KBEvaluation).all()

@app.post("/api/kb/evaluations")
def add_kb_evaluation(item: SimpleNameCreate, db: Session = Depends(get_db)):
    from models import KBEvaluation
    db.add(KBEvaluation(name=item.name))
    db.commit()
    return {"status": "success"}

@app.delete("/api/kb/evaluations/{id}")
def delete_kb_evaluation(id: int, db: Session = Depends(get_db)):
    from models import KBEvaluation
    obj = db.query(KBEvaluation).filter(KBEvaluation.id == id).first()
    if obj:
        db.delete(obj)
        db.commit()
    return {"status": "success"}

@app.get("/api/kb/clinical_pictures")
def get_kb_clinical_pictures(db: Session = Depends(get_db)):
    from models import KBClinicalPicture
    return db.query(KBClinicalPicture).all()

@app.post("/api/kb/clinical_pictures")
def add_kb_clinical_picture(item: SimpleNameCreate, db: Session = Depends(get_db)):
    from models import KBClinicalPicture
    db.add(KBClinicalPicture(name=item.name))
    db.commit()
    return {"status": "success"}

@app.get("/api/kb/clinical_mappings/{cp_id}")
def get_clinical_mappings(cp_id: int, db: Session = Depends(get_db)):
    from models import KBClinicalMapping
    mappings = db.query(KBClinicalMapping).filter(KBClinicalMapping.clinical_picture_id == cp_id).all()
    selected_ids = [m.parameter_id for m in mappings]
    
    all_params = db.query(KBParameter).all()
    
    available = [{"id": p.id, "name": p.name} for p in all_params if p.id not in selected_ids]
    selected = [{"id": p.id, "name": p.name} for p in all_params if p.id in selected_ids]
    
@app.get("/api/kb/dual_list/{list_type}/{parent_id}")
def get_dual_list_data(list_type: str, parent_id: int, db: Session = Depends(get_db)):
    from models import KBClinicalMapping, KBParameter, KBSeverityMapping, KBNormalValues
    
    if list_type in ["kb-clinical", "kb-clinical-states"]:
        from models import KBClinicalMapping, KBStateMapping, KBParameter
        if list_type == "kb-clinical":
            mappings = db.query(KBClinicalMapping).filter(KBClinicalMapping.clinical_picture_id == parent_id).all()
        else:
            mappings = db.query(KBStateMapping).filter(KBStateMapping.state_id == parent_id).all()
            
        selected_ids = [m.parameter_id for m in mappings]
        
        all_params = db.query(KBParameter).all()
        available = [{"id": p.id, "name": p.name} for p in all_params if p.id not in selected_ids]
        selected = [{"id": p.id, "name": p.name} for p in all_params if p.id in selected_ids]
        return {"available": available, "selected": selected}
        
    elif list_type in ["kb-normal", "kb-possible"]:
        from models import KBPossibleValues
        severity_mappings = db.query(KBSeverityMapping).filter(KBSeverityMapping.parameter_id == parent_id).all()
        
        if list_type == "kb-normal":
            target_values = db.query(KBNormalValues).filter(KBNormalValues.parameter_id == parent_id).all()
        else:
            target_values = db.query(KBPossibleValues).filter(KBPossibleValues.parameter_id == parent_id).all()
        
        selected = []
        available = []
        
        for sm in severity_mappings:
            if sm.categorical_value is not None:
                continue # Skip scalar parameters
            name_str = f"От {sm.min_val} до {sm.max_val}"
            is_selected = any(nv.min_val == sm.min_val and nv.max_val == sm.max_val for nv in target_values)
            item = {
                "id": sm.id, 
                "name": name_str,
                "min_val": sm.min_val,
                "max_val": sm.max_val
            }
            if is_selected:
                selected.append(item)
            else:
                available.append(item)
                
        return {"available": available, "selected": selected}
    
    return {"available": [], "selected": []}

class UniversalRelPayload(BaseModel):
    relation_type: str
    parent_id: int
    child_ids: list[int]
    action: str

@app.post("/api/kb/rel")
def handle_universal_relation(payload: UniversalRelPayload, db: Session = Depends(get_db)):
    from models import KBClinicalMapping, KBStateMapping, KBSeverityMapping, KBNormalValues, KBPossibleValues
    
    if payload.relation_type in ["kb-clinical", "kb-clinical-states"]:
        ModelClass = KBClinicalMapping if payload.relation_type == "kb-clinical" else KBStateMapping
        parent_col = "clinical_picture_id" if payload.relation_type == "kb-clinical" else "state_id"
        
        for pid in payload.child_ids:
            if payload.action == "add":
                kwargs = {parent_col: payload.parent_id, "parameter_id": pid}
                exists = db.query(ModelClass).filter_by(**kwargs).first()
                if not exists:
                    db.add(ModelClass(**kwargs))
            elif payload.action == "remove":
                db.query(ModelClass).filter(
                    getattr(ModelClass, parent_col) == payload.parent_id,
                    ModelClass.parameter_id == pid
                ).delete(synchronize_session=False)
        db.commit()
        
    elif payload.relation_type in ["kb-normal", "kb-possible"]:
        from models import KBPossibleValues
        ModelClass = KBNormalValues if payload.relation_type == "kb-normal" else KBPossibleValues
        
        for mapping_id in payload.child_ids:
            sm = db.query(KBSeverityMapping).filter_by(id=mapping_id).first()
            if not sm or sm.categorical_value is not None: continue
            
            if payload.action == "add":
                exists = db.query(ModelClass).filter_by(
                    parameter_id=payload.parent_id, 
                    min_val=sm.min_val, 
                    max_val=sm.max_val
                ).first()
                if not exists:
                    db.add(ModelClass(parameter_id=payload.parent_id, min_val=sm.min_val, max_val=sm.max_val))
            elif payload.action == "remove":
                db.query(ModelClass).filter_by(
                    parameter_id=payload.parent_id,
                    min_val=sm.min_val,
                    max_val=sm.max_val
                ).delete(synchronize_session=False)
        db.commit()
        
    return {"status": "success"}

@app.get("/api/kb/limits")
def get_parameter_limits(db: Session = Depends(get_db)):
    """
    Returns global min/max limits for each parameter.
    Limits are defined by the KBSeverityMappings that are NOT in KBNormalValues 
    (i.e., the ones remaining in the 'Возможные значения' column).
    """
    from models import KBSeverityMapping, KBNormalValues, KBParameter
    
    parameters = db.query(KBParameter).all()
    limits = {}
    
    for p in parameters:
        # All severity mappings for this parameter
        all_sm = db.query(KBSeverityMapping).filter_by(parameter_id=p.id).all()
        # All normal values
        nv_list = db.query(KBNormalValues).filter_by(parameter_id=p.id).all()
        
        # Mappings that are NOT normal values (i.e. 'Возможные')
        possible_mappings = []
        for sm in all_sm:
            if sm.min_val is None or sm.max_val is None:
                continue
            is_normal = any(nv.min_val == sm.min_val and nv.max_val == sm.max_val for nv in nv_list)
            if not is_normal:
                possible_mappings.append(sm)
        
        if possible_mappings:
            global_min = min(sm.min_val for sm in possible_mappings)
            global_max = max(sm.max_val for sm in possible_mappings)
            
            ru_to_en = {
                "Температура": "temperature",
                "Влажность": "humidity",
                "Концентрация частиц": "particles",
                "Световое загрязнение": "light_pollution"
            }
            en_key = ru_to_en.get(p.name)
            if en_key:
                limits[en_key] = {"min": global_min, "max": global_max, "name": p.name}
                
    return limits

# Mount static files at the end to avoid shadowing API routes
app.mount("/", StaticFiles(directory="static", html=True), name="static")
