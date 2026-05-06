document.addEventListener('DOMContentLoaded', () => {

    // Roles and Elements
    let currentUserRole = 'EXPERT'; // default
    
    const roleSelect = document.getElementById('roleSelect');
    const sidebarMenuItems = document.querySelectorAll('.sidebar-menu li');
    const contentSections = document.querySelectorAll('.content-section');
    const windowTitle = document.getElementById('windowTitle');
    
    const formFieldsContainer = document.getElementById('formFieldsContainer');
    const measurementForm = document.getElementById('measurementForm');
    const resultContainer = document.getElementById('resultContainer');
    const btnSubmit = document.getElementById('btnSubmit');
    const historyTableBody = document.getElementById('historyTableBody');

    const btnReloadKb = document.getElementById('btnReloadKb');
    const kbRulesBody = document.getElementById('kbRulesBody');
    const addRuleForm = document.getElementById('addRuleForm');
    const newRuleParam = document.getElementById('newRuleParam');

    const btnCheckKb = document.getElementById('btnCheckKb');
    const kbCheckResult = document.getElementById('kbCheckResult');

    let globalParameters = [];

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

    // Role Management
    roleSelect.addEventListener('change', (e) => {
        currentUserRole = e.target.value;
        applyRoleRestrictions();
        
        const activeTab = document.querySelector('.sidebar-menu li.active');
        if (activeTab && activeTab.classList.contains('role-restricted') && currentUserRole === 'SPECIALIST') {
            document.querySelector('.sidebar-menu li[data-target="monitoring"]').click();
        }
    });

    function applyRoleRestrictions() {
        document.querySelectorAll('.role-restricted').forEach(li => {
            if (currentUserRole === 'SPECIALIST') {
                li.classList.add('disabled');
            } else {
                li.classList.remove('disabled');
            }
        });
    }

    // Tab Switching
    sidebarMenuItems.forEach(item => {
        item.addEventListener('click', () => {
            const target = item.getAttribute('data-target');
            
            if (item.classList.contains('disabled')) {
                alert('Доступ разрешен только Эксперту');
                return;
            }

            // Update title
            const newTitle = item.getAttribute('data-title');
            if (newTitle) windowTitle.textContent = newTitle;

            // Update menu
            sidebarMenuItems.forEach(li => li.classList.remove('active'));
            item.classList.add('active');

            // Update content
            contentSections.forEach(section => {
                if (section.id === target) {
                    section.style.display = 'flex';
                } else {
                    section.style.display = 'none';
                }
            });

            // Load specifics if needed
            if (target === 'monitoring') loadHistory();
            if (target === 'kb-edit') loadKbMappings();
        });
    });

    // Initialize UI
    async function init() {
        applyRoleRestrictions();
        try {
            const res = await fetch('/api/kb/parameters');
            if (!res.ok) throw new Error('Network error');
            globalParameters = await res.json();
            
            buildForm(globalParameters);
            populateParamSelect(globalParameters);
            loadHistory();
        } catch (error) {
            console.error('Failed to load parameters:', error);
            formFieldsContainer.innerHTML = `<tr><td colspan="2" class="text-danger text-center">Ошибка загрузки данных API</td></tr>`;
        }
    }

    function buildForm(parameters) {
        formFieldsContainer.innerHTML = '';
        parameters.forEach(param => {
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
                inputElement.value = 0; // default empty looking
            }

            tdInput.appendChild(inputElement);
            tr.appendChild(tdLabel);
            tr.appendChild(tdInput);
            formFieldsContainer.appendChild(tr);
        });
    }

    function populateParamSelect(parameters) {
        newRuleParam.innerHTML = '';
        parameters.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = p.name;
            newRuleParam.appendChild(opt);
        });
    }

    // Load History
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
                    if (h.dynamics) {
                        const d = h.dynamics.toLowerCase();
                        if (d === 'improving' || d === 'улучшение') dynamicsIcon = '↓';
                        else if (d === 'worsening' || d === 'ухудшение') dynamicsIcon = '↑';
                    }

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

    // Load KB Mappings
    async function loadKbMappings() {
        kbRulesBody.innerHTML = `<tr><td colspan="4" class="text-center">Загрузка...</td></tr>`;
        try {
            const res = await fetch('/api/kb/mappings');
            if (res.ok) {
                const mappings = await res.json();
                kbRulesBody.innerHTML = '';
                mappings.forEach(m => {
                    const tr = document.createElement('tr');
                    
                    let rangeStr = '';
                    if (m.categorical_value) rangeStr = `Значение: ${m.categorical_value}`;
                    else rangeStr = `Min: ${m.min_val !== null ? m.min_val : '-∞'}, Max: ${m.max_val !== null ? m.max_val : '+∞'}`;

                    tr.innerHTML = `
                        <td>
                            <button class="classic-btn text-danger py-0 px-2" onclick="deleteRule(${m.id})">✖</button>
                        </td>
                        <td>${m.parameter_name}</td>
                        <td>${m.severity_level}</td>
                        <td>${rangeStr}</td>
                    `;
                    kbRulesBody.appendChild(tr);
                });
            }
        } catch (e) {
            console.error(e);
            kbRulesBody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">Ошибка</td></tr>`;
        }
    }

    window.deleteRule = async function(id) {
        if (!confirm('Удалить правило?')) return;
        try {
            await fetch(`/api/kb/mappings/${id}`, { method: 'DELETE' });
            loadKbMappings();
        } catch(e) {
            alert('Ошибка удаления');
        }
    };

    // Add Rule Submit
    addRuleForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            parameter_id: parseInt(document.getElementById('newRuleParam').value),
            severity_level: parseInt(document.getElementById('newRuleLevel').value),
            min_val: document.getElementById('newRuleMin').value ? parseFloat(document.getElementById('newRuleMin').value) : null,
            max_val: document.getElementById('newRuleMax').value ? parseFloat(document.getElementById('newRuleMax').value) : null,
            categorical_value: document.getElementById('newRuleCat').value || null
        };

        try {
            await fetch('/api/kb/mappings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const modal = bootstrap.Modal.getInstance(document.getElementById('addRuleModal'));
            if(modal) modal.hide();
            addRuleForm.reset();
            loadKbMappings();
        } catch (e) {
            alert('Ошибка добавления правила');
        }
    });

    // Monitoring Form Submission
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
            const ml = data.lstm_model;

            let dynamicsIcon = '↔';
            if (sym.dynamics) {
                const d = sym.dynamics.toLowerCase();
                if (d === 'improving' || d === 'улучшение') dynamicsIcon = '↓';
                else if (d === 'worsening' || d === 'ухудшение') dynamicsIcon = '↑';
            }

            resultContainer.style.display = 'block';
            resultContainer.innerHTML = `
                <strong>Результат классификации:</strong><br><br>
                <u>Символьная Экспертная Система:</u><br>
                Состояние: <b>${sym.state_name}</b> (Уровень ${sym.state_level})<br>
                Динамика: <b><span style="font-size: 1.2em;">${dynamicsIcon}</span> ${sym.dynamics || 'Неизвестно'}</b><br>
                Пояснение: ${sym.explanation}<br><br>
                <u>Нейросеть LSTM:</u><br>
                Предсказанный класс: <b>${ml.predicted_state}</b><br>
                Уверенность: ${ml.confidence}%<br>
            `;

            // Update history
            loadHistory();
        } catch (error) {
            console.error(error);
            resultContainer.style.display = 'block';
            resultContainer.innerHTML = `<span style="color:red;">Ошибка выполнения классификации.</span>`;
        } finally {
            btnSubmit.textContent = originalBtnText;
            btnSubmit.disabled = false;
        }
    });

    // Check KB Completeness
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

    // Reload KB Button
    btnReloadKb.addEventListener('click', async () => {
        try {
            await fetch('/api/kb/reload', { method: 'POST' });
            alert("База знаний успешно обновлена в памяти сервера.");
        } catch(e) {
            alert("Ошибка обновления БЗ");
        }
    });

    // Start
    init();
});
