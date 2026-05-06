document.addEventListener('DOMContentLoaded', () => {

    // Roles and Elements
    let currentUserRole = 'EXPERT'; // default
    
    const roleSelect = document.getElementById('roleSelect');
    const sidebarMenuItems = document.querySelectorAll('.sidebar-menu li');
    const contentSections = document.querySelectorAll('.content-section');
    
    const formFieldsContainer = document.getElementById('formFieldsContainer');
    const measurementForm = document.getElementById('measurementForm');
    const resultContainer = document.getElementById('resultContainer');
    const btnSubmit = document.getElementById('btnSubmit');
    
    const btnEvalSubmit = document.getElementById('btnEvalSubmit');
    const evalResultContainer = document.getElementById('evalResultContainer');

    const btnReloadKb = document.getElementById('btnReloadKb');
    const kbMessage = document.getElementById('kbMessage');
    const kbTableBody = document.getElementById('kbTableBody');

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

    const defaultValues = {
        "Температура": 15.0,
        "Влажность": 45.0,
        "Концентрация частиц": 5.0,
        "Световое загрязнение": 3.0
    };

    // Role Management
    roleSelect.addEventListener('change', (e) => {
        currentUserRole = e.target.value;
        applyRoleRestrictions();
        
        // If current tab becomes locked, switch to monitoring
        const activeTab = document.querySelector('.sidebar-menu li.active');
        if (activeTab && activeTab.classList.contains('role-restricted') && currentUserRole === 'SPECIALIST') {
            switchTab('monitoring');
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

            switchTab(target);
        });
    });

    function switchTab(targetId) {
        // Update menu
        sidebarMenuItems.forEach(li => {
            if (li.getAttribute('data-target') === targetId) {
                li.classList.add('active');
            } else {
                li.classList.remove('active');
            }
        });

        // Update content
        contentSections.forEach(section => {
            if (section.id === targetId) {
                section.classList.add('active');
            } else {
                section.classList.remove('active');
            }
        });
    }

    // Initialize UI
    async function init() {
        applyRoleRestrictions();
        try {
            const res = await fetch('/api/kb/parameters');
            if (!res.ok) throw new Error('Network error');
            const parameters = await res.json();
            
            buildForm(parameters);
            buildKbTable(parameters);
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
            
            // Label column
            const tdLabel = document.createElement('td');
            const labelText = param.name + (param.unit ? `, ${param.unit}` : '');
            tdLabel.textContent = labelText;

            // Input column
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
                if (defaultValues[param.name] !== undefined) {
                    inputElement.value = defaultValues[param.name];
                }
            }

            tdInput.appendChild(inputElement);
            
            tr.appendChild(tdLabel);
            tr.appendChild(tdInput);
            formFieldsContainer.appendChild(tr);
        });
    }

    function buildKbTable(parameters) {
        kbTableBody.innerHTML = '';
        parameters.forEach(param => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${param.id}</td>
                <td>${param.name}</td>
                <td>${param.unit || ''}</td>
                <td>${param.data_type === 'numeric' ? 'Числовой' : 'Категориальный'}</td>
            `;
            kbTableBody.appendChild(tr);
        });
    }

    // Monitoring Form Submission
    measurementForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await performClassification(resultContainer, btnSubmit);
    });

    // Evaluation Form Submission (simulates identical logic per prompt)
    btnEvalSubmit.addEventListener('click', async () => {
        await performClassification(evalResultContainer, btnEvalSubmit);
    });

    async function performClassification(container, btn) {
        // Collect data
        const payload = {};
        for (const [ruKey, enKey] of Object.entries(ruToEnMap)) {
            const input = document.getElementById(`input_${enKey}`);
            if (input) {
                payload[enKey] = input.type === 'number' ? parseFloat(input.value) : input.value;
            }
        }

        const originalBtnText = btn.textContent;
        btn.textContent = 'Обработка...';
        btn.disabled = true;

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

            container.style.display = 'block';
            container.innerHTML = `
                <strong>Результат классификации:</strong><br><br>
                <u>Символьная Экспертная Система:</u><br>
                Состояние: <b>${sym.state_name}</b> (Уровень ${sym.state_level})<br>
                Динамика: ${sym.dynamics || 'Неизвестно'}<br>
                Пояснение: ${sym.explanation}<br><br>
                <u>Нейросеть LSTM:</u><br>
                Предсказанный класс: <b>${ml.predicted_state}</b><br>
                Уверенность: ${ml.confidence}%<br>
            `;
        } catch (error) {
            console.error(error);
            container.style.display = 'block';
            container.innerHTML = `<span style="color:red;">Ошибка выполнения классификации.</span>`;
        } finally {
            btn.textContent = originalBtnText;
            btn.disabled = false;
        }
    }

    // Reload KB
    btnReloadKb.addEventListener('click', async () => {
        const originalText = btnReloadKb.textContent;
        btnReloadKb.textContent = 'Загрузка...';
        btnReloadKb.disabled = true;
        kbMessage.textContent = '';

        try {
            const res = await fetch('/api/kb/reload', { method: 'POST' });
            if (res.ok) {
                kbMessage.textContent = 'База знаний успешно обновлена.';
            } else {
                throw new Error('Failed to reload');
            }
        } catch (error) {
            kbMessage.style.color = 'red';
            kbMessage.textContent = 'Ошибка при обновлении базы знаний.';
        } finally {
            btnReloadKb.textContent = originalText;
            btnReloadKb.disabled = false;
            
            // Revert message color if it was red
            setTimeout(() => {
                kbMessage.style.color = '';
                kbMessage.textContent = '';
            }, 3000);
        }
    });

    // Start
    init();
});
