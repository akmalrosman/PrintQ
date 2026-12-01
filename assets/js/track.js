import {
  supabase, isConfigured, loadShop, showSetupBanner, formatRM, formatDate,
  escapeHtml, statusBadge, STATUS, STATUS_FLOW, COLOUR_LABEL, SIDES_LABEL,
} from './common.js';

const REFRESH_SECONDS = 15;

const form = document.getElementById('track-form');
const codeInput = document.getElementById('code');
const trackBtn = document.getElementById('track-btn');
const messageEl = document.getElementById('track-message');
const resultEl = document.getElementById('track-result');

let refreshTimer = null;
let currentCode = null;

function normaliseCode(value) {
  const clean = value.toUpperCase().replace(/\s+/g, '');
  const match = clean.match(/PQ-?([A-Z0-9]{6})/);
  if (match) return 'PQ-' + match[1];
  if (/^[A-Z0-9]{6}$/.test(clean)) return 'PQ-' + clean;
  return clean;
}

function showMessage(html, type = 'info') {
  messageEl.innerHTML = html ? `<div class="alert alert-${type}">${html}</div>` : '';
}

async function track(code, { silent = false } = {}) {
  if (!silent) {
    trackBtn.disabled = true;
    trackBtn.textContent = 'Checking…';
    showMessage('');
  }

  const { data, error } = await supabase.rpc('track_order', { p_code: code });

  trackBtn.disabled = false;
  trackBtn.textContent = 'Track order';

  if (error) {
    if (!silent) showMessage('We could not check your order right now. Please try again.', 'error');
    return;
  }
  if (!data) {
    stopRefresh();
    resultEl.hidden = true;
    showMessage(`No order found for <strong>${escapeHtml(code)}</strong>. Please check the code and try again.`, 'warning');
    return;
  }

  currentCode = code;
  render(data);
  history.replaceState(null, '', `?code=${encodeURIComponent(code)}`);

  const finished = data.status === 'collected' || data.status === 'cancelled';
  if (finished) stopRefresh(); else startRefresh();
}

const timeFmt = new Intl.DateTimeFormat('en-MY', { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('en-MY', { day: 'numeric', month: 'short' });

function shortTime(value) {
  const date = new Date(value);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay ? timeFmt.format(date) : `${dayFmt.format(date)}, ${timeFmt.format(date)}`;
}

function queueHtml(order) {
  if (order.queue_position == null) return '';
  const position = Number(order.queue_position);
  const minutes = Number(order.minutes_per_order) || 10;
  const ready = new Date(Date.now() + position * minutes * 60000);
  ready.setMinutes(Math.ceil(ready.getMinutes() / 5) * 5, 0, 0);

  const first = order.status === 'printing'
    ? '<span class="label">Right now</span><strong>Being printed</strong>'
    : `<span class="label">Queue position</span><strong>#${position}</strong>`;

  return `
    <div class="queue-box">
      <div>${first}</div>
      <div><span class="label">Estimated ready</span><strong>around ${timeFmt.format(ready)}</strong></div>
    </div>
    <p class="small muted no-margin">Estimate based on the current queue during opening hours.</p>`;
}

function render(order) {
  const info = STATUS[order.status] || { label: order.status, message: '' };
  const currentIndex = STATUS_FLOW.indexOf(order.status);
  const stepTimes = {};
  (order.history || []).forEach((h) => { stepTimes[h.status] = h.changed_at; });

  const stepper = order.status === 'cancelled'
    ? ''
    : `<ol class="stepper" aria-label="Order progress">
        ${STATUS_FLOW.map((s, i) => {
          const state = i < currentIndex || (i === currentIndex && s === 'collected')
            ? 'done' : i === currentIndex ? 'current' : '';
          const mark = state === 'done' ? '✓' : i + 1;
          const aria = state === 'current' ? ' aria-current="step"' : '';
          const time = state && stepTimes[s]
            ? `<time class="step-time" datetime="${escapeHtml(stepTimes[s])}">${shortTime(stepTimes[s])}</time>`
            : '';
          return `<li class="${state}"${aria}><span class="dot" aria-hidden="true">${mark}</span>${escapeHtml(STATUS[s].label)}${time}</li>`;
        }).join('')}
      </ol>`;

  const historyItems = (order.history || []).slice().reverse().map((h) => `
    <li>${statusBadge(h.status)}<time datetime="${escapeHtml(h.changed_at)}">${formatDate(h.changed_at)}</time></li>
  `).join('');

  const finishing = order.finishing && order.finishing !== 'None' ? order.finishing : 'No finishing';
  const details = order.product === 'banner'
    ? [
      ['Product', 'Banner'],
      ['Size', `${Number(order.width_ft)} × ${Number(order.height_ft)} ft`],
      ['Material', order.material],
      ['Quantity', order.copies],
    ]
    : [
      ['Pages × copies', `${order.page_count} × ${order.copies}`],
      ['Paper', [order.paper_size, order.paper_type, COLOUR_LABEL[order.colour_mode]].filter(Boolean).join(' · ')],
      ['Sides', SIDES_LABEL[order.sides] || order.sides],
    ];
  const detailRows = [['File', order.file_name], ...details, ['Finishing', finishing]]
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');

  resultEl.innerHTML = `
    <section class="card" aria-labelledby="result-code">
      <div class="track-head">
        <p class="code" id="result-code">${escapeHtml(order.tracking_code)}</p>
        ${statusBadge(order.status)}
      </div>
      ${stepper}
      <p class="status-message">${escapeHtml(info.message)}</p>
      ${queueHtml(order)}
      ${order.status === 'collected' || order.status === 'cancelled' ? '' : `
        <p class="refresh-note"><span class="live-dot" aria-hidden="true"></span>
        Updates automatically. Last checked ${timeFmt.format(new Date())}.</p>`}
    </section>

    <section class="card" aria-labelledby="details-title">
      <h2 id="details-title" class="card-title">Order details</h2>
      <dl class="details-grid">
        ${detailRows}
        <div><dt>Total (pay at pickup)</dt><dd>${formatRM(order.total_price)}</dd></div>
        <div><dt>Ordered</dt><dd>${formatDate(order.created_at)}</dd></div>
      </dl>
    </section>

    ${order.status !== 'cancelled' ? '' : `
    <section class="card" aria-labelledby="history-title">
      <h2 id="history-title" class="card-title">Status history</h2>
      <ul class="timeline">${historyItems}</ul>
    </section>`}`;
  resultEl.hidden = false;
}

function startRefresh() {
  stopRefresh();
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && currentCode) track(currentCode, { silent: true });
  }, REFRESH_SECONDS * 1000);
}

function stopRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = null;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = normaliseCode(codeInput.value);
  if (!/^PQ-[A-Z0-9]{6}$/.test(code)) {
    showMessage('Tracking codes look like <strong>PQ-7K3M9X</strong>. Please check your code.', 'warning');
    codeInput.setAttribute('aria-invalid', 'true');
    return;
  }
  codeInput.removeAttribute('aria-invalid');
  codeInput.value = code;
  track(code);
});

if (!isConfigured) {
  showSetupBanner();
  trackBtn.disabled = true;
} else {
  loadShop();
  const fromUrl = new URLSearchParams(location.search).get('code');
  if (fromUrl) {
    codeInput.value = normaliseCode(fromUrl);
    track(codeInput.value);
  } else {
    codeInput.focus();
  }
}
