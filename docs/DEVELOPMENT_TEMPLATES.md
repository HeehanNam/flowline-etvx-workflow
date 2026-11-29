# 개발 절차 템플릿

개발 업무를 ETVX, 선행 관계, 입출력, 사람·AI·도구 역할, 검증과 승인 기준으로 정의하는 **편집 가능한 시작점**이다. 회사의 승인된 개발 표준이나 계약상 수행 기준을 대체하지 않는다. 템플릿 선택 화면에서 새 Workflow를 생성할 때만 적용하며, 기존 Workflow나 실행 이력에 자동으로 추가하지 않는다.

## 제공 목록

| 템플릿 ID | 단계 | 업무 수 | 주요 구성 |
| --- | --- | ---: | --- |
| `requirements-development` | 요구사항 개발 | 5 | 범위 → 운용·제약 → 요구 명세 → 일관성 검토 → 기준선 승인 |
| `software-design` | SW 설계 | 6 | 입력 → 구조 → 인터페이스·상세 설계 병렬 → 통합 검토 → 승인 |
| `code-development` | 코드 개발 | 5 | 환경·범위 → 구현 → 빌드 → 자체검증 → 동료 검토 입력 |
| `peer-review` | 임베디드 C/C++ 동료 검토 | 5 | 기준선 → 사전검사·독립 검토 병렬 → 지적·수정 확인 → 승인 |
| `unit-testing` | 단위시험 | 6 | 범위 → 케이스·환경 병렬 → 실행 → 결함·재시험 → 승인 |
| `integration-testing` | 통합시험 | 6 | 전략 → 환경·케이스 병렬 → 단계 통합 → 회귀 → 승인 |
| `v-model-starter` | 전체 V모델 시작 세트 | 7 | 요구 → 설계 → 코드 → 동료 검토 → 단위 → 통합 → 검증 종합 |

전체 V모델 시작 세트는 소규모 변경의 대표 흐름이다. 조직의 프로세스에 맞게 단계별 상세 템플릿으로 세분화할 수 있다. 일정의 모든 병렬 활동, 하드웨어 절차, 인증·인수 활동을 자동으로 포함한다고 해석하지 않는다. 마지막 업무는 내부 형상 기준선 승인이다. 배포 또는 외부 장비 제어를 실행하지 않는다.

## 데이터와 복제

`src/data/developmentTemplates.js`는 다음 함수를 제공한다.

- `getDevelopmentTemplates()`: 깊게 동결된 템플릿 목록.
- `getDevelopmentTemplate(id)`: 해당 템플릿 또는 `null`.
- `DEVELOPMENT_TEMPLATE_CATEGORIES`: `all`, `requirements`, `design`, `coding`, `review`, `unit-test`, `integration`, `v-model`의 표시용 분류.

각 항목은 `{ id, category, name, description, version, focus, assumptions, workflow }` 구조다. 카탈로그의 정의를 application state에 직접 넣지 않는다. Workflow 생성 시 복사한 뒤 Workflow·Task·Subtask·Checklist·Step ID를 새로 발급하고 내부 참조를 재매핑한다.

다음 참조가 복제 후에도 같은 업무를 가리켜야 한다.

- `dependencies`의 Task ID.
- `executionContract.inputBindings[].fromTaskId`.
- `inputPointer`의 `/context/upstream/<taskId>` 안에 포함된 Task ID segment.
- `reworkPolicy.targetTaskId`.
- `steps[].stepId`, `steps[].dependsOn`, `steps[].subtaskId`.

스키마 URI, 역할 ID, 도구 ID는 Workflow 내부 ID와 구분한다. `templateSource = { templateId, templateVersion, category, name }`은 선택 출처로 유지한다. 복제본에는 실행 상태, 산출물, 승인, 검증·도구 수행 이력을 넣지 않는다.

## 업무별 초기 메타데이터

| 필드 | 내용 |
| --- | --- |
| `planning.wbsCode` | 단계 내 업무 식별 코드. 조직의 WBS로 수정 가능 |
| `planning.difficulty` | `simple`, `moderate`, `complex`; 화면 표시 단순·보통·복잡 |
| `planning.estimatedHours` | 사람 수행 기준의 참고 인시. 대기 시간·병렬 일정·AI 절감률이 반영된 소요 기간이 아님 |
| `planning.estimateBasis` | 작은 변경 1건 기준의 가정과 수정 필요성 |
| `workProducts.inputs` / `outputs` | 필요한 입력 및 산출물·증거 이름과 필수 여부 |
| `collaboration.human` / `ai` / `automation` | 사람이 판단할 일, AI가 도울 일, 도구를 연결하면 수행할 일 |
| `exceptions` | 입력 부족, 검증 실패·반려, AI·도구 미사용 시 보완·재수행·사람 이관 |

