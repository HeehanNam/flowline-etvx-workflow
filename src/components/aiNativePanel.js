import { escapeHtml, formatDate } from "../utils/html.js";
import { evaluateCompletion, getActiveAttempt, hasExecutionContract } from "../domain/aiNativeEngine.js";

const phaseLabels = {
  waiting_for_inputs: "입력 준비", executing: "수행 중", awaiting_review: "사람 검토 대기",
  awaiting_approval: "승인 대기", changes_requested: "수정 요청", execution_failed: "수행 실패",
  accepted: "승인된 결과", stale: "재검토 필요", rejected: "수정 요청", cancelled: "취소", invalidated: "무효화"
};
const resultLabels = { pass: "통과", fail: "미충족", error: "오류", unknown: "미확인", skipped: "미수행" };
const difficultyLabels = { simple: "단순", moderate: "보통", complex: "복잡" };
const modeLabels = { manual: "사람 수행", assisted: "사람·AI 협업", conditional: "조건부 실행", automatic: "자동 실행" };
const list = value => Array.isArray(value) ? value : [];
const json = value => escapeHtml(JSON.stringify(value == null ? null : value, null, 2));
const timestamp = value => {
  if (!value) return "-";
  try { return escapeHtml(formatDate(value)); } catch { return escapeHtml(value); }
};
const reasonText = value => typeof value === "string" ? value : value?.message || value?.reason || value?.code || "완료 조건을 확인해 주세요.";
const readonly = value => value ? "disabled" : "";

export function renderPlanningMeta(task) {
  const planning = task.planning || {};
  if (!planning.wbsCode && !planning.difficulty && planning.estimatedHours == null) return "";
  return `<div class="planning-meta" aria-label="업무 계획"><span>WBS ${escapeHtml(planning.wbsCode || "미정")}</span><span>난이도 ${escapeHtml(difficultyLabels[planning.difficulty] || planning.difficulty || "미정")}</span><span>참고 ${planning.estimatedHours == null ? "미정" : escapeHtml(planning.estimatedHours) + "인시"}</span></div>`;
}

export function renderPlanningFields(task) {
  const planning = task.planning || {};
  return `<fieldset class="contract-fields"><legend>업무 계획</legend><div class="field-row"><label>WBS 코드<input name="planningWbsCode" value="${escapeHtml(planning.wbsCode || "")}" maxlength="80" placeholder="예: REQ.1"></label><label>난이도<select name="planningDifficulty"><option value="" ${!planning.difficulty ? "selected" : ""}>미지정</option>${Object.keys(difficultyLabels).map(key => `<option value="${key}" ${planning.difficulty === key ? "selected" : ""}>${difficultyLabels[key]}</option>`).join("")}</select></label><label>참고 작업량 (인시)<input name="planningEstimatedHours" type="number" min="0" max="100000" step="0.5" value="${planning.estimatedHours == null ? "" : escapeHtml(planning.estimatedHours)}" placeholder="시간"></label></div><small>${escapeHtml(planning.estimateBasis || "예상 시간은 계획용 참고값입니다. 업무 범위와 담당자 경험에 맞게 조정하세요.")}</small></fieldset>`;
}

