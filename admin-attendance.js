// admin-attendance.js: connects admin_attendance.html to the server.
// Load order in the HTML: script.js, auth.js, then this file.
(() => {
    const $ = (id) => document.getElementById(id);

    // ---------- 0. Make a missing id easy to find ----------
    const needed = [
        'prev-day', 'next-day', 'date-label',                      // "< Today, Nov 28 >"
        'attendance-search',
        'stat-visits', 'stat-inside', 'stat-auto',                 // the three cards
        'attendance-body',                                         // <tbody> of the table
        'fix-dialog', 'fix-form', 'fix-member', 'fix-time-in', 'fix-time',   // the Edit form
        'fix-note', 'fix-message', 'fix-cancel'
    ];
    const missing = needed.filter((id) => !$(id));
    if (missing.length > 0) {
        console.error('admin-attendance.js: these ids are missing in admin_attendance.html ->', missing.join(', '));
        return;
    }

    // ---------- 1. Page elements ----------
    const prevBtn      = $('prev-day');
    const nextBtn      = $('next-day');
    const dateLabel    = $('date-label');
    const dateInput    = $('attendance-date');    // optional: the calendar date picker
    const searchInput  = $('attendance-search');
    const searchBtn    = $('attendance-search-btn');   // optional: searches at once instead of waiting
    const filterSelect = $('attendance-filter');   // optional: values all / inside / auto / edited
    const note         = $('attendance-note');     // optional: a line for error messages
    const statVisits   = $('stat-visits');
    const statInside   = $('stat-inside');
    const statAuto     = $('stat-auto');
    const tableBody    = $('attendance-body');

    const fixDialog  = $('fix-dialog');
    const fixForm    = $('fix-form');
    const fixMember  = $('fix-member');
    const fixTimeIn  = $('fix-time-in');
    const fixTime    = $('fix-time');
    const fixNote    = $('fix-note');
    const fixMessage = $('fix-message');
    const fixCancel  = $('fix-cancel');

    const todayManila = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

    let currentDate = todayManila();   // the day being viewed, as "YYYY-MM-DD" text
    let rowsById = {};                 // the last rows we loaded, so Fix knows which record was clicked
    let fixingId = null;               // the record the Fix form is editing

    // ---------- 2. Small helpers ----------
    function shiftDate(text, days) {                                 // "2026-11-28" + (-1) = "2026-11-27"
        const d = new Date(text + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function formatDay(text) {
        return new Date(text + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    }

    // The server sends exact moments (UTC). We show them in Philippine time.
    function formatTime(iso) {
        return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
    }

    // "21:00": the format an <input type="time"> understands
    function timeInputValue(iso) {
        return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Manila' });
    }

    function formatLength(minutes) {
        if (minutes === null || minutes === undefined) return '-';
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        return h > 0 ? h + 'h ' + m + 'm' : m + 'm';
    }

    // The Note column: a status word (edited / auto-closed) followed by the admin's own note, if any.
    function noteFor(v) {
        const status = v.editedByAdmin ? 'edited' : (v.autoClosed ? 'auto-closed' : '');
        return [status, v.note].filter(Boolean).join(' · ');
    }

    function makeCell(text) {
        const td = document.createElement('td');
        td.textContent = text;     // textContent, never innerHTML: a name can never run as code
        return td;
    }

    function updateDateLabel() {
        const today = todayManila();
        dateLabel.textContent = (currentDate === today ? 'Today, ' : '') + formatDay(currentDate);
        nextBtn.disabled = currentDate >= today;      // we cannot look at the future
        if (dateInput) {
            dateInput.max = today;                    // the calendar greys out future days
            dateInput.value = currentDate;            // keep the picker in step with the arrows
        }
    }

    // ---------- 3. Draw the table ----------
    function renderRows(rows) {
        tableBody.replaceChildren();
        rowsById = {};

        if (rows.length === 0) {
            const tr = document.createElement('tr');
            const td = makeCell('No visits found.');
            td.colSpan = 6;
            tr.append(td);
            tableBody.append(tr);
            return;
        }

        for (const v of rows) {
            rowsById[v.id] = v;
            const tr = document.createElement('tr');

            tr.append(makeCell(v.name));
            tr.append(makeCell(formatTime(v.timeIn)));
            tr.append(makeCell(v.timeOut ? formatTime(v.timeOut) : 'still inside'));   // no timeOut = still in the gym
            tr.append(makeCell(formatLength(v.minutes)));

            const noteCell = makeCell(noteFor(v));
            if (v.note) noteCell.title = v.note;                                       // hover to read a long note
            tr.append(noteCell);

            const actionCell = document.createElement('td');
            const fixBtn = document.createElement('button');
            fixBtn.type = 'button';
            fixBtn.textContent = 'Edit';
            fixBtn.dataset.id = v.id;
            actionCell.append(fixBtn);
            tr.append(actionCell);

            tableBody.append(tr);
        }
    }

    let latestRequest = 0;   // numbers each request, so a slow OLD answer can never overwrite a newer one

    async function loadAttendance() {
        const mine = ++latestRequest;
        try {
            const params = new URLSearchParams({ date: currentDate });
            if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
            if (filterSelect && filterSelect.value && filterSelect.value !== 'all') params.set('filter', filterSelect.value);

            const data = await api('/api/admin/attendance?' + params.toString());
            if (mine !== latestRequest) return;

            statVisits.textContent = data.stats.visits;
            statInside.textContent = data.stats.insideNow;
            statAuto.textContent   = data.stats.autoClosed;
            renderRows(data.rows);
            if (note) note.textContent = '';
        } catch (error) {
            if (mine !== latestRequest) return;
            if (note) note.textContent = error.message;
        }
    }

    // ---------- 4. Day arrows, search, filter ----------
    prevBtn.addEventListener('click', () => {
        currentDate = shiftDate(currentDate, -1);
        updateDateLabel();
        loadAttendance();
    });

    nextBtn.addEventListener('click', () => {
        if (currentDate >= todayManila()) return;
        currentDate = shiftDate(currentDate, 1);
        updateDateLabel();
        loadAttendance();
    });

    // The date picker: jump straight to any past day.
    if (dateInput) {
        // Open the calendar when the box is clicked anywhere, not only on its little icon.
        dateInput.addEventListener('click', () => {
            try { dateInput.showPicker(); } catch (e) { /* older browser: the calendar icon still works */ }
        });

        dateInput.addEventListener('change', () => {
            const picked = dateInput.value;                    // "YYYY-MM-DD", or "" if the admin cleared it
            if (!picked || picked > todayManila()) {           // nothing, or a day in the future: keep the current day
                dateInput.value = currentDate;
                return;
            }
            currentDate = picked;
            updateDateLabel();
            loadAttendance();
        });
    }

    let searchTimer;                                   // debounce: wait until typing pauses for 300 ms
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadAttendance, 300);
    });
    if (filterSelect) filterSelect.addEventListener('change', loadAttendance);
    if (searchBtn) searchBtn.addEventListener('click', () => { clearTimeout(searchTimer); loadAttendance(); });

    // ---------- 5. The Fix form (a <dialog>: the browser handles the overlay and the Esc key) ----------
    // Event delegation: the Fix buttons are created later, so one listener on the table body hears them all.
    tableBody.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-id]');
        if (!button) return;

        const visit = rowsById[button.dataset.id];
        if (!visit) return;

        fixingId = visit.id;
        fixMember.textContent = visit.name + ' · ' + formatDay(currentDate);
        fixTimeIn.value = timeInputValue(visit.timeIn);
        fixTime.value = visit.timeOut ? timeInputValue(visit.timeOut) : '';   // empty = still inside
        fixNote.value = visit.note || '';
        fixMessage.textContent = '';
        fixDialog.showModal();
    });

    fixForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const saveBtn = fixForm.querySelector('[type="submit"]');
        if (saveBtn) saveBtn.disabled = true;              // stops a double click from sending two requests
        fixMessage.textContent = 'Saving...';
        fixMessage.className = 'form-message';

        try {
            await api('/api/admin/attendance/' + fixingId, {
                method: 'PUT',
                body: { timeIn: fixTimeIn.value, timeOut: fixTime.value, note: fixNote.value.trim() }
            });
            fixDialog.close();
            await loadAttendance();
        } catch (error) {
            fixMessage.textContent = error.message;
            fixMessage.className = 'form-message error';
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });

    fixCancel.addEventListener('click', () => fixDialog.close());

    // ---------- 6. Start ----------
    updateDateLabel();
    loadAttendance();

    // Keep "still inside" fresh while viewing today (not while looking at an old day or typing in the Fix form).
    setInterval(() => {
        if (currentDate === todayManila() && !fixDialog.open) loadAttendance();
    }, 30000);
})();