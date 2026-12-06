  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // DITO ILALAGAY YUNG 7 DAYS NA GALING SA ADMIN ROUTINE PLAN YUNG Monday tapos exercises
  let plan = {};

  let currentDate = new Date();
  currentDate.setDate(1);                    // first day ng current month
  let selectedDay = new Date().getDate();    // today

  const monthYear = document.getElementById("current-month");
  const daysContainer = document.getElementById("calendar-months");
  const prevButton = document.getElementById("previous-button");
  const nextButton = document.getElementById("prev-button");
  const selectedDate = document.getElementById("selected-date");
  const selectedTitle = document.getElementById("selected-exercise");
  const exerciseList = document.getElementById("selected-exercise-today");

  // "Whole body" -> "Whole" para kasya sa calendar
  function shortTitle(title) {
    return title === "Whole body" ? "Whole" : title;
  }

  // "Push" -> "Push Day"
  function longTitle(title) {
    if (title === "Rest") return "Rest Day";
    if (title === "Whole body") return "Whole Body";
    return title + " Day";
  }

  function renderCalendar(date) {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const lastDay = new Date(year, month + 1, 0).getDate();

    if (selectedDay > lastDay) {
      selectedDay = 1;
    }

    if (monthYear) {
      monthYear.textContent = `${months[month]} ${year}`;
    }

    if (!daysContainer) return;
    daysContainer.innerHTML = "";

    for (let i = 0; i < firstDay; i++) {
      const emptySlot = document.createElement("div");
      emptySlot.className = "days empty";
      emptySlot.setAttribute("aria-hidden", "true");
      daysContainer.appendChild(emptySlot);
    }

    ///// Dates 1lastDay
    for (let i = 1; i <= lastDay; i++) {
      const weekday = new Date(year, month, i).getDay();
      const routine = plan[weekdays[weekday]];          // routine ng admin para sa weekday na to

      const dayBtn = document.createElement("button");
      dayBtn.type = "button";
      dayBtn.className = "days" + (i === selectedDay ? " active selected" : "");
      dayBtn.dataset.day = String(i);

      const num = document.createElement("span");
      num.textContent = i;
      const type = document.createElement("span");
      type.textContent = routine ? shortTitle(routine.title) : "";
      dayBtn.append(num, type);

      dayBtn.addEventListener("click", () => {
        selectedDay = i;
        renderCalendar(currentDate);
      });

      daysContainer.appendChild(dayBtn);
    }

    renderSelectedDay(date);
  }

  // eto yung sa baba ng calenday which is yung date, title, at exercises ng selected day
  function renderSelectedDay(date) {
    const picked = new Date(date.getFullYear(), date.getMonth(), selectedDay);
    const routine = plan[weekdays[picked.getDay()]];

    selectedDate.textContent = picked.toLocaleDateString("en-US", {
      weekday: "long", month: "short", day: "numeric"
    });
    exerciseList.replaceChildren();

    // WALA PANG NILAGAY SI ADMIN
    if (!routine) {
      selectedTitle.textContent = "No routine yet";
      const li = document.createElement("li");
      li.textContent = "Its your Rest Day.";
      exerciseList.appendChild(li);
      return;
    }

    selectedTitle.textContent = longTitle(routine.title);

    // REST DAY O WALANG EXERCISE
    if (routine.exercises.length === 0) {
      const li = document.createElement("li");
      li.textContent = routine.title === "Rest" ? "Rest day. Recover well!" : "No exercises planned for this day.";
      exerciseList.appendChild(li);
      return;
    }

    // ISANG ROW KADA EXERCISE: name, sets, reps
    for (const ex of routine.exercises) {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.className = "exercise-item-name";
      name.textContent = ex.name;
      const sets = document.createElement("span");
      sets.className = "exercise-item-sets";
      sets.textContent = ex.sets + " sets";
      const reps = document.createElement("span");
      reps.className = "exercise-item-reps";
      reps.textContent = ex.reps + " reps";
      li.append(name, sets, reps);
      exerciseList.appendChild(li);
    }
  }

  prevButton?.addEventListener("click", () => {
    currentDate.setMonth(currentDate.getMonth() - 1);
    renderCalendar(currentDate);
  });

  nextButton?.addEventListener("click", () => {
    currentDate.setMonth(currentDate.getMonth() + 1);
    renderCalendar(currentDate);
  });

  // KUNIN YUNG ROUTINE NI ADMIN SA SERVER BAGO I-RENDER
  async function loadPlan() {
    if (!requireRole("member")) return;     // PAG DI MEMBER BALIK SA LOGIN
    try {
      const me = await apiFetch("/api/me");
      if (me.status === "deactivated") {    // LOCKED YUNG FEATURES PAG DEACTIVATED
        window.location.href = "users-profile.html";
        return;
      }
      const data = await apiFetch("/api/member/routine");
      for (const d of data.days) plan[d.day] = d;
    } catch (err) {
      selectedTitle.textContent = "Unavailable";
      exerciseList.replaceChildren();
      const li = document.createElement("li");
      li.textContent = err.message;
      exerciseList.appendChild(li);
      return;
    }
    renderCalendar(currentDate);
  }

  renderCalendar(currentDate);   // lalabas muna yung calendar, tapos mapupunan ng routine pag dumating na galing server
  loadPlan();