export function renderContractFields(task) {
  const contract = task.executionContract;
  const enabled = hasExecutionContract(task);
  const modes = Object.keys(modeLabels);
  if (contract?.mode && !modes.includes(contract.mode)) modes.push(contract.mode);
  const roles = list(contract?.roles);
  return `<fieldset class="contract-fields"><legend>사람·AI 실행 계약</legend><label class="mini-check"><input type="checkbox" name="contractEnabled" ${enabled ? "checked" : ""}>입출력·검증·승인 계약 사용</label><p class="ai-native-note">ETVX와 필수 체크 항목에 입력·결과 검증과 사람 승인을 함께 적용합니다. 실행 중 계약을 바꾸면 영향받는 결과는 재검토해야 합니다.</p><div class="field-row"><label>수행 방식<select name="contractMode">${modes.map(mode => `<option value="${escapeHtml(mode)}" ${(contract?.mode || "assisted") === mode ? "selected" : ""}>${escapeHtml(modeLabels[mode] || mode)}</option>`).join("")}</select></label><label>승인 역할 ID<input name="contractReviewerRole" value="${escapeHtml(contract?.approvalPolicy?.requiredRoleId || "reviewer")}" placeholder="reviewer"></label></div>${roles.length ? `<div class="contract-roles">${roles.map(role => `<span>${escapeHtml(role.roleId)} · ${escapeHtml(role.kind)}${role.autonomyTier ? " · " + escapeHtml(role.autonomyTier) : ""}</span>`).join("")}</div>` : ""}<details><summary>고급 설정 · 실행 계약 JSON</summary><label>계약 원문<textarea class="ai-native-json" name="executionContractJson" rows="14" spellcheck="false" placeholder="개발 절차 템플릿을 사용하거나 지원하는 실행 계약 JSON을 입력하세요.">${enabled ? json(contract) : ""}</textarea></label><small>지원하는 스키마·역할·도구·검증 규칙을 사용하세요. 위 수행 방식과 승인 역할 설정은 저장 시 이 JSON에도 반영됩니다.</small></details></fieldset>`;
}

function renderCollaboration(task) {
  const roles = task.collaboration || {};
  const products = task.workProducts || {};
  const rows = [["사람이 하는 일", roles.human], ["AI가 돕는 일", roles.ai], ["자동 검사", roles.automation]].filter(row => row[1]);
  if (!rows.length && !list(products.inputs).length && !list(products.outputs).length) return "";
  return `<details class="ai-native-ledger"><summary>업무 역할과 입출력</summary>${rows.map(([title, content]) => `<p><strong>${title}</strong><br>${escapeHtml(content)}</p>`).join("")}${["inputs", "outputs"].map(key => list(products[key]).length ? `<p><strong>${key === "inputs" ? "필요한 입력" : "만들 산출물"}</strong></p><ul>${products[key].map(item => `<li>${escapeHtml(item.name)}${item.required ? " · 필수" : ""}</li>`).join("")}</ul>` : "").join("")}</details>`;
}

function renderPublishPanel(task, runtime, run, locked) {
  const consumers = list(run.definitionSnapshot?.tasks).filter(item => list(item.executionContract?.inputBindings).some(binding => binding.fromTaskId === task.id));
  if (!consumers.length && !runtime.publishedOutputs) return "";
  return `<section class="ai-native-panel" data-ai-task-id="${escapeHtml(task.id)}"><h4>후속 업무에 전달할 산출물</h4><p class="ai-native-note">${consumers.length ? escapeHtml(consumers.map(item => item.title).join(", ")) + "에서 이 Task의 산출물을 입력으로 사용합니다." : "이 Task에서 공개한 산출물입니다."} 이미 소비한 내용을 바꾸려면 영향을 확인하고 재수행하세요.</p><form class="ai-native-form" data-form="publish-task-outputs" data-task-id="${escapeHtml(task.id)}"><fieldset ${readonly(locked)}><label>산출물 JSON<textarea name="outputsJson" class="ai-native-json" rows="7" spellcheck="false" required>${json(runtime.publishedOutputs || {})}</textarea></label><button type="submit" class="secondary">산출물 등록</button></fieldset></form></section>`;
}

