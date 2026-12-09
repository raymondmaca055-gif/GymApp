(function () {
  if (!requireRole("member")) return;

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

  const changePasswordBtn = document.getElementById("change-password-btn");
  const changeEmailBtn = document.getElementById("change-email-btn");

  const PHOTO_SIZE = 256;          // px: the picture is cropped to a square and shrunk before it is sent
  let currentPhoto = "";           // the last saved photo, so a failed upload can go back to it

  // logout() comes from auth.js
  document.getElementById("logout-btn")?.addEventListener("click", () => logout());

  // ---------- helpers ----------
  function showMessage(text, isError) {
    if (!messageEl) return;
    messageEl.textContent = text;
    messageEl.style.color = isError ? "#ff6b6b" : "";
  }

  function setText(el, value) {
    if (el) el.textContent = value;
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

  // ---------- photo: crop to a square, shrink, send ----------
  function resizeToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        const canvas = document.createElement("canvas");
        canvas.width = PHOTO_SIZE;
        canvas.height = PHOTO_SIZE;
        canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("That file is not a valid image."));
      };
      img.src = url;
    });
  }

  photoBox?.addEventListener("click", () => photoInput?.click());
  photoBox?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      photoInput?.click();
    }
  });

  photoInput?.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";                       // lets the same file be chosen again later
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showMessage("Please choose an image file.", true);
      return;
    }

    try {
      showMessage("Saving photo...", false);
      const dataUrl = await resizeToDataUrl(file);
      showPhoto(dataUrl);                        // show it right away
      const data = await api("/api/me/photo", { method: "PUT", body: { photo: dataUrl } });
      currentPhoto = data.photoUrl;
      showMessage("Photo updated.", false);
    } catch (err) {
      showPhoto(currentPhoto);                   // go back to the last saved photo
      if (err.message === "Not logged in" || err.message === "Not allowed") return;
      showMessage(err.message || "Could not save the photo.", true);
    }
  });

  // ---------- change password / change email: small forms under the buttons ----------
  function makeField(labelText, type, autocomplete) {
    const label = document.createElement("label");
    label.className = "profile-form-field";
    const span = document.createElement("span");
    span.textContent = labelText;
    const input = document.createElement("input");
    input.type = type;
    input.autocomplete = autocomplete;
    input.required = true;
    label.append(span, input);
    return { label, input };
  }

  // Builds one form (hidden at first). onSubmit receives the inputs and returns a success message.
  function buildForm(fields, submitText, onSubmit) {
    const form = document.createElement("form");
    form.className = "profile-form";
    form.hidden = true;

    const inputs = fields.map((f) => makeField(f.label, f.type, f.autocomplete));
    inputs.forEach((f) => form.append(f.label));

    const buttons = document.createElement("div");
    buttons.className = "profile-form-buttons";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "btn-profile-action";
    save.textContent = submitText;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn-profile-action btn-profile-secondary";
    cancel.textContent = "Cancel";
    buttons.append(save, cancel);
    form.append(buttons);

    cancel.addEventListener("click", () => {
      form.reset();
      form.hidden = true;
      showMessage("", false);
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      save.disabled = true;                       // stops a double click from sending two requests
      try {
        const text = await onSubmit(inputs.map((f) => f.input.value));
        form.reset();
        form.hidden = true;
        showMessage(text, false);
      } catch (err) {
        if (err.message === "Not logged in" || err.message === "Not allowed") return;
        showMessage(err.message, true);
      } finally {
        save.disabled = false;
      }
    });

    return form;
  }

  const passwordForm = buildForm(
    [
      { label: "Current password", type: "password", autocomplete: "current-password" },
      { label: "New password (8 to 72 characters)", type: "password", autocomplete: "new-password" },
      { label: "Confirm new password", type: "password", autocomplete: "new-password" },
    ],
    "Save password",
    async ([current, next, confirm]) => {
      if (next.length < 8 || next.length > 72) throw new Error("The new password must be 8 to 72 characters.");
      if (next !== confirm) throw new Error("The new passwords do not match.");
      if (next === current) throw new Error("The new password must be different from the current one.");
      const data = await api("/api/me/password", {
        method: "PUT",
        body: { currentPassword: current, newPassword: next },
      });
      return data.message;
    }
  );

  const emailForm = buildForm(
    [
      { label: "New email", type: "email", autocomplete: "email" },
      { label: "Current password", type: "password", autocomplete: "current-password" },
    ],
    "Save email",
    async ([newEmail, current]) => {
      const data = await api("/api/me/email", {
        method: "PUT",
        body: { newEmail: newEmail.trim(), currentPassword: current },
      });
      setText(emailEl, data.email);
      return data.message;
    }
  );

  // the forms sit right under the two buttons; only one is open at a time
  changeEmailBtn?.insertAdjacentElement("afterend", emailForm);
  changeEmailBtn?.insertAdjacentElement("afterend", passwordForm);

  function openOnly(formToOpen) {
    [passwordForm, emailForm].forEach((f) => {
      if (f !== formToOpen) {
        f.reset();
        f.hidden = true;
      }
    });
    formToOpen.hidden = !formToOpen.hidden;
    showMessage("", false);
    if (!formToOpen.hidden) formToOpen.querySelector("input")?.focus();
  }

  changePasswordBtn?.addEventListener("click", () => openOnly(passwordForm));
  changeEmailBtn?.addEventListener("click", () => openOnly(emailForm));

  // ---------- load the profile ----------
  // api() already attaches the token and handles 401 (logout) and 403 (redirect),
  // so only the other errors reach the catch.
  async function loadProfile() {
    try {
      const me = await api("/api/me");

      setText(nameEl, me.name || "");
      setText(emailEl, me.email || "");

      setText(statusEl, statusLabel(me));
      setText(startedEl, formatProfileDate(me.membershipStart));
      setText(expiresEl, formatProfileDate(me.membershipExpiry));

      setText(birthdateEl, formatProfileDate(me.birthdate));
      setText(heightEl, me.heightCm ? `${me.heightCm} cm` : "—");

      currentPhoto = me.photoUrl || "";
      showPhoto(currentPhoto);
    } catch (err) {
      if (err.message === "Not logged in" || err.message === "Not allowed") return;
      console.error("Profile load error:", err);
      showMessage(err.message || "Could not load your profile.", true);
    }
  }

  loadProfile();
})();