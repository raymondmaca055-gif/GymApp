async function loadMemberQr() {
    const img = document.getElementById('member-qr');
    const msg = document.getElementById('qr-message');
    try {
        const data = await apiFetch('/api/member/qr');
        img.src = data.qrImage;
        msg.textContent = '';
    } catch (err) {
        msg.textContent = err.message;
    }
}

loadMemberQr();
setInterval(loadMemberQr, 60 * 1000);   // new QR every minute
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadMemberQr();   // fresh QR the moment they reopen the app
});