// Find Instructions v2 — oLPN-centric layout: one card per oLPN, a section per
// header / line, and in each the Pick and Pack instructions and the VAS
// Process Needs (steps + step instructions). Simple view = read-only.
let token = null;
let currentOrg = null;
let lastSearchValue = null;
let lastResult = null; // last search response; edits update it (or refresh) and re-render

const $ = (id) => document.getElementById(id);
const orgInput = $('org');
const authSection = $('authSection');
const authStatusEl = $('authStatus');
const mainUI = $('mainUI');
const searchForm = $('searchForm');
const valueInput = $('valueInput');
const searchBtn = $('searchBtn');
const statusEl = $('status');
const resultsEl = $('results');
const emptyState = $('emptyState');
const olpnList = $('olpnList');

// ---------------------------------------------------------------- basics
function esc(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showAuthStatus(message, type) {
  authStatusEl.textContent = message;
  authStatusEl.className = `banner ${type}`;
  authStatusEl.style.display = 'block';
}
function hideAuthStatus() { authStatusEl.style.display = 'none'; }

let toastTimer = null;
function toast(message) {
  const t = $('toast');
  t.innerHTML = `<i class="fas fa-circle-check"></i>${esc(message)}`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4500);
}

// Success -> toast; info / warn / error -> banner above the results.
function showStatus(message, type) {
  if (type === 'success') { hideStatus(); toast(message); return; }
  statusEl.textContent = message;
  statusEl.className = `banner ${type}`;
  statusEl.style.display = 'block';
}
function hideStatus() { statusEl.style.display = 'none'; }

async function apiCall(action, data = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch('/api/validate', { method: 'POST', headers, body: JSON.stringify({ action, ...data }) }).then((r) => r.json());
}

function handleTokenInvalid() {
  token = null;
  mainUI.style.display = 'none';
  searchForm.style.display = 'none';
  authSection.style.display = 'block';
  showAuthStatus('Saved token expired or was rejected — please re-authenticate.', 'error');
}

// ---------------------------------------------------------------- auth
function parseUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const urlOrg = params.get('Organization') || params.get('ORG') || params.get('org');
  // Order/Olpn (and their *Id forms) are kept for existing links; all of
  // them feed the same Order-first, then-oLPN search.
  const urlValue = params.get('Id') || params.get('Order') || params.get('OrderId') || params.get('Olpn') || params.get('OlpnId');
  if (urlValue && urlValue.trim()) window.urlValue = urlValue.trim();
  return urlOrg && urlOrg.trim() ? urlOrg.trim() : null;
}

function enterMainUI() {
  hideAuthStatus();
  authSection.style.display = 'none';
  mainUI.style.display = 'block';
  searchForm.style.display = 'flex';
  const chip = $('orgChip');
  chip.textContent = currentOrg;
  chip.style.display = 'inline-block';
  if (window.urlValue) {
    const value = window.urlValue;
    valueInput.value = value;
    window.urlValue = null;
    setTimeout(() => runSearch(value), 200);
  } else {
    valueInput.focus();
  }
}

// On load: use a usable .token file silently before ever showing the ORG prompt.
async function init() {
  apiCall('app_opened').catch(() => {});
  const urlOrg = parseUrlParams();
  const status = await apiCall('token_status');
  if (status.success) {
    token = status.token;
    currentOrg = String(status.org).toUpperCase();
    orgInput.value = currentOrg;
    enterMainUI();
    return;
  }
  if (urlOrg) {
    orgInput.value = urlOrg;
    authenticate();
  } else {
    orgInput.focus();
  }
}

async function authenticate() {
  const org = orgInput.value.trim();
  if (!org) { showAuthStatus('ORG required', 'error'); return; }
  showAuthStatus('Authenticating...', 'info');
  try {
    const res = await apiCall('auth', { org });
    if (!res.success) { showAuthStatus(res.error || 'Authentication failed', 'error'); return; }
    token = res.token;
    currentOrg = org.toUpperCase();
    enterMainUI();
  } catch (error) {
    console.error('Authentication error:', error);
    showAuthStatus('Authentication failed', 'error');
  }
}

// ---------------------------------------------------------------- search
async function runSearch(value, { quiet } = {}) {
  lastSearchValue = value;
  if (!value) { showStatus('Enter an Order ID or oLPN ID', 'error'); return; }
  if (!quiet) {
    hideStatus();
    showStatus('Searching...', 'info');
  }
  searchBtn.disabled = true;
  try {
    const res = await apiCall('search', { org: currentOrg, mode: 'auto', value });
    if (!res.success) {
      if (res.tokenInvalid) handleTokenInvalid();
      else showStatus(res.error || 'Search failed', 'error');
      return;
    }
    if (!quiet) hideStatus();
    lastResult = res;
    render();
    const hasAnything = (res.counts?.instructions ?? 0) + (res.counts?.vasServices ?? 0) > 0;
    if (!quiet && !(res.activeOlpns || []).length) {
      showStatus(res.fellBackToOlpn ? `No order or active oLPN matches "${value}".` : `Order ${value} has no active oLPNs.`, 'warn');
    } else if (!quiet && !hasAnything) {
      showStatus('No Pick, Pack or VAS instructions yet — you can add them below.', 'info');
    }
  } catch (error) {
    console.error('Search error:', error);
    showStatus(error.message || 'Search failed', 'error');
  } finally {
    searchBtn.disabled = false;
  }
}

// Re-read after a write, keeping the page where it is.
async function refresh() {
  const y = window.scrollY;
  await runSearch(lastSearchValue, { quiet: true });
  window.scrollTo(0, y);
}

searchForm.addEventListener('submit', (e) => { e.preventDefault(); runSearch(valueInput.value.trim()); });
orgInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') authenticate(); });

// ---------------------------------------------------------------- render
const INSTRUCTION_TYPE_ORDER = { Pick: 0, Pack: 1 };
function compareInstructionRows(a, b) {
  if (a.OlpnId !== b.OlpnId) return String(a.OlpnId).localeCompare(String(b.OlpnId));
  if (a.IsHeader !== b.IsHeader) return a.IsHeader ? -1 : 1;
  if (a.OlpnDetailId !== b.OlpnDetailId) return String(a.OlpnDetailId).localeCompare(String(b.OlpnDetailId), undefined, { numeric: true });
  if (a.InstructionType !== b.InstructionType) return (INSTRUCTION_TYPE_ORDER[a.InstructionType] ?? 9) - (INSTRUCTION_TYPE_ORDER[b.InstructionType] ?? 9);
  return (Number(a.Sequence) || 0) - (Number(b.Sequence) || 0);
}
// Sequence only matters within one oLPN + target + InstructionType.
function groupKey(row) {
  return [row.OlpnId, row.InstructionRequestorTypeId, row.InstructionRequestorId, row.InstructionType].join('|');
}
const OLPN_STATUS = { 1000: 'Created', 9000: 'Cancelled' };
function olpnStatusPill(code) {
  const label = OLPN_STATUS[code] || `Status ${code}`;
  return `<span class="pill ${code === '1000' ? 'created' : ''}" title="oLPN status ${esc(code)}">${esc(label)}</span>`;
}
function vasStatusPill(statusId, status) {
  const cls = statusId === '1000' ? 'created' : statusId === '2000' ? 'progress' : statusId === '5000' ? 'complete' : statusId === '9000' || statusId === '8000' ? 'bad' : '';
  return `<span class="pill ${cls}">${esc(status || statusId || '')}</span>`;
}
function targetKey(isHeader, detailId) { return isHeader ? 'H' : `D:${detailId}`; }

let insGroups = new Map(); // instruction PK -> PKs of its reorder group, in order

