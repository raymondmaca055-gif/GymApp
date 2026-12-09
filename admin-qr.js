(function () {
    if (!requireRole('admin')) return;   // PAG DI ADMIN SIBAK KANA YA

    const resultEl = document.getElementById('scan-result');

    function showResult(text, kind, warning) {
        resultEl.style.color = kind === 'ok' ? 'green' : kind === 'error' ? 'red' : 'gray';
        resultEl.textContent = text + (warning ? '  ⚠ ' + warning : '');
    }

    // --- Checks that say WHY the camera cannot start ---------------------------
    if (typeof Html5Qrcode === 'undefined') {
        showResult('The scanner library did not load. It comes from unpkg.com, so this page needs an internet connection.', 'error');
        return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices) {
        showResult('The browser blocks the camera on this address. Open the site as http://localhost:3000 on this laptop (or use https://).', 'error');
        return;
    }

    const scanner = new Html5Qrcode('reader', {
        // only look for QR codes: faster, fewer false reads
        formatsToSupport: typeof Html5QrcodeSupportedFormats !== 'undefined' ? [Html5QrcodeSupportedFormats.QR_CODE] : undefined,
        // use the browser's own reader when it has one (more tolerant of blurry, dense codes)
        experimentalFeatures: { useBarCodeDetectorIfSupported: true }
    });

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

    // No qrbox on purpose: the old fixed 250 px box only looked at the middle of the picture.
    // Without it the WHOLE camera picture is searched, so the QR can be any size or position.
    const SCAN_CONFIG = { fps: 10 };

    async function startCamera(camera) {
        if (scanner.isScanning) await scanner.stop();
        await scanner.start(
            camera.id,
            SCAN_CONFIG,
            onScan,
            () => {}   // called on every frame with no QR; ignore
        );
        // No dropdown any more, so say which camera the page picked.
        showResult('Camera on' + (camera.label ? ' (' + camera.label + ')' : '') + ". Hold the member's QR in front of it.", 'info');
    }

    // The page chooses the camera by itself, best first:
    //   1. back / rear / environment cameras (phones and tablets)
    //   2. normal cameras, in the order the browser lists them (the laptop webcam)
    //   3. infrared (Windows Hello), virtual or depth cameras: they never show a usable picture, so they go last
    function sortCameras(cameras) {
        const rank = (camera) => {
            const label = camera.label || '';
            if (/\b(ir|infrared|virtual|obs|depth)\b/i.test(label)) return 3;
            if (/back|rear|environment/i.test(label)) return 1;
            return 2;
        };
        return [...cameras].sort((a, b) => rank(a) - rank(b));   // equal ranks keep the browser's own order
    }

    // Turns the browser's technical camera errors into something the admin can act on.
    function cameraErrorText(err) {
        const text = String((err && err.message) || err);
        if (/NotAllowed|Permission|denied/i.test(text)) return 'Camera permission is blocked. Click the camera/lock icon in the address bar, allow the camera, then reload.';
        if (/NotFound|No camera/i.test(text)) return 'No camera was found on this device.';
        if (/NotReadable|Could not start video source|in use/i.test(text)) return 'The camera is being used by another app or browser tab. Close it, then reload.';
        return text;
    }

    // Tries the cameras best-first and keeps the first one that opens.
    async function startBestCamera(cameras) {
        let lastError;
        for (const camera of sortCameras(cameras)) {
            try {
                await startCamera(camera);
                return;                                        // this one works: stop looking
            } catch (err) {
                lastError = err;
                // Permission blocked = blocked for every camera, so do not bother trying the others.
                if (/NotAllowed|Permission|denied/i.test(String((err && err.message) || err))) break;
            }
        }
        throw lastError;
    }

    async function init() {
        try {
            const cameras = await Html5Qrcode.getCameras();
            if (!cameras.length) throw new Error('No camera found.');
            await startBestCamera(cameras);
        } catch (err) {
            showResult('Cannot open the camera: ' + cameraErrorText(err), 'error');
        }
    }

    init();
})();