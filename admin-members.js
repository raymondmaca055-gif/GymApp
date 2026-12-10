// admin-members.js: connects admin_member.html to the server.
// Load order in the HTML: script.js, auth.js, then this file.
//
// Everything is wrapped in (() => { ... })() so the names below stay private.
// script.js already declares emailInput, passwordInput, etc. at the top level, and two scripts
// declaring the same const name would crash the page. (Like local variables inside a C# method.)
(() => {
    const $ = (id) => document.getElementById(id);

    // ---------- 0. Make a missing id easy to find ----------
    const needed = [
        'add-member', 'members-attendance', 'note-table',             // search box, table body, note under the table
        'member', 'form-title', 'member-id', 'name', 'e-mail',        // the form
        'birthday', 'date-start', 'date-expiry',
        'temporary-password', 'form-message',
        'submit-member', 'cancel-edit'
    ];
    const missing = needed.filter((id) => !$(id));
    if (missing.length > 0) {
        console.error('admin-members.js: these ids are missing in admin_member.html ->', missing.join(', '));
        return;
    }

    // ---------- 1. Page elements ----------
    const searchInput    = $('add-member');
    const statusFilter   = $('status-filter');          // optional: the page still works without it
    const membersBody    = $('members-attendance');
    const listNote       = $('note-table');

    const memberForm     = $('member');
    const formTitle      = $('form-title');
    const memberIdInput  = $('member-id');               // empty = adding, filled = editing
    const nameInput      = $('name');
    const emailField     = $('e-mail');
    const birthdateInput = $('birthday');
    const startInput     = $('date-start');
    const expiryInput    = $('date-expiry');
    const passwordField  = $('temporary-password');
    const formMessage    = $('form-message');
    const submitBtn      = $('submit-member');
    const cancelBtn      = $('cancel-edit');

    let membersById = {};   // the last list we loaded, so Edit can fill the form without asking the server again
        // ---------- Sorting (click a column title; click again to flip the direction) ----------
        // ---------- Filter + sort (the dropdown and the column titles) ----------
    let lastList = [];          // the last list from the server (already narrowed by the search box)
    let sortKey = 'name';       // 'name' | 'expiry' | 'status'
    let sortDir = 1;            // 1 = ascending, -1 = descending

    const STATUS_ORDER = { active: 0, grace: 1, expired: 2, deactivated: 3 };

    // The 3 dropdown groups. Grace counts as Expired. Deactivated is ONLY accounts the admin switched off.
    function groupOf(m) {
        const shown = displayStatus(m);
        return shown === 'grace' ? 'expired' : shown;     // 'active' | 'expired' | 'deactivated'
    }

    // Dropdown filter first, then sort. The search box already filtered lastList on the server,
    // so search + dropdown + sort all work together.
    function visibleList() {
        const wanted = statusFilter ? statusFilter.value : '';
        const filtered = wanted ? lastList.filter((m) => groupOf(m) === wanted) : lastList;

        return [...filtered].sort((a, b) => {
            let result;
            if (sortKey === 'expiry') {
                result = (a.membershipExpiry || '').localeCompare(b.membershipExpiry || '');   // "YYYY-MM-DD" sorts correctly as text
            } else if (sortKey === 'status') {
                result = STATUS_ORDER[displayStatus(a)] - STATUS_ORDER[displayStatus(b)];
            } else {
                result = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
            }
            if (result === 0) result = a.name.localeCompare(b.name);       // tie: A to Z by name
            return result * sortDir;
        });
    }

    function updateSortArrows() {
        document.querySelectorAll('.sort-btn').forEach((btn) => {
            const arrow = btn.querySelector('.sort-arrow');
            arrow.textContent = btn.dataset.sort === sortKey ? (sortDir === 1 ? '▲' : '▼') : '';
        });
    }

    document.querySelectorAll('.sort-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (sortKey === btn.dataset.sort) {
                sortDir = -sortDir;                 // same column again: flip the direction
            } else {
                sortKey = btn.dataset.sort;         // new column: start ascending
                sortDir = 1;
            }
            updateSortArrows();
            renderMembers(visibleList());
        });
    });
    // ---------- 2. Small helpers ----------
    const todayManila = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

    // The server sends date-only values as text like "2026-12-01". We only change how they look.
    function formatDate(text) {
        if (!text) return '-';
        return new Date(text + 'T00:00:00Z').toLocaleDateString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
        });
    }

    // The server's "status" puts two different situations under 'deactivated':
    //   1. the admin turned the account off (isActive is false)
    //   2. the membership ran out AND the grace period is over
    // The member side relies on that, so the server stays as it is. On this page they must look different,
    // because only the first one is "Deactivated" (and the Activate button fixes it). A membership that ran
    // out is "Expired", and the fix for it is Renew.
    function displayStatus(m) {
        if (!m.isActive) return 'deactivated';
        if (m.status === 'deactivated') return 'expired';
        return m.status;                       // 'active' or 'grace'
    }

    function statusText(m) {
        const shown = displayStatus(m);
        if (shown === 'active') return 'Active';
        if (shown === 'grace') return 'Grace · ' + m.graceDaysLeft + (m.graceDaysLeft === 1 ? ' day left' : ' days left');
        if (shown === 'expired') return 'Expired';
        return 'Deactivated';
    }

    function showFormMessage(text, kind) {
        formMessage.textContent = text;
        formMessage.className = 'form-message ' + (kind || '');   // CSS can style .ok and .error
    }

    function makeCell(text) {
        const td = document.createElement('td');
        td.textContent = text;     // textContent, never innerHTML: a name can never run as code
        return td;
    }

    function makeButton(label, action, id) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.dataset.action = action;   // the click handler below reads these two
        button.dataset.id = id;
        return button;
    }

    // ---------- 3. Show the member list ----------
    function renderMembers(list) {
        membersBody.replaceChildren();
        membersById = {};

        if (list.length === 0) {
            const tr = document.createElement('tr');
            const td = makeCell('No members found.');
            td.colSpan = 4;
            tr.append(td);
            membersBody.append(tr);
            listNote.textContent = '0 members';
            return;
        }

        for (const m of list) {
            membersById[m.id] = m;
            const tr = document.createElement('tr');

            const nameCell = makeCell(m.name);
            nameCell.title = m.email;                         // hover to see the email
            tr.append(nameCell);

            tr.append(makeCell(formatDate(m.membershipExpiry)));

            const statusCell = document.createElement('td');
            const badge = document.createElement('span');
            badge.className = 'status status-' + displayStatus(m);    // status-active, status-grace, status-expired, status-deactivated
            badge.textContent = statusText(m);
            statusCell.append(badge);
            tr.append(statusCell);

            const actionsCell = document.createElement('td');
            actionsCell.append(makeButton('Edit', 'edit', m.id));
            // Renew is for any membership that is still on or has run out; a deactivated account is activated first.
            if (displayStatus(m) !== 'deactivated') actionsCell.append(makeButton('Renew', 'renew', m.id));
            actionsCell.append(makeButton(m.isActive ? 'Deactivate' : 'Activate', 'toggle', m.id));
            tr.append(actionsCell);

            membersBody.append(tr);
        }

        listNote.textContent = list.length + (list.length === 1 ? ' member' : ' members');
    }

    let latestRequest = 0;   // numbers each list request, so a slow OLD answer can never overwrite a newer one

        async function loadMembers() {
        const mine = ++latestRequest;
        try {
            const params = new URLSearchParams();
            if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
            // the status dropdown is NOT sent to the server: visibleList() applies it in the browser

            const data = await api('/api/admin/members?' + params.toString());
            if (mine !== latestRequest) return;          // a newer search started meanwhile: ignore this old answer
            lastList = data.members;
            renderMembers(visibleList());
        } catch (error) {
            if (mine !== latestRequest) return;
            listNote.textContent = error.message;
        }
    }

    // ---------- 4. Search and filter ----------
    // Debounce: wait until the admin stops typing for 300 ms, so we do not call the server on every key.
    let searchTimer;
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadMembers, 300);
    });
     if (statusFilter) statusFilter.addEventListener('change', () => renderMembers(visibleList()));
    // ---------- 5. One form, two modes ----------
    // memberIdInput empty -> "Add" (POST). Filled -> "Edit" (PUT).
    function setAddMode() {
        memberForm.reset();
        memberIdInput.value = '';
        formTitle.textContent = 'Add member';
        passwordField.required = true;
        passwordField.placeholder = 'Temporary password (8+ characters)';
        startInput.value = todayManila();
        submitBtn.textContent = 'Save Member';
        cancelBtn.hidden = true;
    }

    function setEditMode(m) {
        memberIdInput.value = m.id;
        formTitle.textContent = 'Edit member';
        nameInput.value = m.name;
        emailField.value = m.email;
        birthdateInput.value = m.birthdate;
        startInput.value = m.membershipStart;
        expiryInput.value = m.membershipExpiry;
        passwordField.value = '';
        passwordField.required = false;                       // blank = keep the current password
        passwordField.placeholder = 'Leave blank to keep the current password';
        submitBtn.textContent = 'Update Member';
        cancelBtn.hidden = false;
        showFormMessage('', '');
        nameInput.focus();
    }

    memberForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const id = memberIdInput.value;
        const body = {
            name: nameInput.value.trim(),
            email: emailField.value.trim(),
            birthdate: birthdateInput.value,
            membershipStart: startInput.value,
            membershipExpiry: expiryInput.value,
            password: passwordField.value
        };

        submitBtn.disabled = true;                            // stops a double click from sending two requests
        showFormMessage('Saving...', '');

        try {
            const data = id
                ? await api('/api/admin/members/' + id, { method: 'PUT', body })
                : await api('/api/admin/members', { method: 'POST', body });

            setAddMode();
            showFormMessage(data.message, 'ok');
            await loadMembers();
        } catch (error) {
            showFormMessage(error.message, 'error');
        } finally {
            submitBtn.disabled = false;
        }
    });

    cancelBtn.addEventListener('click', () => {
        setAddMode();
        showFormMessage('', '');
    });

    // ---------- 6. Edit / Renew / Deactivate buttons ----------
    // Event delegation: the rows are created later by renderMembers(), so we cannot attach a listener
    // to each button now. One listener on the table body hears every click and checks which button it was.
    membersBody.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;

        const member = membersById[button.dataset.id];
        if (!member) return;

        try {
            if (button.dataset.action === 'edit') {
                setEditMode(member);

            } else if (button.dataset.action === 'renew') {
                const answer = prompt('Renew ' + member.name + ' for how many months?', '1');
                if (answer === null) return;                  // pressed Cancel

                const data = await api('/api/admin/members/' + member.id + '/renew', {
                    method: 'POST',
                    body: { months: Number(answer) }
                });
                await loadMembers();
                listNote.textContent = data.message + ' New expiry: ' + formatDate(data.member.membershipExpiry);

            } else if (button.dataset.action === 'toggle') {
                const turnOn = !member.isActive;
                if (!confirm((turnOn ? 'Activate ' : 'Deactivate ') + member.name + '?')) return;

                const data = await api('/api/admin/members/' + member.id + '/active', {
                    method: 'PUT',
                    body: { isActive: turnOn }
                });
                await loadMembers();
                listNote.textContent = data.message + ' Now: ' + statusText(data.member);   // so the click always shows a result
            }
        } catch (error) {
            listNote.textContent = error.message;
        }
    });

    // ---------- 7. Start ----------
    // The dashboard's search results link here as admin_member.html?search=..., so show that search in the box first.
    const startSearch = new URLSearchParams(window.location.search).get('search');
    if (startSearch) searchInput.value = startSearch;
    updateSortArrows();

    setAddMode();
    loadMembers();
})();