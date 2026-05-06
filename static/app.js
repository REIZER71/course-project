document.addEventListener('DOMContentLoaded', () => {

    // Global State
    let currentUserRole = 'EXPERT'; // default
    let currentGenericEntityType = null; // 'evaluations', 'states', 'parameters'
    let currentClinicalPictureId = null;

    // Elements
    const roleSelect = document.getElementById('roleSelect');
    const sidebarMenuItems = document.querySelectorAll('.sidebar-menu li');
    const contentSections = document.querySelectorAll('.content-section');
    const windowTitle = document.getElementById('windowTitle');

    // Generic Entity Panel
    const kbGenericEntity = document.getElementById('kb-generic-entity');
    const genericEntityTitle = document.getElementById('genericEntityTitle');
    const genericEntityList = document.getElementById('genericEntityList');
    const genericEntityInput = document.getElementById('genericEntityInput');
    const genericEntityAddBtn = document.getElementById('genericEntityAddBtn');

    // Dual Listbox
    const dlAvailable = document.getElementById('dlAvailable');
    const dlSelected = document.getElementById('dlSelected');
    const btnDlRight = document.getElementById('btnDlRight');
    const btnDlRightAll = document.getElementById('btnDlRightAll');
    const btnDlLeft = document.getElementById('btnDlLeft');
    const btnDlLeftAll = document.getElementById('btnDlLeftAll');
    const clinicalPictureSelect = document.getElementById('clinicalPictureSelect');
    const clinicalPictureNativeSelect = document.getElementById('clinicalPictureNativeSelect');

    // Role Management
    roleSelect.addEventListener('change', (e) => {
        currentUserRole = e.target.value;
        applyRoleRestrictions();
        
        // Auto-switch tabs if current is forbidden
        const activeTab = document.querySelector('.sidebar-menu li.active');
        if (!activeTab) return;
        const target = activeTab.getAttribute('data-target');

        if (currentUserRole === 'SPECIALIST' && activeTab.classList.contains('role-restricted')) {
            document.querySelector('.sidebar-menu li[data-target="monitoring"]').click();
        } else if (currentUserRole === 'EXPERT' && activeTab.classList.contains('role-specialist-only')) {
            document.querySelector('.sidebar-menu li[data-target="kb-evaluations"]').click();
        }
    });

    function applyRoleRestrictions() {
        document.querySelectorAll('.sidebar-menu li').forEach(li => {
            li.style.display = 'block'; // reset
            if (currentUserRole === 'SPECIALIST' && li.classList.contains('role-restricted')) {
                li.style.display = 'none';
            }
            if (currentUserRole === 'EXPERT' && li.classList.contains('role-specialist-only')) {
                li.style.display = 'none';
            }
        });
    }

    // Tab Switching
    sidebarMenuItems.forEach(item => {
        item.addEventListener('click', () => {
            if (item.style.display === 'none') return; // hidden by role

            const target = item.getAttribute('data-target');
            const newTitle = item.getAttribute('data-title');
            if (newTitle) windowTitle.textContent = newTitle;

            sidebarMenuItems.forEach(li => li.classList.remove('active'));
            item.classList.add('active');

            contentSections.forEach(section => section.style.display = 'none');

            // Handle Generic Entities (Оценка, Состояния, Показатели)
            if (['kb-evaluations', 'kb-states', 'kb-params'].includes(target)) {
                kbGenericEntity.style.display = 'flex';
                currentGenericEntityType = target;
                if (target === 'kb-evaluations') genericEntityTitle.textContent = 'Оценки';
                if (target === 'kb-states') genericEntityTitle.textContent = 'Состояния среды';
                if (target === 'kb-params') genericEntityTitle.textContent = 'Показатели среды';
                loadGenericEntity();
            } 
            // Handle Dual Listbox (Клиническая картина)
            else if (target === 'kb-clinical') {
                document.getElementById('kb-clinical').style.display = 'flex';
                loadClinicalPictures();
            }
            // Handle specific sections
            else {
                const sec = document.getElementById(target);
                if (sec) sec.style.display = 'flex';
                else document.getElementById('kb-stub').style.display = 'flex';

                if (target === 'kb-check') document.getElementById('kbCheckResult').style.display = 'none';
            }
        });
    });

    // ==========================================
    // GENERIC ENTITIES (Bottom Panel Logic)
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
                genericEntityList.innerHTML = '<tr><td class="text-center text-muted">Пусто</td></tr>';
            }
            data.forEach(item => {
                const tr = document.createElement('tr');
                // Fake checkbox icon for classic look
                tr.innerHTML = `<td style="padding: 5px;"><span style="color:#d9534f; border:1px solid #d9534f; width:12px; height:12px; display:inline-block; text-align:center; line-height:10px; font-size:10px; margin-right:5px; cursor:pointer;">x</span> ${item.name}</td>`;
                genericEntityList.appendChild(tr);
            });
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
    // DUAL LISTBOX (Clinical Picture)
    // ==========================================
    async function loadClinicalPictures() {
        try {
            const res = await fetch('/api/kb/clinical_pictures');
            const data = await res.json();
            clinicalPictureNativeSelect.innerHTML = '<option value="">-- Выберите --</option>';
            data.forEach(cp => {
                const opt = document.createElement('option');
                opt.value = cp.id;
                opt.textContent = cp.name;
                clinicalPictureNativeSelect.appendChild(opt);
            });
            clinicalPictureNativeSelect.style.display = 'block';
            clinicalPictureSelect.style.display = 'none';
        } catch (e) {
            console.error(e);
        }
    }

    clinicalPictureNativeSelect.addEventListener('change', (e) => {
        currentClinicalPictureId = e.target.value;
        if (currentClinicalPictureId) {
            loadClinicalMappings(currentClinicalPictureId);
        } else {
            dlAvailable.innerHTML = '';
            dlSelected.innerHTML = '';
        }
    });

    async function loadClinicalMappings(cpId) {
        dlAvailable.innerHTML = '<li class="text-muted">Загрузка...</li>';
        dlSelected.innerHTML = '<li class="text-muted">Загрузка...</li>';
        try {
            const res = await fetch(`/api/kb/clinical_mappings/${cpId}`);
            const data = await res.json();
            
            dlAvailable.innerHTML = '';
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
        if (!currentClinicalPictureId) return;

        const sourceList = direction === 'right' ? dlAvailable : dlSelected;
        const targetList = direction === 'right' ? dlSelected : dlAvailable;
        const endpointAction = direction === 'right' ? 'add' : 'remove';

        let itemsToMove = [];
        if (all) {
            itemsToMove = Array.from(sourceList.children);
        } else {
            const selectedItem = sourceList.querySelector('.selected');
            if (!selectedItem && sourceList.children.length > 0) {
                itemsToMove = [sourceList.children[0]]; // fallback to top element
            } else if (selectedItem) {
                itemsToMove = [selectedItem];
            }
        }

        if (itemsToMove.length === 0) return;

        const ids = itemsToMove.map(li => parseInt(li.dataset.id));

        try {
            // Optimistic UI update
            itemsToMove.forEach(li => {
                li.classList.remove('selected');
                targetList.appendChild(li);
            });

            // API Call
            await fetch(`/api/kb/clinical_mappings/${currentClinicalPictureId}/${endpointAction}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ parameter_ids: ids })
            });
        } catch (e) {
            alert('Ошибка синхронизации с сервером');
            loadClinicalMappings(currentClinicalPictureId); // revert
        }
    }

    btnDlRight.addEventListener('click', () => moveItems('right', false));
    btnDlRightAll.addEventListener('click', () => moveItems('right', true));
    btnDlLeft.addEventListener('click', () => moveItems('left', false)); // < goes left (removes)
    btnDlLeftAll.addEventListener('click', () => moveItems('left', true)); // << goes left all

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
    applyRoleRestrictions();
    document.querySelector('.sidebar-menu li[data-target="kb-clinical"]').click(); // start on clinical (expert default)
});
