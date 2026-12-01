import {
  supabase, isConfigured, showSetupBanner, requireAdmin, escapeHtml, COLOUR_LABEL,
} from './common.js';

const SECTIONS = [
  {
    el: 'paper-prices',
    table: 'paper_prices',
    field: 'price_per_page',
    select: 'id, paper_size, colour_mode, price_per_page, is_active',
    label: (r) => `${r.paper_size} · ${COLOUR_LABEL[r.colour_mode] || r.colour_mode}`,
  },
  {
    el: 'paper-types',
    table: 'paper_types',
    field: 'extra_per_page',
    select: 'id, name, extra_per_page, is_active',
    label: (r) => r.name,
  },
  {
    el: 'document-finishing',
    table: 'finishing_options',
    field: 'price_per_copy',
    select: 'id, name, price_per_copy, is_active',
    filter: ['product', 'document'],
    label: (r) => r.name,
  },
  {
    el: 'banner-materials',
    table: 'banner_materials',
    field: 'price_per_sqft',
    select: 'id, name, price_per_sqft, is_active',
    label: (r) => r.name,
  },
  {
    el: 'banner-finishing',
    table: 'finishing_options',
    field: 'price_per_copy',
    select: 'id, name, price_per_copy, is_active',
    filter: ['product', 'banner'],
    label: (r) => r.name,
  },
];

const $ = (id) => document.getElementById(id);
const saveBtn = $('save-btn');
const minutesInput = $('minutes-per-order');
let savedMinutes = null;

function rowHtml(section, row) {
  const price = Number(row[section.field]).toFixed(2);
  return `
    <tr data-section="${section.el}" data-id="${row.id}" data-price="${price}" data-active="${row.is_active}">
      <th scope="row">${escapeHtml(section.label(row))}</th>
      <td>
        <span class="rm-input">
          <span aria-hidden="true">RM</span>
          <input type="number" min="0" step="0.01" value="${price}" aria-label="Price for ${escapeHtml(section.label(row))}">
        </span>
      </td>
      <td>
        <label class="active-toggle">
          <input type="checkbox"${row.is_active ? ' checked' : ''}> Active
        </label>
      </td>
    </tr>`;
}

async function loadSection(section) {
  let query = supabase.from(section.table).select(section.select).order('sort_order');
  if (section.filter) query = query.eq(...section.filter);
  const { data, error } = await query;
  $(section.el).innerHTML = error
    ? '<tr><td>Could not load prices.</td></tr>'
    : data.map((row) => rowHtml(section, row)).join('');
}

async function loadMinutes() {
  const { data } = await supabase.from('shop_settings').select('minutes_per_order').eq('id', 1).maybeSingle();
  savedMinutes = data?.minutes_per_order ?? 10;
  minutesInput.value = savedMinutes;
}

function changedRows() {
  return [...document.querySelectorAll('tr[data-section]')].filter((tr) => {
    const price = tr.querySelector('input[type="number"]').value;
    const active = tr.querySelector('input[type="checkbox"]').checked;
    return Number(price).toFixed(2) !== tr.dataset.price || String(active) !== tr.dataset.active;
  });
}

function minutesChanged() {
  return Number(minutesInput.value) !== savedMinutes;
}

function updateDirtyState() {
  const rows = changedRows();
  document.querySelectorAll('tr[data-section]').forEach((tr) => tr.classList.toggle('changed', rows.includes(tr)));
  const count = rows.length + (minutesChanged() ? 1 : 0);
  saveBtn.disabled = count === 0;
  saveBtn.textContent = count ? `Save ${count} change${count === 1 ? '' : 's'}` : 'Save changes';
}

async function save() {
  const rows = changedRows();
  const bad = rows.find((tr) => {
    const value = tr.querySelector('input[type="number"]').value;
    return value === '' || Number(value) < 0;
  });
  if (bad) {
    bad.querySelector('input[type="number"]').focus();
    toast('Prices must be RM 0.00 or more.');
    return;
  }
  const minutes = Number(minutesInput.value);
  if (minutesChanged() && (!Number.isInteger(minutes) || minutes < 1 || minutes > 240)) {
    minutesInput.focus();
    toast('Minutes per order must be a whole number from 1 to 240.');
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving…';

  const updates = rows.map((tr) => {
    const section = SECTIONS.find((s) => s.el === tr.dataset.section);
    const price = Number(tr.querySelector('input[type="number"]').value);
    const active = tr.querySelector('input[type="checkbox"]').checked;
    return supabase.from(section.table)
      .update({ [section.field]: price, is_active: active })
      .eq('id', tr.dataset.id)
      .then(({ error }) => {
        if (!error) {
          tr.dataset.price = price.toFixed(2);
          tr.dataset.active = String(active);
        }
        return error;
      });
  });

  if (minutesChanged()) {
    updates.push(supabase.from('shop_settings').update({ minutes_per_order: minutes }).eq('id', 1)
      .then(({ error }) => {
        if (!error) savedMinutes = minutes;
        return error;
      }));
  }

  const errors = (await Promise.all(updates)).filter(Boolean);
  toast(errors.length ? `Some changes were not saved: ${errors[0].message}` : 'Prices saved.');
  updateDirtyState();
}

function toast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

document.addEventListener('input', updateDirtyState);
document.addEventListener('change', updateDirtyState);
saveBtn.addEventListener('click', save);
$('logout-btn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  location.replace('login.html');
});
window.addEventListener('beforeunload', (e) => {
  if (!saveBtn.disabled) e.preventDefault();
});

async function start() {
  if (!isConfigured) {
    showSetupBanner();
    return;
  }
  if (!(await requireAdmin())) return;
  $('main').hidden = false;
  await Promise.all([...SECTIONS.map(loadSection), loadMinutes()]);
  updateDirtyState();
}

start();
