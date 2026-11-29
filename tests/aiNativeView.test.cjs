const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadModules } = require("./helpers/loadModules.cjs");

const modules = loadModules([
  "data/developmentTemplates", "domain/workflowEngine", "services/demoExecution",
  "components/aiNativePanel", "components/runView", "components/workflowEditor"
], { fetch() { throw new Error("A demonstration must not call an external service."); } });
const catalog = modules["data/developmentTemplates"];
const engine = modules["domain/workflowEngine"];
const governance = modules["domain/aiNativeEngine"];
const demo = modules["services/demoExecution"];
const panel = modules["components/aiNativePanel"];
const { renderRuns } = modules["components/runView"];
const { renderWorkflowEditor, taskForm } = modules["components/workflowEditor"];
const { escapeHtml } = modules["utils/html"];
const author = { id: null, name: "작성자", kind: "human" };
const reviewer = { id: null, name: "검토자", kind: "human" };

function fixture() {
  const workflow = structuredClone(catalog.getDevelopmentTemplate("peer-review").workflow);
  return { workflow, task: workflow.tasks[0], run: engine.startInstance(workflow, "동료 검토 실증") };
}
function begin(run, task) {
  const roleBindings = task.executionContract.roles.map(role => ({
    roleId: role.roleId,
    actorId: role.roleId === "author" ? governance.actorIdOf(author)
      : role.roleId === "reviewer" ? governance.actorIdOf(reviewer) : "demo:" + role.roleId
  }));
  return governance.beginAttempt(run, task.id, demo.createDemoInput(run, task.id, author), author, { roleBindings });
}
function draftAndCheck(run, task) {
  run = demo.runDemo(begin(run, task), task.id, author);
  for (const item of task.subtasks) run = engine.toggleSubtask(run, task.id, item.id, author);
  for (const item of task.checklist) run = engine.toggleChecklist(run, task.id, item.id, author);
  return run;
}
function runMarkup(run, taskId, extra = {}) {
  return renderRuns({ instances: [run], selectedInstanceId: run.id }, { selectedTaskId: taskId, expandedTaskIds: [], mapZoom: 1, ...extra });
}
function taskMarkup(run, taskId, options) {
  return panel.renderAiNativePanel(run.definitionSnapshot.tasks.find(task => task.id === taskId), run.tasks.find(task => task.taskId === taskId), run, options);
}
function actionTag(markup, action) {
  return markup.match(new RegExp('<button[^>]+data-action="' + action + '"[^>]*>'))?.[0];
}

test("contract tasks retain ETVX and require a structured input/role entry before checklist work", () => {
  const { task, run } = fixture();
  const markup = runMarkup(run, task.id);
  assert.ok(markup.includes(escapeHtml(task.entry)));
  assert.ok(markup.includes(escapeHtml(task.instructions)));
  assert.ok(markup.includes(escapeHtml(task.exit)));
  assert.match(markup, /실증 모드 · 실제 AI 미연결/);
  assert.match(markup, /data-form="ai-begin-attempt"/);
  assert.match(markup, /name="inputsJson"/);
  assert.match(markup, /name="artifactsJson"[^>]*>\[\]<\/textarea>/);
  assert.match(markup, /name="authorName"/);
  assert.match(markup, /name="reviewerName"[^>]+required/);
  assert.match(markup, /data-action="toggle-check"[^>]+disabled/);
  assert.equal(actionTag(markup, "start-task"), undefined);
});

test("mock result cannot unlock completion until validation and a distinct person's approval", () => {
  const fixtureData = fixture();
  const task = fixtureData.task;
  let run = draftAndCheck(fixtureData.run, task);
  const attempt = governance.getActiveAttempt(run, task.id);
  assert.equal(attempt.output.simulation, true);
  assert.match(attempt.output.deliverables[0].content, /실제 AI 또는 도구를 실행하지 않았습니다/);
  assert.equal(attempt.toolInvocations.length, 0);
  assert.equal(attempt.approvals.length, 0);
  assert.equal(attempt.validations.length, 0);
  assert.equal(engine.requiredChecksComplete(run, task.id), true);
  assert.equal(governance.evaluateCompletion(run, task.id).allowed, false);
  assert.match(actionTag(runMarkup(run, task.id), "complete-task"), /disabled/);
  run = governance.validateAttempt(run, task.id, author);
  assert.match(taskMarkup(run, task.id), /지정 인간 검토자의 승인이 필요/);
  assert.match(actionTag(runMarkup(run, task.id), "complete-task"), /disabled/);
  run = governance.decideApproval(run, task.id, "approved", reviewer, "모의 결과와 근거를 확인했습니다.");
  assert.doesNotMatch(actionTag(runMarkup(run, task.id), "complete-task"), /disabled/);
  assert.match(taskMarkup(run, task.id), /필수 조건을 충족했습니다/);
  assert.match(taskMarkup(run, task.id), /검증 증거 2건/);
  assert.match(taskMarkup(run, task.id), /승인·수정 요청 1건/);
  run = engine.completeTask(run, task.id);
  assert.equal(actionTag(runMarkup(run, task.id), "complete-task"), undefined);
  const child = run.definitionSnapshot.tasks.find(item => item.dependencies.includes(task.id));
  const suggested = demo.createDemoInput(run, child.id, author);
  assert.equal(suggested.context.upstream[task.id].summary, attempt.output.summary);
});

