(function () {
    if (!requireRole('member')) return;
    const ALLOWED_WHEN_DEACTIVATED = ['users-dashboard.html', 'users-profile.html'];

    const CALORIES_STORAGE_KEY = 'gymwrath_calories_log_v1';
    const BMI_STORAGE_KEY = 'gymwrath_bmi_history_v1';

    function el(id) {
        return document.getElementById(id);
    }

    function setText(id, text) {
        const node = el(id);
        if (node) node.textContent = text;
    }

    // Kunin ang local date (YYYY-MM-DD) para mag-reset ang calories kapag bagong araw
    function getTodayKey() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    // "2027-12-01" -> "December 1, 2027" (built from the parts, so no time zone can shift the day)
    function formatDate(text) {
        if (!text) return '';
        const [y, m, d] = text.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
            year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
        });
    }

    // MEMBERSHIP STATUS TO YA
    function showStatus(me) {
        const statusEl = el('membership-status');
        const expiryEl = el('membership-expiry');
        const notice = el('status-notice');
        const expiry = formatDate(me.membershipExpiry);

        statusEl.className = 'status-' + me.status; // STATUSES: ACTIVE, GRACE (grace period), DEACTIVATED
        if (me.status === 'active') {
            statusEl.textContent = 'Membership Active';
            expiryEl.textContent = expiry ? 'Expires ' + expiry : '';
            notice.hidden = true;
        } else if (me.status === 'grace') {
            const left = me.graceDaysLeft;
            statusEl.textContent = 'Membership Expired';
            expiryEl.textContent = 'Expired on ' + expiry;
            notice.textContent = left > 0
                ? `You have ${left} day(s) left to renew. Please see the front desk.`
                : 'Today is your last day to renew. Please see the front desk.';
            notice.hidden = false;
        } else { // FOR DEACTIVATED TO YA
            statusEl.textContent = 'Membership Deactivated';
            expiryEl.textContent = me.isActive ? 'Expired on ' + expiry : '';
            notice.textContent = me.isActive
                ? 'Your membership has expired. Please renew at the front desk to unlock your features.'
                : 'Your account is deactivated. Please see the front desk.';
            notice.hidden = false;
        }
    }

    // FOR ROUTINE DISPLAY NA TO YA
    function routineTitle(title) {
        if (title === 'Rest') return 'Rest Day';
        if (title === 'Whole body') return 'Whole Body';
        return title + ' Day';
    }

    function makeSpan(text) {
        const span = document.createElement('span');
        span.className = 'exercise-name';
        span.textContent = text;
        return span;
    }

    function renderExercise(exercises, emptyMessage) {
        const list = el('today-exercise');
        list.replaceChildren();

        if (!exercises.length) {
            const li = document.createElement('li');
            li.textContent = emptyMessage;
            list.appendChild(li);
            return;
        }

        for (const ex of exercises) {
            const li = document.createElement('li');
            li.append(makeSpan(ex.name), makeSpan(ex.sets + ' sets'), makeSpan(ex.reps + ' reps'));
            list.appendChild(li);
        }
    }

    async function loadRoutine() {
        try {
            const data = await apiFetch('/api/member/routine/today');
            setText('today-routine', routineTitle(data.title));
            renderExercise(
                data.exercises,
                data.title === 'Rest' ? 'Rest day. Recover well!' : 'No exercises planned for today.'
            );
        } catch (err) {
            setText('today-routine', 'Unavailable');
            renderExercise([], err.message);
        }
    }

    // Kunin ang total calories ngayong araw; awtomatikong 0 kapag bagong araw na
    function syncCaloriesCard() {
        const today = getTodayKey();
        try {
            const raw = localStorage.getItem(CALORIES_STORAGE_KEY);
            if (!raw) {
                setText('calories-value', '0');
                return;
            }
            const parsed = JSON.parse(raw);
            if (parsed.date !== today || !Array.isArray(parsed.items)) {
                setText('calories-value', '0');
                return;
            }

            const totalKcal = parsed.items.reduce((sum, item) => {
                const servings = Number(item.servingsCount ?? item.servings ?? 1);
                const kcal = Number(item.kcalPerServing ?? item.calories ?? 0);
                return sum + (Number.isFinite(servings) && Number.isFinite(kcal) ? servings * kcal : 0);
            }, 0);

            setText('calories-value', totalKcal.toLocaleString());
        } catch {
            setText('calories-value', '0');
        }
    }

    // Kunin ang pinakabagong BMI result at category mula sa BMI tracker history
    function syncBmiCard() {
        try {
            const raw = localStorage.getItem(BMI_STORAGE_KEY);
            if (!raw) {
                setText('bmi-value', '—');
                setText('bmi-behavior', '');
                return;
            }
            const entries = JSON.parse(raw);
            if (!Array.isArray(entries) || entries.length === 0) {
                setText('bmi-value', '—');
                setText('bmi-behavior', '');
                return;
            }

            const latest = entries[0];
            const bmiNum = Number(latest.bmi);
            setText('bmi-value', Number.isFinite(bmiNum) ? bmiNum.toFixed(1) : '—');
            setText('bmi-behavior', latest.category || '');
        } catch {
            setText('bmi-value', '—');
            setText('bmi-behavior', '');
        }
    }

    // SPACE FOR VISITS AND DEFAULT CARD STATES
    function showEmptyCards(insideText) {
        setText('TimeIn', '—');
        setText('inside', insideText);
        setText('weekly-visits', '—');
        setText('bmi-value', '—');
        setText('bmi-behavior', '');
        setText('calories-value', '—');

        const bar = document.querySelector('#weekly-chart .bar');
        if (bar) bar.style.setProperty('--bar-value', '0%');
    }

    // FUNCTION FOR DEACTIVATED NA ACCOUNTS LIKE LOCKED ALL NG FEATURES ONLY HOME AND PROFILE LANG USABLE
    function disableNav() {
        document.querySelectorAll('.bottom-nav .nav-link').forEach(link => {
            const page = (link.getAttribute('href') || '').trim().split('/').pop();
            if (ALLOWED_WHEN_DEACTIVATED.includes(page)) return;

            link.classList.add('disabled');
            link.setAttribute('aria-disabled', 'true');
            link.addEventListener('click', event => event.preventDefault());
        });
    }

    function lockFeatures() {
        setText('today-routine', 'Locked');
        renderExercise([], 'Renew your membership to see your routine.');
        showEmptyCards('Locked');
        disableNav();
    }

    async function init() {
        try {
            const me = await apiFetch('/api/me');
            setText('users-name', me.name);
            showStatus(me);

            if (me.status === 'deactivated') {
                lockFeatures();
                return;
            }

            showEmptyCards('No data yet');
            syncCaloriesCard();
            syncBmiCard();
            await loadRoutine();
        } catch (err) {
            const notice = el('status-notice');
            notice.textContent = err.message || 'Could not load your dashboard.';
            notice.hidden = false;
        }
    }

    init();
})();