function render() {
  const res = lastResult;
  if (!res) return;
  emptyState.style.display = 'none';
  const instructions = (res.instructions || []).slice().sort(compareInstructionRows);
  const services = res.vasServices || [];

  insGroups = new Map();
  const groups = new Map();
  for (const r of instructions) {
    const k = groupKey(r);
    if (!groups.has(k)) groups.set(k, []);
    if (r.PK != null && !groups.get(k).includes(String(r.PK))) groups.get(k).push(String(r.PK));
  }
  for (const pks of groups.values()) for (const pk of pks) insGroups.set(pk, pks);

  // oLPNs: the active ones (with their targets), plus any oLPN only seen in rows.
  const olpns = (res.activeOlpns || []).map((o) => ({ ...o }));
  for (const id of new Set([...instructions.map((r) => r.OlpnId), ...services.map((s) => s.OlpnId)].filter(Boolean))) {
    if (!olpns.some((o) => o.olpnId === id)) olpns.push({ olpnId: id, status: null, targets: [] });
  }

  // Summary
  const picks = instructions.filter((r) => r.InstructionType === 'Pick').length;
  const packs = instructions.filter((r) => r.InstructionType === 'Pack').length;
  const chip = (n, label, cls = '') => `<span class="chip ${cls}"><b>${n}</b> ${label}</span>`;
  const cancelled = res.counts?.olpnsExcludedCancelled || 0;
  $('summary').innerHTML = `
    ${res.mode === 'order' ? `<span class="title">Order <span class="mono">${esc(res.value)}</span></span>` : ''}
    <span class="chips">
      ${res.mode === 'order' ? chip(olpns.length, `oLPN${olpns.length === 1 ? '' : 's'}`) : ''}
      ${chip(picks, 'Pick')}
      ${chip(packs, 'Pack')}
      ${chip(services.length, `Process Need${services.length === 1 ? '' : 's'}`)}
      ${cancelled ? chip(cancelled, `cancelled oLPN${cancelled === 1 ? '' : 's'} hidden`, 'muted-chip') : ''}
    </span>`;

  olpnList.innerHTML = olpns.map((o) => olpnCardHtml(o, instructions, services)).join('') ||
    '<div class="panel muted">No active oLPNs.</div>';

  renderUnmatched(res);
  $('rawOutput').textContent = JSON.stringify(res.raw || {}, null, 2);
  resultsEl.style.display = 'block';
}

function olpnCardHtml(o, instructions, services) {
  const rows = instructions.filter((r) => r.OlpnId === o.olpnId);
  const svcs = services.filter((s) => s.OlpnId === o.olpnId);
  // Targets: header + details from the oLPN; add any seen only in rows.
  const targets = (o.targets && o.targets.length ? o.targets : []).map((t) => ({ ...t, key: targetKey(t.type === 'Olpn', t.olpnDetailId) }));
  const ensure = (isHeader, detailId, itemId) => {
    const key = targetKey(isHeader, detailId);
    if (!targets.some((t) => t.key === key)) targets.push({ key, type: isHeader ? 'Olpn' : 'OlpnDetail', olpnDetailId: detailId, itemId, quantity: null, requestorId: null });
  };
  rows.forEach((r) => ensure(r.IsHeader, r.OlpnDetailId, r.ItemId));
  svcs.forEach((s) => ensure(s.IsHeader, s.OlpnDetailId, s.ItemId));
  targets.sort((a, b) => (a.type === 'Olpn' ? -1 : b.type === 'Olpn' ? 1 : String(a.olpnDetailId).localeCompare(String(b.olpnDetailId), undefined, { numeric: true })));

  const vasLink = svcs.length ? vasExecutionLinkHtml(o.olpnId) : '';
  const canAddVas = targets.some((t) => t.requestorId);
  return `
  <article class="olpn" data-olpn="${esc(o.olpnId)}">
    <div class="olpn-head">
      <div class="olpn-label">oLPN</div>
      <div class="olpn-row">
      <span class="olpn-id">${esc(o.olpnId)}</span>
      ${o.status ? olpnStatusPill(o.status) : ''}
      ${o.orderId ? `<span class="olpn-meta">Order <b class="mono">${esc(o.orderId)}</b></span>` : ''}
      <div class="olpn-actions">
        ${vasLink}
        <button type="button" class="btn small edit-only" data-act="add-ins"><i class="fas fa-plus"></i> Instruction</button>
        ${canAddVas ? `<button type="button" class="btn small edit-only" data-act="add-svc"><i class="fas fa-plus"></i> Process Need</button>` : ''}
      </div>
      </div>
    </div>
    ${targets.map((t) => targetHtml(o, t, rows, svcs)).join('') || '<div class="target"><span class="target-empty">No Pick, Pack or VAS instructions on this oLPN yet.</span></div>'}
  </article>`;
}

function targetHtml(o, t, rows, svcs) {
  const isHeader = t.type === 'Olpn';
  const mine = rows.filter((r) => (isHeader ? r.IsHeader : !r.IsHeader && String(r.OlpnDetailId) === String(t.olpnDetailId)));
  const mySvcs = svcs.filter((s) => (isHeader ? s.IsHeader : !s.IsHeader && String(s.OlpnDetailId) === String(t.olpnDetailId)))
    .sort((a, b) => (Number(a.Sequence) || 0) - (Number(b.Sequence) || 0));
  const pick = mine.filter((r) => r.InstructionType === 'Pick');
  const pack = mine.filter((r) => r.InstructionType === 'Pack');
  const orderLine = (mine.find((r) => r.OrderLineId) || mySvcs.find((s) => s.OrderLineId) || {}).OrderLineId;
  const name = isHeader ? 'Header' : `Line ${esc(t.olpnDetailId)}`;
  const sub = isHeader ? ''
    : [t.itemId ? `Item <b class="mono">${esc(t.itemId)}</b>` : '', t.quantity != null ? `Qty ${esc(t.quantity)}` : '', orderLine ? `Order line ${esc(orderLine)}` : ''].filter(Boolean).join(' · ');
  if (!pick.length && !pack.length && !mySvcs.length) {
    // Empty header: one compact line. Empty lines aren't shown.
    return isHeader ? `
    <section class="target is-empty" data-target="${esc(t.key)}" data-requestor="${esc(t.requestorId || '')}">
      <div class="target-head"><span class="target-name">${name}</span><span class="target-sub">no instructions</span></div>
    </section>` : '';
  }
  const img = !isHeader && t.itemId && lastResult.itemImages && lastResult.itemImages[t.itemId];
  const thumb = img ? `<span class="thumb" data-img="${esc(img)}" data-item="${esc(t.itemId)}"><img src="${esc(img)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>` : '';
  return `
    <section class="target" data-target="${esc(t.key)}" data-requestor="${esc(t.requestorId || '')}">
      <div class="target-head">${thumb}<span class="target-name">${name}</span><span class="target-sub">${sub}</span></div>
      <div class="lanes">
        ${pick.length ? laneHtml('Pick', pick) : ''}
        ${pack.length ? laneHtml('Pack', pack) : ''}
        ${mySvcs.map((s) => serviceHtml(s)).join('')}
      </div>
    </section>`;
}

function laneHtml(type, rows) {
  const icon = type === 'Pick' ? 'fa-hand' : 'fa-box';
  return `
    <div class="lane ${type.toLowerCase()}">
      <div class="lane-head"><i class="fas ${icon}"></i> ${type}<span class="lane-count">${rows.length}</span></div>
      <ol class="items">${rows.map(instructionItemHtml).join('')}</ol>
    </div>`;
}

