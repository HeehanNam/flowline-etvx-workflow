const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { loadModules } = require("./helpers/loadModules.cjs");
const modules = loadModules(["domain/workflowEngine", "domain/aiNativeEngine", "domain/structuredData", "data/developmentTemplates"]);
const engine = modules["domain/workflowEngine"], ai = modules["domain/aiNativeEngine"], json = modules["domain/structuredData"], catalog = modules["data/developmentTemplates"];
const author = { name: "작성자" }, reviewer = { name: "검토자" };
const roles = [{ roleId: "author", actorId: "demo:작성자" }, { roleId: "reviewer", actorId: "demo:검토자" }, { roleId: "aiReviewer", actorId: "demo:AI" }, { roleId: "runner", actorId: "demo:runner" }];
const clone = value => JSON.parse(JSON.stringify(value));
function workflow() { const result = clone(catalog.getDevelopmentTemplates()[0].workflow); result.tasks = result.tasks.slice(0, 1); result.tasks[0].executionContract.reworkPolicy.maxAttempts = 4; return result; }
function output(summary = "모의 산출물") { return { schemaVersion: 1, simulation: true, summary, deliverables: [{ id: "D1", title: "검토 대상", content: "모의 분석 및 문서 내용", evidenceRefs: [] }], limitations: ["실제 모델/도구 미실행"] }; }
function start(definition = workflow()) {
  let run = engine.startInstance(definition, "모의 실행"); const id = definition.tasks[0].id;
  run = ai.beginAttempt(run, id, ai.getSuggestedInputs(run, id, author), author, { roleBindings: roles });
  return { run, id, definition };
}
function checked(run, id, actor = author) {
  const definition = run.definitionSnapshot.tasks.find(task => task.id === id), task = run.tasks.find(task => task.taskId === id);
  for (const item of definition.subtasks) if (item.required && !task.subtasks.find(state => state.itemId === item.id).completed) run = engine.toggleSubtask(run, id, item.id, actor);
  for (const item of definition.checklist) if (item.required && !task.checklist.find(state => state.itemId === item.id).checked) run = engine.toggleChecklist(run, id, item.id, actor);
  return run;
}
function validated(definition = workflow()) { let { run, id } = start(definition); run = ai.recordResult(run, id, { output: output() }, author); run = checked(run, id); return { run: ai.validateAttempt(run, id, author), id }; }
function approved(definition = workflow()) { const { run, id } = validated(definition); return { run: ai.decideApproval(run, id, "approved", reviewer, "근거 확인"), id }; }
function legacyTask(id, dependencies = [], required = false) { return { id, title: id, entry: "", instructions: "", exit: "", dependencies, subtasks: [], checklist: [{ id: id + "-check", text: "확인", required }] }; }
function toolsDefinition(ids) {
  const w = workflow(), task = w.tasks[0], c = task.executionContract;
  c.toolPolicy.allowedTools = ids.map(toolId => ({ toolId, adapterVersion: "1.0.0", requestSchemaRef: "urn:flowline:schema:tool-request:1", resultSchemaRef: "urn:flowline:schema:tool-result:1", effects: ["read_source", "write_evidence"], timeoutSeconds: 2, maxAttempts: 2, allowedRoleIds: ["runner"] }));
  c.steps.push(...ids.map(toolId => ({ stepId: "step-" + toolId, title: toolId, kind: "deterministic", roleId: "runner", dependsOn: [], toolId, subtaskId: null })));
  c.gates.find(gate => gate.validator === "activity.tool_receipts").params.requiredToolIds = ids;
  return w;
}
function toolPayload(run, id, toolId, suffix = "1", extras = {}) {
  const attempt = ai.getActiveAttempt(run, id), invocationId = toolId + "-" + suffix, artifactId = "result-" + invocationId;
  const report = toolId === "boundary-check" ? {
    schemaVersion: 1, simulation: true, toolId, status: "succeeded", configurationDigest: json.digest(attempt.inputs), cases: ["len-0", "len-capacity", "len-over-capacity"].map(caseId => ({ caseId, expected: "허용 범위", result: "pass", observation: "합성 결과" })), limitations: ["모의 검사"]
  } : {
    schemaVersion: 1, simulation: true, toolId, status: "succeeded", analyzer: { name: "mock", version: "1" }, configurationDigest: json.digest(attempt.inputs), requestedTranslationUnits: ["src.c"], analyzedTranslationUnits: ["src.c"], unprocessedTranslationUnits: [], diagnostics: [], limitations: ["모의 검사"]
  };
  const request = { toolId, invocationId, attemptId: attempt.attemptId, inputDigest: attempt.inputDigest, artifactIds: [...attempt.evidenceRefs], profileId: "fixture" };
  const invocation = { invocationId, attemptId: attempt.attemptId, stepId: "step-" + toolId, toolId, adapterVersion: "1.0.0", idempotencyKey: invocationId, executorActorId: "demo:runner", request, requestDigest: json.digest(request), status: "succeeded", startedAt: attempt.entryDecision.evaluatedAt, finishedAt: attempt.entryDecision.evaluatedAt, resultArtifactId: artifactId, error: null, simulation: true, provenance: { executionClaim: "synthetic-no-tool-executed" }, ...extras };
  return { artifacts: [{ artifactId, kind: toolId === "boundary-check" ? "boundary_report" : "static_report", mediaType: "application/json", content: report }], toolInvocations: [invocation] };
}

