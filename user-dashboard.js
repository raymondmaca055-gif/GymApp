(function () {
    if (!requireRole('member')) return;
    const ALLOWED_WHEN_DEACTIVATED = ['users-dashboard.html', 'users-profile.html'];

    const CALORIES_STORAGE_KEY = 'gymwrath_calories_log_v1';
    const BMI_STORAGE_KEY = 'gymwrath_bmi_history_v1';

    // How often the dashboard asks the server for new attendance data (milliseconds).
    // The server cannot push updates, so the page checks again and again.
    const ATTENDANCE_REFRESH_MS = 15000;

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

    // =====================================================
    // TIME IN CARD + THIS WEEK HEAT MAP (real data from /api/me/attendance)
    // =====================================================

    // An ISO moment from the server -> "6:30 PM" in Philippine time (same clock the gym uses)
    function formatClock(iso) {
        if (!iso) return '';
        return new Date(iso).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila'
        });
    }

    // The 7 dates (Monday to Sunday) of the week that contains `todayText` ("YYYY-MM-DD").
    // Built from the server's own "today", so the browser's time zone cannot shift the week.
    function weekDatesOf(todayText) {
        const [y, m, d] = todayText.split('-').map(Number);
        const mondayOffset = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;   // Monday = 0
        const dates = [];
        for (let i = 0; i < 7; i++) {
            dates.push(new Date(Date.UTC(y, m - 1, d - mondayOffset + i)).toISOString().slice(0, 10));
        }
        return dates;
    }

    // TIME IN card: three states.
    //   no visit today          -> "—" and the last visit (if any)
    //   timed in, not out yet   -> the time in + "Still inside"
    //   timed in and out        -> the time in + "Timed out at ..."
    function renderTimeCard(data) {
        const visit = data.todayVisit;

        if (!visit) {
            setText('TimeIn', '—');
            setText('inside', data.lastVisit
                ? 'No visit today. Last visit: ' + formatDate(data.lastVisit.date)
                : 'No data yet');
            return;
        }

        setText('TimeIn', formatClock(visit.timeIn));
        setText('inside', visit.timeOut
            ? 'Timed out at ' + formatClock(visit.timeOut)
            : 'Still inside');
    }

    // THIS WEEK card: one box per day (Mon to Sun). A day with visits is lit up.
    // The look comes from the .heat-cell rules in users.css (data-level 0, 1, 2).
    function renderWeekHeatmap(data) {
        const chart = el('weekly-chart');
        if (!chart) return;

        const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
        const dates = weekDatesOf(data.today);
        let total = 0;

        chart.replaceChildren();
        dates.forEach((date, i) => {
            const isFuture = date > data.today;
            const count = isFuture ? 0 : (data.heatmap[date] || 0);
            total += count;

            const cell = document.createElement('span');
            cell.className = 'heat-cell';
            cell.dataset.level = String(Math.min(count, 2));
            if (date === data.today) cell.classList.add('today');
            if (isFuture) cell.classList.add('future');
            cell.textContent = labels[i];
            cell.title = formatDate(date) + ': ' + count + (count === 1 ? ' visit' : ' visits');
            chart.appendChild(cell);
        });

        setText('weekly-visits', total + (total === 1 ? ' visit' : ' visits'));
    }

    // Called once at start, then again every few seconds and whenever the member comes back to the tab.
    // A failed refresh is only logged: the cards keep showing the last good data instead of flashing errors.
    async function loadAttendance() {
        try {
            const data = await apiFetch('/api/me/attendance');
            renderTimeCard(data);
            renderWeekHeatmap(data);
        } catch (err) {
            console.warn('Attendance refresh failed:', err.message);
        }
    }

    function startAttendanceRefresh() {
        setInterval(loadAttendance, ATTENDANCE_REFRESH_MS);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') loadAttendance();
        });
    }

    async function syncCaloriesCard(memberId) {
        const today = getTodayKey();
        const calKey = `${CALORIES_STORAGE_KEY}_${memberId || 'guest'}`;

        try {
            const data = await apiFetch(`/api/me/calories/today?date=${encodeURIComponent(today)}`);
            const items = Array.isArray(data?.items) ? data.items : [];
            const totalKcal = Number.isFinite(Number(data?.totalKcal))
                ? Number(data.totalKcal)
                : items.reduce((sum, item) => sum + Number(item.totalKcal ?? item.calories ?? 0), 0);

            localStorage.setItem(calKey, JSON.stringify({ date: today, items }));
            setText('calories-value', totalKcal.toLocaleString());
            return;
        } catch {
            // Fallback sa user-scoped cache
        }

        try {
            const raw = localStorage.getItem(calKey);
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

    async function syncBmiCard(memberId) {
        const bmiKey = `${BMI_STORAGE_KEY}_${memberId || 'guest'}`;

        try {
            const data = await apiFetch('/api/me/bmi');
            const entries = Array.isArray(data?.entries) ? data.entries : [];
            if (entries.length > 0) {
                localStorage.setItem(bmiKey, JSON.stringify(entries));
                const latest = entries[0];
                const bmiNum = Number(latest.bmi);
                setText('bmi-value', Number.isFinite(bmiNum) ? bmiNum.toFixed(1) : '—');
                setText('bmi-behavior', latest.category || '');
                return;
            }
        } catch {
            // Fallback sa user-scoped cache
        }

        try {
            const raw = localStorage.getItem(bmiKey);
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

        const chart = el('weekly-chart');
        if (chart) chart.replaceChildren();     // removes the sample bar from the HTML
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
            const memberId = me.id || me._id;
            await Promise.all([
                syncCaloriesCard(memberId),
                syncBmiCard(memberId)
            ]);
            await loadAttendance();
            startAttendanceRefresh();
            await loadRoutine();
        } catch (err) {
            const notice = el('status-notice');
            notice.textContent = err.message || 'Could not load your dashboard.';
            notice.hidden = false;
        }
    }

    init();
})();