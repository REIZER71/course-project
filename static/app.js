document.addEventListener('DOMContentLoaded', () => {

    let currentUserRole = 'EXPERT';
    let currentGenericEntityType = null;
    let currentDualListboxType = null;
    let currentTableEditorType = null;
    let currentParentId = null;

    let dictParameters = [];
    let dictEvaluations = [];
    let dictStates = [];
    let dictClinicalPictures = [];
    let paramLimits = {};

    const ruToEnMap = {
        "Температура": "temperature",
        "Влажность": "humidity",
        "Концентрация частиц": "particles",
        "Световое загрязнение": "light_pollution",
        "Облачность": "cloudiness",
        "Положение Солнца": "sun_position",
        "Положение Луны": "moon_position",
        "Фаза Луны": "moon_phase"
    };

    const categoricalOptions = {
        "Облачность": ["ясно", "переменная облачность", "облачно", "пасмурно"],
        "Положение Солнца": ["за горизонтом", "над горизонтом"],
        "Положение Луны": ["за горизонтом", "над горизонтом"],
        "Фаза Луны": [
            "новолуние", "растущий серп", "первая четверть", "растущая Луна", 
            "полнолуние", "убывающая Луна", "последняя четверть", "убывающий серп"
        ]
    };

    const roleSelect = document.getElementById('roleSelect');
    const sidebarMenuItems = document.querySelectorAll('.sidebar-menu li');
    const contentSections = document.querySelectorAll('.content-section');
    const windowTitle = document.getElementById('windowTitle');

    // Monitoring & Evaluation (Specialist)
    const formFieldsContainer = document.getElementById('formFieldsContainer');
    const measurementForm = document.getElementById('measurementForm');
    const resultContainer = document.getElementById('resultContainer');
    const btnSubmit = document.getElementById('btnSubmit');
    const evaluationTableBody = document.getElementById('evaluationTableBody');

    // Generic Lists
    const genericEntityList = document.getElementById('genericEntityList');
    const genericEntityInput = document.getElementById('genericEntityInput');
    const genericEntityAddBtn = document.getElementById('genericEntityAddBtn');

    // Dual Listbox
    const dlParentSelect = document.getElementById('dlParentSelect');
    const dlAvailable = document.getElementById('dlAvailable');
    const dlSelected = document.getElementById('dlSelected');

    // Table Editor
    const teParentSelect = document.getElementById('teParentSelect');
    const teTableBody = document.getElementById('teTableBody');
    const btnTeAdd = document.getElementById('btnTeAdd');

    // ==========================================
    // INIT
    // ==========================================
    async function initApp() {
        try {
            const [pRes, eRes, sRes, cpRes, limRes] = await Promise.all([
                fetch('/api/kb/parameters'),
                fetch('/api/kb/evaluations'),
                fetch('/api/kb/states'),
                fetch('/api/kb/clinical_pictures'),
                fetch('/api/kb/limits')
            ]);
            if (pRes.ok) dictParameters = await pRes.json();
            if (eRes.ok) dictEvaluations = await eRes.json();
            if (sRes.ok) dictStates = await sRes.json();
            if (cpRes.ok) dictClinicalPictures = await cpRes.json();
            if (limRes.ok) paramLimits = await limRes.json();
            
            buildMonitoringForm();
        } catch (e) {
            console.error("Init fetch error", e);
        }
    }

    roleSelect.addEventListener('change', (e) => {
        currentUserRole = e.target.value;
        applyRoleRestrictions();
        
        if (currentUserRole === 'SPECIALIST') {
            document.querySelector('.sidebar-menu li[data-target="monitoring"]').click();
        } else {
            document.querySelector('.sidebar-menu li[data-target="kb-evaluations"]').click();
        }
    });

    function applyRoleRestrictions() {
        sidebarMenuItems.forEach(li => {
            li.style.display = 'block'; 
            if (currentUserRole === 'SPECIALIST' && li.classList.contains('role-expert')) li.style.display = 'none';
            if (currentUserRole === 'EXPERT' && li.classList.contains('role-specialist')) li.style.display = 'none';
        });
    }

    // ==========================================
    // ROUTER
    // ==========================================
    sidebarMenuItems.forEach(item => {
        item.addEventListener('click', async () => {
            if (item.style.display === 'none') return; 

            // force re-fetch to ensure fresh dropdowns
            await initApp();

            const target = item.getAttribute('data-target');
            const newTitle = item.getAttribute('data-title');
            if (newTitle) windowTitle.textContent = newTitle;

            sidebarMenuItems.forEach(li => li.classList.remove('active'));
            item.classList.add('active');

            contentSections.forEach(sec => sec.style.display = 'none');

            if (target === 'monitoring' || target === 'evaluation') {
                document.getElementById(target).style.display = 'flex';
                loadHistory();
            }
            else if (['kb-evaluations', 'kb-states', 'kb-params'].includes(target)) {
                document.getElementById('kb-generic-entity').style.display = 'flex';
                currentGenericEntityType = target;
                document.getElementById('genericEntityTitle').textContent = item.textContent;
                loadGenericEntity();
            }
            else if (['kb-clinical', 'kb-clinical-states', 'kb-normal', 'kb-possible'].includes(target)) {
                document.getElementById('kb-dual-listbox').style.display = 'flex';
                currentDualListboxType = target;
                document.getElementById('dlSectionTitle').textContent = item.textContent;
                setupDualListbox();
            }
            else if (['kb-severity', 'kb-suitability'].includes(target)) {
                document.getElementById('kb-table-editor').style.display = 'flex';
                currentTableEditorType = target;
                document.getElementById('tableEditorTitle').textContent = item.textContent;
                setupTableEditor();
            }
            else {
                document.getElementById(target).style.display = 'flex';
                if (target === 'kb-check') document.getElementById('kbCheckResult').style.display = 'none';
            }
        });
    });

    // ==========================================
    // MONITORING & EVALUATION
    // ==========================================
    function buildMonitoringForm() {
        formFieldsContainer.innerHTML = '';
        if (dictParameters.length === 0) {
            formFieldsContainer.innerHTML = '<tr><td colspan="2" class="text-center">Нет данных</td></tr>';
            return;
        }
        dictParameters.forEach(param => {
            const enKey = ruToEnMap[param.name];
            if (!enKey) return; 
            const tr = document.createElement('tr');
            const tdLabel = document.createElement('td');
            tdLabel.textContent = param.name;
            const tdInput = document.createElement('td');
            
            let inp;
            if (param.data_type === 'categorical') {
                inp = document.createElement('select');
                inp.className = 'classic-input';
                (categoricalOptions[param.name] || []).forEach(o => {
                    const opt = document.createElement('option'); opt.value = opt.textContent = o; inp.appendChild(opt);
                });
            } else {
                inp = document.createElement('input');
                inp.type = 'number'; inp.step = 'any'; inp.value = 0; inp.className = 'classic-input';
            }
            inp.id = `input_${enKey}`;
            tdInput.appendChild(inp);
            tr.appendChild(tdLabel); tr.appendChild(tdInput);
            formFieldsContainer.appendChild(tr);
        });
    }

    measurementForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {};
        for (const [ruKey, enKey] of Object.entries(ruToEnMap)) {
            const input = document.getElementById(`input_${enKey}`);
            if (input) {
                let val = input.type === 'number' ? parseFloat(input.value) : input.value;
                if (input.type === 'number' && paramLimits[enKey]) {
                    const lim = paramLimits[enKey];
                    if (val < lim.min || val > lim.max) {
                        alert(`Значение параметра "${ruKey}" (${val}) выходит за пределы возможных значений (лимитов)!\nРазрешенный диапазон: от ${lim.min} до ${lim.max}`);
                        return;
                    }
                }
                payload[enKey] = val;
            }
        }

        btnSubmit.disabled = true;
        try {
            const res = await fetch('/api/classify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            const sym = data.symbolic_ai;
            const ml = data.lstm_model;

            resultContainer.style.display = 'block';
            let dynArrow = '↔';
            if (sym.dynamics === 'Ухудшение') dynArrow = '↑';
            if (sym.dynamics === 'Улучшение') dynArrow = '↓';

            resultContainer.innerHTML = `
                <div class="mb-2"><strong>ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ</strong></div>
                <div>Состояние: <b>${sym.state_name}</b> (Ур: ${sym.state_level})</div>
                <div>Динамика: <b style="font-size:1.2em;">${dynArrow} ${sym.dynamics || 'Стабильно'}</b> 
                     (Прошлый уровень: ${sym.previous_level || '-'})</div>
                <div style="font-size:0.9em; margin-top:10px;">${sym.explanation.replace(/\\n/g, '<br>')}</div>
                <hr style="border-top:1px solid #000; margin:15px 0;">
                <div class="mb-2"><strong>НЕЙРОСЕТЕВАЯ ОЦЕНКА (LSTM)</strong></div>
                <div>Предсказано: <b>${ml.predicted_state}</b> (Уверенность: ${ml.confidence.toFixed(1)}%)</div>
            `;
            loadHistory();
        } catch (error) {
            resultContainer.style.display = 'block';
            resultContainer.innerHTML = `<span style="color:red;">Ошибка.</span>`;
        } finally {
            btnSubmit.disabled = false;
        }
    });

    async function loadHistory() {
        try {
            const res = await fetch('/api/history');
            const data = await res.json();
            
            if (evaluationTableBody) {
                evaluationTableBody.innerHTML = '';
                if (data.length === 0) evaluationTableBody.innerHTML = `<tr><td colspan="3" class="text-center">Нет данных</td></tr>`;

                data.forEach(h => {
                    const dt = new Date(h.timestamp).toLocaleString('ru-RU');
                    evaluationTableBody.innerHTML += `<tr><td>${dt}</td><td>${h.state_name}</td><td>${h.evaluation || '-'}</td></tr>`;
                });
            }
        } catch (e) {
            console.error("History load error:", e);
        }
    }

    // ==========================================
    // GENERIC LISTS (EXPERT)
    // ==========================================
    async function loadGenericEntity() {
        genericEntityList.innerHTML = '<tr><td class="text-center">Загрузка...</td></tr>';
        let endpoint = '';
        if (currentGenericEntityType === 'kb-evaluations') endpoint = '/api/kb/evaluations';
        if (currentGenericEntityType === 'kb-states') endpoint = '/api/kb/states';
        if (currentGenericEntityType === 'kb-params') endpoint = '/api/kb/parameters';

        try {
            const res = await fetch(endpoint);
            const data = await res.json();
            genericEntityList.innerHTML = '';
            if (data.length === 0) genericEntityList.innerHTML = '<tr><td class="text-center text-muted">Нет данных</td></tr>';
            
            data.forEach(item => {
                const tr = document.createElement('tr');
                tr.innerHTML = `<td style="padding:5px;"><button class="classic-btn px-1 py-0 me-2 text-danger border-danger" onclick="deleteGenericEntity(${item.id})">✖</button>${item.name}</td>`;
                genericEntityList.appendChild(tr);
            });
        } catch (e) {}
    }

    window.deleteGenericEntity = async function(id) {
        let endpoint = '';
        if (currentGenericEntityType === 'kb-evaluations') endpoint = '/api/kb/evaluations';
        if (currentGenericEntityType === 'kb-states') endpoint = '/api/kb/states';
        if (currentGenericEntityType === 'kb-params') endpoint = '/api/kb/parameters';

        try {
            await fetch(`${endpoint}/${id}`, { method: 'DELETE' });
            await initApp(); // Resync dictionaries
            loadGenericEntity(); // Refresh UI
        } catch(e) {}
    };

    genericEntityAddBtn.addEventListener('click', async () => {
        const val = genericEntityInput.value.trim();
        if (!val) return;
        let endpoint = '';
        if (currentGenericEntityType === 'kb-evaluations') endpoint = '/api/kb/evaluations';
        if (currentGenericEntityType === 'kb-states') endpoint = '/api/kb/states';
        if (currentGenericEntityType === 'kb-params') endpoint = '/api/kb/parameters';

        genericEntityAddBtn.disabled = true;
        try {
            await fetch(endpoint, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name: val}) });
            genericEntityInput.value = '';
            await initApp(); // Resync dictionaries
            loadGenericEntity();
        } catch (e) {}
        finally { genericEntityAddBtn.disabled = false; }
    });

    // ==========================================
    // DUAL LISTBOX
    // ==========================================
    function setupDualListbox() {
        dlParentSelect.innerHTML = '<option value="">-- Выберите --</option>';
        currentParentId = null;
        dlAvailable.innerHTML = dlSelected.innerHTML = '';

        let dataSource = [];
        if (currentDualListboxType === 'kb-clinical') {
            document.getElementById('dlLeftTitle').textContent = "Множество показателей";
            document.getElementById('dlRightTitle').textContent = "Выбранные показатели";
            dataSource = dictEvaluations;
        } else if (currentDualListboxType === 'kb-clinical-states') {
            document.getElementById('dlLeftTitle').textContent = "Множество показателей";
            document.getElementById('dlRightTitle').textContent = "Выбранные показатели";
            dataSource = dictStates;
        } else if (currentDualListboxType === 'kb-normal') {
            document.getElementById('dlLeftTitle').textContent = "Возможные значения";
            document.getElementById('dlRightTitle').textContent = "Нормальные значения";
            dataSource = dictParameters;
        } else if (currentDualListboxType === 'kb-possible') {
            document.getElementById('dlLeftTitle').textContent = "Множество значений";
            document.getElementById('dlRightTitle').textContent = "Возможные значения";
            dataSource = dictParameters;
        }

        dataSource.forEach(item => {
            const opt = document.createElement('option'); opt.value = item.id; opt.textContent = item.name;
            dlParentSelect.appendChild(opt);
        });
    }

    dlParentSelect.addEventListener('change', (e) => {
        currentParentId = e.target.value;
        if (currentParentId) refreshDualListbox();
        else { dlAvailable.innerHTML = ''; dlSelected.innerHTML = ''; }
    });

    async function refreshDualListbox() {
        if (!currentParentId) return;
        dlAvailable.innerHTML = '<li class="text-muted">Загрузка...</li>';
        dlSelected.innerHTML = '';

        try {
            const res = await fetch(`/api/kb/dual_list/${currentDualListboxType}/${currentParentId}`);
            let data = { available: [], selected: [] };
            if (res.ok) data = await res.json();

            dlAvailable.innerHTML = '';
            if (data.available.length === 0) dlAvailable.innerHTML = '<li class="text-muted">Нет данных</li>';
            data.available.forEach(i => {
                const li = document.createElement('li'); li.textContent = i.name; li.dataset.id = i.id;
                if (i.min_val !== undefined) li.dataset.min = i.min_val;
                if (i.max_val !== undefined) li.dataset.max = i.max_val;
                li.onclick = () => { Array.from(dlAvailable.children).forEach(c=>c.classList.remove('selected')); li.classList.add('selected'); };
                dlAvailable.appendChild(li);
            });

            dlSelected.innerHTML = '';
            if (data.selected.length === 0) dlSelected.innerHTML = '<li class="text-muted">Нет данных</li>';
            data.selected.forEach(i => {
                const li = document.createElement('li'); li.textContent = i.name; li.dataset.id = i.id;
                if (i.min_val !== undefined) li.dataset.min = i.min_val;
                if (i.max_val !== undefined) li.dataset.max = i.max_val;
                li.onclick = () => { Array.from(dlSelected.children).forEach(c=>c.classList.remove('selected')); li.classList.add('selected'); };
                dlSelected.appendChild(li);
            });
        } catch(e) {}
    }

    async function handleDualAction(actionStr) {
        if (!currentParentId) return;
        const isRight = actionStr.includes('right');
        const isAll = actionStr.includes('all');
        const src = isRight ? dlAvailable : dlSelected;
        
        let elementsToMove = [];
        if (isAll) {
            elementsToMove = Array.from(src.children).filter(c => !c.classList.contains('text-muted'));
        } else {
            const sel = src.querySelector('.selected');
            if (sel && !sel.classList.contains('text-muted')) elementsToMove = [sel];
        }

        if (elementsToMove.length === 0) return;

        const ids = elementsToMove.map(c => parseInt(c.dataset.id));

        try {
            await fetch(`/api/kb/rel`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    relation_type: currentDualListboxType,
                    parent_id: parseInt(currentParentId),
                    child_ids: ids,
                    action: isRight ? 'add' : 'remove'
                })
            });
        } catch (e) {} finally {
            refreshDualListbox();
        }
    }

    document.getElementById('btnDlRight').onclick = () => handleDualAction('right');
    document.getElementById('btnDlRightAll').onclick = () => handleDualAction('right-all');
    document.getElementById('btnDlLeft').onclick = () => handleDualAction('left');
    document.getElementById('btnDlLeftAll').onclick = () => handleDualAction('left-all');

    // ==========================================
    // TABLE EDITOR (Степень тяжести / Пригодность)
    // ==========================================
    function setupTableEditor() {
        teParentSelect.innerHTML = '<option value="">-- Выберите параметр --</option>';
        teTableBody.innerHTML = '<tr><td colspan="5" class="text-center">Нет данных</td></tr>';
        dictParameters.forEach(p => {
            const opt = document.createElement('option'); opt.value = p.id; opt.textContent = p.name;
            teParentSelect.appendChild(opt);
        });
        
        // Hide/Show inputs based on table type
        const isSeverity = currentTableEditorType === 'kb-severity';
        document.getElementById('teLevel').style.display = isSeverity ? 'block' : 'none';
        document.getElementById('teCat').style.display = isSeverity ? 'block' : 'none';
        
        // Update table headers
        const thList = document.querySelectorAll('#kb-table-editor thead th');
        if (thList.length >= 5) {
            thList[1].style.display = isSeverity ? 'table-cell' : 'none';
            thList[4].style.display = isSeverity ? 'table-cell' : 'none';
        }
    }

    teParentSelect.addEventListener('change', (e) => {
        if(e.target.value) refreshTableEditor(e.target.value);
        else teTableBody.innerHTML = '<tr><td colspan="5" class="text-center">Нет данных</td></tr>';
    });

    async function refreshTableEditor(paramId) {
        teTableBody.innerHTML = '<tr><td colspan="5" class="text-center">Загрузка...</td></tr>';
        try {
            let endpoint = currentTableEditorType === 'kb-severity' ? '/api/kb/mappings' : `/api/kb/table/${currentTableEditorType}`;
            const res = await fetch(endpoint);
            const data = await res.json();
            const filtered = data.filter(m => m.parameter_id === parseInt(paramId));
            
            teTableBody.innerHTML = '';
            if (filtered.length === 0) teTableBody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Нет данных</td></tr>';
            
            const isSeverity = currentTableEditorType === 'kb-severity';
            
            filtered.forEach(m => {
                let lvlHtml = isSeverity ? `<td class="text-center">${m.severity_level || '-'}</td>` : '';
                let catHtml = isSeverity ? `<td>${m.categorical_value || '-'}</td>` : '';
                
                teTableBody.innerHTML += `
                    <tr>
                        <td class="text-center"><button class="classic-btn px-1 py-0 text-danger border-danger" onclick="deleteMapping(${m.id})">✖</button></td>
                        ${lvlHtml}
                        <td>${m.min_val !== null ? m.min_val : '-'}</td>
                        <td>${m.max_val !== null ? m.max_val : '-'}</td>
                        ${catHtml}
                    </tr>
                `;
            });
        } catch(e) {}
    }

    window.deleteMapping = async function(id) {
        try {
            let endpoint = currentTableEditorType === 'kb-severity' ? `/api/kb/mappings/${id}` : `/api/kb/table/${currentTableEditorType}/${id}`;
            await fetch(endpoint, { method: 'DELETE' });
            refreshTableEditor(teParentSelect.value);
        } catch(e) {}
    };

    btnTeAdd.onclick = async () => {
        const paramId = teParentSelect.value;
        if (!paramId) return alert('Выберите параметр сверху!');
        const lvl = document.getElementById('teLevel').value;
        const minv = document.getElementById('teMin').value;
        const maxv = document.getElementById('teMax').value;
        const cat = document.getElementById('teCat').value;
        
        const isSeverity = currentTableEditorType === 'kb-severity';
        if (isSeverity && !lvl) return alert('Укажите степень тяжести');

        let payload = {
            parameter_id: parseInt(paramId),
            min_val: minv ? parseFloat(minv) : null,
            max_val: maxv ? parseFloat(maxv) : null
        };
        if (isSeverity) {
            payload.severity_level = parseInt(lvl);
            payload.categorical_value = cat || null;
        }

        try {
            let endpoint = isSeverity ? '/api/kb/mappings' : `/api/kb/table/${currentTableEditorType}`;
            await fetch(endpoint, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload)
            });
            document.getElementById('teLevel').value = '';
            document.getElementById('teMin').value = '';
            document.getElementById('teMax').value = '';
            document.getElementById('teCat').value = '';
            refreshTableEditor(paramId);
        } catch(e) { alert('Ошибка добавления'); }
    };

    // ==========================================
    // KB CHECK
    // ==========================================
    const btnCheckKb = document.getElementById('btnCheckKb');
    if (btnCheckKb) {
        btnCheckKb.onclick = async () => {
            btnCheckKb.textContent = 'Проверка...';
            try {
                const res = await fetch('/api/kb/check');
                const data = await res.json();
                const resBox = document.getElementById('kbCheckResult');
                resBox.innerHTML = `<strong>Отчет:</strong><br><br>` + data.report.join('<br>');
                resBox.style.display = 'block';
            } catch(e) {} finally { btnCheckKb.textContent = 'Запустить проверку'; }
        };
    }

    // START
    applyRoleRestrictions();
    initApp().then(() => {
        document.querySelector('.sidebar-menu li.active').click();
    });
});