test("portable SHA-256/JCS matches trusted vectors including Korean and surrogate pairs", () => {
  for (const value of ["", "abc", "한글😀", "a".repeat(2000)]) assert.equal(json.sha256Text(value), crypto.createHash("sha256").update(value).digest("hex"));
  assert.equal(json.canonicalJson({ z: 2, a: [1, -0, 1e30] }), '{"a":[1,0,1e+30],"z":2}');
  assert.throws(() => json.canonicalJson({ x: Infinity })); assert.throws(() => json.canonicalJson("\ud800"));
  assert.ok(json.validateSchema("https://untrusted.invalid/schema", {}).length);
  assert.throws(() => json.pointerSet({}, "/__proto__/polluted", true)); assert.equal({}.polluted, undefined);
});

test("legacy ready completion, parallel dependencies and required checks remain unchanged", () => {
  for (const schema of [undefined, 1]) {
    const definition = { id: "legacy", name: "Legacy", version: 1, tasks: [legacyTask("a"), legacyTask("b", [], true), legacyTask("c", ["a", "b"])] }; if (schema) definition.schemaVersion = schema;
    let run = engine.startInstance(definition); assert.equal(run.governance, undefined);
    run = engine.completeTask(run, "a"); assert.equal(run.tasks[0].status, "completed"); assert.equal(run.tasks[2].status, "blocked");
    assert.throws(() => engine.completeTask(run, "b")); run = engine.toggleChecklist(run, "b", "b-check", author); run = engine.completeTask(run, "b");
    assert.equal(run.tasks[2].status, "ready"); run = engine.completeTask(run, "c"); assert.equal(run.status, "completed");
    run = engine.resetTask(run, "a", "task"); assert.equal(run.tasks[2].status, "completed");
  }
});

test("all supplied development contracts validate and a complete activity publishes downstream data", () => {
  for (const definition of catalog.getDevelopmentTemplates()) for (const task of definition.workflow.tasks) assert.equal(ai.validateExecutionContract(task).length, 0, task.id);
  const definition = clone(catalog.getDevelopmentTemplates()[0].workflow); const { run: ready, id } = approved(definition);
  const run = engine.completeTask(ready, id); assert.equal(run.tasks[0].status, "completed"); assert.ok(run.tasks[0].completionToken); assert.equal(run.tasks[1].status, "ready");
  const input = ai.getSuggestedInputs(run, run.tasks[1].taskId, author); assert.equal(input.context.upstream[id].summary, "모의 산출물");
  assert.equal(ai.getActiveAttempt(run, id).state, "accepted"); assert.equal(ai.getActiveAttempt(ready, id).state, "awaiting_approval");
});

test("input schemas, role separation and actual actor identity are enforced", () => {
  const definition = workflow(), run = engine.startInstance(definition), id = definition.tasks[0].id, inputs = ai.getSuggestedInputs(run, id, author);
  assert.throws(() => ai.beginAttempt(run, id, {}, author, { roleBindings: roles }), /필수/);
  const samePerson = clone(roles); samePerson[1].actorId = samePerson[0].actorId;
  assert.throws(() => ai.beginAttempt(run, id, inputs, author, { roleBindings: samePerson }), /달라야/);
  const ready = validated(); assert.throws(() => ai.decideApproval(ready.run, ready.id, "approved", author, "본인 승인"), /검토자/);
  assert.throws(() => ai.decideApproval(ready.run, ready.id, "approved", { name: "검토자", kind: "ai" }, "모델 승인"), /검토자/);
});