난이도는 사업별 확정 등급이 아니다. 자료 정리·기준선 확인은 주로 `simple`, 여러 자료나 진단의 확인은 `moderate`, 요구 해석·설계·결함·시험 판단은 `complex`로 시작한다. 참고 인시와 함께 프로젝트 규모·위험·담당자 경험에 맞게 편집한다. 전체 V모델의 인시는 대표 업무 기준이므로 상세 템플릿을 합한 값과 동일하다고 가정하지 않는다.

## 실행 계약과 기본 책임

모든 Task는 `contractVersion: 1.0.0`, `mode: assisted`와 공통 activity 스키마를 사용한다.

- 입력: `urn:flowline:schema:activity-input:1`.
- 출력: `urn:flowline:schema:activity-output:1`.
- 선행 업무가 없으면 `inputBindings: []`이고, 담당자가 목적·맥락·참조를 입력한다.
- 선행 업무는 `/activityResult` 산출물을 `/context/upstream/<taskId>`에 연결한다. 여러 선행 업무가 있으면 각각 연결한다.
- `traceability.wbsId`는 WBS를 가리킨다. 실제 요구사항 ID는 프로젝트에서 입력해야 하므로 카탈로그의 `requirementRefs`는 빈 배열이다.

| 역할 ID | 기본 책임 |
| --- | --- |
| `author` | 입력 준비, 업무 수행, 산출물 내용·증거 확인 |
| `reviewer` | 작성자와 다른 사람의 검토·수정 요청·최종 승인 |
| `aiReviewer` | T1 분석·제안 또는 T2 초안 작성. 최종 승인 권한 없음 |
| `runner` | 연결된 허용 도구에 한해 T3 실행·결과 기록. T4 기본 허용 없음 |

초기 카탈로그는 모델 endpoint나 도구 adapter를 선택하지 않는다. `allowedTools: []`, `network: none`, `requiredToolIds: []`이며 AI step의 `toolId`도 `null`이다. AI 단계는 사람이 결과를 입력·가져오거나 모의 결과로 절차를 확인하는 경로를 허용한다. `collaboration.automation`의 설명만으로 실제 실행 권한이 생기지 않는다.

초기 계약은 입력 형식, 선행 산출물, actor capability, 출력 형식, 도구 receipt, 증거, 작성자·검토자 분리, 실행 모드를 검증한다. 입력·출력 JSON 증거의 종류는 `activity_input`, `activity_output`이다. 업무 특유의 정적분석, 커버리지, 요구 추적 등의 결과는 산출물·필수 체크에 남기며, 실제 분석 도구를 연결할 때 프로젝트별 결정론적 검증기를 명시적으로 추가한다. 공통 형식 검증만으로 코드·시험의 품질을 자동 보증하지 않는다.

## 선택 화면 통합

`renderTemplateLibrary(ui)`는 `ui.templateDialogOpen`이 거짓이면 빈 문자열을 반환한다. 선택 화면은 단계 필터, 템플릿 카드, WBS·선행 관계·난이도·참고 인시 표, 업무별 입출력과 역할 미리보기로 구성한다.

상태는 `templateDialogOpen`, `templateCategory`, `selectedTemplateId`를 사용한다.

| 액션 | 데이터 |
| --- | --- |
| `open-template-library` | 상위 화면의 진입 버튼 |
| `close-template-library` | 닫기·취소 |
| `filter-development-templates` | `data-template-category` |
| `select-development-template` | `data-template-id` |
| `apply-development-template` | `data-template-id`; 이 시점에 새 Workflow 복제 |

선택·미리보기만으로 저장 상태를 변경하지 않는다. 적용 후에는 새 Workflow를 선택하고, 템플릿 출처를 보존한다. 모달 열기·닫기의 포커스 및 Escape 처리는 상위 화면에서 통합한다.

### 스타일 연결

기존 `modal-backdrop`, `eyebrow`, `primary`, `secondary`, `icon-button`을 재사용한다. 주요 추가 클래스는 `template-library-modal`, `template-library-header`, `template-library-filters`, `template-filter`, `template-library-content`, `template-library-cards`, `template-library-card`, `template-library-preview`, `template-library-footer`다. 선택 상태는 카드의 `selected`, 필터의 `active`로 표시한다.

미리보기는 `template-preview-facts`, `template-table-scroll`, `template-wbs-table`, `difficulty-badge`, `template-task-detail`, `template-role-table`을 사용한다. 모달은 화면 높이 안에서 카드·미리보기를 스크롤하고, 좁은 화면에서는 한 열로 배치한다. 표는 필요한 경우 가로 스크롤을 제공한다.

## 검증

`node --test tests/developmentTemplates.test.cjs`는 카탈로그 불변성, 필수 단계 범위, DAG·참조 유효성, 입력 바인딩, 사람 승인·기본 권한, 병렬 준비 후 합류 및 선택 화면 표시를 확인한다. 실제 도구·모델 호출이나 제품 개발 시험을 실행하는 검증은 아니다.