function instructionItemHtml(r) {
  const pk = String(r.PK);
  const grp = insGroups.get(pk) || [];
  const i = grp.indexOf(pk);
  return `
    <li class="item" data-pk="${esc(pk)}">
      <span class="num">${esc(r.Sequence ?? '–')}</span>
      <div class="item-body"><div class="item-text">${esc(r.InstructionText || '—')}</div></div>
      <div class="tools">
        ${grp.length > 1 ? `<button type="button" class="icon-btn" data-act="ins-up" title="Move up"${i <= 0 ? ' disabled' : ''}><i class="fas fa-arrow-up"></i></button>
        <button type="button" class="icon-btn" data-act="ins-down" title="Move down"${i === grp.length - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down"></i></button>` : ''}
        <button type="button" class="icon-btn" data-act="ins-edit" title="Edit text"><i class="fas fa-pen"></i></button>
        <button type="button" class="icon-btn del" data-act="ins-del" title="Delete"><i class="fas fa-trash-can"></i></button>
      </div>
    </li>`;
}

function serviceHtml(svc) {
  const steps = svc.Steps || [];
  const editable = svc.Editable;
  const label = svc.Description && svc.Description !== svc.ProvidedServiceId ? `${svc.ProvidedServiceId} <span class="muted">(${esc(svc.Description)})</span>` : esc(svc.ProvidedServiceId);
  return `
    <div class="svc" data-svc="${esc(svc.PK)}">
      <div class="svc-head">
        <span class="svc-kicker"><i class="fas fa-screwdriver-wrench"></i> VAS</span>
        <span class="svc-name">${label}</span>
        ${vasStatusPill(svc.StatusId, svc.Status)}
        ${!editable ? `<span class="lock"><i class="fas fa-lock"></i> started in WM — delete it and add it again to reset</span>` : ''}
        <div class="tools">
          ${editable ? `<button type="button" class="icon-btn" data-act="svc-replace" title="Replace with another Process Need"><i class="fas fa-right-left"></i></button>` : ''}
          <button type="button" class="icon-btn del" data-act="svc-del" title="Delete Process Need"><i class="fas fa-trash-can"></i></button>
        </div>
      </div>
      <ol class="steps">${steps.map((st, i) => stepHtml(svc, st, i, steps.length)).join('')}</ol>
      ${editable ? `<button type="button" class="add-link" data-act="add-step" style="margin-left:12px"><i class="fas fa-plus"></i> Add step</button>` : ''}
    </div>`;
}

function stepHtml(svc, st, idx, n) {
  const ins = st.Instructions || [];
  const canEdit = st.Editable;
  const svcEditable = svc.Editable;
  return `
    <li class="step${st.StatusId === '5000' ? ' done' : ''}" data-step="${esc(st.PK)}">
      <div class="step-head">
        <span class="step-title">${esc(st.StepDescription || st.AssignedServiceStepId || 'Step')}</span>${vasDiffIconHtml(svc, st)}
        ${st.RequestedQuantity != null ? `<span class="step-qty">${esc(st.CompletedQuantity ?? 0)}/${esc(st.RequestedQuantity)} done</span>` : ''}
        ${st.StatusId !== '1000' ? vasStatusPill(st.StatusId, st.Status) : ''}
        ${svcEditable ? `<div class="tools">
          ${n > 1 ? `<button type="button" class="icon-btn" data-act="step-up" title="Move step up"${idx === 0 ? ' disabled' : ''}><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="icon-btn" data-act="step-down" title="Move step down"${idx === n - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down"></i></button>` : ''}
          <button type="button" class="icon-btn" data-act="step-edit" title="Rename step"><i class="fas fa-pen"></i></button>
          ${n > 1 ? `<button type="button" class="icon-btn del" data-act="step-del" title="Delete step"><i class="fas fa-trash-can"></i></button>` : ''}
        </div>` : ''}
      </div>
      <ul class="items">${ins.map((i, k) => `
        <li class="item" data-ins="${esc(i.PK)}">
          <span class="bullet"></span>
          <div class="item-body"><div class="item-text">${esc(i.InstructionText)}</div></div>
          ${canEdit ? `<div class="tools">
            ${ins.length > 1 ? `<button type="button" class="icon-btn" data-act="vins-up" title="Move up"${k === 0 ? ' disabled' : ''}><i class="fas fa-arrow-up"></i></button>
            <button type="button" class="icon-btn" data-act="vins-down" title="Move down"${k === ins.length - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down"></i></button>` : ''}
            <button type="button" class="icon-btn" data-act="vins-edit" title="Edit text"><i class="fas fa-pen"></i></button>
            <button type="button" class="icon-btn del" data-act="vins-del" title="Delete"><i class="fas fa-trash-can"></i></button>
          </div>` : ''}
        </li>`).join('') || '<li class="item muted vas-empty"><span class="bullet"></span>No instructions</li>'}
      </ul>
      ${canEdit ? `<button type="button" class="add-link" data-act="add-vins"><i class="fas fa-plus"></i> Add instruction</button>` : ''}
    </li>`;
}

function renderUnmatched(res) {
  const u = res.unmatched || {};
  const items = [];
  for (const id of u.olpnsNotFound || []) items.push(`oLPN <b>${esc(id)}</b> is referenced by a task detail but wasn't found.`);
  for (const o of u.olpnsExcludedCancelled || []) items.push(`oLPN <b>${esc(o.olpnId)}</b> is Cancelled (Status ${esc(o.status)}) — hidden.`);
  for (const td of u.taskDetailsNoOlpnFound || []) items.push(`Task ${esc(td.TaskId)} / ${esc(td.TaskDetailId)} references oLPN <b>${esc(td.OlpnId)}</b>, which couldn't be found.`);
  $('unmatchedSection').style.display = items.length ? 'block' : 'none';
  $('unmatchedList').innerHTML = items.map((i) => `<li>${i}</li>`).join('');
}

// ---------------------------------------------------------------- VAS diff marker + VAS Execution link
function vasStepStandard(svc, st) {
  const std = svc.StandardSteps && svc.StandardSteps[st.AssignedServiceStepId];
  return Array.isArray(std) ? std.map((s) => ({ Id: s.id, Text: String(s.text || '').trim() })) : null;
}
function vasStepMine(st) {
  return (st.Instructions || []).slice().sort((a, b) => (Number(a.Sequence) || 0) - (Number(b.Sequence) || 0))
    .map((i) => ({ Id: i.AssignedServiceStepInstructionId || null, Text: String(i.InstructionText || '').trim() }));
}
function vasStepDiffers(svc, st) {
  const std = vasStepStandard(svc, st);
  if (!std) return false;
  const mine = vasStepMine(st);
  return std.length !== mine.length || std.some((s, i) => s.Id !== mine[i].Id || s.Text !== mine[i].Text);
}
function vasDiffIconHtml(svc, st) {
  if (!vasStepDiffers(svc, st)) return '';
  return `<button type="button" class="step-diff-btn" data-diff-svc="${esc(svc.PK)}" data-diff-step="${esc(st.PK)}"
    title="This oLPN's instructions differ from the standard — click to compare" aria-label="Compare with standard instructions"><i class="fa-regular fa-note-sticky"></i></button>`;
}
function vasExecutionLinkHtml(olpnId) {
  const base = lastResult && lastResult.vasExecutionUrl;
  if (!base) return '';
  const differs = (lastResult.vasServices || []).filter((v) => v.OlpnId === olpnId).some((v) => (v.Steps || []).some((st) => vasStepDiffers(v, st)));
  const url = `${base}/?org=${encodeURIComponent(currentOrg)}&olpn=${encodeURIComponent(olpnId)}${differs ? '&diff=Y' : ''}`;
  return `<a class="btn small" href="${esc(url)}" target="_blank" rel="noopener" title="Open this oLPN in VAS Execution">VAS Execution <i class="fas fa-arrow-up-right-from-square"></i></a>`;
}
function vasDiffPopoverHtml(title, std, mine) {
  const mineById = new Map(mine.filter((m) => m.Id).map((m) => [m.Id, m]));
  const stdById = new Map(std.filter((s) => s.Id).map((s) => [s.Id, s]));
  const stdCommon = std.filter((s) => mineById.has(s.Id)).map((s) => s.Id);
  const mineCommon = mine.filter((m) => stdById.has(m.Id)).map((m) => m.Id);
  const moved = new Set(stdCommon.filter((id, i) => mineCommon[i] !== id));
  const tag = (cls, label) => `<span class="diff-tag ${cls}">${label}</span>`;
  const stdLines = std.map((s) => {
    const m = mineById.get(s.Id);
    if (!m) return `<li class="diff-removed">${esc(s.Text)} ${tag('removed', 'removed')}</li>`;
    if (m.Text !== s.Text) return `<li class="diff-edited">${esc(s.Text)}</li>`;
    return `<li>${esc(s.Text)}</li>`;
  }).join('');
  const mineLines = mine.map((m) => {
    const s = m.Id ? stdById.get(m.Id) : null;
    if (!s) return `<li class="diff-added">${esc(m.Text)} ${tag('added', 'added')}</li>`;
    if (s.Text !== m.Text) return `<li class="diff-edited">${esc(m.Text)} ${tag('edited', 'edited')}</li>`;
    if (moved.has(m.Id)) return `<li class="diff-moved">${esc(m.Text)} ${tag('moved', 'moved')}</li>`;
    return `<li>${esc(m.Text)}</li>`;
  }).join('');
  return `<div class="diff-pop-head"><strong>${esc(title)}</strong><button type="button" class="diff-pop-close" aria-label="Close">&times;</button></div>
    <div class="diff-pop-cols">
      <div><div class="diff-col-title">Standard</div><ol>${stdLines || '<li class="muted">(none)</li>'}</ol></div>
      <div><div class="diff-col-title">This oLPN</div><ol>${mineLines || '<li class="muted">(none — all removed)</li>'}</ol></div>
    </div>`;
}
function closeDiffPopover() { const p = $('diffPopover'); if (p) p.remove(); }
function openDiffPopover(btn) {
  closeDiffPopover();
  const { svc, step } = findSvcStep(btn.dataset.diffSvc, btn.dataset.diffStep);
  const std = svc && step && vasStepStandard(svc, step);
  if (!std) return;
  const pop = document.createElement('div');
  pop.id = 'diffPopover';
  pop.className = 'diff-popover';
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = vasDiffPopoverHtml(`${svc.ProvidedServiceId} · ${step.StepDescription || ''}`, std, vasStepMine(step));
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  let top = r.bottom + 6;
  if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
  pop.style.left = `${Math.max(8, Math.min(r.left - 12, vw - w - 8))}px`;
  pop.style.top = `${top}px`;
  pop.querySelector('.diff-pop-close').addEventListener('click', closeDiffPopover);
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('.step-diff-btn');
  if (btn) { e.preventDefault(); e.stopPropagation(); openDiffPopover(btn); return; }
  if (!e.target.closest || !e.target.closest('#diffPopover')) closeDiffPopover();
}, true);
window.addEventListener('scroll', closeDiffPopover, true);
window.addEventListener('resize', closeDiffPopover);

// ---------------------------------------------------------------- item image hover
function hideImgPeek() { const p = $('imgPeek'); if (p) p.remove(); }
olpnList.addEventListener('mouseover', (e) => {
  const th = e.target.closest && e.target.closest('.thumb');
  if (!th || $('imgPeek')) return;
  const peek = document.createElement('div');
  peek.id = 'imgPeek';
  peek.className = 'img-peek';
  peek.innerHTML = `<img src="${esc(th.dataset.img)}" alt=""><div class="img-peek-cap">Item <b class="mono">${esc(th.dataset.item)}</b></div>`;
  document.body.appendChild(peek);
  const place = () => {
    const r = th.getBoundingClientRect();
    const w = peek.offsetWidth, h = peek.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    peek.style.left = `${Math.max(8, Math.min(r.left, vw - w - 8))}px`;
    peek.style.top = `${r.bottom + 8 + h <= vh - 8 ? r.bottom + 8 : Math.max(8, r.top - h - 8)}px`;
  };
  place();
  peek.querySelector('img').addEventListener('load', place);
  peek.querySelector('img').addEventListener('error', hideImgPeek);
});
olpnList.addEventListener('mouseout', (e) => {
  const th = e.target.closest && e.target.closest('.thumb');
  if (th && !th.contains(e.relatedTarget)) hideImgPeek();
});
window.addEventListener('scroll', hideImgPeek, true);

// ---------------------------------------------------------------- lookups
function findSvcStep(servicePk, stepPk) {
  const svc = lastResult && (lastResult.vasServices || []).find((v) => String(v.PK) === String(servicePk));
  const step = svc && stepPk != null ? (svc.Steps || []).find((s) => String(s.PK) === String(stepPk)) : null;
  return { svc, step };
}
function findRow(pk) { return lastResult && (lastResult.instructions || []).find((r) => String(r.PK) === String(pk)); }
function olpnOf(el) { return el.closest('[data-olpn]').dataset.olpn; }

let vasCatalog = null; // master Process Needs (with steps + instructions), loaded once
async function loadVasCatalog() {
  if (vasCatalog) return { success: true, services: vasCatalog };
  const res = await apiCall('vas_service_catalog', { org: currentOrg });
  if (res.success) vasCatalog = res.services;
  return res;
}
let instructionCatalog = null; // master Pick/Pack instructions
async function loadInstructionCatalog() {
  if (instructionCatalog) return { success: true, instructions: instructionCatalog };
  const res = await apiCall('instruction_catalog', { org: currentOrg });
  if (res.success) instructionCatalog = res.instructions;
  return res;
}

// ---------------------------------------------------------------- inline editors
function positionOptions(n) {
  return Array.from({ length: n + 1 }, (_, k) => {
    const i = k + 1;
    const note = n === 0 ? '' : i === 1 ? ' (first)' : i === n + 1 ? ' (last)' : '';
    return `<option value="${i}"${i === n + 1 ? ' selected' : ''}>${i}${note}</option>`;
  }).join('');
}

// Text editor in `host`; resolves the trimmed text or null (cancel).
function inlineTextEditor(host, initial, placeholder) {
  return new Promise((resolve) => {
    host.innerHTML = `<div class="editor">
      <input type="text" class="field" maxlength="500" placeholder="${esc(placeholder || '')}" />
      <button type="button" class="ok-btn" title="Save"><i class="fas fa-check"></i></button>
      <button type="button" class="x-btn" title="Cancel"><i class="fas fa-xmark"></i></button></div>`;
    const input = host.querySelector('input');
    input.value = initial || '';
    input.focus();
    input.select();
    const done = (v) => {
      host.querySelectorAll('input, button').forEach((el) => { el.disabled = true; });
      if (v !== null) host.querySelector('.ok-btn').innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
      resolve(v);
    };
    host.querySelector('.ok-btn').addEventListener('click', () => {
      const v = input.value.trim();
      if (!v) { input.focus(); return; }
      done(v);
    });
    host.querySelector('.x-btn').addEventListener('click', () => done(null));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') host.querySelector('.ok-btn').click();
      else if (e.key === 'Escape') { e.stopPropagation(); done(null); }
    });
  });
}