test("all checkboxes alone cannot complete, output imports cannot forge validation or approval", () => {
  let { run, id } = start(); run = checked(run, id);
  assert.equal(ai.evaluateCompletion(run, id).allowed, false); assert.throws(() => engine.completeTask(run, id));
  assert.throws(() => ai.recordResult(run, id, { output: output(), approvals: [{ decision: "approved" }] }, author), /Import/);
  run = ai.recordResult(run, id, { output: { summary: "형식 오류" } }, author); run = ai.validateAttempt(run, id, author);
  assert.equal(ai.getActiveAttempt(run, id).validations.find(item => item.gateId === "G-OUTPUT").result, "fail");
  assert.throws(() => ai.decideApproval(run, id, "approved", reviewer, "무시"));
});

test("missing or altered evidence and stale code/output/check state invalidate completion", () => {
  const { run, id } = approved(); assert.equal(ai.evaluateCompletion(run, id).allowed, true);
  const missing = clone(run); missing.governance.artifacts.pop(); assert.equal(ai.evaluateCompletion(missing, id).allowed, false);
  const changed = clone(run); changed.governance.artifacts[0].uri += "tamper"; assert.equal(ai.evaluateCompletion(changed, id).allowed, false);
  const code = clone(run); ai.getActiveAttempt(code, id).inputs.context.sourceVersion = "changed"; assert.equal(ai.evaluateCompletion(code, id).allowed, false);
  const result = clone(run); ai.getActiveAttempt(result, id).output.summary = "changed"; assert.equal(ai.evaluateCompletion(result, id).allowed, false);
  const unchecked = engine.toggleChecklist(run, id, run.definitionSnapshot.tasks[0].checklist[0].id, author); assert.equal(ai.evaluateCompletion(unchecked, id).allowed, false);
  const stamped = clone(run); stamped.tasks[0].checklist.forEach(item => { item.checkedAt = "2030-01-01T00:00:00Z"; item.checkedBy = "server"; }); assert.equal(ai.evaluateCompletion(stamped, id).allowed, true);
  assert.throws(() => ai.recordResult(run, id, { artifacts: [{ artifactId: "remote", kind: "source", uri: "https://external.invalid/code" }] }, author), /bytes/);
});

test("rejection creates rework, terminal attempts are immutable, reset preserves history", () => {
  let { run, id } = validated(); run = ai.decideApproval(run, id, "changes_requested", reviewer, "수정 필요");
  const before = JSON.stringify(ai.getActiveAttempt(run, id)); assert.equal(run.governance.reworkRequests.length, 1);
  assert.throws(() => ai.recordResult(run, id, { output: output("새 결과") }, author), /종료/);
  run = engine.resetTask(run, id, "downstream"); assert.equal(run.tasks[0].execution.activeAttemptId, null); assert.equal(run.tasks[0].execution.phase, "waiting_for_inputs");
  assert.equal(JSON.stringify(run.governance.attempts[0]), before); assert.ok(run.governance.archivedTasks.length);
  run = ai.beginAttempt(run, id, ai.getSuggestedInputs(run, id, author), author, { roleBindings: roles });
  assert.equal(ai.getActiveAttempt(run, id).ordinal, 2); assert.equal(ai.getActiveAttempt(run, id).previousAttemptId, run.governance.attempts[0].attemptId); assert.equal(run.governance.reworkRequests[0].state, "in_progress");
});

