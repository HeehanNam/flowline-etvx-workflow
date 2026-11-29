# AI Native 실증 빠른 시작

기존 ETVX·선행 관계·필수 체크·실행 스냅샷에 **구조화된 입출력, 수행 회차, 검증 증거와 사람의 승인**을 연결하는 사용법이다. 기본 모드는 `demonstration`이다. 실제 AI 모델이나 외부 분석 도구를 호출하지 않으며, 모의 역할은 로그인 신원과 별도로 관리한다.

## 1. 시작하기

저장소 루트에서 실행한다. Python 의존성은 최초 한 번 설치하고, 원본 JavaScript를 변경했다면 번들을 다시 만든다.

```sh
python -m pip install -r requirements.txt
node scripts/build-classic-bundle.mjs
python app.py
```

[http://127.0.0.1:5050](http://127.0.0.1:5050)에 접속한다. `index.html`을 직접 열지 않는다. 상세 설치·폐쇄망 배포 설명은 [README](../README.md)를 참고한다.

## 2. 템플릿으로 Workflow 만들기

1. **Workflow 설계 → 개발업무 템플릿**을 연다. Workflow가 없는 화면에서도 템플릿을 선택할 수 있다.
2. 요구사항, SW 설계, 코드 개발, 동료 검토, 단위시험, 통합시험, 전체 V모델 중 시작점을 고른다. WBS·선행 관계·난이도·참고 인시와 업무별 입출력·역할을 확인한다.
3. **이 템플릿으로 시작**을 눌러 독립적인 Workflow를 만든다. 목록을 둘러보거나 미리보기만 해서는 Workflow가 추가되지 않는다.
4. Task 설정에서 **WBS 코드, 난이도, 참고 작업량, ETVX, Subtask, 체크리스트, 담당자와 선행 관계**를 프로젝트에 맞게 수정한다. Workflow 제목 아래 작업량 합계와 미산정 개수가 다시 계산된다.
5. **실행 시작**을 눌러 실행 인스턴스를 만든다. 이 시점의 정의를 복사하므로 이후 원본 Workflow 변경은 이미 시작한 실행에 자동 적용되지 않는다.

인시는 작은 변경 한 건을 사람이 수행하는 경우의 초기 참고값이다. 병렬 일정·대기 시간·승인 지연 또는 AI 절감률을 계산한 기간이 아니다. 템플릿의 세부 가정은 [개발 절차 템플릿](DEVELOPMENT_TEMPLATES.md)에 있다.

Task 설정의 **사람·AI 실행 계약**에서 수행 방식과 승인 역할 ID를 편집할 수 있다. 고급 JSON에는 지원하는 전체 계약이 필요하다. 빈 JSON으로 기본 계약을 자동 생성하지 않으므로 템플릿에서 시작하는 것이 편리하다. 역할 ID는 `reviewer` 같은 계약 내 식별자이며 실제 검토자 이름은 회차 시작 시 별도로 지정한다.

## 3. 첫 Task 수행하기

선행 업무가 없는 Task부터 시작한다. 계약이 있는 Task는 **입력과 역할을 확정하여 수행 회차를 시작한 뒤** 체크 항목을 조작할 수 있다.

| 순서 | 화면에서 할 일 | 기록·확인되는 내용 |
| --- | --- | --- |
| 1 | AI 패널의 모의 수행자를 확인한다. 필요하면 **모의 역할 전환**으로 `작성자`를 지정한다. 작성자 이름과 다른 검토자 이름, 예를 들어 `검토자`를 입력한다. | 실증 역할 binding. AI 패널의 actor ID는 `demo:<이름>` 형식이다. |
| 2 | **모의 입력 채우기**를 누르고 목적·맥락을 보완한다. | 해당 계약의 입력 형식과 현재 선행 산출물. 작성자 이름을 바꾸면 입력도 다시 채워 `authorActorId`를 맞춘다. |
| 3 | 필요한 경우 **입력 증거 JSON · 선택**에 자료의 실제 내용을 등록한 뒤 **수행 회차 시작**을 누른다. | 계약·입력·역할·선행 완료 토큰을 고정하고, 수행 전에 진입 검사를 기록한다. |
| 4 | **모의 AI 초안 생성**을 누르거나 **JSON 결과 직접 등록**에서 결과·증거 JSON을 등록한다. | 현재 회차의 출력과 증거. 모의 생성은 고정 규칙으로 만든 예시다. |
| 5 | ETVX와 산출물을 확인하고 필수 Subtask·체크리스트를 완료한다. | 기존 체크 상태. 체크의 사용자·시각 기록은 기존 사용자/로그인 체계를 따른다. |
| 6 | **검증 실행**을 누르고 완료 조건과 검증 결과를 확인한다. | 현재 입력·출력·증거·체크 상태에 대한 검증과 승인 대상 digest. |
| 7 | AI 패널의 **모의 역할 전환**에서 회차 시작 때 배정한 검토자 이름을 지정한다. | 로그인 계정과 기존 체크 기록은 유지하고, AI 실증 수행자만 전환한다. |
| 8 | **사람 검토와 결정**에서 `승인`과 판정 근거를 입력하고 **사람 결정 기록**을 누른다. | 작성자와 다른 지정 검토자의 모의 승인. 검증 실패 또는 오래된 근거에 대한 승인은 차단된다. |
| 9 | **Task 완료**를 누른다. | 도메인이 완료 조건을 다시 검사하고, 산출물·완료 토큰을 발행하여 후속 업무를 연다. |

GitLab 로그인 중에도 모의 역할 전환을 사용할 수 있다. 이 전환은 실증 편의를 위한 이름 변경이며 GitLab 계정이나 서버 권한을 변경하지 않는다. 모의 승인에는 `identityAssurance: "demo"`가 기록된다.

검증한 뒤 결과·증거·사람 판정·체크 상태를 변경하면 **다시 검증하고 현재 근거에 대해 승인**해야 한다. 단순히 필수 체크를 모두 채우거나 출력에 `approved`를 넣는 것으로 완료할 수 없다. 후속 Task의 모의 입력은 현재 유효한 선행 산출물을 자동으로 가져온다.

### 일반 업무의 JSON 형식

개발 템플릿은 `activity-input:1`과 `activity-output:1` 스키마를 사용한다. 다음 입력은 선행 업무가 없는 Task의 형식 예시다. 실제 입력에서는 패널에 지정한 작성자의 ID와 업무 목적을 사용한다.

```json
{
  "schemaVersion": 1,
  "simulation": true,
  "objective": "입력 기준선과 검토 범위를 정리한다",
  "context": {},
  "artifactIds": [],
  "authorActorId": "demo:작성자"
}
```

입력이 자료를 참조한다면 `artifactIds`와 증거 배열의 `artifactId`를 맞춘다. 증거는 URI나 파일명만 적는 것으로 충분하지 않다. 현재 UI에서는 다음처럼 `content`를 포함해 등록할 수 있다. 문자열 자료는 UTF-8 내용, JSON 객체는 정규화한 내용에 대해 해시·크기를 계산한다. 같은 `artifactId`로 내용을 바꾸지 말고 새 ID와 버전을 사용한다.

```json
[
  {
    "artifactId": "requirements-note-v1",
    "kind": "requirements",
    "mediaType": "text/plain",
    "version": "1",
    "content": "REQ-DEMO-01: 검토 대상과 제외 범위를 명시한다."
  }
]
```

**JSON 결과 직접 등록**에는 출력 자체를 `output`으로 감싼 객체를 넣는다. 아래는 최소 형식 예시다. 일반 업무의 입력·출력 증거는 엔진이 자동 생성한다. 필요한 추가 자료는 `artifacts`, `evidenceRefs`, `toolInvocations`로 함께 전달한다.

```json
{
  "output": {
    "schemaVersion": 1,
    "simulation": true,
    "summary": "[모의] 검토 기준선 정리 예시",
    "deliverables": [
      {
        "id": "baseline-summary",
        "title": "검토 범위 초안",
        "content": "대상 파일, 요구사항, 적용 버전과 제외 범위를 사람이 확인해야 한다.",
        "evidenceRefs": []
      }
    ],
    "limitations": ["형식과 절차를 확인하기 위한 모의 자료이다."]
  },
  "artifacts": [],
  "evidenceRefs": [],
  "toolInvocations": []
}
```

결과 JSON으로 승인·검증 결과·완료 상태를 등록할 수 없다. 임베디드 검토처럼 지적별 판정이 필요한 계약은 **사람의 지적 판정**에서 배정 검토자가 별도로 등록한 뒤 검증한다.

## 4. 반려, 재수행과 변경 영향

| 상황 | 처리 |
| --- | --- |
| 검증 결과가 실패하거나 보완이 필요함 | 검토자가 `수정 요청`과 이유를 기록한다. 필요하면 실패 결과도 먼저 검증하여 판정 대상을 만든다. Task는 완료되지 않고 `changes_requested`, 회차는 `rejected`로 남는다. |
| 반려·종료 회차를 다시 수행함 | **Task 재수행 · Reset**을 선택한 뒤 새 입력으로 새 회차를 시작한다. 이전 회차·증거·승인은 보존된다. |
| 선행 결과를 후속 업무가 이미 소비함 | 현재 Task만 Reset하면 `IMPACT_REQUIRES_DOWNSTREAM`으로 차단된다. **연결된 이후 모든 Task Reset**을 선택한다. 실행 계약이 없는 수동 기준선 업무에도 적용된다. |
| 실행 중 ETVX·필수 항목·실행 계약·역할·의존 관계를 변경함 | 영향받은 결과의 현재 유효성을 해제하고 `stale`/재검토 필요로 표시한다. 변경된 정의와 새 입력으로 다시 수행한다. 완료했던 후속 업무도 영향 대상이 될 수 있다. |
| 좌표·메모·계획 참고값 같은 표시 정보를 변경함 | 실행 의미에 포함되지 않는 변경은 기존 계약 digest와 승인 근거를 유지한다. |
| Task를 삭제함 | 현재 맵에서 제거해도 과거 회차는 원장에, 당시 실행 상태는 보관 기록에 남는다. |

WBS 코드를 바꾸면 실행 계약의 추적 WBS도 함께 바뀌므로 실행 중에는 재검토가 필요합니다. 참고 인시·난이도 조정과는 구분합니다.

계약에서 정한 재수행 한도에 도달하면 사람의 절차 검토가 필요하다. 실행 중 계약을 제거해 승인·검증을 우회하는 변경은 허용하지 않는다. 원본 정의에 계약 속성이 없는 기존 수동 Task는 기존 ETVX 흐름을 사용하지만, 명시적인 `null`·잘못된 계약·지원하지 않는 버전을 수동 Task로 자동 변환하지 않는다.

AI 패널에서 회차별 입출력·역할·선행 입력·도구 호출·검증·승인 대상을 펼쳐 볼 수 있다. 실행 화면의 **리포트**에는 수행 원장이 포함된다. **템플릿 저장**과 Workflow Export/Import는 정의를 재사용하는 기능이며 승인된 실행 이력을 새 실행으로 복제하는 기능이 아니다.

## 5. 임베디드 C/C++ 검토 실증

카탈로그의 동료 검토 템플릿은 공통 activity 계약을 사용하는 편집용 시작점이다. 소스 manifest·정적분석 지적·경계값 보고서·지적별 인간 판정까지 검사하는 별도 사례는 [임베디드 실증 예제](../examples/embedded-review/README.md)에 있다.

```sh
node examples/embedded-review/run-demo.cjs
```

스크립트는 실제 Flowline 도메인 API에 합성 증거를 등록한다. 1회차는 경계 초과 지적과 실패한 경계값 결과 때문에 `G-BOUNDARY`, `G-FINDINGS`가 실패하여 반려된다. 후속 업무를 포함한 Reset 후 수정 기준선으로 2회차를 수행하고, 검증·사람 승인 후 검토를 완료한다. 최종 요약에서 `reviewStatus`는 `completed`, 후속 단위시험의 `nextTaskStatus`는 `ready`다. 후속 단위시험은 미수행이다.

정적분석 원본 지적·AI 후보·이전 미해결 지적을 함께 판정하므로 AI가 누락한 원본 지적도 사라지지 않는다. 경계값 검사는 보고된 사례의 통과 여부와 함께 계약에 지정된 `len-0`, `len-capacity`, `len-over-capacity`의 누락 여부를 검사한다.

전체 실행 JSON은 다음과 같이 저장할 수 있다.

```sh
node examples/embedded-review/run-demo.cjs --json > embedded-review-demo-run.json
```

입력 자료는 `review-input-v1.json`/`review-input-v2.json`, 계약은 `workflow-definition.json`, 증거 목록은 `artifacts.json`, 모의 결과는 `fixtures/results/`, 사람 판정은 `human-dispositions-v1.json`/`human-dispositions-v2.json`에 있다. 스크립트가 현재 회차의 ID·요청 binding·완료 토큰·검증·승인 digest를 새로 만든다. UI로 자료를 가져올 때도 현재 회차와 연결해야 하므로 과거 실행의 receipt·승인을 그대로 붙여 넣지 않는다.

이 명령은 컴파일러·정적분석기·AI 모델·실제 단위시험을 실행하지 않는다. 코딩 표준 준수나 제품 안전성 인증을 완료했다는 의미도 아니다.

## 6. 저장 모델과 도메인 API

### 저장되는 데이터

| 위치 | 역할 |
| --- | --- |
| `WorkflowDefinition.schemaVersion = 2` | 확장 정의 버전. `tasks[].planning`은 WBS·난이도·참고 작업량을 담는다. |
| `tasks[].executionContract` | 선택 필드. `contractVersion: "1.0.0"`, 입력·출력 스키마, 역할·단계, 도구 정책, 검증·승인·재수행·증거 정책을 정의한다. ETVX 문자열은 유지한다. |
| `WorkflowInstance.definitionSnapshot` | 해당 실행에서 편집 가능한 현재 정의. |
| `governance.definitionRevisions[]` | 도메인 명령이 보존하는 정의 revision과 snapshot. `activeDefinitionRevisionId`가 현재 revision을 가리킨다. |
| 실행 Task의 `execution`, `completionToken`, `publishedOutputs` | 활성 회차 포인터·표시 단계, 유효한 완료 토큰, 후속 업무가 소비할 출력. 일반 activity의 출력은 `/activityResult`에 발행한다. |
| `governance.attempts[]` | 입력·선행 결과·역할 binding, 사전 진입 결정, 도구 receipt, 출력·판정·검증·승인을 회차별로 보관한다. Task 삭제와 분리하여 보존한다. |
| `governance.artifacts[]` | 증거의 실제 내용과 해시·크기·종류·생산자. 현재는 인라인 `data:` URI로 저장한다. |
| `governance.reworkRequests[]`, `auditEvents[]`, `archivedTasks[]` | 수정 요청, 변경·검증 이력, Reset·삭제·변경 전 실행 상태를 보관한다. `stateRevision`은 도메인 변경 번호다. |

승인은 instance·Task·회차와 계약·입력·출력·증거·지적 판정·의존 결과·도구 receipt·역할·진입 결정·필수 체크·검증 결과의 digest에 연결된다. 승인 자체는 자신의 대상 digest에 포함하지 않는다. 상세 구현은 [aiNativeEngine.js](../src/domain/aiNativeEngine.js)와 [structuredData.js](../src/domain/structuredData.js)를 참고한다.

### 호출 경계

다음 함수는 브라우저 도메인 API다. 서버 HTTP 실행 명령 endpoint가 아니다. 변경 함수는 새 인스턴스를 반환하므로 호출자는 그 결과를 저장해야 한다.

| 함수 | 용도 |
| --- | --- |
| `initializeGovernance(instance)` | 확장 실행의 원장과 revision을 초기화한다. |
| `getSuggestedInputs(instance, taskId, actor)` | 일반 입력 초안과 현재 선행 산출물 binding을 만든다. |
| `beginAttempt(instance, taskId, inputs, actor, { roleBindings, artifacts })` | 사전 진입 검사 후 새 회차를 시작한다. |
| `recordResult(instance, taskId, payload, actor)` | `output`, `artifacts`, `evidenceRefs`, `toolInvocations`, `dispositions`만 받는다. 승인·검증·완료 상태의 우회 입력을 거부한다. |
| `recordDispositions(instance, taskId, dispositions, actor)` | 배정된 인간 검토자의 지적 판정과 근거를 기록한다. |
| `validateAttempt(instance, taskId, actor)` | 현재 근거를 검증하고 승인 대상을 만든다. |
| `decideApproval(instance, taskId, decision, actor, reason)` | `approved` 또는 `changes_requested`를 대상 digest에 연결한다. |
| `evaluateCompletion(instance, taskId)` | `{ allowed, reasons, checks }`를 반환한다. UI 표시와 실제 완료 명령이 같은 판정을 사용한다. |
| `publishOutputs(instance, taskId, outputs, actor)` | 실행 계약이 없는 기준선 Task의 산출물도 후속 입력으로 발행한다. |
| 기존 `completeTask` / `resetTask` | 완료 시 조건 재검사·산출물 발행·후속 활성화, 또는 영향 범위를 고려한 기록 보존 재수행을 처리한다. |

## 7. 실증 범위와 다음 구현 단계

| 항목 | 현재 구현 |
| --- | --- |
| 일반 개발 템플릿의 검증 | 입력·출력 구조, 참조·증거, 역할·선행 결과·필수 검증·승인을 확인한다. 요구사항의 충분성, 설계 타당성, 코드·시험 품질의 **의미 판단을 자동으로 하지 않는다**. |
| AI·도구 | 실제 모델·분석기 연결이 없다. 카탈로그의 `allowedTools`는 빈 배열이고 AI step의 `toolId`도 `null`이다. 모의 출력과 외부에서 준비한 자료 등록으로 절차를 확인한다. |
| 실행 모드 | `demonstration`과 `simulation: true`만 수행·저장한다. `enforced` 실행은 클라이언트와 저장 API에서 차단한다. |
| 신원·승인 | GitLab OAuth와 기존 체크 기록은 별도로 존재한다. AI 패널의 이름 기반 모의 승인은 검증된 운영 승인이나 전자서명이 아니다. |
| 서버 저장 | `GET/PUT /api/state`로 전체 상태를 저장한다. 모드 제한과 기존 체크 스탬프는 처리하지만, 전체 상태 저장 자체가 도메인 명령·승인 권한의 서버 집행 경계는 아니다. |
| 동시성·위변조 방어 | **서버 CAS(compare-and-swap), HTTP 명령 멱등성, 서버 세션 기반 승인, 완료·증거·승인·후속 활성화의 원자적 명령 처리는 지원하지 않는다.** `stateRevision`은 서버 CAS 조건으로 사용되지 않는다. 브라우저 내 저장 직렬화만으로 여러 클라이언트의 덮어쓰기를 방지할 수 없다. |
| 증거 보관 | 인라인 내용·해시의 일관성을 확인한다. 서버가 강제하는 불변 객체 저장소나 감사 로그는 아니다. LocalStorage도 같은 실증 범위다. |

현재 실증은 지정 검토자 1인의 승인(`quorum: 1`)을 지원한다. 하나의 `toolId`는 하나의 step에 연결하며, 같은 step의 재시도 횟수는 `maxAttempts`로 제한한다. 여러 검토자의 정족수와 여러 step에서 동일 도구를 재사용하는 계약은 시작 전에 오류로 안내한다. 실패한 도구 호출과 보고서는 보존하고, 허용 횟수 안에서 성공한 최신 결과로 검증한다.

새 코드를 추가할 때는 다음 경계를 유지한다.

1. **도메인부터 변경한다.** 완료 가능 여부를 버튼 활성화에만 두지 않고 [workflowEngine.js](../src/domain/workflowEngine.js)의 `completeTask`와 확장 도메인 판정에서 다시 검사한다. 필수 체크·의존성·기록 보존을 유지한다.
2. **스키마와 검증기를 명시적으로 등록한다.** `structuredData.js`는 등록된 스키마와 지원하는 JSON Schema 키워드 범위만 처리한다. 일반적인 Draft 2020-12 전체 구현이나 임의 원격 스키마 실행기로 취급하지 않는다. 구조 외의 권한·참조·업무 조건은 도메인 검증기에 둔다.
3. **정의 복제와 이력 복제를 구분한다.** [workflowTransfer.js](../src/services/workflowTransfer.js)의 정의 복제 경로를 사용하여 새 ID와 내부 참조를 맞춘다. 새 Workflow에 과거 완료 토큰·입출력·검증·승인을 옮기지 않는다.
4. **운영 집행을 먼저 만든 뒤 실제 도구를 연결한다.** `enforced`를 지원하려면 서버에서 신원·역할을 확정하고, revision CAS·명령 idempotency·원자적 상태 전이·보호된 증거 저장을 구현해야 한다. 실제 runner는 허용 목록과 구조화된 요청·receipt를 사용하고, AI에게 임의 명령 문자열이나 최종 승인 권한을 부여하지 않는다.
5. **번들 목록을 갱신한다.** 새 모듈은 [build-classic-bundle.mjs](../scripts/build-classic-bundle.mjs)의 `modules`에 의존 모듈 뒤 순서로 추가한다. 현재 빌더가 처리하는 named import와 `export const/function/class` 형식을 확인하고, 일반 npm 번들러의 동작을 가정하지 않는다. 생성된 `app.bundle.js`는 직접 편집하지 않는다.

## 8. 구현 검증

저장소 루트에서 실행한다. Python 테스트에는 `requirements.txt`의 의존성이, JavaScript 테스트와 실증 스크립트에는 Node.js가 필요하다.

```sh
node scripts/build-classic-bundle.mjs
node --test tests/*.test.cjs
python -m unittest discover -s tests -p "test_*.py"
node examples/embedded-review/run-demo.cjs
```

테스트는 기존 ETVX 실행, 확장 완료 조건, 반려·재수행·변경 영향, 증거 무결성, 템플릿·참조 복제, 화면 렌더링·입력 이스케이프, 저장 경계와 번들 시작 등을 확인한다. 이 명령의 성공은 브라우저별 수동 사용성 검토나 실제 제품의 C/C++ 분석·단위시험 완료를 의미하지 않는다.

### 선택: 화면 이벤트 통합 검사

실행 앱과 위 기본 검증에는 npm 패키지 설치가 필요 없다. 화면 이벤트 통합 검사는 개발용 `jsdom`을 별도로 설치한다. [package-lock.json](../package-lock.json)에 고정된 `jsdom 31.0.1`의 Node.js 요구 범위는 `^22.22.2 || ^24.15.0 || >=26.0.0`이다.

```sh
npm ci
npm run build
npm run test:ui
```

[appIntegration.e2e.cjs](../tests/appIntegration.e2e.cjs)는 실제 생성 번들을 jsdom DOM에 올리고, 모의 API 응답으로 템플릿 선택 → WBS 편집 → 입력·결과 → 필수 체크·검증 → 별도 모의 역할 전환 → 승인·완료 → 후속 입력 연결을 확인한다. GitLab 로그인 표시가 유지되는지도 검사한다. 파일명의 `e2e`는 이 DOM 내 통합 흐름을 뜻하며, 실제 Flask 서버·브라우저 엔진·CSS 레이아웃을 함께 구동하는 검사는 아니다. 실제 브라우저의 시각·사용성 검토는 별도로 수행한다.
