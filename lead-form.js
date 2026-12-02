// Paste your Google Apps Script web app URL here (see lead-sheet/README.md).
const LEAD_ENDPOINT = '';

const form = document.getElementById('lead-form');
const statusEl = document.getElementById('lead-status');

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!LEAD_ENDPOINT) {
    setStatus('The form is not connected yet. Please email us directly.', true);
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  setStatus('Sending...');
  try {
    const data = new URLSearchParams(new FormData(form));
    data.set('source', window.location.pathname);
    const response = await fetch(LEAD_ENDPOINT, { method: 'POST', body: data });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'Request failed');
    form.reset();
    setStatus('Thanks! We received your message and will be in touch soon.');
  } catch (error) {
    setStatus('Sorry, something went wrong. Please try again in a moment.', true);
  } finally {
    button.disabled = false;
  }
});
