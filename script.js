const loginForm = document.getElementById("login-form");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const messageEl = document.getElementById("message");


const sidebar = document.querySelector(".sidebar");
const togglers = document.querySelectorAll(".sidebar-toggler, .menu-toggler");

if (sidebar && togglers.length > 0) {
  togglers.forEach((btn) => {
    btn.addEventListener("click", () => {
      sidebar.classList.toggle("collapsed");
    });
  });
}

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const email = emailInput.value.trim();
        const password = passwordInput.value;                                                       

        try {
            const response = await fetch("http://localhost:3000/api/login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    email,
                    password
                })
            });

            const data = await response.json();

            if (data.success) {

                localStorage.setItem("token", data.token);
                localStorage.setItem("role", data.role);
                localStorage.setItem("name", data.name);

                messageEl.style.color = "green";
                messageEl.textContent =
                    "Login successful! Redirecting...";

                if (data.role === "admin") {
                    window.location.href = "/admindashboard.html";

                } else {
                    window.location.href = "/memberdashboard.html";
                }

            } else {
                messageEl.style.color = "red";
                messageEl.textContent =
                    data.message || "Invalid email or password.";
            }

        } catch (error) {
           console.error("FULL ERROR:", error);

            messageEl.style.color = "red";
            messageEl.textContent =
            "Server connection error: " + error.message;
        }
    });
}

// ROUTE: MEMBER SCANS PRINTED GYM QR (TIME IN / TIME OUT)
    const GYM_QR_TOKEN = process.env.GYM_QR_TOKEN || 'GYMWRATH_MAIN_ENTRANCE_QR'; // Default token for testing
    const COOLDOWN_MINUTES = 5; // Minimum time between scans to prevent accidental double scans
 
    app.post('/api/attendance/scan', authRequired, async (req, res) => {
        try {
            const { qrCode } = req.body;
            //1. Check if they scanned Official GYM QR
            if (qrCode !== GYM_QR_TOKEN) {
                return res.status(400).json({message: 'Invalid QR code.'});
            }
            const member = req.user;
            const today = todayManila();
            const now = new Date();
            const cooldownMs = COOLDOWN_MINUTES * 60 * 1000;
            //2. Check if the member has an active session today
            const activeSession = await Attendance.findOne({
                memberId: member._id,
                date: today,
                timeOut: null
            });
 
            if (activeSession) {
                // Prevent double scan within cooldown period
                const elapsed = now - new Date(activeSession.timeIn);
                if (elapsed < cooldownMs) {
                    const waitMins = Math.ceil((cooldownMs - elapsed) / 60000);
                    return res.status(429).json({
                        message: `Please wait ${waitMins} more minute(s) before scanning again.`
                    });
                }
                // Valid second scan to time out
                activeSession.timeOut = now;
                await activeSession.save();
                return res.json({
                    action: 'timeOut',
                    message: `Goodbye, ${member.name}! You have successfully timed out.`,
                    date: today,
                    timeout: activeSession.timeOut
                 });
            } else {
                // Prevent immediate re-entry Time In right after Time Out
                const lastSession = await Attendance.findOne({
                    memberId: member._id,
                    date: today,
                    timeOut: { $ne: null }
                }).sort({ timeIn: -1 });
 
                if (lastSession) {
                    const elapsedSinceOut = now - new Date(lastSession.timeOut);
                    if (elapsedSinceOut < cooldownMs){
                        const waitMins = Math.ceil((cooldownMs - elapsedSinceOut) / 60000);
                        return res.status(429).json({
                            message: `Please wait ${waitMins} more minute(s) before scanning again.`
                        });
                       
                    }
                    }
                 // Valid first scan -> TIME IN
                const newVisit = await Attendance.create({
                    memberId: member._id,
                    date: today,
                    timeIn: now,
                    timeOut: null
                });
                return res.status(201).json({
                    action: 'timeIn',
                    message: `Welcome, ${member.name}! You have successfully timed in.`,
                    date: today,
                    timein: newVisit.timeIn
                });
            }
 
    } catch (error) {
        console.error('Attendance scan error:', error);
        res.status(500).json({ message: 'Server error recording attendance.' });
    }
});
