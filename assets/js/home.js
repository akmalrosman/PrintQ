import { supabase, isConfigured, loadShop, showSetupBanner, formatRM, escapeHtml } from './common.js';
import { productIcon } from './icons.js';

const $ = (id) => document.getElementById(id);

document.querySelectorAll('[data-icon]').forEach((el) => {
  el.innerHTML = productIcon(el.dataset.icon);
});

function setPrice(key, amount) {
  document.querySelectorAll(`[data-price="${key}"]`).forEach((el) => {
    el.textContent = amount == null ? '–' : formatRM(amount);
  });
}

const minOf = (rows, field) => {
  const values = rows.map((r) => Number(r[field])).filter((n) => n > 0);
  return values.length ? Math.min(...values) : null;
};

const priceRow = (name, value) => `
  <tr>
    <th scope="row">${escapeHtml(name)}</th>
    <td class="num">${value}</td>
  </tr>`;

async function loadServices() {
  const { data, error } = await supabase
    .from('services')
    .select('name')
    .eq('is_active', true)
    .order('sort_order');

  if (error) return;
  $('services-list').innerHTML = data.map((s) => `<li>${escapeHtml(s.name)}</li>`).join('');
}

async function loadPrices() {
  const [papers, types, materials, finishing] = await Promise.all([
    supabase.from('paper_prices').select('paper_size, colour_mode, price_per_page').eq('is_active', true).order('sort_order'),
    supabase.from('paper_types').select('name, extra_per_page').eq('is_active', true).order('sort_order'),
    supabase.from('banner_materials').select('name, price_per_sqft').eq('is_active', true).order('sort_order'),
    supabase.from('finishing_options').select('product, name, price_per_copy').eq('is_active', true).order('sort_order'),
  ]);

  if (papers.error || types.error || materials.error || finishing.error) {
    document.querySelector('.price-details').hidden = true;
    return;
  }

  const docFinishing = finishing.data.filter((f) => f.product === 'document');
  const bannerFinishing = finishing.data.filter((f) => f.product === 'banner');
  const bannerFrom = minOf(materials.data, 'price_per_sqft');

  setPrice('doc-from', minOf(papers.data, 'price_per_page'));
  setPrice('doc-colour', minOf(papers.data.filter((p) => p.colour_mode === 'colour'), 'price_per_page'));
  setPrice('doc-finishing', minOf(docFinishing, 'price_per_copy'));
  setPrice('banner-from', bannerFrom);
  setPrice('banner-example', bannerFrom == null ? null : bannerFrom * 18);

  const bySize = {};
  papers.data.forEach((p) => {
    bySize[p.paper_size] = bySize[p.paper_size] || {};
    bySize[p.paper_size][p.colour_mode] = p.price_per_page;
  });
  $('price-rows').innerHTML = Object.entries(bySize).map(([size, prices]) => `
    <tr>
      <th scope="row">${escapeHtml(size)}</th>
      <td class="num">${prices.bw != null ? formatRM(prices.bw) : '–'}</td>
      <td class="num">${prices.colour != null ? formatRM(prices.colour) : '–'}</td>
    </tr>`).join('');

  $('type-rows').innerHTML = types.data
    .map((t) => priceRow(t.name, Number(t.extra_per_page) > 0 ? '+' + formatRM(t.extra_per_page) : 'Included')).join('');

  const paidRows = (rows) => rows
    .filter((f) => Number(f.price_per_copy) > 0)
    .map((f) => priceRow(f.name, formatRM(f.price_per_copy))).join('');
  $('finishing-rows').innerHTML = paidRows(docFinishing);
  $('banner-finishing-rows').innerHTML = paidRows(bannerFinishing);
  $('material-rows').innerHTML = materials.data.map((m) => priceRow(m.name, formatRM(m.price_per_sqft))).join('');
}

if (!isConfigured) {
  showSetupBanner();
} else {
  loadShop();
  loadServices();
  loadPrices();
}
