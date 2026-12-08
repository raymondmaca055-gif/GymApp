
(function () {
  console.log("users-profile.js loaded");

  const photoBox = document.getElementById("profile-photo-box");
  const photoInput = document.getElementById("photoInput");
  const photoImg = document.getElementById("profile-photo");
  const photoPlaceholder = document.getElementById("profile-photo-placeholder");

  const nameEl = document.getElementById("profile-name");
  const emailEl = document.getElementById("profile-email");
  const statusEl = document.getElementById("membership-status");
  const startedEl = document.getElementById("membership-started");
  const expiresEl = document.getElementById("membership-expires");
  const birthdateEl = document.getElementById("profile-birthdate");
  const heightEl = document.getElementById("profile-height");
  const messageEl = document.getElementById("profile-message");

  // ---------- photo box ----------
  photoBox?.addEventListener("click", () => {
    photoInput?.click();
  });

  photoInput?.addEventListener("change", () => {
    const file = photoInput.files?.[0];
    if (!file || !photoImg) return;
    showPhoto(URL.createObjectURL(file));
  });

  // logout() comes from auth.js
  document.getElementById("logout-btn")?.addEventListener("click", () => logout());

  // ---------- helpers ----------
  function showMessage(text, isError) {
    if (!messageEl) return;
    messageEl.textContent = text;
    messageEl.style.color = isError ? "#ff6b6b" : "";
  }

  function showPhoto(url) {
    if (!photoImg) return;
    if (url) {
      photoImg.src = url;
      photoImg.style.display = "block";
      if (photoPlaceholder) photoPlaceholder.style.display = "none";
    } else {
      photoImg.removeAttribute("src");
      photoImg.style.display = "none";
      if (photoPlaceholder) photoPlaceholder.style.display = "";
    }
  }

  // "2026-12-08" -> "Dec 8, 2026" (split by hand so the timezone can never shift the day)
  function formatProfileDate(text) {
    if (!text) return "—";
    const [y, m, d] = text.split("-").map(Number);
    if (!y || !m || !d) return "—";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[m - 1]} ${d}, ${y}`;
  }

  function statusLabel(me) {
    if (me.status === "active") return "Active";
    if (me.status === "grace") {
      const left = me.graceDaysLeft;
      return left === null || left === undefined
        ? "Grace period"
        : `Grace period (${left} day${left === 1 ? "" : "s"} left)`;
    }
    if (me.status === "deactivated") return "Deactivated";
    return "—";
  }

  function setText(el, value) {
    if (el) el.textContent = value;
  }

  // ---------- load the profile ----------
  async function loadProfile() {
    if (!requireRole("member")) {
      console.warn("requireRole('member') failed: token or role missing in localStorage", {
        token: !!localStorage.getItem("token"),
        role: localStorage.getItem("role"),
      });
      return;
    }

    try {
      const me = await api("/api/me");
      console.log("/api/me returned:", me);

      setText(nameEl, me.name || "");
      setText(emailEl, me.email || "");

      setText(statusEl, statusLabel(me));
      setText(startedEl, formatProfileDate(me.membershipStart));
      setText(expiresEl, formatProfileDate(me.membershipExpiry));

      setText(birthdateEl, formatProfileDate(me.birthdate));
      setText(heightEl, me.heightCm ? `${me.heightCm} cm` : "—");

      showPhoto(me.photoUrl);
    } catch (err) {
      
      if (err.message === "Not logged in" || err.message === "Not allowed") return;
      console.error("Profile load error:", err);
      showMessage(err.message || "Could not load your profile.", true);
    }
  }

  loadProfile();
})();