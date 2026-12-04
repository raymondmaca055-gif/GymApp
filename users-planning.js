const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// Weekday
const dayTypes = {
  0: "Rest",
  1: "Push",
  2: "Pull",
  3: "Legs",
  4: "Rest",
  5: "Whole",
  6: "Push"
};

let currentDate = new Date(2026, 10, 1); // November 2026
let selectedDay = 28;

const monthYear = document.getElementById("current-month");
const daysContainer = document.getElementById("calendar-months");
const prevButton = document.getElementById("previous-button");
const nextButton = document.getElementById("prev-button");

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
    const dayBtn = document.createElement("button");
    dayBtn.type = "button";
    dayBtn.className = "days" + (i === selectedDay ? " active selected" : "");
    dayBtn.dataset.day = String(i);
    dayBtn.innerHTML = `<span>${i}</span><span>${dayTypes[weekday] || ""}</span>`;

    dayBtn.addEventListener("click", () => {
      selectedDay = i;
      renderCalendar(currentDate);
    });

    daysContainer.appendChild(dayBtn);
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

renderCalendar(currentDate);