test("manual upstream baseline is protected after an enhanced attempt consumes its outputs", () => {
  const definition = workflow(), review = definition.tasks[0]; review.dependencies = ["manual"];
  review.executionContract.inputBindings = [{ inputPointer: "", fromTaskId: "manual", fromPointer: "/reviewInput" }]; review.executionContract.reworkPolicy.targetTaskId = "manual";
  definition.tasks.unshift(legacyTask("manual", [], true)); let run = engine.startInstance(definition);
  const input = { schemaVersion: 1, simulation: true, objective: "baseline", context: {}, artifactIds: [], authorActorId: "demo:작성자" };
  run = ai.publishOutputs(run, "manual", { reviewInput: input }, author); run = engine.toggleChecklist(run, "manual", "manual-check", author); run = engine.completeTask(run, "manual");
  run = ai.beginAttempt(run, review.id, input, author, { roleBindings: roles }); const before = JSON.stringify(run);
  assert.throws(() => engine.resetTask(run, "manual", "task"), error => error.code === "IMPACT_REQUIRES_DOWNSTREAM"); assert.equal(JSON.stringify(run), before);
  const reset = engine.resetTask(run, "manual", "downstream"); assert.equal(reset.tasks[1].status, "blocked"); assert.equal(reset.tasks[1].execution.activeAttemptId, null); assert.equal(reset.governance.attempts.length, 1);
  const stale = clone(run); stale.tasks[0].completionToken = "different"; assert.equal(ai.evaluateCompletion(stale, review.id).allowed, false);
});

test("unchanged tokens cannot conceal stale parent inputs or a removed parent contract", () => {
  const definition = clone(catalog.getDevelopmentTemplates()[0].workflow); definition.tasks = definition.tasks.slice(0, 2);
  const initial = approved(definition), complete = engine.completeTask(initial.run, initial.id), nextId = definition.tasks[1].id;
  for (const kind of ["input", "contract"]) {
    const run = clone(complete);
    if (kind === "input") ai.getActiveAttempt(run, initial.id).inputs.context.version = "changed";
    else delete run.definitionSnapshot.tasks[0].executionContract;
    assert.throws(() => ai.beginAttempt(run, nextId, ai.getSuggestedInputs(run, nextId, author), author, { roleBindings: roles }), error => error.code === "DEPENDENCY_STALE", kind);
  }
});

test("semantic edits invalidate consumed work but cosmetic edits preserve approval; deletion archives attempts", () => {
  let { run, id } = approved(); run = engine.completeTask(run, id); const attempt = JSON.stringify(ai.getActiveAttempt(run, id));
  const layout = clone(run); layout.definitionSnapshot.tasks[0].position = { x: 444, y: 555 };
  const moved = engine.reconcileInstanceStructure(layout); assert.equal(moved.tasks[0].status, "completed"); assert.equal(ai.evaluateCompletion(moved, id).allowed, true); assert.equal(moved.governance.definitionRevisions.length, 2);
  const semantic = clone(run); semantic.definitionSnapshot.tasks[0].instructions += " 추가 검증";
  const changed = engine.reconcileInstanceStructure(semantic); assert.equal(changed.tasks[0].execution.activeAttemptId, null); assert.notEqual(changed.tasks[0].status, "completed"); assert.equal(JSON.stringify(changed.governance.attempts[0]), attempt);
  const removed = clone(run); removed.definitionSnapshot.tasks = [];
  const archived = engine.reconcileInstanceStructure(removed); assert.equal(archived.governance.attempts.length, 1); assert.ok(archived.governance.archivedTasks.some(item => item.taskId === id));
});

test("unknown or removed contracts and enforced runs fail closed without legacy downgrade", () => {
  for (const value of [null, {}, { contractVersion: "9" }]) { const w = workflow(); w.tasks[0].executionContract = value; assert.throws(() => engine.startInstance(w)); }
  const { run, id } = approved(), removed = clone(run); delete removed.definitionSnapshot.tasks[0].executionContract;
  assert.equal(ai.evaluateCompletion(removed, id).allowed, false); assert.throws(() => engine.completeTask(removed, id), /제거/); assert.throws(() => engine.reconcileInstanceStructure(removed), /제거/);
  const enforced = clone(run); enforced.governance.mode = "enforced"; assert.equal(ai.evaluateCompletion(enforced, id).allowed, false); assert.throws(() => engine.completeTask(enforced, id), /demonstration/);
  const invalid = workflow(); invalid.schemaVersion = 99; assert.throws(() => engine.startInstance(invalid));
});

