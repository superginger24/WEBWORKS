// Public Supabase values: safe in the browser because the leads table only allows inserts.
const SUPABASE_URL = 'https://spoyhxwrpvxpkptzavjv.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Kxn6S7OAitmwWxT5XXiq2Q_ztJhirSP';

// Form fields that map to columns on the leads table. Empty ones are left out so
// the short Get Started form keeps working without the questionnaire columns.
const FIELDS = ['name', 'email', 'phone', 'business', 'website', 'industry', 'ad_budget', 'timeline', 'message', 'inquiry_type'];

const form = document.getElementById('lead-form');
const statusEl = document.getElementById('lead-status');
const defaultSuccess = 'Thanks! We received your message and will be in touch soon.';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

// Fade the form out, then grow/shrink the card to fit a thank-you panel that fades in.
function showSuccess(email) {
  const wrap = form.parentElement;
  const thanks = wrap.querySelector('.thanks');
  if (!thanks) { setStatus(defaultSuccess); return; }

  const emailEl = thanks.querySelector('[data-thanks-email]');
  if (emailEl) emailEl.textContent = email || 'the email you gave us';

  const reveal = () => {
    const startHeight = wrap.offsetHeight;
    form.hidden = true;
    form.reset();
    form.classList.remove('is-leaving');
    thanks.hidden = false;
    if (reduceMotion) {
      thanks.classList.add('in');
      thanks.focus({ preventScroll: true });
      return;
    }
    wrap.style.height = 'auto';
    const endHeight = wrap.offsetHeight;
    wrap.style.height = startHeight + 'px';
    void wrap.offsetHeight;
    wrap.classList.add('is-animating');
    wrap.style.height = endHeight + 'px';
    requestAnimationFrame(() => thanks.classList.add('in'));
    setTimeout(() => {
      wrap.classList.remove('is-animating');
      wrap.style.height = '';
      thanks.focus({ preventScroll: true });
    }, 600);
  };

  if (reduceMotion) { reveal(); return; }
  // Bring the card to the top of the screen while the form fades, so the swap happens in view
  const top = window.scrollY + wrap.getBoundingClientRect().top - 120;
  window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  form.classList.add('is-leaving');
  setTimeout(reveal, 450);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);

  // Hidden honeypot: real visitors leave it empty. Pretend success to bots.
  if (data.get('nickname')) {
    showSuccess(String(data.get('email') || ''));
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
    setStatus('');
    showSuccess(payload.email);
  } catch (error) {
    setStatus('Sorry, something went wrong. Please try again in a moment.', true);
  } finally {
    button.disabled = false;
  }
});
