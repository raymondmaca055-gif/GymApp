// auth.js: shared by every page that needs a login (all admin pages, later the member pages).
// Load it BEFORE the page's own script.

// api() = "fetch, but with the login token attached and the errors handled".
// Every page calls this instead of writing its own fetch.
async function api(url, options = {}) {
    const response = await fetch(url, {
        method: options.method || 'GET',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + localStorage.getItem('token')
        },
        body: options.body ? JSON.stringify(options.body) : undefined
    });

    // If the server sent no JSON (empty body), use {} so this line cannot crash
    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {          // "I don't know who you are": logged out or session expired
        logout();
        throw new Error('Not logged in');
    }
    if (response.status === 403) {          // "I know who you are, but you are not allowed here"
        window.location.replace('index.html');
        throw new Error('Not allowed');
    }
    if (!response.ok) {
        throw new Error(data.message || 'Request failed (' + response.status + ')');
    }
    return data;
}

// Forget the token and go back to the login page.
function logout() {
    localStorage.clear();
    window.location.replace('index.html');
}

// Your sidebar "Logout" link points to index.html. This makes clicking it
// also erase the token first, so Logout really logs you out.
document.querySelectorAll('.nav-link[href="index.html"]').forEach((link) => {
    link.addEventListener('click', () => localStorage.clear());
});

// apiFetch() = like fetch(), but with the login token added. Used by admin-qr.js and member_qr.js.
// Difference from api(): you pass normal fetch options (headers + a body that is ALREADY JSON text).
// Two deliberate differences:
//  - 403 is NOT a redirect here: the scan route also uses 403 for "membership expired" and
//    "account deactivated", and the admin must SEE that message instead of being sent to the login page.
//  - a network failure is NOT caught: it reaches the caller as a TypeError (admin-qr.js relies on that).
async function apiFetch(url, options = {}) {
    const headers = {
        ...(options.headers || {}),
        Authorization: 'Bearer ' + localStorage.getItem('token')
    };

    if (options.body && !headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {          // logged out or session expired
        logout();
        throw new Error('Not logged in');
    }
    if (!response.ok) {
        throw new Error(data.message || 'Request failed (' + response.status + ')');
    }
    return data;
}

// requireRole('admin') = "only this role may stay on this page".
// Not logged in, or the wrong role: go to the login page and return false.
function requireRole(role) {
    if (!localStorage.getItem('token') || localStorage.getItem('role') !== role) {
        window.location.replace('index.html');
        return false;
    }
    return true;
}

//PANG BLOCK NG BACK BUTTON AFTER MA LOG OUT
function guardPage() {
    const page = window.location.pathname.split('/').pop().toLowerCase();
    let needed = null;
    if (page.startsWith('admin')) needed = 'admin';
    else if (page.startsWith('users-')) needed = 'member';
    if (!needed) return;                       // login page and anything public

    if (!localStorage.getItem('token') || localStorage.getItem('role') !== needed) {
        window.location.replace('index.html');
    }
}
window.addEventListener('pageshow', guardPage);   // also fires when Back restores a saved page
window.addEventListener('storage', guardPage);    // logging out in one tab logs out the other tabs