test("required boundary case IDs cannot be replaced by a partial all-pass report", () => {
  const definition = toolsDefinition(["boundary-check"]); definition.tasks[0].executionContract.gates.push({ gateId: "G-BOUNDARY", stage: "validation", validator: "review.boundary_cases_pass", validatorVersion: "1.0.0", required: true, params: { requiredCaseIds: ["len-0", "len-capacity", "len-over-capacity"], rejectUnknownCases: true } });
  for (const variant of ["missing", "duplicate", "unknown"]) {
    let { run, id } = start(definition); const payload = toolPayload(run, id, "boundary-check"), cases = payload.artifacts[0].content.cases;
    if (variant === "missing") cases.splice(1); if (variant === "duplicate") cases.push(clone(cases[0])); if (variant === "unknown") cases[0].caseId = "different";
    payload.output = output(); run = ai.recordResult(run, id, payload, author); run = checked(run, id); run = ai.validateAttempt(run, id, author);
    assert.equal(ai.getActiveAttempt(run, id).validations.find(item => item.gateId === "G-BOUNDARY").result, "fail", variant);
  }
});

test("AI omission does not remove high static-analysis diagnostics from human adjudication", () => {
  const definition = toolsDefinition(["static-analysis"]); definition.tasks[0].executionContract.gates.push({ gateId: "G-FINDINGS", stage: "validation", validator: "review.findings_disposition", validatorVersion: "1.0.0", required: true, params: { blockingSeverities: ["critical", "high"], requireAllSourceFindings: true, includePreviousUnresolved: true } });
  let { run, id } = start(definition); const payload = toolPayload(run, id, "static-analysis");
  payload.artifacts[0].content.diagnostics.push({ diagnosticId: "D-001", path: "src.c", line: 1, ruleId: "BOUND", severity: "high", message: "범위 초과" }); payload.output = output("AI가 문제를 언급하지 않음");
  run = ai.recordResult(run, id, payload, author); run = checked(run, id); run = ai.validateAttempt(run, id, author);
  assert.equal(ai.getActiveAttempt(run, id).validations.find(item => item.gateId === "G-FINDINGS").result, "fail"); assert.throws(() => ai.decideApproval(run, id, "approved", reviewer, "AI만 신뢰"));
});

test("tool timeout, wrong version, unfinished lifecycle and retry exhaustion cannot pass", () => {
  const definition = toolsDefinition(["static-analysis"]);
  for (const variant of ["timeout", "version", "running", "attempts"]) {
    let { run, id } = start(definition); const payload = toolPayload(run, id, "static-analysis"); payload.output = output();
    if (variant === "timeout") payload.toolInvocations[0].finishedAt = new Date(Date.parse(payload.toolInvocations[0].startedAt) + 3000).toISOString();
    if (variant === "version") payload.toolInvocations[0].adapterVersion = "unsupported";
    if (variant === "running") Object.assign(payload.toolInvocations[0], { status: "running", finishedAt: null, resultArtifactId: null });
    run = ai.recordResult(run, id, payload, author);
    if (variant === "attempts") for (const suffix of ["2", "3"]) run = ai.recordResult(run, id, toolPayload(run, id, "static-analysis", suffix), author);
    run = checked(run, id); run = ai.validateAttempt(run, id, author);
    assert.equal(ai.getActiveAttempt(run, id).validations.find(item => item.gateId === "G-TOOLS").result, "fail", variant);
  }
});

test("queued/running/terminal tool transitions retain receipts and reject request rewrites", () => {
  let { run, id } = start(toolsDefinition(["static-analysis"])); const done = toolPayload(run, id, "static-analysis"), receipt = done.toolInvocations[0];
  const queued = { ...clone(receipt), status: "queued", startedAt: null, finishedAt: null, resultArtifactId: null };
  run = ai.recordResult(run, id, { toolInvocations: [queued] }, author);
  const running = { ...clone(receipt), status: "running", finishedAt: null, resultArtifactId: null };
  run = ai.recordResult(run, id, { toolInvocations: [running] }, author); run = ai.recordResult(run, id, done, author);
  assert.equal(ai.getActiveAttempt(run, id).toolInvocations.length, 1); assert.equal(run.governance.auditEvents.filter(event => event.type === "tool_status_transition").length, 2);
  const tampered = clone(receipt); tampered.request.profileId = "different"; tampered.requestDigest = json.digest(tampered.request);
  assert.throws(() => ai.recordResult(run, id, { toolInvocations: [tampered] }, author), /덮어쓸/);
});

