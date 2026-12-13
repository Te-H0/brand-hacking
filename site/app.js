import { analyticsEnabled, recordVisit } from './analytics.js?v=3';

const categories = {
  all: '모든 업종',
  public: '공공기관',
  finance: '금융·증권',
  telecom: '통신',
  commerce: '유통·커머스',
  platform: '플랫폼',
  other: '기타 업종',
};

const statuses = {
  suspected: '의심 정황',
  investigating: '조사 착수',
  confirmed: '침해·유출 확인',
  sanctioned: '제재 발표',
};

const newsTopics = { incident: '사고 소식', tech: 'IT 소식' };
const dashboardTopics = { all: '전체', incident: '사건·사고', tech: 'IT 소식' };
const regions = { all: '전체', domestic: '국내', international: '해외' };
const eventLabels = {
  disclosed: '최초 공개', suspected: '유출 의심', investigating: '조사 착수',
  confirmed: '유출 확인', revised: '규모 정정', sanctioned: '제재 발표',
  update: '후속 발표', record: '근거 공개',
};
const pageSize = 24;
const countryNames = new Intl.DisplayNames(['ko'], { type: 'region' });
const organizationNames = new Intl.Collator('ko', { numeric: true });
const startsWithHangul = /^\p{Script=Hangul}/u;
const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

const $ = (selector, scope = document) => scope.querySelector(selector);
const workspace = $('#workspace');
const routeContent = $('#route-content');
const supportLink = $('#developer-support');
$('#analytics-info').hidden = !analyticsEnabled;
supportLink.hidden = !(supportLink.protocol === 'https:' &&
  ['buymeacoffee.com', 'www.buymeacoffee.com'].includes(supportLink.hostname) &&
  /^\/[a-z0-9_-]+\/?$/i.test(supportLink.pathname) &&
  !supportLink.username && !supportLink.password && !supportLink.port);
const states = {
  incidents: { category: 'all', query: '', sort: 'new', status: 'all', topic: 'all', limit: pageSize },
  timeline: { query: '', month: null },
  organizations: { category: 'all', query: '' },
};
const scope = { region: 'all' };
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
const caseDate = (incident) => incident.firstPublished ?? incident.published;
const byCaseDate = (a, b) => caseDate(b).localeCompare(caseDate(a));
const countryLabel = (org) => org.country === 'KR' ? '국내' : countryNames.of(org.country);

function coverageStart() {
  const [year, month] = data.reviewedOn.split('-').map(Number);
  return new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 10);
}

function inRecentPeriod(incident) {
  return !!incident.firstPublished && incident.firstPublished >= coverageStart() &&
    incident.firstPublished <= data.reviewedOn;
}

function inRegion(country) {
  return scope.region === 'all' ||
    (Boolean(country) && (country === 'KR') === (scope.region === 'domestic'));
}

function scopedIncidents() {
  return data.incidents.filter((incident) => inRegion(organizations.get(incident.org).country));
}

function logo(org) {
  return '<span class="org-mark" data-color="' + escapeHTML(org.color) + '" aria-hidden="true">' + escapeHTML(org.mark) + '</span>';
}

function possibleExposure(incident) {
  return incident.status === 'suspected' || incident.exposureStatus === 'possible' ||
    incident.type?.endsWith('유출 의심');
}

function exposureHeading(incident) {
  if (possibleExposure(incident)) return '유출 가능 항목';
  return incident.type?.endsWith('유출') ? '공개된 유출 항목' : '공개된 관련 항목';
}

function badge(incident) {
  let label = statuses[incident.status];
  if (incident.status === 'confirmed') {
    label = incident.type?.endsWith('유출') && !possibleExposure(incident) ? '유출 확인' : '침해 확인';
  } else if (incident.status === 'suspected' && incident.exposed?.length) {
    label = '유출 의심';
  }
  return '<span class="status ' + escapeHTML(incident.status) + '">' + escapeHTML(label) + '</span>';
}

function exposureTags(incident, limit = incident.exposed.length, showExtent = false) {
  const extent = showExtent && incident.extentLabel;
  if (!incident.exposed.length && !extent) return '';
  const suspected = possibleExposure(incident);
  const remaining = incident.exposed.slice(limit);
  const extraId = 'extra-' + escapeHTML(incident.id);
  const label = exposureHeading(incident);
  const tag = (item) => `<li class="exposure-tag">${escapeHTML(suspected
    ? item.replace(/\s*\((?:의심|유출 가능 항목)\)$/, '') : item)}</li>`;
  return `<ul class="exposure-tags${suspected ? ' is-suspected' : ''}" aria-label="${extent ? '피해 규모 및 ' : ''}${label}">
    ${extent ? `<li class="exposure-tag exposure-size" title="${escapeHTML(incident.extent)}">${escapeHTML(extent)}</li>` : ''}
    ${incident.exposed.slice(0, limit).map(tag).join('')}
    ${remaining.length ? `<li class="tag-overflow">
      <button type="button" class="exposure-tag more-tags" aria-expanded="false" aria-controls="${extraId}">외 ${remaining.length}개</button>
      <ul class="remaining-tags" id="${extraId}" aria-label="추가 ${label}">${remaining.map(tag).join('')}</ul>
    </li>` : ''}
  </ul>`;
}

