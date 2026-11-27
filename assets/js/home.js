import { supabase, isConfigured, loadShop, showSetupBanner, formatRM, escapeHtml } from './common.js';

const servicesEl = document.getElementById('services-list');
const priceRowsEl = document.getElementById('price-rows');
const typeRowsEl = document.getElementById('type-rows');
const finishingRowsEl = document.getElementById('finishing-rows');

async function loadServices() {
  const { data, error } = await supabase
    .from('services')
    .select('name, description')
    .eq('is_active', true)
    .order('sort_order');

  if (error) {
    servicesEl.innerHTML = '<p class="alert alert-error">Services could not be loaded.</p>';
    return;
  }
  servicesEl.innerHTML = data.map((s) => `
    <article class="card service-card">
      <h3>${escapeHtml(s.name)}</h3>
      <p>${escapeHtml(s.description)}</p>
    </article>`).join('');
}

async function loadPrices() {
  const [papers, types, finishing] = await Promise.all([
    supabase.from('paper_prices').select('paper_size, colour_mode, price_per_page').eq('is_active', true).order('sort_order'),
    supabase.from('paper_types').select('name, extra_per_page').eq('is_active', true).order('sort_order'),
    supabase.from('finishing_options').select('name, price_per_copy').eq('is_active', true).order('sort_order'),
  ]);

  if (papers.error || types.error || finishing.error) {
    const msg = '<tr><td colspan="3">Prices could not be loaded.</td></tr>';
    priceRowsEl.innerHTML = msg;
    typeRowsEl.innerHTML = msg;
    finishingRowsEl.innerHTML = msg;
    return;
  }

  const bySize = {};
  papers.data.forEach((p) => {
    bySize[p.paper_size] = bySize[p.paper_size] || {};
    bySize[p.paper_size][p.colour_mode] = p.price_per_page;
  });

  priceRowsEl.innerHTML = Object.entries(bySize).map(([size, prices]) => `
    <tr>
      <th scope="row">${escapeHtml(size)}</th>
      <td class="num">${prices.bw != null ? formatRM(prices.bw) : '–'}</td>
      <td class="num">${prices.colour != null ? formatRM(prices.colour) : '–'}</td>
    </tr>`).join('');

  typeRowsEl.innerHTML = types.data.map((t) => `
    <tr>
      <td>${escapeHtml(t.name)}</td>
      <td class="num">${Number(t.extra_per_page) > 0 ? '+' + formatRM(t.extra_per_page) : 'Included'}</td>
    </tr>`).join('');

  finishingRowsEl.innerHTML = finishing.data
    .filter((f) => Number(f.price_per_copy) > 0)
    .map((f) => `
    <tr>
      <td>${escapeHtml(f.name)}</td>
      <td class="num">${formatRM(f.price_per_copy)}</td>
    </tr>`).join('');
}

if (!isConfigured) {
  showSetupBanner();
} else {
  loadShop();
  loadServices();
  loadPrices();
}
