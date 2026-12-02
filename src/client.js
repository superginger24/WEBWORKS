import { createClient } from '@supabase/supabase-js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce' }
});
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const verificationForm = document.getElementById('verification-form');
const profileForm = document.getElementById('profile-form');
const status = document.getElementById('client-status');
const intro = document.getElementById('client-intro');
const fields = ['full_name', 'company_name', 'phone', 'website'];
let currentUser = null;
let viewVersion = 0;
let signupInProgress = false;

function message(text, isError = false) {
  status.textContent = text;
  status.classList.toggle('error', isError);
}

async function showSession(session) {
  const version = ++viewVersion;
  currentUser = null;
  loginForm.hidden = true;
  signupForm.hidden = true;
  verificationForm.hidden = true;
  profileForm.hidden = true;
  profileForm.reset();
  message('');
  if (!session) {
    intro.textContent = 'Sign in to your account or create one to get started.';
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
  message('Signing in...');
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: loginForm.elements.email.value.trim(),
      password: loginForm.elements.password.value
    });
    if (error) throw error;
    loginForm.elements.password.value = '';
  } catch (error) {
    message('Could not sign in: ' + error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.getElementById('show-signup').addEventListener('click', () => {
  loginForm.hidden = true;
  signupForm.hidden = false;
  intro.textContent = 'Create your account and confirm your email to get started.';
  message('');
  signupForm.elements.full_name.focus();
});

function showLogin() {
  signupForm.hidden = true;
  verificationForm.hidden = true;
  loginForm.hidden = false;
  intro.textContent = 'Sign in to your account or create one to get started.';
  message('');
  loginForm.elements.email.focus();
}

document.getElementById('show-login').addEventListener('click', showLogin);
document.getElementById('verification-login').addEventListener('click', () => {
  loginForm.elements.email.value = verificationForm.elements.email.value.trim();
  showLogin();
});

function showVerification(email) {
  loginForm.hidden = true;
  signupForm.hidden = true;
  verificationForm.hidden = false;
  verificationForm.elements.email.value = email;
  intro.textContent = 'Check your email to confirm your account before signing in.';
  message('');
  verificationForm.elements.email.focus();
}

document.getElementById('show-verification').addEventListener('click', () => {
  showVerification(loginForm.elements.email.value.trim());
});

verificationForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = verificationForm.querySelector('button[type="submit"]');
  button.disabled = true;
  message('Sending confirmation email...');
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: verificationForm.elements.email.value.trim(),
      options: { emailRedirectTo: new URL('client.html', window.location.href).href }
    });
    if (error) throw error;
    message('If the account needs confirmation, check your email for a link.');
  } catch (error) {
    message('Could not send confirmation email: ' + error.message, true);
  } finally {
    button.disabled = false;
  }
});

signupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const password = signupForm.elements.password.value;
  if (password !== signupForm.elements.confirm_password.value) {
    message('Passwords do not match.', true);
    signupForm.elements.confirm_password.focus();
    return;
  }
  const fullName = signupForm.elements.full_name.value.trim();
  if (!fullName) {
    message('Please enter your full name.', true);
    signupForm.elements.full_name.focus();
    return;
  }
  const button = signupForm.querySelector('button[type="submit"]');
  button.disabled = true;
  message('Creating your account...');
  const email = signupForm.elements.email.value.trim();
  const profile = {};
  fields.forEach(name => { profile[name] = signupForm.elements[name].value.trim(); });
  signupInProgress = true;
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: new URL('client.html', window.location.href).href,
        data: profile
      }
    });
    if (error) throw error;
    if (data.session) {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      throw new Error('Email confirmation is not enabled. Contact the site administrator.');
    }
    signupForm.reset();
    showVerification(email);
    message('If the account can be created, check your email to confirm it before signing in.');
  } catch (error) {
    message('Could not create your account: ' + error.message, true);
  } finally {
    signupInProgress = false;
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
    intro.textContent = 'Your email confirmation could not be completed.';
    message(error.message, true);
    loginForm.hidden = false;
  } else {
    await showSession(data.session);
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (!signupInProgress && (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED')) {
      setTimeout(() => { showSession(session).catch(error => message(error.message, true)); }, 0);
    }
  });
}

initialize().catch(error => {
  intro.textContent = 'The client account could not be loaded.';
  message(error.message, true);
});
