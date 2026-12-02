(function () {

    requireRole('admin'); // Only admins can access this page

const gymNameEl = document.getElementById('gym-name');
const qrImageEl = document.getElementById('qr-image');
const scanUrlEl = document.getElementById('scan-url');
const messageEl = document.getElementById('message');
const printBtn = document.getElementById('btn-print-qr');
const regenerateBtn = document.getElementById('btn-regenerate-qr');
const logoutLink = document.getElementById('logout-link');

// 2. Put a server reply on the page.
function showQr(data){
    gymNameEl.textContent = data.gymName;
    qrImageEl.src = data.qrImage;
    scanUrlEl.textContent = data.scanUrl;

}
// 3. When the page opens, ask the server for the current QR
async function  loadQr(){
    messageEl.textContent ='';
    try{
        const data = await apiFetch('api/admin/qr');
        showQr(data);       
    } catch (err){
        messageEl.textContent = err.messageEl;
    }
}
  // 4. "Generate New Code" button
 regenerateBtn.addEventListener('click', async () => {
    // Ask first: the old printed code stops working
    if (!confirm('Generate a new QR code? The old printed code will stop working.')) {
      return;
    }

    messageEl.textContent = '';
    try {
      const data = await apiFetch('/api/admin/qr/regenerate', { method: 'POST' });
      showQr(data);
      messageEl.textContent = 'New QR code generated. Print it and replace the old one.';
    } catch (err) {
      messageEl.textContent = err.message;
    }
  });
// 5. "Print" button: opens the browser's print window
  printBtn.addEventListener('click', () => {
    window.print();
  });
// 6. Logout: clear the saved login and go back to the login page (logout() is in auth.js)
  logoutLink.addEventListener('click', (event) => {
    event.preventDefault();
    logout();

    });

    loadQr(); // Load the QR code when the page loads

    })();