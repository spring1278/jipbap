/* ==========================================================================
   우리집 집밥 — fridge.js (냉장고 관리)
   app.js 보다 먼저 로드되며, state·DB·render·toast 등 app.js 의 전역을 사용합니다.
   데이터: IndexedDB kv 'fridge' = [{id, name, qty, unit, place, exp:'YYYY-MM-DD'|'', added}]
   ========================================================================== */
'use strict';

const FR_PLACES = [
  { k: 'fridge', n: '냉장실', e: '🧊' },
  { k: 'freezer', n: '냉동실', e: '❄️' },
  { k: 'room', n: '실온', e: '🧺' },
  { k: 'pantry', n: '팬트리', e: '🥫' }
];
const FR_NAME = Object.fromEntries(FR_PLACES.map((p) => [p.k, p.n]));
const FR_UNITS = ['개', '팩', '봉', '단', '모', '캔', '병', '통', '줄', 'g', 'kg', 'ml', 'L'];
const FR_PRESETS = [['+3일', 3], ['+1주', 7], ['+2주', 14], ['+1달', 30], ['+3달', 90], ['기한 없음', null]];
const FR_SOON = 3; // 이 일수 이하로 남으면 '임박'

/* 냉장고 화면 상태 (저장하지 않는 UI 상태) */
const FR = {
  view: 'board',      // 'board' 한눈에 보기 | 'list' 상세 목록
  q: '', place: 'all', status: 'all', sort: 'exp',
  addOpen: false, addPlace: 'fridge',
  addMode: 'one',     // 'one' 하나씩 | 'bulk' 사진·붙여넣기로 한꺼번에
  bulk: null,         // 붙여넣기 미리보기 [{name, qty, unit, place, exp, merge}]
  cur: null           // 수정 시트에 열린 재료 id
};

/* ---------- 날짜 ---------- */
const frPad = (n) => String(n).padStart(2, '0');
const frYmd = (d) => d.getFullYear() + '-' + frPad(d.getMonth() + 1) + '-' + frPad(d.getDate());
function frToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function frPlus(n) { const d = frToday(); d.setDate(d.getDate() + n); return frYmd(d); }
function frParse(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; }
function frDday(s) { const d = frParse(s); return d ? Math.round((d - frToday()) / 864e5) : null; }
function frLevel(n) { return n == null ? '' : n < 0 ? 'over' : n <= 1 ? 'urgent' : n <= FR_SOON ? 'soon' : ''; }
function frLabel(n) { return n == null ? '기한 없음' : n < 0 ? `${-n}일 지남` : n === 0 ? '오늘까지' : 'D-' + n; }
function frQty(i) { return (+i.qty || 0).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + (i.unit || ''); }
const frByExp = (a, b) => ((frDday(a.exp) ?? 1e9) - (frDday(b.exp) ?? 1e9)) || a.name.localeCompare(b.name, 'ko');
function frHot() { return state.fridge.filter((i) => { const n = frDday(i.exp); return n != null && n <= FR_SOON; }).sort(frByExp); }

/* ---------- 저장 ---------- */
async function frSave() { try { await DB.setKV('fridge', state.fridge); } catch (e) { toast('저장하지 못했어요'); } }
function frPut(item) {
  const i = state.fridge.findIndex((x) => x.id === item.id);
  if (i < 0) state.fridge.push(item); else state.fridge[i] = item;
  frSave(); render();
  if (FR.cur) frFillSheet();
}
function frDel(id) { state.fridge = state.fridge.filter((x) => x.id !== id); frSave(); render(); }

/* ==========================================================================
   화면: 냉장고
   ========================================================================== */
function viewFridge() {
  const hot = frHot();
  const banner = hot.length
    ? `<div class="fr-alert"><b>⏰ 유통기한 임박 ${hot.length}개</b><div class="fr-alert-chips">${hot.map((i) =>
        `<button data-fr-id="${esc(i.id)}">${esc(i.name)}<i>${esc(frLabel(frDday(i.exp)))}</i></button>`).join('')}</div></div>`
    : (state.fridge.length ? `<div class="fr-alert calm">유통기한이 임박한 재료가 없어요 👍</div>` : '');

  const toggle = `<div class="fr-bar">
      <div class="fr-seg" role="tablist">
        <button role="tab" data-fr-view="board" aria-selected="${FR.view === 'board'}">한눈에 보기</button>
        <button role="tab" data-fr-view="list" aria-selected="${FR.view === 'list'}">상세 목록</button>
      </div>
      <button class="btn small ghost fr-photo-btn" id="fr-photo-open" aria-label="사진으로 담기">📷</button>
      <button class="btn small" id="fr-add-toggle" aria-expanded="${FR.addOpen}">${FR.addOpen ? '접기' : '+ 재료 담기'}</button>
    </div>`;

  const body = !state.fridge.length
    ? (FR.addOpen ? '' : `<div class="empty"><span class="big">🧊</span>냉장고가 비어 있어요.<br>'+ 재료 담기'로 하나씩 넣거나,<br>📷 냉장고·영수증 사진으로 한꺼번에 담아 보세요.
        <div style="display:flex;gap:8px;justify-content:center;margin-top:14px"><button class="btn small ghost" data-fr-open-mode="bulk">📷 사진·목록으로 담기</button><button class="btn small" data-fr-open-mode="one">+ 하나씩 담기</button></div></div>`)
    : (FR.view === 'board' ? frBoardHTML() : frListHTML());

  return `${banner}${toggle}${FR.addOpen ? frAddHTML() : ''}${body}${frRecoHTML()}`;
}