test("rejected attempts show preserved history and require Reset before another input form", () => {
  const data = fixture(), task = data.task;
  let run = governance.validateAttempt(draftAndCheck(data.run, task), task.id, author);
  run = governance.decideApproval(run, task.id, "changes_requested", reviewer, "입력 근거를 보완해 주세요.");
  const markup = runMarkup(run, task.id);
  assert.match(markup, /종료된 회차는 이력에 보존됩니다/);
  assert.match(markup, /Task 재수행 · Reset/);
  assert.doesNotMatch(markup, /data-form="ai-begin-attempt"/);
  assert.match(actionTag(markup, "ai-run-demo"), /disabled/);
  assert.match(markup, /data-action="toggle-check"[^>]+disabled/);
  run = engine.resetTask(run, task.id, "downstream");
  const resetMarkup = taskMarkup(run, task.id);
  assert.match(resetMarkup, /data-form="ai-begin-attempt"/);
  assert.match(resetMarkup, /수행 회차 1건/);
  assert.match(resetMarkup, /입력 근거를 보완해 주세요/);
});

test("result, evidence, actor and approval strings cannot escape their HTML/JSON containers", () => {
  const data = fixture(), task = data.task;
  const run = draftAndCheck(data.run, task);
  const attack = '\"><img src=x onerror="alert(1)"></textarea><script>alert(2)</script>';
  const attempt = governance.getActiveAttempt(run, task.id);
  run.definitionSnapshot.tasks[0].executionContract.purpose = attack;
  attempt.inputs.objective = attack;
  attempt.output.summary = attack;
  attempt.output.deliverables[0].content = attack;
  attempt.roleBindings.find(binding => binding.roleId === "reviewer").actorId = attack;
  attempt.approvals.push({ decision: "approved", actorId: attack, reason: attack, at: "2026-11-29T09:00:00Z", subjectDigest: attack });
  attempt.evidenceRefs.push(attack);
  run.governance.artifacts.push({ artifactId: attack, kind: attack, mediaType: attack, sha256: attack, uri: "javascript:alert(3)" });
  const markup = taskMarkup(run, task.id);
  assert.doesNotMatch(markup, /<(script|img|iframe)\b/i);
  assert.ok(markup.includes(escapeHtml(attack)));
  assert.ok(markup.includes(escapeHtml(JSON.stringify(attack))));
  assert.doesNotMatch(markup, /href="javascript:/i);
});

test("invalid explicit contracts stay visible and are never treated as ordinary manual tasks", () => {
  const { task, run } = fixture();
  run.definitionSnapshot.tasks[0].executionContract = null;
  const markup = taskMarkup(run, task.id);
  assert.match(markup, /실행 계약 확인 필요/);
  assert.doesNotMatch(markup, /data-form="publish-task-outputs"/);
  assert.doesNotMatch(markup, /data-form="ai-begin-attempt"/);
  const fields = panel.renderContractFields(run.definitionSnapshot.tasks[0]);
  assert.match(fields, /name="contractEnabled" checked/);
  assert.match(fields, /name="executionContractJson"[^>]*>null<\/textarea>/);
  assert.match(fields, /지원하는 실행 계약 JSON을 입력하세요/);
});

test("blocked, enforced and edit-only views do not offer active execution controls", () => {
  const data = fixture(), blocked = data.workflow.tasks.find(task => task.dependencies.length);
  assert.match(taskMarkup(data.run, blocked.id), /<fieldset disabled>/);
  assert.match(taskMarkup(data.run, blocked.id), /선행 업무가 완료되고 결과가 유효해지면/);
  let run = draftAndCheck(data.run, data.task);
  assert.doesNotMatch(taskMarkup(run, data.task.id, { readOnly: true }), /data-form="ai-(begin-attempt|register-result|approval)"/);
  assert.match(runMarkup(run, data.task.id, { runEditMode: true }), /data-action="toggle-check"[^>]+disabled/);
  run.governance.mode = "enforced";
  assert.match(taskMarkup(run, data.task.id), /이 버전은 실증 모드만 수행합니다/);
  assert.match(actionTag(taskMarkup(run, data.task.id), "ai-run-demo"), /disabled/);
  assert.match(runMarkup(run, data.task.id), /data-action="toggle-check"[^>]+disabled/);
  assert.throws(() => demo.createDemoResult(run, data.task.id), /실증 모드/);
});

test("manual source tasks can publish inputs while ordinary legacy tasks retain the original flow", () => {
  const { workflow, task } = fixture();
  delete task.executionContract;
  let run = engine.startInstance(workflow);
  assert.match(taskMarkup(run, task.id), /data-form="publish-task-outputs"/);
  assert.match(taskMarkup(run, task.id), /이미 소비한 내용을 바꾸려면/);
  workflow.tasks = [task];
  delete workflow.schemaVersion;
  run = engine.startInstance(workflow);
  assert.equal(taskMarkup(run, task.id), "");
  assert.match(runMarkup(run, task.id), /data-action="start-task"/);
  run = engine.startTask(run, task.id);
  for (const item of task.subtasks) run = engine.toggleSubtask(run, task.id, item.id, author);
  for (const item of task.checklist) run = engine.toggleChecklist(run, task.id, item.id, author);
  assert.doesNotMatch(actionTag(runMarkup(run, task.id), "complete-task"), /disabled/);
  assert.doesNotMatch(runMarkup(run, task.id), /사람·AI 업무 수행/);
});

test("planning totals recompute from edited values without converting unestimated tasks to zero estimates", () => {
  const { workflow, task } = fixture();
  workflow.tasks.forEach(item => { delete item.planning.estimatedHours; });
  task.planning.estimatedHours = 2.5;
  workflow.tasks[1].planning.estimatedHours = 0;
  const state = { workflows: [workflow], selectedWorkflowId: workflow.id };
  const ui = { selectedTaskId: task.id, expandedTaskIds: [], mapZoom: 1 };
  let markup = renderWorkflowEditor(state, ui);
  assert.match(markup, /참고 작업량 2.5인시/);
  assert.match(markup, /미산정 3개/);
  assert.match(markup, /일정이나 AI 절감 시간의 추정값이 아닙니다/);
  assert.match(markup, /data-action="open-template-library"/);
  assert.match(renderWorkflowEditor({ workflows: [] }, {}), /data-action="open-template-library"/);
  task.planning.estimatedHours = 4.5;
  markup = renderWorkflowEditor(state, ui);
  assert.match(markup, /참고 작업량 4.5인시/);
  const fields = taskForm(task, workflow, true);
  assert.match(fields, /name="planningEstimatedHours"[^>]+value="4.5"/);
  assert.match(fields, /name="planningWbsCode"/);
  assert.match(fields, /name="planningDifficulty"/);
});

test("advanced planning/contract editors escape imported metadata and JSON", () => {
  const { workflow, task } = fixture();
  const attack = '\"><img src=x onerror=alert(1)></textarea><script>alert(2)</script>';
  task.id = attack;
  task.title = attack;
  task.planning.wbsCode = attack;
  task.planning.estimateBasis = attack;
  task.executionContract.mode = attack;
  task.executionContract.approvalPolicy.requiredRoleId = attack;
  task.executionContract.purpose = attack;
  const markup = taskForm(task, workflow, true);
  assert.doesNotMatch(markup, /<(img|script|iframe)\b/i);
  assert.ok(markup.includes('data-task-id="' + escapeHtml(attack) + '"'));
  assert.ok(markup.includes(escapeHtml(JSON.stringify(attack))));
});

test("specialized review results require explicit imported evidence instead of generic mock output", () => {
  const data = fixture(), task = data.task;
  assert.throws(() => demo.createDemoResult(data.run, task.id), /수행 회차를 먼저 시작/);
  const run = begin(data.run, task);
  run.definitionSnapshot.tasks[0].executionContract.outputSchemaRef = "urn:flowline:schema:review-output:1";
  assert.throws(() => demo.createDemoResult(run, task.id), /결과·증거 JSON을 등록/);
  const markup = taskMarkup(run, task.id);
  assert.match(actionTag(markup, "ai-run-demo"), /disabled/);
  assert.match(markup, /분석기 실행을 대신 수행하지 않습니다/);
  assert.match(markup, /data-form="ai-register-result"/);
  assert.match(markup, /data-form="ai-dispositions"/);
});
