import {
  supabase, isConfigured, showSetupBanner, requireAdmin, formatRM, formatDate,
  escapeHtml, statusBadge, STATUS, COLOUR_LABEL, SIDES_LABEL, BUCKET,
} from './common.js';

const COLUMNS = [
  { status: 'received', title: 'New', empty: 'No new orders' },
  { status: 'printing', title: 'Printing', empty: 'Nothing printing' },
  { status: 'ready', title: 'Ready for pickup', empty: 'Nothing waiting for pickup' },
];
const NEXT_STATUS = { received: 'printing', printing: 'ready', ready: 'collected' };
const NEXT_LABEL = { received: 'Download & start printing', printing: 'Mark ready', ready: 'Mark collected' };
const LATE_MINUTES = 30;
const PAGE_TITLE = 'Order Queue | PrintQ Admin';

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
const listEl = $('list');
const bodyEl = $('orders-body');
const searchEl = $('search');
const statusFilterEl = $('status-filter');

let orders = [];
let view = 'board';
let product = 'all';
let shopName = 'the shop';
const flashIds = new Set();

async function loadOrders() {
  const { data, error } = await supabase
    .from('orders')
    .select(`
      id, tracking_code, product, customer_name, phone, file_path, file_name,
      page_count, copies, sides, width_ft, height_ft, notes, total_price, status, created_at, updated_at,
      paper:paper_prices ( paper_size, colour_mode ),
      paper_type:paper_types ( name ),
      material:banner_materials ( name ),
      finishing:finishing_options ( name )
    `)
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) {
    toast('Could not load orders: ' + error.message);
    return;
  }
  orders = data;
  render();
}

function waNumber(phone) {
  const digits = (phone || '').replace(/[^0-9]/g, '');
  return digits.startsWith('0') ? '6' + digits : digits;
}

function waitingTime(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value)) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''} ago`;
  return formatDate(value);
}

function specsText(o) {
  const finishing = o.finishing && o.finishing.name !== 'None' ? o.finishing.name : null;
  const parts = o.product === 'banner'
    ? [`${Number(o.width_ft)} × ${Number(o.height_ft)} ft`, o.material?.name, `× ${o.copies}`, finishing]
    : [
      `${o.page_count} pages × ${o.copies}`,
      o.paper?.paper_size,
      o.paper_type?.name,
      COLOUR_LABEL[o.paper?.colour_mode],
      SIDES_LABEL[o.sides],
      finishing,
    ];
  return parts.filter(Boolean).join(' · ');
}

function matches(o) {
  if (product !== 'all' && o.product !== product) return false;
  const q = searchEl.value.trim().toLowerCase();
  if (!q) return true;
  return [o.tracking_code, o.customer_name, o.phone].some((v) => (v || '').toLowerCase().includes(q));
}

function readyMessageLink(o) {
  const text = `Hi ${o.customer_name}, your print order ${o.tracking_code} from ${shopName} is ready for pickup. Total: ${formatRM(o.total_price)}.`;
  return `https://wa.me/${waNumber(o.phone)}?text=${encodeURIComponent(text)}`;
}

