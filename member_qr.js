(function () {

  // 0. Members only. requireRole returns false (and starts the redirect) for anyone else.
  if (!requireRole('member')) return;

  // 1. Elements. The ids come from users-qrcode.html.
  const imgEl = document.getElementById('qr-code-img');
  const cardEl = document.querySelector('.qr-card');
  const nameEl = document.getElementById('qr-member-name');
  const statusEl = document.getElementById('qr-membership-status');
  const expiryEl = document.getElementById('qr-membership-expiry');
  const todayEl = document.getElementById('qr-today-status');
  const countdownEl = document.getElementById('qr-countdown');   // optional
  const messageEl = document.getElementById('qr-message');       // optional

  if (!imgEl) {
    console.error('users-qrcode.js: the page has no element with id="qr-code-img"');
    return;
  }

  // Writes text into an element, and quietly skips an element that is not on the page
  function setText(el, text) {
    if (el) el.textContent = text;
  }

  const REFRESH_WHEN_SECONDS_LEFT = 60;    // ask for a new code when this many seconds of life are left
  const RETRY_AFTER_ERROR_MS = 10 * 1000;  // after a failed request, try again in 10 seconds
  const TODAY_REFRESH_MS = 15 * 1000;      // how often "Today" is refreshed

  let expiresAt = 0;       // time (ms) when the code on screen stops working
  let refreshAt = 0;       // time (ms) when we ask for the next code
  let todayRefreshAt = 0;  // time (ms) when "Today" is refreshed next
  let loading = false;     // a QR request is running (so two never overlap)
  let loadingToday = false;

  // 2. Formatting helpers
  const timeFormat = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
  // Dates arrive as YYYY-MM-DD text: read and format them as UTC so the day can never shift
  const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  function formatSeconds(total) {            // 75 -> "1:15"
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }
  function formatDate(ymd) {                 // "2027-12-01" -> "Dec 1, 2027"
    return ymd ? dateFormat.format(new Date(ymd + 'T00:00:00Z')) : '';
  }

  // 3. Membership banner
  function showMembership(me) {
    if (me.status === 'grace') {
      const left = me.graceDaysLeft;
      setText(statusEl, 'Membership expired');
      setText(expiryEl, left > 0 ? `${left} day(s) left to renew` : 'Last day to renew');
    } else {
      setText(statusEl, 'Membership active');
      setText(expiryEl, me.membershipExpiry ? 'Expires ' + formatDate(me.membershipExpiry) : '');
    }
  }

  // Used when a request fails: did the membership lapse while the page was open?
  async function isDeactivated() {
    try {
      const me = await apiFetch('/api/me');
      return me.status === 'deactivated';
    } catch (err) {
      return false;
    }
  }

  // 4. Ask the server for a QR
  async function loadQr() {
    if (loading) return;
    loading = true;
    try {
      const data = await apiFetch('/api/member/qr');
      const now = Date.now();
      const lifeSeconds = Number(data.expiresIn) || 120;

      imgEl.src = data.qrImage;
      imgEl.hidden = false;
      if (cardEl) cardEl.classList.remove('qr-expired');
      setText(messageEl, '');

      expiresAt = now + lifeSeconds * 1000;
      // refresh when 60 s are left, but never sooner than 5 s from now (protects against a bad expiresIn)
      refreshAt = Math.max(now + 5000, expiresAt - REFRESH_WHEN_SECONDS_LEFT * 1000);
      setText(countdownEl, 'New code in ' + formatSeconds(Math.ceil((refreshAt - now) / 1000)));
    } catch (err) {
      refreshAt = Date.now() + RETRY_AFTER_ERROR_MS;
      if (await isDeactivated()) {           // features are locked: go to the profile page
        window.location.href = 'users-profile.html';
        return;
      }
      setText(messageEl, err.message);       // the old code (if still valid) stays on screen
      console.warn('QR request failed:', err.message);
    } finally {
      loading = false;
    }
  }

  // 5. Today's check-in status. It reads the same route as the Attendance page.
  async function loadToday() {
    if (loadingToday) return;
    loadingToday = true;
    todayRefreshAt = Date.now() + TODAY_REFRESH_MS;
    try {
      const data = await apiFetch('/api/me/attendance');
      const visit = data.todayVisit;
      if (!visit) {
        setText(todayEl, 'Not timed in yet');
      } else if (visit.timeOut) {
        setText(todayEl, 'Timed out ' + timeFormat.format(new Date(visit.timeOut)));
      } else {
        setText(todayEl, 'Timed in ' + timeFormat.format(new Date(visit.timeIn)));
      }
    } catch (err) {
      // leave the old text. A problem here must never break the QR itself.
    } finally {
      loadingToday = false;
    }
  }

  // 6. Runs once a second
  function tick() {
    const now = Date.now();

    if (expiresAt && now >= expiresAt && cardEl) cardEl.classList.add('qr-expired');   // the code on screen no longer works

    if (!document.hidden && now >= todayRefreshAt) loadToday();

    if (now >= refreshAt) {
      setText(countdownEl, (expiresAt && now >= expiresAt) ? 'Code expired. Getting a new one...' : 'Refreshing...');
      loadQr();                              // does nothing if a request is already running
      return;
    }
    setText(countdownEl, 'New code in ' + formatSeconds(Math.ceil((refreshAt - now) / 1000)));
  }

  // The phone was asleep or the tab was hidden: check right away when the person comes back.
  // (These two listeners are set up ONCE, here, not inside tick().)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      todayRefreshAt = 0;                    // refresh "Today" at once as well
      tick();
    }
  });
  // Same for a page restored from the browser's back/forward cache
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      todayRefreshAt = 0;
      tick();
    }
  });

  // 7. Start
  async function init() {
    try {
      const me = await apiFetch('/api/me');
      if (me.status === 'deactivated') {     // no QR for a deactivated member
        window.location.href = 'users-profile.html';
        return;
      }
      setText(nameEl, me.name);
      showMembership(me);
    } catch (err) {
      setText(countdownEl, '');
      setText(messageEl, err.message);
      return;
    }

    await loadQr();
    await loadToday();
    setInterval(tick, 1000);
  }

  init();

})();