function incidentRow(incident) {
  const org = organizations.get(incident.org);
  return `<li data-feed-kind="incident"><article class="feed-entry incident">
    <div><div class="incident-meta"><strong>${escapeHTML(org.name)}</strong><span aria-hidden="true">·</span>
      <span>${categoryName(org)}</span><span class="country-label">${escapeHTML(countryLabel(org))}</span>
      <time datetime="${escapeHTML(caseDate(incident))}">${dateLabel(caseDate(incident))}</time>
    </div><h3><a class="story-link" href="${caseURL(incident)}">${escapeHTML(incident.title)}</a></h3><p>${escapeHTML(incident.summary)}</p>${exposureTags(incident, 5, true)}</div>
    ${badge(incident)}
  </article></li>`;
}

function countLabel(count, unit = '건') {
  return count.toLocaleString('ko-KR') + unit;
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
  const latest = [...new Set(data.incidents.filter(inRecentPeriod).map((incident) => incident.org))].slice(0, 4);
  return `<aside class="sidebar">
    <section class="panel organizations-preview"><h3>최근 등장한 기업·기관</h3>${latest.map((id) => {
      const org = organizations.get(id);
      return `<a class="quick-link" href="${orgURL(org)}">${logo(org)}<strong>${escapeHTML(org.name)}</strong>${chevron}</a>`;
    }).join('')}<a class="sidebar-all" href="#organizations">모든 기업·기관 보기</a></section>
  </aside>`;
}