function cardHtml(o) {
  const late = o.status === 'received' && (Date.now() - new Date(o.created_at)) / 60000 > LATE_MINUTES;
  const classes = ['card', 'order-card', late ? 'late' : '', flashIds.has(o.id) ? 'flash' : ''].filter(Boolean).join(' ');
  return `
    <article class="${classes}" data-id="${o.id}">
      <div class="order-card-top">
        <span class="code">${escapeHtml(o.tracking_code)}</span>
        <span class="waiting${late ? ' is-late' : ''}">${waitingTime(o.created_at)}</span>
      </div>
      <div class="order-card-customer">
        <strong>${escapeHtml(o.customer_name)}</strong>
        <a href="tel:${escapeHtml(o.phone.replace(/[^0-9+]/g, ''))}">${escapeHtml(o.phone)}</a>
      </div>
      <div class="order-card-specs">
        ${o.product === 'banner' ? '<span class="badge product-banner">Banner</span>' : ''}
        <span>${escapeHtml(specsText(o))}</span>
      </div>
      <div class="order-card-file">${escapeHtml(o.file_name)}</div>
      ${o.notes ? `<div class="order-card-note"><strong>Note:</strong> ${escapeHtml(o.notes)}</div>` : ''}
      <div class="order-card-total">${formatRM(o.total_price)}</div>
      <div class="order-card-actions">
        <button type="button" class="btn btn-primary btn-sm btn-block" data-action="next">${NEXT_LABEL[o.status]}</button>
        ${o.status === 'ready' ? `<a class="btn btn-whatsapp btn-sm btn-block" href="${readyMessageLink(o)}" target="_blank" rel="noopener">WhatsApp customer</a>` : ''}
        <div class="order-card-links">
          <button type="button" class="link-btn" data-action="download">Download file</button>
          <button type="button" class="link-btn danger" data-action="cancel">Cancel order</button>
        </div>
      </div>
    </article>`;
}

function renderBoard(list) {
  boardEl.innerHTML = COLUMNS.map((col) => {
    const items = list
      .filter((o) => o.status === col.status)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return `
      <section class="board-column column-${col.status}" aria-label="${col.title}">
        <h2>${col.title} <span class="count">${items.length}</span></h2>
        <div class="board-cards">
          ${items.length ? items.map(cardHtml).join('') : `<p class="board-empty">${col.empty}</p>`}
        </div>
      </section>`;
  }).join('');
}

function rowHtml(o) {
  const options = Object.entries(STATUS).map(([value, info]) =>
    `<option value="${value}" ${value === o.status ? 'selected' : ''}>${escapeHtml(info.label)}</option>`).join('');
  return `
    <tr data-id="${o.id}">
      <td>
        <div class="code">${escapeHtml(o.tracking_code)}</div>
        <div class="muted small">${formatDate(o.created_at)}</div>
      </td>
      <td>
        <div><strong>${escapeHtml(o.customer_name)}</strong></div>
        <div class="small">${escapeHtml(o.phone)}</div>
      </td>
      <td>
        ${o.product === 'banner' ? '<span class="badge product-banner">Banner</span>' : ''}
        <div class="file-name">${escapeHtml(o.file_name)}</div>
        <div class="specs">${escapeHtml(specsText(o))}</div>
      </td>
      <td class="num"><strong>${formatRM(o.total_price)}</strong></td>
      <td>
        <div>${statusBadge(o.status)}</div>
        <label class="visually-hidden" for="status-${o.id}">Change status for ${escapeHtml(o.tracking_code)}</label>
        <select id="status-${o.id}" data-action="status">${options}</select>
      </td>
      <td><button type="button" class="btn btn-ghost btn-sm" data-action="download">Download</button></td>
    </tr>`;
}

function renderList(list) {
  const status = statusFilterEl.value;
  const rows = list.filter((o) => status === 'all' || o.status === status);
  $('empty-state').hidden = rows.length > 0;
  bodyEl.innerHTML = rows.map(rowHtml).join('');
}

function renderStats() {
  const count = (s) => orders.filter((o) => o.status === s).length;
  const today = new Date().toDateString();
  const collectedToday = orders
    .filter((o) => o.status === 'collected' && new Date(o.updated_at).toDateString() === today)
    .reduce((sum, o) => sum + Number(o.total_price), 0);

  $('stat-received').textContent = count('received');
  $('stat-printing').textContent = count('printing');
  $('stat-ready').textContent = count('ready');
  $('stat-today').textContent = formatRM(collectedToday);
  document.title = count('received') ? `(${count('received')}) ${PAGE_TITLE}` : PAGE_TITLE;
}

