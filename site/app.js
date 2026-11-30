const categories = {
  all: '전체',
  public: '공공기관',
  finance: '금융·증권',
  telecom: '통신',
  commerce: '유통·커머스',
  platform: '플랫폼',
  other: '기타 업종',
};

const statuses = {
  suspected: '의심',
  investigating: '조사 착수',
  confirmed: '유출 확인',
  sanctioned: '제재 발표',
};

const $ = (selector, scope = document) => scope.querySelector(selector);
const workspace = $('#workspace');
const overview = $('#overview');
const stats = $('#stats');
const states = {
  incidents: { category: 'all', query: '', sort: 'new', status: 'all' },
  organizations: { category: 'all', query: '' },
  news: { query: '', status: 'all' },
};
let data;
let news;
let organizations;

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function sourceURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? escapeHTML(url.href) : '';
  } catch {
    return '';
  }
}

const dateLabel = (date) => escapeHTML(date.slice(0, 10).replaceAll('-', '.'));
const normalized = (value) => value.toLowerCase().replace(/\s+/g, '');
const matches = (query, ...fields) => fields.some((field) => normalized(field).includes(normalized(query)));
const newest = (a, b) => b.published.localeCompare(a.published);
const categoryName = (org) => escapeHTML(categories[org.category] ?? categories.other);
const orgURL = (org) => '#organization/' + encodeURIComponent(org.id);
const caseURL = (incident) => '#incident/' + encodeURIComponent(incident.id);
const chevron = '<span class="chevron" aria-hidden="true">›</span>';

function logo(org) {
  return '<span class="org-mark" data-color="' + escapeHTML(org.color) + '" aria-hidden="true">' + escapeHTML(org.mark) + '</span>';
}

function badge(incident) {
  return '<span class="status ' + escapeHTML(incident.status) + '">' + escapeHTML(statuses[incident.status]) + '</span>';
}

function incidentRow(incident) {
  const org = organizations.get(incident.org);
  return `<li><a class="incident" href="${caseURL(incident)}">
    ${logo(org)}
    <div><div class="incident-meta"><strong>${escapeHTML(org.name)}</strong><span aria-hidden="true">·</span>
      <span>${categoryName(org)}</span><span aria-hidden="true">·</span>
      <time datetime="${escapeHTML(incident.published)}">${dateLabel(incident.published)}</time>
    </div><h3>${escapeHTML(incident.title)}</h3><p>${escapeHTML(incident.summary)}</p></div>
    ${badge(incident)}
  </a></li>`;
}

function countLabel(count, unit = '건') {
  return count.toLocaleString('ko-KR') + unit;
}

function stat(label, value, icon) {
  return `<div class="stat"><span class="stat-icon" aria-hidden="true">${icon}</span><div><span class="stat-label">${label}</span><strong class="stat-value">${value}</strong></div></div>`;
}

function filters(current) {
  const available = new Set(data.organizations.map((org) => org.category));
  return `<div class="filters" role="group" aria-label="업종 필터">${Object.entries(categories)
    .filter(([id]) => id === 'all' || available.has(id))
    .map(([id, name]) => `<button class="filter" type="button" data-category="${id}" aria-pressed="${id === current}">${name}</button>`).join('')}</div>`;
}

function pageHeading(level, title, description, searchLabel, query = '') {
  return `<div class="section-head"><div><${level} class="section-title" data-page-heading tabindex="-1">${title}</${level}><p class="intro">${description}</p></div>
    <label class="search"><span class="search-glyph" aria-hidden="true"></span><input id="query" type="search" value="${escapeHTML(query)}" placeholder="${searchLabel}" aria-label="${searchLabel}"></label></div>`;
}

function empty(message) {
  return `<p class="empty">${message}</p>`;
}

function quickLinks() {
  const latest = [...new Set(data.incidents.map((incident) => incident.org))].slice(0, 4);
  return `<aside class="sidebar">
    <section class="panel"><h3>최근 등장한 기업·기관</h3>${latest.map((id) => {
      const org = organizations.get(id);
      return `<a class="quick-link" href="${orgURL(org)}">${logo(org)}<strong>${escapeHTML(org.name)}</strong>${chevron}</a>`;
    }).join('')}<a class="sidebar-all" href="#organizations">모든 기업·기관 보기</a></section>
    <div class="note"><strong>날짜 기준</strong><p>사건 목록은 근거 자료가 공개된 날짜를 기준으로 정렬합니다. 발생·인지 날짜는 사건 상세에서 확인할 수 있습니다.</p></div>
  </aside>`;
}

