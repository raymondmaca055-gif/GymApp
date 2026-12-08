(function () {
    if (typeof requireRole === 'function' && !requireRole('member')) return;

    const formEl = document.getElementById('add-food-form');
    const foodNameEl = document.getElementById('food-name');
    const servingsEl = document.getElementById('food-servings');
    const kcalEl = document.getElementById('food-kcal');
    const totalEl = document.getElementById('today-calories');
    const listEl = document.getElementById('logged-food-list');
    const messageEl = document.getElementById('food-message');

    let currentMemberId = 'guest';

    function getStorageKey(memberId = currentMemberId) {
        return `gymwrath_calories_log_v1_${memberId || 'guest'}`;
    }

    function getTodayKey() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function parseServingsCount(rawValue) {
        const match = String(rawValue || '').match(/[\d.]+/);
        const num = match ? parseFloat(match[0]) : NaN;
        return Number.isFinite(num) && num > 0 ? num : NaN;
    }

    function formatServingText(rawValue, count) {
        const trimmed = String(rawValue || '').trim();
        if (/serving/i.test(trimmed)) return trimmed;
        return count === 1 ? '1 serving' : `${count} servings`;
    }

    function loadCachedTodayItems() {
        const today = getTodayKey();
        try {
            const raw = localStorage.getItem(getStorageKey());
            if (!raw) return [];
            const parsed = JSON.parse(raw);

            if (parsed.date !== today) {
                localStorage.setItem(getStorageKey(), JSON.stringify({ date: today, items: [] }));
                return [];
            }

            return Array.isArray(parsed.items) ? parsed.items : [];
        } catch {
            return [];
        }
    }

    function saveCachedTodayItems(items) {
        localStorage.setItem(getStorageKey(), JSON.stringify({
            date: getTodayKey(),
            items
        }));
    }

    function render(items) {
        let totalKcal = 0;
        if (listEl) listEl.innerHTML = '';

        items.forEach((item) => {
            const servingsCount = Number(item.servingsCount ?? 1);
            const kcalPerServing = Number(item.kcalPerServing ?? item.calories ?? 0);
            const lineKcal = Number.isFinite(Number(item.totalKcal))
                ? Number(item.totalKcal)
                : servingsCount * kcalPerServing;

            totalKcal += lineKcal;

            if (!listEl) return;

            const li = document.createElement('li');
            li.className = 'logged-food';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'logged-food-info';
            nameSpan.textContent = item.foodName;

            const servingSpan = document.createElement('span');
            servingSpan.className = 'logged-food-info';
            servingSpan.textContent = item.servingLabel || formatServingText('', servingsCount);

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
            removeBtn.addEventListener('click', async () => {
                if (messageEl) messageEl.textContent = '';
                try {
                    if (typeof apiFetch === 'function' && item.id) {
                        await apiFetch(`/api/me/calories/${encodeURIComponent(item.id)}`, {
                            method: 'DELETE'
                        });
                    }
                    const updated = loadCachedTodayItems().filter((entry) => entry.id !== item.id);
                    saveCachedTodayItems(updated);
                    render(updated);
                } catch (err) {
                    if (messageEl) messageEl.textContent = err.message || 'Hindi mabura ang food log.';
                }
            });

            rightSpan.append(kcalSpan, removeBtn);
            li.append(nameSpan, servingSpan, rightSpan);
            listEl.appendChild(li);
        });

        if (totalEl) {
            totalEl.textContent = totalKcal.toLocaleString();
        }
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

                const today = getTodayKey();
                const data = await apiFetch(`/api/me/calories/today?date=${encodeURIComponent(today)}`);
                const serverItems = Array.isArray(data?.items) ? data.items : [];
                saveCachedTodayItems(serverItems);
                render(serverItems);
                return;
            }
        } catch {
            // Fallback sa local cache kung offline
        }

        render(loadCachedTodayItems());
    }

    formEl?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const foodName = foodNameEl?.value.trim() || '';
        const servingsCount = parseServingsCount(servingsEl?.value);
        const kcalPerServing = parseFloat(kcalEl?.value || '0');

        if (!foodName || !Number.isFinite(servingsCount) || !(kcalPerServing > 0)) {
            if (messageEl) messageEl.textContent = 'Pakilagyan nang tama ang food, servings, at calories.';
            return;
        }

        const servingLabel = formatServingText(servingsEl.value, servingsCount);
        const today = getTodayKey();

        try {
            let newItem = {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                foodName,
                servingsCount,
                servingLabel,
                kcalPerServing,
                totalKcal: Math.round(servingsCount * kcalPerServing),
                date: today
            };

            if (typeof apiFetch === 'function') {
                const res = await apiFetch('/api/me/calories', {
                    method: 'POST',
                    body: JSON.stringify({
                        foodName,
                        servingsCount,
                        servingLabel,
                        kcalPerServing,
                        date: today
                    })
                });
                if (res && res.item) {
                    newItem = res.item;
                }
            }

            const updated = [...loadCachedTodayItems(), newItem];
            saveCachedTodayItems(updated);
            render(updated);

            if (messageEl) messageEl.textContent = '';
            formEl.reset();
            foodNameEl?.focus();
        } catch (err) {
            if (messageEl) messageEl.textContent = err.message || 'Hindi na-save ang food log.';
        }
    });

    init();
})();