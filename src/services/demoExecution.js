import { getActiveAttempt, getSuggestedInputs, recordResult } from "../domain/aiNativeEngine.js";

// Demonstration only: this module never contacts a model or executes external tools.
export function createDemoInput(instance, taskId, actor) {
  return getSuggestedInputs(instance, taskId, actor);
}

export function createDemoResult(instance, taskId, outcome = "pass") {
  const task = instance.definitionSnapshot.tasks.find(item => item.id === taskId);
  const attempt = getActiveAttempt(instance, taskId);
  if (!task || !attempt) throw new Error("입력과 역할을 준비하고 수행 회차를 먼저 시작해 주세요.");
  if ((instance.governance?.mode || "demonstration") !== "demonstration") {
    throw new Error("모의 초안은 실증 모드에서만 생성할 수 있습니다.");
  }
  if (task.executionContract?.outputSchemaRef !== "urn:flowline:schema:activity-output:1") {
    throw new Error("이 계약은 실제 수행 자료 또는 별도 모의 자료의 결과·증거 JSON을 등록해 주세요.");
  }
  if (!["pass", "changes_requested"].includes(outcome)) throw new Error("지원하지 않는 모의 초안 종류입니다.");
  const needsWork = outcome === "changes_requested";
  const products = Array.isArray(task.workProducts?.outputs) ? task.workProducts.outputs : [];
  const names = products.length ? products.map(item => item.name) : [task.title + " 결과 초안"];
  const evidenceRefs = Array.isArray(attempt.evidenceRefs) ? [...attempt.evidenceRefs] : [];
  const objective = attempt.inputs?.objective || task.executionContract.purpose || task.title;
  return {
    output: {
      schemaVersion: 1,
      simulation: true,
      summary: "[모의 초안] " + task.title + (needsWork ? " · 사람의 보완 검토가 필요한 예시" : " · 입력을 바탕으로 정리한 검토용 예시"),
      deliverables: names.map((title, index) => ({
        id: "demo-deliverable-" + (index + 1),
        title: String(title),
        content: "실증용 고정 예시입니다. 실제 AI 또는 도구를 실행하지 않았습니다.\n업무 목적: " + objective + "\n사람이 입력 자료, 판단 근거, 완료 기준을 확인하고 실제 산출물로 보완해야 합니다." + (needsWork ? "\n보완 필요: 입력 근거와 산출물의 연결을 추가 확인하세요." : ""),
        evidenceRefs: [...evidenceRefs]
      })),
      limitations: [
        "고정 규칙으로 생성한 모의 자료이며 실제 모델·외부 도구를 호출하지 않았습니다.",
        "이 결과만으로 업무 품질이나 요구사항 충족을 입증할 수 없습니다. 사람이 검토해야 합니다."
      ]
    },
    artifacts: [],
    evidenceRefs,
    toolInvocations: [],
    dispositions: []
  };
}

export function runDemo(instance, taskId, actor, outcome = "pass") {
  return recordResult(instance, taskId, createDemoResult(instance, taskId, outcome), actor);
}
