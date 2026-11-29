// Read-only starting points. Creating a Workflow must clone the definition and
// remap its internal IDs; catalog objects never become mutable application state.
const CATALOG_VERSION = 1;
const CATALOG_DATE = "2026-11-29T00:00:00.000Z";
const ESTIMATE_BASIS = "작은 변경 단위 1건을 사람이 수행하는 경우의 초기 참고치입니다. 대기·승인 지연은 제외했으며, 대상 규모·위험·담당자 경험에 맞게 수정하세요. AI 절감률을 가정하지 않습니다.";

export const DEVELOPMENT_TEMPLATE_CATEGORIES = Object.freeze([
  Object.freeze({ id: "all", label: "전체" }),
  Object.freeze({ id: "requirements", label: "요구사항" }),
  Object.freeze({ id: "design", label: "SW 설계" }),
  Object.freeze({ id: "coding", label: "코드 개발" }),
  Object.freeze({ id: "review", label: "동료 검토" }),
  Object.freeze({ id: "unit-test", label: "단위시험" }),
  Object.freeze({ id: "integration", label: "통합시험" }),
  Object.freeze({ id: "v-model", label: "전체 V모델" })
]);

const exceptions = [
  { condition: "입력 자료·버전·검토 범위가 불명확함", action: "실행을 보류하고 작성자가 기준선을 보완합니다.", escalateTo: "author" },
  { condition: "검증 실패 또는 검토자가 수정 요청", action: "지적과 증거를 남기고 영향받는 업무를 재수행합니다. 이전 검토 기록은 보존합니다.", escalateTo: "reviewer" },
  { condition: "도구 또는 AI를 사용할 수 없거나 결과가 불충분함", action: "미수행으로 기록하고 사람이 수행합니다. 필요한 검증·승인은 생략하지 않습니다.", escalateTo: "reviewer" }
];

function roleDefinitions(tier) {
  return [
    { roleId: "author", kind: "human", autonomyTier: null, capabilities: ["prepare_inputs", "produce_deliverables", "check_evidence", "answer_findings"] },
    { roleId: "reviewer", kind: "human", autonomyTier: null, capabilities: ["review_deliverables", "approve_review", "request_rework"] },
    { roleId: "aiReviewer", kind: "ai", autonomyTier: tier, capabilities: tier === "T1" ? ["read_bound_inputs", "analyze", "suggest"] : ["read_bound_inputs", "analyze", "draft_report"] },
    { roleId: "runner", kind: "service", autonomyTier: "T3", capabilities: ["invoke_allowlisted_tools", "record_receipts", "write_evidence"] }
  ];
}

function activityContract(task, details) {
  const gate = (id, stage, validator, params = {}) => ({ gateId: id, stage, validator: "activity." + validator, validatorVersion: "1.0.0", required: true, params });
  return {
    contractVersion: "1.0.0", purpose: details.purpose, mode: "assisted",
    inputSchemaRef: "urn:flowline:schema:activity-input:1",
    outputSchemaRef: "urn:flowline:schema:activity-output:1",
    inputBindings: task.dependencies.map(id => ({ inputPointer: "/context/upstream/" + id, fromTaskId: id, fromPointer: "/activityResult" })),
    roles: roleDefinitions(details.tier || "T2"),
    steps: [
      { stepId: task.id + "-step-input", title: "입력 기준선 확인", kind: "human", roleId: "author", dependsOn: [], toolId: null, subtaskId: task.subtasks[0].id },
      { stepId: task.id + "-step-draft", title: details.ai, kind: "ai", roleId: "aiReviewer", dependsOn: [task.id + "-step-input"], toolId: null, subtaskId: task.subtasks[1].id },
      { stepId: task.id + "-step-verify", title: "사람의 내용 확인 및 증거 정리", kind: "human", roleId: "author", dependsOn: [task.id + "-step-draft"], toolId: null, subtaskId: task.subtasks[2].id },
      { stepId: task.id + "-step-approve", title: "작성자와 다른 검토자의 승인", kind: "human", roleId: "reviewer", dependsOn: [task.id + "-step-verify"], toolId: null, subtaskId: task.subtasks[3].id }
    ],
    // A capability is not permission to execute. No adapter or external endpoint
    // is selected by a template. AI drafts may be entered/imported by a person.
    toolPolicy: { allowedTools: [], network: "none", writeScope: "evidence_only", credentialsLocation: "runner_secret_store" },
    gates: [
      gate("G-INPUT", "entry", "input_schema"),
      gate("G-BASELINE", "entry", "baseline_binding"),
      gate("G-ACTORS", "entry", "actor_capabilities"),
      gate("G-OUTPUT", "validation", "output_schema"),
      gate("G-TOOLS", "validation", "tool_receipts", { requiredToolIds: [] }),
      gate("G-EVIDENCE", "exit", "evidence_integrity"),
      gate("G-SEPARATION", "exit", "author_reviewer_separation"),
      gate("G-ASSURANCE", "exit", "execution_assurance", { allowSimulationOnlyInMode: "demonstration" })
    ],
    approvalPolicy: { requiredRoleId: "reviewer", quorum: 1, distinctFromRoles: ["author"], humanOnly: true, subjectVersion: 1, allowBlockingDeviation: false },
    reworkPolicy: { targetTaskId: task.id, resetScope: "downstream", maxAttempts: 3, onExhausted: "human_escalation" },
    evidencePolicy: { requiredKinds: ["activity_input", "activity_output"], immutable: true, contentHash: "sha256", jsonCanonicalization: "RFC8785" },
    traceability: { wbsId: details.wbs, requirementRefs: [] }
  };
}

function makeTask(templateId, spec, index) {
  const id = "catalog-" + templateId + "-" + spec.key;
  const task = {
    id, title: spec.title, assignee: spec.owner,
    priority: spec.difficulty === "complex" ? "high" : "medium",
    dependencies: (spec.after || []).map(key => "catalog-" + templateId + "-" + key),
    entry: spec.entry, instructions: spec.instructions, exit: spec.exit,
    plannedStart: "", plannedEnd: "", memo: "",
    position: { x: 80 + index * 320, y: 90 },
    subtasks: [
      { id: id + "-sub-input", title: spec.inputStep || "입력 자료·적용 범위·버전을 확인한다", required: true },
      { id: id + "-sub-draft", title: spec.workStep || spec.title + "의 작업 결과를 작성한다", required: true },
      { id: id + "-sub-verify", title: spec.verifyStep || "산출물 내용과 근거를 확인하고 지적을 처리한다", required: true },
      { id: id + "-sub-approve", title: "작성자와 다른 검토자가 산출물과 남은 제약을 확인한다", required: true }
    ],
    checklist: spec.checks.map((text, i) => ({ id: id + "-check-" + (i + 1), text, required: true })),
    planning: { wbsCode: spec.wbs, difficulty: spec.difficulty, estimatedHours: spec.hours, estimateBasis: ESTIMATE_BASIS },
    workProducts: { inputs: spec.inputs.map(name => ({ name, required: true })), outputs: spec.outputs.map(name => ({ name, required: true })) },
    collaboration: { human: spec.human, ai: spec.ai, automation: spec.automation || "허용 도구를 연결한 뒤 형식·식별자·참조의 일관성을 검사합니다. 연결 전에는 사람이 확인합니다." },
    exceptions: [...exceptions.map(item => ({ ...item })), ...(spec.exceptions || [])]
  };
  task.executionContract = activityContract(task, spec);
  return task;
}