// "Add VAS instruction": standard instructions of the step not on it yet,
// or Custom text; position 1..n+1. Resolves { instructionId|null, text, position } or null.
function vasAddInstructionEditor(host, n, choices) {
  return new Promise((resolve) => {
    host.innerHTML = `<div class="editor-stack">
      <div class="editor">
        <select class="field choice"><option value="">— Choose an instruction —</option>
          ${choices.map((c) => `<option value="std:${esc(c.id)}">${esc(c.text || c.id)}</option>`).join('')}
          <option value="custom">Custom text…</option></select>
        <select class="field pos" title="Position">${positionOptions(n)}</select>
      </div>
      <div class="editor">
        <input type="text" class="field" maxlength="500" placeholder="Choose an instruction above, or Custom text" />
        <button type="button" class="ok-btn" title="Save" disabled><i class="fas fa-check"></i></button>
        <button type="button" class="x-btn" title="Cancel"><i class="fas fa-xmark"></i></button>
      </div></div>`;
    const choice = host.querySelector('.choice');
    const input = host.querySelector('input');
    const ok = host.querySelector('.ok-btn');
    const sync = () => { ok.disabled = !choice.value || !input.value.trim(); };
    choice.addEventListener('change', () => {
      const c = choice.value.startsWith('std:') ? choices.find((x) => x.id === choice.value.slice(4)) : null;
      input.value = c ? c.text : '';
      sync();
      if (choice.value) input.focus();
    });
    input.addEventListener('input', sync);
    choice.focus();
    const done = (v) => {
      host.querySelectorAll('input, button, select').forEach((el) => { el.disabled = true; });
      if (v !== null) ok.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
      resolve(v);
    };
    ok.addEventListener('click', () => {
      if (ok.disabled) return;
      done({ instructionId: choice.value.startsWith('std:') ? choice.value.slice(4) : null, text: input.value.trim(), position: Number(host.querySelector('.pos').value) });
    });
    host.querySelector('.x-btn').addEventListener('click', () => done(null));
    host.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === input) ok.click();
      else if (e.key === 'Escape') { e.stopPropagation(); done(null); }
    });
  });
}

// "Add step": a master step of this Process Need not on it yet, or a custom
// step (description + optional first instruction); position 1..n+1.
function addStepEditor(host, n, masterSteps) {
  return new Promise((resolve) => {
    host.innerHTML = `<div class="editor-stack" style="padding-left:12px">
      <div class="editor">
        <select class="field choice"><option value="">— Choose a step —</option>
          ${masterSteps.map((s) => `<option value="std:${esc(s.id)}">${esc(s.description)} (${s.instructions.length} instruction${s.instructions.length === 1 ? '' : 's'})</option>`).join('')}
          <option value="custom">Custom step…</option></select>
        <select class="field pos" title="Position">${positionOptions(n)}</select>
      </div>
      <div class="editor custom" style="display:none">
        <input type="text" class="field desc" maxlength="50" placeholder="Step description (max 50)" />
        <input type="text" class="field ins" maxlength="500" placeholder="First instruction (optional)" />
      </div>
      <div class="editor">
        <button type="button" class="btn small primary ok" disabled><i class="fas fa-check"></i> Add step</button>
        <button type="button" class="btn small ghost x">Cancel</button>
      </div></div>`;
    const choice = host.querySelector('.choice');
    const custom = host.querySelector('.custom');
    const desc = host.querySelector('.desc');
    const ok = host.querySelector('.ok');
    const sync = () => { ok.disabled = !choice.value || (choice.value === 'custom' && !desc.value.trim()); };
    choice.addEventListener('change', () => {
      custom.style.display = choice.value === 'custom' ? 'flex' : 'none';
      sync();
      if (choice.value === 'custom') desc.focus();
    });
    desc.addEventListener('input', sync);
    choice.focus();
    const done = (v) => {
      host.querySelectorAll('input, button, select').forEach((el) => { el.disabled = true; });
      if (v !== null) ok.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding…';
      resolve(v);
    };
    ok.addEventListener('click', () => {
      if (ok.disabled) return;
      done(choice.value === 'custom'
        ? { stepId: null, description: desc.value.trim(), instructionText: host.querySelector('.ins').value.trim(), position: Number(host.querySelector('.pos').value) }
        : { stepId: choice.value.slice(4), position: Number(host.querySelector('.pos').value) });
    });
    host.querySelector('.x').addEventListener('click', () => done(null));
    host.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
  });
}

// ---------------------------------------------------------------- writes
let busy = false;

