const photoBox = document.getElementById("profile-photo-box");
const photoInput = document.getElementById("photoInput");
const photoImg = document.getElementById("profile-photo");

photoBox?.addEventListener("click", () => {
  photoInput?.click();
});

photoInput?.addEventListener("change", () => {
  const file = photoInput.files?.[0];
  if (!file || !photoImg) return;
  photoImg.src = URL.createObjectURL(file);
});

// logout() already comes from auth.js, so this line only connects the button to it
document.getElementById("logout-btn")?.addEventListener("click", logout);