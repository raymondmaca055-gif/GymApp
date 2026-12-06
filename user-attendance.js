(function (){

    if (!requireRole('member')) return;
    const prevBtn = document.getElementById('prev-month');
    const nextBtn = document.getElementById('next-month');
    const monthLabelEl = document.getElementById('month-label');
    const monthCountEl = document.getElementById('month-count');
    const lastVisitEl = document.getElementById('last-visit');
    const heatmapEl = document.getElementById('heatmap');
    const listEl = document.getElementById('visit-list');
    const emptyEl = document.getElementById('empty-visits');
    const messageEl = document.getElementById('message');

    let currentMonth = '';
    let todayText ='';
    let requestId = 0;

    const timeFormat = new Intl.DateTimeFormat('en-PH', {hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila'});

    const dayFormat = new Intl.DateTimeFormat('en-PH', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'});

    const monthFormat = new Intl.DateTimeFormat('en-PH', {month: 'long', year: 'numeric', timeZone: 'UTC'});

    function formatTime(iso){
        return iso ? timeFormat.format(new Date(iso)) : '';

    }
    function formatDay(ymd){
        return dayFormat.format(new Date(ymd +  'T00:00:00Z'));
    }

    function shiftMonth(ym, delta){
        const [y,m] = ym.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0,7);

    }
    //Text ng time of one visit
    function visitText(v){
        const timeIn = formatTime(v.timeIn);
        if(!v.timeOut){
           return v.date === todayText ? `${timeIn} · still inside` : `${timeIn} · not closed`;
        }
        return `${timeIn} - ${formatTime(v.timeOut)}` + (v.autoClosed ? ' · auto' : '');
    }

      function render(data){
        todayText = data.today;
        currentMonth = data.month;

        monthLabelEl.textContent = monthFormat.format(new Date(currentMonth + '-01T00:00:00Z'));
        nextBtn.disabled = currentMonth >= todayText.slice(0, 7);   // no months in the future

        monthCountEl.textContent = data.visits.length + (data.visits.length === 1 ? ' visit' : ' visits');
        lastVisitEl.textContent = data.lastVisit 
        ? `${formatDay(data.lastVisit.date)}, ${formatTime(data.lastVisit.timeIn)}`
        : 'No visits yet';

        //HEAT MAP CALENDAR PARA SA TEXT SUMMARY 
      
        if (typeof renderHeatmap === 'function') {
            const total = renderHeatmap(heatmapEl, data.today, data.heatmap, 12);
            heatmapEl.setAttribute('aria-label', `${total} visit${total === 1 ? '' : 's'} in the last 12 weeks`);
        }

        //LIST NG MGA VISITS
        listEl.replaceChildren();
        emptyEl.hidden = data.visits.length > 0;

        for (const v of data.visits) {
            const li = document.createElement('li');
            li.className = 'visit-row';

            const dateSpan = document.createElement('span');
            dateSpan.className = 'visit-date';
            dateSpan.textContent = formatDay(v.date);

            const timeSpan = document.createElement('span');
            timeSpan.className = 'visit-time';
            timeSpan.textContent = visitText(v);

            li.append(dateSpan, timeSpan);
            listEl.appendChild(li);
        }
    }

    //CALL YUNG SERVER PARA SA MONTHS
    async function load(month) {
        const mine = ++requestId;
        messageEl.textContent ='';
        try{
            const data = await apiFetch('/api/me/attendance' + (month ? '?month=' + month : ''));
            if(mine !== requestId) return;
            render(data);
        }catch(err){
            if(mine !== requestId) return;
            messageEl.textContent = err.message;
        }
        
    }

    // MONTHS BUTTON PANG MOVE
    prevBtn.addEventListener('click', () =>{if (currentMonth)load(shiftMonth(currentMonth, -1)); });
    nextBtn.addEventListener('click', () =>{if (currentMonth)load(shiftMonth(currentMonth, 1)); });

    //FOR LOGIC SA DEACTIVATED NA ACCOUTNS FEATURES ARE LOCKED
    async function init() {
        try{
            const me = await apiFetch('/api/me');
            if (me.status === 'deactivated'){
                window.location.href = 'users-profile.html';
                return;
            }
            await load();

        }catch(err){
            messageEl.textContent = err.message;
        }
    }
    init();

})();