function statusOptions(choices, current, label) {
  return `<select id="status-filter" aria-label="${label}"><option value="all">모든 상태</option>${choices.map(([id, name]) =>
    `<option value="${id}" ${current === id ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
}

function renderIncidents() {
  const state = states.incidents;
  workspace.innerHTML = `${pageHeading('h2', '사건 현황', '공개 자료로 확인한 국내 보안 사고를 살펴보세요.', '기업·기관 또는 사건 검색', state.query)}
    ${filters(state.category)}
    <div class="columns"><section class="panel" aria-label="사건 목록">
      <div class="list-meta"><span id="count" role="status"></span><div class="list-options">${statusOptions(Object.entries(statuses), state.status, '사건 상태 필터')}<select id="sort" aria-label="사건 정렬"><option value="new">공개 최신순</option><option value="old">공개 오래된순</option></select></div></div>
      <div id="results"></div>
    </section>${quickLinks()}</div>`;
  $('#sort').value = state.sort;
  updateIncidents();
}

function updateIncidents() {
  const { category, query, sort, status } = states.incidents;
  const incidents = data.incidents.filter((incident) => {
    const org = organizations.get(incident.org);
    return (status === 'all' || status === incident.status) &&
      (category === 'all' || org.category === category) && matches(
      query, org.name, ...org.aliases, incident.title, incident.summary, incident.type, ...incident.exposed
    );
  }).sort(sort === 'old' ? (a, b) => newest(b, a) : newest);
  $('#count').textContent = '사건 ' + countLabel(incidents.length);
  $('#results').innerHTML = incidents.length
    ? '<ol class="list">' + incidents.map(incidentRow).join('') + '</ol>'
    : empty('조건에 맞는 사건이 없습니다.');
}

function renderOrganizations() {
  const state = states.organizations;
  workspace.innerHTML = `${pageHeading('h1', '기업·기관', '기업이나 기관을 선택하면 관련 사건 이력이 열립니다.', '기업·기관 검색', state.query)}
    ${filters(state.category)}<p class="intro" id="count" role="status"></p><div id="results"></div>`;
  updateOrganizations();
}

function updateOrganizations() {
  const { category, query } = states.organizations;
  const orgs = data.organizations.filter((org) =>
    (category === 'all' || org.category === category) && matches(query, org.name, ...org.aliases)
  );
  $('#count').textContent = countLabel(orgs.length, '곳');
  $('#results').innerHTML = orgs.length ? `<div class="cards" style="margin-top:10px">${orgs.map((org) => {
    const count = data.incidents.filter((incident) => incident.org === org.id).length;
    return `<a class="organization" href="${orgURL(org)}">${logo(org)}<div><h3>${escapeHTML(org.name)}</h3><p>${categoryName(org)} · 사건 ${countLabel(count)}</p></div>${chevron}</a>`;
  }).join('')}</div>` : empty('조건에 맞는 기업·기관이 없습니다.');
}

function newsRow(item) {
  const linked = item.mentions.map((id) => organizations.get(id)?.name).filter(Boolean);
  const attribution = linked.length ? ' · 언급 기관 ' + escapeHTML(linked.join(', ')) : '';
  const href = sourceURL(item.url);
  if (!href) return '';
  return `<li><a class="news-link" href="${href}" target="_blank" rel="noopener noreferrer">
    <div class="incident-meta"><strong>${escapeHTML(item.source)}</strong><time datetime="${escapeHTML(item.published)}">${dateLabel(item.published)}</time>
      <span>${item.auto ? '자동 수집' : '공식 발표'}${attribution}</span>${item.suspected ? badge({ status: 'suspected' }) : ''}</div><h3>${escapeHTML(item.title)} <span aria-hidden="true">↗</span></h3></a></li>`;
}

function newsItems() {
  return [...data.briefings, ...news.items.map((item) => ({ ...item, auto: true }))].sort(newest);
}

function renderNews() {
  workspace.innerHTML = `${pageHeading('h1', '최신 소식', '보안 사고 관련 공식 발표와 언론 보도를 공개 최신순으로 확인하세요.', '소식 검색', states.news.query)}
    <div class="note news-note"><strong>자동 수집 안내</strong><p>${news.updatedAt ? '수집 목록 갱신 ' + dateLabel(news.updatedAt) : '자동 수집된 뉴스가 아직 없습니다.'} 자동 수집 항목의 사건 여부와 피해 범위는 원문에서 확인해 주세요.</p></div>
    <section class="panel" aria-label="최신 소식 목록"><div class="list-meta"><span id="count" role="status"></span>${statusOptions([['suspected', '의심']], states.news.status, '소식 상태 필터')}</div><div id="results"></div></section>`;
  updateNews();
}

function updateNews() {
  const { query, status } = states.news;
  const items = newsItems().filter((item) => (status === 'all' || item.suspected) && matches(query, item.title, item.source,
    ...item.mentions.map((id) => organizations.get(id)?.name ?? '')));
  $('#count').textContent = '소식 ' + countLabel(items.length);
  $('#results').innerHTML = items.length ? '<ol class="list">' + items.map(newsRow).join('') + '</ol>' : empty('조건에 맞는 소식이 없습니다.');
}

function organizationPage(org) {
  const incidents = data.incidents.filter((incident) => incident.org === org.id);
  const related = newsItems().filter((item) => item.mentions.includes(org.id));
  workspace.innerHTML = `<article class="subpage">
    <nav class="breadcrumb" aria-label="현재 위치"><a href="#organizations">기업·기관</a>${chevron}<span>${escapeHTML(org.name)}</span></nav>
    <header class="detail-head"><div class="detail-label">${logo(org)} ${categoryName(org)}</div>
      <h1 data-page-heading tabindex="-1">${escapeHTML(org.name)}</h1><p>공개 자료로 확인한 사건 ${countLabel(incidents.length)}</p></header>
    <section class="panel" aria-label="사건 이력"><div class="list-meta">사건 이력 · 공개 최신순</div>
      ${incidents.length ? '<ol class="list">' + incidents.map(incidentRow).join('') + '</ol>' : empty('등록된 사건 이력이 없습니다.')}</section>
    ${related.length ? '<section class="panel" aria-label="관련 소식" style="margin-top:14px"><div class="list-meta">관련 소식</div><ol class="list">' + related.map(newsRow).join('') + '</ol></section>' : ''}
    </article>`;
}

function incidentPage(incident) {
  const org = organizations.get(incident.org);
  const facts = [
    ['기업·기관', `<a class="source" href="${orgURL(org)}">${escapeHTML(org.name)} ${chevron}</a>`],
    ['발생·인지', escapeHTML(incident.occurred)],
    ['근거 자료 공개일', `<time datetime="${escapeHTML(incident.published)}">${dateLabel(incident.published)}</time>`],
    ['공개된 피해 규모', escapeHTML(incident.extent)],
  ];
  workspace.innerHTML = `<article class="subpage">
    <nav class="breadcrumb" aria-label="현재 위치"><a href="#incidents">사건 현황</a>${chevron}<a href="${orgURL(org)}">${escapeHTML(org.name)}</a></nav>
    <header class="detail-head"><div class="detail-label">${badge(incident)}<span>${escapeHTML(incident.type)}</span></div>
      <h1 data-page-heading tabindex="-1">${escapeHTML(incident.title)}</h1><p>${escapeHTML(incident.summary)}</p></header>
    <section class="panel detail-section" aria-label="사건 정보"><dl class="facts">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl></section>
    <section class="panel detail-section"><h2>${incident.status === 'suspected' ? '유출 가능성이 안내된 항목' : '공개된 유출 항목'}</h2><ul>${incident.exposed.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></section>
    <section class="panel detail-section"><h2>사건 타임라인</h2><ol class="timeline">${incident.timeline.map((item) =>
      `<li><time datetime="${escapeHTML(item.date)}">${dateLabel(item.date)}</time><span>${item.status ? badge(item) : ''}${escapeHTML(item.text)}</span></li>`).join('')}</ol></section>
    <section class="panel detail-section"><h2>원문 출처</h2><ul>${incident.sources.map((source) =>
      `<li><a class="source" href="${sourceURL(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.name)} <span aria-hidden="true">↗</span></a></li>`).join('')}</ul></section>
    </article>`;
}

function renderAbout() {
  workspace.innerHTML = `<article class="subpage">
    <header class="detail-head"><h1 data-page-heading tabindex="-1">수집 기준</h1><p>국내 기업과 공공기관의 공개 보안 사고를 기록합니다.</p></header>
    <section class="panel detail-section"><h2>사건 이력</h2><p>회사나 기관의 공지, 감독기관 발표, 발표 내용을 인용한 보도를 확인해 기록합니다. 사건 상태는 등록된 원문 기준이며, 피해 범위는 조사에 따라 달라질 수 있습니다. 발표일과 발생·인지일을 따로 표시합니다. ‘의심’은 유출 가능성이나 침해 정황이 제기된 단계이며, 확인된 정보가 나오면 사건 이력에 후속 경과를 표시합니다.</p></section>
    <section class="panel detail-section"><h2>최신 소식</h2><p>공식 브리핑과 Google 뉴스 RSS에서 수집한 국내 언론 보도를 제공합니다. 자동 수집은 기사 제목의 사고 관련 표현과 기관 이름을 분류합니다. 기관 표시는 기사에서 언급된 곳을 뜻하며, 자동 수집 항목은 검토를 거쳐 사건 이력에 반영합니다.</p></section>
    <section class="panel detail-section"><h2>수록 범위</h2><p>화면의 건수는 이 현황판에 수록된 기록을 집계합니다. 유출 여부, 규모, 신고 및 문의 창구는 각 사건의 원문에서 확인할 수 있습니다.</p></section>
  </article>`;
}

const listRenderers = { incidents: renderIncidents, organizations: renderOrganizations, news: renderNews };
const listUpdates = { incidents: updateIncidents, organizations: updateOrganizations, news: updateNews };

function currentRoute() {
  const [view, id] = location.hash.slice(1).split('/');
  return { view: !view || view === 'content' ? 'incidents' : view, id };
}

function renderRoute(focus = false) {
  const { view, id } = currentRoute();
  const nav = { incident: 'incidents', organization: 'organizations' }[view] ?? view;
  document.querySelectorAll('[data-nav]').forEach((link) => {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  overview.hidden = view !== 'incidents';

  const incident = view === 'incident' && data.incidents.find((item) => item.id === id);
  const org = view === 'organization' && organizations.get(id);
  if (Object.hasOwn(listRenderers, view)) listRenderers[view]();
  else if (incident) incidentPage(incident);
  else if (org) organizationPage(org);
  else if (view === 'about') renderAbout();
  else workspace.innerHTML = '<h1 class="section-title" data-page-heading tabindex="-1">페이지를 찾을 수 없습니다.</h1><p><a class="source" href="#incidents">사건 현황으로 돌아가기</a></p>';

  const heading = $('[data-page-heading]', workspace);
  document.title = view === 'incidents' ? '침해레이더 | 국내 보안 사고 현황' : heading.textContent + ' | 침해레이더';
  if (focus && location.hash !== '#content') {
    window.scrollTo(0, 0);
    (view === 'incidents' ? $('#content') : heading).focus({ preventScroll: true });
  }
}

async function getJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

async function start() {
  [data, news] = await Promise.all([
    getJSON('data/incidents.json'),
    getJSON('data/news.json').catch(() => ({ items: [], updatedAt: null })),
  ]);
  data.incidents.sort(newest);
  organizations = new Map(data.organizations.map((org) => [org.id, org]));
  stats.innerHTML =
    stat('수록 사건', countLabel(data.incidents.length), '▤') +
    stat('등록 기업·기관', countLabel(data.organizations.length, '곳'), '▦') +
    stat('사건 기록 검토일', dateLabel(data.reviewedOn), '◷');
  stats.hidden = false;
  renderRoute();
  window.addEventListener('hashchange', () => renderRoute(true));

  workspace.addEventListener('input', (event) => {
    if (event.target.id !== 'query') return;
    const { view } = currentRoute();
    states[view].query = event.target.value;
    listUpdates[view]();
  });
  workspace.addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    const { view } = currentRoute();
    states[view].category = button.dataset.category;
    workspace.querySelectorAll('[data-category]').forEach((item) => {
      item.setAttribute('aria-pressed', String(item === button));
    });
    listUpdates[view]();
  });
  workspace.addEventListener('change', (event) => {
    if (event.target.id === 'status-filter') {
      const { view } = currentRoute();
      states[view].status = event.target.value;
      listUpdates[view]();
    } else if (event.target.id === 'sort') {
      states.incidents.sort = event.target.value;
      updateIncidents();
    }
  });
}

start().catch(() => {
  workspace.innerHTML = '<p class="empty" role="alert">기록을 불러오지 못했습니다. 페이지를 새로고침해 주세요.</p>';
}).finally(() => workspace.setAttribute('aria-busy', 'false'));