function makeTemplate(spec) {
  const workflow = {
    schemaVersion: 2, id: "catalog-" + spec.id, name: spec.name,
    description: spec.description, owner: "프로젝트에서 지정", version: 1,
    createdAt: CATALOG_DATE, updatedAt: CATALOG_DATE,
    templateSource: { templateId: spec.id, templateVersion: CATALOG_VERSION, category: spec.category, name: spec.name },
    tasks: spec.tasks.map((task, index) => makeTask(spec.id, task, index))
  };
  const levels = new Map();
  const rows = new Map();
  workflow.tasks.forEach(task => {
    const level = task.dependencies.length ? Math.max(...task.dependencies.map(id => levels.get(id))) + 1 : 0;
    const row = rows.get(level) || 0;
    levels.set(task.id, level);
    rows.set(level, row + 1);
    task.position = { x: 80 + level * 320, y: 90 + row * 220 };
  });
  return {
    id: spec.id, category: spec.category, name: spec.name, description: spec.description,
    version: CATALOG_VERSION, focus: spec.focus,
    assumptions: ["조직의 승인된 개발 절차·적용 규칙·책임자에 맞게 조정하는 시작 템플릿입니다.", ESTIMATE_BASIS, "사람이 내용과 최종 승인을 담당합니다. AI는 T1·T2, 도구는 허용 범위의 T3로 시작하며 T4 자동 운영을 허용하지 않습니다."],
    workflow
  };
}

