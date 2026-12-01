import {
  supabase, isConfigured, loadShop, showSetupBanner, formatRM,
  escapeHtml, BUCKET, COLOUR_LABEL, SIDES_LABEL,
} from './common.js';
import {
  sizeIcon, colourIcon, sidesIcon, paperTypeIcon, finishingIcon,
  productIcon, bannerSizeIcon, bannerMaterialIcon, bannerFinishingIcon,
} from './icons.js';

const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const QRCODE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';

const MIME_BY_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

const PRODUCTS = {
  document: {
    label: 'Documents',
    note: 'Notes, reports, posters',
    exts: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png'],
    maxMb: 20,
    typesText: 'PDF, Word, PowerPoint, JPG or PNG · max 20 MB',
  },
  banner: {
    label: 'Banner',
    note: 'Vinyl or canvas, any size',
    exts: ['pdf', 'jpg', 'jpeg', 'png'],
    maxMb: 50,
    typesText: 'High-resolution PDF, JPG or PNG · max 50 MB',
  },
};

const BANNER_SIZES = [
  { width: 5, height: 2 },
  { width: 6, height: 3 },
  { width: 8, height: 4 },
];

const SIZE_NOTES = { A5: '14.8 × 21 cm', A4: '21 × 29.7 cm', A3: '29.7 × 42 cm' };

const COLOUR_OPTIONS = [
  { value: 'bw', label: 'Black & white', note: 'Lowest price' },
  { value: 'colour', label: 'Colour', note: 'Full colour' },
];

const SIDES_OPTIONS = [
  { value: 'single', label: 'Single-sided', note: 'One side per sheet' },
  { value: 'double', label: 'Double-sided', note: 'Both sides of sheet' },
];

const $ = (id) => document.getElementById(id);
const form = $('order-form');
const fileInput = $('file');
const dropzone = $('dropzone');
const pagesInput = $('pages');
const pagesHint = $('pages-hint');
const copiesInput = $('copies');
const formError = $('form-error');
const submitBtn = $('submit-btn');
const defaultPagesHint = pagesHint.textContent;

let paperPrices = [];
let paperTypes = [];
let bannerMaterials = [];
let finishingOptions = [];
let selectedFile = null;

const checkedValue = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value;
const currentProduct = () => checkedValue('product') || 'document';
const feet = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const roundTenth = (n) => Math.round(n * 10) / 10;

function choiceHtml(name, value, label, note, checked, icon) {
  const extra = note ? `<small>${escapeHtml(note)}</small>` : '';
  return `<label class="choice"><input type="radio" name="${name}" value="${escapeHtml(value)}"${checked ? ' checked' : ''}><span>${icon}${escapeHtml(label)}${extra}</span></label>`;
}

function renderFixedOptions(product) {
  $('product-options').innerHTML = Object.entries(PRODUCTS)
    .map(([key, p]) => choiceHtml('product', key, p.label, p.note, key === product, productIcon(key))).join('');

  $('colour-options').innerHTML = COLOUR_OPTIONS
    .map((o, i) => choiceHtml('colour_mode', o.value, o.label, o.note, i === 0, colourIcon(o.value))).join('');

  $('sides-options').innerHTML = SIDES_OPTIONS
    .map((o, i) => choiceHtml('sides', o.value, o.label, o.note, i === 0, sidesIcon(o.value))).join('');

  $('banner-size-options').innerHTML = BANNER_SIZES.map((s, i) => {
    const value = `${s.width}x${s.height}`;
    return choiceHtml('banner_size', value, `${s.width} × ${s.height} ft`, `${s.width * s.height} sq ft`,
      i === 1, bannerSizeIcon(s.width, s.height));
  }).join('') + choiceHtml('banner_size', 'custom', 'Custom size', 'Enter your own', false, bannerSizeIcon());
}

