# ETVX Workflow MVP 구현 지침

## 1. 목표

프로젝트 진행에 필요한 표준 업무 흐름을 ETVX(Entry, Task, Validation, Exit)로 정의하고, 같은 흐름으로 실행 인스턴스를 생성해 담당자가 체크리스트를 완료하며 전체 진행 상황을 확인할 수 있는 웹 도구를 구현한다.

기존 수동 ETVX 흐름에 선택적인 AI Native 실행 계약을 추가한다. 확장 계약은 구조화된 입출력·회차·증거·사람 승인과 반려를 `demonstration` 모드로 실증한다. 실제 모델·도구 실행, 운영 승인 집행, 조건 분기와 실시간 다중 사용자 협업은 포함하지 않는다.

화면별 사용법과 API는 [AI Native 빠른 시작](docs/AI_NATIVE_QUICKSTART.md), 초기 WBS와 작업량 가정은 [개발 절차 템플릿](docs/DEVELOPMENT_TEMPLATES.md)을 참고한다.

## 2. 핵심 사용자 흐름

1. 사용자가 Workflow를 생성한다.
2. Workflow에 순서가 있는 Task를 추가한다.
3. 각 Task에 Entry, 수행 지침, Validation 체크리스트, Exit 기준과 담당자를 정의한다.
4. 정의된 Workflow로 실행 인스턴스를 시작한다.
5. 선행 Task가 끝나면 다음 Task가 자동으로 `ready` 상태가 된다.
6. 담당자가 Task를 시작하고 필수 체크리스트를 완료한다.
7. 완료 조건을 충족하면 Task를 완료한다.
8. 대시보드와 Workflow 맵에서 전체 진행률과 현재 작업을 확인한다.

실행 계약이 있는 Task는 6~7단계에서 **입력·역할 확정 → 회차 시작 → 결과·증거 등록 → 필수 체크 → 검증 → 지정 검토자의 모의 승인 → 완료** 순서를 따른다. AI 패널의 모의 역할 전환은 로그인 계정과 기존 체크 사용자 기록을 바꾸지 않는다.

## 3. MVP 범위

### 포함

- Workflow 생성, 수정, 삭제
- Task 생성, 수정, 삭제 및 자유 좌표 이동
- Task별 우선순위와 복수 선행 Task 관계
- 의존 관계 기반 순차·병렬 실행
- Task 내부 필수·선택 Subtask
- Task별 ETVX 정보와 담당자
- 필수·선택 체크리스트
- Workflow 실행 인스턴스 생성
- Task 상태: `blocked`, `ready`, `in_progress`, `completed`
- 실행 이력과 진행률
- 실행 중 Workflow 스냅샷 구조 편집
- 실행본의 Workflow 템플릿 저장
- Workflow JSON Export/Import
- 실행 현황 HTML 리포트
- 개별·후속 Task Reset
- Flask JSON API와 SQLite 영속화
- LocalStorage 대체 저장소
- 개발 단계별 템플릿 선택과 독립 Workflow 생성
- WBS·난이도·참고 인시 편집과 합계 표시
- 선택적 실행 계약, 입력·결과 스키마, 증거 내용과 해시 검사
- 모의 수행 회차, 사람 승인·반려, 재수행·변경 영향과 이력 보존
- GitLab OAuth 또는 표시 이름 기반 기존 체크 사용자 기록

### 제외

- 서버 세션·역할 권한으로 집행하는 운영 승인과 전자서명
- 조건 기반 분기
- 조직별 세부 권한과 외부 AI·도구의 실제 실행
- 서버 CAS·명령 멱등성·원자적 완료 명령과 실시간 공동 편집
- 알림, SLA
- 별도 바이너리 첨부·불변 객체 저장소; 현재 증거는 JSON/문자열 내용의 인라인 저장

## 4. 모듈 경계

```text
src/
  domain/          순수 데이터 모델, 검증, 상태 전이 규칙
  infrastructure/ Flask API 및 LocalStorage 저장소
  components/      화면 단위 렌더링과 사용자 입력
  data/            샘플 및 초기 데이터
  services/        Import, Export, 리포트
  utils/           공통 유틸리티
  app.js           라우팅과 모듈 조합
  app.bundle.js    폐쇄망 브라우저용 실행 번들
```