// Runs a write; on success re-reads the search (so every view is MAWM's real
// state) and shows `msg(res)`. On failure shows the error (and re-reads when
// the page may be stale).
async function runWrite(action, payload, msg, { reload = true } = {}) {
  busy = true;
  try {
    const res = await apiCall(action, { org: currentOrg, ...payload });
    if (!res.success) {
      if (res.tokenInvalid) { handleTokenInvalid(); return res; }
      if (res.stale || res.partial) await refresh(); else render();
      showStatus(res.error || 'Change failed', 'error');
      return res;
    }
    if (reload) await refresh(); else render();
    if (res.warning || res.renumberWarning) showStatus(res.warning || res.renumberWarning, 'warn');
    else showStatus(msg(res), 'success');
    return res;
  } catch (error) {
    console.error(`${action} error:`, error);
    render();
    showStatus(error.message || 'Change failed', 'error');
    return { success: false };
  } finally {
    busy = false;
  }
}

function lockButtons(scope) { (scope || olpnList).querySelectorAll('[data-act]').forEach((b) => { b.disabled = true; }); }

olpnList.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn || busy || btn.disabled) return;
  const act = btn.dataset.act;
  const svcEl = btn.closest('[data-svc]');
  const stepEl = btn.closest('[data-step]');
  const servicePk = svcEl && svcEl.dataset.svc;
  const stepPk = stepEl && stepEl.dataset.step;

  // ---- oLPN level
  if (act === 'add-ins') return openCreateModal(olpnOf(btn));
  if (act === 'add-svc') return openServiceModal({ olpnId: olpnOf(btn) });

  // ---- Pick / Pack instructions
  if (act === 'ins-up' || act === 'ins-down') {
    const pk = btn.closest('[data-pk]').dataset.pk;
    const row = findRow(pk);
    const pks = [...(insGroups.get(pk) || [])];
    const i = pks.indexOf(pk);
    const j = i + (act === 'ins-up' ? -1 : 1);
    if (!row || i < 0 || j < 0 || j >= pks.length) return;
    [pks[i], pks[j]] = [pks[j], pks[i]];
    lockButtons();
    return runWrite('resequence_instructions', { olpnId: row.OlpnId, pks }, (res) => `Reordered ${res.instructionType} instructions on ${res.target}.`);
  }
  if (act === 'ins-edit') {
    const li = btn.closest('[data-pk]');
    const row = findRow(li.dataset.pk);
    const text = await inlineTextEditor(li.querySelector('.item-body'), row.InstructionText);
    if (text === null || text === row.InstructionText) return render();
    return runWrite('update_instruction', { pk: li.dataset.pk, instructionText: text }, (res) => `Updated: "${res.instructionText}"`);
  }
  if (act === 'ins-del') {
    const pk = btn.closest('[data-pk]').dataset.pk;
    const row = findRow(pk);
    return openDeleteModal({
      title: 'Delete instruction?', text: row.InstructionText,
      run: () => apiCall('delete_instruction', { org: currentOrg, pk }),
      done: (res) => `Deleted: "${res.deletedText}"`
    });
  }

  // ---- Process Need
  if (act === 'svc-del') {
    const { svc } = findSvcStep(servicePk);
    const started = svc.StatusId !== '1000';
    return openDeleteModal({
      title: 'Delete Process Need?',
      lead: `Remove <b>${esc(svc.ProvidedServiceId)}</b> (${esc(svc.Status)}) and all of its steps and instructions from this ${svc.IsHeader ? 'oLPN header' : 'line'}?`,
      text: (svc.Steps || []).map((s) => s.StepDescription).join(' → '),
      note: started ? 'It has been started in WM. Deleting it and adding it again resets it for another run. This cannot be undone.' : 'This cannot be undone.',
      run: () => apiCall('vas_delete_service', { org: currentOrg, olpnId: olpnOf(btn), servicePk }),
      done: (res) => `Deleted Process Need ${res.providedServiceId}.`
    });
  }
  if (act === 'svc-replace') {
    const { svc } = findSvcStep(servicePk);
    return openServiceModal({ olpnId: olpnOf(btn), replace: svc });
  }

  // ---- Steps
  if (act === 'add-step') {
    const { svc } = findSvcStep(servicePk);
    const host = document.createElement('div');
    btn.replaceWith(host);
    host.innerHTML = '<div class="muted" style="padding:6px 12px"><i class="fas fa-spinner fa-spin"></i> Loading steps…</div>';
    busy = true;
    const cat = await loadVasCatalog().finally(() => { busy = false; });
    if (!cat.success) { render(); return showStatus(cat.error || 'Could not load Process Needs', 'error'); }
    const def = cat.services.find((s) => s.id === svc.ProvidedServiceId);
    const onIt = new Set((svc.Steps || []).map((s) => s.AssignedServiceStepId));
    const entry = await addStepEditor(host, (svc.Steps || []).length, def ? def.steps.filter((s) => !onIt.has(s.id)) : []);
    if (!entry) return render();
    return runWrite('vas_add_step', { servicePk, ...entry }, (res) => `Added step "${res.stepDescription}" at position ${res.position}.`);
  }
  if (act === 'step-up' || act === 'step-down') {
    const { svc } = findSvcStep(servicePk);
    const pks = (svc.Steps || []).map((s) => String(s.PK));
    const i = pks.indexOf(stepPk);
    const j = i + (act === 'step-up' ? -1 : 1);
    if (i < 0 || j < 0 || j >= pks.length) return;
    [pks[i], pks[j]] = [pks[j], pks[i]];
    lockButtons();
    return runWrite('vas_resequence_steps', { servicePk, pks }, () => `Reordered the steps of ${svc.ProvidedServiceId}.`);
  }
  if (act === 'step-edit') {
    const { step } = findSvcStep(servicePk, stepPk);
    const head = stepEl.querySelector('.step-head');
    const text = await inlineTextEditor(head, step.StepDescription, 'Step description');
    if (text === null || text === step.StepDescription) return render();
    return runWrite('vas_update_step', { servicePk, stepPk, description: text }, (res) => `Renamed step to "${res.stepDescription}".`);
  }
  if (act === 'step-del') {
    const { svc, step } = findSvcStep(servicePk, stepPk);
    return openDeleteModal({
      title: 'Delete step?',
      lead: `Remove this step and its ${(step.Instructions || []).length} instruction(s) from <b>${esc(svc.ProvidedServiceId)}</b>?`,
      text: step.StepDescription,
      run: () => apiCall('vas_delete_step', { org: currentOrg, servicePk, stepPk }),
      done: (res) => `Deleted step "${res.stepDescription}".`
    });
  }

  // ---- VAS step instructions
  if (act === 'vins-up' || act === 'vins-down') {
    const { step } = findSvcStep(servicePk, stepPk);
    const pks = step.Instructions.map((i) => String(i.PK));
    const i = pks.indexOf(btn.closest('[data-ins]').dataset.ins);
    const j = i + (act === 'vins-up' ? -1 : 1);
    if (i < 0 || j < 0 || j >= pks.length) return;
    [pks[i], pks[j]] = [pks[j], pks[i]];
    lockButtons();
    return runWrite('vas_resequence_instructions', { servicePk, stepPk, pks }, () => `Reordered the instructions of "${step.StepDescription}".`);
  }
  if (act === 'vins-edit') {
    const li = btn.closest('[data-ins]');
    const { step } = findSvcStep(servicePk, stepPk);
    const ins = step.Instructions.find((i) => String(i.PK) === li.dataset.ins);
    const text = await inlineTextEditor(li.querySelector('.item-body'), ins.InstructionText);
    if (text === null || text === ins.InstructionText) return render();
    return runWrite('vas_update_instruction', { servicePk, stepPk, instructionPk: li.dataset.ins, instructionText: text }, (res) => `Updated: "${res.instructionText}"`);
  }
  if (act === 'vins-del') {
    const pk = btn.closest('[data-ins]').dataset.ins;
    const { step } = findSvcStep(servicePk, stepPk);
    const ins = step.Instructions.find((i) => String(i.PK) === pk);
    return openDeleteModal({
      title: 'Delete instruction?', text: ins.InstructionText,
      run: () => apiCall('vas_delete_instruction', { org: currentOrg, servicePk, stepPk, instructionPk: pk }),
      done: (res) => `Deleted: "${res.deletedText}"`
    });
  }
  if (act === 'add-vins') {
    const { svc, step } = findSvcStep(servicePk, stepPk);
    const host = document.createElement('div');
    btn.replaceWith(host);
    host.innerHTML = '<div class="muted"><i class="fas fa-spinner fa-spin"></i> Loading standard instructions…</div>';
    busy = true;
    const cat = await apiCall('vas_step_catalog', { org: currentOrg, providedServiceId: svc.ProvidedServiceId, stepId: step.AssignedServiceStepId }).finally(() => { busy = false; });
    if (!cat.success && cat.tokenInvalid) return handleTokenInvalid();
    if (!cat.success) showStatus(`${cat.error || 'Could not load standard instructions'} — only custom text is available.`, 'warn');
    const onStep = new Set(step.Instructions.map((i) => i.AssignedServiceStepInstructionId));
    const entry = await vasAddInstructionEditor(host, step.Instructions.length, (cat.instructions || []).filter((c) => !onStep.has(c.id)));
    if (!entry) return render();
    return runWrite('vas_create_instruction', { servicePk, stepPk, instructionText: entry.text, position: entry.position, instructionId: entry.instructionId },
      (res) => `Added at position ${res.position}: "${res.instructionText}"`);
  }
});