function frTileHTML(i) {
  const n = frDday(i.exp), l = frLevel(n);
  return `<button class="fr-tile ${l}" data-fr-id="${esc(i.id)}"><b>${esc(i.name)}</b><span class="fr-q">${esc(frQty(i))}</span><span class="fr-dd ${l}">${esc(frLabel(n))}</span></button>`;
}
function frBoardHTML() {
  return `<div class="fr-board">${FR_PLACES.map((p) => {
    const items = state.fridge.filter((i) => i.place === p.k).sort(frByExp);
    return `<section class="fr-comp fr-${p.k}">
      <header><h3>${p.e} ${p.n}</h3><span>${items.length}개</span><button data-fr-addto="${p.k}" aria-label="${p.n}에 재료 담기">＋</button></header>
      ${items.length ? `<div class="fr-tiles">${items.map(frTileHTML).join('')}</div>` : `<p class="fr-empty">비어 있어요</p>`}
    </section>`;
  }).join('')}</div>`;
}

function frFiltered() {
  const q = FR.q.trim().toLowerCase();
  let a = state.fridge.filter((i) => (FR.place === 'all' || i.place === FR.place) &&
    (!q || i.name.toLowerCase().includes(q)));
  if (FR.status === 'soon') a = a.filter((i) => { const n = frDday(i.exp); return n != null && n >= 0 && n <= FR_SOON; });
  if (FR.status === 'over') a = a.filter((i) => { const n = frDday(i.exp); return n != null && n < 0; });
  const sorts = { exp: frByExp, name: (x, y) => x.name.localeCompare(y.name, 'ko'), new: (x, y) => (y.added || 0) - (x.added || 0) };
  return a.sort(sorts[FR.sort] || frByExp);
}
function frRowHTML(i) {
  const n = frDday(i.exp), l = frLevel(n);
  const exp = i.exp ? ' · ' + i.exp.slice(5).replace('-', '/') + '까지' : '';
  return `<button class="fr-row fr-${esc(i.place)}" data-fr-id="${esc(i.id)}">
    <b>${esc(i.name)}</b><small>${esc(FR_NAME[i.place] || '')} · ${esc(frQty(i))}${esc(exp)}</small>
    <span class="fr-dd ${l}">${esc(frLabel(n))}</span></button>`;
}
function frListHTML() {
  const places = [{ k: 'all', n: '전체' }, ...FR_PLACES].map((p) =>
    `<button class="filter-pill ${FR.place === p.k ? 'active' : ''}" data-fr-place="${p.k}">${p.n}</button>`).join('');
  const stats = [['all', '모든 기한'], ['soon', `임박(${FR_SOON}일 이내)`], ['over', '기한 지남']].map(([k, n]) =>
    `<button class="filter-pill ${FR.status === k ? 'active' : ''}" data-fr-status="${k}">${n}</button>`).join('');
  return `
    <div class="fr-tools">
      <div class="search-box"><span class="s-icon">🔍</span><input id="fr-q" type="search" placeholder="재료 검색" value="${esc(FR.q)}" autocomplete="off"></div>
      <select id="fr-sort" class="fr-select" aria-label="정렬">
        <option value="exp" ${FR.sort === 'exp' ? 'selected' : ''}>유통기한 임박순</option>
        <option value="name" ${FR.sort === 'name' ? 'selected' : ''}>이름순</option>
        <option value="new" ${FR.sort === 'new' ? 'selected' : ''}>최근 담은 순</option>
      </select>
    </div>
    <div class="filter-bar">${places}</div>
    <div class="filter-bar">${stats}</div>
    <div id="fr-list-box">${frListBody()}</div>`;
}
function frListBody() {
  const a = frFiltered();
  return `<div class="fr-count">${a.length}개 재료</div>` +
    (a.length ? `<div class="fr-list">${a.map(frRowHTML).join('')}</div>` : `<div class="empty" style="padding:24px">조건에 맞는 재료가 없어요.</div>`);
}

