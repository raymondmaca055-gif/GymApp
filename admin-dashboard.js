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
// The two boxes that scroll (see scroll-lists.css): the expiring list itself, and the box around the table.
const attendanceScrollEl = attendanceBodyEl ? attendanceBodyEl.closest('.scroll-area') : null;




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
    const keepTop = expiringListEl.scrollTop;         // where the admin has scrolled to
    expiringListEl.replaceChildren();                 // remove the old rows first

    if (list.length === 0) {
        const li = document.createElement('li');
        li.textContent = 'No memberships expiring in the next 7 days.';
        expiringListEl.append(li);
        return;
    }

    for (const member of list) {
        const li = document.createElement('li');
        li.textContent = member.name + ' · ' + formatDate(member.expiry);
        expiringListEl.append(li);
    }
    expiringListEl.scrollTop = keepTop;               // the list refreshes every 10 s: go back to where they were
}

// 4. Build the "Today's attendance" rows.
function renderAttendance(rows) {
    const keepTop = attendanceScrollEl ? attendanceScrollEl.scrollTop : 0;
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
    if (attendanceScrollEl) attendanceScrollEl.scrollTop = keepTop;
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
setInterval(loadDashboard, 10000);    // then again every 10 seconds, so the numbers stay fresh