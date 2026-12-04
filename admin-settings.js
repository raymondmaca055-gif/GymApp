// admin-settings.js: connects admin_settings.html to the server.
// Load order in the HTML: script.js, auth.js, then this file.
(() => {
    if (!requireRole('admin')) return;     // not an admin: go to the login page before anything loads
    const $ = (id) => document.getElementById(id);

    // ---------- 0. Make a missing id easy to find ----------
    const needed = [
        'gym-name', 'save-gym-name', 'msg-gym',
        'open-time', 'close-time', 'save-time', 'msg-time',
        'grace-days', 'save-membership', 'msg-membership',
        'current-password', 'new-password', 'change-password', 'msg-password'
    ];
    const missing = needed.filter((id) => !$(id));
    if (missing.length > 0) {
        console.error('admin-settings.js: these ids are missing in admin_settings.html ->', missing.join(', '));
        return;
    }

    // ---------- 1. Helpers ----------
    function show(element, text, kind) {
        element.textContent = text;
        element.className = 'settings-message ' + (kind || '');   // CSS styles .ok and .error
    }

    // Put the values the SERVER really saved into the boxes (so the screen never disagrees with the database).
    function fill(settings) {
        $('gym-name').value   = settings.name;
        $('open-time').value  = settings.openTime;
        $('close-time').value = settings.closeTime;
        $('grace-days').value = settings.graceDays;
    }

    // The three "settings" cards save the same way: send only their own fields, show the result.
    async function saveSettings(button, messageElement, changes) {
        button.disabled = true;                      // stops a double click from sending two requests
        show(messageElement, 'Saving...', '');
        try {
            const data = await api('/api/admin/settings', { method: 'PUT', body: changes });
            fill(data.settings);
            show(messageElement, data.message, 'ok');
        } catch (error) {
            show(messageElement, error.message, 'error');
        } finally {
            button.disabled = false;
        }
    }

    // ---------- 2. The three settings cards ----------
    $('save-gym-name').addEventListener('click', () => {
        saveSettings($('save-gym-name'), $('msg-gym'), { name: $('gym-name').value });
    });

    $('save-time').addEventListener('click', () => {
        saveSettings($('save-time'), $('msg-time'), {
            openTime: $('open-time').value,
            closeTime: $('close-time').value
        });
    });

    $('save-membership').addEventListener('click', () => {
        saveSettings($('save-membership'), $('msg-membership'), { graceDays: $('grace-days').value });
    });

    // ---------- 3. My account: change password ----------
    $('change-password').addEventListener('click', async () => {
        const currentPassword = $('current-password').value;
        const newPassword = $('new-password').value;
        const message = $('msg-password');

        if (!currentPassword || !newPassword) {
            show(message, 'Type your current password and a new one.', 'error');
            return;
        }

        const button = $('change-password');
        button.disabled = true;
        show(message, 'Saving...', '');
        try {
            const data = await api('/api/admin/password', {
                method: 'PUT',
                body: { currentPassword, newPassword }
            });
            $('current-password').value = '';        // never leave passwords sitting in the boxes
            $('new-password').value = '';
            show(message, data.message, 'ok');
        } catch (error) {
            show(message, error.message, 'error');
        } finally {
            button.disabled = false;
        }
    });

    // ---------- 4. Start ----------
    async function loadSettings() {
        try {
            const data = await api('/api/admin/settings');
            fill(data.settings);
        } catch (error) {
            show($('msg-gym'), error.message, 'error');
        }
    }

    loadSettings();
})();