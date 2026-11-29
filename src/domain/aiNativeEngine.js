import { createId } from "../utils/id.js";
import { canonicalJson, digest, sha256Text, utf8Size, pointerGet, pointerSet, validateSchema, hasSchema } from "./structuredData.js";

const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
const now = () => new Date().toISOString();
const CORE = "urn:flowline:schema:core:2#/$defs/";
const TERMINAL = new Set(["rejected", "accepted", "execution_failed", "cancelled", "invalidated"]);
const VALIDATORS = new Set(["input_schema", "baseline_binding", "actor_capabilities", "output_schema", "tool_receipts", "coverage_complete", "boundary_cases_pass", "findings_disposition", "evidence_integrity", "author_reviewer_separation", "execution_assurance"]);
const taskDefinition = (run, id) => run.definitionSnapshot.tasks.find(task => task.id === id);
const runtime = (run, id) => run.tasks.find(task => task.taskId === id);
const problem = (code, message, details) => { const error = new Error(message); error.code = code; if (details) error.details = details; return error; };
export const hasExecutionContract = task => own(task, "executionContract");
export const usesAiNative = run => own(run, "governance") || (own(run.definitionSnapshot, "schemaVersion") && run.definitionSnapshot.schemaVersion !== 1) || run.definitionSnapshot.tasks.some(hasExecutionContract);
export function actorIdOf(actor) {
  if (!actor || (!actor.name && actor.id === undefined)) throw problem("ACTOR_REQUIRED", "수행자 이름을 입력해 주세요.");
  if (actor.id !== undefined && actor.id !== null && String(actor.id).trim()) return String(actor.id);
  if (typeof actor.name !== "string" || !actor.name.trim()) throw problem("ACTOR_REQUIRED", "수행자 이름을 입력해 주세요.");
  return "demo:" + actor.name.trim();
}
export function contractDigest(task) {
  const value = {};
  ["id", "dependencies", "entry", "instructions", "exit", "subtasks", "checklist", "executionContract"].forEach(key => { if (own(task, key)) value[key] = task[key]; });
  return digest(value);
}
function unique(values) { return values.length === new Set(values).size; }
function graphErrors(nodes, idKey, dependencyKey) {
  const errors = [], ids = nodes.map(item => item[idKey]), visited = new Set(), active = new Set();
  if (!unique(ids)) errors.push("중복 식별자가 있습니다.");
  function visit(id) {
    if (active.has(id)) { errors.push("순환 의존 관계가 있습니다."); return; }
    if (visited.has(id)) return;
    const node = nodes.find(item => item[idKey] === id);
    if (!node) { errors.push("참조가 없는 의존 관계: " + id); return; }
    active.add(id); (node[dependencyKey] || []).forEach(visit); active.delete(id); visited.add(id);
  }
  ids.forEach(visit);
  return errors;
}
export function validateExecutionContract(task) {
  if (!hasExecutionContract(task)) return [];
  const contract = task.executionContract;
  const errors = validateSchema(CORE + "ExecutionContract", contract);
  if (errors.length) return errors;
  if (contract.contractVersion !== "1.0.0") errors.push("지원하지 않는 contractVersion입니다.");
  [contract.inputSchemaRef, contract.outputSchemaRef].forEach(ref => { if (!hasSchema(ref)) errors.push("미등록 입출력 스키마: " + ref); });
  if (!unique(contract.roles.map(role => role.roleId))) errors.push("중복 역할 ID입니다.");
  if (!unique(contract.gates.map(gate => gate.gateId))) errors.push("중복 gate ID입니다.");
  if (!unique(contract.toolPolicy.allowedTools.map(tool => tool.toolId))) errors.push("중복 도구 ID입니다.");
  if (!unique(contract.steps.filter(step => step.toolId !== null).map(step => step.toolId))) errors.push("현재 실증은 하나의 toolId를 하나의 step에만 연결할 수 있습니다. 같은 step의 재시도는 maxAttempts로 설정하세요.");
  errors.push(...graphErrors(contract.steps, "stepId", "dependsOn"));
  const roles = new Set(contract.roles.map(role => role.roleId)), tools = new Set(contract.toolPolicy.allowedTools.map(tool => tool.toolId));
  contract.steps.forEach(step => {
    if (!roles.has(step.roleId)) errors.push("step 역할 참조가 없습니다: " + step.roleId);
    if (step.toolId !== null && !tools.has(step.toolId)) errors.push("step 도구가 허용 목록에 없습니다: " + step.toolId);
    if (step.subtaskId !== null && !(task.subtasks || []).some(item => item.id === step.subtaskId)) errors.push("step Subtask 참조가 없습니다: " + step.subtaskId);
  });
  contract.gates.forEach(gate => {
    if (!/^(review|activity)\./.test(gate.validator) || !VALIDATORS.has(gate.validator.split(".")[1]) || gate.validatorVersion !== "1.0.0") errors.push("지원하지 않는 검증 규칙: " + gate.validator);
  });
  if (!roles.has(contract.approvalPolicy.requiredRoleId)) errors.push("승인 역할이 없습니다.");
  if (contract.approvalPolicy.quorum !== 1) errors.push("현재 실증은 지정 검토자 1인의 승인(quorum: 1)을 지원합니다.");
  if (contract.roles.find(role => role.roleId === contract.approvalPolicy.requiredRoleId)?.kind !== "human" || !contract.approvalPolicy.humanOnly) errors.push("이 실증은 인간 승인 역할이 필요합니다.");
  contract.approvalPolicy.distinctFromRoles.forEach(roleId => { if (!roles.has(roleId)) errors.push("분리 역할 참조가 없습니다: " + roleId); });
  contract.toolPolicy.allowedTools.forEach(tool => {
    if (!hasSchema(tool.requestSchemaRef) || !hasSchema(tool.resultSchemaRef)) errors.push("미등록 도구 스키마: " + tool.toolId);
    if (tool.effects.some(effect => !["read_source", "write_evidence"].includes(effect))) errors.push("지원하지 않는 도구 부작용: " + tool.toolId);
    if (tool.allowedRoleIds.some(roleId => !roles.has(roleId))) errors.push("도구 역할 참조가 없습니다: " + tool.toolId);
  });
  if (contract.toolPolicy.network !== "none" || contract.toolPolicy.writeScope !== "evidence_only") errors.push("현재 단계는 네트워크 없는 증거 생성만 지원합니다.");
  return errors;
}
function appendRevision(run, reason, actorId = "demo:system") {
  const revision = { revisionId: createId("definition"), createdAt: now(), actorId, reason, definitionDigest: digest(run.definitionSnapshot), snapshot: structuredClone(run.definitionSnapshot) };
  run.governance.definitionRevisions.push(revision); run.governance.activeDefinitionRevisionId = revision.revisionId;
  return revision;
}
export function initializeGovernance(instance) {
  const run = structuredClone(instance);
  if (!usesAiNative(run)) return run;
  if (own(run.definitionSnapshot, "schemaVersion") && run.definitionSnapshot.schemaVersion !== 2) throw problem("UNSUPPORTED_SCHEMA", "지원하지 않는 Workflow schemaVersion입니다.");
  if (own(run, "schemaVersion") && run.schemaVersion !== 2) throw problem("UNSUPPORTED_SCHEMA", "지원하지 않는 실행 schemaVersion입니다.");
  run.schemaVersion = 2;
  if (!own(run, "governance")) {
    run.governance = { mode: "demonstration", simulation: true, stateRevision: 0, activeDefinitionRevisionId: null, definitionRevisions: [], artifacts: [], attempts: [], reworkRequests: [], auditEvents: [], archivedTasks: [] };
    appendRevision(run, "실행 시작 시 정의 보존");
  }
  if (!run.governance || !["demonstration", "enforced"].includes(run.governance.mode)) throw problem("INVALID_GOVERNANCE", "governance 모드가 유효하지 않습니다.");
  ["definitionRevisions", "artifacts", "attempts", "reworkRequests", "auditEvents", "archivedTasks"].forEach(key => { if (!Array.isArray(run.governance[key])) throw problem("INVALID_GOVERNANCE", "governance." + key + " 배열이 필요합니다."); });
  if (!Number.isInteger(run.governance.stateRevision) || run.governance.stateRevision < 0) throw problem("INVALID_GOVERNANCE", "유효한 stateRevision이 필요합니다.");
  run.tasks.forEach(task => { if (hasExecutionContract(taskDefinition(run, task.taskId)) && !own(task, "execution")) task.execution = { activeAttemptId: null, phase: "waiting_for_inputs" }; });
  return run;
}
function editable(instance, taskId) {
  const run = initializeGovernance(instance);
  if (!run.governance || run.governance.mode !== "demonstration" || run.governance.simulation !== true) throw problem("ENFORCED_UNSUPPORTED", "현재 단계는 demonstration만 수행합니다. enforced 실행은 서버 권한 구현이 필요합니다.");
  if (!taskDefinition(run, taskId) || !runtime(run, taskId)) throw problem("TASK_NOT_FOUND", "Task를 찾을 수 없습니다.");
  if (!hasExecutionContract(taskDefinition(run, taskId)) && run.governance.definitionRevisions.some(revision => hasExecutionContract(revision.snapshot.tasks.find(task => task.id === taskId)))) throw problem("CONTRACT_REMOVAL_UNSUPPORTED", "실행 중 계약을 제거하여 검증·승인을 우회할 수 없습니다.");
  const errors = validateExecutionContract(taskDefinition(run, taskId));
  if (errors.length) throw problem("INVALID_CONTRACT", errors.join("\n"));
  return run;
}
export function auditGovernedMutation(instance, type, taskId, actor = "demo:system") {
  if (!usesAiNative(instance)) return instance;
  return touch(instance, type, actor, taskId, runtime(instance, taskId)?.execution?.activeAttemptId || null);
}
function touch(run, type, actor, taskId, attemptId, details = {}) {
  const at = now(), actorId = typeof actor === "string" ? actor : actorIdOf(actor);
  run.governance.stateRevision += 1; run.updatedAt = at;
  run.governance.auditEvents.push({ eventId: createId("audit"), at, type, actorId, taskId: taskId || null, attemptId: attemptId || null, details });
  run.history.unshift({ id: createId("event"), at, type, message: actorId + " · " + type });
  return run;
}
export function getActiveAttempt(instance, taskId) {
  const id = runtime(instance, taskId)?.execution?.activeAttemptId;
  return (instance.governance?.attempts || []).find(attempt => attempt.attemptId === id && attempt.taskId === taskId) || null;
}
function currentAttempt(run, taskId, allowTerminal = false) {
  const attempt = getActiveAttempt(run, taskId);
  if (!attempt) throw problem("ATTEMPT_REQUIRED", "입력을 확정하여 수행 회차를 먼저 시작해 주세요.");
  if (!allowTerminal && TERMINAL.has(attempt.state)) throw problem("ATTEMPT_TERMINAL", "종료된 수행 회차는 변경할 수 없습니다. Reset 후 새 회차를 시작해 주세요.");
  return attempt;
}
function checksSnapshot(task) {
  return { subtasks: (task.subtasks || []).map(item => ({ itemId: item.itemId, completed: !!item.completed })), checklist: (task.checklist || []).map(item => ({ itemId: item.itemId, checked: !!item.checked })) };
}
function requiredChecks(run, taskId) {
  const task = runtime(run, taskId), definition = taskDefinition(run, taskId);
  return definition.checklist.filter(item => item.required).every(item => task.checklist.some(state => state.itemId === item.id && state.checked)) && definition.subtasks.filter(item => item.required).every(item => task.subtasks.some(state => state.itemId === item.id && state.completed));
}
function artifactText(artifact) {
  if (!artifact || typeof artifact.uri !== "string") return null;
  const match = /^data:([^,]*),([\s\S]*)$/.exec(artifact.uri);
  if (!match || match[1].includes(";base64")) return null;
  try { return decodeURIComponent(match[2]); } catch { return null; }
}
export function getArtifactContent(instance, artifactId) {
  const artifact = instance.governance?.artifacts.find(item => item.artifactId === artifactId), text = artifactText(artifact);
  if (text === null) return null;
  if (artifact.mediaType.includes("json")) { try { return JSON.parse(text); } catch { return null; } }
  return text;
}
function artifactValid(artifact) {
  const text = artifactText(artifact);
  return text !== null && artifact.sha256 === sha256Text(text) && artifact.sizeBytes === utf8Size(text) && artifact.simulation === true;
}
function addArtifacts(run, incoming, actor) {
  if (!Array.isArray(incoming)) throw problem("INVALID_ARTIFACTS", "artifacts 배열이 필요합니다.");
  incoming.forEach(source => {
    if (!source || typeof source.artifactId !== "string" || !source.artifactId || typeof source.kind !== "string" || !source.kind) throw problem("INVALID_ARTIFACT", "artifactId와 kind가 필요합니다.");
    const value = structuredClone(source), provided = own(value, "content");
    if (provided) {
      const text = typeof value.content === "string" && !String(value.mediaType || "").includes("json") ? value.content : canonicalJson(value.content);
      value.mediaType = value.mediaType || (typeof value.content === "string" ? "text/plain" : "application/json");
      if (value.sha256 && value.sha256 !== sha256Text(text)) throw problem("ARTIFACT_HASH_MISMATCH", "artifact 내용과 sha256이 다릅니다: " + value.artifactId);
      value.uri = "data:" + value.mediaType + ";charset=utf-8," + encodeURIComponent(text);
      value.sha256 = sha256Text(text); value.sizeBytes = utf8Size(text); delete value.content;
    }
    value.version = value.version || "1"; value.createdAt = value.createdAt || now(); value.producerActorId = actorIdOf(actor); value.simulation = true;
    if (!artifactValid(value)) throw problem("ARTIFACT_UNRESOLVED", "증거 bytes를 확인할 수 없습니다. content를 포함해 주세요: " + value.artifactId);
    const old = run.governance.artifacts.find(item => item.artifactId === value.artifactId);
    if (old) {
      if (old.sha256 !== value.sha256 || old.kind !== value.kind || old.mediaType !== value.mediaType || old.version !== value.version) throw problem("ARTIFACT_IMMUTABLE", "같은 artifactId의 내용을 덮어쓸 수 없습니다.");
    } else run.governance.artifacts.push(value);
  });
}
function addJsonArtifact(run, attempt, kind, content, actor) {
  const artifactId = createId(kind), artifact = { artifactId, kind, mediaType: "application/json", version: "1", content };
  addArtifacts(run, [artifact], actor); attempt.evidenceRefs.push(artifactId); return artifactId;
}
function bindDependencies(run, taskId) {
  const definition = taskDefinition(run, taskId), contract = definition.executionContract;
  const ids = Array.from(new Set([...(definition.dependencies || []), ...(contract?.inputBindings || []).map(binding => binding.fromTaskId)]));
  return ids.map(id => {
    const parent = runtime(run, id);
    if (!parent || parent.status !== "completed" || !parent.completionToken) throw problem("DEPENDENCY_NOT_CURRENT", "선행 완료가 필요합니다: " + id);
    if (!own(parent, "publishedOutputs")) throw problem("DEPENDENCY_OUTPUT_REQUIRED", "선행 산출물을 발행해 주세요: " + id);
    const parentDefinition = taskDefinition(run, id), accepted = getActiveAttempt(run, id);
    if (!hasExecutionContract(parentDefinition) && run.governance.definitionRevisions.some(revision => hasExecutionContract(revision.snapshot.tasks.find(task => task.id === id)))) throw problem("DEPENDENCY_STALE", "선행 업무의 실행 계약이 제거되었습니다: " + id);
    if (hasExecutionContract(parentDefinition)) {
      if (!accepted || accepted.state !== "accepted" || parent.execution.phase !== "accepted" || accepted.contractDigest !== contractDigest(parentDefinition) || accepted.inputDigest !== digest(accepted.inputs) || accepted.outputDigest !== digest(accepted.output) || digest(parent.publishedOutputs.activityResult) !== accepted.outputDigest) throw problem("DEPENDENCY_STALE", "선행 완료의 입력·출력·계약이 변경되었습니다: " + id);
      const expected = { ...validationSubject(run, id, accepted), validationSummaryDigest: digest(accepted.validations) };
      if (digest(expected) !== accepted.approvalSubjectDigest || evidenceErrors(run, parentDefinition.executionContract, accepted).length) throw problem("DEPENDENCY_STALE", "선행 완료의 검증·승인 근거가 변경되었습니다: " + id);
    }
    return { taskId: id, completionToken: parent.completionToken, outputDigest: digest(parent.publishedOutputs) };
  });
}
export function getSuggestedInputs(instance, taskId, actor) {
  const definition = taskDefinition(instance, taskId), contract = definition?.executionContract;
  const author = actorIdOf(actor);
  let input = contract?.inputSchemaRef === "urn:flowline:schema:activity-input:1"
    ? { schemaVersion: 1, simulation: true, objective: contract.purpose || definition.title, context: {}, artifactIds: [], authorActorId: author }
    : { schemaVersion: 1, simulation: true, authorActorId: author };
  (contract?.inputBindings || []).forEach(binding => {
    const parent = runtime(instance, binding.fromTaskId), value = pointerGet(parent?.publishedOutputs, binding.fromPointer);
    if (value !== undefined) input = pointerSet(input, binding.inputPointer, value);
  });
  return input;
}
function roleErrors(contract, attempt) {
  const errors = [], bindings = attempt.roleBindings || [];
  if (!unique(bindings.map(binding => binding.roleId))) errors.push("역할 binding이 중복되었습니다.");
  contract.roles.forEach(role => { if (!bindings.some(binding => binding.roleId === role.roleId && typeof binding.actorId === "string" && binding.actorId)) errors.push("역할 수행자가 없습니다: " + role.roleId); });
  bindings.forEach(binding => { if (!contract.roles.some(role => role.roleId === binding.roleId)) errors.push("정의되지 않은 역할: " + binding.roleId); });
  const author = bindings.find(binding => binding.roleId === "author");
  if (attempt.inputs.authorActorId && author?.actorId !== attempt.inputs.authorActorId) errors.push("입력 작성자와 author 역할이 다릅니다.");
  const approvalActor = bindings.find(binding => binding.roleId === contract.approvalPolicy.requiredRoleId)?.actorId;
  if (contract.approvalPolicy.distinctFromRoles.some(roleId => bindings.some(binding => binding.roleId === roleId && binding.actorId === approvalActor))) errors.push("작성자와 승인자는 달라야 합니다.");
  return errors;
}
function baselineErrors(run, taskId, attempt) {
  const errors = [], contract = taskDefinition(run, taskId).executionContract;
  try { if (digest(bindDependencies(run, taskId)) !== digest(attempt.dependencyBindings)) errors.push("선행 산출물의 완료 토큰 또는 내용이 변경되었습니다."); } catch (error) { errors.push(error.message); }
  contract.inputBindings.forEach(binding => {
    const upstream = pointerGet(runtime(run, binding.fromTaskId)?.publishedOutputs, binding.fromPointer), actual = pointerGet(attempt.inputs, binding.inputPointer);
    if (upstream === undefined || actual === undefined || digest(upstream) !== digest(actual)) errors.push("입력 binding 불일치: " + binding.inputPointer);
  });
  if (attempt.inputs.source?.dirty) errors.push("수정 중인 기준선은 검토할 수 없습니다.");
  const refs = [...(attempt.inputs.artifactIds || []), ...(attempt.inputs.source?.manifest || []).map(item => item.artifactId)];
  ["requirementsArtifactId", "designArtifactId", "ruleProfileArtifactId", "buildContextArtifactId", "compileCommandsArtifactId"].forEach(key => { if (attempt.inputs[key]) refs.push(attempt.inputs[key]); });
  refs.forEach(id => { if (!artifactValid(run.governance.artifacts.find(artifact => artifact.artifactId === id))) errors.push("입력 증거를 읽을 수 없습니다: " + id); });
  (attempt.inputs.source?.manifest || []).forEach(entry => { if (run.governance.artifacts.find(artifact => artifact.artifactId === entry.artifactId)?.sha256 !== entry.sha256) errors.push("소스 manifest hash 불일치: " + entry.path); });
  if (attempt.inputs.source) {
    const manifest = attempt.inputs.source.manifest;
    if (!unique(manifest.map(entry => entry.path)) || !unique(manifest.map(entry => entry.artifactId))) errors.push("소스 manifest 경로/ID 중복");
    (attempt.inputs.reviewScope?.files || []).forEach(path => { if (!manifest.some(entry => entry.path === path)) errors.push("검토 파일이 기준선 manifest에 없습니다: " + path); });
    (attempt.inputs.reviewScope?.translationUnits || []).forEach(path => { if (!attempt.inputs.reviewScope.files.includes(path)) errors.push("분석 단위가 검토 파일 범위에 없습니다: " + path); });
  }
  return errors;
}
function evidenceErrors(run, contract, attempt) {
  const errors = [], refs = attempt.evidenceRefs || [], artifacts = refs.map(id => run.governance.artifacts.find(item => item.artifactId === id));
  if (!unique(refs)) errors.push("증거 참조가 중복되었습니다.");
  artifacts.forEach((artifact, index) => { if (!artifactValid(artifact)) errors.push("증거 bytes/hash 확인 실패: " + refs[index]); });
  contract.evidencePolicy.requiredKinds.forEach(kind => { if (!artifacts.some(artifact => artifact?.kind === kind)) errors.push("필수 증거 종류 누락: " + kind); });
  const nestedRefs = [...(attempt.output?.deliverables || []).flatMap(item => item.evidenceRefs || []), ...(attempt.output?.findings || []).flatMap(item => item.evidenceRefs || []), ...(attempt.dispositions || []).flatMap(item => [...(item.evidenceRefs || []), ...(item.verificationEvidenceRefs || []), ...(item.sourceFindingRefs || []).map(ref => ref.artifactId)])];
  nestedRefs.forEach(id => { if (!refs.includes(id) || !artifactValid(run.governance.artifacts.find(item => item.artifactId === id))) errors.push("연결된 증거가 현재 manifest에 없습니다: " + id); });
  return errors;
}
function currentResult(run, attempt, toolId) {
  const invocation = [...attempt.toolInvocations].reverse().find(item => item.toolId === toolId);
  return invocation?.status === "succeeded" ? { invocation, artifact: run.governance.artifacts.find(item => item.artifactId === invocation.resultArtifactId), value: getArtifactContent(run, invocation.resultArtifactId) } : null;
}
function toolErrors(run, contract, attempt, params = {}) {
  const errors = [], required = params.requiredToolIds || contract.steps.filter(step => step.toolId).map(step => step.toolId);
  required.forEach(id => { if (!currentResult(run, attempt, id)) errors.push("필수 도구 성공 기록 누락: " + id); });
  if (!unique(attempt.toolInvocations.map(item => item.invocationId))) errors.push("도구 invocation ID 중복");
  if (!unique(attempt.toolInvocations.map(item => item.idempotencyKey))) errors.push("도구 idempotency key 중복");
  attempt.toolInvocations.forEach(invocation => {
    errors.push(...validateSchema(CORE + "ToolInvocation", invocation));
    const policy = contract.toolPolicy.allowedTools.find(tool => tool.toolId === invocation.toolId), step = contract.steps.find(item => item.stepId === invocation.stepId);
    if (!policy || !step || step.toolId !== invocation.toolId) { errors.push("허용되지 않은 도구/step: " + invocation.toolId); return; }
    if (invocation.adapterVersion !== policy.adapterVersion || invocation.attemptId !== attempt.attemptId || invocation.simulation !== true) errors.push("도구 실행 버전/회차/모의 표시 불일치");
    const allowedActors = attempt.roleBindings.filter(binding => policy.allowedRoleIds.includes(binding.roleId)).map(binding => binding.actorId);
    if (!allowedActors.includes(invocation.executorActorId)) errors.push("도구 실행 역할이 유효하지 않습니다.");
    errors.push(...validateSchema(policy.requestSchemaRef, invocation.request));
    if (digest(invocation.request) !== invocation.requestDigest || invocation.request.attemptId !== attempt.attemptId || invocation.request.inputDigest !== attempt.inputDigest || invocation.request.invocationId !== invocation.invocationId || invocation.request.toolId !== invocation.toolId) errors.push("도구 요청 binding/digest 불일치");
    (invocation.request.artifactIds || []).forEach(id => { if (!attempt.evidenceRefs.includes(id) || !artifactValid(run.governance.artifacts.find(item => item.artifactId === id))) errors.push("도구 입력 증거 누락: " + id); });
    const isLatest = [...attempt.toolInvocations].reverse().find(item => item.toolId === invocation.toolId) === invocation;
    if (["queued", "running"].includes(invocation.status) || (isLatest && invocation.status !== "succeeded")) errors.push("도구가 성공 종료되지 않았습니다: " + invocation.status);
    const elapsed = Date.parse(invocation.finishedAt) - Date.parse(invocation.startedAt);
    if (invocation.status === "succeeded" && (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > policy.timeoutSeconds * 1000)) errors.push("도구 실행 시간/timeout 불일치");
    if (Date.parse(invocation.startedAt) < Date.parse(attempt.entryDecision?.evaluatedAt)) errors.push("진입 검사 이전 도구 호출입니다.");
    const result = getArtifactContent(run, invocation.resultArtifactId);
    if (invocation.status === "succeeded" && !attempt.evidenceRefs.includes(invocation.resultArtifactId)) errors.push("도구 결과가 증거 manifest에 없습니다.");
    if (invocation.status === "succeeded") errors.push(...validateSchema(policy.resultSchemaRef, result));
    if (isLatest && invocation.toolId === "ai-review" && invocation.status === "succeeded" && digest(result) !== attempt.outputDigest) errors.push("AI 도구 원본 결과와 검토 출력이 다릅니다.");
    if (invocation.status === "succeeded" && result?.status && result.status !== "succeeded") errors.push("도구 보고서가 성공 결과가 아닙니다.");
    const buildContext = attempt.inputs.buildContextArtifactId ? getArtifactContent(run, attempt.inputs.buildContextArtifactId) : attempt.inputs;
    if (result?.configurationDigest && (!buildContext || result.configurationDigest !== digest(buildContext))) errors.push("도구 보고서 빌드 설정이 다릅니다.");
    step.dependsOn.forEach(id => {
      const dependency = contract.steps.find(item => item.stepId === id);
      if (dependency?.toolId) {
        const prior = currentResult(run, attempt, dependency.toolId)?.invocation;
        if (!prior || Date.parse(prior.finishedAt) > Date.parse(invocation.startedAt)) errors.push("도구 step 선후관계 불일치");
      }
    });
  });
  contract.toolPolicy.allowedTools.forEach(tool => { if (attempt.toolInvocations.filter(item => item.toolId === tool.toolId).length > tool.maxAttempts) errors.push("도구 재시도 한도 초과: " + tool.toolId); });
  return errors;
}
function coverageErrors(run, attempt) {
  const errors = [], scope = attempt.inputs.reviewScope;
  if (!scope || !attempt.output?.coverage) return ["검토 범위가 없습니다."];
  const covered = attempt.output.coverage;
  if (covered.unreviewedFiles.length || scope.files.some(file => !covered.reviewedFiles.includes(file)) || covered.reviewedFiles.some(file => !scope.files.includes(file))) errors.push("코드 검토 범위가 완전하지 않습니다.");
  if (digest([...scope.requirementIds].sort()) !== digest([...covered.requirementIds].sort())) errors.push("요구사항 검토 범위 불일치");
  const staticReport = currentResult(run, attempt, "static-analysis")?.value;
  if (!staticReport || staticReport.unprocessedTranslationUnits?.length || digest([...scope.translationUnits].sort()) !== digest([...(staticReport.analyzedTranslationUnits || [])].sort()) || digest([...scope.translationUnits].sort()) !== digest([...(staticReport.requestedTranslationUnits || [])].sort())) errors.push("정적분석 translation unit 누락/범위 불일치");
  const rules = getArtifactContent(run, attempt.inputs.ruleProfileArtifactId)?.rules || [];
  (attempt.output.findings || []).forEach(finding => {
    const entry = attempt.inputs.source.manifest.find(item => item.artifactId === finding.location.sourceArtifactId && item.path === finding.location.path), text = entry ? getArtifactContent(run, entry.artifactId) : null;
    if (!entry || !scope.files.includes(finding.location.path) || typeof text !== "string" || finding.location.lineEnd < finding.location.lineStart || finding.location.lineEnd > text.split("\n").length) errors.push("AI 지적 위치가 현재 소스 범위와 다릅니다: " + finding.candidateId);
    if (finding.requirementRefs.some(id => !scope.requirementIds.includes(id)) || finding.ruleRefs.some(id => !rules.some(rule => rule.ruleId === id))) errors.push("AI 지적의 요구사항/규칙 참조가 기준선에 없습니다: " + finding.candidateId);
  });
  (staticReport?.diagnostics || []).forEach(diagnostic => { if (!scope.files.includes(diagnostic.path)) errors.push("정적분석 지적이 검토 파일 범위를 벗어났습니다."); });
  return errors;
}
function boundaryErrors(run, attempt, params) {
  const report = currentResult(run, attempt, "boundary-check")?.value, cases = report?.cases || [], ids = cases.map(item => item.caseId), required = params.requiredCaseIds || [];
  const errors = [];
  if (!required.length) errors.push("필수 경계값 case ID 정의가 없습니다.");
  if (!unique(ids)) errors.push("경계값 case ID 중복");
  required.forEach(id => { if (cases.filter(item => item.caseId === id && item.result === "pass").length !== 1) errors.push("필수 경계값 누락/실패: " + id); });
  if (params.rejectUnknownCases && ids.some(id => !required.includes(id))) errors.push("정의되지 않은 경계값 case ID");
  if (cases.some(item => item.result !== "pass")) errors.push("경계값 검사 실패 또는 미확인");
  return errors;
}
function findingsErrors(run, contract, attempt, params = {}) {
  const errors = [], sources = [], outputArtifact = currentResult(run, attempt, "ai-review")?.artifact || attempt.evidenceRefs.map(id => run.governance.artifacts.find(item => item.artifactId === id)).find(item => item?.kind === "ai_output" && digest(getArtifactContent(run, item.artifactId)) === attempt.outputDigest);
  const addSource = (artifactId, kind, itemId, severity) => { if (!sources.some(item => item.artifactId === artifactId && item.kind === kind && item.itemId === itemId)) sources.push({ artifactId, kind, itemId, severity }); };
  const report = currentResult(run, attempt, "static-analysis");
  (report?.value?.diagnostics || []).forEach(item => addSource(report.artifact.artifactId, "tool_diagnostic", item.diagnosticId, item.severity));
  (attempt.output?.findings || []).forEach(item => { if (!outputArtifact) errors.push("AI 지적 원본 artifact 누락"); else addSource(outputArtifact.artifactId, "ai_candidate", item.candidateId, item.severity); });
  const sourceKey = ref => canonicalJson([ref.artifactId, ref.kind, ref.itemId]);
  const sourceItem = ref => {
    const data = getArtifactContent(run, ref.artifactId), entries = ref.kind === "tool_diagnostic" ? data?.diagnostics : data?.findings;
    return entries?.find(item => (item.diagnosticId || item.candidateId) === ref.itemId);
  };
  // Reuse a closed finding only from a completed acceptance whose original
  // approval still binds its evidence and dispositions. Current runtime checks
  // belong to a later attempt, so reconstruct the historical check projection.
  function acceptedDecisionIsCurrent(previous) {
    if (previous.state !== "accepted" || !previous.finishedAt) return false;
    try {
      const revision = run.governance.definitionRevisions.find(item => item.revisionId === previous.definitionRevisionId);
      const definition = revision?.snapshot.tasks.find(item => item.id === previous.taskId);
      if (!definition || validateExecutionContract(definition).length || revision.definitionDigest !== digest(revision.snapshot)) return false;
      const priorContract = definition.executionContract;
      const historical = { ...run, definitionSnapshot: revision.snapshot, tasks: [{ taskId: previous.taskId, ...previous.legacyCheckSnapshot }] };
      if (integrityErrors(historical, previous.taskId, previous).length || roleErrors(priorContract, previous).length || evidenceErrors(run, priorContract, previous).length) return false;
      const subject = validationSubject(historical, previous.taskId, previous), subjectDigest = digest(subject);
      if (previous.validationSubjectDigest !== subjectDigest) return false;
      if (priorContract.gates.some(gate => {
        const records = previous.validations.filter(record => record.gateId === gate.gateId);
        return gate.required && (records.length !== 1 || records[0].result !== "pass" || records[0].subjectDigest !== subjectDigest || records[0].validator !== gate.validator || records[0].validatorVersion !== gate.validatorVersion);
      })) return false;
      const expected = { ...subject, validationSummaryDigest: digest(previous.validations) }, expectedDigest = digest(expected);
      if (previous.approvalSubjectDigest !== expectedDigest || digest(previous.approvalSubject) !== expectedDigest) return false;
      const roleId = priorContract.approvalPolicy.requiredRoleId;
      const actorIds = previous.roleBindings.filter(binding => binding.roleId === roleId).map(binding => binding.actorId), latest = new Map();
      previous.approvals.filter(approval => !validateSchema(CORE + "Approval", approval).length && approval.subjectDigest === expectedDigest && approval.roleId === roleId && actorIds.includes(approval.actorId) && approval.identityAssurance === "demo").forEach(approval => latest.set(approval.actorId, approval));
      return [...latest.values()].filter(approval => approval.decision === "approved").length >= priorContract.approvalPolicy.quorum && ![...latest.values()].some(approval => approval.decision === "changes_requested");
    } catch { return false; }
  }
  const historicalSources = new Map(), resolved = new Map();
  const rememberSource = (ref, severity) => {
    const actual = sourceItem(ref);
    historicalSources.set(sourceKey(ref), { ...ref, severity: actual?.severity || severity });
  };
  run.governance.attempts.filter(previous => previous.taskId === attempt.taskId && previous.ordinal < attempt.ordinal).sort((a, b) => a.ordinal - b.ordinal).forEach(previous => {
    const previousOutput = currentResult(run, previous, "ai-review")?.artifact?.artifactId || previous.evidenceRefs.find(id => run.governance.artifacts.find(item => item.artifactId === id)?.kind === "ai_output" && digest(getArtifactContent(run, id)) === previous.outputDigest);
    const previousStatic = currentResult(run, previous, "static-analysis")?.artifact?.artifactId;
    previous.evidenceRefs.forEach(id => {
      const artifact = run.governance.artifacts.find(item => item.artifactId === id), data = getArtifactContent(run, id);
      if (artifact?.kind === "static_report" && id === previousStatic) (data?.diagnostics || []).forEach(item => rememberSource({ artifactId: id, kind: "tool_diagnostic", itemId: item.diagnosticId }, item.severity));
      if (artifact?.kind === "ai_output" && id === previousOutput) (data?.findings || []).forEach(item => rememberSource({ artifactId: id, kind: "ai_candidate", itemId: item.candidateId }, item.severity));
    });
    const accepted = acceptedDecisionIsCurrent(previous), priorContract = run.governance.definitionRevisions.find(item => item.revisionId === previous.definitionRevisionId)?.snapshot.tasks.find(item => item.id === previous.taskId)?.executionContract;
    (previous.dispositions || []).forEach(disposition => {
      disposition.sourceFindingRefs.forEach(ref => {
        rememberSource(ref, disposition.severity);
        const key = sourceKey(ref);
        if (["confirmed_defect", "deferred"].includes(disposition.decision)) resolved.set(key, false);
        else if (accepted && ["fixed", "false_positive", "accepted_deviation"].includes(disposition.decision)) {
          const sameSource = previous.dispositions.filter(item => item.sourceFindingRefs.some(source => sourceKey(source) === key));
          const authorized = priorContract?.roles.some(role => role.roleId === disposition.roleId && role.kind === "human") && disposition.roleId === priorContract.approvalPolicy.requiredRoleId && previous.roleBindings.some(binding => binding.roleId === disposition.roleId && binding.actorId === disposition.actorId);
          const blocking = (params.blockingSeverities || ["critical", "high"]).includes(historicalSources.get(key).severity);
          if (sameSource.length === 1 && authorized && !validateSchema(CORE + "Disposition", disposition).length && disposition.identityAssurance === "demo" && sourceItem(ref) && !(blocking && disposition.decision === "accepted_deviation")) resolved.set(key, true);
        }
      });
    });
  });
  historicalSources.forEach((source, key) => { if (resolved.get(key) !== true) addSource(source.artifactId, source.kind, source.itemId, source.severity); });
  // An explicit current re-opening must be checked even when an older accepted
  // attempt had resolved the same immutable source reference.
  attempt.dispositions.forEach(disposition => disposition.sourceFindingRefs.forEach(ref => addSource(ref.artifactId, ref.kind, ref.itemId, sourceItem(ref)?.severity || disposition.severity)));
  const approvalRole = contract.approvalPolicy.requiredRoleId, reviewer = attempt.roleBindings.find(binding => binding.roleId === approvalRole)?.actorId;
  attempt.dispositions.forEach(item => {
    errors.push(...validateSchema(CORE + "Disposition", item));
    if (item.actorId !== reviewer || item.roleId !== approvalRole || item.identityAssurance !== "demo") errors.push("사람 검토자 판정이 필요합니다.");
    if (!item.rationale?.trim()) errors.push("지적 판정 근거 누락");
    if (item.decision === "fixed" && (!item.verificationEvidenceRefs.length || item.originAttemptId === attempt.attemptId)) errors.push("수정 판정에는 이전 회차와 재검증 근거가 필요합니다.");
    if (item.decision === "fixed") {
      const origin = run.governance.attempts.find(previous => previous.attemptId === item.originAttemptId);
      if (!origin || origin.inputDigest === attempt.inputDigest) errors.push("수정된 기준선이 확인되지 않습니다.");
      if (origin?.inputs.source && attempt.inputs.source && digest(origin.inputs.source.manifest) === digest(attempt.inputs.source.manifest)) errors.push("코드 수정 내용이 이전 기준선과 같습니다.");
      ["static-analysis", "boundary-check"].filter(toolId => contract.toolPolicy.allowedTools.some(tool => tool.toolId === toolId)).forEach(toolId => {
        const evidenceId = currentResult(run, attempt, toolId)?.artifact?.artifactId;
        if (!evidenceId || !item.verificationEvidenceRefs.includes(evidenceId)) errors.push("수정 재검증의 현재 도구 증거가 필요합니다: " + toolId);
      });
    }
    item.sourceFindingRefs.forEach(ref => {
      const source = getArtifactContent(run, ref.artifactId), entries = ref.kind === "tool_diagnostic" ? source?.diagnostics : source?.findings;
      if (!entries?.some(entry => (entry.diagnosticId || entry.candidateId) === ref.itemId)) errors.push("원본 지적 참조가 유효하지 않습니다.");
    });
  });
  sources.forEach(source => {
    const matches = attempt.dispositions.filter(item => item.sourceFindingRefs.some(ref => ref.artifactId === source.artifactId && ref.kind === source.kind && ref.itemId === source.itemId));
    if (matches.length !== 1) { errors.push("원본 지적의 사람 판정 누락/중복: " + source.itemId); return; }
    const item = matches[0], blocking = (params.blockingSeverities || ["critical", "high"]).includes(source.severity);
    if (item.decision === "confirmed_defect" || (blocking && !["fixed", "false_positive"].includes(item.decision))) errors.push("해소되지 않은 지적: " + item.findingId);
  });
  return errors;
}
function gateErrors(run, taskId, attempt, gate) {
  const contract = taskDefinition(run, taskId).executionContract, type = gate.validator.split(".")[1];
  if (!VALIDATORS.has(type) || !/^(activity|review)\./.test(gate.validator) || gate.validatorVersion !== "1.0.0") return ["지원하지 않는 검증 규칙"];
  if (type === "input_schema") return validateSchema(contract.inputSchemaRef, attempt.inputs);
  if (type === "output_schema") return validateSchema(contract.outputSchemaRef, attempt.output);
  if (type === "baseline_binding") return baselineErrors(run, taskId, attempt);
  if (["actor_capabilities", "author_reviewer_separation"].includes(type)) return roleErrors(contract, attempt);
  if (type === "evidence_integrity") return evidenceErrors(run, contract, attempt);
  if (type === "tool_receipts") return toolErrors(run, contract, attempt, gate.params);
  if (type === "coverage_complete") return coverageErrors(run, attempt);
  if (type === "boundary_cases_pass") return boundaryErrors(run, attempt, gate.params);
  if (type === "findings_disposition") return findingsErrors(run, contract, attempt, gate.params);
  if (type === "execution_assurance") return run.governance.mode === "demonstration" && run.governance.simulation === true && attempt.inputs.simulation === true && attempt.output?.simulation === true ? [] : ["실증 전용 실행 표시에 맞지 않습니다."];
  return ["검증기를 찾을 수 없습니다."];
}
function entrySubject(run, attempt) {
  return { instanceId: run.id, taskId: attempt.taskId, attemptId: attempt.attemptId, contractDigest: attempt.contractDigest, inputDigest: digest(attempt.inputs), dependencyDigest: digest(attempt.dependencyBindings), roleBindingsDigest: digest(attempt.roleBindings) };
}
function validationSubject(run, taskId, attempt) {
  const manifest = [...attempt.evidenceRefs].sort().map(id => {
    const item = run.governance.artifacts.find(artifact => artifact.artifactId === id);
    if (!item) throw problem("EVIDENCE_MISSING", "증거를 찾을 수 없습니다: " + id);
    const value = {}; ["artifactId", "kind", "mediaType", "version", "sha256", "sizeBytes", "createdAt", "producerActorId", "simulation"].forEach(key => { value[key] = item[key]; }); return value;
  });
  return { subjectVersion: 1, instanceId: run.id, taskId, attemptId: attempt.attemptId, contractDigest: contractDigest(taskDefinition(run, taskId)), inputDigest: digest(attempt.inputs), outputDigest: digest(attempt.output), evidenceManifestDigest: digest(manifest), dispositionDigest: digest(attempt.dispositions), dependencyDigest: digest(attempt.dependencyBindings), toolInvocationDigest: digest(attempt.toolInvocations), roleBindingsDigest: digest(attempt.roleBindings), entryDecisionDigest: digest(attempt.entryDecision), legacyCheckDigest: digest(checksSnapshot(runtime(run, taskId))) };
}
function integrityErrors(run, taskId, attempt) {
  const errors = [];
  if (attempt.contractDigest !== contractDigest(taskDefinition(run, taskId))) errors.push("수행 계약이 변경되었습니다.");
  if (attempt.inputDigest !== digest(attempt.inputs)) errors.push("입력 digest가 변경되었습니다.");
  if (attempt.outputDigest !== digest(attempt.output)) errors.push("출력 digest가 변경되었습니다.");
  if (!attempt.entryDecision || attempt.entryDecision.result !== "pass" || attempt.entryDecision.subjectDigest !== digest(entrySubject(run, attempt)) || digest(attempt.entryDecision.subject) !== attempt.entryDecision.subjectDigest) errors.push("유효한 사전 진입 결정이 없습니다.");
  return errors;
}
export function beginAttempt(instance, taskId, inputs, actor, options = {}) {
  const run = editable(instance, taskId), definition = taskDefinition(run, taskId), task = runtime(run, taskId), contract = definition.executionContract;
  if (!hasExecutionContract(definition)) throw problem("CONTRACT_REQUIRED", "실행 계약이 없는 수동 업무입니다.");
  if (!["ready", "in_progress"].includes(task.status)) throw problem("TASK_NOT_READY", "현재 시작할 수 없는 업무입니다.");
  const previous = getActiveAttempt(run, taskId);
  if (previous) throw problem("RESET_REQUIRED", "기존 수행 회차를 보존하려면 Reset 후 다시 시작해 주세요.");
  const history = run.governance.attempts.filter(attempt => attempt.taskId === taskId);
  if (history.length >= contract.reworkPolicy.maxAttempts) throw problem("ATTEMPTS_EXHAUSTED", "재수행 한도에 도달했습니다. 사람의 절차 검토가 필요합니다.");
  addArtifacts(run, options.artifacts || [], actor);
  const at = now(), attempt = { attemptId: createId("attempt"), taskId, ordinal: history.length + 1, previousAttemptId: history.at(-1)?.attemptId || null, definitionRevisionId: run.governance.activeDefinitionRevisionId, contractDigest: contractDigest(definition), state: "executing", startedAt: at, finishedAt: null, trigger: history.length ? "rework" : "initial", inputs: structuredClone(inputs), inputDigest: digest(inputs), dependencyBindings: bindDependencies(run, taskId), roleBindings: structuredClone(options.roleBindings || []), entryDecision: null, toolInvocations: [], output: null, outputDigest: digest(null), dispositions: [], evidenceRefs: [], validationSubjectDigest: null, validations: [], approvalSubject: null, approvalSubjectDigest: null, approvals: [], legacyCheckSnapshot: checksSnapshot(task) };
  attempt.evidenceRefs = Array.from(new Set([...(options.artifacts || []).map(item => item.artifactId), ...(inputs.artifactIds || []), ...(inputs.source?.manifest || []).map(item => item.artifactId), ...["requirementsArtifactId", "designArtifactId", "ruleProfileArtifactId", "buildContextArtifactId", "compileCommandsArtifactId"].map(key => inputs[key]).filter(Boolean)]));
  if (!attempt.roleBindings.length) throw problem("ROLE_BINDINGS_REQUIRED", "작성자와 검토자 역할을 지정해 주세요.");
  const entryGates = contract.gates.filter(gate => gate.stage === "entry");
  const gateResults = entryGates.map(gate => { const errors = gateErrors(run, taskId, attempt, gate); return { gateId: gate.gateId, result: errors.length ? "fail" : "pass", reason: errors.join("; ") || "진입 조건 충족" }; });
  const errors = [...validateSchema(contract.inputSchemaRef, inputs), ...baselineErrors(run, taskId, attempt), ...roleErrors(contract, attempt), ...gateResults.filter(result => result.result !== "pass" && entryGates.find(gate => gate.gateId === result.gateId)?.required).map(result => result.reason)];
  if (errors.length) throw problem("ENTRY_BLOCKED", Array.from(new Set(errors)).join("\n"));
  const subject = entrySubject(run, attempt);
  attempt.entryDecision = { subject, subjectDigest: digest(subject), evaluatedAt: at, evaluatorActorId: actorIdOf(actor), result: "pass", gateResults, simulation: true };
  addJsonArtifact(run, attempt, "activity_input", inputs, actor);
  run.governance.attempts.push(attempt); task.execution = { activeAttemptId: attempt.attemptId, phase: "executing" }; task.status = "in_progress"; task.startedAt = task.startedAt || at;
  run.governance.reworkRequests.filter(item => item.taskId === taskId && item.state === "requested").forEach(item => { item.toAttemptId = attempt.attemptId; item.state = "in_progress"; });
  return touch(run, "attempt_started", actor, taskId, attempt.attemptId);
}
function ensureReviewer(contract, attempt, actor) {
  const actorId = actorIdOf(actor), roleId = contract.approvalPolicy.requiredRoleId, role = contract.roles.find(item => item.roleId === roleId);
  if ((actor.kind && actor.kind !== "human") || role?.kind !== "human" || !attempt.roleBindings.some(binding => binding.roleId === roleId && binding.actorId === actorId)) throw problem("REVIEWER_REQUIRED", "지정한 인간 검토자로 이름을 변경해 주세요.");
  if (contract.approvalPolicy.distinctFromRoles.some(id => attempt.roleBindings.some(binding => binding.roleId === id && binding.actorId === actorId))) throw problem("ROLE_SEPARATION", "작성자는 자신의 결과를 최종 승인할 수 없습니다.");
  return { actorId, roleId };
}
function invalidateDecision(run, attempt, reason) {
  if (attempt.approvalSubject || attempt.validations.length) run.governance.auditEvents.push({ eventId: createId("audit"), at: now(), type: "decision_superseded", actorId: "demo:system", taskId: attempt.taskId, attemptId: attempt.attemptId, details: { reason, validations: structuredClone(attempt.validations), approvalSubject: structuredClone(attempt.approvalSubject), approvalSubjectDigest: attempt.approvalSubjectDigest } });
  attempt.validations = []; attempt.validationSubjectDigest = null; attempt.approvalSubject = null; attempt.approvalSubjectDigest = null;
}
export function recordResult(instance, taskId, payload, actor) {
  const run = editable(instance, taskId), attempt = currentAttempt(run, taskId), contract = taskDefinition(run, taskId).executionContract;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw problem("INVALID_RESULT", "결과 envelope가 필요합니다.");
  if (Object.keys(payload).some(key => !["output", "artifacts", "evidenceRefs", "toolInvocations", "dispositions"].includes(key))) throw problem("UNTRUSTED_RESULT_FIELDS", "출력 Import로 승인·검증·완료 상태를 지정할 수 없습니다.");
  addArtifacts(run, payload.artifacts || [], actor);
  const refs = payload.evidenceRefs || [];
  if (!Array.isArray(refs) || refs.some(id => typeof id !== "string")) throw problem("INVALID_EVIDENCE", "evidenceRefs 배열이 필요합니다.");
  attempt.evidenceRefs = Array.from(new Set([...attempt.evidenceRefs, ...(payload.artifacts || []).map(item => item.artifactId), ...refs]));
  if (own(payload, "output")) {
    attempt.output = structuredClone(payload.output); attempt.outputDigest = digest(attempt.output);
    const outputKind = contract.outputSchemaRef.includes("review-output") ? "ai_output" : "activity_output";
    const existingOutput = attempt.evidenceRefs.some(id => run.governance.artifacts.find(item => item.artifactId === id)?.kind === outputKind && digest(getArtifactContent(run, id)) === attempt.outputDigest);
    if (!existingOutput) addJsonArtifact(run, attempt, outputKind, attempt.output, actor);
  }
  if (payload.toolInvocations) {
    if (!Array.isArray(payload.toolInvocations)) throw problem("INVALID_TOOL_RECEIPTS", "toolInvocations 배열이 필요합니다.");
    payload.toolInvocations.forEach(invocation => {
      const errors = validateSchema(CORE + "ToolInvocation", invocation);
      if (errors.length) throw problem("INVALID_TOOL_RECEIPT", errors.join("\n"));
      const index = attempt.toolInvocations.findIndex(old => old.invocationId === invocation.invocationId || old.idempotencyKey === invocation.idempotencyKey), old = attempt.toolInvocations[index];
      if (old) {
        if (digest(old) === digest(invocation)) return;
        const transitions = { queued: ["running", "cancelled"], running: ["succeeded", "failed", "timeout", "cancelled"] };
        if (!(transitions[old.status] || []).includes(invocation.status) || ["invocationId", "idempotencyKey", "attemptId", "stepId", "toolId", "adapterVersion", "executorActorId", "requestDigest"].some(key => old[key] !== invocation[key]) || digest(old.request) !== digest(invocation.request) || (old.startedAt && old.startedAt !== invocation.startedAt)) throw problem("TOOL_RECEIPT_IMMUTABLE", "종료 receipt 또는 도구 요청을 덮어쓸 수 없습니다.");
        run.governance.auditEvents.push({ eventId: createId("audit"), at: now(), type: "tool_status_transition", actorId: actorIdOf(actor), taskId, attemptId: attempt.attemptId, details: { previous: structuredClone(old), status: invocation.status } });
        attempt.toolInvocations[index] = structuredClone(invocation);
      } else attempt.toolInvocations.push(structuredClone(invocation));
    });
  }
  invalidateDecision(run, attempt, "출력 또는 증거 변경");
  attempt.state = "awaiting_review"; runtime(run, taskId).execution.phase = "awaiting_review";
  if (payload.dispositions?.length) {
    const identity = ensureReviewer(contract, attempt, actor);
    attempt.dispositions = payload.dispositions.map(item => ({ ...structuredClone(item), actorId: identity.actorId, roleId: identity.roleId, at: now(), identityAssurance: "demo" }));
  }
  return touch(run, "result_recorded", actor, taskId, attempt.attemptId, { outputDigest: attempt.outputDigest, simulation: true });
}
export function recordDispositions(instance, taskId, dispositions, actor) {
  const run = editable(instance, taskId), attempt = currentAttempt(run, taskId), contract = taskDefinition(run, taskId).executionContract, identity = ensureReviewer(contract, attempt, actor);
  if (!Array.isArray(dispositions)) throw problem("INVALID_DISPOSITIONS", "사람 판정 배열이 필요합니다.");
  const stamped = dispositions.map(item => ({ ...structuredClone(item), actorId: identity.actorId, roleId: identity.roleId, at: now(), identityAssurance: "demo" }));
  const errors = stamped.flatMap(item => validateSchema(CORE + "Disposition", item));
  if (errors.length) throw problem("INVALID_DISPOSITIONS", errors.join("\n"));
  invalidateDecision(run, attempt, "사람 지적 판정 변경"); attempt.dispositions = stamped; attempt.state = "awaiting_review"; runtime(run, taskId).execution.phase = "awaiting_review";
  addJsonArtifact(run, attempt, "review_record", { simulation: true, dispositions: stamped }, actor);
  return touch(run, "human_dispositions_recorded", actor, taskId, attempt.attemptId);
}
export function validateAttempt(instance, taskId, actor) {
  const run = editable(instance, taskId), attempt = currentAttempt(run, taskId), contract = taskDefinition(run, taskId).executionContract;
  invalidateDecision(run, attempt, "재검증"); attempt.legacyCheckSnapshot = checksSnapshot(runtime(run, taskId));
  const subject = validationSubject(run, taskId, attempt), subjectDigest = digest(subject);
  attempt.validationSubjectDigest = subjectDigest;
  attempt.validations = contract.gates.map(gate => {
    const errors = gateErrors(run, taskId, attempt, gate);
    return { validationId: createId("validation"), gateId: gate.gateId, validator: gate.validator, validatorVersion: gate.validatorVersion, stage: gate.stage, result: errors.length ? "fail" : "pass", subjectDigest, at: now(), evaluatorActorId: actorIdOf(actor), evidenceRefs: [...attempt.evidenceRefs], reason: errors.join("; ") || "실증 검사 통과", simulation: true };
  });
  attempt.approvalSubject = { ...subject, validationSummaryDigest: digest(attempt.validations) }; attempt.approvalSubjectDigest = digest(attempt.approvalSubject);
  const failed = contract.gates.some(gate => gate.required && attempt.validations.find(result => result.gateId === gate.gateId)?.result !== "pass") || integrityErrors(run, taskId, attempt).length;
  attempt.state = failed ? "awaiting_review" : "awaiting_approval"; runtime(run, taskId).execution.phase = attempt.state;
  return touch(run, "attempt_validated", actor, taskId, attempt.attemptId, { allRequiredPassed: !failed });
}
function completionChecks(run, taskId, skipApproval = false) {
  const checks = [], add = (id, pass, reason) => checks.push({ id, result: pass ? "pass" : "fail", reason: pass ? "충족" : reason });
  const definition = taskDefinition(run, taskId), task = runtime(run, taskId);
  if (!definition || !task) return [{ id: "task", result: "fail", reason: "Task를 찾을 수 없습니다." }];
  add("legacy", requiredChecks(run, taskId), "필수 Subtask와 체크리스트를 완료해 주세요.");
  if (run.governance) add("dependencies", definition.dependencies.every(id => runtime(run, id)?.status === "completed" && runtime(run, id)?.completionToken), "선행 업무 완료가 현재 유효하지 않습니다.");
  if (!hasExecutionContract(definition) && run.governance?.definitionRevisions.some(revision => hasExecutionContract(revision.snapshot.tasks.find(item => item.id === taskId)))) { add("contract_removed", false, "실행 중 계약 제거는 허용되지 않습니다."); return checks; }
  if (!hasExecutionContract(definition)) return checks;
  const errors = validateExecutionContract(definition); add("contract", !errors.length, errors.join("; "));
  if (errors.length) return checks;
  add("mode", run.governance?.mode === "demonstration" && run.governance?.simulation === true, "현재 단계는 demonstration 실행만 지원합니다.");
  const attempt = getActiveAttempt(run, taskId); add("attempt", !!attempt, "입력을 확정하여 수행 회차를 시작해 주세요."); if (!attempt) return checks;
  const contract = definition.executionContract;
  add("attempt_state", !["rejected", "execution_failed", "cancelled", "invalidated"].includes(attempt.state) && task.execution.phase !== "stale", "반려/실패/무효화된 수행 회차입니다.");
  const integrity = integrityErrors(run, taskId, attempt); add("integrity", !integrity.length, integrity.join("; "));
  const basic = [...validateSchema(contract.inputSchemaRef, attempt.inputs), ...validateSchema(contract.outputSchemaRef, attempt.output), ...baselineErrors(run, taskId, attempt), ...roleErrors(contract, attempt), ...evidenceErrors(run, contract, attempt), ...toolErrors(run, contract, attempt)];
  add("bound_result", !basic.length, basic.join("; "));
  let expected = null;
  try { expected = validationSubject(run, taskId, attempt); } catch (error) { add("subject", false, error.message); }
  if (expected) {
    const subjectDigest = digest(expected);
    add("validation_subject", attempt.validationSubjectDigest === subjectDigest, "검증 이후 입력·결과·증거·체크 상태가 변경되었습니다. 재검증해 주세요.");
    contract.gates.forEach(gate => {
      const records = attempt.validations.filter(result => result.gateId === gate.gateId), freshErrors = gateErrors(run, taskId, attempt, gate);
      if (gate.required) add(gate.gateId, records.length === 1 && records[0].result === "pass" && records[0].subjectDigest === subjectDigest && records[0].validator === gate.validator && records[0].validatorVersion === gate.validatorVersion && !freshErrors.length, freshErrors.join("; ") || "필수 검증이 없거나 현재 결과와 일치하지 않습니다.");
    });
    const approvalSubject = { ...expected, validationSummaryDigest: digest(attempt.validations) }, approvalDigest = digest(approvalSubject);
    add("approval_subject", attempt.approvalSubjectDigest === approvalDigest && digest(attempt.approvalSubject) === approvalDigest, "승인 대상이 현재 근거와 일치하지 않습니다.");
    add("check_snapshot", digest(attempt.legacyCheckSnapshot) === digest(checksSnapshot(task)), "필수 항목 상태가 승인 대상과 다릅니다.");
    if (!skipApproval) {
      const role = contract.approvalPolicy.requiredRoleId, identities = attempt.roleBindings.filter(binding => binding.roleId === role).map(binding => binding.actorId);
      const decisions = attempt.approvals.filter(approval => approval.subjectDigest === approvalDigest && identities.includes(approval.actorId) && approval.roleId === role && approval.identityAssurance === "demo");
      const latest = new Map(); decisions.forEach(approval => latest.set(approval.actorId, approval));
      add("human_approval", [...latest.values()].filter(approval => approval.decision === "approved").length >= contract.approvalPolicy.quorum && ![...latest.values()].some(approval => approval.decision === "changes_requested"), "현재 결과에 대한 지정 인간 검토자의 승인이 필요합니다.");
    }
  }
  return checks;
}
export function evaluateCompletion(instance, taskId) {
  try {
    const checks = completionChecks(instance, taskId), reasons = checks.filter(check => check.result !== "pass").map(check => check.reason);
    if (usesAiNative(instance) && instance.governance?.mode === "enforced") reasons.push("enforced 실행은 이 실증 클라이언트에서 완료할 수 없습니다.");
    return { allowed: reasons.length === 0, reasons, checks };
  } catch (error) { return { allowed: false, reasons: [error.message], checks: [{ id: "invalid_data", result: "fail", reason: error.message }] }; }
}
export function decideApproval(instance, taskId, decision, actor, reason) {
  const run = editable(instance, taskId), attempt = currentAttempt(run, taskId), contract = taskDefinition(run, taskId).executionContract, identity = ensureReviewer(contract, attempt, actor);
  if (!["approved", "changes_requested"].includes(decision) || typeof reason !== "string" || !reason.trim()) throw problem("APPROVAL_REASON_REQUIRED", "승인/반려 결정과 사유를 입력해 주세요.");
  if (!attempt.approvalSubjectDigest) throw problem("VALIDATION_REQUIRED", "검증 결과를 먼저 생성해 주세요.");
  if (decision === "approved") {
    const failures = completionChecks(run, taskId, true).filter(check => check.result !== "pass");
    if (failures.length) throw problem("APPROVAL_BLOCKED", failures.map(check => check.reason).join("\n"));
  }
  const expected = { ...validationSubject(run, taskId, attempt), validationSummaryDigest: digest(attempt.validations) };
  if (digest(expected) !== attempt.approvalSubjectDigest) throw problem("STALE_APPROVAL_SUBJECT", "검증 이후 근거가 바뀌었습니다. 재검증해 주세요.");
  attempt.approvals.push({ approvalId: createId("approval"), stage: "completion", decision, actorId: identity.actorId, roleId: identity.roleId, at: now(), subjectDigest: attempt.approvalSubjectDigest, reason: reason.trim(), identityAssurance: "demo" });
  if (decision === "changes_requested") {
    attempt.state = "rejected"; attempt.finishedAt = now(); runtime(run, taskId).execution.phase = "changes_requested";
    const targetTaskId = contract.reworkPolicy.targetTaskId || taskId;
    run.governance.reworkRequests.push({ reworkRequestId: createId("rework"), taskId, fromAttemptId: attempt.attemptId, toAttemptId: null, targetTaskId, scope: contract.reworkPolicy.resetScope, requestedBy: identity.actorId, requestedAt: now(), reason: reason.trim(), affectedTaskIds: affectedTaskIds(run, targetTaskId), state: "requested" });
  }
  return touch(run, "approval_" + decision, actor, taskId, attempt.attemptId);
}
export function publishOutputs(instance, taskId, outputs, actor) {
  const run = editable(instance, taskId), task = runtime(run, taskId);
  if (!["ready", "in_progress"].includes(task.status)) throw problem("RESET_REQUIRED", "완료된 산출물은 Reset 후 다시 발행해 주세요.");
  if (hasExecutionContract(taskDefinition(run, taskId))) throw problem("OUTPUT_REQUIRES_ATTEMPT", "계약 업무의 산출물은 검증·승인 후 완료할 때 발행됩니다.");
  const consumers = activeConsumers(run, taskId); if (consumers.length) throw problem("IMPACT_REQUIRES_DOWNSTREAM", "이미 후속 업무가 산출물을 소비했습니다. 후속 포함 Reset이 필요합니다.", { affectedTaskIds: consumers });
  if (!outputs || typeof outputs !== "object" || Array.isArray(outputs)) throw problem("OUTPUT_OBJECT_REQUIRED", "산출물 객체가 필요합니다.");
  canonicalJson(outputs); task.publishedOutputs = structuredClone(outputs);
  return touch(run, "outputs_published", actor, taskId, null, { outputDigest: digest(outputs) });
}
function activeConsumers(run, sourceId) {
  return run.tasks.filter(task => {
    const attempt = getActiveAttempt(run, task.taskId);
    return attempt && attempt.dependencyBindings.some(binding => binding.taskId === sourceId);
  }).map(task => task.taskId);
}
export function affectedTaskIds(run, sourceId) {
  const result = new Set([sourceId]); let changed = true;
  while (changed) {
    changed = false;
    run.definitionSnapshot.tasks.forEach(definition => {
      const consumed = run.governance?.attempts.filter(attempt => attempt.taskId === definition.id).flatMap(attempt => attempt.dependencyBindings.map(binding => binding.taskId)) || [];
      const oldDependencies = (run.governance?.definitionRevisions || []).flatMap(revision => revision.snapshot.tasks.filter(task => task.id === definition.id).flatMap(task => [...task.dependencies, ...(task.executionContract?.inputBindings || []).map(binding => binding.fromTaskId)]));
      const related = [...definition.dependencies, ...(definition.executionContract?.inputBindings || []).map(binding => binding.fromTaskId), ...consumed, ...oldDependencies];
      if (!result.has(definition.id) && related.some(id => result.has(id))) { result.add(definition.id); changed = true; }
    });
  }
  return [...result];
}
function clearTask(task, phase) {
  task.checklist.forEach(item => { item.checked = false; item.checkedBy = null; item.checkedAt = null; item.checkedUserId = null; item.checkedUsername = null; });
  task.subtasks.forEach(item => { item.completed = false; item.checkedBy = null; item.checkedAt = null; item.checkedUserId = null; item.checkedUsername = null; });
  task.status = "blocked"; task.startedAt = null; task.completedAt = null; delete task.completionToken; delete task.publishedOutputs;
  if (task.execution) task.execution = { activeAttemptId: null, phase };
}
function dependencyReady(run, task) {
  const definition = taskDefinition(run, task.taskId);
  return definition.dependencies.every(id => runtime(run, id)?.status === "completed");
}
export function prepareGovernedReset(instance, taskId, scope) {
  const run = editable(instance, taskId), affected = affectedTaskIds(run, taskId), consumers = affected.filter(id => id !== taskId && (getActiveAttempt(run, id) || runtime(run, id)?.startedAt));
  if (scope === "task" && consumers.length) throw problem("IMPACT_REQUIRES_DOWNSTREAM", "후속 업무가 이전 결과를 소비했습니다. 연결된 후속 Task 포함 Reset을 선택해 주세요.", { affectedTaskIds: affected });
  const targets = scope === "downstream" ? affected : [taskId];
  targets.forEach(id => {
    const task = runtime(run, id); if (!task) return;
    run.governance.archivedTasks.push({ taskId: id, archivedAt: now(), reason: "reset", runtime: structuredClone(task) });
    const attempt = getActiveAttempt(run, id);
    if (attempt && !TERMINAL.has(attempt.state)) { attempt.state = "cancelled"; attempt.finishedAt = now(); }
    clearTask(task, "waiting_for_inputs");
  });
  run.tasks.forEach(task => { if (task.status !== "completed" && !getActiveAttempt(run, task.taskId)) task.status = dependencyReady(run, task) ? "ready" : "blocked"; });
  run.status = "active"; run.completedAt = null;
  return touch(run, "governed_task_reset", "demo:system", taskId, null, { scope, affectedTaskIds: targets });
}
export function reconcileGovernance(instance) {
  const run = initializeGovernance(instance);
  if (!run.governance) return run;
  if (run.governance.mode !== "demonstration") throw problem("ENFORCED_UNSUPPORTED", "enforced 실행의 절차는 이 클라이언트에서 수정할 수 없습니다.");
  const previousRevision = run.governance.definitionRevisions.find(item => item.revisionId === run.governance.activeDefinitionRevisionId);
  if (!previousRevision) throw problem("REVISION_MISSING", "이전 정의 revision을 찾을 수 없습니다.");
  previousRevision.snapshot.tasks.forEach(old => { const current = taskDefinition(run, old.id); if (current && hasExecutionContract(old) && !hasExecutionContract(current)) throw problem("CONTRACT_REMOVAL_UNSUPPORTED", "실행 중 계약을 제거하여 검증·승인을 우회할 수 없습니다."); });
  run.definitionSnapshot.tasks.forEach(task => { const errors = validateExecutionContract(task); if (errors.length) throw problem("INVALID_CONTRACT", errors.join("\n")); });
  if (digest(run.definitionSnapshot) === previousRevision.definitionDigest) return run;
  const deleted = run.tasks.filter(task => !taskDefinition(run, task.taskId));
  deleted.forEach(task => run.governance.archivedTasks.push({ taskId: task.taskId, archivedAt: now(), reason: "definition_deleted", runtime: structuredClone(task) }));
  const changedIds = previousRevision.snapshot.tasks.filter(old => {
    const current = taskDefinition(run, old.id); return !current || contractDigest(old) !== contractDigest(current);
  }).map(task => task.id);
  const affected = new Set(changedIds.flatMap(id => affectedTaskIds(run, id)));
  run.tasks.forEach(task => {
    if (affected.has(task.taskId)) {
      run.governance.archivedTasks.push({ taskId: task.taskId, archivedAt: now(), reason: "semantic_definition_change", runtime: structuredClone(task) });
      clearTask(task, "stale");
    }
  });
  appendRevision(run, changedIds.length ? "실행 의미 변경 및 관련 결과 무효화" : "화면/표시 정보 변경");
  run.tasks = run.tasks.filter(task => taskDefinition(run, task.taskId));
  if (changedIds.length) { run.status = "active"; run.completedAt = null; }
  return touch(run, "definition_revised", "demo:system", null, null, { changedTaskIds: changedIds, affectedTaskIds: [...affected] });
}
export function guardGovernedInteraction(instance, taskId) {
  if (!usesAiNative(instance)) return;
  const run = editable(instance, taskId), definition = taskDefinition(run, taskId);
  if (hasExecutionContract(definition)) {
    const attempt = currentAttempt(run, taskId);
    const errors = [...baselineErrors(run, taskId, attempt), ...roleErrors(definition.executionContract, attempt)];
    if (attempt.contractDigest !== contractDigest(definition) || attempt.inputDigest !== digest(attempt.inputs)) errors.push("진입 이후 계약 또는 입력이 변경되었습니다.");
    if (errors.length) throw problem("STALE_ATTEMPT", errors.join("\n"));
  }
}
export function completeGovernedTask(instance, taskId) {
  const run = editable(instance, taskId), definition = taskDefinition(run, taskId), task = runtime(run, taskId);
  if (!["ready", "in_progress"].includes(task.status)) throw problem("TASK_NOT_READY", "현재 완료할 수 없는 업무입니다.");
  const verdict = evaluateCompletion(run, taskId); if (!verdict.allowed) throw problem("COMPLETION_BLOCKED", verdict.reasons.join("\n"));
  if (hasExecutionContract(definition)) {
    const attempt = currentAttempt(run, taskId); attempt.state = "accepted"; attempt.finishedAt = now(); task.execution.phase = "accepted";
    task.publishedOutputs = { activityResult: structuredClone(attempt.output) };
    run.governance.reworkRequests.filter(item => item.toAttemptId === attempt.attemptId).forEach(item => { item.state = "fulfilled"; });
  } else {
    const needed = run.definitionSnapshot.tasks.some(other => (other.executionContract?.inputBindings || []).some(binding => binding.fromTaskId === taskId));
    if (needed && !own(task, "publishedOutputs")) throw problem("OUTPUT_REQUIRED", "후속 입력으로 사용할 산출물을 먼저 발행해 주세요.");
    if (!own(task, "publishedOutputs")) task.publishedOutputs = {};
  }
  task.completionToken = createId("completion");
  return touch(run, "completion_authorized", "demo:system", taskId, task.execution?.activeAttemptId || null, { completionToken: task.completionToken });
}