// ---------------------------------------------------------------- Add / Replace Process Need modal
const serviceModal = $('serviceModal');
let serviceState = null; // { olpnId, replace, busy }

async function openServiceModal({ olpnId, replace }) {
  serviceState = { olpnId, replace: replace || null, busy: false };
  $('serviceOlpnId').textContent = olpnId;
  $('serviceModalTitle').innerHTML = replace
    ? `<i class="fas fa-right-left"></i> Replace ${esc(replace.ProvidedServiceId)}`
    : '<i class="fas fa-screwdriver-wrench"></i> Add Process Need';
  $('serviceConfirmBtn').innerHTML = replace ? '<i class="fas fa-right-left"></i> Replace' : '<i class="fas fa-plus"></i> Add';
  $('serviceConfirmBtn').disabled = true;
  $('serviceCancelBtn').disabled = false;
  $('serviceModalError').style.display = 'none';
  $('serviceLoading').style.display = 'block';
  $('serviceForm').style.display = 'none';
  $('servicePreview').style.display = 'none';
  showServiceView('pick');
  serviceModal.style.display = 'flex';

  const o = (lastResult.activeOlpns || []).find((x) => x.olpnId === olpnId) || { targets: [] };
  const targets = (o.targets || []).filter((t) => t.requestorId)
    .sort((a, b) => (a.type === 'Olpn' ? -1 : b.type === 'Olpn' ? 1 : String(a.olpnDetailId).localeCompare(String(b.olpnDetailId), undefined, { numeric: true })));
  const tSel = $('serviceTarget');
  tSel.innerHTML = targets.map((t) => `<option value="${esc(t.requestorId)}">${t.type === 'Olpn' ? 'oLPN header' : `Line ${esc(t.olpnDetailId)} – Item ${esc(t.itemId || '?')}${t.quantity != null ? ` (qty ${esc(t.quantity)})` : ''}`}</option>`).join('');
  const details = targets.filter((t) => t.type === 'OlpnDetail');
  if (details.length === 1) tSel.value = details[0].requestorId;
  $('serviceTargetWrap').style.display = replace ? 'none' : 'block';

  const cat = await loadVasCatalog();
  if (!serviceState || serviceState.olpnId !== olpnId) return;
  $('serviceLoading').style.display = 'none';
  if (!cat.success) {
    if (cat.tokenInvalid) { closeServiceModal(true); return handleTokenInvalid(); }
    return showServiceError(cat.error || 'Could not load Process Needs');
  }
  syncServiceOptions();
  $('serviceForm').style.display = 'block';
  pickerBtn.disabled = false;
  pickerBtn.focus();
}

// Process Needs not already on the chosen target.
function syncServiceOptions() {
  const requestorId = serviceState.replace ? String(serviceState.replace.ServiceRequestorId) : $('serviceTarget').value;
  const onTarget = new Set((lastResult.vasServices || []).filter((s) => String(s.ServiceRequestorId) === requestorId).map((s) => s.ProvidedServiceId));
  pickerItems = vasCatalog.filter((s) => !onTarget.has(s.id));
  $('serviceType').innerHTML = '<option value="">— Choose a Process Need —</option>' +
    pickerItems.map((s) => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('');
  syncPickerLabel();
  syncServicePreview();
}

// ---- Process Need picker: a custom list instead of the native dropdown so
// hovering an entry for 1 s can show its steps and instructions. The hidden
// #serviceType select still holds the value (change events drive the rest).
const PEEK_DELAY_MS = 1000;
const pickerBtn = $('servicePickerBtn');
let pickerItems = [];
let pickerList = null;   // <ul> while open
let pickerActive = -1;   // keyboard / hover highlight
let peekTimer = null;

function stepsLabel(n) { return `${n} step${n === 1 ? '' : 's'}`; }
function syncPickerLabel() {
  const def = pickerItems.find((s) => s.id === $('serviceType').value);
  const label = pickerBtn.querySelector('.picker-label');
  label.textContent = def ? `${def.id} (${stepsLabel(def.steps.length)})` : '— Choose a Process Need —';
  label.classList.toggle('placeholder', !def);
}
function openPicker() {
  if (pickerList) return;
  const cur = $('serviceType').value;
  pickerList = document.createElement('ul');
  pickerList.className = 'picker-list';
  pickerList.setAttribute('role', 'listbox');
  pickerList.innerHTML = pickerItems.map((s, i) => `
    <li role="option" data-i="${i}" aria-selected="${s.id === cur}">
      <span>${esc(s.id)}</span>
      ${s.description && s.description !== s.id ? `<span class="opt-desc">${esc(s.description)}</span>` : ''}
      <span class="opt-steps">${stepsLabel(s.steps.length)}</span>
    </li>`).join('') +
    `<li role="option" class="opt-create" data-i="${pickerItems.length}"><span><i class="fas fa-plus"></i> Create new Process Need…</span></li>`;
  document.body.appendChild(pickerList);
  const r = pickerBtn.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 12;
  const above = r.top - 12;
  pickerList.style.left = `${r.left}px`;
  pickerList.style.width = `${r.width}px`;
  if (below >= 220 || below >= above) { pickerList.style.top = `${r.bottom + 4}px`; pickerList.style.maxHeight = `${Math.max(120, below)}px`; }
  else { pickerList.style.bottom = `${window.innerHeight - r.top + 4}px`; pickerList.style.maxHeight = `${above}px`; }
  pickerBtn.setAttribute('aria-expanded', 'true');
  pickerList.addEventListener('mousemove', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && Number(li.dataset.i) !== pickerActive) setPickerActive(Number(li.dataset.i), false);
  });
  pickerList.addEventListener('mouseleave', () => { setPickerActive(-1, false); });
  pickerList.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus on the button
  pickerList.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) choosePickerItem(Number(li.dataset.i));
  });
  const ci = pickerItems.findIndex((s) => s.id === cur);
  if (ci >= 0) setPickerActive(ci, true, false);
}
function closePicker() {
  hidePeek();
  if (!pickerList) return;
  pickerList.remove();
  pickerList = null;
  pickerActive = -1;
  pickerBtn.setAttribute('aria-expanded', 'false');
}
function setPickerActive(i, scroll, peek = true) {
  pickerActive = i;
  hidePeek();
  if (!pickerList) return;
  pickerList.querySelectorAll('li').forEach((li) => li.classList.toggle('active', Number(li.dataset.i) === i));
  const li = pickerList.querySelector(`li[data-i="${i}"]`);
  if (!li) return;
  if (scroll) li.scrollIntoView({ block: 'nearest' });
  if (peek && pickerItems[i]) peekTimer = setTimeout(() => showPeek(pickerItems[i], li), PEEK_DELAY_MS);
}
function choosePickerItem(i) {
  if (i === pickerItems.length) { closePicker(); return showCreateNeed(); }
  const s = pickerItems[i];
  if (!s) return;
  $('serviceType').value = s.id;
  $('serviceType').dispatchEvent(new Event('change'));
  closePicker();
  pickerBtn.focus();
}
function showPeek(def, li) {
  hidePeek();
  if (!def || !pickerList) return;
  const peek = document.createElement('div');
  peek.id = 'needPeek';
  peek.className = 'need-peek';
  peek.innerHTML = `<h4>${esc(def.id)}</h4>
    ${def.description && def.description !== def.id ? `<p class="peek-desc">${esc(def.description)}</p>` : ''}
    <ol>${def.steps.map((st) => `<li>${esc(st.description)}<ul>${st.instructions.map((i) => `<li>${esc(i.text)}</li>`).join('') || '<li><i>no instructions</i></li>'}</ul></li>`).join('')}</ol>`;
  document.body.appendChild(peek);
  // Beside the list (right, else left, else over it), level with the entry.
  const lr = pickerList.getBoundingClientRect();
  const ir = li.getBoundingClientRect();
  const w = peek.offsetWidth, h = peek.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  let left = lr.right + 8;
  if (left + w > vw - 8) left = lr.left - w - 8 >= 8 ? lr.left - w - 8 : Math.max(8, vw - w - 8);
  peek.style.left = `${left}px`;
  peek.style.top = `${Math.max(8, Math.min(ir.top - 8, vh - h - 8))}px`;
}
function hidePeek() {
  clearTimeout(peekTimer);
  peekTimer = null;
  const p = $('needPeek');
  if (p) p.remove();
}
pickerBtn.addEventListener('click', () => (pickerList ? closePicker() : openPicker()));
pickerBtn.addEventListener('keydown', (e) => {
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    if (!pickerList) { openPicker(); if (pickerActive < 0) setPickerActive(0, true); return; }
    const n = pickerItems.length + 1; // + Create new
    setPickerActive(pickerActive < 0 ? 0 : (pickerActive + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true);
  } else if ((e.key === 'Enter' || e.key === ' ') && pickerList) {
    e.preventDefault();
    if (pickerActive >= 0) choosePickerItem(pickerActive); else closePicker();
  } else if (e.key === 'Escape' && pickerList) {
    e.preventDefault();
    e.stopPropagation();
    closePicker();
  } else if (e.key === 'Tab') closePicker();
});
document.addEventListener('mousedown', (e) => {
  if (pickerList && !pickerList.contains(e.target) && !pickerBtn.contains(e.target)) closePicker();
});
window.addEventListener('resize', closePicker);
serviceModal.querySelector('.modal-card').addEventListener('scroll', closePicker);

