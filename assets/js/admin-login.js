import { supabase, isConfigured, showSetupBanner } from './common.js';

const form = document.getElementById('login-form');
const errorEl = document.getElementById('login-error');
const btn = document.getElementById('login-btn');

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

async function isAdmin(userId) {
  const { data, error } = await supabase.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  return !error && !!data;
}

async function redirectIfLoggedIn() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session && await isAdmin(session.user.id)) location.replace('index.html');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.hidden = true;
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if (!email || !password) return showError('Please enter your email and password.');

  btn.disabled = true;
  btn.textContent = 'Logging in…';

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    showError('Incorrect email or password.');
  } else if (!(await isAdmin(data.user.id))) {
    await supabase.auth.signOut();
    showError('This account does not have staff access.');
  } else {
    location.replace('index.html');
    return;
  }
  btn.disabled = false;
  btn.textContent = 'Log in';
});

if (!isConfigured) {
  showSetupBanner();
  btn.disabled = true;
} else {
  redirectIfLoggedIn();
  document.getElementById('email').focus();
}
