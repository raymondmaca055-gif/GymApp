(function () {

  if (!requireRole('member')) return;

  // 1. Elements. Most are optional: a missing one is skipped instead of crashing the page.
  const prevBtn = document.getElementById('prev-month');
  const nextBtn = document.getElementById('next-month');
  const dateInput    = document.getElementById('attendance-date');
  const monthLabelEl = document.getElementById('month-label');
  const monthCountEl = document.getElementById('month-count');
  const lastVisitEl = document.getElementById('last-visit');
  const heatmapEl = document.getElementById('heatmap');
  const messageEl = document.getElementById('message');

  const REFRESH_MS = 30 * 1000;   // how often the page refreshes itself

  let currentMonth = '';   // "YYYY-MM", the month on screen
  let todayText = '';      // "YYYY-MM-DD", the SERVER's date
  let selectedDate = '';
  let requestId = 0;       // counts requests, so a slow old answer can never overwrite a newer one
  let listEl = null;       // the <ul> that holds the visit rows
  let sampleRowsCleared = false;

  function setText(el, text) {
    if (el) el.textContent = text;
  }

  // 2. Formatting helpers

  const timeFormat = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
  
  const dayFormat = new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const monthFormat = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  function formatTime(iso) {
    return iso ? timeFormat.format(new Date(iso)) : '';
  }
  function formatDay(ymd) {
    return dayFormat.format(new Date(ymd + 'T00:00:00Z'));
  }
  // "2026-11" moved by +1 or -1 months -> "2026-12" or "2026-10"
  function shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
  }

  // The time text of one visit
  function visitText(v) {
    const timeIn = formatTime(v.timeIn);
    if (!v.timeOut) {
     
      return v.date === todayText ? `${timeIn} - still inside` : `${timeIn} - not closed`;
    }
    return `${timeIn} - ${formatTime(v.timeOut)}` + (v.autoClosed ? ' auto' : '');
  }

  // 3. The visit list. It uses the class names that users.css already styles:
  
  function getList() {
    if (listEl) return listEl;
    listEl = document.getElementById('visit-list') || document.querySelector('.attendace-log-contain ul');
    if (!listEl) {                                   // the page has no list yet: make one
      const box = document.querySelector('.attendace-log-contain') || document.querySelector('main');
      if (!box) return null;
      listEl = document.createElement('ul');
      listEl.id = 'visit-list';
      box.prepend(listEl);
    }
    return listEl;
  }

  function makeRow(dateText, timeText) {
    const li = document.createElement('li');
    li.className = 'member-attendance';

    const dateSpan = document.createElement('span');
    dateSpan.className = 'attendance-date';
    dateSpan.textContent = dateText;
    li.appendChild(dateSpan);

    if (timeText) {
      const timeSpan = document.createElement('span');
      timeSpan.className = 'attendance-time';
      timeSpan.textContent = timeText;                // textContent (not innerHTML), so data can never run as code
      li.appendChild(timeSpan);
    }
    return li;
  }

  function renderList(visits) {
    const list = getList();
    if (!list) return;

    // The first time: remove the sample rows that were typed into the HTML (e.g. "Sat, Nov 28 6:02PM - 9:00PM")
    if (!sampleRowsCleared) {
      document.querySelectorAll('.member-attendance').forEach((row) => {
        if (!list.contains(row)) row.remove();
      });
      sampleRowsCleared = true;
    }

    list.replaceChildren();
    if (!visits.length) {
      list.appendChild(makeRow('No visits this month.'));
      return;
    }
    for (const v of visits) {
      list.appendChild(makeRow(formatDay(v.date), visitText(v)));
    }
  }

  // 4. Put the server's answer on the page
  function render(data) {
  todayText = data.today;
  currentMonth = data.month;

  setText(
    monthLabelEl,
    monthFormat.format(new Date(currentMonth + '-01T00:00:00Z'))
  );

  if (nextBtn) {
    nextBtn.disabled = currentMonth >= todayText.slice(0, 7);
  }

  if (dateInput) {
    dateInput.max = todayText;

    if (selectedDate && selectedDate.startsWith(currentMonth)) {
      dateInput.value = selectedDate;
    }
  }

  const filteredVisits = selectedDate
    ? data.visits.filter(v => v.date === selectedDate)
    : data.visits;

  setText(
    monthCountEl,
    filteredVisits.length +
      (filteredVisits.length === 1 ? ' visit' : ' visits')
  );

  if (data.lastVisit) {
    const when =
      data.lastVisit.date === todayText
        ? 'Today'
        : formatDay(data.lastVisit.date);

    setText(
      lastVisitEl,
      `${when}, ${formatTime(data.lastVisit.timeIn)}`
    );
  } else {
    setText(lastVisitEl, 'No visits yet');
  }

  if (heatmapEl && typeof renderHeatmap === 'function') {
    const total = renderHeatmap(
      heatmapEl,
      data.today,
      data.heatmap,
      12
    );

    heatmapEl.setAttribute(
      'aria-label',
      `${total} visit${total === 1 ? '' : 's'} in the last 12 weeks`
    );
  }

  renderList(filteredVisits);
}

  // 5. Ask the server for a month (no month = this month)
  let showedData = false;

  async function load(month) {
    const mine = ++requestId;
    setText(messageEl, '');
    try {
      const data = await apiFetch('/api/me/attendance' + (month ? '?month=' + month : ''));
      if (mine !== requestId) return;          // a newer request was made meanwhile: ignore this answer
      render(data);
      showedData = true;
    } catch (err) {
      if (mine !== requestId) return;
      if (messageEl) {
        messageEl.textContent = err.message;
      } else if (!showedData) {                // no message line on the page: show the problem in the list
        const list = getList();
        if (list) {
          list.replaceChildren();
          list.appendChild(makeRow(err.message));
        }
      }
      console.warn('Attendance request failed:', err.message);
    }
  }

  // 6. Month buttons (taps before the first answer arrives are ignored)
  if (prevBtn)
  prevBtn.addEventListener('click', () => {
    if (!currentMonth) return;

    selectedDate = '';

    if (dateInput) {
      dateInput.value = '';
    }

    load(shiftMonth(currentMonth, -1));
  });

  if (nextBtn)
  nextBtn.addEventListener('click', () => {
    if (!currentMonth) return;

    selectedDate = '';

    if (dateInput) {
      dateInput.value = '';
    }

    load(shiftMonth(currentMonth, 1));
  });
  
  function updateDateLabel() {
        const today = todayManila();
        dateLabel.textContent = (currentDate === today ? 'Today, ' : '') + formatDay(currentDate);
        nextBtn.disabled = currentDate >= today;      // we cannot look at the future
        if (dateInput) {
            dateInput.max = today;                    // the calendar greys out future days
            dateInput.value = currentDate;            // keep the picker in step with the arrows
        }
    }
  if (dateInput) {
        // Open the calendar when the box is clicked anywhere, not only on its little icon.
        dateInput.addEventListener('click', () => {
            try { dateInput.showPicker(); } catch (e) { /* older browser: the calendar icon still works */ }
        });

        dateInput.addEventListener('change', () => {
            const picked = dateInput.value;

                if (!picked) {
                selectedDate = '';
                load(currentMonth);
                return;
              }

                selectedDate = picked;

            const pickedMonth = picked.slice(0, 7);

            load(pickedMonth);
});
    }

  // 7. Keep the page fresh: every 30 seconds, and the moment the person comes back to the tab
  function refresh() {
    if (!document.hidden && currentMonth) load(currentMonth);
  }

  // 8. Start. A deactivated member has no features, so they go to the profile page instead.
  async function init() {
    try {
      const me = await apiFetch('/api/me');
      if (me.status === 'deactivated') {
        window.location.href = 'users-profile.html';
        return;
      }
      await load();
      setInterval(refresh, REFRESH_MS);
      document.addEventListener('visibilitychange', refresh);
    } catch (err) {
      setText(messageEl, err.message);
    }
  }

  init();

})();