function statusOptions(choices, current, label) {
  return `<select id="status-filter" aria-label="${label}"><option value="all">모든 상태</option>${choices.map(([id, name]) =>
    `<option value="${id}" ${current === id ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
}

function scopeFilters() {
  return `<div class="filters" role="group" aria-label="지역 필터">${Object.entries(regions).map(([id, label]) =>
    `<button type="button" class="filter" data-region="${id}" aria-pressed="${scope.region === id}">${label}</button>`).join('')}</div>`;
}

function dashboardUpdateTime() {
  const latest = [data.updatedAt, news.updatedAt, news.checkedAt]
    .filter((value) => Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const updated = Date.parse(latest);
  if (Number.isFinite(updated)) {
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(updated);
    const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const date = `${year}-${month}-${day}`;
    if (date >= data.reviewedOn) {
      return `<time datetime="${escapeHTML(latest)}">${dateLabel(date)} ${hour}:${minute}</time>`;
    }
  }
  return `<time datetime="${escapeHTML(data.reviewedOn)}">${dateLabel(data.reviewedOn)}</time>`;
}

function renderIncidents() {
  const state = states.incidents;
  routeContent.innerHTML = `${pageHeading('h1', '사건 현황', '국내외 보안 관련 소식', '사건, 유출 항목, IT 소식 검색', state.query)}
    <div class="filters dashboard-topics" role="group" aria-label="목록 종류">${Object.entries(dashboardTopics).map(([id, name]) =>
      `<button class="filter" type="button" data-dashboard-topic="${id}" aria-pressed="${state.topic === id}">${name}</button>`).join('')}</div>
    ${scopeFilters()}
    <div id="dashboard-categories" ${state.topic === 'tech' ? 'hidden' : ''}>${filters(state.category)}</div>
    <div class="columns"><section class="panel" aria-label="사건과 IT 소식 목록">
      <div class="list-meta dashboard-list-meta">
        <div class="dashboard-updated"><span>최근 업데이트</span>${dashboardUpdateTime()}</div>
        <div class="list-options"><span id="dashboard-status" ${state.topic === 'tech' ? 'hidden' : ''}>${statusOptions(Object.entries(statuses), state.status, '사건 상태 필터')}</span><select id="sort" aria-label="목록 정렬"><option value="new">공개 최신순</option><option value="old">공개 오래된순</option></select></div>
      </div>
      <span id="count" class="sr-only" role="status"></span>
      <div id="results"></div>
    </section>${quickLinks()}</div>`;
  $('#sort').value = state.sort;
  updateIncidents();
}

function matchingNews(item, query) {
  return matches(query, item.title, item.source, item.summary ?? '', item.label ?? '',
    item.followup ? '후속 ' + item.followup : '',
    ...(item.tags ?? []),
    item.country ? countryNames.of(item.country) : '',
    ...item.mentions.map((id) => organizations.get(id)?.name ?? ''));
}

function newsIncident(item) {
  return item.relatedIncidentId && data.incidents.find((incident) => incident.id === item.relatedIncidentId);
}

function newsCountry(item) {
  if (Object.hasOwn(item, 'country')) return item.country;
  const linkedCountry = organizations.get(newsIncident(item)?.org)?.country;
  const mentionedCountries = new Set(item.mentions.map((id) => organizations.get(id)?.country).filter(Boolean));
  return linkedCountry ?? (mentionedCountries.size === 1 ? mentionedCountries.values().next().value : undefined);
}

function updateIncidents() {
  const { category, query, sort, status, topic, limit } = states.incidents;
  const incidents = topic !== 'tech' ? scopedIncidents().filter((incident) => {
    const org = organizations.get(incident.org);
    return (status === 'all' || status === incident.status) &&
      (category === 'all' || org.category === category) && matches(
      query, org.name, ...org.aliases, countryLabel(org), incident.title, incident.summary, incident.type, ...incident.exposed
    );
  }) : [];
  const incidentSources = new Set(data.incidents.flatMap((incident) => incident.sources.map((source) => sourceURL(source.url))));
  const briefings = newsItems({ dashboard: true }).filter((item) => {
    return !incidentSources.has(sourceURL(item.url)) && inRegion(newsCountry(item)) && matchingNews(item, query);
  });
  const tech = topic !== 'incident' ? briefings.filter((item) => item.topic === 'tech') : [];
  const incidentNews = topic !== 'tech' ? briefings.filter((item) => item.topic !== 'tech' &&
    (status === 'all' || (status === 'suspected' && item.suspected)) &&
    (category === 'all' || item.mentions.some((id) => organizations.get(id)?.category === category))) : [];
  const rows = [
    ...incidents.map((item) => ({ item, date: caseDate(item), render: incidentRow })),
    ...[...tech, ...incidentNews].map((item) => ({ item, date: item.published.slice(0, 10), render: newsRow })),
  ].sort((a, b) => sort === 'old' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
  $('#count').textContent = '목록 ' + countLabel(rows.length);
  $('#results').innerHTML = rows.length
    ? '<ol class="list">' + rows.slice(0, limit).map(({ item, render }) => render(item)).join('') + '</ol>' +
      (rows.length > limit ? `<button type="button" class="load-more" id="load-more">더 보기 (${rows.length - limit}건)</button>` : '')
    : empty('조건에 맞는 항목이 없습니다.');
}

function publicEvents(incident) {
  const events = incident.timeline.filter((item) => item.kind);
  if (events.some((item) => item.date === caseDate(incident))) return events;
  return [...events, {
    date: caseDate(incident),
    kind: incident.firstPublished ? 'disclosed' : 'record',
    text: incident.summary,
  }];
}

function timelineEntry(event, incident, org) {
  return `<li><a class="calendar-entry" href="${caseURL(incident)}">
    <div class="incident-meta"><span class="event-badge" data-kind="${escapeHTML(event.kind)}">${escapeHTML(eventLabels[event.kind])}</span>
      <strong>${escapeHTML(org.name)}</strong><span class="country-label">${escapeHTML(countryLabel(org))}</span></div>
    <h3>${escapeHTML(incident.title)}</h3><p>${escapeHTML(event.text)}</p>
  </a></li>`;
}

function calendarDate(year, month, day) {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function todayInSeoul() {
  const parts = Object.fromEntries(seoulDate.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function firstDisclosures(incidents) {
  const days = new Map();
  for (const incident of incidents) {
    const date = incident.firstPublished;
    if (!date || date > data.reviewedOn) continue;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(incident);
  }
  return days;
}

function incidentRuns(days, start, end) {
  const longest = { quiet: 0, active: 0 };
  const [year, month, firstDay] = start.split('-').map(Number);
  let previous;
  let length = 0;
  for (let day = firstDay, date = start; date <= end; date = calendarDate(year, month - 1, ++day)) {
    const kind = days.has(date) ? 'active' : 'quiet';
    length = kind === previous ? length + 1 : 1;
    longest[kind] = Math.max(longest[kind], length);
    previous = kind;
  }
  return { longest, current: length, hasIncident: previous === 'active' };
}

function incidentOverview() {
  return `<div class="incident-overview" id="incident-overview" hidden>
    <section class="incident-streak" aria-labelledby="incident-streak-title"></section>
    <button class="calendar-toggle" type="button" aria-expanded="false" aria-controls="incident-month">이슈 달력</button>
    <section class="panel incident-month" id="incident-month" aria-labelledby="incident-month-title"></section>
  </div>`;
}

function renderIncidentMonth() {
  const days = firstDisclosures(scopedIncidents());
  const cutoff = data.reviewedOn;
  const calendarStart = data.calendarStartedOn ?? '2026-06-01';
  const trackingStart = data.trackingStartedOn ?? coverageStart();
  const today = todayInSeoul();
  const earliestMonth = calendarStart.slice(0, 7);
  const latestMonth = today < calendarStart ? earliestMonth : today.slice(0, 7);
  const state = states.timeline;
  if (!state.month || state.month < earliestMonth || state.month > latestMonth) {
    state.month = latestMonth;
  }

  const month = state.month;
  const [year, number] = month.split('-').map(Number);
  const firstWeekday = new Date(Date.UTC(year, number - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const blankDay = '<span class="incident-month-blank" aria-hidden="true"></span>';
  const cells = Array(firstWeekday).fill(blankDay);
  for (let day = 1; day <= length; day++) {
    const date = calendarDate(year, number - 1, day);
    const count = days.get(date)?.length ?? 0;
    const current = date === today ? ' aria-current="date"' : '';
    const dayLabel = `${date === today ? '오늘, ' : ''}${number}월 ${day}일`;
    if (count) {
      const intensity = count === 1 ? 1 : count < 4 ? 2 : 3;
      cells.push(`<button type="button" class="incident-month-day" data-incident-day="${date}" data-intensity="${intensity}"
        aria-haspopup="dialog"${current} aria-label="${dayLabel} 최초 공개 ${countLabel(count)}"><span>${day}</span><strong>${countLabel(count)}</strong></button>`);
    } else {
      const future = date > today;
      const unreviewed = future || date > cutoff;
      const outside = unreviewed || date < trackingStart;
      const status = future ? '미래 날짜' : unreviewed ? '아직 검토 전' : outside ? '집계 기간 밖' : '최초 공개 0건';
      cells.push(`<span class="incident-month-day"${outside ? ' data-unreviewed' : ''}${future ? ' data-future' : ''}${current}
        aria-label="${dayLabel} ${status}">${day}</span>`);
    }
  }
  const trailingDays = (7 - cells.length % 7) % 7;
  cells.push(...Array(trailingDays).fill(blankDay));

  $('#incident-month').innerHTML = `<div class="incident-month-header"><h2 id="incident-month-title">이슈 달력</h2>
      <div class="incident-month-nav">
        <button type="button" data-incident-month="${calendarDate(year, number - 2, 1).slice(0, 7)}" aria-label="이전 달" ${month <= earliestMonth ? 'disabled' : ''}>‹</button>
        <span role="status" tabindex="-1">${year}년 ${number}월</span>
        <button type="button" data-incident-month="${calendarDate(year, number, 1).slice(0, 7)}" aria-label="다음 달" ${month >= latestMonth ? 'disabled' : ''}>›</button>
      </div>
    </div>
    <div class="incident-month-grid">
      ${[...'일월화수목금토'].map((day) => `<span class="incident-month-weekday" aria-hidden="true">${day}</span>`).join('')}
      ${cells.join('')}
    </div>`;
}

function renderIncidentStreak() {
  const [year, month, day] = todayInSeoul().split('-').map(Number);
  const yesterday = calendarDate(year, month - 1, day - 1);
  const cutoff = data.reviewedOn < yesterday ? data.reviewedOn : yesterday;
  const trackingStart = data.trackingStartedOn ?? coverageStart();
  const domesticDays = firstDisclosures(data.incidents.filter((incident) =>
    organizations.get(incident.org).country === 'KR'
  ));
  const { longest, current, hasIncident } = incidentRuns(domesticDays, trackingStart, cutoff);
  const board = $('.incident-streak');
  board.classList.toggle('is-active', hasIncident);
  board.innerHTML = `<h2 id="incident-streak-title" class="incident-streak-current"><span class="incident-streak-phrase"><span class="incident-streak-region">국내</span>
      ${hasIncident ? '연속 사고' : '무사고'}</span> <strong>${current}</strong>일차</h2>
    <p class="incident-streak-records"><span>무사고 최장 ${longest.quiet}일</span> <span>이슈 발생 최장 ${longest.active}일</span></p>
    <p class="incident-streak-note"><time datetime="${escapeHTML(trackingStart)}">${dateLabel(trackingStart)}</time>–<time datetime="${escapeHTML(cutoff)}">${dateLabel(cutoff)}</time></p>`;
}

function calendarDialog() {
  return `<dialog class="calendar-dialog" id="calendar-dialog" aria-labelledby="calendar-dialog-title">
    <form method="dialog"><button class="filter" type="submit">닫기</button></form>
    <h2 id="calendar-dialog-title"></h2><div class="calendar-dialog-events"></div>
  </dialog>`;
}

function renderTimeline() {
  routeContent.innerHTML = `${pageHeading('h1', '타임라인', '최초 공개부터 조사·규모 정정·제재 등 후속 발표까지 날짜별로 확인하세요.', '기업·기관, 국가 또는 사건 검색', states.timeline.query)}
    ${scopeFilters()}
    <section class="panel calendar" aria-label="날짜별 사건 경과">
      <div class="list-meta"><span id="count" role="status"></span></div>
      <div id="results"></div>
    </section>`;
  updateTimeline();
}

function updateTimeline() {
  const query = states.timeline.query;
  const days = new Map();
  let total = 0;
  for (const incident of scopedIncidents()) {
    const org = organizations.get(incident.org);
    for (const event of publicEvents(incident)) {
      if (!matches(query, org.name, ...org.aliases, countryLabel(org), incident.title, event.text, eventLabels[event.kind])) continue;
      if (!days.has(event.date)) days.set(event.date, []);
      days.get(event.date).push(timelineEntry(event, incident, org));
      total++;
    }
  }
  $('#count').textContent = '공개 기록 ' + countLabel(total);
  $('#results').innerHTML = total ? `<div class="calendar-controls" aria-label="타임라인 이동">
    <button type="button" data-calendar-scroll="-1">최신 날짜 쪽</button>
    <button type="button" data-calendar-scroll="1">이전 날짜 쪽</button></div>
    <ol class="calendar-track" tabindex="0" aria-label="최신 날짜부터 나열한 사건 경과">${[...days.keys()].sort().reverse().map((date) =>
      `<li class="calendar-day"><h2><time datetime="${escapeHTML(date)}">${dateLabel(date)}</time></h2>
        <ol class="list calendar-preview">${days.get(date).join('')}
          ${days.get(date).length > 2 ? `<li class="calendar-extra"><button type="button" class="calendar-more" aria-haspopup="dialog">외 ${days.get(date).length - 2}건</button></li>` : ''}
        </ol></li>`).join('')}</ol>` : empty('조건에 맞는 공개 기록이 없습니다.');
}

function renderOrganizations() {
  const state = states.organizations;
  routeContent.innerHTML = `${pageHeading('h1', '기업·기관', '기업이나 기관을 선택하면 관련 사건 이력이 열립니다.', '기업·기관 검색', state.query)}
    ${filters(state.category)}<p class="intro" id="count" role="status"></p><div id="results"></div>`;
  updateOrganizations();
}

function updateOrganizations() {
  const { category, query } = states.organizations;
  const orgs = data.organizations.filter((org) =>
    (category === 'all' || org.category === category) && matches(query, org.name, ...org.aliases)
  ).sort((a, b) => {
    const hangulFirst = Number(startsWithHangul.test(b.name)) - Number(startsWithHangul.test(a.name));
    return hangulFirst || organizationNames.compare(a.name, b.name);
  });
  $('#count').textContent = countLabel(orgs.length, '곳');
  $('#results').innerHTML = orgs.length ? `<div class="cards" style="margin-top:10px">${orgs.map((org) => {
    const count = data.incidents.filter((incident) => incident.org === org.id).length;
    return `<a class="organization" href="${orgURL(org)}">${logo(org)}<div><h3>${escapeHTML(org.name)}</h3><p>${categoryName(org)} · 사건 ${countLabel(count)}</p></div>${chevron}</a>`;
  }).join('')}</div>` : empty('조건에 맞는 기업·기관이 없습니다.');
}

function newsRow(item) {
  const linked = item.mentions.map((id) => organizations.get(id)?.name).filter(Boolean);
  const attribution = linked.length ? `<span>언급 기관 ${escapeHTML(linked.join(', '))}</span>` : '';
  const href = sourceURL(item.url);
  if (!href) return '';
  const topic = item.topic ?? 'incident';
  const country = newsCountry(item);
  const region = country ? `<span class="country-label">${escapeHTML(countryLabel({ country }))}</span>` : '';
  const extent = topic === 'incident' && item.extentLabel;
  const fallback = item.label && item.label !== newsTopics[topic] ? [item.label] : [];
  const followup = item.followup;
  const tags = followup ? [...new Set([followup, ...(item.tags ?? fallback)])] : (item.tags ?? fallback);
  const related = newsIncident(item);
  const references = (item.references ?? []).flatMap((reference) => {
    const url = sourceURL(reference.url);
    return url ? [`<a href="${url}" target="_blank" rel="noopener noreferrer">${escapeHTML(reference.name)} ↗</a>`] : [];
  });
  return `<li data-feed-kind="${topic === 'tech' ? 'tech' : 'incident-news'}"><article class="feed-entry news-link">
    <div><div class="incident-meta"><strong>${escapeHTML(item.source)}</strong><time datetime="${escapeHTML(item.published)}">${dateLabel(item.published)}</time>
      ${region}${item.language === 'en' ? '<span>영문 원문</span>' : ''}${attribution}${item.suspected ? badge({ status: 'suspected' }) : ''}</div>
    <h3><a class="story-link" href="${href}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.title)} <span aria-hidden="true">↗</span></a></h3>
    ${item.summary ? `<p class="news-summary">${escapeHTML(item.summary)}</p>` : ''}
    ${tags.length || extent ? `<ul class="exposure-tags tech-tags" aria-label="소식 태그">
      ${extent ? `<li class="exposure-tag exposure-size">${escapeHTML(extent)}</li>` : ''}
      ${followup ? '<li class="exposure-tag followup-tag">후속</li>' : ''}
      ${tags.map((tag) => `<li class="exposure-tag">${escapeHTML(tag)}</li>`).join('')}
    </ul>` : ''}
    ${related || references.length ? `<div class="news-references">
      ${related ? `<a href="${caseURL(related)}">관련 사건 보기</a>` : ''}${references.join('')}
    </div>` : ''}
    </div><span class="news-topic${topic === 'tech' ? ' tech-topic' : ''}">${newsTopics[topic]}</span>
  </article></li>`;
}

function newsItems({ dashboard = false } = {}) {
  const bySource = new Map();
  const collected = dashboard ? news.items.filter((item) =>
    item.topic === 'tech' || item.reviewed === true || (item.followup && newsIncident(item))) : news.items;
  for (const item of [...data.briefings, ...collected]) {
    const url = sourceURL(item.url);
    if (url && !bySource.has(url)) bySource.set(url, item);
  }
  return [...bySource.values()].sort(newest);
}

function organizationPage(org) {
  const incidents = data.incidents.filter((incident) => incident.org === org.id);
  const related = newsItems().filter((item) => item.mentions.includes(org.id));
  routeContent.innerHTML = `<article class="subpage">
    <nav class="breadcrumb" aria-label="현재 위치"><a href="#organizations">기업·기관</a>${chevron}<span>${escapeHTML(org.name)}</span></nav>
    <header class="detail-head"><div class="detail-label">${logo(org)} ${categoryName(org)}</div>
      <h1 data-page-heading tabindex="-1">${escapeHTML(org.name)}</h1><p>${escapeHTML(countryLabel(org))} · 공개 자료로 확인한 사건 ${countLabel(incidents.length)}</p></header>
    <section class="panel" aria-label="사건 이력"><div class="list-meta">사건 이력 · 공개 최신순</div>
      ${incidents.length ? '<ol class="list">' + incidents.map(incidentRow).join('') + '</ol>' : empty('등록된 사건 이력이 없습니다.')}</section>
    ${related.length ? '<section class="panel" aria-label="관련 소식" style="margin-top:14px"><div class="list-meta">관련 소식</div><ol class="list">' + related.map(newsRow).join('') + '</ol></section>' : ''}
    </article>`;
}

function incidentPage(incident) {
  const org = organizations.get(incident.org);
  const related = (incident.relatedIncidents ?? []).map((id) => data.incidents.find((item) => item.id === id)).filter(Boolean);
  const facts = [
    ['기업·기관', `<a class="source" href="${orgURL(org)}">${escapeHTML(org.name)} ${chevron}</a>`],
    ['지역', escapeHTML(countryLabel(org))],
    ['발생·인지', escapeHTML(incident.occurred)],
    ...(incident.firstPublished ? [['최초 공개일', `<time datetime="${escapeHTML(incident.firstPublished)}">${dateLabel(incident.firstPublished)}</time>`]] : []),
    ['최근 근거 자료 공개일', `<time datetime="${escapeHTML(incident.published)}">${dateLabel(incident.published)}</time>`],
    ['공개된 피해 규모', escapeHTML(incident.extent)],
  ];
  routeContent.innerHTML = `<article class="subpage">
    <nav class="breadcrumb" aria-label="현재 위치"><a href="#incidents">사건 현황</a>${chevron}<a href="${orgURL(org)}">${escapeHTML(org.name)}</a></nav>
    <header class="detail-head"><div class="detail-label">${badge(incident)}<span>${escapeHTML(incident.type)}</span></div>
      <h1 data-page-heading tabindex="-1">${escapeHTML(incident.title)}</h1><p>${escapeHTML(incident.summary)}</p></header>
    <section class="panel detail-section" aria-label="사건 정보"><dl class="facts">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl></section>
    <section class="panel detail-section"><h2>${exposureHeading(incident)}</h2>
      ${exposureTags(incident) || '<p class="exposure-note">구체 항목 미공개</p>'}
      ${incident.exposureNote ? `<p class="exposure-note">${escapeHTML(incident.exposureNote)}</p>` : ''}
    </section>
    <section class="panel detail-section"><h2>사건 타임라인</h2><ol class="timeline">${incident.timeline.map((item) =>
      `<li><time datetime="${escapeHTML(item.date)}">${dateLabel(item.date)}</time><span>${item.kind ? `<span class="event-badge" data-kind="${escapeHTML(item.kind)}">${escapeHTML(eventLabels[item.kind])}</span> ` : ''}${escapeHTML(item.text)}</span></li>`).join('')}</ol></section>
    <section class="panel detail-section"><h2>원문 출처</h2><ul>${incident.sources.map((source) =>
      `<li><a class="source" href="${sourceURL(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.name)} <span aria-hidden="true">↗</span></a></li>`).join('')}</ul></section>
    ${related.length ? `<section class="panel detail-section"><h2>함께 확인할 사건</h2><ul>${related.map((item) =>
      `<li><a class="source" href="${caseURL(item)}">${escapeHTML(item.title)}</a></li>`).join('')}</ul></section>` : ''}
    </article>`;
}

const listRenderers = { incidents: renderIncidents, timeline: renderTimeline, organizations: renderOrganizations };
const listUpdates = { incidents: updateIncidents, timeline: updateTimeline, organizations: updateOrganizations };

function dashboardHash(topic) {
  return topic === 'all' ? '#incidents' : '#incidents/' + topic;
}

function currentRoute() {
  const [view, id] = location.hash.slice(1).split('/');
  return { view: !view || view === 'content' || view === 'about' ? 'incidents' : view, id };
}

function renderRoute(focus = false) {
  const previous = currentRoute();
  if (previous.view === 'news') {
    const topic = Object.hasOwn(dashboardTopics, previous.id) ? previous.id : 'all';
    history.replaceState(null, '', dashboardHash(topic));
  }
  const { view, id } = currentRoute();
  const overview = $('#incident-overview');
  overview.hidden = view !== 'incidents' && view !== 'timeline';
  $('#calendar-dialog').close();
  if (view === 'incidents' && location.hash !== '#content') {
    const topic = Object.hasOwn(dashboardTopics, id) ? id : 'all';
    if (states.incidents.topic !== topic) {
      states.incidents.topic = topic;
      states.incidents.query = '';
      states.incidents.limit = pageSize;
    }
  }
  const nav = { incident: 'incidents', organization: 'organizations' }[view] ?? view;
  document.querySelectorAll('[data-nav]').forEach((link) => {
    if (link.dataset.nav === nav) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const incident = view === 'incident' && data.incidents.find((item) => item.id === id);
  const org = view === 'organization' && organizations.get(id);
  if (Object.hasOwn(listRenderers, view)) listRenderers[view]();
  else if (incident) incidentPage(incident);
  else if (org) organizationPage(org);
  else routeContent.innerHTML = '<h1 class="section-title" data-page-heading tabindex="-1">페이지를 찾을 수 없습니다.</h1><p><a class="source" href="#incidents">사건 현황으로 돌아가기</a></p>';

  const heading = $('[data-page-heading]', workspace);
  document.title = view === 'incidents' ? 'Hacking News | 국내외 보안 관련 소식' : heading.textContent + ' | Hacking News';
  if (location.hash !== '#content') {
    if (incident) recordVisit(`/incident/${encodeURIComponent(incident.id)}`, heading.textContent);
    else if (org) recordVisit(`/organization/${encodeURIComponent(org.id)}`, heading.textContent);
    else if (Object.hasOwn(listRenderers, view)) recordVisit(view === 'incidents' ? '/' : '/' + view, heading.textContent);
  }
  if (focus && location.hash !== '#content') {
    window.scrollTo(0, 0);
    (view === 'incidents' ? $('#content') : heading).focus({ preventScroll: true });
  }
}

async function getJSON(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

async function start() {
  [data, news] = await Promise.all([
    getJSON('data/incidents.json?v=edition-31', { cache: 'no-cache' }),
    getJSON('data/news.json?v=edition-37', { cache: 'no-cache' }).catch(() => ({ items: [] })),
  ]);
  data.incidents.sort(byCaseDate);
  organizations = new Map(data.organizations.map((org) => [org.id, org]));
  routeContent.insertAdjacentHTML('beforebegin', incidentOverview());
  routeContent.insertAdjacentHTML('afterend', calendarDialog());
  renderIncidentMonth();
  renderIncidentStreak();
  renderRoute();
  window.addEventListener('hashchange', () => renderRoute(true));

  $('nav[aria-label="주 메뉴"]').addEventListener('click', (event) => {
    const link = event.target.closest('[data-nav]');
    if (!link || link.hasAttribute('aria-current') || event.defaultPrevented ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const { nav } = link.dataset;
    states[nav].query = '';
    if (nav === 'incidents') states.incidents.limit = pageSize;
  });
  workspace.addEventListener('input', (event) => {
    if (event.target.id !== 'query') return;
    const { view } = currentRoute();
    states[view].query = event.target.value;
    if (view === 'incidents') states.incidents.limit = pageSize;
    listUpdates[view]();
  });
  workspace.addEventListener('click', (event) => {
    const more = event.target.closest('.more-tags');
    if (more) {
      const expanded = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(expanded));
      more.closest('.tag-overflow').classList.toggle('dismissed', !expanded);
      return;
    }
    const toggle = event.target.closest('.calendar-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') === 'false'));
      return;
    }
    const monthControl = event.target.closest('[data-incident-month]');
    if (monthControl) {
      const label = monthControl.getAttribute('aria-label');
      states.timeline.month = monthControl.dataset.incidentMonth;
      renderIncidentMonth();
      const nav = $('.incident-month-nav');
      ($(`button[aria-label="${label}"]:enabled`, nav) ?? $('[role="status"]', nav)).focus();
      return;
    }
    const incidentDay = event.target.closest('[data-incident-day]');
    if (incidentDay) {
      const date = incidentDay.dataset.incidentDay;
      const incidents = firstDisclosures(scopedIncidents()).get(date);
      const dialog = $('#calendar-dialog');
      $('#calendar-dialog-title', dialog).textContent = dateLabel(date) + ' 최초 공개 사건';
      $('.calendar-dialog-events', dialog).innerHTML = '<ol class="list">' + incidents.map(incidentRow).join('') + '</ol>';
      dialog.showModal();
      return;
    }
    const calendarControl = event.target.closest('[data-calendar-scroll]');
    if (calendarControl) {
      const track = $('.calendar-track');
      track.scrollBy({ left: Number(calendarControl.dataset.calendarScroll) * track.clientWidth * .84 });
      return;
    }
    const calendarMore = event.target.closest('.calendar-more');
    if (calendarMore) {
      const day = calendarMore.closest('.calendar-day');
      const dialog = $('#calendar-dialog');
      const events = $('.calendar-preview', day).cloneNode(true);
      events.classList.remove('calendar-preview');
      $('.calendar-extra', events)?.remove();
      $('#calendar-dialog-title', dialog).textContent = $('time', day).textContent;
      $('.calendar-dialog-events', dialog).replaceChildren(events);
      dialog.showModal();
      return;
    }
    const topic = event.target.closest('[data-dashboard-topic]');
    if (topic) {
      if (topic.getAttribute('aria-pressed') === 'true') return;
      states.incidents.topic = topic.dataset.dashboardTopic;
      states.incidents.query = $('#query').value = '';
      states.incidents.limit = pageSize;
      history.replaceState(null, '', dashboardHash(states.incidents.topic));
      workspace.querySelectorAll('[data-dashboard-topic]').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === topic));
      });
      $('#dashboard-categories').hidden = $('#dashboard-status').hidden = states.incidents.topic === 'tech';
      updateIncidents();
      return;
    }
    if (event.target.closest('#load-more')) {
      const previousLimit = states.incidents.limit;
      states.incidents.limit += pageSize;
      updateIncidents();
      $('#results .list').children[previousLimit]?.querySelector('a')?.focus();
      return;
    }
    const button = event.target.closest('[data-category], [data-region]');
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    const { view } = currentRoute();
    const group = button.dataset.region ? 'region' : 'category';
    if (group === 'region') scope.region = button.dataset.region;
    else states[view].category = button.dataset.category;
    states[view].query = $('#query').value = '';
    if (view === 'incidents') states.incidents.limit = pageSize;
    workspace.querySelectorAll(`[data-${group}]`).forEach((item) => {
      item.setAttribute('aria-pressed', String(item === button));
    });
    if (group === 'region') renderIncidentMonth();
    listUpdates[view]();
  });
  workspace.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && event.target.matches('.more-tags')) {
      event.target.setAttribute('aria-expanded', 'false');
      event.target.closest('.tag-overflow').classList.add('dismissed');
    }
  });
  workspace.addEventListener('focusin', (event) => {
    if (event.target.matches('.more-tags')) event.target.closest('.tag-overflow').classList.remove('dismissed');
  });
  workspace.addEventListener('pointerover', (event) => {
    const overflow = event.target.closest('.tag-overflow');
    if (overflow && !overflow.contains(event.relatedTarget)) overflow.classList.remove('dismissed');
  });
  workspace.addEventListener('change', (event) => {
    const { view } = currentRoute();
    if (view === 'incidents') states.incidents.limit = pageSize;
    if (event.target.id === 'status-filter') {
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
