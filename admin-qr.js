(function () {
    requireRole('admin');

    const cameraSelect = document.getElementById('camera-select');
    const resultEl = document.getElementById('scan-result');

    const scanner = new Html5Qrcode('reader');

    // --- Protection against rapid scanning -----------------------------------
    // 1) Only ONE scan is processed at a time (busy), plus a short pause afterwards
    //    so the admin can read the result.
    // 2) A QR that was already handled is ignored for as long as it can live (2 minutes,
    //    same as QR_LIFETIME_SECONDS on the server). So a member holding their phone in
    //    front of the camera is processed once, and the result stays on screen.
    const PAUSE_AFTER_SCAN_MS = 2000;
    const SAME_CODE_BLOCK_MS = 120 * 1000;

    let busy = false;
    const handled = new Map();   // QR text -> time until it is ignored

    function alreadyHandled(code) {
        const now = Date.now();
        for (const [saved, until] of handled) {
            if (until <= now) handled.delete(saved);   // forget old codes
        }
        return handled.has(code);
    }

    function showResult(text, kind, warning) {
        resultEl.style.color = kind === 'ok' ? 'green' : kind === 'error' ? 'red' : 'gray';
        resultEl.textContent = text + (warning ? '  ⚠ ' + warning : '');
    }

    async function onScan(decodedText) {
        if (busy || alreadyHandled(decodedText)) return;
        busy = true;
        showResult('Checking...', 'info');

        let remember = true;
        try {
            const data = await apiFetch('/api/admin/attendance/scan', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ qrCode: decodedText })
            });
            showResult(data.message, 'ok', data.warning);
        } catch (err) {
            showResult(err.message, 'error');
            // A network failure never reached the server, so allow the same QR to be tried again.
            if (err.name === 'TypeError') remember = false;
        }

        if (remember) handled.set(decodedText, Date.now() + SAME_CODE_BLOCK_MS);
        setTimeout(() => { busy = false; }, PAUSE_AFTER_SCAN_MS);   // ready for the next member
    }

    async function startCamera(cameraId) {
        if (scanner.isScanning) await scanner.stop();
        await scanner.start(
            cameraId,
            { fps: 10, qrbox: { width: 250, height: 250 } },
            onScan,
            () => {}   // called on every frame with no QR; ignore
        );
    }

    async function init() {
        try {
            const cameras = await Html5Qrcode.getCameras();
            if (!cameras.length) throw new Error('No camera found.');

            cameras.forEach((cam, i) => {
                const opt = document.createElement('option');
                opt.value = cam.id;
                opt.textContent = cam.label || `Camera ${i + 1}`;
                cameraSelect.appendChild(opt);
            });
            cameraSelect.addEventListener('change', () => startCamera(cameraSelect.value));

            await startCamera(cameras[0].id);
        } catch (err) {
            showResult('Cannot open the camera: ' + (err.message || err), 'error');
        }
    }

    init();
})();