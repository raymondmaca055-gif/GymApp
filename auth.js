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
        throw new Error(data.message || 'Request failed');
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
