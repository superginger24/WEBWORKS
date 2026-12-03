// Public Supabase values: safe in the browser because the leads table only allows inserts.
const SUPABASE_URL = 'https://spoyhxwrpvxpkptzavjv.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Kxn6S7OAitmwWxT5XXiq2Q_ztJhirSP';

const form = document.getElementById('lead-form');
const statusEl = document.getElementById('lead-status');

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function field(name) {
  return form.elements[name].value.trim() || null;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');

  // Hidden honeypot: real visitors leave it empty. Pretend success to bots.
  if (form.elements.website.value) {
    form.reset();
    setStatus('Thanks! We received your message and will be in touch soon.');
    return;
  }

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
      body: JSON.stringify({
        name: field('name'),
        email: field('email'),
        phone: field('phone'),
        business: field('business'),
        message: field('message'),
        source: window.location.pathname
      })
    });
    if (!response.ok) throw new Error('Request failed: ' + response.status);
    form.reset();
    setStatus('Thanks! We received your message and will be in touch soon.');
  } catch (error) {
    setStatus('Sorry, something went wrong. Please try again in a moment.', true);
  } finally {
    button.disabled = false;
  }
});