async function loadOptions() {
  const [papers, types, materials, finishing] = await Promise.all([
    supabase.from('paper_prices').select('id, paper_size, colour_mode, price_per_page')
      .eq('is_active', true).order('sort_order'),
    supabase.from('paper_types').select('id, name, description, extra_per_page')
      .eq('is_active', true).order('sort_order'),
    supabase.from('banner_materials').select('id, name, description, price_per_sqft')
      .eq('is_active', true).order('sort_order'),
    supabase.from('finishing_options').select('id, product, name, description, price_per_copy')
      .eq('is_active', true).order('sort_order'),
  ]);

  if (papers.error || types.error || materials.error || finishing.error) {
    showError('Print options could not be loaded. Please refresh the page.');
    submitBtn.disabled = true;
    return;
  }

  paperPrices = papers.data;
  paperTypes = types.data;
  bannerMaterials = materials.data;
  finishingOptions = finishing.data;

  const sizes = [...new Set(paperPrices.map((p) => p.paper_size))];
  $('size-options').innerHTML = sizes
    .map((s, i) => choiceHtml('paper_size', s, s, SIZE_NOTES[s] || '', i === 0, sizeIcon(s))).join('');

  $('type-options').innerHTML = paperTypes.map((t, i) => {
    const note = Number(t.extra_per_page) > 0 ? `+${formatRM(t.extra_per_page)} / page` : 'No extra charge';
    return choiceHtml('paper_type', t.id, t.name, note, i === 0, paperTypeIcon(t.name));
  }).join('');

  $('material-options').innerHTML = bannerMaterials.map((m, i) =>
    choiceHtml('material', m.id, m.name, `${formatRM(m.price_per_sqft)} / sq ft`, i === 0, bannerMaterialIcon(m.name))).join('');

  updateColourAvailability();
  applyProduct();
}

function renderFinishing(product) {
  const icon = product === 'banner' ? bannerFinishingIcon : finishingIcon;
  $('finishing-options').innerHTML = finishingOptions
    .filter((f) => f.product === product)
    .map((f, i) => {
      const note = Number(f.price_per_copy) > 0
        ? `+${formatRM(f.price_per_copy)} / ${product === 'banner' ? 'banner' : 'copy'}`
        : 'No extra charge';
      return choiceHtml('finishing', f.id, f.name, note, i === 0, icon(f.name));
    }).join('');
}

function applyProduct() {
  const product = currentProduct();
  const config = PRODUCTS[product];
  const isBanner = product === 'banner';

  $('document-options').hidden = isBanner;
  $('banner-options').hidden = !isBanner;
  $('pages-field').hidden = isBanner;
  pagesHint.hidden = isBanner;
  $('copies-label').textContent = isBanner ? 'Quantity' : 'Copies';
  $('file-types').textContent = config.typesText;
  fileInput.accept = config.exts.map((e) => '.' + e).join(',');

  renderFinishing(product);
  updateBannerCustom();
  updateSummary();
}

function updateBannerCustom() {
  $('banner-custom').hidden = checkedValue('banner_size') !== 'custom';
}

function getSelection() {
  const product = currentProduct();
  const finishing = finishingOptions.find((f) => f.product === product && String(f.id) === checkedValue('finishing'));
  const copies = parseInt(copiesInput.value, 10) || 0;

  if (product === 'banner') {
    const size = checkedValue('banner_size');
    const [width, height] = size === 'custom'
      ? [parseFloat($('banner-width').value) || 0, parseFloat($('banner-height').value) || 0]
      : size.split('x').map(Number);
    return {
      product,
      width: roundTenth(width),
      height: roundTenth(height),
      material: bannerMaterials.find((m) => String(m.id) === checkedValue('material')),
      finishing,
      copies,
    };
  }

  const size = checkedValue('paper_size');
  const colour = checkedValue('colour_mode');
  return {
    product,
    size,
    colour,
    sides: checkedValue('sides'),
    paper: paperPrices.find((p) => p.paper_size === size && p.colour_mode === colour),
    paperType: paperTypes.find((t) => String(t.id) === checkedValue('paper_type')),
    finishing,
    pages: parseInt(pagesInput.value, 10) || 0,
    copies,
  };
}

function calculatePrice(sel) {
  const finishingCost = sel.finishing ? Number(sel.finishing.price_per_copy) * sel.copies : 0;

  if (sel.product === 'banner') {
    const area = sel.width * sel.height;
    const printing = sel.material ? area * Number(sel.material.price_per_sqft) * sel.copies : 0;
    return { area, printing, finishingCost, total: printing + finishingCost };
  }

  const perPage = (sel.paper ? Number(sel.paper.price_per_page) : 0)
    + (sel.paperType ? Number(sel.paperType.extra_per_page) : 0);
  const printing = sel.paper ? perPage * sel.pages * sel.copies : 0;
  return { perPage, printing, finishingCost, total: printing + finishingCost };
}

function plural(n, word, many = word + 's') {
  return `${n} ${n === 1 ? word : many}`;
}

