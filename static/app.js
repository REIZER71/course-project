document.addEventListener('DOMContentLoaded', () => {
    
    // Elements
    const formFieldsContainer = document.getElementById('formFieldsContainer');
    const formLoading = document.getElementById('formLoading');
    const measurementForm = document.getElementById('measurementForm');
    const resultContainer = document.getElementById('resultContainer');
    const kbTableBody = document.getElementById('kbTableBody');
    const btnReloadKb = document.getElementById('btnReloadKb');
    const btnSubmit = document.getElementById('btnSubmit');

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

    // Predefined options for categorical fields
    const categoricalOptions = {
        "Облачность": ["ясно", "переменная облачность", "облачно", "пасмурно"],
        "Положение Солнца": ["за горизонтом", "над горизонтом"],
        "Положение Луны": ["за горизонтом", "над горизонтом"],
        "Фаза Луны": [
            "новолуние", "растущий серп", "первая четверть", "растущая Луна", 
            "полнолуние", "убывающая Луна", "последняя четверть", "убывающий серп"
        ]
    };

    // Defaults for visual appeal when first loading
    const defaultValues = {
        "Температура": 15.0,
        "Влажность": 45.0,
        "Концентрация частиц": 5.0,
        "Световое загрязнение": 3.0
    };

    // Fetch parameters and initialize UI
    async function init() {
        try {
            const res = await fetch('/api/kb/parameters');
            if (!res.ok) throw new Error('Network error');
            const parameters = await res.json();
            
            buildForm(parameters);
            buildKbTable(parameters);
            initChart();
        } catch (error) {
            console.error('Failed to load KB parameters:', error);
            formLoading.innerHTML = `<div class="text-danger"><i class="bi bi-exclamation-triangle"></i> Ошибка загрузки параметров</div>`;
        }
    }

    function buildForm(parameters) {
        formLoading.style.display = 'none';
        formFieldsContainer.innerHTML = '';

        parameters.forEach(param => {
            const enKey = ruToEnMap[param.name];
            if (!enKey) return; // Only process mapped fields for now

            const col = document.createElement('div');
            col.className = 'col-md-6';
            
            const label = document.createElement('label');
            label.className = 'form-label';
            label.htmlFor = `input_${enKey}`;
            label.textContent = param.name + (param.unit ? `, ${param.unit}` : '');

            let inputElement;

            if (param.data_type === 'categorical') {
                inputElement = document.createElement('select');
                inputElement.className = 'form-select';
                inputElement.id = `input_${enKey}`;
                inputElement.required = true;
                
                const options = categoricalOptions[param.name] || ["unknown"];
                options.forEach(opt => {
                    const option = document.createElement('option');
                    option.value = opt;
                    option.textContent = opt.charAt(0).toUpperCase() + opt.slice(1);
                    inputElement.appendChild(option);
                });
            } else {
                inputElement = document.createElement('input');
                inputElement.type = 'number';
                inputElement.step = 'any';
                inputElement.className = 'form-control';
                inputElement.id = `input_${enKey}`;
                inputElement.required = true;
                if (defaultValues[param.name] !== undefined) {
                    inputElement.value = defaultValues[param.name];
                }
            }

            col.appendChild(label);
            col.appendChild(inputElement);
            formFieldsContainer.appendChild(col);
        });
    }

    function buildKbTable(parameters) {
        kbTableBody.innerHTML = '';
        parameters.forEach(param => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>#${param.id}</td>
                <td class="fw-medium text-white">${param.name}</td>
                <td><span class="badge bg-secondary bg-opacity-50">${param.unit || '—'}</span></td>
                <td>
                    ${param.data_type === 'numeric' ? 
                        '<i class="bi bi-123 text-info"></i> Числовой' : 
                        '<i class="bi bi-list-ul text-warning"></i> Категориальный'
                    }
                </td>
            `;
            kbTableBody.appendChild(tr);
        });
    }

    // Form submission
    measurementForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        // Collect data
        const payload = {};
        for (const [ruKey, enKey] of Object.entries(ruToEnMap)) {
            const input = document.getElementById(`input_${enKey}`);
            if (input) {
                payload[enKey] = input.type === 'number' ? parseFloat(input.value) : input.value;
            }
        }

        // UI Loading State
        const originalBtnHtml = btnSubmit.innerHTML;
        btnSubmit.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Анализ...`;
        btnSubmit.disabled = true;

        try {
            const res = await fetch('/api/classify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!res.ok) throw new Error('Classification failed');
            
            const data = await res.json();
            renderResult(data);
        } catch (error) {
            console.error(error);
            resultContainer.innerHTML = `<div class="text-danger"><i class="bi bi-x-circle display-4"></i><p class="mt-3">Произошла ошибка при диагностике.</p></div>`;
        } finally {
            btnSubmit.innerHTML = originalBtnHtml;
            btnSubmit.disabled = false;
        }
    });

    function renderResult(data) {
        const sym = data.symbolic_ai;
        const ml = data.lstm_model;

        let dynamicsIcon = '<i class="bi bi-dash"></i>'; // ↔
        let dynamicsText = 'Стабильно';
        
        if (sym.dynamics) {
            const d = sym.dynamics.toLowerCase();
            if (d === 'improving' || d === 'улучшение') {
                dynamicsIcon = '<i class="bi bi-arrow-up-right"></i>'; // ↑
                dynamicsText = 'Улучшение';
            } else if (d === 'worsening' || d === 'ухудшение') {
                dynamicsIcon = '<i class="bi bi-arrow-down-right"></i>'; // ↓
                dynamicsText = 'Ухудшение';
            } else if (d === 'stable' || d === 'стабильно') {
                dynamicsIcon = '<i class="bi bi-arrow-right"></i>'; // ↔
                dynamicsText = 'Стабильно';
            }
        }

        resultContainer.innerHTML = `
            <div class="result-animate text-start">
                <div class="mb-4">
                    <h5 class="text-secondary mb-1 small text-uppercase tracking-wide">Экспертная система (Символьный ИИ)</h5>
                    <div class="d-flex align-items-center mb-2">
                        <span class="fs-2 me-3 state-${sym.state_level}">${sym.state_name}</span>
                        <span class="badge bg-dark border border-secondary text-light fs-6">
                            ${dynamicsIcon} ${dynamicsText}
                        </span>
                    </div>
                    <div class="p-3 bg-dark bg-opacity-25 rounded border border-secondary border-opacity-25">
                        <p class="mb-0 text-light opacity-75 small lh-base">${sym.explanation}</p>
                    </div>
                </div>

                <hr class="border-secondary opacity-25 my-4">

                <div class="mb-2">
                    <h5 class="text-secondary mb-2 small text-uppercase tracking-wide">LSTM-предиктор (Нейросеть)</h5>
                    <div class="d-flex justify-content-between align-items-end mb-1">
                        <span class="fs-5 state-${ml.predicted_state}">
                            Класс ${ml.predicted_state}
                        </span>
                        <span class="fw-bold text-info">${ml.confidence}% уверенности</span>
                    </div>
                    <div class="progress">
                        <div class="progress-bar bg-gradient-info progress-bar-striped progress-bar-animated" 
                             role="progressbar" 
                             style="width: ${ml.confidence}%" 
                             aria-valuenow="${ml.confidence}" 
                             aria-valuemin="0" 
                             aria-valuemax="100">
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    // Reload KB
    btnReloadKb.addEventListener('click', async () => {
        const originalHtml = btnReloadKb.innerHTML;
        btnReloadKb.innerHTML = `<span class="spinner-border spinner-border-sm"></span> Загрузка...`;
        btnReloadKb.disabled = true;

        try {
            const res = await fetch('/api/kb/reload', { method: 'POST' });
            if (res.ok) {
                showToast('База знаний успешно обновлена!');
            } else {
                throw new Error('Failed to reload');
            }
        } catch (error) {
            showToast('Ошибка при обновлении базы знаний', true);
        } finally {
            btnReloadKb.innerHTML = originalHtml;
            btnReloadKb.disabled = false;
        }
    });

    function showToast(message, isError = false) {
        const toastEl = document.getElementById('liveToast');
        const toastBody = document.getElementById('toastMessage');
        toastBody.textContent = message;
        
        if (isError) {
            toastEl.classList.replace('text-bg-success', 'text-bg-danger');
        } else {
            toastEl.classList.replace('text-bg-danger', 'text-bg-success');
        }

        const toast = new bootstrap.Toast(toastEl);
        toast.show();
    }

    // Initialize Chart.js placeholder
    function initChart() {
        const ctx = document.getElementById('analyticsChart').getContext('2d');
        
        // Gradient for chart
        const gradient = ctx.createLinearGradient(0, 0, 0, 400);
        gradient.addColorStop(0, 'rgba(99, 102, 241, 0.5)');
        gradient.addColorStop(1, 'rgba(99, 102, 241, 0.05)');

        new Chart(ctx, {
            type: 'line',
            data: {
                labels: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
                datasets: [{
                    label: 'Уровень состояния',
                    data: [1, 2, 2, 1, 3, 2, 1],
                    borderColor: '#8b5cf6',
                    backgroundColor: gradient,
                    borderWidth: 3,
                    tension: 0.4,
                    fill: true,
                    pointBackgroundColor: '#1e1b4b',
                    pointBorderColor: '#8b5cf6',
                    pointBorderWidth: 2,
                    pointRadius: 4,
                    pointHoverRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 4,
                        ticks: { stepSize: 1, color: '#94a3b8' },
                        grid: { color: 'rgba(255, 255, 255, 0.05)' }
                    },
                    x: {
                        ticks: { color: '#94a3b8' },
                        grid: { display: false }
                    }
                }
            }
        });
    }

    // Start
    init();
});
