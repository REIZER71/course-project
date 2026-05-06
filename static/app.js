document.addEventListener('DOMContentLoaded', () => {

    let currentUserRole = 'EXPERT'; // default
    let currentGenericEntityType = null; 
    let currentDualListboxType = null; 
    let currentParentId = null;

    let allParameters = [];
    let allClinicalPictures = [];

    // Mapping Russian to English keys for the API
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

    // Elements
    const roleSelect = document.getElementById('roleSelect');
    const sidebarMenuItems = document.querySelectorAll('.sidebar-menu li');
    const contentSections = document.querySelectorAll('.content-section');
    const windowTitle = document.getElementById('windowTitle');

    // Monitoring
    const formFieldsContainer = document.getElementById('formFieldsContainer');
    const measurementForm = document.getElementById('measurementForm');
    const resultContainer = document.getElementById('resultContainer');
    const btnSubmit = document.getElementById('btnSubmit');
    const historyTableBody = document.getElementById('historyTableBody');

    // Generic Entity Panel
    const kbGenericEntity = document.getElementById('kb-generic-entity');
    const genericEntityTitle = document.getElementById('genericEntityTitle');
    const genericEntityList = document.getElementById('genericEntityList');
    const genericEntityInput = document.getElementById('genericEntityInput');
    const genericEntityAddBtn = document.getElementById('genericEntityAddBtn');

    // Dual Listbox Panel
    const kbDualListbox = document.getElementById('kb-dual-listbox');
    const dlSectionTitle = document.getElementById('dlSectionTitle');
    const dlParentSelect = document.getElementById('dlParentSelect');
    const dlAvailable = document.getElementById('dlAvailable');
    const dlSelected = document.getElementById('dlSelected');
    const btnDlRight = document.getElementById('btnDlRight');
    const btnDlRightAll = document.getElementById('btnDlRightAll');
    const btnDlLeft = document.getElementById('btnDlLeft');
    const btnDlLeftAll = document.getElementById('btnDlLeftAll');

    // ==========================================
    // INIT & ROLES
    // ==========================================
    async function init() {
        applyRoleRestrictions();
        await fetchAllDictionaries();
        buildMonitoringForm();
        loadHistory();
        
        // click default tab based on role
        if (currentUserRole === 'EXPERT') {
            document.querySelector('.sidebar-menu li[data-target="kb-clinical"]').click();
        } else {
            document.querySelector('.sidebar-menu li[data-target="monitoring"]').click();
        }
    }

    async function fetchAllDictionaries() {
        try {
            const pRes = await fetch('/api/kb/parameters');
            if (pRes.ok) allParameters = await pRes.json();
            
            const cpRes = await fetch('/api/kb/clinical_pictures');
            if (cpRes.ok) allClinicalPictures = await cpRes.json();
            
            // Could fetch states/evaluations if needed globally
        } catch(e) {
            console.error("Failed to load dictionaries", e);
        }
    }

    roleSelect.addEventListener('change', (e) => {
        currentUserRole = e.target.value;
        applyRoleRestrictions();
        
        const activeTab = document.querySelector('.sidebar-menu li.active');
        if (!activeTab) return;
        const target = activeTab.getAttribute('data-target');

        if (currentUserRole === 'SPECIALIST' && activeTab.classList.contains('role-restricted')) {
            document.querySelector('.sidebar-menu li[data-target="monitoring"]').click();
        } else if (currentUserRole === 'EXPERT' && activeTab.classList.contains('role-specialist-only')) {
            document.querySelector('.sidebar-menu li[data-target="kb-clinical"]').click();
        }
    });

    function applyRoleRestrictions() {
        sidebarMenuItems.forEach(li => {
            li.style.display = 'block'; 
            if (currentUserRole === 'SPECIALIST' && li.classList.contains('role-restricted')) {
                li.style.display = 'none';
            }
            if (currentUserRole === 'EXPERT' && li.classList.contains('role-specialist-only')) {
                li.style.display = 'none';
            }
        });
    }

    // ==========================================
    // ROUTER
    // ==========================================
    sidebarMenuItems.forEach(item => {
        item.addEventListener('click', () => {
            if (item.style.display === 'none') return; 

            const target = item.getAttribute('data-target');
            const newTitle = item.getAttribute('data-title');
            if (newTitle) windowTitle.textContent = newTitle;

            sidebarMenuItems.forEach(li => li.classList.remove('active'));
            item.classList.add('active');

            contentSections.forEach(section => section.style.display = 'none');

            // 1. Generic Entities (Оценка, Состояния, Показатели)
            if (['kb-evaluations', 'kb-states', 'kb-params'].includes(target)) {
                kbGenericEntity.style.display = 'flex';
                currentGenericEntityType = target;
                if (target === 'kb-evaluations') genericEntityTitle.textContent = 'Оценки';
                if (target === 'kb-states') genericEntityTitle.textContent = 'Состояния среды';
                if (target === 'kb-params') genericEntityTitle.textContent = 'Показатели среды';
                loadGenericEntity();
            } 
            // 2. Dual Listbox (Клиническая картина, Нормальные значения и т.д.)
            else if (['kb-clinical', 'kb-normal', 'kb-possible', 'kb-severity', 'kb-clinical-states', 'kb-suitability'].includes(target)) {
                kbDualListbox.style.display = 'flex';
                currentDualListboxType = target;
                dlSectionTitle.textContent = item.textContent;
                setupDualListboxSelect(target);
            }
            // 3. Other Specific Tabs
            else {
                const sec = document.getElementById(target);
                if (sec) {
                    sec.style.display = 'flex';
                    if (target === 'monitoring') loadHistory();
                } else {
                    document.getElementById('kb-check').style.display = 'none'; 
                }
            }
        });
    });

    // ==========================================
    // MONITORING & EVALUATION (SPECIALIST)
    // ==========================================
    function buildMonitoringForm() {
        formFieldsContainer.innerHTML = '';
        if (allParameters.length === 0) {
            formFieldsContainer.innerHTML = '<tr><td colspan="2" class="text-center">Нет данных. Добавьте параметры в БД.</td></tr>';
            return;
        }

        allParameters.forEach(param => {
            const enKey = ruToEnMap[param.name];
            if (!enKey) return; 

            const tr = document.createElement('tr');
            const tdLabel = document.createElement('td');
            tdLabel.textContent = param.name + (param.unit ? `, ${param.unit}` : '');

            const tdInput = document.createElement('td');
            let inputElement;

            if (param.data_type === 'categorical') {
                inputElement = document.createElement('select');
                inputElement.className = 'classic-input';
                inputElement.id = `input_${enKey}`;
                inputElement.required = true;
                
                const options = categoricalOptions[param.name] || ["unknown"];
                options.forEach(opt => {
                    const option = document.createElement('option');
                    option.value = opt;
                    option.textContent = opt;
                    inputElement.appendChild(option);
                });
            } else {
                inputElement = document.createElement('input');
                inputElement.type = 'number';
                inputElement.step = 'any';
                inputElement.className = 'classic-input';
                inputElement.id = `input_${enKey}`;
                inputElement.required = true;
                inputElement.value = 0; 
            }

            tdInput.appendChild(inputElement);
            tr.appendChild(tdLabel);
            tr.appendChild(tdInput);
            formFieldsContainer.appendChild(tr);
        });
    }

    measurementForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {};
        for (const [ruKey, enKey] of Object.entries(ruToEnMap)) {
            const input = document.getElementById(`input_${enKey}`);
            if (input) {
                payload[enKey] = input.type === 'number' ? parseFloat(input.value) : input.value;
            }
        }

        const originalBtnText = btnSubmit.textContent;
        btnSubmit.textContent = 'Обработка...';
        btnSubmit.disabled = true;

        try {
            const res = await fetch('/api/classify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error('Classification failed');
            const data = await res.json();
            const sym = data.symbolic_ai;

            resultContainer.style.display = 'block';
            
            // Draw large UI matching Fig 15 style requests
            let dynArrow = '↔';
            if (sym.dynamics === 'Ухудшение') dynArrow = '↑';
            if (sym.dynamics === 'Улучшение') dynArrow = '↓';

            resultContainer.innerHTML = `
                <div><strong>Результат диагностики</strong></div>
                <hr>
                <div>Состояние: <b>${sym.state_name}</b> (Текущий уровень: ${sym.state_level})</div>
                <div>Динамика: <b style="font-size:1.2em;">${dynArrow} ${sym.dynamics || 'Стабильно'}</b> 
                     (Прошлый уровень: ${sym.previous_level || 'Нет'})</div>
                <hr>
                <div style="font-size: 0.9em; text-align: left;">${sym.explanation.replace(/\\n/g, '<br>')}</div>
            `;

            loadHistory();
        } catch (error) {
            resultContainer.style.display = 'block';
            resultContainer.innerHTML = `<span style="color:red;">Ошибка выполнения классификации.</span>`;
        } finally {
            btnSubmit.textContent = originalBtnText;
            btnSubmit.disabled = false;
        }
    });

    async function loadHistory() {
        try {
            const res = await fetch('/api/history');
            if (res.ok) {
                const history = await res.json();
                historyTableBody.innerHTML = '';
                if (history.length === 0) {
                    historyTableBody.innerHTML = `<tr><td colspan="4" class="text-center">Нет данных</td></tr>`;
                    return;
                }

                history.forEach(h => {
                    const tr = document.createElement('tr');
                    let dynamicsIcon = '↔';
                    if (h.dynamics === 'Ухудшение') dynamicsIcon = '↑';
                    if (h.dynamics === 'Улучшение') dynamicsIcon = '↓';

                    const dt = new Date(h.timestamp);
                    const formattedDate = dt.toLocaleString('ru-RU', {day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'});

                    tr.innerHTML = `
                        <td>${formattedDate}</td>
                        <td>${h.state_name}</td>
                        <td class="fs-5 text-center"><b>${dynamicsIcon}</b></td>
                        <td>${h.evaluation || '-'}</td>
                    `;
                    historyTableBody.appendChild(tr);
                });
            }
        } catch (e) {
            console.error("Failed to load history", e);
        }
    }

    // ==========================================
    // GENERIC ENTITIES (EXPERT)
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
            if (data.length === 0) {
                genericEntityList.innerHTML = '<tr><td class="text-center text-muted">Нет данных</td></tr>';
            }
            data.forEach(item => {
                const tr = document.createElement('tr');
                tr.innerHTML = `<td style="padding: 5px;"><span style="color:#d9534f; border:1px solid #d9534f; width:12px; height:12px; display:inline-block; text-align:center; line-height:10px; font-size:10px; margin-right:5px; cursor:pointer;">x</span> ${item.name}</td>`;
                genericEntityList.appendChild(tr);
            });
            // Also refresh global dicts if parameters changed
            if (currentGenericEntityType === 'kb-params') await fetchAllDictionaries();
        } catch (e) {
            genericEntityList.innerHTML = '<tr><td class="text-danger text-center">Ошибка</td></tr>';
        }
    }

    genericEntityAddBtn.addEventListener('click', async () => {
        const val = genericEntityInput.value.trim();
        if (!val) return;

        let endpoint = '';
        if (currentGenericEntityType === 'kb-evaluations') endpoint = '/api/kb/evaluations';
        if (currentGenericEntityType === 'kb-states') endpoint = '/api/kb/states';
        if (currentGenericEntityType === 'kb-params') endpoint = '/api/kb/parameters';

        try {
            genericEntityAddBtn.disabled = true;
            await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: val })
            });
            genericEntityInput.value = '';
            loadGenericEntity();
        } catch (e) {
            alert('Ошибка добавления');
        } finally {
            genericEntityAddBtn.disabled = false;
        }
    });

    // ==========================================
    // DUAL LISTBOX (EXPERT)
    // ==========================================
    function setupDualListboxSelect(tabTarget) {
        dlParentSelect.innerHTML = '<option value="">-- Выберите значение --</option>';
        currentParentId = null;
        dlAvailable.innerHTML = '';
        dlSelected.innerHTML = '';

        let dataSource = [];
        if (tabTarget === 'kb-clinical') {
            dataSource = allClinicalPictures;
        } else {
            // For other tabs (Normal values, possible values, etc), use parameters as requested
            dataSource = allParameters;
        }

        dataSource.forEach(item => {
            const opt = document.createElement('option');
            opt.value = item.id;
            opt.textContent = item.name;
            dlParentSelect.appendChild(opt);
        });
    }

    dlParentSelect.addEventListener('change', (e) => {
        currentParentId = e.target.value;
        if (currentParentId) {
            loadDualListboxData(currentDualListboxType, currentParentId);
        } else {
            dlAvailable.innerHTML = '';
            dlSelected.innerHTML = '';
        }
    });

    async function loadDualListboxData(targetType, parentId) {
        dlAvailable.innerHTML = '<li class="text-muted">Загрузка...</li>';
        dlSelected.innerHTML = '<li class="text-muted">Загрузка...</li>';
        
        let relationType = 'clinical_picture';
        // For mock logic, we map everything to the universal relation endpoint.
        // In a full app, you'd map different targetTypes to different relation_types.
        if (targetType !== 'kb-clinical') {
            relationType = targetType; 
        }

        try {
            // Fetch logic
            // Since we only fully implemented /api/kb/clinical_mappings/{id} in python:
            let data = { available: [], selected: [] };
            if (targetType === 'kb-clinical') {
                const res = await fetch(`/api/kb/clinical_mappings/${parentId}`);
                if (res.ok) data = await res.json();
            } else {
                // Mock behavior for other tabs so they aren't empty
                data.available = allParameters.map(p => ({id: p.id, name: p.name}));
                data.selected = [];
            }
            
            dlAvailable.innerHTML = '';
            if (data.available.length === 0) dlAvailable.innerHTML = '<li class="text-muted">Нет данных</li>';
            data.available.forEach(item => {
                const li = document.createElement('li');
                li.textContent = item.name;
                li.dataset.id = item.id;
                li.addEventListener('click', () => {
                    Array.from(dlAvailable.children).forEach(c => c.classList.remove('selected'));
                    li.classList.add('selected');
                });
                dlAvailable.appendChild(li);
            });

            dlSelected.innerHTML = '';
            if (data.selected.length === 0) dlSelected.innerHTML = '<li class="text-muted">Нет данных</li>';
            data.selected.forEach(item => {
                const li = document.createElement('li');
                li.textContent = item.name;
                li.dataset.id = item.id;
                li.addEventListener('click', () => {
                    Array.from(dlSelected.children).forEach(c => c.classList.remove('selected'));
                    li.classList.add('selected');
                });
                dlSelected.appendChild(li);
            });
        } catch(e) {
            console.error(e);
        }
    }

    async function moveItems(direction, all = false) {
        if (!currentParentId) return;

        const sourceList = direction === 'right' ? dlAvailable : dlSelected;
        const targetList = direction === 'right' ? dlSelected : dlAvailable;
        const action = direction === 'right' ? 'add' : 'remove';

        // Clear "Нет данных"
        if (sourceList.querySelector('.text-muted')) return;
        
        let itemsToMove = [];
        if (all) {
            itemsToMove = Array.from(sourceList.children);
        } else {
            const selectedItem = sourceList.querySelector('.selected');
            if (selectedItem) {
                itemsToMove = [selectedItem];
            } else if (sourceList.children.length > 0) {
                itemsToMove = [sourceList.children[0]]; // fallback to top element
            }
        }

        if (itemsToMove.length === 0) return;

        const ids = itemsToMove.map(li => parseInt(li.dataset.id));

        try {
            if (targetList.querySelector('.text-muted')) targetList.innerHTML = '';
            
            itemsToMove.forEach(li => {
                li.classList.remove('selected');
                targetList.appendChild(li);
            });

            if (sourceList.children.length === 0) sourceList.innerHTML = '<li class="text-muted">Нет данных</li>';

            // Only clinical picture is mapped in backend currently, skip API call for mock tabs to avoid error
            let relationType = 'clinical_picture';
            if (currentDualListboxType !== 'kb-clinical') relationType = currentDualListboxType;

            await fetch(`/api/kb/rel`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    relation_type: relationType,
                    parent_id: parseInt(currentParentId),
                    child_ids: ids,
                    action: action
                })
            });
        } catch (e) {
            console.error(e);
            loadDualListboxData(currentDualListboxType, currentParentId); // revert
        }
    }

    btnDlRight.addEventListener('click', () => moveItems('right', false));
    btnDlRightAll.addEventListener('click', () => moveItems('right', true));
    btnDlLeft.addEventListener('click', () => moveItems('left', false)); 
    btnDlLeftAll.addEventListener('click', () => moveItems('left', true)); 

    // ==========================================
    // KB CHECK
    // ==========================================
    const btnCheckKb = document.getElementById('btnCheckKb');
    const kbCheckResult = document.getElementById('kbCheckResult');
    if (btnCheckKb) {
        btnCheckKb.addEventListener('click', async () => {
            btnCheckKb.textContent = 'Проверка...';
            btnCheckKb.disabled = true;
            kbCheckResult.style.display = 'none';

            try {
                const res = await fetch('/api/kb/check');
                if (res.ok) {
                    const data = await res.json();
                    kbCheckResult.innerHTML = `<strong>Отчет проверки:</strong><br><br>` + data.report.join('<br>');
                    kbCheckResult.style.display = 'block';
                }
            } catch(e) {
                alert("Ошибка выполнения проверки");
            } finally {
                btnCheckKb.textContent = 'Запустить проверку';
                btnCheckKb.disabled = false;
            }
        });
    }

    // Init
    init();
});
