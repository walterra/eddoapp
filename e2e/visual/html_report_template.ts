import type { HtmlEntry, HtmlImage } from './html_report';
import type { VisualReport } from './types';

const STATUSES = [
  'passed',
  'different',
  'missing-baseline',
  'removed-test',
  'test-failed',
  'no-screens',
] as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function imageTag(image: HtmlImage | undefined, label: string): string {
  if (!image) return `<div class="missing">${escapeHtml(label)} image unavailable</div>`;
  const url = escapeHtml(image.url);
  return `<a href="${url}" target="_blank" rel="noreferrer"><img src="${url}" alt="${escapeHtml(label)}" loading="lazy" decoding="async"></a>`;
}

function sideBySide(entry: HtmlEntry): string {
  const { test } = entry;
  return `<div class="view view-side">
    <figure><figcaption>Baseline</figcaption>${imageTag(entry.baseline, `Baseline: ${test.title}`)}</figure>
    <figure><figcaption>PR rendering</figcaption>${imageTag(entry.current, `PR rendering: ${test.title}`)}</figure>
  </div>`;
}

function overlay(entry: HtmlEntry): string {
  if (!entry.baseline || !entry.current) {
    return '<div class="view view-overlay"><div class="missing">Both images are required for the overlay</div></div>';
  }
  const baselineUrl = escapeHtml(entry.baseline.url);
  const currentUrl = escapeHtml(entry.current.url);
  const dimensions = `${entry.current.width} / ${entry.current.height}`;
  const note =
    entry.baseline.width === entry.current.width && entry.baseline.height === entry.current.height
      ? ''
      : '<p class="note">Images have different dimensions; the overlay is centered.</p>';
  return `<div class="view view-overlay">
    <div class="overlay-view">
      <div class="overlay" style="aspect-ratio:${dimensions}">
        <img class="overlay-base" src="${baselineUrl}" alt="Baseline overlay" loading="lazy" decoding="async">
        <img class="overlay-current" src="${currentUrl}" alt="PR rendering overlay" loading="lazy" decoding="async">
      </div>
      <label>Reveal PR rendering <input type="range" min="0" max="100" value="50" data-overlay-slider> <output>50%</output></label>
    </div>${note}
  </div>`;
}

function diffView(entry: HtmlEntry): string {
  return `<div class="view view-diff">${imageTag(entry.diff, `Pixel diff: ${entry.test.title}`)}</div>`;
}

function card(entry: HtmlEntry): string {
  const { test } = entry;
  const details =
    test.differentPixels === undefined
      ? (test.message ?? '')
      : `${test.differentPixels} different pixels`;
  const search = `${test.file} ${test.title} ${test.status}`.toLowerCase();
  return `<article class="card" data-test-card data-status="${escapeHtml(test.status)}" data-search="${escapeHtml(search)}">
    <div class="card-header"><div><h2>${escapeHtml(test.title)}</h2><p>${escapeHtml(test.file)}</p></div><span class="status">${escapeHtml(test.status)}</span></div>
    ${details ? `<p class="details">${escapeHtml(details)}</p>` : ''}
    ${sideBySide(entry)}${overlay(entry)}${diffView(entry)}
  </article>`;
}

function summaryItem(label: string, value: number): string {
  return `<div class="summary-item"><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(label)}</span></div>`;
}

