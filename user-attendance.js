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

  // Settings that keep the number of server requests low
  const REFRESH_MS = 30 * 1000;            // the CURRENT month is re-checked this often (only while the tab is visible)
  const PAST_MONTH_TTL_MS = 5 * 60 * 1000; // an old month is remembered this long before it is asked for again
  const DEBOUNCE_MS = 300;                 // wait this long after the LAST click / date change before asking the server

  let currentMonth = '';   // "YYYY-MM", the month that is on screen right now
  let targetMonth = '';    // the month the member is moving to (changes at once on every click)
  let todayText = '';      // "YYYY-MM-DD", the SERVER's date
  let selectedDate = '';   // "YYYY-MM-DD" picked in the calendar ('' = show the whole month)
  let requestId = 0;       // counts requests, so a slow old answer can never overwrite a newer one
  let controller = null;   // lets us CANCEL a request that is no longer needed
  let loadTimer = null;    // the waiting timer for debouncing
  let listEl = null;       // the <ul> that holds the visit rows
  let sampleRowsCleared = false;
  let showedData = false;

  // Months already loaded: "2026-11" -> { data, at }. Going back to a month costs no request.
  const cache = new Map();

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

  // 3. The visit list. It uses the class names that users.css already styles.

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

  function renderList(visits, emptyText) {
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
      list.appendChild(makeRow(emptyText));
      return;
    }
    for (const v of visits) {
      list.appendChild(makeRow(formatDay(v.date), visitText(v)));
    }
  }

  // "Show whole month" link that appears while a single day is selected
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.textContent = 'Show all visits this month';
  clearBtn.hidden = true;
  Object.assign(clearBtn.style, {
    background: 'transparent',
    border: 'none',
    padding: '0 0 8px',
    color: 'var(--yellow, #ffee33)',
    textDecoration: 'underline',
    fontSize: '12px',
    cursor: 'pointer'
  });
  const logBox = document.querySelector('.attendace-log-contain');
  if (logBox) logBox.prepend(clearBtn);

  // 4. Put an answer on the page (the data can come from the server OR from the memory above)
  function updateMonthUi(month) {
    if (month) setText(monthLabelEl, monthFormat.format(new Date(month + '-01T00:00:00Z')));
    if (nextBtn && todayText) nextBtn.disabled = month >= todayText.slice(0, 7);   // no looking into the future
  }

  function render(data) {
    // The member already clicked on to another month: this answer is out of date, skip it
    if (targetMonth && data.month !== targetMonth) return;

    todayText = data.today;
    currentMonth = data.month;
    targetMonth = data.month;

    updateMonthUi(currentMonth);

    if (dateInput) {
      dateInput.max = todayText;
      dateInput.value = selectedDate && selectedDate.startsWith(currentMonth) ? selectedDate : '';
    }
    clearBtn.hidden = !selectedDate;

    // The day filter runs here in the browser. The month is already loaded, so picking a day costs no request.
    const shownVisits = selectedDate
      ? data.visits.filter((v) => v.date === selectedDate)
      : data.visits;

    // The "This month" card always shows the whole month
    setText(monthCountEl, data.visits.length + (data.visits.length === 1 ? ' visit' : ' visits'));

    if (data.lastVisit) {
      const when = data.lastVisit.date === todayText ? 'Today' : formatDay(data.lastVisit.date);
      setText(lastVisitEl, `${when}, ${formatTime(data.lastVisit.timeIn)}`);
    } else {
      setText(lastVisitEl, 'No visits yet');
    }

    if (heatmapEl && typeof renderHeatmap === 'function') {
      const total = renderHeatmap(heatmapEl, data.today, data.heatmap, 12);
      heatmapEl.setAttribute('aria-label', `${total} visit${total === 1 ? '' : 's'} in the last 12 weeks`);
    }

    renderList(shownVisits, selectedDate ? 'No visits on this day.' : 'No visits this month.');
  }

  // 5. Getting a month: memory first, the server only when needed

  function todayMonth() {
    return todayText.slice(0, 7);
  }

  // How long a remembered month stays valid: the current month changes (new scans), old months almost never do
  function ttlFor(month) {
    return month === todayMonth() ? REFRESH_MS : PAST_MONTH_TTL_MS;
  }

  function freshFromCache(month) {
    const entry = cache.get(month);
    return entry && Date.now() - entry.at < ttlFor(month) ? entry.data : null;
  }

  // One real request to the server. Any request still running is cancelled first.
  async function fetchMonth(month) {
    if (controller) controller.abort();
    const mine = ++requestId;
    const myController = new AbortController();
    controller = myController;
    setText(messageEl, '');

    try {
      const data = await apiFetch(
        '/api/me/attendance' + (month ? '?month=' + month : ''),
        { signal: myController.signal }
      );
      if (mine !== requestId) return;          // a newer request was made meanwhile: ignore this answer
      cache.set(data.month, { data, at: Date.now() });
      render(data);
      showedData = true;
    } catch (err) {
      if (err.name === 'AbortError' || mine !== requestId) return;   // cancelled on purpose: not an error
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
    } finally {
      if (controller === myController) controller = null;
    }
  }

  // Show a month now: from memory if it is still fresh, otherwise ask the server.
  function showMonth(month, force) {
    clearTimeout(loadTimer);
    if (!force && month) {
      const cached = freshFromCache(month);
      if (cached) {
        if (controller) { controller.abort(); controller = null; }   // nothing to wait for any more
        render(cached);
        return;
      }
    }
    fetchMonth(month);
  }

  // Called after every click / date change. Many quick changes in a row end up as ONE request.
  function scheduleMonth(month) {
    clearTimeout(loadTimer);

    // Same month as the one on screen: no request at all, just redraw it (for example after choosing a day)
    if (month === currentMonth && cache.has(month)) {
      if (controller) { controller.abort(); controller = null; }
      render(cache.get(month).data);
      return;
    }

    // A month we remember is shown immediately, no waiting
    if (freshFromCache(month)) {
      showMonth(month);
      return;
    }

    loadTimer = setTimeout(() => showMonth(month), DEBOUNCE_MS);
  }

  // 6. Month buttons. Each click moves from where the member is HEADING (targetMonth), not from the slow screen.
  function resetDayFilter() {
    selectedDate = '';
    clearBtn.hidden = true;
    if (dateInput) dateInput.value = '';
  }

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      if (!targetMonth) return;               // taps before the first answer arrives are ignored
      resetDayFilter();
      targetMonth = shiftMonth(targetMonth, -1);
      updateMonthUi(targetMonth);
      scheduleMonth(targetMonth);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      if (!targetMonth || targetMonth >= todayMonth()) return;
      resetDayFilter();
      targetMonth = shiftMonth(targetMonth, 1);
      updateMonthUi(targetMonth);
      scheduleMonth(targetMonth);
    });
  }

  // 7. The calendar: choose a day to see only that day's visits
  if (dateInput) {
    // Open the calendar when the box is clicked anywhere, not only on its little icon.
    dateInput.addEventListener('click', () => {
      try { dateInput.showPicker(); } catch (e) { /* older browser: the calendar icon still works */ }
    });

    dateInput.addEventListener('change', () => {
      const picked = dateInput.value;

      if (!picked) {                          // the box was cleared: show the whole month again
        selectedDate = '';
        clearBtn.hidden = true;
        scheduleMonth(targetMonth || currentMonth);
        return;
      }

      // The date box fires "change" while a date is still being typed or spun (year 0002, a day in the future...).
      // Ignore anything that is not a real, past or present date.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(picked) || picked < '2000-01-01' || (todayText && picked > todayText)) return;

      selectedDate = picked;
      clearBtn.hidden = false;
      targetMonth = picked.slice(0, 7);
      updateMonthUi(targetMonth);
      scheduleMonth(targetMonth);             // same month = no request; another month = one request
    });
  }

  clearBtn.addEventListener('click', () => {
    resetDayFilter();
    scheduleMonth(targetMonth || currentMonth);
  });

  // 8. Keep the page fresh, but cheaply.
  //    - every 30 s, only for the CURRENT month and only while the tab is visible
  //    - when the member comes back to the tab, only if the remembered data is old
  function refresh(force) {
    if (document.hidden || !currentMonth || controller) return;   // hidden tab or a request already running
    if (currentMonth !== targetMonth) return;                     // the member is in the middle of changing month
    showMonth(currentMonth, force);
  }

  // 9. Start. A deactivated member has no features, so they go to the profile page instead.
  async function init() {
    try {
      const me = await apiFetch('/api/me');
      if (me.status === 'deactivated') {
        window.location.href = 'users-profile.html';
        return;
      }
      await fetchMonth();
      setInterval(() => {
        if (currentMonth === todayMonth()) refresh(true);         // old months do not change: no need to re-ask
      }, REFRESH_MS);
      document.addEventListener('visibilitychange', () => refresh(false));
    } catch (err) {
      setText(messageEl, err.message);
    }
  }

  init();

})();