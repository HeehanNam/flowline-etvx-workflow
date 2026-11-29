#!/usr/bin/env node
// Replays synthetic evidence through the real domain API. No compiler, analyzer,
// model, network call, source modification or product approval is performed.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { loadModules } = require("../../tests/helpers/loadModules.cjs");
const modules = loadModules(["domain/aiNativeEngine", "domain/workflowEngine", "domain/structuredData"]);
const ai = modules["domain/aiNativeEngine"], engine = modules["domain/workflowEngine"], { digest } = modules["domain/structuredData"];
const read = file => JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8"));
const author = { id: "demo-author", name: "실증 작성자" }, reviewer = { id: "demo-reviewer", name: "실증 검토자" };
const roleBindings = [{ roleId: "author", actorId: author.id }, { roleId: "reviewer", actorId: reviewer.id }, { roleId: "aiReviewer", actorId: "demo-ai" }, { roleId: "runner", actorId: "demo-runner" }];
const registry = read("artifacts.json");
const definition = read("workflow-definition.json"), taskId = "task-review";
function artifacts(ids) {
  return [...new Set(ids)].map(id => {
    const artifact = registry.find(item => item.artifactId === id);
    if (!artifact || !artifact.uri.startsWith("bundle:fixtures/")) throw new Error("Unknown fixture artifact: " + id);
    const raw = fs.readFileSync(path.join(__dirname, artifact.uri.slice("bundle:".length)), "utf8");
    return { ...artifact, uri: "data:" + artifact.mediaType + ";charset=utf-8," + encodeURIComponent(raw) };
  });
}
function tickRequired(run, id, actor) {
  const task = run.definitionSnapshot.tasks.find(item => item.id === id);
  for (const item of task.subtasks) if (item.required) run = engine.toggleSubtask(run, id, item.id, actor);
  for (const item of task.checklist) if (item.required) run = engine.toggleChecklist(run, id, item.id, actor);
  return run;
}
function prepare(run, version) {
  const inputs = read("review-input-v" + version + ".json");
  if (version > 1) inputs.changeRequestId = run.governance.reworkRequests.at(-1).reworkRequestId;
  run = ai.publishOutputs(run, "task-baseline", { reviewInput: inputs }, author);
  run = tickRequired(run, "task-baseline", author); run = engine.completeTask(run, "task-baseline");
  const ids = [...inputs.source.manifest.map(item => item.artifactId), inputs.requirementsArtifactId, inputs.designArtifactId, inputs.ruleProfileArtifactId, inputs.buildContextArtifactId, inputs.compileCommandsArtifactId, "prompt-v1"];
  return ai.beginAttempt(run, taskId, inputs, author, { roleBindings, artifacts: artifacts(ids) });
}
function recordSynthetic(run, version) {
  const attempt = ai.getActiveAttempt(run, taskId), contract = run.definitionSnapshot.tasks.find(item => item.id === taskId).executionContract;
  const results = { "static-analysis": "static-v" + version, "boundary-check": "boundary-v" + version, "ai-review": "ai-output-v" + version };
  const resultIds = Object.values(results), at = attempt.entryDecision.evaluatedAt;
  const toolInvocations = Object.keys(results).map(toolId => {
    const invocationId = toolId + "-attempt-" + attempt.ordinal;
    const request = { toolId, invocationId, attemptId: attempt.attemptId, inputDigest: attempt.inputDigest, artifactIds: toolId === "ai-review" ? [...attempt.evidenceRefs, results["static-analysis"], results["boundary-check"]] : [...attempt.evidenceRefs], profileId: "synthetic-fixture" };
    return { invocationId, attemptId: attempt.attemptId, stepId: contract.steps.find(step => step.toolId === toolId).stepId, toolId, adapterVersion: "1.0.0", idempotencyKey: invocationId, executorActorId: "demo-runner", request, requestDigest: digest(request), status: "succeeded", startedAt: at, finishedAt: at, resultArtifactId: results[toolId], error: null, simulation: true, provenance: { implementation: "offline-fixture-import", version: "1", executionClaim: "synthetic-no-tool-executed" } };
  });
  const previous = run.governance.attempts.filter(item => item.taskId === taskId && item.ordinal < attempt.ordinal);
  run = ai.recordResult(run, taskId, { output: read("fixtures/results/v" + version + "/ai-output.json"), artifacts: artifacts(resultIds), evidenceRefs: previous.flatMap(item => item.evidenceRefs), toolInvocations }, author);
  const firstAttempt = run.governance.attempts.find(item => item.taskId === taskId);
  const dispositions = read("human-dispositions-v" + version + ".json").map(item => ({ ...item, originAttemptId: firstAttempt.attemptId }));
  run = ai.recordDispositions(run, taskId, dispositions, reviewer);
  run = tickRequired(run, taskId, reviewer);
  return ai.validateAttempt(run, taskId, reviewer);
}

let run = engine.startInstance(definition, "임베디드 동료 검토 — 합성 증거 실증");
run = prepare(run, 1); run = recordSynthetic(run, 1);
const first = ai.getActiveAttempt(run, taskId);
assert.equal(first.validations.find(item => item.gateId === "G-BOUNDARY").result, "fail");
assert.equal(first.validations.find(item => item.gateId === "G-FINDINGS").result, "fail");
assert.throws(() => ai.decideApproval(run, taskId, "approved", reviewer, "실패 무시"));
run = ai.decideApproval(run, taskId, "changes_requested", reviewer, "F-001 경계 초과를 수정하고 새 기준선으로 재검토합니다.");
assert.throws(() => engine.resetTask(run, "task-baseline", "task"), error => error.code === "IMPACT_REQUIRES_DOWNSTREAM");
run = engine.resetTask(run, "task-baseline", "downstream");
run = prepare(run, 2); run = recordSynthetic(run, 2);
const second = ai.getActiveAttempt(run, taskId);
const failed = second.validations.filter(item => item.result !== "pass");
assert.equal(failed.length, 0, JSON.stringify(failed, null, 2));
run = ai.decideApproval(run, taskId, "approved", reviewer, "수정된 합성 기준선과 검토 근거의 일치를 확인했습니다. 실제 제품 승인이 아닙니다.");
run = engine.completeTask(run, taskId);
assert.equal(run.tasks.find(task => task.taskId === taskId).status, "completed");
assert.equal(run.tasks.find(task => task.taskId === "task-unit-test").status, "ready");
assert.equal(run.governance.attempts[0].state, "rejected");
assert.equal(run.governance.attempts[1].state, "accepted");

const summary = {
  simulation: true,
  executionClaim: "No compiler, static analyzer, model or real unit test was executed.",
  attempts: run.governance.attempts.map(attempt => ({ ordinal: attempt.ordinal, state: attempt.state, failedGates: attempt.validations.filter(item => item.result !== "pass").map(item => item.gateId) })),
  reviewStatus: run.tasks.find(task => task.taskId === taskId).status,
  nextTaskStatus: run.tasks.find(task => task.taskId === "task-unit-test").status,
  evidenceArtifacts: run.governance.artifacts.length,
  preservedAttempts: run.governance.attempts.length,
  preservedRuntimeSnapshots: run.governance.archivedTasks.length
};
console.log(JSON.stringify(process.argv.includes("--json") ? run : summary, null, 2));