- `domain`은 DOM과 저장 방식을 알지 못한다.
- `infrastructure`는 도메인 객체의 저장과 조회만 담당한다.
- 실행 인스턴스는 생성 당시 Workflow 정의를 복사한다. `definitionSnapshot`은 해당 실행의 편집 가능한 활성본이고, 확장 실행의 `governance.definitionRevisions`는 변경 전후 정의를 보존한다.
- 기존 상태 전이 진입점은 `workflowEngine`에 두고 확장 조건은 `aiNativeEngine`이 판정한다. `completeTask`는 화면 버튼과 별개로 조건을 다시 검사한다.
- `app.bundle.js`는 원본 모듈에서 생성하며 직접 수정하지 않는다.

| 확장 모듈 | 책임 |
| --- | --- |
| `domain/aiNativeEngine.js` | 계약·진입·완료·증거·역할·승인 판정, 회차와 변경 영향 |
| `domain/structuredData.js` | 등록 스키마 검증, JSON 정규화·SHA-256·JSON Pointer |
| `data/developmentTemplates.js` | 수정 가능한 개발 절차의 불변 시작 정의 |
| `components/aiNativePanel.js`, `components/templateLibrary.js` | 수행 패널과 템플릿 선택 화면 |
| `services/demoExecution.js` | 외부 호출 없는 모의 입력·출력과 도메인 연결 |

## 5. 데이터 모델

### WorkflowDefinition

```js
{
  id, name, description, owner, version, createdAt, updatedAt,
  tasks: [{
    id, title, assignee, priority, dependencies,
    entry, instructions, exit,
    subtasks: [{ id, title, required }],
    checklist: [{ id, text, required }]
  }]
}
```

### WorkflowInstance

```js
{
  id, workflowId, workflowVersion, name, status,
  createdAt, updatedAt, completedAt,
  definitionSnapshot,
  tasks: [{
    taskId, status, startedAt, completedAt,
    subtasks: [{ itemId, completed }],
    checklist: [{ itemId, checked }]
  }],
  history: [{ id, at, type, message }]
}
```

### 선택적 AI Native 확장

위 기본 구조와 ETVX 문자열을 유지한다. 새 정의는 `schemaVersion: 2`를 사용하며, 기존 정의에 없는 실행 계약을 자동 생성하지 않는다.

| 위치 | 확장 필드 |
| --- | --- |
| Task 정의 | `planning`, `workProducts`, `collaboration`, `exceptions`, 선택적 `executionContract` |
| 실행 Task | `execution: { activeAttemptId, phase }`, `completionToken`, `publishedOutputs` |
| Instance | `governance: { mode, simulation, stateRevision, activeDefinitionRevisionId, definitionRevisions, artifacts, attempts, reworkRequests, auditEvents, archivedTasks }` |
| 수행 회차 | 계약·입력·출력 digest, 역할·의존 입력 binding, `entryDecision`, 도구 receipt, 사람 판정, 검증, 승인 대상과 승인 기록 |

회차와 증거는 Task 런타임 객체 바깥의 원장에 두어 Task 삭제·Reset에도 보존한다. `null`·잘못된 계약·지원하지 않는 버전은 일반 수동 Task로 자동 전환하지 않는다. JSON 구조 검사와 참조·권한·업무조건 검사는 구분한다. 현재 스키마 검증기는 로컬 등록 스키마와 지원 키워드 범위만 처리한다.

## 6. 상태 전이 규칙

| 이전 상태 | 다음 상태 | 조건 |
| --- | --- | --- |
| 인스턴스 생성 | `ready` 또는 `blocked` | 선행 Task가 없으면 `ready`, 있으면 `blocked` |
| `blocked` | `ready` | 모든 선행 Task가 완료됨. 확장 실행은 유효한 완료 토큰과 소비한 결과도 확인 |
| `ready` | `in_progress` | 수동 업무 시작·체크 또는 계약 업무의 입력 확정·회차 시작 |
| `ready` / `in_progress` | `completed` | 기존 필수 항목과 해당 실행에 적용되는 확장 완료 조건을 모두 충족 |

- 선행 Task가 없는 여러 Task는 병렬로 즉시 실행 가능하다.
- 같은 선행 Task를 공유하는 후속 Task는 병렬로 활성화된다.
- 필수 Subtask와 필수 체크리스트가 모두 완료되어야 Task를 완료할 수 있다.
- 순환 의존 관계가 있으면 실행을 시작할 수 없다.
- 계약이 없는 수동 Task는 체크리스트를 처음 변경하면 자동으로 `in_progress`가 된다. 기존 API의 `ready` 상태 완료도 필수 조건을 충족하면 유지한다.
- 계약이 있는 Task는 회차 시작 전 체크 조작·수동 시작을 허용하지 않는다. 입력·역할·선행 결과의 사전 검사 후 `in_progress`가 된다.
- 선택 체크리스트는 완료 조건에 포함하지 않는다.
- 모든 Task가 완료되면 Instance를 `completed`로 바꾼다.