function renderGateStatus(attempt, evaluation) {
  const reasons = list(evaluation.reasons);
  const validations = list(attempt?.validations);
  return `<div class="ai-native-gates" aria-live="polite"><h4>완료 조건</h4>${evaluation.allowed ? `<p class="ai-native-success">필수 조건을 충족했습니다. Task 완료 시 다시 확인합니다.</p>` : `<ul class="ai-native-warning">${(reasons.length ? reasons : ["입력·검증·승인 상태를 확인해 주세요."]).map(reason => `<li>${escapeHtml(reasonText(reason))}</li>`).join("")}</ul>`}${validations.length ? `<details><summary>검증 결과 ${validations.length}건</summary><ul>${validations.map(item => `<li><strong>${escapeHtml(item.gateId || item.validator || "검증")}</strong> · ${escapeHtml(resultLabels[item.result] || item.result || "미확인")}<small>${escapeHtml(item.reason || item.message || "")}</small></li>`).join("")}</ul></details>` : `<small>검증 실행 후 규칙별 결과가 기록됩니다.</small>`}</div>`;
}

function renderLedger(task, run, active) {
  const governance = run.governance || {};
  const attempts = list(governance.attempts).filter(item => item.taskId === task.id);
  const evidenceIds = new Set(attempts.flatMap(item => list(item.evidenceRefs)));
  const artifacts = list(governance.artifacts).filter(item => evidenceIds.has(item.artifactId));
  const approvals = attempts.flatMap(item => list(item.approvals).map(approval => ({ ...approval, attemptId: item.attemptId })));
  return `<div class="ai-native-ledger"><details><summary>수행 회차 ${attempts.length}건</summary>${attempts.length ? `<ol>${attempts.map(item => `<li><strong>회차 ${escapeHtml(item.ordinal || "-")}</strong> · ${escapeHtml(phaseLabels[item.state] || item.state || "기록됨")}${item.attemptId === active?.attemptId ? " · 현재 회차" : ""}<small>${timestamp(item.startedAt)} 시작 / ${timestamp(item.finishedAt)} 종료</small><code>${escapeHtml(item.attemptId)}</code><details><summary>입력·결과·검증 근거 보기</summary><pre class="ai-native-json">${json({ inputs: item.inputs, output: item.output, roleBindings: item.roleBindings, dependencyBindings: item.dependencyBindings, toolInvocations: item.toolInvocations, dispositions: item.dispositions, entryDecision: item.entryDecision, validations: item.validations, approvalSubject: item.approvalSubject })}</pre></details></li>`).join("")}</ol>` : `<p>아직 수행 회차가 없습니다.</p>`}</details><details><summary>검증 증거 ${artifacts.length}건</summary>${artifacts.length ? `<ul>${artifacts.map(item => `<li><strong>${escapeHtml(item.artifactId)}</strong> · ${escapeHtml(item.kind || "증거")}${item.simulation ? " · 모의 자료" : ""}<small>${escapeHtml(item.mediaType || "")} · ${escapeHtml(item.sizeBytes == null ? "크기 미기록" : item.sizeBytes + " bytes")}</small><code>${escapeHtml(item.sha256 || "해시 미기록")}</code></li>`).join("")}</ul>` : `<p>결과 등록 시 증거가 연결됩니다.</p>`}</details><details><summary>승인·수정 요청 ${approvals.length}건</summary>${approvals.length ? `<ul>${approvals.map(item => `<li><strong>${item.decision === "approved" ? "승인" : item.decision === "changes_requested" ? "수정 요청" : escapeHtml(item.decision)}</strong> · ${escapeHtml(item.actorId || "주체 미기록")}<small>${timestamp(item.at)} · ${escapeHtml(item.attemptId)}</small><p>${escapeHtml(item.reason || "사유 미기록")}</p><code>${escapeHtml(item.subjectDigest || "대상 해시 미기록")}</code></li>`).join("")}</ul>` : `<p>사람의 승인 또는 수정 요청 기록이 없습니다.</p>`}</details></div>`;
}