/* ---------- 재료 담기 폼 (접이식) ---------- */
function frAddHTML() {
  const tabs = `<div class="fr-seg fr-mode" role="tablist">
      <button role="tab" data-fr-mode="one" aria-selected="${FR.addMode === 'one'}">하나씩 담기</button>
      <button role="tab" data-fr-mode="bulk" aria-selected="${FR.addMode === 'bulk'}">📷 한꺼번에 담기</button>
    </div>`;
  return `<div class="card fr-add">${tabs}${FR.addMode === 'bulk' ? frBulkHTML() : frOneHTML()}</div>`;
}
function frOneHTML() {
  return `<form id="fr-add-form" autocomplete="off">
    <div class="field"><label for="fr-name">재료 이름</label><input type="text" id="fr-name" placeholder="예: 두부, 대파, 우유" required></div>
    <div class="row-2">
      <div class="field"><label for="fr-qty">수량</label><input type="number" id="fr-qty" min="0" step="any" inputmode="decimal" value="1"></div>
      <div class="field"><label for="fr-unit">단위</label><input type="text" id="fr-unit" list="fr-units" value="개"></div>
    </div>
    <datalist id="fr-units">${FR_UNITS.map((u) => `<option>${u}</option>`).join('')}</datalist>
    <div class="field"><label>보관 위치</label><div class="fr-places">${FR_PLACES.map((p) =>
      `<button type="button" class="fr-place fr-${p.k} ${FR.addPlace === p.k ? 'on' : ''}" data-fr-addplace="${p.k}">${p.n}</button>`).join('')}</div></div>
    <div class="field"><label for="fr-exp">유통기한 <span class="hint">비워 두면 '기한 없음'</span></label>
      <input type="date" id="fr-exp" class="fr-date">
      <div class="tag-suggest">${FR_PRESETS.map(([t, d]) => `<button type="button" data-fr-preset="${d ?? ''}">${t}</button>`).join('')}</div></div>
    <button class="btn green" type="submit" style="width:100%">냉장고에 담기</button>
  </form>`;
}

/* ---------- 냉털 메뉴 추천 ---------- */
function frRecoHTML() {
  return `<div class="section-title" style="margin-top:28px">🍳 오늘의 냉털 메뉴 <span class="section-sub">급한 재료부터 쓰기</span></div>
    <div class="card fr-reco">
      <p>지금 냉장고에 든 재료로 무엇을 만들지 물어보세요.</p>
      <div class="field" style="margin-bottom:10px"><input type="text" id="fr-req" placeholder="추가 요청(선택) — 예: 20분 안에, 아이 반찬, 안 맵게"></div>
      <div class="fr-reco-btns">
        <button class="btn" id="fr-ask-claude">🤖 Claude에게 묻기</button>
        <button class="btn ghost" id="fr-copy">질문 복사</button>
      </div>
      <button class="btn small green" id="fr-my-reco" style="margin-top:10px">📖 내 레시피 중에서 찾기</button>
      <p class="fr-note">'Claude에게 묻기'를 누르면 냉장고 재료와 유통기한이 담긴 질문이 채워진 채로 Claude 창이 열려요. 보내기만 누르면 돼요.</p>
    </div>
    <div id="fr-reco-result"></div>`;
}
function frPrompt() {
  const lines = [...state.fridge].sort(frByExp).map((i) => {
    const n = frDday(i.exp);
    const left = n == null ? '기한 없음' : n < 0 ? `${-n}일 지남` : n === 0 ? '오늘까지' : `${n}일 남음`;
    return `- ${i.name} ${frQty(i)} (${FR_NAME[i.place]}, ${left})`;
  }).join('\n');
  const reqEl = $('#fr-req');
  const req = reqEl ? reqEl.value.trim() : '';
  return `우리 집 냉장고에 지금 있는 재료야 (유통기한 급한 순):
${lines || '(재료 없음)'}

이 재료로 오늘 만들 수 있는 '냉털'(냉장고 털이) 집밥 메뉴 3가지를 추천해 줘.
- 유통기한이 오늘·내일이거나 임박한 재료를 먼저 써 줘. 이미 지난 재료는 상태를 확인하라고 짧게 알려 줘.
- 목록에 없는 재료는 최소한으로. 기본 양념(소금, 간장, 설탕, 식용유, 참기름, 고춧가루, 다진 마늘, 후추)은 있다고 생각해.
- 메뉴마다 걸리는 시간, 쓰는 재료, 따로 필요한 재료, 간단한 조리 순서(3~5단계)를 알려 줘.${req ? `\n- 추가 요청: ${req}` : ''}`;
}
function frMyReco() {
  const box = $('#fr-reco-result');
  const have = state.fridge.map((i) => i.name.toLowerCase());
  const hot = frHot().map((i) => i.name.toLowerCase());
  const hit = (ing, list) => list.some((h) => ing.includes(h) || h.includes(ing));
  const scored = state.recipes.map((r) => {
    const ings = (r.ingredients || []).map((i) => (i.name || '').toLowerCase().trim()).filter(Boolean);
    if (!ings.length) return null;
    const matched = ings.filter((g) => hit(g, have));
    const hotUsed = ings.filter((g) => hit(g, hot));
    const missing = ings.filter((g) => !hit(g, have));
    return { r, ratio: matched.length / ings.length, hotUsed, missing, score: matched.length / ings.length + hotUsed.length * 0.15 };
  }).filter((x) => x && x.ratio > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) { box.innerHTML = `<div class="empty"><span class="big">🧺</span>냉장고 재료로 만들 수 있는 내 레시피가 없어요.<br>Claude에게 물어보세요.</div>`; return; }
  box.innerHTML = scored.slice(0, 8).map(({ r, ratio, hotUsed, missing }) => {
    const pct = Math.round(ratio * 100);
    const hotTxt = hotUsed.length ? `<div class="reco-missing">⏰ 급한 재료 사용: <b>${hotUsed.map(esc).join(', ')}</b></div>` : '';
    const miss = missing.length ? `<div class="reco-missing">부족한 재료: <b>${missing.slice(0, 6).map(esc).join(', ')}</b></div>`
      : `<div class="reco-missing" style="color:var(--green)">가진 재료로 충분해요! 🎉</div>`;
    return `<div class="card reco-card" data-id="${esc(r.id)}"><div class="reco-head"><h3>${esc(r.title)}</h3><span class="match-badge ${pct >= 100 ? '' : 'partial'}">${pct}% 준비됨</span></div>${hotTxt}${miss}</div>`;
  }).join('');
  $$('.reco-card', box).forEach((c) => c.addEventListener('click', () => { state.detailId = c.dataset.id; render(); }));
}

