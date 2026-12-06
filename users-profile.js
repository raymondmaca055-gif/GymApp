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