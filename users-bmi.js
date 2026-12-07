(function () {
    if (typeof requireRole === 'function' && !requireRole('member')) return;

    const formEl = document.getElementById('bmi-total');
    const heightInput = document.getElementById('height-input');
    const weightInput = document.getElementById('weight-input');
    const bmiValueEl = document.getElementById('bmi-value');
    const bmiTypeEl = document.getElementById('bmi-type');
    const categoriesWrap = document.getElementById('bmi-categories');
    const historyListEl = document.getElementById('bmi-history-total');

    const STORAGE_KEY = 'gymwrath_bmi_history_v1';

    const shortDateFormat = new Intl.DateTimeFormat('en-PH', {
        month: 'short',
        day: 'numeric'
    });

    // Kunin ang category base sa BMI value
    function getBmiCategory(bmi) {
        if (bmi < 18.5) return 'Under';
        if (bmi < 25) return 'Normal';
        if (bmi < 30) return 'Over';
        return 'Obese';
    }

    // I-highlight ang active category pill/span
    function highlightCategory(categoryName) {
        if (!categoriesWrap) return;
        const items = categoriesWrap.querySelectorAll('.category');
        items.forEach((el) => {
            const label = (el.dataset.category || el.textContent || '').trim();
            el.classList.toggle('active', label.toLowerCase() === categoryName.toLowerCase());
        });
    }

    // I-load ang history mula sa localStorage
    function loadHistory() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    // I-save ang history sa localStorage
    function saveHistory(entries) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    }

    // I-render ang current result at history list
    function render(entries) {
        const latest = entries[0];

        if (latest) {
            if (bmiValueEl) bmiValueEl.textContent = latest.bmi.toFixed(1);
            if (bmiTypeEl) bmiTypeEl.textContent = latest.category;
            highlightCategory(latest.category);
        } else {
            highlightCategory('Normal');
        }

        if (!historyListEl) return;
        historyListEl.innerHTML = '';

        entries.forEach((entry) => {
            const li = document.createElement('li');
            li.className = 'bmi-history-list';

            const dateSpan = document.createElement('span');
            dateSpan.className = 'history-date';
            dateSpan.textContent = entry.dateLabel;

            const weightSpan = document.createElement('span');
            weightSpan.className = 'history-date';
            weightSpan.textContent = `${entry.weight} kg`;

            const bmiSpan = document.createElement('span');
            bmiSpan.className = 'history-date';
            bmiSpan.textContent = `BMI ${entry.bmi.toFixed(1)}`;

            li.append(dateSpan, weightSpan, bmiSpan);
            historyListEl.appendChild(li);
        });
    }

    // Kapag sinubmit ang height at weight: compute BMI, highlight category, at i-save sa history
    formEl?.addEventListener('submit', (e) => {
        e.preventDefault();

        const heightCm = parseFloat(heightInput?.value || '0');
        const weightKg = parseFloat(weightInput?.value || '0');

        if (!(heightCm > 0) || !(weightKg > 0)) return;

        const heightMeters = heightCm / 100;
        const bmi = Number((weightKg / (heightMeters * heightMeters)).toFixed(1));
        const category = getBmiCategory(bmi);
        const dateLabel = shortDateFormat.format(new Date());

        const updatedHistory = [
            {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                dateLabel,
                height: heightCm,
                weight: weightKg,
                bmi,
                category
            },
            ...loadHistory()
        ];

        saveHistory(updatedHistory);
        render(updatedHistory);
    });

    // Initial render pagbukas ng page
    render(loadHistory());
})();