/* ---------- 이벤트 ---------- */
function frOpenAdd(open, place, mode) {
  FR.addOpen = open;
  if (place) FR.addPlace = place;
  if (mode) FR.addMode = mode;
  render();
  if (!open) return;
  const n = $(FR.addMode === 'bulk' ? '.fr-add' : '#fr-name');
  if (n) { n.scrollIntoView({ block: FR.addMode === 'bulk' ? 'start' : 'center' }); if (FR.addMode === 'one') n.focus(); }
}
function bindFridge() {
  const view = $('#view');
  view.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || state.tab !== 'fridge' || state.detailId) return;
    const d = b.dataset;
    if (d.frId) frOpenSheet(d.frId);
    else if (d.frView) { FR.view = d.frView; render(); }
    else if (d.frAddto) frOpenAdd(true, d.frAddto);
    else if (d.frAddplace) { FR.addPlace = d.frAddplace; $$('.fr-place').forEach((x) => x.classList.toggle('on', x.dataset.frAddplace === FR.addPlace)); }
    else if ('frPreset' in d) $('#fr-exp').value = d.frPreset === '' ? '' : frPlus(+d.frPreset);
    else if (d.frPlace) { FR.place = d.frPlace; render(); }
    else if (d.frStatus) { FR.status = d.frStatus; render(); }
    else if (b.id === 'fr-add-toggle') frOpenAdd(!FR.addOpen, null, FR.addOpen ? null : 'one');
    else if (b.id === 'fr-photo-open') frOpenAdd(!(FR.addOpen && FR.addMode === 'bulk'), null, 'bulk');
    else if (d.frOpenMode) frOpenAdd(true, null, d.frOpenMode);
    else if (d.frMode) { FR.addMode = d.frMode; render(); }
    else if (b.id === 'fr-photo-claude') frPhotoClaude();
    else if (b.id === 'fr-photo-copy') frPhotoCopy();
    else if (b.id === 'fr-bulk-parse') frBulkParse();
    else if (b.id === 'fr-bulk-save') frBulkSave();
    else if (b.id === 'fr-bulk-reset') { FR.bulk = null; render(); }
    else if (d.frBdel) { FR.bulk.splice(+d.frBdel, 1); if (!FR.bulk.length) FR.bulk = null; render(); }
    else if (b.id === 'fr-my-reco') frMyReco();
    else if (b.id === 'fr-ask-claude') frAskClaude();
    else if (b.id === 'fr-copy') frCopy();
  };
  const form = $('#fr-add-form');
  if (form) form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#fr-name').value.trim();
    if (!name) return;
    state.fridge.push({ id: uid(), name, qty: Math.max(0, +$('#fr-qty').value || 0), unit: $('#fr-unit').value.trim(), place: FR.addPlace, exp: $('#fr-exp').value || '', added: Date.now() });
    frSave(); render();
    toast(`${name}을(를) ${FR_NAME[FR.addPlace]}에 담았어요`);
    const n = $('#fr-name'); if (n) n.focus();
  });
  const q = $('#fr-q');
  if (q) q.addEventListener('input', () => { FR.q = q.value; $('#fr-list-box').innerHTML = frListBody(); });
  const s = $('#fr-sort');
  if (s) s.addEventListener('change', () => { FR.sort = s.value; $('#fr-list-box').innerHTML = frListBody(); });
  const req = $('#fr-req');
  if (req) req.addEventListener('keydown', (e) => { if (e.key === 'Enter') frAskClaude(); });
  const bulkText = $('#fr-bulk-text');
  if (bulkText) bulkText.addEventListener('input', () => { FR.bulkText = bulkText.value; });
  $$('[data-fr-b]').forEach((el) => el.addEventListener('change', () => {
    const [idx, key] = el.dataset.frB.split(':');
    const row = FR.bulk && FR.bulk[+idx]; if (!row) return;
    row[key] = key === 'qty' ? Math.max(0, +el.value || 0) : el.value.trim();
    frMarkMerge(row);
    const tag = $(`[data-fr-merge="${idx}"]`); if (tag) tag.classList.toggle('hidden', !row.merge);
  }));
}

