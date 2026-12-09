(function () {
    if (typeof requireRole === 'function' && !requireRole('member')) return;

    const formEl = document.getElementById('bmi-total');
    const heightInput = document.getElementById('height-input');
    const weightInput = document.getElementById('weight-input');
    const bmiValueEl = document.getElementById('bmi-value');
    const bmiTypeEl = document.getElementById('bmi-type');
    const categoriesWrap = document.getElementById('bmi-categories');
    const historyListEl = document.getElementById('bmi-history-total');

    let currentMemberId = 'guest';

    function getStorageKey(memberId = currentMemberId) {
        return `gymwrath_bmi_history_v1_${memberId || 'guest'}`;
    }

    const shortDateFormat = new Intl.DateTimeFormat('en-PH', {
        month: 'short',
        day: 'numeric'
    });

    function getTodayKey() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function formatDateLabel(entry) {
        if (entry && entry.dateLabel) return entry.dateLabel;
        if (entry && typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
            const [y, m, d] = entry.date.split('-').map(Number);
            return shortDateFormat.format(new Date(y, m - 1, d));
        }
        return shortDateFormat.format(new Date());
    }

    function getBmiCategory(bmi) {
        if (bmi < 18.5) return 'Under';
        if (bmi < 25) return 'Normal';
        if (bmi < 30) return 'Over';
        return 'Obese';
    }

    function highlightCategory(categoryName) {
        if (!categoriesWrap) return;
        const items = categoriesWrap.querySelectorAll('.category');
        items.forEach((el) => {
            const label = (el.dataset.category || el.textContent || '').trim();
            el.classList.toggle('active', label.toLowerCase() === categoryName.toLowerCase());
        });
    }

    function loadCachedHistory() {
        try {
            const raw = localStorage.getItem(getStorageKey());
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function saveCachedHistory(entries) {
        localStorage.setItem(getStorageKey(), JSON.stringify(entries));
    }

    function render(entries) {
        const latest = entries[0];

        if (latest) {
            const bmiNum = Number(latest.bmi);
            if (bmiValueEl) bmiValueEl.textContent = Number.isFinite(bmiNum) ? bmiNum.toFixed(1) : '—';
            if (bmiTypeEl) bmiTypeEl.textContent = latest.category || 'Normal';
            highlightCategory(latest.category || 'Normal');
        } else {
            if (bmiValueEl) bmiValueEl.textContent = '—';
            if (bmiTypeEl) bmiTypeEl.textContent = '';
            highlightCategory('Normal');
        }

        if (!historyListEl) return;
        historyListEl.innerHTML = '';

        entries.forEach((entry) => {
            const li = document.createElement('li');
            li.className = 'bmi-history-list';

            const dateSpan = document.createElement('span');
            dateSpan.className = 'history-date';
            dateSpan.textContent = formatDateLabel(entry);

            const heightVal = Number(entry.height ?? entry.heightCm);
            const heightSpan = document.createElement('span');
            heightSpan.className = 'history-date';
            heightSpan.textContent = Number.isFinite(heightVal) && heightVal > 0 ? `${heightVal} cm` : '';

            const weightVal = Number(entry.weight ?? entry.weightKg);
            const weightSpan = document.createElement('span');
            weightSpan.className = 'history-date';
            weightSpan.textContent = Number.isFinite(weightVal) && weightVal > 0 ? `${weightVal} kg` : '';

            const bmiNum = Number(entry.bmi);
            const bmiSpan = document.createElement('span');
            bmiSpan.className = 'history-date';
            bmiSpan.textContent = `BMI ${Number.isFinite(bmiNum) ? bmiNum.toFixed(1) : '—'}`;

            li.append(dateSpan, heightSpan, weightSpan, bmiSpan);
            historyListEl.appendChild(li);
        });
    }

    async function init() {
        try {
            if (typeof apiFetch === 'function') {
                const me = await apiFetch('/api/me');
                if (me && me.status === 'deactivated') {
                    window.location.href = 'users-profile.html';
                    return;
                }
                if (me && me.id) {
                    currentMemberId = String(me.id);
                }

                const data = await apiFetch('/api/me/bmi');
                const serverEntries = Array.isArray(data?.entries) ? data.entries : [];
                saveCachedHistory(serverEntries);
                render(serverEntries);
                return;
            }
        } catch {
            // Fallback sa local cache
        }

        render(loadCachedHistory());
    }

    formEl?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const heightCm = parseFloat(heightInput?.value || '0');
        const weightKg = parseFloat(weightInput?.value || '0');

        if (!(heightCm > 0) || !(weightKg > 0)) return;

        const heightMeters = heightCm / 100;
        const bmi = Number((weightKg / (heightMeters * heightMeters)).toFixed(1));
        const category = getBmiCategory(bmi);
        const today = getTodayKey();
        const dateLabel = shortDateFormat.format(new Date());

        try {
            let newEntry = {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                date: today,
                dateLabel,
                height: heightCm,
                weight: weightKg,
                bmi,
                category
            };

            if (typeof apiFetch === 'function') {
                const res = await apiFetch('/api/me/bmi', {
                    method: 'POST',
                    body: JSON.stringify({
                        heightCm,
                        weightKg,
                        date: today
                    })
                });
                if (res && res.entry) {
                    newEntry = { ...res.entry, dateLabel };
                }
            }

            const updatedHistory = [newEntry, ...loadCachedHistory()];
            saveCachedHistory(updatedHistory);
            render(updatedHistory);
        } catch (err) {
            console.error('Save BMI failed:', err);
        }
    });

    init();
})();