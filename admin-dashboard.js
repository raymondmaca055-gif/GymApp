// admin-dashboard.js: fills the admin dashboard with real data from the server.
// Needs auth.js loaded first (it provides api()).

// 1. Find the page elements ONCE, by the ids in admindashboard.html.
//    (Names are different from script.js on purpose: all scripts share one global space,
//     so declaring the same const name twice would crash the page.)
const insideNowEl     = document.getElementById('insideNowNubers');
const visitsTodayEl   = document.getElementById('visitsTodayNumbers');
const expiringCountEl = document.getElementById('expiringMemberNumbers');
const expiringListEl  = document.getElementById('expiringList');
const attendanceBodyEl = document.getElementById('members-attendance');




// 2. The server sends exact moments (UTC). The browser shows them in Philippine time.
function formatTime(iso) {
    return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
}
function formatDate(iso) {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
}

// 3. Build the "Expiring soon" rows.
//    textContent (not innerHTML) so a name containing HTML can never run as code.
function renderExpiring(list) {
    expiringListEl.replaceChildren();                 // remove the old rows first

    if (list.length === 0) {
        const li = document.createElement('li');
        li.textContent = 'No memberships expiring in the next 7 days.';
        expiringListEl.append(li);
        return;
    }

    for (const member of list) {
        const li = document.createElement('li');
        li.textContent = member.name + ' · ' + formatDate(member.expiry) + ' ';

        const renewBtn = document.createElement('button');
        renewBtn.type = 'button';
        renewBtn.className = 'btn-renew';
        renewBtn.textContent = 'Renew';
        renewBtn.dataset.id = member.id;              // the Renew feature will read this id later

        li.append(renewBtn);
        expiringListEl.append(li);
    }
}

// 4. Build the "Today's attendance" rows.
function renderAttendance(rows) {
    attendanceBodyEl.replaceChildren();

    if (rows.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 3;
        td.textContent = 'No visits yet today.';
        tr.append(td);
        attendanceBodyEl.append(tr);
        return;
    }

    for (const visit of rows) {
        const tr = document.createElement('tr');
        const cells = [
            visit.name,
            formatTime(visit.timeIn),
            visit.timeOut ? formatTime(visit.timeOut) : 'still inside'   // no timeOut = still in the gym
        ];
        for (const text of cells) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.append(td);
        }
        attendanceBodyEl.append(tr);
    }
}

// 5. Ask the server for everything in ONE request, then fill the page.
async function loadDashboard() {
    try {
        const data = await api('/api/admin/dashboard');

        insideNowEl.textContent     = data.insideNow;
        visitsTodayEl.textContent   = data.visitsToday;
        expiringCountEl.textContent = data.expiringCount;

        renderExpiring(data.expiringSoon);
        renderAttendance(data.todaysAttendance);
    } catch (error) {
        console.error('Dashboard error:', error);
    }
}

loadDashboard();                      // once when the page opens
setInterval(loadDashboard, 30000);    // then again every 30 seconds, so the numbers stay fresh


// 6. Live member search: the box at the top of the page.
//    No button and no Enter key needed: 300 ms after the admin stops typing, the matching members
//    appear under the box. Clicking one opens the Members page already filtered to that member.
//    Wrapped in (() => { ... })() so the names below stay private (same reason as in admin-members.js).
(() => {
    const searchInputEl   = document.getElementById('search-member');
    const searchResultsEl = document.getElementById('search-results');
    if (!searchInputEl || !searchResultsEl) {
        console.error('admin-dashboard.js: the search box needs id="search-member" and a <ul id="search-results"> in admindashboard.html');
        return;
    }

    const MAX_SHOWN = 6;
    const STATUS_LABELS = { active: 'Active', grace: 'Grace period', expired: 'Expired', deactivated: 'Deactivated' };

    let searchTimer;
    let latestSearch = 0;   // every search gets a number; a slow OLD answer is ignored once a newer search exists

    function hideResults() {
        latestSearch++;                       // also cancels a search that is still waiting for the server
        searchResultsEl.hidden = true;
        searchResultsEl.replaceChildren();
    }

    function showMessage(text) {
        const li = document.createElement('li');
        li.className = 'search-empty';
        li.textContent = text;
        searchResultsEl.replaceChildren(li);
        searchResultsEl.hidden = false;
    }

    function showResults(members, text) {
        if (members.length === 0) return showMessage('No members found.');

        const items = members.slice(0, MAX_SHOWN).map((m) => {
            const name = document.createElement('strong');
            name.textContent = m.name;                                   // textContent, never innerHTML
            const detail = document.createElement('small');
            detail.textContent = m.email + ' · ' + (STATUS_LABELS[m.status] || m.status);

            const link = document.createElement('a');
            link.href = 'admin_member.html?search=' + encodeURIComponent(m.email);   // an email is unique
            link.append(name, detail);

            const li = document.createElement('li');
            li.append(link);
            return li;
        });

        if (members.length > MAX_SHOWN) {
            const more = document.createElement('a');
            more.href = 'admin_member.html?search=' + encodeURIComponent(text);
            more.textContent = 'See all ' + members.length + ' results';
            const li = document.createElement('li');
            li.append(more);
            items.push(li);
        }

        searchResultsEl.replaceChildren(...items);
        searchResultsEl.hidden = false;
    }

    async function runSearch() {
        const text = searchInputEl.value.trim();
        if (!text) return hideResults();

        const mine = ++latestSearch;
        try {
            const data = await api('/api/admin/members?' + new URLSearchParams({ search: text }));
            if (mine !== latestSearch) return;                           // a newer search started meanwhile
            showResults(data.members, text);
        } catch (error) {
            if (mine !== latestSearch) return;
            showMessage(error.message);
        }
    }

    searchInputEl.addEventListener('input', () => {
        clearTimeout(searchTimer);
        if (!searchInputEl.value.trim()) return hideResults();           // emptied the box: close the list
        searchTimer = setTimeout(runSearch, 300);                        // wait until the admin stops typing
    });
    searchInputEl.addEventListener('focus', () => { if (searchInputEl.value.trim()) runSearch(); });
    searchInputEl.addEventListener('keydown', (event) => { if (event.key === 'Escape') hideResults(); });
    document.addEventListener('click', (event) => {                      // clicking anywhere else closes the list
        if (!event.target.closest('.search-bar')) hideResults();
    });
})();