function frAskClaude() {
  if (!state.fridge.length) { toast('냉장고에 재료를 먼저 담아 주세요'); return; }
  const url = 'https://claude.ai/new?q=' + encodeURIComponent(frPrompt());
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;
}
async function frCopy() {
  if (!state.fridge.length) { toast('냉장고에 재료를 먼저 담아 주세요'); return; }
  try { await navigator.clipboard.writeText(frPrompt()); toast('질문을 복사했어요. Claude에 붙여 넣으세요'); }
  catch (e) { toast('복사하지 못했어요'); }
}

/* ---------- 재료 수정 시트 (누르면 바로 저장) ---------- */
function frOpenSheet(id) {
  FR.cur = id;
  let ov = $('#fr-sheet');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'fr-sheet'; ov.className = 'modal';
    ov.innerHTML = `<div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="fr-s-title"><div class="modal-head">
      <button class="link-btn" data-fr-s="close">닫기</button><strong id="fr-s-title">재료 수정</strong><span class="fr-saved">자동 저장</span></div>
      <div class="modal-body" id="fr-s-body"></div></div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', frSheetClick);
    ov.addEventListener('change', frSheetChange);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && FR.cur) frCloseSheet(); });
  }
  ov.classList.remove('hidden');
  frFillSheet();
}
function frCloseSheet() { FR.cur = null; const ov = $('#fr-sheet'); if (ov) ov.classList.add('hidden'); }
function frCurItem() { return state.fridge.find((x) => x.id === FR.cur); }
function frFillSheet() {
  const i = frCurItem();
  if (!i) { frCloseSheet(); return; }
  const n = frDday(i.exp), l = frLevel(n);
  $('#fr-s-body').innerHTML = `
    <div class="field"><label for="fr-s-name">재료 이름</label><input type="text" id="fr-s-name" value="${esc(i.name)}"></div>
    <div class="field"><label>보관 위치 <span class="hint">누르면 바로 옮겨져요</span></label>
      <div class="fr-places">${FR_PLACES.map((p) => `<button type="button" class="fr-place fr-${p.k} ${i.place === p.k ? 'on' : ''}" data-fr-mv="${p.k}">${p.n}</button>`).join('')}</div></div>
    <div class="field"><label>수량</label>
      <div class="fr-step"><button type="button" data-fr-dq="-1" aria-label="하나 줄이기">−</button>
        <input type="number" id="fr-s-qty" min="0" step="any" inputmode="decimal" value="${esc(i.qty)}">
        <input type="text" id="fr-s-unit" list="fr-units-s" value="${esc(i.unit || '')}" aria-label="단위">
        <button type="button" data-fr-dq="1" aria-label="하나 늘리기">＋</button></div>
      <datalist id="fr-units-s">${FR_UNITS.map((u) => `<option>${u}</option>`).join('')}</datalist></div>
    <div class="field"><label for="fr-s-exp">유통기한 <span class="fr-dd ${l}">${esc(frLabel(n))}</span></label>
      <input type="date" id="fr-s-exp" class="fr-date" value="${esc(i.exp || '')}">
      <div class="tag-suggest">${FR_PRESETS.map(([t, d]) => `<button type="button" data-fr-ed="${d ?? ''}">${d == null ? t : '오늘 ' + t}</button>`).join('')}</div></div>
    <button type="button" class="btn" data-fr-s="done" style="width:100%;margin-top:6px">✅ 소비 완료 — 다 먹었어요</button>`;
}
function frSheetClick(e) {
  if (e.target.id === 'fr-sheet') { frCloseSheet(); return; }
  const b = e.target.closest('button'); if (!b) return;
  const i = frCurItem(); if (!i) return;
  const d = b.dataset;
  if (d.frS === 'close') frCloseSheet();
  else if (d.frMv) { frPut({ ...i, place: d.frMv }); toast(`${i.name} → ${FR_NAME[d.frMv]}`); }
  else if (d.frDq) frPut({ ...i, qty: Math.max(0, Math.round(((+i.qty || 0) + (+d.frDq)) * 100) / 100) });
  else if ('frEd' in d) frPut({ ...i, exp: d.frEd === '' ? '' : frPlus(+d.frEd) });
  else if (d.frS === 'done') {
    const keep = { ...i };
    frCloseSheet(); frDel(i.id);
    toast(`${i.name} 소비 완료`, { label: '되돌리기', run: () => frPut(keep) });
  }
}
function frSheetChange(e) {
  const i = frCurItem(); if (!i) return;
  const t = e.target;
  if (t.id === 'fr-s-name' && t.value.trim()) frPut({ ...i, name: t.value.trim() });
  else if (t.id === 'fr-s-qty') frPut({ ...i, qty: Math.max(0, +t.value || 0) });
  else if (t.id === 'fr-s-unit') frPut({ ...i, unit: t.value.trim() });
  else if (t.id === 'fr-s-exp') frPut({ ...i, exp: t.value || '' });
}

/* ==========================================================================
   사진·목록으로 한꺼번에 담기
   1) Claude 창을 열어 사진을 올리면 '이름 | 수량 | 단위 | 보관칸 | 남은 일수' 형식으로 답을 받음
   2) 그 답(또는 직접 쓴 "두부 1모, 대파 1단")을 붙여넣으면 미리보기 → 한 번에 담기
   ========================================================================== */
FR.bulkText = '';

/* 보관 칸·유통기한 어림용 사전 (붙여넣은 글에 칸·기한이 없을 때만 사용) */
const FR_GUESS = [
  // [키워드들, 보관칸, 기본 보관 일수(null=기한 없음)]
  [['김치', '깍두기', '장아찌', '젓갈', '단무지', '피클'], 'fridge', 60],
  [['냉동', '만두', '아이스크림', '얼음', '동그랑땡', '너겟', '돈까스', '새우'], 'freezer', 90],
  [['쌀', '현미', '잡곡', '밀가루', '부침가루', '튀김가루', '설탕', '소금'], 'pantry', null],
  [['라면', '국수', '소면', '파스타', '스파게티', '당면', '통조림', '캔', '참치', '스팸', '햇반', '즉석밥', '카레', '짜장', '가루', '시리얼', '조미김', '김밥김', '구운김', '미역', '다시마', '멸치', '건새우', '식용유', '올리브유', '참기름', '들기름', '간장', '식초', '고추장', '된장', '쌈장', '소스', '케첩', '마요네즈', '꿀', '올리고당', '물엿'], 'pantry', 365],
  [['감자', '고구마', '양파', '바나나', '마늘', '단호박', '귤', '감'], 'room', 14],
  [['고기', '돼지', '소고기', '닭', '삼겹', '목살', '앞다리', '불고기', '다짐육', '다진', '생선', '고등어', '연어', '오징어', '조개', '회'], 'fridge', 3],
  [['두부', '순두부', '콩나물', '숙주', '시금치', '상추', '깻잎', '부추', '버섯', '어묵'], 'fridge', 4],
  [['우유', '요거트', '요구르트', '생크림'], 'fridge', 7],
  [['대파', '쪽파', '애호박', '호박', '오이', '가지', '파프리카', '피망', '브로콜리', '양배추', '배추', '당근', '무', '청경채', '고추', '토마토', '사과', '배', '딸기', '포도', '레몬'], 'fridge', 10],
  [['계란', '달걀', '메추리알'], 'fridge', 21],
  [['햄', '소시지', '베이컨', '맛살', '치즈', '버터'], 'fridge', 14]
];
function frGuess(name) {
  const n = name.replace(/\s/g, '');
  if (n === '김') return { place: 'pantry', days: 365 };
  for (const [keys, place, days] of FR_GUESS) if (keys.some((k) => n.includes(k))) return { place, days };
  return { place: 'fridge', days: null };
}
/* 칸이 정해졌을 때의 기본 보관 일수 (냉동하면 훨씬 오래감) */
function frDefaultExp(g, place) {
  if (g.days == null) return '';
  return frPlus(place === 'freezer' ? Math.max(g.days, 30) : g.days);
}
function frPlaceOf(word) {
  const w = (word || '').replace(/\s/g, '');
  if (/냉동/.test(w)) return 'freezer';
  if (/냉장/.test(w)) return 'fridge';
  if (/팬트리|찬장|수납|선반|pantry/i.test(w)) return 'pantry';
  if (/실온|상온/.test(w)) return 'room';
  return null;
}
/* '5', '5일', 'D-5', '2026-12-20', '12/20', '없음' → 'YYYY-MM-DD' | '' | undefined(모름) */
function frExpOf(raw) {
  const t = (raw || '').trim();
  if (!t) return undefined;
  if (/없음|무기한|해당\s*없|-$|^x$/i.test(t)) return '';
  let m = /(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${frPad(+m[2])}-${frPad(+m[3])}`;
  m = /^(\d{1,2})[/.월]\s*(\d{1,2})일?$/.exec(t);
  if (m) {
    const y = frToday().getFullYear();
    let d = new Date(y, +m[1] - 1, +m[2]);
    if (d - frToday() < -60 * 864e5) d = new Date(y + 1, +m[1] - 1, +m[2]); // 연말에 1월 날짜 → 내년
    return frYmd(d);
  }
  m = /(-?\d+)\s*(일|주|개월|달)?/.exec(t.replace(/^D-?/i, ''));
  if (m) { const k = { '주': 7, '개월': 30, '달': 30 }[m[2]] || 1; return frPlus(Math.max(-30, Math.min(3650, +m[1] * k))); }
  return undefined;
}
/* "계란 10개" → {name:'계란', qty:10, unit:'개'} */
function frSplitQty(str) {
  const t = str.trim().replace(/\s+/g, ' ');
  let m = /^(.+?)\s*[x×]?\s*(\d+(?:\.\d+)?)\s*([가-힣a-zA-Z]{0,3})$/.exec(t);
  if (m && m[1].trim()) return { name: m[1].trim(), qty: +m[2], unit: m[3] || '개' };
  m = /^(\d+(?:\.\d+)?)\s*([가-힣a-zA-Z]{0,3})\s+(.+)$/.exec(t);
  if (m) return { name: m[3].trim(), qty: +m[1], unit: m[2] || '개' };
  return { name: t, qty: 1, unit: '개' };
}
function frCleanName(s) {
  return (s || '').replace(/\*\*|__|`/g, '').replace(/^[\s\-*•·▪︎◦✓✔☑️\d]+[.)]\s+/, '').replace(/^[\s\-*•·▪︎◦✓✔]+/, '').trim();
}
function frParseBulk(text) {
  const out = [];
  let section = null; // "냉장실:" 같은 제목 줄이 정한 칸
  const fenced = (text || '').match(/```[a-z]*\n?([\s\S]*?)(```|$)/gi);
  const body = fenced ? fenced.map((b) => b.replace(/```[a-z]*/gi, '')).join('\n') : (text || '');
  const lines = body.split(/\r?\n/);
  for (let raw of lines) {
    let line = raw.trim();
    if (!line) continue;
    if (/^\|?\s*:?-{2,}/.test(line)) continue;                         // 마크다운 표 구분선
    if (/이름\s*\|\s*수량/.test(line) || /^형식\s*:/.test(line)) continue; // 머리글
    line = line.replace(/^\|/, '').replace(/\|$/, '');
    if (line.includes('|')) {
      const f = line.split('|').map((x) => x.trim());
      let name = frCleanName(f[0]);
      if (!name || name.length > 30) continue;
      const unsure = /\(\?\)|\?$/.test(name);
      name = name.replace(/\s*\(\?\)|\?$/g, '').trim();
      const g = frGuess(name);
      const place = frPlaceOf(f[3]) || section || g.place;
      const exp = frExpOf(f[4]);
      out.push({
        name, unsure, qty: Math.max(0, parseFloat(f[1]) || 1), unit: (f[2] || '개').replace(/[\d.]/g, '').trim() || '개',
        place, exp: exp !== undefined ? exp : frDefaultExp(g, place)
      });
      continue;
    }
    // 제목 줄 처리: "냉장실:" / "## 냉동실" / "[실온] 감자, 양파"
    const head = /^[#\s\[(]*(냉장실?|냉동실?|실온|상온|팬트리)[\])\s]*[:：]?\s*(.*)$/.exec(line);
    if (head) { section = frPlaceOf(head[1]); line = head[2]; if (!line) continue; }
    if (/[.!?]$|(요|다|죠|니다)$/.test(line)) continue; // 설명 문장은 건너뜀
    for (const tok of line.split(/[,，、;·]|\s\/\s/)) {
      const c = frCleanName(tok);
      if (!c || c.length > 30) continue;
      const { name, qty, unit } = frSplitQty(c);
      if (!/[가-힣a-zA-Z]/.test(name)) continue;
      const g = frGuess(name);
      const place = section || g.place;
      out.push({ name, qty, unit, place, exp: frDefaultExp(g, place) });
    }
  }
  out.forEach(frMarkMerge);
  return out;
}
function frMarkMerge(row) {
  row.merge = state.fridge.some((x) => x.name === row.name && x.place === row.place && (x.unit || '') === (row.unit || ''));
}

function frBulkHTML() {
  if (FR.bulk) {
    const rows = FR.bulk.map((r, i) => `<div class="fr-brow">
      <div class="fr-brow-top">
        <input type="text" value="${esc(r.name)}" data-fr-b="${i}:name" aria-label="재료 이름">
        <button type="button" class="fr-bdel" data-fr-bdel="${i}" aria-label="${esc(r.name)} 빼기">✕</button>
      </div>
      <div class="fr-brow-grid">
        <input type="number" min="0" step="any" inputmode="decimal" value="${esc(r.qty)}" data-fr-b="${i}:qty" aria-label="수량">
        <input type="text" list="fr-units" value="${esc(r.unit)}" data-fr-b="${i}:unit" aria-label="단위">
        <select data-fr-b="${i}:place" aria-label="보관 위치">${FR_PLACES.map((p) => `<option value="${p.k}" ${r.place === p.k ? 'selected' : ''}>${p.n}</option>`).join('')}</select>
        <input type="date" value="${esc(r.exp)}" data-fr-b="${i}:exp" aria-label="유통기한">
      </div>
      ${r.unsure ? `<span class="fr-merge">사진에서 확실하지 않아요 — 확인해 주세요</span>` : ''}
      <span class="fr-merge ${r.merge ? '' : 'hidden'}" data-fr-merge="${i}">이미 있는 재료 — 수량을 더해요</span>
    </div>`).join('');
    return `<div class="fr-bulk">
      <p class="fr-bulk-title"><b>${FR.bulk.length}개</b>를 찾았어요. 고칠 곳만 고치고 담으세요.</p>
      <p class="fr-note" style="margin:0 0 10px">유통기한이 적혀 있지 않은 재료는 보통 보관 기간으로 어림해 두었어요.</p>
      <datalist id="fr-units">${FR_UNITS.map((u) => `<option>${u}</option>`).join('')}</datalist>
      <div class="fr-brows">${rows}</div>
      <div class="fr-reco-btns" style="margin-top:12px">
        <button type="button" class="btn ghost" id="fr-bulk-reset">다시 붙여넣기</button>
        <button type="button" class="btn green" id="fr-bulk-save">${FR.bulk.length}개 모두 담기</button>
      </div></div>`;
  }
  return `<div class="fr-bulk">
    <div class="fr-stepbox">
      <b><span class="fr-num">1</span>사진으로 목록 만들기 <span class="hint">(사진이 없으면 건너뛰기)</span></b>
      <p>버튼을 누르면 질문이 채워진 Claude 창이 열려요. 거기에 <b>냉장고 안·장바구니·영수증 사진</b>을 올리고 보내면, 재료 목록을 정리해 줘요.</p>
      <div class="fr-reco-btns">
        <button type="button" class="btn" id="fr-photo-claude">📷 Claude 열기</button>
        <button type="button" class="btn ghost" id="fr-photo-copy">질문 복사</button>
      </div>
    </div>
    <div class="fr-stepbox">
      <b><span class="fr-num">2</span>목록 붙여넣기</b>
      <p>Claude의 답을 통째로 복사해 붙여넣으세요. 직접 써도 돼요. 예: <i>두부 1모, 대파 1단, 계란 10개</i></p>
      <textarea id="fr-bulk-text" rows="6" placeholder="두부 | 1 | 모 | 냉장 | 5&#10;냉동만두 | 1 | 봉 | 냉동 | 90&#10;또는: 감자 4개, 양파 3개, 우유 2팩">${esc(FR.bulkText)}</textarea>
      <button type="button" class="btn green" id="fr-bulk-parse" style="width:100%;margin-top:10px">목록 확인하기</button>
    </div>
  </div>`;
}

function frPhotoPrompt() {
  return `첨부한 사진(냉장고 안, 장바구니, 영수증 등)에 보이는 식재료를 우리 집 냉장고 앱에 넣을 수 있게 정리해 줘.
오늘은 ${frYmd(frToday())}이야.

아래 형식으로, 한 줄에 재료 하나씩, 코드 블록 하나 안에 써 줘. 설명은 코드 블록 밖에 한두 줄만.
형식: 이름 | 수량 | 단위 | 보관칸 | 유통기한까지 남은 일수

- 이름은 '두부', '대파', '돼지고기 앞다리'처럼 짧게. 상표 이름은 빼 줘.
- 보관칸은 냉장, 냉동, 실온, 팬트리 중 하나.
- 포장에 날짜가 보이면 오늘 기준 남은 일수로 계산하고, 안 보이면 그 재료를 보통 보관하는 기간으로 어림해 줘. 쌀·건면처럼 기한이 의미 없으면 '없음'.
- 수량을 알기 어려우면 1. 소금·간장 같은 기본 양념은 빼도 돼.
- 사진에서 확실하지 않은 재료는 이름 뒤에 (?)를 붙여 줘.

예시:
두부 | 1 | 모 | 냉장 | 5
냉동만두 | 1 | 봉 | 냉동 | 90
감자 | 4 | 개 | 실온 | 14`;
}
function frPhotoClaude() {
  const url = 'https://claude.ai/new?q=' + encodeURIComponent(frPhotoPrompt());
  const w = window.open(url, '_blank', 'noopener');
  if (!w) location.href = url;
}
async function frPhotoCopy() {
  try { await navigator.clipboard.writeText(frPhotoPrompt()); toast('질문을 복사했어요. Claude에 사진과 함께 붙여 넣으세요'); }
  catch (e) { toast('복사하지 못했어요'); }
}
function frBulkParse() {
  const ta = $('#fr-bulk-text');
  FR.bulkText = ta ? ta.value : FR.bulkText;
  const rows = frParseBulk(FR.bulkText);
  if (!rows.length) { toast('재료를 찾지 못했어요. "두부 1모, 대파 1단"처럼 써 보세요'); return; }
  FR.bulk = rows;
  render();
  const top = $('.fr-add'); if (top) top.scrollIntoView({ block: 'start' });
}
function frBulkSave() {
  if (!FR.bulk || !FR.bulk.length) return;
  let added = 0, merged = 0;
  const now = Date.now();
  FR.bulk.forEach((r, i) => {
    if (!r.name) return;
    const ex = state.fridge.find((x) => x.name === r.name && x.place === r.place && (x.unit || '') === (r.unit || ''));
    if (ex) {
      ex.qty = Math.round(((+ex.qty || 0) + (+r.qty || 0)) * 100) / 100;
      if (r.exp && (!ex.exp || r.exp < ex.exp)) ex.exp = r.exp; // 더 급한 날짜를 남김
      merged++;
    } else {
      state.fridge.push({ id: uid(), name: r.name, qty: +r.qty || 0, unit: r.unit || '', place: r.place, exp: r.exp || '', added: now - i });
      added++;
    }
  });
  FR.bulk = null; FR.bulkText = ''; FR.addOpen = false; FR.view = 'board';
  frSave(); render();
  toast(`${added}개 담았어요${merged ? ` · ${merged}개는 수량을 더했어요` : ''}`);
}
