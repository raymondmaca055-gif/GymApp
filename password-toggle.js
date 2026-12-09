(function () {
    const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a19.8 19.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.9 10.9 0 0 1 12 5c7 0 11 7 11 7a19.9 19.9 0 0 1-3.17 4.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    const BUTTON_SIZE = 36;   // px

    const toggles = [];       // { input, button } for every box that has an eye

    // puts the eye on the right side of its box, vertically centered
    function place(item) {
        const { input, button } = item;
        if (!input.offsetWidth) return;       // box is hidden right now
        button.style.left = (input.offsetLeft + input.offsetWidth - BUTTON_SIZE - 6) + 'px';
        button.style.top = (input.offsetTop + (input.offsetHeight - BUTTON_SIZE) / 2) + 'px';
    }

    function addToggle(input) {
        if (input.dataset.hasToggle) return;
        input.dataset.hasToggle = 'true';

        const parent = input.parentElement;
        if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';

        // keep the typed text from running under the icon
        input.style.paddingRight = (BUTTON_SIZE + 8) + 'px';

        const button = document.createElement('button');
        button.type = 'button';                       // never submits the login form
        button.innerHTML = EYE;
        button.setAttribute('aria-label', 'Show password');
        button.setAttribute('aria-pressed', 'false');
        Object.assign(button.style, {
            position: 'absolute',
            width: BUTTON_SIZE + 'px',
            height: BUTTON_SIZE + 'px',
            padding: '0',
            border: 'none',
            background: 'transparent',
            color: '#444',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: '2'
        });
        input.insertAdjacentElement('afterend', button);

        const item = { input, button };
        toggles.push(item);
        place(item);

        // mousedown keeps the cursor inside the password box while clicking the eye
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
            const showing = input.type === 'text';
            input.type = showing ? 'password' : 'text';
            button.innerHTML = showing ? EYE : EYE_OFF;
            button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
            button.setAttribute('aria-pressed', String(!showing));
        });
    }

    function scan() {
        document.querySelectorAll('input[type="password"]').forEach(addToggle);
    }

    function placeAll() {
        toggles.forEach(place);
    }

    scan();
    window.addEventListener('load', placeAll);
    window.addEventListener('resize', placeAll);

    // a password box added after the page loaded: give it an eye when it is clicked into
    document.addEventListener('focusin', (event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.type === 'password') addToggle(target);
    });
})();