function updateSummary() {
  const sel = getSelection();
  const price = calculatePrice(sel);
  const finishingText = sel.finishing ? `${sel.finishing.name}: ${formatRM(price.finishingCost)}` : '–';
  let rows;

  if (sel.product === 'banner') {
    rows = [
      ['Size', sel.width && sel.height ? `${feet(sel.width)} × ${feet(sel.height)} ft (${feet(roundTenth(price.area))} sq ft)` : '–'],
      ['Material', sel.material?.name || '–'],
      ['Printing', sel.material
        ? `${feet(roundTenth(price.area))} sq ft × ${plural(sel.copies, 'banner')} = ${formatRM(price.printing)}`
        : '–'],
      ['Finishing', finishingText],
    ];
  } else {
    rows = [
      ['Paper', [sel.size, sel.paperType?.name].filter(Boolean).join(' · ') || '–'],
      ['Colour', COLOUR_LABEL[sel.colour] || '–'],
      ['Sides', SIDES_LABEL[sel.sides] || '–'],
      ['Printing', sel.paper
        ? `${plural(sel.pages, 'page')} × ${plural(sel.copies, 'copy', 'copies')} = ${formatRM(price.printing)}`
        : '–'],
      ['Finishing', finishingText],
    ];
  }

  $('summary-list').innerHTML = rows
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
  $('sum-total').textContent = formatRM(price.total);
  $('mobile-total-value').textContent = formatRM(price.total);
  $('type-help').textContent = sel.paperType?.description || '';
  $('material-help').textContent = sel.material?.description || '';
  $('finishing-help').textContent = sel.finishing?.description || '';
}

function updateColourAvailability() {
  const size = checkedValue('paper_size');
  form.querySelectorAll('input[name="colour_mode"]').forEach((radio) => {
    radio.disabled = !paperPrices.some((p) => p.paper_size === size && p.colour_mode === radio.value);
  });
  const checked = form.querySelector('input[name="colour_mode"]:checked');
  if (!checked || checked.disabled) {
    const firstEnabled = form.querySelector('input[name="colour_mode"]:not(:disabled)');
    if (firstEnabled) firstEnabled.checked = true;
  }
}