확장 완료 조건은 **기존 필수 체크 + 현재 유효한 선행 결과 + 입출력 스키마 + 증거 + 필수 검증 + 현재 근거에 대한 지정 인간 검토자의 승인**이다. 일반 activity 계약은 자료의 형식·참조·승인 절차를 확인하며 업무 내용의 품질을 자동 판정하지 않는다.

반려는 Task를 완료하지 않고 회차를 `rejected`, 표시 단계를 `changes_requested`로 남긴다. Reset은 과거 원장을 보존하고 새 회차를 준비한다. 후속 업무가 소비한 선행 결과의 단독 Reset은 `IMPACT_REQUIRES_DOWNSTREAM`으로 차단한다. 계약·필수 조건·의존 관계 변경은 관련 결과를 `stale`로 만들며, 좌표 등 표시 변경은 계약 digest를 유지한다.

### 저장과 운영 경계

현재 Flask의 `GET/PUT /api/state`는 전체 상태 조회·저장 API다. `demonstration`/`simulation: true`만 허용하고 기존 사용자 체크 스탬프를 처리하지만, 클라이언트가 만든 실행 원장의 승인 권한·전이 규칙을 서버 명령으로 집행하지 않는다. 서버 CAS를 지원하지 않으며 `stateRevision`도 서버 저장의 비교 조건이 아니다. 이 API와 LocalStorage를 운영 승인 경계로 사용하지 않는다.

`enforced` 실행은 현재 수행·저장이 차단된다. 이를 지원하려면 서버 신원·역할 검증, 명령 멱등성, revision CAS, 증거·승인·완료·후속 활성화의 원자적 처리와 보호된 증거 저장을 먼저 구현해야 한다.

## 7. 배포 원칙

- 로컬 및 폐쇄망 실행은 Flask 서버를 사용한다.
- `index.html`은 프로젝트 최상위에 둔다.
- 브라우저는 `src/app.bundle.js`를 실행한다.
- 원본 JS 변경 후 `node scripts/build-classic-bundle.mjs`를 실행한다.
- 새 모듈은 빌드 스크립트의 수동 `modules` 목록에 의존 순서대로 추가한다. 현재 named import와 export 변환 범위를 따르고 임의 npm 패키지 번들링을 가정하지 않는다.
- 배포 시 `data/flowline.db` 포함 여부를 확인해 기존 데이터를 보존한다.

## 8. 완료 기준

- 샘플 Workflow가 표시된다.
- 새로운 Workflow와 Task를 작성할 수 있다.
- 필수 체크리스트 미완료 시 Task 완료가 차단된다.
- Task 완료 시 다음 Task가 자동 활성화된다.
- 새로고침 후에도 데이터가 유지된다.
- 실행 맵, 진행률 및 활동 이력이 일관되게 갱신된다.
- 기존 ETVX 정의를 유지하면서 템플릿·확장 계약을 선택적으로 사용할 수 있다.
- 필수 체크만으로 확장 완료를 우회할 수 없고, 반려·변경·Reset 후에도 원장이 보존된다.
- 모의 실행·이름 기반 승인·실제 외부 도구 미연결 범위가 화면과 리포트에 표시된다.

저장소 루트에서 다음을 실행한다.

```sh
node scripts/build-classic-bundle.mjs
node --test tests/*.test.cjs
python -m unittest discover -s tests -p "test_*.py"
node examples/embedded-review/run-demo.cjs
```

마지막 명령은 [합성 임베디드 검토 사례](examples/embedded-review/README.md)의 실패·반려·수정·승인·후속 활성화를 실제 도메인 API로 검증한다. 실제 C/C++ 분석이나 단위시험을 실행하는 명령은 아니다.

선택적인 화면 이벤트 검사는 `npm ci` → `npm run build` → `npm run test:ui`로 실행한다. 고정된 jsdom 버전의 Node.js 요구사항은 [빠른 시작](docs/AI_NATIVE_QUICKSTART.md#8-구현-검증)에 있다. 앱 실행은 npm 패키지에 의존하지 않는다. 이 검증은 모의 API와 jsdom DOM을 사용하며 실제 브라우저의 렌더링·CSS 배치 검사는 별도로 수행한다.
