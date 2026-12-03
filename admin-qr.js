(function () {
    requireRole('admin');

    const cameraSelect = document.getElementById('camera-select');
    const resultEl = document.getElementById('scan-result');

    const scanner = new Html5Qrcode('reader');
    let busy = false;   // stops the same QR being sent many times while it is in front of the camera

    function showResult(text, kind, warning) {
        resultEl.style.color = kind === 'ok' ? 'green' : 'red';
        resultEl.textContent = text + (warning ? '  ⚠ ' + warning : '');
    }

    async function onScan(decodedText) {
        if (busy) return;
        busy = true;
        try {
            const data = await apiFetch('/api/admin/attendance/scan', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ qrCode: decodedText })
            });
            showResult(data.message, 'ok', data.warning);
        } catch (err) {
            showResult(err.message, 'error');
        }
        setTimeout(() => { busy = false; }, 3000);   // ready for the next member
    }

    async function startCamera(cameraId) {
        if (scanner.isScanning) await scanner.stop();
        await scanner.start(
            cameraId,
            { fps: 10, qrbox: { width: 250, height: 250 } },
            onScan,
            () => {}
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