export function renderAiNativePanel(task, runtime, run, options = {}) {
  if (!task || !runtime) return "";
  const enforced = run.governance?.mode === "enforced";
  const locked = options.readOnly || enforced || ["blocked", "completed"].includes(runtime.status);
  if (!hasExecutionContract(task)) return renderPublishPanel(task, runtime, run, locked);
  const contract = task.executionContract;
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) return `<section class="ai-native-panel"><h3>실행 계약 확인 필요</h3><p class="ai-native-warning">실행 계약의 형식이 올바르지 않습니다. 계약을 일반 업무로 자동 전환하지 않습니다. Task 설정에서 원문을 확인해 주세요.</p><pre class="ai-native-json">${json(contract)}</pre></section>`;
  const attempt = getActiveAttempt(run, task.id);
  let evaluation;
  try { evaluation = evaluateCompletion(run, task.id); }
  catch (error) { evaluation = { allowed: false, reasons: [error.message || "완료 조건을 해석할 수 없습니다."] }; }
  const demo = (run.governance?.mode || "demonstration") === "demonstration";
  const generic = contract.outputSchemaRef === "urn:flowline:schema:activity-output:1";
  const terminal = attempt && ["rejected", "accepted", "execution_failed", "cancelled", "invalidated"].includes(attempt.state);
  const canBegin = !attempt;
  const canWork = !locked && attempt && !terminal;
  const reviewer = list(attempt?.roleBindings).find(item => item.roleId === contract.approvalPolicy?.requiredRoleId);
  const phase = runtime.execution?.phase || "waiting_for_inputs";
  const beginForm = canBegin && !options.readOnly ? `<form class="ai-native-form" data-form="ai-begin-attempt" data-task-id="${escapeHtml(task.id)}"><fieldset ${readonly(locked)}><h4>1. 입력과 역할 준비</h4><div class="field-row"><label>작성자 이름<input name="authorName" maxlength="80" placeholder="비우면 현재 사용자"></label><label>검토자 이름<input name="reviewerName" maxlength="80" placeholder="작성자와 다른 검토자" required></label></div><label>입력 JSON<textarea class="ai-native-json" name="inputsJson" rows="8" spellcheck="false" required>${json(attempt?.inputs || {})}</textarea></label><details><summary>입력 증거 JSON · 선택</summary><label>입력 자료와 실제 내용<textarea class="ai-native-json" name="artifactsJson" rows="7" spellcheck="false">[]</textarea></label><small>입력이 참조하는 소스·요구사항·설계 자료가 있다면 artifactId, kind, mediaType, version, content를 포함한 배열로 등록하세요. 모의 입력은 빈 배열을 사용할 수 있습니다.</small></details><div class="ai-native-actions"><button type="button" class="secondary" data-action="ai-fill-demo-inputs" data-task-id="${escapeHtml(task.id)}">모의 입력 채우기</button><button type="submit" class="primary">${attempt ? "새 회차 시작" : "수행 회차 시작"}</button></div><small>현재 계약과 선행 산출물을 확인한 뒤 회차를 시작합니다. 검토자는 승인할 때 이 패널의 모의 역할 전환에서 배정된 검토자 이름을 지정하세요.</small></fieldset></form>` : "";
  const executionForm = attempt && !options.readOnly ? `<section class="ai-native-form"><h4>2. 결과 작성과 검증</h4><div class="ai-native-actions"><button type="button" class="secondary" data-action="ai-run-demo" data-task-id="${escapeHtml(task.id)}" data-outcome="pass" ${readonly(!canWork || !demo || !generic)}>모의 AI 초안 생성</button><button type="button" class="secondary" data-action="ai-validate" data-task-id="${escapeHtml(task.id)}" ${readonly(!canWork || !attempt.output)}>검증 실행</button></div><p class="ai-native-note">${generic ? "모의 초안은 고정 규칙으로 만든 예시입니다. 실제 AI·외부 도구 호출은 수행하지 않습니다." : "이 계약은 아래에서 결과와 증거 JSON을 등록하세요. 분석기 실행을 대신 수행하지 않습니다."}</p><details><summary>JSON 결과 직접 등록</summary><form data-form="ai-register-result" data-task-id="${escapeHtml(task.id)}"><fieldset ${readonly(!canWork)}><label>결과·증거 JSON<textarea class="ai-native-json" name="resultJson" rows="10" spellcheck="false" required placeholder="output, artifacts, evidenceRefs, toolInvocations를 포함한 JSON">${json(attempt.output ? { output: attempt.output } : {})}</textarea></label><button class="secondary" type="submit">결과 등록</button></fieldset></form></details>${!generic || list(attempt.dispositions).length ? `<details><summary>사람의 지적 판정</summary><form data-form="ai-dispositions" data-task-id="${escapeHtml(task.id)}"><fieldset ${readonly(!canWork || !attempt.output)}><label>판정 목록 JSON<textarea class="ai-native-json" name="dispositionsJson" rows="8" spellcheck="false" required>${json(attempt.dispositions || [])}</textarea></label><small>배정된 검토자만 판정할 수 있습니다. 작성자·시각은 현재 사용자와 명령 처리 시점으로 기록됩니다.</small><button class="secondary" type="submit">사람 판정 등록</button></fieldset></form></details>` : ""}</section>` : "";
  const approvalForm = attempt && !options.readOnly ? `<form class="ai-native-form" data-form="ai-approval" data-task-id="${escapeHtml(task.id)}"><fieldset ${readonly(!canWork || !attempt.output)}><h4>3. 사람 검토와 결정</h4><p class="ai-native-note">배정된 승인 역할: ${escapeHtml(contract.approvalPolicy?.requiredRoleId || "미정")}${reviewer ? " · " + escapeHtml(reviewer.actorId) : ""}. 표시 이름 기반 결정은 실증용이며 검증된 운영 승인이 아닙니다.</p><label>검토 결정<select name="decision" required><option value="" selected disabled>결정을 선택해 주세요</option><option value="approved">승인</option><option value="changes_requested">수정 요청</option></select></label><label>판정 근거<textarea name="reason" rows="3" maxlength="4000" required placeholder="확인한 근거 또는 수정이 필요한 내용을 입력하세요."></textarea></label><button type="submit" class="primary">사람 결정 기록</button><small>필수 검증과 기존 체크 항목까지 충족해야 Task를 완료할 수 있습니다.</small></fieldset></form>` : "";
  return `<section class="ai-native-panel" data-ai-task-id="${escapeHtml(task.id)}"><div class="ai-native-head"><h3>사람·AI 업무 수행</h3><span class="ai-native-state">${escapeHtml(phaseLabels[phase] || phase)}</span></div><div class="ai-native-badges"><span>${demo ? "실증 모드 · 실제 AI 미연결" : "운영 정책 대상"}</span><span>${escapeHtml(modeLabels[contract.mode] || contract.mode || "수행 방식 미정")}</span><span>회차 ${escapeHtml(attempt?.ordinal || 0)}</span></div>${!options.readOnly ? `<div class="ai-native-actor"><span>모의 수행자 <strong>${escapeHtml(options.actorName || "현재 사용자")}</strong></span><button type="button" class="text-button" data-action="switch-demo-actor">모의 역할 전환</button></div>` : ""}<p class="ai-native-note">${escapeHtml(contract.purpose || "입력과 결과, 검증 근거, 사람 결정을 연결합니다.")}</p>${renderCollaboration(task)}${enforced ? `<p class="ai-native-warning">이 버전은 실증 모드만 수행합니다. 운영 승인은 서버 권한과 명령 검증 구현이 필요합니다.</p>` : ""}${terminal && runtime.status !== "completed" ? `<p class="ai-native-warning">종료된 회차는 이력에 보존됩니다. Task 재수행 · Reset 후 새 입력으로 시작하세요.</p>` : ""}${locked && runtime.status === "blocked" ? `<p class="ai-native-warning">선행 업무가 완료되고 결과가 유효해지면 시작할 수 있습니다.</p>` : ""}${beginForm}${executionForm}${approvalForm}${renderGateStatus(attempt, evaluation)}${renderLedger(task, run, attempt)}</section>`;
}
