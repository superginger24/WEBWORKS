// Public Supabase values: safe in the browser because the leads table only allows inserts.
const SUPABASE_URL = 'https://spoyhxwrpvxpkptzavjv.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Kxn6S7OAitmwWxT5XXiq2Q_ztJhirSP';

// Form fields that map to columns on the leads table. Empty ones are left out so
// the short Get Started form keeps working without the questionnaire columns.
const FIELDS = ['name', 'email', 'phone', 'business', 'website', 'industry', 'ad_budget', 'timeline', 'message', 'inquiry_type'];

const form = document.getElementById('lead-form');
const statusEl = document.getElementById('lead-status');
const defaultSuccess = 'Thanks! We received your message and will be in touch soon.';

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function showSuccess() {
  const panel = form.closest('.q-card');
  if (form.hasAttribute('data-done-panel') && panel) {
    panel.setAttribute('data-done', '');
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    setStatus(form.dataset.success || defaultSuccess);
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);

  // Hidden honeypot: real visitors leave it empty. Pretend success to bots.
  if (data.get('nickname')) {
    form.reset();
    showSuccess();
    return;
  }

  const payload = { source: window.location.pathname };
  FIELDS.forEach(name => {
    const value = String(data.get(name) || '').trim();
    if (value) payload[name] = value;
  });
  const services = data.getAll('services');
  if (services.length) payload.services = services.join(', ');

  button.disabled = true;
  setStatus('Sending...');
  try {
    const response = await fetch(SUPABASE_URL + '/rest/v1/leads', {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error('Request failed: ' + response.status);
    form.reset();
    setStatus('');
    showSuccess();
  } catch (error) {
    setStatus('Sorry, something went wrong. Please try again in a moment.', true);
  } finally {
    button.disabled = false;
  }
});
