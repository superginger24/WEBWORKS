import { createClient } from '@supabase/supabase-js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce' }
});
const loginForm = document.getElementById('login-form');
const profileForm = document.getElementById('profile-form');
const status = document.getElementById('client-status');
const intro = document.getElementById('client-intro');
const fields = ['full_name', 'company_name', 'phone', 'website'];
let currentUser = null;
let viewVersion = 0;

function message(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('error', isError);
}

async function showSession(session) {
  const version = ++viewVersion;
  currentUser = null;
  loginForm.hidden = true;
  profileForm.hidden = true;
  profileForm.reset();
  message('');
  if (!session) {
    intro.textContent = 'Sign in or create an account with a secure link sent to your email.';
    loginForm.hidden = false;
    return;
  }

  intro.textContent = 'Loading your profile...';
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (version !== viewVersion) return;
  if (userError || !userData.user) {
    intro.textContent = 'Your account could not be loaded.';
    message(userError?.message || 'Please sign in again.', true);
    return;
  }
  currentUser = userData.user;
  const { data, error } = await supabase.from('client_profiles').select('full_name, company_name, phone, website').eq('id', currentUser.id).maybeSingle();
  if (version !== viewVersion) return;
  intro.textContent = 'Keep your contact details up to date.';
  profileForm.elements['profile-email'].value = currentUser.email || '';
  if (error) {
    message('Could not load your profile: ' + error.message, true);
    document.getElementById('signout').hidden = false;
    profileForm.hidden = false;
    profileForm.querySelector('button[type="submit"]').disabled = true;
    return;
  }
  profileForm.querySelector('button[type="submit"]').disabled = false;
  fields.forEach(name => { profileForm.elements[name].value = data?.[name] || ''; });
  profileForm.hidden = false;
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  message('Sending your sign-in link...');
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email: loginForm.elements.email.value.trim(),
      options: { emailRedirectTo: new URL('client.html', window.location.href).href, shouldCreateUser: true }
    });
    if (error) throw error;
    message('Check your email for your sign-in link. Open it in this browser.');
  } catch (error) {
    message('Could not send the sign-in link: ' + error.message, true);
  } finally {
    button.disabled = false;
  }
});

profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser) {
    message('Please sign in before saving your profile.', true);
    return;
  }
  const button = profileForm.querySelector('button[type="submit"]');
  button.disabled = true;
  message('Saving your profile...');
  const profile = { id: currentUser.id };
  fields.forEach(name => { profile[name] = profileForm.elements[name].value.trim(); });
  try {
    const { error } = await supabase.from('client_profiles').upsert(profile);
    if (error) throw error;
    message('Your profile has been saved.');
  } catch (error) {
    message('Could not save your profile: ' + error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.getElementById('signout').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  } catch (error) {
    message('Could not sign out: ' + error.message, true);
  } finally {
    button.disabled = false;
  }
});

async function initialize() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    intro.textContent = 'Your sign-in link could not be completed.';
    message(error.message, true);
    loginForm.hidden = false;
  } else {
    await showSession(data.session);
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
      setTimeout(() => { showSession(session).catch(error => message(error.message, true)); }, 0);
    }
  });
}

initialize().catch(error => {
  intro.textContent = 'The client account could not be loaded.';
  message(error.message, true);
});