const definitions = [
  {
    id: "requirements-development", category: "requirements", name: "요구사항 개발", focus: "요구를 검증 가능한 기준선으로 정리",
    description: "범위·이해관계자부터 요구사항 분해, 추적성 검토, 기준선 승인까지 연결합니다.",
    tasks: [
      { key: "scope", wbs: "REQ.1", title: "개발 범위와 이해관계자 확인", owner: "요구사항 담당자", difficulty: "simple", hours: 2, tier: "T1", purpose: "이번 변경에서 충족할 목적과 책임 범위를 합의합니다.", entry: "사업·시스템 요구와 변경 요청을 열람할 수 있음", instructions: "대상 기능, 운용 환경, 이해관계자, 포함·제외 범위 및 미확정 사항을 기록합니다. 불명확한 요청은 질문으로 남깁니다.", exit: "포함·제외 범위와 확인 책임자가 검토되어 승인됨", inputs: ["상위 요구사항", "변경 요청"], outputs: ["요구사항 범위 기록", "이해관계자·미확정사항 목록"], human: "범위와 이해관계자 판단, 미확정사항 담당 지정", ai: "상위 자료에서 범위·용어·확인 질문 후보 정리", checks: ["포함·제외 범위가 구분되어 있다", "상위 자료의 버전과 미확정사항 책임자가 기록되어 있다"] },
      { key: "elicit", after: ["scope"], wbs: "REQ.2", title: "운용 시나리오와 제약 수집", owner: "요구사항 담당자", difficulty: "moderate", hours: 6, tier: "T1", purpose: "정상·비정상 운용과 인터페이스·성능 제약을 수집합니다.", entry: "개발 범위가 승인되고 운용 자료를 확보함", instructions: "운용 시나리오, 외부 인터페이스, 성능·자원·안전 제약 및 실패 대응 요구를 수집합니다. 확인되지 않은 추정을 사실과 구분합니다.", exit: "수집 요구의 출처·불확실성과 확인 결과가 기록됨", inputs: ["요구사항 범위 기록", "운용개념·인터페이스 자료"], outputs: ["운용 시나리오 목록", "제약·질의응답 기록"], human: "운용 담당자와 요구 확인, 모순 해결", ai: "정상·예외 시나리오와 누락 가능성 후보 제안", checks: ["정상 및 실패·복구 시나리오가 포함되어 있다", "성능·자원·인터페이스 제약의 근거를 식별했다"] },
      { key: "specify", after: ["elicit"], wbs: "REQ.3", title: "검증 가능한 SW 요구사항 작성", owner: "SW 요구사항 담당자", difficulty: "complex", hours: 8, purpose: "단일 의미와 검증 기준을 가진 식별 가능한 SW 요구사항을 작성합니다.", entry: "수집 요구와 제약에 대한 확인 자료가 있음", instructions: "요구사항을 분해하고 ID, 조건, 동작, 한계값, 검증 방법 및 상위 요구 연결을 작성합니다. 모호한 표현과 미정 값을 표시하고 해결합니다.", exit: "각 요구사항에 식별자·상위 연결·검증 방법이 있으며 작성자가 내용을 확인함", inputs: ["운용 시나리오 목록", "제약·질의응답 기록"], outputs: ["SW 요구사항 명세 초안", "요구사항 추적표"], human: "요구의 타당성, 수치·조건·검증 가능성 결정", ai: "요구사항 문장과 추적표 초안 작성", checks: ["요구사항별 ID와 상위 요구 연결이 있다", "검증 방법과 판정 가능한 기준을 지정했다", "미정 값과 모호한 표현의 처리 결과가 있다"] },
      { key: "review", after: ["specify"], wbs: "REQ.4", title: "일관성·완전성·추적성 검토", owner: "요구사항 검토자", difficulty: "complex", hours: 4, purpose: "누락·충돌·중복과 검증 불가능한 요구를 확인합니다.", entry: "요구사항 명세 초안과 추적표가 고정됨", instructions: "상위 요구의 미할당, 용어·단위·조건의 충돌, 중복, 인터페이스 누락을 확인합니다. 지적별 조치 또는 보류 승인 근거를 남깁니다.", exit: "필수 지적이 처리되고 잔여 사항이 명시적으로 판정됨", inputs: ["SW 요구사항 명세 초안", "요구사항 추적표"], outputs: ["요구사항 검토 기록", "조치 확인 기록"], human: "실제 결함 판정, 영향 검토, 조치 수용 결정", ai: "명세 간 충돌·누락 후보와 근거 위치 제안", checks: ["모든 상위 요구의 할당 또는 제외 근거를 확인했다", "지적 후보에 사람의 판정과 조치 근거가 있다"] },
      { key: "baseline", after: ["review"], wbs: "REQ.5", title: "요구사항 기준선 승인", owner: "요구사항 책임자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "설계에서 사용할 정확한 요구사항 버전을 확정합니다.", entry: "요구사항 검토와 필수 조치가 완료됨", instructions: "승인 대상 버전과 추적표를 고정하고 변경 관리 책임·영향 확인 절차를 기록합니다. 검토 이후 변경된 항목은 재검토합니다.", exit: "검토된 요구사항 버전과 승인 증거가 기준선으로 발행됨", inputs: ["검토 완료 요구사항 명세", "요구사항 검토 기록"], outputs: ["승인된 요구사항 기준선", "기준선 승인 기록"], human: "최종 내용·변경 책임·적용 버전 승인", ai: "승인 대상과 잔여 제약 요약", checks: ["승인 대상과 검토 대상 버전이 동일하다", "기준선과 승인 증거를 설계 단계에 연결했다"] }
    ]
  },
  {
    id: "software-design", category: "design", name: "SW 설계", focus: "구조·인터페이스·상세 동작을 연결",
    description: "요구사항 할당 이후 인터페이스와 상세 설계를 병렬로 진행하고 일관성을 검토합니다.",
    tasks: [
      { key: "inputs", wbs: "DES.1", title: "설계 입력과 적용 제약 확인", owner: "SW 설계자", difficulty: "simple", hours: 2, tier: "T1", purpose: "설계 기준선과 타깃 환경을 고정합니다.", entry: "승인된 요구사항과 플랫폼 자료가 있음", instructions: "적용 요구사항 버전, CPU·OS·언어·자원 제약과 기존 구조의 재사용 범위를 확인합니다.", exit: "설계 입력과 적용 범위가 확정됨", inputs: ["요구사항 기준선", "플랫폼·기존 설계 자료"], outputs: ["설계 입력 목록", "설계 제약 기록"], human: "타깃·재사용 범위와 제약 확인", ai: "입력 문서의 제약과 확인사항 추출", checks: ["타깃·언어·운영 환경 버전을 기록했다", "적용 요구사항과 제외 범위가 명확하다"] },
      { key: "architecture", after: ["inputs"], wbs: "DES.2", title: "SW 구조와 요구사항 할당", owner: "SW 아키텍트", difficulty: "complex", hours: 8, purpose: "구성요소의 책임·경계와 요구사항 할당을 결정합니다.", entry: "설계 입력 및 제약 검토 완료", instructions: "모듈·Task·계층의 책임, 의존 관계, 데이터 흐름과 오류 격리 경계를 설계합니다. 대안을 비교하고 선택 근거를 남깁니다.", exit: "구성요소 구조 및 요구사항 할당이 검토됨", inputs: ["설계 입력 목록", "설계 제약 기록"], outputs: ["SW 구조 설계", "요구사항·구성요소 할당표"], human: "구조 선택, 타이밍·자원·분리 책임 판단", ai: "구조 대안과 할당 누락 후보 정리", checks: ["모든 적용 요구사항의 책임 요소가 있다", "모듈·Task 경계와 오류 전파 경로를 검토했다"] },
      { key: "interfaces", after: ["architecture"], wbs: "DES.3", title: "인터페이스와 데이터 계약 설계", owner: "인터페이스 설계자", difficulty: "complex", hours: 6, purpose: "구성요소 간 데이터·호출·시간 조건을 명확히 합니다.", entry: "구조 및 요구사항 할당 검토 완료", instructions: "입출력 타입·범위·단위, 호출 순서, 시간 제한, 소유권과 오류 반환을 설계합니다. 외부 인터페이스 기준과 일치하는지 확인합니다.", exit: "내·외부 인터페이스 계약과 미해결 사항 처리 결과가 있음", inputs: ["SW 구조 설계", "외부 인터페이스 기준"], outputs: ["인터페이스 명세", "데이터·소유권 정의"], human: "범위·단위·소유권·시간 제약 결정", ai: "인터페이스 표와 불일치 후보 작성", checks: ["타입·범위·단위·오류 반환을 정의했다", "공유 데이터의 소유권과 동기화 조건을 검토했다"] },
      { key: "detail", after: ["architecture"], wbs: "DES.4", title: "상태·알고리즘·예외 상세 설계", owner: "모듈 설계자", difficulty: "complex", hours: 8, purpose: "구현 가능한 상태 전이와 처리 절차를 정의합니다.", entry: "구조 및 요구사항 할당 검토 완료", instructions: "정상·경계·실패·복구 경로, 알고리즘, 초기화·종료 및 동시 실행 조건을 정의합니다. 인터페이스 설계의 미확정 사항을 표시합니다.", exit: "상태·처리 절차와 예외 경로를 요구사항에 연결함", inputs: ["SW 구조 설계", "요구사항·구성요소 할당표"], outputs: ["SW 상세 설계", "상태·예외 처리 정의"], human: "알고리즘·동시성·복구의 타당성 판단", ai: "상태·예외 흐름 초안 및 누락 경로 제안", checks: ["초기·종료·실패·복구 상태를 검토했다", "설계의 가정과 미확정 인터페이스를 표시했다"] },
      { key: "consistency", after: ["interfaces", "detail"], wbs: "DES.5", title: "설계 통합 검토와 시험성 확인", owner: "설계 검토자", difficulty: "complex", hours: 4, purpose: "병렬로 작성된 설계를 일치시키고 검증 가능성을 확인합니다.", entry: "인터페이스 및 상세 설계 초안 완료", instructions: "인터페이스·상태·데이터·요구사항의 일관성을 검토하고 시험 관측점과 주입 지점을 확인합니다. 지적별 조치 증거를 남깁니다.", exit: "필수 설계 지적 처리 및 시험 방법 확인 완료", inputs: ["인터페이스 명세", "SW 상세 설계"], outputs: ["설계 검토 기록", "설계·시험 추적표"], human: "설계의 실현 가능성·검증 가능성 승인 판단", ai: "설계 간 불일치와 시험 누락 후보 제안", checks: ["인터페이스와 상세 설계의 상호 모순을 처리했다", "설계별 검증 방법과 관측점을 확인했다"] },
      { key: "baseline", after: ["consistency"], wbs: "DES.6", title: "설계 기준선 승인", owner: "SW 설계 책임자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "코드 개발에서 사용할 승인 설계를 확정합니다.", entry: "필수 검토 지적과 설계 간 미확정 사항이 해결됨", instructions: "구조·인터페이스·상세 설계와 추적표 버전을 묶어 승인하고 변경 영향 검토 대상을 지정합니다.", exit: "일치하는 설계 기준선과 승인 기록 발행", inputs: ["설계 검토 기록", "검토 완료 설계 묶음"], outputs: ["승인 설계 기준선", "설계 승인 기록"], human: "적용 버전과 잔여 제약 승인", ai: "설계 변경점과 승인 범위 요약", checks: ["설계 묶음의 버전과 추적표가 일치한다", "코드 개발에 적용할 기준선을 확인했다"] }
    ]
  },
  {
    id: "code-development", category: "coding", name: "코드 개발", focus: "구현·빌드·자체검증 증거 확보",
    description: "승인 설계를 코드로 구현하고 빌드·자체검증을 거쳐 동료 검토 입력을 준비합니다.",
    tasks: [
      { key: "baseline", wbs: "CODE.1", title: "구현 범위와 빌드 환경 고정", owner: "코드 작성자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "수정 대상과 재현 가능한 빌드 기준을 정합니다.", entry: "설계 기준선과 변경 요청을 확보함", instructions: "대상 모듈·언어·compiler·옵션·헤더·라이브러리 버전과 코딩 규칙 적용판을 고정합니다. 변경 영향 범위를 기록합니다.", exit: "구현·빌드 입력과 영향 범위가 검토됨", inputs: ["설계 기준선", "변경 요청·기존 코드"], outputs: ["구현 범위 기록", "빌드·규칙 설정 기준"], human: "변경 범위·타깃·규칙 적용 판단", ai: "설계 대비 수정 후보와 확인사항 정리", checks: ["컴파일러·옵션·설정·라이브러리 버전을 기록했다", "적용 코딩 규칙과 변경 영향 범위를 확인했다"] },
      { key: "implement", after: ["baseline"], wbs: "CODE.2", title: "설계에 따른 코드 구현", owner: "코드 작성자", difficulty: "complex", hours: 12, purpose: "정상·예외 경로를 설계에 맞게 구현합니다.", entry: "구현 범위와 빌드 기준 검토 완료", instructions: "함수·자료구조·상태 전이와 오류 처리를 구현하고 요구·설계 연결을 유지합니다. AI 초안을 사용하면 작성자가 근거와 동작을 확인합니다.", exit: "구현 결과와 요구·설계 연결, 자체 확인 내용이 준비됨", inputs: ["구현 범위 기록", "승인 설계·인터페이스 명세"], outputs: ["코드 변경안", "구현·설계 대응 기록"], human: "코드 작성·수정, AI 초안 수용 여부 결정", ai: "함수·주석·자체검토 항목 초안 제안", checks: ["정상·경계·실패 처리 경로를 구현했다", "AI 제안 코드의 근거와 동작을 사람이 확인했다"] },
      { key: "build", after: ["implement"], wbs: "CODE.3", title: "타깃 빌드와 진단 확인", owner: "코드 작성자", difficulty: "moderate", hours: 3, purpose: "고정된 환경에서 빌드 가능성과 진단 처리 상태를 확인합니다.", entry: "빌드할 코드 변경안과 설정이 고정됨", instructions: "지정된 빌드 절차를 수행하고 오류·경고·링크 결과를 기록합니다. 빌드 실패나 미수행을 성공으로 표시하지 않습니다.", exit: "빌드 결과와 각 진단의 처리 근거가 검토됨", inputs: ["코드 변경안", "빌드·규칙 설정 기준"], outputs: ["빌드 로그", "빌드 진단 처리 기록"], human: "빌드 수행 및 진단 조치 확인", ai: "진단의 원인 후보와 관련 코드 위치 요약", automation: "지정 빌드와 로그 수집을 허용된 실행기에서 수행합니다. 임의 명령·타깃 변경은 허용하지 않습니다.", checks: ["실제 수행한 빌드 구성과 결과를 기록했다", "오류·경고의 조치 또는 판단 근거가 있다"] },
      { key: "self-check", after: ["build"], wbs: "CODE.4", title: "자체검토와 분석 지적 처리", owner: "코드 작성자", difficulty: "complex", hours: 4, purpose: "동료 검토 전에 기본 결함과 규칙 지적을 정리합니다.", entry: "타깃 빌드 결과를 확보함", instructions: "경계값·메모리·자원 해제·공유 데이터·규칙 위반을 자체 확인하고 사용한 분석기의 범위와 버전을 기록합니다. 수정 후 필요한 검사를 재수행합니다.", exit: "지적별 조치·미확인 범위 및 재검사 증거가 있음", inputs: ["코드 변경안", "빌드 로그·규칙 기준"], outputs: ["자체검토 기록", "분석 결과·조치 기록"], human: "결함 판정·조치 및 재검사", ai: "결함·규칙 위반 후보와 근거 제시", automation: "승인된 정적분석 profile의 결과와 미분석 범위를 기록합니다.", checks: ["모든 도구 지적에 처리 또는 미해결 상태가 있다", "변경 후 필요한 검사를 재수행하고 범위를 남겼다"] },
      { key: "package", after: ["self-check"], wbs: "CODE.5", title: "동료 검토 입력 묶음 발행", owner: "코드 작성자", difficulty: "simple", hours: 2, tier: "T1", purpose: "검토자가 동일한 대상을 확인하도록 코드를 기준선으로 묶습니다.", entry: "구현·빌드·자체검토 자료가 준비됨", instructions: "코드 revision, 변경 차이, 요구·설계, 빌드 설정과 분석 결과를 묶고 미해결 항목을 명시합니다. 검토 중 변경은 새 기준선으로 처리합니다.", exit: "버전이 고정된 동료 검토 입력과 미해결 목록이 발행됨", inputs: ["검토 대상 코드", "자체검토·분석·빌드 기록"], outputs: ["동료 검토 입력 기준선", "검토 요청·미해결사항 기록"], human: "검토 대상 확정 및 결과 제공", ai: "변경 요약과 검토 안내 초안", checks: ["코드·설계·설정·결과의 버전이 일치한다", "미해결 항목과 검토 제외 범위를 숨기지 않았다"] }
    ]
  },
  {
    id: "peer-review", category: "review", name: "임베디드 C/C++ 동료 검토", focus: "사전검토·사람 판정·재검토·승인",
    description: "정적분석과 독립 검토를 연결하고 지적 판정·수정 확인·최종 승인을 분리합니다.",
    tasks: [
      { key: "scope", wbs: "REV.1", title: "검토 기준선과 책임 지정", owner: "검토 주관자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "검토 대상·범위·역할·판정 기준을 고정합니다.", entry: "코드·요구·설계·빌드 입력 묶음을 확보함", instructions: "파일·함수·변경 범위, compiler 설정, 규칙 적용판과 제외 범위를 확인합니다. 작성자와 다른 동료를 지정합니다.", exit: "동일 기준선과 검토 범위·책임·완료 기준이 승인됨", inputs: ["동료 검토 입력 기준선", "프로젝트 검토 규칙"], outputs: ["검토 계획·범위", "검토 기준선 manifest"], human: "검토 범위·독립성·규칙 결정", ai: "필수 입력과 검토 관점 누락 후보 정리", checks: ["코드·요구·설계·타깃 설정의 버전을 고정했다", "작성자와 검토자가 구분되고 제외 범위가 명확하다"] },
      { key: "checks", after: ["scope"], wbs: "REV.2", title: "정적분석·경계값 사전검사", owner: "검토 수행자", difficulty: "moderate", hours: 3, purpose: "반복 가능한 검사 증거와 분석 한계를 확보합니다.", entry: "검토 기준선과 필수 검사 범위가 확정됨", instructions: "허용된 profile로 분석하고 요청·처리·미처리 파일을 비교합니다. 0·최대·초과 등 지정 경계값을 확인하고 실패·미실행을 분리합니다.", exit: "필수 검사 결과와 누락·제한이 명시됨", inputs: ["검토 기준선 manifest", "빌드·분석 설정"], outputs: ["정적분석 결과", "검토용 경계값 확인 기록"], human: "검사 수행·대상 일치·누락 판단", ai: "도구 결과의 핵심 지적과 제한 요약", automation: "허용 정적분석과 지정 경계값 검사만 수행하고 원본 로그를 보존합니다.", checks: ["요청 범위와 실제 분석 범위를 비교했다", "필수 경계값의 누락·실패·미실행을 구분했다"] },
      { key: "inspect", after: ["scope"], wbs: "REV.3", title: "요구·설계 대비 독립 코드 검토", owner: "동료 검토자", difficulty: "complex", hours: 4, purpose: "도구만으로 판정하기 어려운 의미·동시성·오류 처리를 검토합니다.", entry: "검토 기준선과 요구·설계 근거가 있음", instructions: "파일·함수별로 요구 일치, 메모리·수명, 초기화, 상태·동시성·실패 처리를 검토합니다. AI 후보의 위치·근거·불확실성을 사람이 확인합니다.", exit: "검토 범위와 근거 있는 지적 후보가 기록됨", inputs: ["검토 기준선 manifest", "요구·설계·소유권 자료"], outputs: ["독립 검토 기록", "지적 후보 목록"], human: "독립 검토와 실제 결함 판단", ai: "코드·요구·설계 불일치 및 결함 후보 제안", checks: ["검토한 파일·함수와 미검토 범위를 기록했다", "지적 후보에 대상 위치와 근거를 연결했다"] },
      { key: "resolve", after: ["checks", "inspect"], wbs: "REV.4", title: "지적 판정과 수정 확인", owner: "동료 검토자", difficulty: "complex", hours: 4, purpose: "모든 원본 지적의 처리 결과를 확인합니다.", entry: "사전검사와 독립 검토 지적이 준비됨", instructions: "도구·AI·사람 지적을 연결하고 결함·오탐·보류·예외를 판정합니다. 수정이 필요하면 기준선 재발행과 재검사를 요청하고 조치 근거를 확인합니다.", exit: "필수 지적이 해소되고 남은 항목의 책임·승인 근거가 있음", inputs: ["정적분석·경계값 결과", "지적 후보 목록"], outputs: ["지적 판정·조치 목록", "수정 확인·재검사 증거"], human: "결함·오탐 판정, 수정 수용 및 예외 승인 판단", ai: "중복 지적 연결과 수정 영향 후보 정리", checks: ["도구·AI·사람 원본 지적에 누락 없는 판정이 있다", "수정된 기준선의 재검사와 조치 근거를 확인했다"] },
      { key: "approve", after: ["resolve"], wbs: "REV.5", title: "동료 검토 완료 승인", owner: "검토 책임자", difficulty: "moderate", hours: 1, tier: "T1", purpose: "정확한 코드 기준선에 대해 검토 완료를 승인합니다.", entry: "필수 검토와 지적 조치 확인 완료", instructions: "승인 대상 코드·결과·증거의 버전을 확인하고 검토 범위와 남은 제약을 승인합니다. 승인 후 변경은 기존 승인을 자동 승계하지 않습니다.", exit: "유효한 사람 승인과 검토 증거가 연결되어 후속 시험에 제공됨", inputs: ["지적 판정·조치 목록", "검토 결과·증거 묶음"], outputs: ["동료 검토 완료 기록", "승인된 코드 기준선"], human: "독립성 확인과 검토 결과 최종 승인", ai: "검토 범위·지적 처리·잔여 제약 요약", checks: ["승인 대상 코드와 검토·재검사 대상이 같다", "검토 완료가 정식 시험 완료와 혼동되지 않게 기록했다"] }
    ]
  },
  {
    id: "unit-testing", category: "unit-test", name: "단위시험", focus: "기대 결과·실행·재시험·추적성",
    description: "단위 요구와 설계에서 시험을 도출하고 환경 준비, 실행 및 결함 재시험을 관리합니다.",
    tasks: [
      { key: "scope", wbs: "UT.1", title: "단위시험 범위와 기준 확인", owner: "단위시험 담당자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "시험할 단위와 적용 판정 기준을 확정합니다.", entry: "동료 검토를 통과한 코드·요구·설계 기준선이 있음", instructions: "단위 경계, 대상 요구·설계, 제외 범위, 목표 커버리지와 완료 규칙을 프로젝트 기준에 따라 정합니다.", exit: "단위시험 범위와 판정 기준이 검토됨", inputs: ["승인 코드 기준선", "단위 요구·설계·시험 기준"], outputs: ["단위시험 범위·전략", "단위 요구 추적 목록"], human: "단위 경계·검증 수준·완료 기준 결정", ai: "요구별 시험 관점과 누락 후보 정리", checks: ["시험 대상과 제외 범위를 식별했다", "커버리지·통과 기준은 프로젝트 규정과 일치한다"] },
      { key: "cases", after: ["scope"], wbs: "UT.2", title: "시험 케이스와 기대 결과 설계", owner: "시험 설계자", difficulty: "complex", hours: 4, purpose: "요구사항에 근거한 정상·경계·오류 케이스를 설계합니다.", entry: "단위시험 범위와 판정 기준 검토 완료", instructions: "입력·사전조건·실행 절차·기대 결과를 작성합니다. 기대 결과는 구현 동작의 복사로 정하지 않고 요구·설계 근거로 확인합니다.", exit: "케이스별 기대 결과와 요구 추적이 검토됨", inputs: ["단위시험 범위·전략", "단위 요구 추적 목록"], outputs: ["단위시험 케이스·절차", "기대 결과 근거"], human: "기대 결과와 결함 검출력 검토", ai: "정상·경계·오류 케이스 초안 제안", checks: ["기대 결과의 근거를 요구·설계에 연결했다", "정상·경계·오류 경로와 미적용 사유가 있다"] },
      { key: "environment", after: ["scope"], wbs: "UT.3", title: "시험 환경과 하네스 준비", owner: "시험 환경 담당자", difficulty: "complex", hours: 4, purpose: "시험을 재현할 환경·대체요소·계측을 준비합니다.", entry: "단위시험 대상과 환경 요구가 확인됨", instructions: "타깃 또는 호스트의 차이, stub·mock·driver, 계측과 데이터 초기화 방법을 기록합니다. 환경 자체의 확인 결과를 남깁니다.", exit: "환경·하네스 버전과 적용 한계가 확인됨", inputs: ["단위시험 범위·전략", "빌드·플랫폼 설정"], outputs: ["단위시험 환경·하네스", "환경 확인 기록"], human: "환경 적합성·대체요소 한계 판단", ai: "하네스·데이터 준비 초안과 확인사항 제안", automation: "지정 환경을 초기화하고 하네스 확인 및 환경 정보를 수집합니다.", checks: ["타깃과 시험 환경의 차이·한계를 기록했다", "초기화·계측·대체요소의 동작을 확인했다"] },
      { key: "execute", after: ["cases", "environment"], wbs: "UT.4", title: "단위시험 수행과 결과 분석", owner: "시험 수행자", difficulty: "moderate", hours: 4, purpose: "고정된 케이스와 환경으로 시험하고 결과를 판단합니다.", entry: "검토된 시험 케이스와 확인된 환경이 준비됨", instructions: "시험을 수행하고 실제값·로그·커버리지를 수집합니다. 미수행·실패·환경 오류를 구분하고 예상과 다른 결과를 결함 후보로 기록합니다.", exit: "케이스별 결과와 원본 증거 및 결함 후보가 있음", inputs: ["단위시험 케이스·절차", "단위시험 환경·하네스"], outputs: ["단위시험 원본 결과", "결함 후보·커버리지 기록"], human: "결과 판정과 실패 원인 분류", ai: "실패 패턴·로그·영향 범위 요약", automation: "승인된 시험 묶음을 실행하고 실제 결과·로그·커버리지를 수집합니다.", checks: ["모든 계획 케이스의 수행 상태를 기록했다", "실제 결과와 기대 결과를 비교하고 실패 근거를 보존했다"] },
      { key: "retest", after: ["execute"], wbs: "UT.5", title: "결함 조치와 회귀 재시험 확인", owner: "시험·개발 담당자", difficulty: "complex", hours: 4, purpose: "수정의 적정성과 영향 범위에 대한 재검증을 확인합니다.", entry: "시험 결과 및 결함 후보가 있음", instructions: "결함 판정과 수정 기준선을 연결하고 영향에 맞게 재시험·회귀시험을 수행합니다. 결함이 없으면 해당 없음 근거와 범위 확인을 남깁니다.", exit: "필수 결함 해소와 재시험 증거 또는 해당 없음 근거가 있음", inputs: ["결함 후보·커버리지 기록", "수정 코드·변경 영향"], outputs: ["결함 조치 확인", "재시험·회귀 결과"], human: "결함·수정 영향·재시험 충분성 판단", ai: "수정 영향과 재시험 후보 정리", checks: ["결함과 수정 revision·재시험을 연결했다", "필수 커버리지와 미충족 항목의 처리 결과를 확인했다"] },
      { key: "approve", after: ["retest"], wbs: "UT.6", title: "단위시험 결과 검토·승인", owner: "시험 책임자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "통합 단계에서 사용할 단위시험 상태를 승인합니다.", entry: "시험·재시험과 필수 지적 조치 완료", instructions: "요구 추적, 결과·커버리지·미수행·잔여 결함 및 적용 기준선을 검토하여 승인합니다.", exit: "승인된 단위시험 결과와 적용 코드 기준선이 발행됨", inputs: ["단위시험·재시험 결과", "요구 추적·커버리지 기록"], outputs: ["단위시험 결과서", "단위시험 승인 기록"], human: "시험 충분성·잔여 위험·결과 승인", ai: "시험 결과서와 잔여 제약 요약 초안", checks: ["요구별 검증 결과와 모든 미수행 사유를 검토했다", "승인 대상 코드·시험·환경 버전이 일치한다"] }
    ]
  },
  {
    id: "integration-testing", category: "integration", name: "통합시험", focus: "인터페이스·운용 흐름·회귀 검증",
    description: "통합 순서와 환경을 정하고 인터페이스·상태·운용 시나리오를 단계적으로 검증합니다.",
    tasks: [
      { key: "strategy", wbs: "IT.1", title: "통합 범위와 순서 결정", owner: "통합시험 책임자", difficulty: "complex", hours: 3, purpose: "통합 대상·의존 관계·단계별 진입·종료 기준을 정합니다.", entry: "설계와 단위시험 결과 기준선을 확보함", instructions: "모듈·장비·외부 연동 범위와 통합 순서, 준비 조건, 중단·복구 기준을 정의합니다. 미완료 선행 항목을 식별합니다.", exit: "통합 순서와 단계별 진입·종료 기준이 승인됨", inputs: ["SW 구조·인터페이스 설계", "단위시험 승인 결과"], outputs: ["통합시험 전략·순서", "통합 준비 조건 목록"], human: "통합 범위·위험·순서 판단", ai: "의존성·준비 누락·통합 위험 후보 정리", checks: ["통합 대상 버전과 준비 조건을 확인했다", "단계별 중단·복구와 통과 기준이 있다"] },
      { key: "environment", after: ["strategy"], wbs: "IT.2", title: "통합 환경과 인터페이스 준비", owner: "통합 환경 담당자", difficulty: "moderate", hours: 4, purpose: "관측 가능한 통합 환경과 연동 구성을 준비합니다.", entry: "통합 전략과 준비 조건 검토 완료", instructions: "장비·시뮬레이터·네트워크·설정·계측 및 데이터 초기화를 준비합니다. 실물과 대체환경 차이, 외부 연동 제약을 기록합니다.", exit: "통합 환경 적합성과 버전·제약이 확인됨", inputs: ["통합시험 전략·순서", "인터페이스·환경 설정"], outputs: ["통합 환경 구성", "환경 점검·제약 기록"], human: "연동·계측·환경 적합성 확인", ai: "구성 점검표와 불일치 후보 정리", automation: "허용된 환경 점검과 로그 수집만 수행합니다. 외부 장비 제어는 별도 승인 범위에 따릅니다.", checks: ["연동 endpoint·버전·설정·계측을 확인했다", "대체환경의 한계와 시험 영향이 기록되어 있다"] },
      { key: "cases", after: ["strategy"], wbs: "IT.3", title: "인터페이스·운용 시나리오 시험 설계", owner: "통합시험 설계자", difficulty: "complex", hours: 6, purpose: "요구·설계 경계를 넘는 동작과 실패 경로를 시험으로 정의합니다.", entry: "통합 전략과 인터페이스 기준이 있음", instructions: "메시지·데이터·상태·순서·시간 조건과 정상·오류·복구 시나리오를 작성합니다. 기대 결과와 판정 근거를 요구·설계에 연결합니다.", exit: "통합 케이스·기대 결과·추적표가 검토됨", inputs: ["통합시험 전략·순서", "요구·인터페이스·상태 설계"], outputs: ["통합시험 절차·케이스", "통합 요구·설계 추적표"], human: "시나리오·기대 결과·시간 기준 판단", ai: "상태·인터페이스 조합과 누락 케이스 초안", checks: ["인터페이스별 정상·오류·복구 경로를 포함했다", "케이스의 기대 결과와 요구·설계 근거를 연결했다"] },
      { key: "execute", after: ["environment", "cases"], wbs: "IT.4", title: "단계적 통합과 시험 수행", owner: "통합시험 수행자", difficulty: "complex", hours: 8, purpose: "준비된 환경에서 단계별 연동 결과를 확인합니다.", entry: "환경 준비와 통합 시험 설계 검토 완료", instructions: "정의한 순서로 통합하고 단계별 케이스·로그·관측값을 수집합니다. 진입 조건이 충족되지 않으면 중단하고 상태를 남깁니다.", exit: "통합 단계별 결과와 결함·환경 이슈가 기록됨", inputs: ["통합 환경 구성", "통합시험 절차·케이스"], outputs: ["통합시험 원본 결과", "통합 결함·환경 이슈 목록"], human: "통합 진행·중단·결과 판정", ai: "로그 간 상관과 결함 원인 후보 요약", automation: "승인된 케이스·순서로 실행하고 시간·메시지·상태 증거를 수집합니다.", checks: ["단계별 진입 조건과 수행 결과를 확인했다", "실패·미수행·환경 이슈를 구분하고 원본 증거를 보존했다"] },
      { key: "regression", after: ["execute"], wbs: "IT.5", title: "통합 결함 조치·회귀 확인", owner: "통합·개발 담당자", difficulty: "complex", hours: 6, purpose: "수정으로 영향을 받는 연동과 요구를 재검증합니다.", entry: "통합 결과와 결함·환경 이슈가 정리됨", instructions: "지적을 판정하고 수정 버전·환경 변경을 식별합니다. 영향받는 단위·동료 검토·통합 시험으로 재작업을 연결하여 회귀 결과를 확인합니다.", exit: "필수 지적과 회귀 확인이 완료되고 잔여 사항이 판정됨", inputs: ["통합 결함·환경 이슈 목록", "수정·환경 변경 기록"], outputs: ["통합 조치·재시험 기록", "회귀 범위·결과"], human: "수정 영향·회귀 범위·조치 수용 판단", ai: "의존성에 따른 회귀 범위 후보 정리", checks: ["수정이 미치는 단위·연동 범위를 검토했다", "수정된 동일 기준선의 회귀 결과를 확인했다"] },
      { key: "approve", after: ["regression"], wbs: "IT.6", title: "통합시험 결과 검토·승인", owner: "통합시험 책임자", difficulty: "moderate", hours: 2, tier: "T1", purpose: "통합 검증의 범위와 적용 가능한 결과를 확정합니다.", entry: "필수 통합·회귀·지적 조치 완료", instructions: "요구 추적, 결과, 제외·미수행, 잔여 결함과 환경 한계를 종합 검토합니다. 증거와 적용 형상을 고정하여 승인합니다.", exit: "통합시험 결과와 잔여 제약이 승인된 형상에 연결됨", inputs: ["통합시험·회귀 결과", "추적표·잔여사항"], outputs: ["통합시험 결과서", "통합시험 승인 기록"], human: "통합 검증 충분성과 잔여사항 승인", ai: "결과서·추적 현황·잔여 제약 초안", checks: ["요구·설계별 검증 결과와 미수행을 검토했다", "결과서·증거·코드·환경 버전이 일치한다"] }
    ]
  },
  {
    id: "v-model-starter", category: "v-model", name: "전체 V모델 시작 세트", focus: "요구부터 검증 종합까지 7개 대표 업무",
    description: "소규모 변경을 위한 전체 흐름입니다. 단계별 상세 템플릿으로 업무를 세분화해 확장할 수 있습니다.",
    tasks: [
      { key: "requirements", wbs: "SW.1", title: "SW 요구사항 개발·기준선 승인", owner: "요구사항 담당자", difficulty: "complex", hours: 8, purpose: "개발·검증이 공유할 요구 기준선을 확정합니다.", entry: "상위 요구와 변경 목적을 확인할 수 있음", instructions: "범위·운용·제약을 확인하고 검증 가능한 요구사항과 추적표를 작성합니다. 검토와 조치 후 기준선을 승인합니다.", exit: "요구사항·검증 기준·상위 추적이 승인됨", inputs: ["상위 요구사항", "변경 요청"], outputs: ["요구사항 기준선", "요구사항 추적표"], human: "요구 타당성·검증 기준·기준선 승인", ai: "요구사항·추적표 초안과 모순 후보 제안", checks: ["요구사항이 식별되고 검증 가능하다", "미확정사항과 상위 추적의 처리 근거가 있다"] },
      { key: "design", after: ["requirements"], wbs: "SW.2", title: "SW 구조·상세 설계 승인", owner: "SW 설계자", difficulty: "complex", hours: 12, purpose: "요구를 구현·시험 가능한 구조와 상세 동작으로 변환합니다.", entry: "요구사항 기준선 승인 완료", instructions: "구조·할당·인터페이스·상태·예외와 데이터 소유권을 설계하고 일관성·시험성을 검토합니다.", exit: "요구 연결과 검토 근거를 가진 설계 기준선 승인", inputs: ["요구사항 기준선", "플랫폼·인터페이스 제약"], outputs: ["설계 기준선", "요구·설계 추적표"], human: "구조·알고리즘·자원·동시성 판단", ai: "설계 표·상태 흐름과 누락 후보 초안", checks: ["모든 요구의 설계 할당과 예외 경로를 확인했다", "인터페이스·소유권·검증 방법이 명확하다"] },
      { key: "coding", after: ["design"], wbs: "SW.3", title: "코드 구현·빌드·자체검증", owner: "코드 작성자", difficulty: "complex", hours: 12, purpose: "승인 설계를 구현하고 재현 가능한 코드 기준선을 만듭니다.", entry: "설계 기준선 승인 및 빌드 환경 준비", instructions: "지정 언어·규칙·타깃으로 구현하고 빌드·자체검토·분석 결과를 남깁니다. 검토 대상 버전과 미해결 항목을 고정합니다.", exit: "빌드·자체검토 증거가 연결된 검토 입력 발행", inputs: ["설계 기준선", "빌드·규칙 설정"], outputs: ["코드 검토 기준선", "빌드·자체검토 기록"], human: "구현·진단 조치·코드 기준선 확정", ai: "코드·자체검토 초안과 결함 후보 제안", automation: "허용된 빌드·정적분석의 결과를 수집합니다.", checks: ["설계·코드·빌드 설정의 버전이 연결되어 있다", "오류·경고·미수행을 구분하여 기록했다"] },
      { key: "review", after: ["coding"], wbs: "SW.4", title: "독립 동료 검토·수정 확인", owner: "동료 검토자", difficulty: "complex", hours: 5, purpose: "작성자와 다른 동료가 코드 적정성을 확인합니다.", entry: "코드 검토 기준선과 관련 증거를 확보함", instructions: "요구·설계·코드 및 분석 지적을 검토하고 결함·오탐·예외를 판정합니다. 수정 시 새 기준선과 필요한 재검토를 거쳐 승인합니다.", exit: "필수 지적 조치와 독립 사람 승인 완료", inputs: ["코드 검토 기준선", "요구·설계·분석 자료"], outputs: ["동료 검토 완료 기록", "승인 코드 기준선"], human: "독립 검토·결함 판정·최종 승인", ai: "사전검토 후보와 근거 제안", checks: ["모든 도구·AI·사람 지적에 판정이 있다", "수정 후 동일 기준선의 검토 증거를 확인했다"] },
      { key: "unit", after: ["review"], wbs: "SW.5", title: "단위시험·결함 재시험", owner: "단위시험 담당자", difficulty: "complex", hours: 8, purpose: "단위 요구·설계에 대한 동작을 검증합니다.", entry: "동료 검토 승인 코드와 시험 기준이 있음", instructions: "요구에 근거한 시험 케이스·기대 결과와 환경을 준비하고 시험·커버리지·결함 재시험을 수행합니다.", exit: "단위시험·재시험·추적 결과 승인", inputs: ["승인 코드 기준선", "단위 요구·설계"], outputs: ["단위시험 승인 결과", "단위 요구 검증 추적표"], human: "케이스·기대 결과·결과 판정", ai: "시험 초안과 실패 원인 후보 정리", automation: "허용된 하네스·시험·계측을 수행하고 원본 결과를 기록합니다.", checks: ["정상·경계·오류 케이스와 기대 결과를 검토했다", "필수 검증·재시험·커버리지 처리 근거가 있다"] },
      { key: "integration", after: ["unit"], wbs: "SW.6", title: "통합시험·인터페이스 검증", owner: "통합시험 담당자", difficulty: "complex", hours: 8, purpose: "구조·인터페이스·운용 시나리오의 연동을 검증합니다.", entry: "단위시험 승인 결과와 통합 환경이 준비됨", instructions: "통합 순서와 준비 조건에 따라 인터페이스·상태·오류·복구 시나리오를 검증하고 결함·회귀 결과를 기록합니다.", exit: "통합·회귀 결과와 요구·설계 추적 승인", inputs: ["단위시험 승인 결과", "구조·인터페이스 설계·통합 환경"], outputs: ["통합시험 승인 결과", "통합 요구·설계 검증 추적표"], human: "통합 준비·중단·판정·회귀 범위 판단", ai: "시나리오·로그·회귀 후보 정리", automation: "승인된 통합 케이스를 수행하고 시간·상태·메시지 증거를 수집합니다.", checks: ["환경·코드 버전과 통합 준비 조건을 확인했다", "필수 시나리오·회귀·잔여사항 처리 근거가 있다"] },
      { key: "release-baseline", after: ["integration"], wbs: "SW.7", title: "검증 종합과 형상 기준선 승인", owner: "SW 책임자·품질 담당자", difficulty: "moderate", hours: 3, tier: "T1", purpose: "요구에서 검증까지의 증거와 최종 형상 상태를 확인합니다.", entry: "동료 검토·단위·통합시험 승인 결과가 있음", instructions: "요구·설계·코드·검토·시험의 추적과 형상 일치를 확인합니다. 미수행·잔여 결함·운용 제한을 명시하여 내부 기준선을 승인합니다. 배포는 별도 절차입니다.", exit: "검증 종합과 잔여 제약이 명시된 형상 기준선 승인", inputs: ["요구·설계·코드 기준선", "검토·시험·추적·잔여사항"], outputs: ["검증 종합 기록", "승인 형상·잔여 제약 목록"], human: "충족성·증거·잔여 제약과 형상 승인", ai: "추적 누락·버전 불일치 후보와 종합 요약", checks: ["요구부터 검증 증거까지 추적과 버전을 확인했다", "미수행·잔여 결함·운용 제한을 명시적으로 승인했다"] }
    ]
  }
];

function freezeDeep(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
}

const catalog = freezeDeep(definitions.map(makeTemplate));

export function getDevelopmentTemplates() {
  return catalog;
}

export function getDevelopmentTemplate(id) {
  return catalog.find(template => template.id === id) || null;
}