function render() {
  renderStats();
  const list = orders.filter(matches);
  boardEl.hidden = view !== 'board';
  listEl.hidden = view !== 'list';
  statusFilterEl.hidden = view !== 'list';
  if (view === 'board') renderBoard(list); else renderList(list);
  flashIds.clear();
}

async function setStatus(order, status, { undoable = true } = {}) {
  const previous = order.status;
  const { error } = await supabase.from('orders').update({ status }).eq('id', order.id);
  if (error) {
    toast('Status not updated: ' + error.message);
    render();
    return;
  }
  order.status = status;
  order.updated_at = new Date().toISOString();
  render();
  toast(`${order.tracking_code} → ${STATUS[status].label}`, undoable ? () => setStatus(order, previous, { undoable: false }) : null);
}

async function downloadFile(order) {
  const { data, error } = await supabase.storage.from(BUCKET)
    .createSignedUrl(order.file_path, 120, { download: order.file_name });
  if (error) {
    toast('Could not get the file: ' + error.message);
    return false;
  }
  const link = document.createElement('a');
  link.href = data.signedUrl;
  link.download = order.file_name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}

$('main').addEventListener('click', async (e) => {
  const button = e.target.closest('button[data-action]');
  if (!button) return;
  const holder = button.closest('[data-id]');
  const order = holder && orders.find((o) => o.id === holder.dataset.id);
  if (!order) return;

  button.disabled = true;
  const action = button.dataset.action;
  if (action === 'download') {
    await downloadFile(order);
  } else if (action === 'cancel') {
    if (confirm(`Cancel order ${order.tracking_code} for ${order.customer_name}?`)) await setStatus(order, 'cancelled');
  } else if (action === 'next') {
    if (order.status === 'received' && !(await downloadFile(order))) {
      button.disabled = false;
      return;
    }
    await setStatus(order, NEXT_STATUS[order.status]);
  }
  button.disabled = false;
});

bodyEl.addEventListener('change', (e) => {
  if (e.target.dataset.action !== 'status') return;
  const order = orders.find((o) => o.id === e.target.closest('tr').dataset.id);
  if (order) setStatus(order, e.target.value);
});

function pressTab(group, selected) {
  group.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-pressed', String(t === selected)));
}

$('view-toggle').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  view = tab.dataset.view;
  pressTab($('view-toggle'), tab);
  render();
});

$('product-filter').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  product = tab.dataset.product;
  pressTab($('product-filter'), tab);
  render();
});

searchEl.addEventListener('input', render);
statusFilterEl.addEventListener('change', render);
$('logout-btn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  location.replace('login.html');
});

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    return;
  }
}

function subscribeRealtime() {
  supabase
    .channel('orders-queue')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, async (payload) => {
      if (payload.eventType === 'INSERT') {
        flashIds.add(payload.new.id);
        toast(`New order ${payload.new.tracking_code} (${formatRM(payload.new.total_price)})`);
        beep();
      }
      await loadOrders();
    })
    .subscribe((status) => {
      $('live-status').textContent = status === 'SUBSCRIBED' ? 'Live updates on' : 'Live updates reconnecting…';
    });
}

function toast(message, onUndo) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  if (onUndo) {
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'toast-undo';
    undo.textContent = 'Undo';
    undo.addEventListener('click', () => {
      el.remove();
      onUndo();
    });
    el.appendChild(undo);
  }
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), onUndo ? 6000 : 4000);
}

async function start() {
  if (!isConfigured) {
    showSetupBanner();
    return;
  }
  const user = await requireAdmin();
  if (!user) return;

  $('admin-email').textContent = user.email;
  $('main').hidden = false;

  const { data: shop } = await supabase.from('shop_settings').select('shop_name').eq('id', 1).maybeSingle();
  if (shop) shopName = shop.shop_name;

  await loadOrders();
  subscribeRealtime();
  setInterval(() => { if (view === 'board') render(); }, 60000);
}

start();
