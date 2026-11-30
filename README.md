# Hacking News

국내 보안 사고와 유출 항목, 국내외 IT 소식을 원문과 함께 살펴보는 현황판입니다.

## 로컬에서 열기

```sh
python3 -m http.server 8476 --bind 127.0.0.1 --directory site
```

브라우저에서 [로컬 현황판](http://127.0.0.1:8476/)을 엽니다.

## 사건 이력 정리

`site/data/incidents.json`에서 기업·기관과 사건을 관리합니다. 원문 발표를 확인한 뒤 상태, 발생·인지 상황, 자료 공개일, 피해 규모, 공개된 정보, 출처를 추가하거나 갱신합니다.

- 기업·기관의 `country`에는 해당 조직의 국가 코드(예: `KR`, `JP`)를 기록합니다. 지역 필터는 이 값을 사용합니다.
- `firstPublished`에는 확인한 최초 공개일을, `published`에는 최신 근거 공개일을 기록합니다. 최초 공개일을 확인하지 못한 과거 기록은 `null`로 둡니다.
- 사건 현황과 타임라인은 검토일이 속한 달과 앞선 두 달 사이에 처음 공개된 사건을 기본으로 보여줍니다. `전체 기간`에서 이전 사건도 볼 수 있습니다.
- 사건의 `timeline`에는 발생·인지 및 후속 날짜를 기록합니다. 공개된 이정표에는 `kind`를 붙입니다. 예를 들어 최초 공개는 `disclosed`, 유출 확인은 `confirmed`, 규모 정정은 `revised`, 제재 발표는 `sanctioned`입니다.

- **의심** — 침해 정황이나 유출 가능성을 알렸으며 실제 유출 여부를 확인 중입니다.
- **조사 착수** — 기관이 신고 등을 받고 조사에 착수했다고 발표했습니다.
- **유출 확인** — 해당 기관이나 감독기관이 유출 확인 사실을 공개했습니다.
- **제재 발표** — 감독기관이 조사 결과 및 제재를 발표했습니다.

같은 사건의 상태가 바뀌면 기존 사건을 수정하고, 이전 상태와 변경 근거를 타임라인에 추가합니다. 피해 규모가 여러 차례 바뀌는 경우 발표별 집계를 구분합니다.

## 뉴스 수집과 게시

공식 발표나 편집한 IT 소식은 `site/data/incidents.json`의 `briefings`에 원문 링크와 함께 추가합니다. IT 소식에는 `topic: "tech"`를 붙입니다.

GitHub Pages의 게시 소스를 **GitHub Actions**로 지정합니다. 기본 브랜치 `main`의 배포 워크플로가 사이트를 게시합니다. Actions에서 수동으로 실행하거나 매시간 17분에 Google 뉴스 한국어 RSS를 확인합니다. 예약 실행은 GitHub 처리 상황에 따라 늦어질 수 있습니다.

수집기는 허용된 언론사 제목에서 사고·IT 뉴스 주제, 의심 표현, 등록 기관 이름을 찾습니다. 제목과 출처가 같은 항목을 중복 제거하고 최근 30일 내 사고 소식 최대 80건과 IT 소식 최대 40건을 저장합니다. 기관 태그는 제목에 해당 기관이 등장했다는 뜻입니다. 자동 수집은 사건 이력 JSON을 수정하지 않습니다. GPT나 검색 API 키 없이 실행할 수 있습니다.

```sh
python3 scripts/collect_news.py
```

통신 문제가 발생하면 이전 뉴스 목록을 유지합니다. 출처 도메인 및 검색어는 수집기 파일에서 관리합니다.

[GitHub Pages 게시 설정](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [GitHub Actions 예약 실행](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