function fileExtension(name) {
  return (name.split('.').pop() || '').toLowerCase();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

async function countPdfPages(file) {
  if (!window.pdfjsLib) await loadScript(PDFJS_URL);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  return pdf.numPages;
}

function fileProblem(file) {
  const config = PRODUCTS[currentProduct()];
  if (!config.exts.includes(fileExtension(file.name))) {
    return `This file type can't be used here. Please upload: ${config.typesText}.`;
  }
  if (file.size > config.maxMb * 1024 * 1024) {
    return `This file is larger than ${config.maxMb} MB. Please compress it or contact the shop.`;
  }
  return null;
}

async function handleFile(file) {
  hideError();
  if (!file) return;

  const problem = fileProblem(file);
  if (problem) {
    showError(problem);
    clearFile();
    return;
  }

  selectedFile = file;
  $('file-name').textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
  $('file-chip').hidden = false;
  dropzone.hidden = true;

  if (currentProduct() !== 'document') return;

  const ext = fileExtension(file.name);
  if (ext === 'pdf') {
    pagesHint.textContent = 'Counting pages…';
    try {
      const count = await countPdfPages(file);
      pagesInput.value = count;
      pagesHint.textContent = `${count} page${count === 1 ? '' : 's'} found in your PDF.`;
    } catch (err) {
      console.warn('PDF page count failed', err);
      pagesHint.textContent = "Couldn't count the pages. Please enter the number of pages.";
    }
  } else if (['jpg', 'jpeg', 'png'].includes(ext)) {
    pagesInput.value = 1;
    pagesHint.textContent = 'Images are printed as 1 page.';
  } else {
    pagesHint.textContent = 'Please enter the number of pages in your document.';
    pagesInput.focus();
  }
  updateSummary();
}

function clearFile() {
  selectedFile = null;
  fileInput.value = '';
  $('file-chip').hidden = true;
  dropzone.hidden = false;
  pagesHint.textContent = defaultPagesHint;
}

function showError(message) {
  formError.textContent = message;
  formError.hidden = false;
  formError.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function hideError() {
  formError.hidden = true;
}

function validate() {
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  const sel = getSelection();
  const name = $('name').value.trim();
  const phone = $('phone').value.trim();
  const isBanner = sel.product === 'banner';
  const outOfRange = (n) => n < 1 || n > 50;

  const problems = [
    [!selectedFile, fileInput, 'Please upload the file you want printed.'],
    [selectedFile && fileProblem(selectedFile), fileInput, selectedFile && fileProblem(selectedFile)],
    [!isBanner && (sel.pages < 1 || sel.pages > 2000), pagesInput, 'Number of pages must be between 1 and 2000.'],
    [sel.copies < 1 || sel.copies > 500, copiesInput, 'Quantity must be between 1 and 500.'],
    [!isBanner && (!sel.paper || !sel.paperType), $('size-options'), 'Please choose a paper size, type and colour.'],
    [isBanner && outOfRange(sel.width), $('banner-width'), 'Banner width must be between 1 and 50 feet.'],
    [isBanner && outOfRange(sel.height), $('banner-height'), 'Banner height must be between 1 and 50 feet.'],
    [isBanner && !sel.material, $('material-options'), 'Please choose a banner material.'],
    [name.length < 2, $('name'), 'Please enter your name.'],
    [!/^[0-9+ -]{9,15}$/.test(phone), $('phone'), 'Please enter a valid phone number, e.g. 012-345 6789.'],
  ];

  const failed = problems.find(([isBad]) => isBad);
  if (failed) {
    const [, field, message] = failed;
    field.setAttribute('aria-invalid', 'true');
    showError(message);
    if (field.focus) field.focus({ preventScroll: true });
    return null;
  }
  return { ...sel, name, phone };
}

function safeFileName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
}

function orderRequest(data, path) {
  const common = {
    p_customer_name: data.name,
    p_phone: data.phone,
    p_file_path: path,
    p_file_name: selectedFile.name,
    p_copies: data.copies,
    p_finishing_id: data.finishing ? data.finishing.id : null,
    p_notes: $('notes').value.trim(),
  };

  if (data.product === 'banner') {
    return ['submit_banner_order', {
      ...common,
      p_width_ft: data.width,
      p_height_ft: data.height,
      p_material_id: data.material.id,
    }];
  }

  return ['submit_order', {
    ...common,
    p_email: '',
    p_page_count: data.pages,
    p_paper_price_id: data.paper.id,
    p_paper_type_id: data.paperType.id,
    p_sides: data.sides,
  }];
}

async function submitOrder(event) {
  event.preventDefault();
  hideError();
  const data = validate();
  if (!data) return;

  submitBtn.disabled = true;
  submitBtn.textContent = 'Uploading file…';

  try {
    const ext = fileExtension(selectedFile.name);
    const path = `orders/${crypto.randomUUID()}-${safeFileName(selectedFile.name)}`;
    const upload = await supabase.storage.from(BUCKET).upload(path, selectedFile, {
      contentType: MIME_BY_EXT[ext],
      upsert: false,
    });
    if (upload.error) throw new Error('File upload failed: ' + upload.error.message);

    submitBtn.textContent = 'Submitting order…';
    const [fn, params] = orderRequest(data, path);
    const { data: result, error } = await supabase.rpc(fn, params);
    if (error) throw new Error(error.message);

    showSuccess(result.tracking_code, result.total_price);
  } catch (err) {
    console.error(err);
    showError(err.message || 'Something went wrong. Please try again.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit order';
  }
}

function showSuccess(code, total) {
  $('order-view').hidden = true;
  $('mobile-total').hidden = true;
  document.querySelector('.page-head').hidden = true;
  $('success-view').hidden = false;
  $('main').classList.add('is-success');
  $('success-code').textContent = code;
  $('success-total').textContent = formatRM(total);

  const trackUrl = new URL(`track.html?code=${encodeURIComponent(code)}`, location.href).href;
  const message = `PrintQ order ${code}\nTrack it here:\n${trackUrl}\nTotal to pay at pickup: ${formatRM(total)}`;
  $('success-track').href = trackUrl;
  $('success-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(message)}`;
  showQrCode(trackUrl);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function showQrCode(url) {
  try {
    if (!window.qrcode) await loadScript(QRCODE_URL);
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('qr-code').innerHTML = qr.createSvgTag(4, 8);
    $('qr-box').hidden = false;
  } catch (err) {
    console.warn('QR code could not be created', err);
  }
}

['input', 'change'].forEach((type) => form.addEventListener(type, (e) => {
  if (e.target === fileInput) return;
  if (e.target.name === 'product') {
    hideError();
    applyProduct();
    return;
  }
  if (e.target.name === 'paper_size') updateColourAvailability();
  if (e.target.name === 'banner_size') updateBannerCustom();
  updateSummary();
}));

fileInput.addEventListener('change', () => handleFile(fileInput.files[0]));
$('file-clear').addEventListener('click', () => {
  clearFile();
  fileInput.click();
});

['dragenter', 'dragover'].forEach((t) => dropzone.addEventListener(t, () => dropzone.classList.add('dragover')));
['dragleave', 'drop'].forEach((t) => dropzone.addEventListener(t, () => dropzone.classList.remove('dragover')));

form.addEventListener('submit', submitOrder);

$('copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('success-code').textContent);
    $('copy-code').textContent = 'Copied!';
  } catch {
    $('copy-code').textContent = 'Select & copy';
  }
});

const startProduct = new URLSearchParams(location.search).get('type') === 'banner' ? 'banner' : 'document';
renderFixedOptions(startProduct);
applyProduct();

if (!isConfigured) {
  showSetupBanner();
  submitBtn.disabled = true;
} else {
  loadShop();
  loadOptions();
}
