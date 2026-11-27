import {
  supabase, isConfigured, showSetupBanner, formatRM, formatDate,
  escapeHtml, statusBadge, STATUS, COLOUR_LABEL, SIDES_LABEL, BUCKET,
} from './common.js';

const NEXT_STATUS = { received: 'printing', printing: 'ready', ready: 'collected' };
const NEXT_LABEL = { received: 'Download & start printing', printing: 'Mark ready', ready: 'Mark collected' };
const ACTIVE = ['received', 'printing', 'ready'];
const PAGE_TITLE = 'Order Queue | PrintQ Admin';

const $ = (id) => document.getElementById(id);
const bodyEl = $('orders-body');
const emptyEl = $('empty-state');
const searchEl = $('search');

let orders = [];
let filter = 'active';
let shopName = 'the shop';
const flashIds = new Set();

async function requireAdmin() {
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

async function loadOrders() {
  const { data, error } = await supabase
    .from('orders')
    .select(`
      id, tracking_code, product, customer_name, phone, file_path, file_name,
      page_count, copies, sides, width_ft, height_ft, notes, total_price, status, created_at,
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

function matchesFilter(order) {
  if (filter === 'all') return true;
  if (filter === 'active') return ACTIVE.includes(order.status);
  return order.status === filter;
}

function matchesSearch(order) {
  const q = searchEl.value.trim().toLowerCase();
  if (!q) return true;
  return [order.tracking_code, order.customer_name, order.phone]
    .some((v) => (v || '').toLowerCase().includes(q));
}

function waNumber(phone) {
  const digits = (phone || '').replace(/[^0-9]/g, '');
  return digits.startsWith('0') ? '6' + digits : digits;
}

function render() {
  const count = (status) => orders.filter((o) => o.status === status).length;
  const today = new Date().toDateString();
  const waiting = count('received');

  $('stat-received').textContent = waiting;
  $('stat-printing').textContent = count('printing');
  $('stat-ready').textContent = count('ready');
  $('stat-today').textContent = orders.filter((o) => new Date(o.created_at).toDateString() === today).length;
  document.title = waiting ? `(${waiting}) ${PAGE_TITLE}` : PAGE_TITLE;

  let list = orders.filter(matchesFilter).filter(matchesSearch);
  if (filter === 'active' || ACTIVE.includes(filter)) {
    list = list.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  }

  emptyEl.hidden = list.length > 0;
  bodyEl.innerHTML = list.map(rowHtml).join('');
  flashIds.clear();
}

function rowHtml(o) {
  const finishing = o.finishing && o.finishing.name !== 'None' ? o.finishing.name : null;
  const isBanner = o.product === 'banner';
  const specs = (isBanner
    ? [
      `${Number(o.width_ft)} × ${Number(o.height_ft)} ft`,
      o.material?.name,
      `× ${o.copies}`,
      finishing,
    ]
    : [
      `${o.page_count} pages × ${o.copies}`,
      o.paper?.paper_size,
      o.paper_type?.name,
      COLOUR_LABEL[o.paper?.colour_mode],
      SIDES_LABEL[o.sides],
      finishing,
    ]).filter(Boolean).join(' · ');

  const options = Object.entries(STATUS).map(([value, info]) =>
    `<option value="${value}" ${value === o.status ? 'selected' : ''}>${escapeHtml(info.label)}</option>`).join('');

  const readyMsg = `Hi ${o.customer_name}, your print order ${o.tracking_code} from ${shopName} is ready for pickup. Total: ${formatRM(o.total_price)}.`;
  const waLink = `https://wa.me/${waNumber(o.phone)}?text=${encodeURIComponent(readyMsg)}`;

  return `
    <tr data-id="${o.id}" class="${flashIds.has(o.id) ? 'flash' : ''}">
      <td>
        <div class="code">${escapeHtml(o.tracking_code)}</div>
        <div class="muted small">${formatDate(o.created_at)}</div>
      </td>
      <td>
        <div><strong>${escapeHtml(o.customer_name)}</strong></div>
        <div class="small"><a href="tel:${escapeHtml(o.phone.replace(/[^0-9+]/g, ''))}">${escapeHtml(o.phone)}</a></div>
      </td>
      <td>
        ${isBanner ? '<span class="badge product-banner">Banner</span>' : ''}
        <div class="file-name">${escapeHtml(o.file_name)}</div>
        <div class="specs">${escapeHtml(specs)}</div>
        ${o.notes ? `<div class="specs"><strong>Note:</strong> ${escapeHtml(o.notes)}</div>` : ''}
      </td>
      <td class="num"><strong>${formatRM(o.total_price)}</strong></td>
      <td>
        <div>${statusBadge(o.status)}</div>
        <label class="visually-hidden" for="status-${o.id}">Change status for ${escapeHtml(o.tracking_code)}</label>
        <select id="status-${o.id}" data-action="status">${options}</select>
      </td>
      <td>
        <div class="row-actions">
          ${NEXT_STATUS[o.status] ? `<button type="button" class="btn btn-primary btn-sm" data-action="next">${NEXT_LABEL[o.status]}</button>` : ''}
          ${o.status === 'ready' ? `<a class="btn btn-ghost btn-sm" href="${waLink}" target="_blank" rel="noopener">WhatsApp customer</a>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-action="download">File</button>
        </div>
      </td>
    </tr>`;
}

async function setStatus(order, status) {
  const { error } = await supabase.from('orders').update({ status }).eq('id', order.id);
  if (error) {
    toast('Status not updated: ' + error.message);
    render();
    return;
  }
  order.status = status;
  toast(`${order.tracking_code} → ${STATUS[status].label}`);
  render();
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

bodyEl.addEventListener('click', async (e) => {
  const button = e.target.closest('button[data-action]');
  if (!button) return;
  const order = orders.find((o) => o.id === button.closest('tr').dataset.id);
  if (!order) return;

  button.disabled = true;
  if (button.dataset.action === 'download') {
    await downloadFile(order);
  } else if (button.dataset.action === 'next') {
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
  if (!order) return;
  const status = e.target.value;
  if (status === 'cancelled' && !confirm(`Cancel order ${order.tracking_code}?`)) {
    render();
    return;
  }
  setStatus(order, status);
});

$('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  filter = tab.dataset.filter;
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
  render();
});

searchEl.addEventListener('input', render);
$('refresh-btn').addEventListener('click', loadOrders);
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

function toast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 4000);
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
}

start();
