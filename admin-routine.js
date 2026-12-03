// admin-routine.js: connects admin_routine.html to the server.
// Load order in the HTML: script.js, auth.js, then this file.
(() => {
    const $ = (id) => document.getElementById(id);

    // ---------- 0. Make a missing id easy to find ----------
    const needed = [
        'day-list',          // the 7 day buttons are built here
        'day-heading',       // "Monday"
        'routine-type',      // <select>: Push, Pull, Legs, Whole body, Rest
        'exercise-section',  // wrapper around the exercise table AND the add button (hidden on rest days)
        'exercise-body',     // <tbody> where the exercise rows are built
        'add-exercise',
        'save-day',
        'routine-message'
    ];
    const missing = needed.filter((id) => !$(id));
    if (missing.length > 0) {
        console.error('admin-routine.js: these ids are missing in admin_routine.html ->', missing.join(', '));
        return;
    }

    // ---------- 1. Page elements ----------
    const dayList         = $('day-list');
    const dayHeading      = $('day-heading');
    const typeSelect      = $('routine-type');
    const exerciseSection = $('exercise-section');
    const exerciseBody    = $('exercise-body');
    const addBtn          = $('add-exercise');
    const saveBtn         = $('save-day');
    const message         = $('routine-message');

    const SHORT = {
        Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu',
        Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun'
    };

    let plan = [];                 // the 7 days exactly as the server has them
    let selectedDay = 'Monday';
    let dirty = false;             // true when the day on screen has changes that are not saved yet

    function showMessage(text, kind) {
        message.textContent = text;
        message.className = 'form-message ' + (kind || '');   // CSS can style .ok and .error
    }

    // ---------- 2. The list of days: "Mon · Push" ----------
    function renderDayList() {
        dayList.replaceChildren();
        for (const d of plan) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.day = d.day;
            button.textContent = SHORT[d.day] + ' · ' + d.title;
            button.className = 'day-button' + (d.day === selectedDay ? ' is-selected' : '');
            dayList.append(button);
        }
    }

    // ---------- 3. One exercise row (name, sets, reps, remove) ----------
    function addExerciseRow(exercise = { name: '', sets: 4, reps: 8 }) {
        const tr = document.createElement('tr');

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'ex-name';
        nameInput.maxLength = 60;
        nameInput.placeholder = 'Exercise name';
        nameInput.value = exercise.name;           // set as a property: safe, never read as HTML

        const setsInput = document.createElement('input');
        setsInput.type = 'number';
        setsInput.className = 'ex-sets';
        setsInput.min = 1;
        setsInput.max = 20;
        setsInput.value = exercise.sets;

        const repsInput = document.createElement('input');
        repsInput.type = 'number';
        repsInput.className = 'ex-reps';
        repsInput.min = 1;
        repsInput.max = 100;
        repsInput.value = exercise.reps;

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'ex-remove';
        removeBtn.textContent = 'remove';

        for (const element of [nameInput, setsInput, repsInput, removeBtn]) {
            const td = document.createElement('td');
            td.append(element);
            tr.append(td);
        }
        exerciseBody.append(tr);
        return nameInput;
    }

    // While editing, the inputs on the page ARE the working copy.
    // We read them once, when Save is pressed.
    function collectExercises() {
        return [...exerciseBody.querySelectorAll('tr')].map((tr) => ({
            name: tr.querySelector('.ex-name').value.trim(),
            sets: tr.querySelector('.ex-sets').value,
            reps: tr.querySelector('.ex-reps').value
        }));
    }

    // ---------- 4. Show the selected day ----------
    function updateExerciseVisibility() {
        exerciseSection.hidden = typeSelect.value === 'Rest';   // rest days have no exercises
    }

    function renderDay() {
        const day = plan.find((d) => d.day === selectedDay);

        dayHeading.textContent = day.day;
        typeSelect.value = day.title;

        exerciseBody.replaceChildren();
        for (const exercise of day.exercises) addExerciseRow(exercise);

        updateExerciseVisibility();
        renderDayList();
        dirty = false;
        showMessage('', '');
    }

    // ---------- 5. Events ----------
    // Event delegation: the day buttons are created later, so one listener on their container hears every click.
    dayList.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-day]');
        if (!button || button.dataset.day === selectedDay) return;

        if (dirty && !confirm('Discard the unsaved changes to ' + selectedDay + '?')) return;

        selectedDay = button.dataset.day;
        renderDay();
    });

    typeSelect.addEventListener('change', () => {
        dirty = true;
        updateExerciseVisibility();
        // Moving a day away from Rest: give the admin an empty row to start typing in.
        if (typeSelect.value !== 'Rest' && exerciseBody.children.length === 0) addExerciseRow();
    });

    addBtn.addEventListener('click', () => {
        const nameInput = addExerciseRow();
        nameInput.focus();
        dirty = true;
    });

    exerciseBody.addEventListener('input', () => { dirty = true; });

    exerciseBody.addEventListener('click', (event) => {
        const removeBtn = event.target.closest('.ex-remove');
        if (!removeBtn) return;
        removeBtn.closest('tr').remove();
        dirty = true;
    });

    saveBtn.addEventListener('click', async () => {
        const title = typeSelect.value;
        const exercises = title === 'Rest' ? [] : collectExercises();

        saveBtn.disabled = true;                    // stops a double click from sending two requests
        showMessage('Saving...', '');

        try {
            const data = await api('/api/admin/routines/' + selectedDay, {
                method: 'PUT',
                body: { title, exercises }
            });

            const index = plan.findIndex((d) => d.day === selectedDay);
            plan[index] = data.routine;             // keep our copy in step with the server
            renderDay();                            // redraw from what was really saved
            showMessage(data.message, 'ok');
        } catch (error) {
            showMessage(error.message, 'error');
        } finally {
            saveBtn.disabled = false;
        }
    });

    // ---------- 6. Start ----------
    async function loadPlan() {
        try {
            const data = await api('/api/admin/routines');
            plan = data.days;
            renderDay();
        } catch (error) {
            showMessage(error.message, 'error');
        }
    }

    loadPlan();
})();