(function () {
    if (typeof requireRole === 'function' && !requireRole('member')) return;

    const formEl = document.getElementById('add-food-form');
    const foodNameEl = document.getElementById('food-name');
    const servingsEl = document.getElementById('food-servings');
    const kcalEl = document.getElementById('food-kcal');
    const totalEl = document.getElementById('today-calories');
    const listEl = document.getElementById('logged-food-list');
    const messageEl = document.getElementById('food-message');

    const STORAGE_KEY = 'gymwrath_calories_log_v1';

    // Kunin ang kasalukuyang local date (YYYY-MM-DD) para mag-reset kapag nagpalit ng araw
    function getTodayKey() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    // Kunin ang numeric multiplier mula sa input na gaya ng "2" o "2 servings"
    function parseServingsCount(rawValue) {
        const match = String(rawValue || '').match(/[\d.]+/);
        const num = match ? parseFloat(match[0]) : NaN;
        return Number.isFinite(num) && num > 0 ? num : NaN;
    }

    // Ayusin ang label ng serving para malinis basahin (hal. "2 servings")
    function formatServingText(rawValue, count) {
        const trimmed = String(rawValue || '').trim();
        if (/serving/i.test(trimmed)) return trimmed;
        return count === 1 ? '1 serving' : `${count} servings`;
    }

    // I-load ang entries ngayong araw; automatic reset kapag bagong araw na
    function loadTodayItems() {
        const today = getTodayKey();
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);

            if (parsed.date !== today) {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({ date: today, items: [] }));
                return [];
            }

            return Array.isArray(parsed.items) ? parsed.items : [];
        } catch {
            return [];
        }
    }

    // I-save ang entries kasama ang petsa ngayon
    function saveTodayItems(items) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            date: getTodayKey(),
            items
        }));
    }

    // I-render ang listahan at i-compute ang total calories para sa Today
    function render(items) {
        let totalKcal = 0;
        if (listEl) listEl.innerHTML = '';

        items.forEach((item) => {
            const lineKcal = Number(item.servingsCount) * Number(item.kcalPerServing);
            totalKcal += lineKcal;

            if (!listEl) return;

            const li = document.createElement('li');
            li.className = 'logged-food';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'logged-food-info';
            nameSpan.textContent = item.foodName;

            const servingSpan = document.createElement('span');
            servingSpan.className = 'logged-food-info';
            servingSpan.textContent = item.servingLabel;

            const rightSpan = document.createElement('span');
            rightSpan.className = 'logged-food-right';

            const kcalSpan = document.createElement('span');
            kcalSpan.className = 'logged-food-kcal';
            kcalSpan.textContent = `${lineKcal.toLocaleString()} kcal`;

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'material-symbols-rounded remove-button';
            removeBtn.setAttribute('aria-label', `Remove ${item.foodName}`);
            removeBtn.textContent = 'remove';
            removeBtn.addEventListener('click', () => {
                const updated = loadTodayItems().filter((entry) => entry.id !== item.id);
                saveTodayItems(updated);
                render(updated);
                if (messageEl) messageEl.textContent = '';
            });

            rightSpan.append(kcalSpan, removeBtn);
            li.append(nameSpan, servingSpan, rightSpan);
            listEl.appendChild(li);
        });

        if (totalEl) {
            totalEl.textContent = totalKcal.toLocaleString();
        }
    }

    // Kapag nag-submit ng food sa form
    formEl?.addEventListener('submit', (e) => {
        e.preventDefault();

        const foodName = foodNameEl?.value.trim() || '';
        const servingsCount = parseServingsCount(servingsEl?.value);
        const kcalPerServing = parseFloat(kcalEl?.value || '0');

        if (!foodName || !Number.isFinite(servingsCount) || !(kcalPerServing > 0)) {
            if (messageEl) messageEl.textContent = 'Pakilagyan nang tama ang food, servings, at calories.';
            return;
        }

        const current = loadTodayItems();
        current.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            foodName,
            servingsCount,
            servingLabel: formatServingText(servingsEl.value, servingsCount),
            kcalPerServing
        });

        saveTodayItems(current);
        render(current);

        if (messageEl) messageEl.textContent = '';
        formEl.reset();
        foodNameEl?.focus();
    });

    // Initial render pagbukas ng page
    render(loadTodayItems());
})();