test("latest accepted source disposition remains resolved, while unapproved or tampered closure cannot hide it", () => {
  const definition = toolsDefinition(["static-analysis"]);
  definition.tasks[0].executionContract.gates.push({ gateId: "G-FINDINGS", stage: "validation", validator: "review.findings_disposition", validatorVersion: "1.0.0", required: true, params: { blockingSeverities: ["critical", "high"], requireAllSourceFindings: true, includePreviousUnresolved: true } });
  let { run, id } = start(definition);
  const firstPayload = toolPayload(run, id, "static-analysis", "first"), sourceRef = { artifactId: firstPayload.artifacts[0].artifactId, kind: "tool_diagnostic", itemId: "D1" }, firstAttemptId = ai.getActiveAttempt(run, id).attemptId;
  firstPayload.artifacts[0].content.diagnostics.push({ diagnosticId: "D1", path: "src.c", line: 1, ruleId: "BOUND", severity: "high", message: "검토가 필요한 원본 지적" }); firstPayload.output = output();
  const disposition = decision => ({ findingId: "F1", candidateId: null, originAttemptId: firstAttemptId, severity: "high", sourceFindingRefs: [sourceRef], decision, rationale: "사람이 원본 지적과 근거를 확인했습니다.", evidenceRefs: [sourceRef.artifactId], verificationEvidenceRefs: [] });
  run = ai.recordResult(run, id, firstPayload, author); run = ai.recordDispositions(run, id, [disposition("confirmed_defect")], reviewer); run = checked(run, id); run = ai.validateAttempt(run, id, reviewer);
  run = ai.decideApproval(run, id, "changes_requested", reviewer, "원본 지적 확인 필요");
  function nextClean(previous, suffix) {
    let next = engine.resetTask(previous, id, "downstream");
    next = ai.beginAttempt(next, id, ai.getSuggestedInputs(next, id, author), author, { roleBindings: roles });
    const payload = toolPayload(next, id, "static-analysis", suffix); payload.output = output(); payload.evidenceRefs = [sourceRef.artifactId];
    return checked(ai.recordResult(next, id, payload, author), id);
  }
  let second = nextClean(run, "second"); second = ai.recordDispositions(second, id, [disposition("false_positive")], reviewer);
  const unapproved = clone(second);
  second = ai.validateAttempt(second, id, reviewer); second = ai.decideApproval(second, id, "approved", reviewer, "원본 지적은 오탐임을 확인"); second = engine.completeTask(second, id);
  const third = ai.validateAttempt(nextClean(second, "third"), id, reviewer);
  assert.equal(ai.getActiveAttempt(third, id).validations.find(item => item.gateId === "G-FINDINGS").result, "pass", "a later accepted false-positive decision resolves the original rejected attempt's reference");

  const unapprovedThird = ai.validateAttempt(nextClean(unapproved, "unapproved-third"), id, reviewer);
  assert.equal(ai.getActiveAttempt(unapprovedThird, id).validations.find(item => item.gateId === "G-FINDINGS").result, "fail", "recording false_positive without accepted validation/approval must not hide high findings");
  for (const changed of ["disposition", "evidence", "approval"]) {
    const tampered = clone(second), accepted = tampered.governance.attempts.find(item => item.state === "accepted");
    if (changed === "disposition") accepted.dispositions[0].rationale += " altered";
    else if (changed === "evidence") tampered.governance.artifacts.find(item => item.artifactId === accepted.evidenceRefs[0]).createdAt = "2030-01-01T00:00:00Z";
    else accepted.approvals = [];
    const invalidThird = ai.validateAttempt(nextClean(tampered, "tampered-" + changed), id, reviewer);
    assert.equal(ai.getActiveAttempt(invalidThird, id).validations.find(item => item.gateId === "G-FINDINGS").result, "fail", changed);
  }

  let reopened = ai.recordDispositions(third, id, [disposition("deferred")], reviewer); reopened = ai.validateAttempt(reopened, id, reviewer);
  assert.equal(ai.getActiveAttempt(reopened, id).validations.find(item => item.gateId === "G-FINDINGS").result, "fail", "an explicit later deferral reopens a previously resolved high finding");
  reopened = ai.decideApproval(reopened, id, "changes_requested", reviewer, "재검토 필요");
  const fourth = ai.validateAttempt(nextClean(reopened, "fourth"), id, reviewer);
  assert.equal(ai.getActiveAttempt(fourth, id).validations.find(item => item.gateId === "G-FINDINGS").result, "fail", "the latest reopen is retained in the following attempt");
});