function syncServicePreview() {
  const def = vasCatalog && vasCatalog.find((s) => s.id === $('serviceType').value);
  const p = $('servicePreview');
  $('serviceConfirmBtn').disabled = !def || serviceState.busy;
  if (!def) { p.style.display = 'none'; return; }
  p.innerHTML = `<strong>${esc(def.id)}</strong> — what will be added:<ol>${def.steps.map((st) =>
    `<li><b>${esc(st.description)}</b><ul>${st.instructions.map((i) => `<li>${esc(i.text)}</li>`).join('') || '<li><i>no instructions</i></li>'}</ul></li>`).join('')}</ol>`;
  p.style.display = 'block';
}

function showServiceError(msg) { const el = $('serviceModalError'); el.textContent = msg; el.style.display = 'block'; }
// ---- Create a new Process Need (master) from the modal, then select it.
function showServiceView(view) {
  const create = view === 'create';
  $('serviceForm').style.display = create ? 'none' : (vasCatalog ? 'block' : 'none');
  $('serviceCreate').style.display = create ? 'block' : 'none';
  $('servicePreview').style.display = create ? 'none' : $('servicePreview').style.display;
  $('serviceConfirmBtn').style.display = create ? 'none' : '';
  $('serviceBackBtn').style.display = create ? '' : 'none';
  $('serviceCreateBtn').style.display = create ? '' : 'none';
  $('serviceModalError').style.display = 'none';
  if (serviceState) {
    $('serviceModalTitle').innerHTML = create ? '<i class="fas fa-wand-magic-sparkles"></i> New Process Need'
      : serviceState.replace ? `<i class="fas fa-right-left"></i> Replace ${esc(serviceState.replace.ProvidedServiceId)}` : '<i class="fas fa-screwdriver-wrench"></i> Add Process Need';
  }
}
function newStepHtml() {
  return `<li class="new-step">
    <input class="field step-name" maxlength="50" placeholder="Step name, e.g. Wrap the item" />
    <textarea class="field step-ins" placeholder="Instructions — one per line (optional)"></textarea>
    <button type="button" class="x-btn" title="Remove step"><i class="fas fa-xmark"></i></button>
  </li>`;
}
function syncNewSteps() {
  const items = $('newNeedSteps').querySelectorAll('.new-step');
  items.forEach((li) => { li.querySelector('.x-btn').style.display = items.length > 1 ? '' : 'none'; });
}
function showCreateNeed() {
  $('serviceCreateOrg').textContent = currentOrg;
  $('newNeedId').value = '';
  $('newNeedDesc').value = '';
  $('newNeedSteps').innerHTML = newStepHtml();
  syncNewSteps();
  $('serviceCreateBtn').disabled = false;
  $('serviceCreateBtn').innerHTML = '<i class="fas fa-plus"></i> Create Process Need';
  showServiceView('create');
  $('newNeedId').focus();
}
$('newNeedAddStep').addEventListener('click', () => {
  $('newNeedSteps').insertAdjacentHTML('beforeend', newStepHtml());
  syncNewSteps();
  const all = $('newNeedSteps').querySelectorAll('.step-name');
  all[all.length - 1].focus();
});
$('newNeedSteps').addEventListener('click', (e) => {
  const x = e.target.closest('.x-btn');
  if (!x) return;
  x.closest('.new-step').remove();
  syncNewSteps();
});
$('serviceBackBtn').addEventListener('click', () => { if (!serviceState || !serviceState.busy) { showServiceView('pick'); pickerBtn.focus(); } });
$('serviceCreateBtn').addEventListener('click', async () => {
  if (!serviceState || serviceState.busy) return;
  const providedServiceId = $('newNeedId').value.trim();
  const steps = [...$('newNeedSteps').querySelectorAll('.new-step')].map((li) => ({
    description: li.querySelector('.step-name').value.trim(),
    instructions: li.querySelector('.step-ins').value.split(/\r?\n/).map((t) => t.trim()).filter(Boolean)
  }));
  if (!providedServiceId) { showServiceError('Give the Process Need a name.'); return $('newNeedId').focus(); }
  const blank = steps.findIndex((st) => !st.description);
  if (blank >= 0) { showServiceError(`Step ${blank + 1} needs a name.`); return $('newNeedSteps').querySelectorAll('.step-name')[blank].focus(); }
  if (vasCatalog && vasCatalog.some((s) => s.id.toLowerCase() === providedServiceId.toLowerCase())) {
    return showServiceError(`"${providedServiceId}" already exists — choose it from the list.`);
  }
  $('serviceModalError').style.display = 'none';
  serviceState.busy = true;
  const btn = $('serviceCreateBtn');
  btn.disabled = $('serviceBackBtn').disabled = $('serviceCancelBtn').disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creating…';
  const res = await apiCall('vas_create_process_need', { org: currentOrg, providedServiceId, description: $('newNeedDesc').value.trim(), steps })
    .catch((e) => ({ success: false, error: e.message }));
  if (!serviceState) return;
  serviceState.busy = false;
  btn.disabled = $('serviceBackBtn').disabled = $('serviceCancelBtn').disabled = false;
  btn.innerHTML = '<i class="fas fa-plus"></i> Create Process Need';
  if (!res.success) {
    if (res.tokenInvalid) { closeServiceModal(true); return handleTokenInvalid(); }
    return showServiceError(res.error || 'Create failed');
  }
  vasCatalog = res.services;
  showServiceView('pick');
  syncServiceOptions();
  $('serviceType').value = res.providedServiceId;
  $('serviceType').dispatchEvent(new Event('change'));
  toast(`Created Process Need ${res.providedServiceId} in ${currentOrg}. Click ${serviceState.replace ? 'Replace' : 'Add'} to put it on this oLPN.`);
  $('serviceConfirmBtn').focus();
});

function closeServiceModal(force) {
  if (!force && serviceState && serviceState.busy) return;
  closePicker();
  serviceModal.style.display = 'none';
  serviceState = null;
}

async function confirmService() {
  if (!serviceState || serviceState.busy) return;
  const providedServiceId = $('serviceType').value;
  if (!providedServiceId) return;
  serviceState.busy = true;
  $('serviceConfirmBtn').disabled = $('serviceCancelBtn').disabled = pickerBtn.disabled = true;
  $('serviceConfirmBtn').innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…';
  const { olpnId, replace } = serviceState;
  const res = replace
    ? await apiCall('vas_replace_service', { org: currentOrg, olpnId, servicePk: replace.PK, providedServiceId })
    : await apiCall('vas_add_service', { org: currentOrg, olpnId, requestorId: $('serviceTarget').value, providedServiceId });
  if (!res.success) {
    if (res.tokenInvalid) { closeServiceModal(true); return handleTokenInvalid(); }
    serviceState.busy = false;
    $('serviceCancelBtn').disabled = pickerBtn.disabled = false;
    $('serviceConfirmBtn').innerHTML = replace ? '<i class="fas fa-right-left"></i> Replace' : '<i class="fas fa-plus"></i> Add';
    syncServicePreview();
    return showServiceError(res.error || 'Save failed');
  }
  closeServiceModal(true);
  await refresh();
  if (res.warning) showStatus(res.warning, 'warn');
  else showStatus(replace ? `Replaced ${res.previous} with ${res.providedServiceId}.` : `Added ${res.providedServiceId} to ${res.target}.`, 'success');
}

$('serviceTarget').addEventListener('change', syncServiceOptions);
$('serviceType').addEventListener('change', () => { syncPickerLabel(); syncServicePreview(); });
$('serviceConfirmBtn').addEventListener('click', confirmService);
$('serviceCancelBtn').addEventListener('click', () => closeServiceModal());
serviceModal.addEventListener('click', (e) => { if (e.target === serviceModal) closeServiceModal(); });

