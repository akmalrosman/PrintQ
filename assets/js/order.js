import {
  supabase, isConfigured, loadShop, showSetupBanner, formatRM,
  escapeHtml, BUCKET, COLOUR_LABEL, SIDES_LABEL,
} from './common.js';
import { sizeIcon, colourIcon, sidesIcon, paperTypeIcon, finishingIcon } from './icons.js';

const MAX_FILE_MB = 20;

const SIZE_NOTES = { A5: '14.8 × 21 cm', A4: '21 × 29.7 cm', A3: '29.7 × 42 cm' };

const COLOUR_OPTIONS = [
  { value: 'bw', label: 'Black & white', note: 'Lowest price' },
  { value: 'colour', label: 'Colour', note: 'Full colour' },
];

const SIDES_OPTIONS = [
  { value: 'single', label: 'Single-sided', note: 'One side per sheet' },
  { value: 'double', label: 'Double-sided', note: 'Both sides of sheet' },
];
const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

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
let finishingOptions = [];
let selectedFile = null;

function choiceHtml(name, value, label, note, checked, icon) {
  const extra = note ? `<small>${escapeHtml(note)}</small>` : '';
  return `<label class="choice"><input type="radio" name="${name}" value="${escapeHtml(value)}"${checked ? ' checked' : ''}><span>${icon}${escapeHtml(label)}${extra}</span></label>`;
}

function renderFixedOptions() {
  $('colour-options').innerHTML = COLOUR_OPTIONS
    .map((o, i) => choiceHtml('colour_mode', o.value, o.label, o.note, i === 0, colourIcon(o.value))).join('');
  $('sides-options').innerHTML = SIDES_OPTIONS
    .map((o, i) => choiceHtml('sides', o.value, o.label, o.note, i === 0, sidesIcon(o.value))).join('');
}

async function loadOptions() {
  const [papers, types, finishing] = await Promise.all([
    supabase.from('paper_prices').select('id, paper_size, colour_mode, price_per_page')
      .eq('is_active', true).order('sort_order'),
    supabase.from('paper_types').select('id, name, description, extra_per_page')
      .eq('is_active', true).order('sort_order'),
    supabase.from('finishing_options').select('id, name, description, price_per_copy')
      .eq('is_active', true).order('sort_order'),
  ]);

  if (papers.error || types.error || finishing.error) {
    showError('Print options could not be loaded. Please refresh the page.');
    submitBtn.disabled = true;
    return;
  }

  paperPrices = papers.data;
  paperTypes = types.data;
  finishingOptions = finishing.data;

  const sizes = [...new Set(paperPrices.map((p) => p.paper_size))];
  $('size-options').innerHTML = sizes
    .map((s, i) => choiceHtml('paper_size', s, s, SIZE_NOTES[s] || '', i === 0, sizeIcon(s))).join('');

  $('type-options').innerHTML = paperTypes.map((t, i) => {
    const note = Number(t.extra_per_page) > 0 ? `+${formatRM(t.extra_per_page)} / page` : 'No extra charge';
    return choiceHtml('paper_type', t.id, t.name, note, i === 0, paperTypeIcon(t.name));
  }).join('');

  $('finishing-options').innerHTML = finishingOptions.map((f, i) => {
    const note = Number(f.price_per_copy) > 0 ? `+${formatRM(f.price_per_copy)} / copy` : 'No extra charge';
    return choiceHtml('finishing', f.id, f.name, note, i === 0, finishingIcon(f.name));
  }).join('');

  updateColourAvailability();
  updateSummary();
}

const checkedValue = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value;

function getSelection() {
  const size = checkedValue('paper_size');
  const colour = checkedValue('colour_mode');
  const sides = checkedValue('sides');
  return {
    size,
    colour,
    sides,
    paper: paperPrices.find((p) => p.paper_size === size && p.colour_mode === colour),
    paperType: paperTypes.find((t) => String(t.id) === checkedValue('paper_type')),
    finishing: finishingOptions.find((f) => String(f.id) === checkedValue('finishing')),
    pages: parseInt(pagesInput.value, 10) || 0,
    copies: parseInt(copiesInput.value, 10) || 0,
  };
}

function calculatePrice({ paper, paperType, finishing, pages, copies }) {
  const perPage = (paper ? Number(paper.price_per_page) : 0)
    + (paperType ? Number(paperType.extra_per_page) : 0);
  const printing = paper ? perPage * pages * copies : 0;
  const finishingCost = finishing ? Number(finishing.price_per_copy) * copies : 0;
  return { perPage, printing, finishingCost, total: printing + finishingCost };
}

function updateSummary() {
  const sel = getSelection();
  const price = calculatePrice(sel);
  const pageWord = sel.pages === 1 ? 'page' : 'pages';
  const copyWord = sel.copies === 1 ? 'copy' : 'copies';

  $('sum-paper').textContent = [sel.size, sel.paperType?.name].filter(Boolean).join(' · ') || '–';
  $('sum-colour').textContent = COLOUR_LABEL[sel.colour] || '–';
  $('sum-sides').textContent = SIDES_LABEL[sel.sides] || '–';
  $('sum-printing').textContent = sel.paper
    ? `${sel.pages} ${pageWord} × ${sel.copies} ${copyWord} = ${formatRM(price.printing)}`
    : '–';
  $('sum-finishing').textContent = sel.finishing
    ? `${sel.finishing.name}: ${formatRM(price.finishingCost)}`
    : '–';
  $('sum-total').textContent = formatRM(price.total);
  $('mobile-total-value').textContent = formatRM(price.total);
  $('type-help').textContent = sel.paperType?.description || '';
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

async function handleFile(file) {
  hideError();
  if (!file) return;

  const ext = fileExtension(file.name);
  if (!MIME_BY_EXT[ext]) {
    showError('This file type is not supported. Please upload a PDF, Word, PowerPoint, JPG or PNG file.');
    clearFile();
    return;
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    showError(`This file is larger than ${MAX_FILE_MB} MB. Please compress it or contact the shop.`);
    clearFile();
    return;
  }

  selectedFile = file;
  $('file-name').textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
  $('file-chip').hidden = false;
  dropzone.hidden = true;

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

  const problems = [
    [!selectedFile, fileInput, 'Please upload the file you want printed.'],
    [sel.pages < 1 || sel.pages > 2000, pagesInput, 'Number of pages must be between 1 and 2000.'],
    [sel.copies < 1 || sel.copies > 500, copiesInput, 'Number of copies must be between 1 and 500.'],
    [!sel.paper || !sel.paperType, $('size-options'), 'Please choose a paper size, type and colour.'],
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
    const { data: result, error } = await supabase.rpc('submit_order', {
      p_customer_name: data.name,
      p_phone: data.phone,
      p_email: '',
      p_file_path: path,
      p_file_name: selectedFile.name,
      p_page_count: data.pages,
      p_copies: data.copies,
      p_paper_price_id: data.paper.id,
      p_paper_type_id: data.paperType.id,
      p_sides: data.sides,
      p_finishing_id: data.finishing ? data.finishing.id : null,
      p_notes: $('notes').value.trim(),
    });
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
  $('success-track').href = `track.html?code=${encodeURIComponent(code)}`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

['input', 'change'].forEach((type) => form.addEventListener(type, (e) => {
  if (e.target.name === 'paper_size') updateColourAvailability();
  if (e.target !== fileInput) updateSummary();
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

renderFixedOptions();

if (!isConfigured) {
  showSetupBanner();
  submitBtn.disabled = true;
} else {
  loadShop();
  loadOptions();
}
