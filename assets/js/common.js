import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const isConfigured =
  SUPABASE_URL.startsWith('https://') && !SUPABASE_ANON_KEY.startsWith('YOUR_');

export const supabase = isConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

export const BUCKET = 'print-files';

export const STATUS = {
  received:  { label: 'Received',         message: 'The shop has received your order and file.' },
  printing:  { label: 'Printing',         message: 'Your job is being printed right now.' },
  ready:     { label: 'Ready for pickup', message: 'Your printing is ready. Come to the counter to pay and collect.' },
  collected: { label: 'Collected',        message: 'This order has been collected. Thank you!' },
  cancelled: { label: 'Cancelled',        message: 'This order was cancelled. Please contact the shop if this is unexpected.' },
};
export const STATUS_FLOW = ['received', 'printing', 'ready', 'collected'];

export const COLOUR_LABEL = { bw: 'Black & white', colour: 'Colour' };
export const SIDES_LABEL = { single: 'Single-sided', double: 'Double-sided' };

export function formatRM(amount) {
  return 'RM ' + Number(amount || 0).toFixed(2);
}

const dateFmt = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short' });
export function formatDate(value) {
  return value ? dateFmt.format(new Date(value)) : '–';
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function statusBadge(status) {
  const info = STATUS[status] || { label: status };
  return `<span class="badge status-${escapeHtml(status)}">${escapeHtml(info.label)}</span>`;
}

export function showSetupBanner() {
  const div = document.createElement('div');
  div.className = 'setup-banner';
  div.innerHTML = 'Database not connected yet: add your Supabase URL and key in <code>assets/js/config.js</code>.';
  document.body.prepend(div);
}

export async function requireAdmin() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    location.replace('login.html');
    return null;
  }
  const { data } = await supabase.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (!data) {
    await supabase.auth.signOut();
    location.replace('login.html');
    return null;
  }
  return session.user;
}

export async function loadShop() {
  if (!supabase) return null;
  const { data, error } = await supabase.from('shop_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) {
    console.error('Could not load shop settings', error);
    return null;
  }

  document.querySelectorAll('[data-shop]').forEach((el) => {
    const value = data[el.dataset.shop];
    if (value) el.textContent = value;
  });

  document.querySelectorAll('[data-shop-href]').forEach((el) => {
    const field = el.dataset.shopHref;
    const value = data[field];
    if (!value) return;
    if (field === 'phone') el.href = 'tel:' + value.replace(/[^0-9+]/g, '');
    if (field === 'whatsapp') el.href = 'https://wa.me/' + value.replace(/[^0-9]/g, '');
  });

  if (data.shop_name && document.title.includes('PrintQ')) {
    document.title = document.title.replace('PrintQ', data.shop_name);
  }
  return data;
}

document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