// ---------------------------------------------------------------- Add Pick/Pack instruction modal
const createModal = $('createModal');
const createTarget = $('createTarget');
const createType = $('createType');
const createSeq = $('createSeq');
const createText = $('createText');
const createInstructionId = $('createInstructionId');
const createModalError = $('createModalError');
const createConfirmBtn = $('createConfirmBtn');
const createCancelBtn = $('createCancelBtn');
let createState = null; // { olpnId, targets, busy }

function showCreateError(msg) { createModalError.textContent = msg; createModalError.style.display = 'block'; }

async function openCreateModal(olpnId) {
  createState = { olpnId, targets: [], busy: false };
  $('createOlpnId').textContent = olpnId;
  createModalError.style.display = 'none';
  $('createLoading').style.display = 'block';
  $('createForm').style.display = 'none';
  createConfirmBtn.disabled = true;
  createConfirmBtn.innerHTML = '<i class="fas fa-plus"></i> Add';
  createCancelBtn.disabled = false;
  createText.value = '';
  createType.value = 'Pick';
  createInstructionId.innerHTML = '';
  createModal.style.display = 'flex';
  try {
    const [res, catalog] = await Promise.all([apiCall('olpn_targets', { org: currentOrg, olpnId }), loadInstructionCatalog()]);
    if (!createState || createState.olpnId !== olpnId) return;
    $('createLoading').style.display = 'none';
    if (!res.success || !catalog.success) {
      if (res.tokenInvalid || catalog.tokenInvalid) { closeCreateModal(true); handleTokenInvalid(); return; }
      showCreateError((!res.success ? res.error : catalog.error) || 'Could not load oLPN details');
      return;
    }
    createInstructionId.innerHTML = '<option value="">— Choose an instruction —</option>' +
      catalog.instructions.map((ins) => `<option value="${esc(ins.id)}">${esc(ins.id)}</option>`).join('');
    createState.targets = res.targets;
    createTarget.innerHTML = res.targets.map((t, i) => `<option value="${i}">${esc(t.label)}${t.existingCount ? ` (${t.existingCount} existing)` : ''}</option>`).join('');
    const details = res.targets.filter((t) => t.type === 'OlpnDetail');
    createTarget.value = details.length === 1 ? String(res.targets.indexOf(details[0])) : '0';
    syncCreateSequence();
    $('createForm').style.display = 'block';
    syncCreateButton();
    createInstructionId.focus();
  } catch (error) {
    $('createLoading').style.display = 'none';
    showCreateError(error.message || 'Could not load oLPN details');
  }
}
function syncCreateText() {
  const ins = (instructionCatalog || []).find((i) => i.id === createInstructionId.value);
  createText.value = ins ? ins.text : '';
  syncCreateButton();
}
function syncCreateButton() {
  const valid = (instructionCatalog || []).some((i) => i.id === createInstructionId.value);
  createConfirmBtn.disabled = !valid || !!(createState && createState.busy);
}
// Numbered within target + type; position 1..n+1 (default last).
function syncCreateSequence() {
  const t = createState && createState.targets[Number(createTarget.value)];
  const n = (t && t.countByType && t.countByType[createType.value]) || 0;
  createSeq.innerHTML = positionOptions(n);
}
function closeCreateModal(force) {
  if (!force && createState && createState.busy) return;
  createModal.style.display = 'none';
  createState = null;
}
async function confirmCreate() {
  if (!createState || createState.busy) return;
  const t = createState.targets[Number(createTarget.value)];
  const instructionId = createInstructionId.value;
  const text = createText.value.trim();
  if (!t || !instructionId) return;
  if (!text) { showCreateError('Instruction text cannot be empty.'); createText.focus(); return; }
  createModalError.style.display = 'none';
  createState.busy = true;
  createConfirmBtn.disabled = createCancelBtn.disabled = true;
  createConfirmBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding…';
  const olpnId = createState.olpnId;
  try {
    const res = await apiCall('create_instruction', {
      org: currentOrg, olpnId, targetType: t.type, olpnDetailId: t.olpnDetailId, instructionType: createType.value,
      instructionId, instructionText: text, sequence: Number(createSeq.value)
    });
    if (!res.success) {
      if (res.tokenInvalid) { closeCreateModal(true); handleTokenInvalid(); return; }
      createState.busy = false;
      createCancelBtn.disabled = false;
      syncCreateButton();
      createConfirmBtn.innerHTML = '<i class="fas fa-plus"></i> Add';
      showCreateError(res.error || 'Create failed');
      return;
    }
    closeCreateModal(true);
    await refresh();
    if (res.renumberWarning) showStatus(res.renumberWarning, 'warn');
    else if (res.visibleOnOlpn) showStatus(`Added to ${res.target}: "${res.instructionText}"`, 'success');
    else showStatus(`"${res.instructionText}" was created (PK ${res.pk}), but oLPN ${olpnId} doesn't list it yet.`, 'warn');
  } catch (error) {
    console.error('Create error:', error);
    if (createState) {
      createState.busy = false;
      createCancelBtn.disabled = false;
      syncCreateButton();
      createConfirmBtn.innerHTML = '<i class="fas fa-plus"></i> Add';
    }
    showCreateError(error.message || 'Create failed');
  }
}
createTarget.addEventListener('change', syncCreateSequence);
createType.addEventListener('change', syncCreateSequence);
createInstructionId.addEventListener('change', syncCreateText);
createConfirmBtn.addEventListener('click', confirmCreate);
createCancelBtn.addEventListener('click', () => closeCreateModal());
createModal.addEventListener('click', (e) => { if (e.target === createModal) closeCreateModal(); });
createText.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !createConfirmBtn.disabled) confirmCreate(); });

// ---------------------------------------------------------------- Delete modal (never a native confirm())
const deleteModal = $('deleteModal');
const deleteConfirmBtn = $('deleteConfirmBtn');
const deleteCancelBtn = $('deleteCancelBtn');
let pendingDelete = null; // { run, done }

function openDeleteModal({ title, lead, text, note, run, done }) {
  pendingDelete = { run, done };
  deleteModal.querySelector('#deleteModalTitle span').textContent = title || 'Delete?';
  $('deleteModalLead').innerHTML = lead || 'Are you sure you want to delete this instruction?';
  $('deleteModalText').textContent = text || '(no text)';
  $('deleteModalNote').textContent = note || 'This cannot be undone.';
  $('deleteModalError').style.display = 'none';
  deleteConfirmBtn.disabled = deleteCancelBtn.disabled = false;
  deleteConfirmBtn.innerHTML = '<i class="fas fa-trash-can"></i> Delete';
  deleteModal.style.display = 'flex';
  deleteCancelBtn.focus();
}
function closeDeleteModal() {
  if (deleteConfirmBtn.disabled && pendingDelete) return;
  deleteModal.style.display = 'none';
  pendingDelete = null;
}
async function confirmDelete() {
  const req = pendingDelete;
  if (!req) return;
  deleteConfirmBtn.disabled = deleteCancelBtn.disabled = true;
  deleteConfirmBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting…';
  try {
    const res = await req.run();
    if (!res.success) {
      if (res.tokenInvalid) { pendingDelete = null; deleteModal.style.display = 'none'; handleTokenInvalid(); return; }
      $('deleteModalError').textContent = res.error || 'Delete failed';
      $('deleteModalError').style.display = 'block';
      deleteConfirmBtn.disabled = deleteCancelBtn.disabled = false;
      deleteConfirmBtn.innerHTML = '<i class="fas fa-trash-can"></i> Delete';
      if (res.stale) refresh();
      return;
    }
    pendingDelete = null;
    deleteModal.style.display = 'none';
    await refresh();
    if (res.warning || res.renumberWarning) showStatus(res.warning || res.renumberWarning, 'warn');
    else showStatus(req.done ? req.done(res) : 'Deleted.', 'success');
  } catch (error) {
    console.error('Delete error:', error);
    $('deleteModalError').textContent = error.message || 'Delete failed';
    $('deleteModalError').style.display = 'block';
    deleteConfirmBtn.disabled = deleteCancelBtn.disabled = false;
    deleteConfirmBtn.innerHTML = '<i class="fas fa-trash-can"></i> Delete';
  }
}
deleteConfirmBtn.addEventListener('click', confirmDelete);
deleteCancelBtn.addEventListener('click', closeDeleteModal);
deleteModal.addEventListener('click', (e) => { if (e.target === deleteModal) closeDeleteModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeDiffPopover();
  if (deleteModal.style.display === 'flex') closeDeleteModal();
  if (createModal.style.display === 'flex') closeCreateModal();
  if (serviceModal.style.display === 'flex') closeServiceModal();
});

init();