function summary(report: VisualReport): string {
  return `<section class="summary" aria-label="Visual regression summary">
    ${summaryItem('Passed', report.summary.passed)}
    ${summaryItem('Different', report.summary.different)}
    ${summaryItem('Missing baseline', report.summary.missingBaseline)}
    ${summaryItem('Removed tests', report.summary.removedTests)}
    ${summaryItem('Failed tests', report.summary.failedTests)}
    ${summaryItem('No screens', report.summary.noScreens)}
  </section>`;
}

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #f3f4f6; color: #111827; font-family: Inter, system-ui, sans-serif; }
  header { position: sticky; top: 0; z-index: 2; padding: 16px 24px; background: #111827; color: white; }
  h1 { margin: 0 0 12px; font-size: 22px; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button, input, select { font: inherit; }
  button { padding: 7px 11px; border: 1px solid #6b7280; border-radius: 6px; background: white; color: #111827; cursor: pointer; }
  button.active { background: #dbeafe; border-color: #2563eb; }
  input, select { padding: 7px; border: 1px solid #9ca3af; border-radius: 6px; }
  main { padding: 20px 24px; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-bottom: 16px; }
  .summary-item { padding: 12px; background: white; border-radius: 8px; }
  .summary-item strong, .summary-item span { display: block; }
  .summary-item strong { font-size: 22px; }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
  .filters input { flex: 1; min-width: 220px; }
  .card { margin-bottom: 18px; padding: 16px; background: white; border-radius: 8px; }
  .card-header { display: flex; justify-content: space-between; gap: 12px; }
  .card h2 { margin: 0; font-size: 17px; }
  .card p { margin: 4px 0; color: #4b5563; }
  .status { height: fit-content; padding: 4px 8px; border-radius: 5px; background: #e5e7eb; font-size: 12px; }
  [data-status="different"] .status, [data-status="missing-baseline"] .status, [data-status="removed-test"] .status, [data-status="test-failed"] .status { background: #fee2e2; color: #991b1b; }
  [data-status="passed"] .status { background: #dcfce7; color: #166534; }
  .details { font-weight: 600; }
  .view { display: none; }
  body[data-view="side"] .view-side { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 12px; }
  body[data-view="overlay"] .view-overlay, body[data-view="diff"] .view-diff { display: block; }
  figure { margin: 0; min-width: 0; }
  figcaption { margin-bottom: 6px; font-weight: 600; }
  figure img, .view-diff img { display: block; width: 100%; max-height: 70vh; object-fit: contain; background: white; }
  .missing { padding: 24px; color: #6b7280; background: #f9fafb; border: 1px dashed #d1d5db; }
  .overlay-view { --reveal: 50%; }
  .overlay { position: relative; width: 100%; max-width: 1200px; overflow: hidden; background: white; border: 1px solid #d1d5db; }
  .overlay img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .overlay-current { clip-path: inset(0 calc(100% - var(--reveal)) 0 0); }
  .overlay-view label { display: block; margin-top: 10px; }
  .overlay-view input { width: min(500px, 80%); vertical-align: middle; }
  .note { color: #6b7280; font-size: 13px; }
  [hidden] { display: none !important; }
`;

const SCRIPT = `
  const cards = Array.from(document.querySelectorAll('[data-test-card]'));
  const search = document.querySelector('#search');
  const status = document.querySelector('#status-filter');
  function filterCards() {
    const query = search.value.trim().toLowerCase();
    cards.forEach(card => {
      const matchesQuery = !query || card.dataset.search.includes(query);
      const matchesStatus = status.value === 'all' || card.dataset.status === status.value;
      card.hidden = !(matchesQuery && matchesStatus);
    });
  }
  search.addEventListener('input', filterCards);
  status.addEventListener('change', filterCards);
  const viewButtons = Array.from(document.querySelectorAll('[data-view-button]'));
  function setView(view) {
    document.body.dataset.view = view;
    viewButtons.forEach(button => button.classList.toggle('active', button.dataset.viewButton === view));
  }
  viewButtons.forEach(button => button.addEventListener('click', () => setView(button.dataset.viewButton)));
  document.querySelectorAll('[data-overlay-slider]').forEach(slider => {
    const update = () => {
      slider.closest('.overlay-view').style.setProperty('--reveal', slider.value + '%');
      slider.nextElementSibling.textContent = slider.value + '%';
    };
    slider.addEventListener('input', update);
    update();
  });
  setView('side');
`;

/** Renders the static report without reading files or accessing the network. */
export function renderHtmlReport(report: VisualReport, entries: HtmlEntry[]): string {
  const statusOptions = STATUSES.map(
    (status) => `<option value="${status}">${status}</option>`,
  ).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual regression comparison</title><style>${CSS}</style></head>
<body data-view="side"><header><h1>Visual regression comparison</h1>
<div class="controls"><button data-view-button="side" class="active">Side by side</button><button data-view-button="overlay">Overlay slider</button><button data-view-button="diff">Pixel diff</button></div>
</header><main>${summary(report)}<div class="filters"><input id="search" type="search" placeholder="Filter by test, file, or status" aria-label="Filter tests"><select id="status-filter" aria-label="Filter by status"><option value="all">All statuses</option>${statusOptions}</select></div>
${entries.map(card).join('')}</main><noscript><style>.view { display: block !important; }</style></noscript><script>${SCRIPT}</script></body></html>`;
}
