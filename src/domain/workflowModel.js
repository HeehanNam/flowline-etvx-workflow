import { createId } from "../utils/id.js";
import { validateExecutionContract } from "./aiNativeEngine.js";

export function createWorkflow(input = {}) {
  const now = new Date().toISOString();
  return {
    id: createId("wf"),
    name: input.name && input.name.trim() || "새 Workflow",
    description: input.description && input.description.trim() || "",
    owner: input.owner && input.owner.trim() || "",
    version: 1,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
    tasks: [],
    ...(input.templateSource ? { templateSource: structuredClone(input.templateSource) } : {})
  };
}

export function createTask(input = {}) {
  return {
    id: createId("task"),
    title: input.title && input.title.trim() || "새 업무",
    assignee: input.assignee && input.assignee.trim() || "미지정",
    entry: input.entry && input.entry.trim() || "선행 업무 완료",
    instructions: input.instructions && input.instructions.trim() || "",
    exit: input.exit && input.exit.trim() || "필수 체크리스트 완료",
    plannedStart: input.plannedStart || "",
    plannedEnd: input.plannedEnd || "",
    memo: input.memo || "",
    priority: input.priority || "medium",
    dependencies: structuredClone(input.dependencies || []),
    position: structuredClone(input.position || null),
    subtasks: structuredClone(input.subtasks || []),
    checklist: structuredClone(input.checklist || []),
    ...Object.fromEntries(["planning", "workProducts", "collaboration", "exceptions", "executionContract"]
      .filter(key => Object.hasOwn(input, key)).map(key => [key, structuredClone(input[key])]))
  };
}

export function createChecklistItem(text = "", required = true) {
  return { id: createId("check"), text: text.trim() || "확인 항목", required };
}

export function createSubtask(title = "", required = true) {
  return { id: createId("subtask"), title: title.trim() || "새 Subtask", required };
}

export function normalizeState(state) {
  state.workflows = Array.isArray(state.workflows) ? state.workflows : [];
  state.instances = Array.isArray(state.instances) ? state.instances : [];
  function normalizeDefinition(workflow) {
    workflow.tasks = Array.isArray(workflow.tasks) ? workflow.tasks : [];
    workflow.tasks.forEach((task, index) => {
      task.plannedStart ||= ""; task.plannedEnd ||= ""; task.memo ||= "";
      task.priority ||= "medium";
      if (!Array.isArray(task.subtasks)) task.subtasks = [];
      if (!Array.isArray(task.checklist)) task.checklist = [];
      if (!Array.isArray(task.dependencies)) task.dependencies = index ? [workflow.tasks[index - 1].id] : [];
    });
    const levels = new Map();
    const visiting = new Set();
    const levelOf = task => {
      if (levels.has(task.id)) return levels.get(task.id);
      // Invalid imports must remain editable; validateWorkflow reports cycles.
      if (visiting.has(task.id)) return 0;
      visiting.add(task.id);
      const parents = (task.dependencies || []).map(id => workflow.tasks.find(item => item.id === id)).filter(Boolean);
      const value = parents.length ? Math.max(...parents.map(levelOf)) + 1 : 0;
      visiting.delete(task.id);
      levels.set(task.id, value); return value;
    };
    workflow.tasks.forEach(levelOf);
    workflow.tasks.forEach((task, index) => {
    if (!task.position) {
      const level = levels.get(task.id) || 0;
      const row = workflow.tasks.filter(item => levels.get(item.id) === level).indexOf(task);
      task.position = { x: 80 + level * 320, y: 90 + row * 220 };
    }
  });
  }
  state.workflows.forEach(normalizeDefinition);
  state.instances.forEach(instance => {
    if (!instance.definitionSnapshot) return;
    normalizeDefinition(instance.definitionSnapshot);
    instance.tasks = Array.isArray(instance.tasks) ? instance.tasks : [];
    instance.history = Array.isArray(instance.history) ? instance.history : [];
    instance.tasks.forEach(runTask => {
      const definition = instance.definitionSnapshot.tasks.find(task => task.id === runTask.taskId);
      if (!runTask.subtasks) runTask.subtasks = (definition?.subtasks || []).map(item => ({ itemId: item.id, completed: false }));
      if (!runTask.checklist) runTask.checklist = (definition?.checklist || []).map(item => ({ itemId: item.id, checked: false }));
    });
  });
  return state;
}

export function validateWorkflow(workflow) {
  const errors = [];
  if (!workflow || typeof workflow !== "object") return ["Workflow 정의가 필요합니다."];
  if (typeof workflow.name !== "string" || !workflow.name.trim()) errors.push("Workflow 이름이 필요합니다.");
  if (workflow.schemaVersion !== undefined && ![1, 2].includes(workflow.schemaVersion)) errors.push("지원하지 않는 Workflow 스키마 버전입니다. 원본 데이터를 유지한 채 실행을 중단합니다.");
  if (!Array.isArray(workflow.tasks) || !workflow.tasks.length) return [...errors, "최소 한 개의 Task가 필요합니다."];
  if (workflow.schemaVersion === 1 && workflow.tasks.some(task => task && Object.hasOwn(task, "executionContract"))) errors.push("AI 실행 계약을 사용하는 Workflow는 schemaVersion 2가 필요합니다.");
  const ids = new Set();
  workflow.tasks.forEach((task, index) => {
    if (!task || typeof task !== "object") { errors.push(`${index + 1}번 Task 형식이 유효하지 않습니다.`); return; }
    if (!task.id || ids.has(task.id)) errors.push(`${index + 1}번 Task의 ID가 없거나 중복됩니다.`);
    ids.add(task.id);
    if (typeof task.title !== "string" || !task.title.trim()) errors.push(`${index + 1}번 Task 이름이 필요합니다.`);
    if (!Array.isArray(task.checklist) || !task.checklist.length) errors.push(`${task.title}에 체크리스트가 필요합니다.`);
    for (const field of ["subtasks", "checklist"]) {
      if (!Array.isArray(task[field])) { errors.push(`${task.title}의 ${field} 형식이 유효하지 않습니다.`); continue; }
      const itemIds = new Set();
      for (const item of task[field]) {
        if (!item?.id || itemIds.has(item.id)) errors.push(`${task.title}의 ${field} ID가 없거나 중복됩니다.`);
        itemIds.add(item?.id);
      }
    }
    if (!Array.isArray(task.dependencies)) errors.push(`${task.title}의 선행 Task 형식이 유효하지 않습니다.`);
    if (task.planning?.estimatedHours !== undefined && (!Number.isFinite(task.planning.estimatedHours) || task.planning.estimatedHours < 0)) errors.push(`${task.title}의 예상 공수는 0 이상의 숫자여야 합니다.`);
    errors.push(...validateExecutionContract(task).map(message => `${task.title}: ${message}`));
  });
  workflow.tasks.filter(Boolean).forEach(task => (Array.isArray(task.dependencies) ? task.dependencies : []).forEach(id => {
    if (!ids.has(id)) errors.push(`${task.title}의 선행 Task 연결이 유효하지 않습니다.`);
  }));
  workflow.tasks.filter(Boolean).forEach(task => {
    const contract = task.executionContract;
    if (!contract || typeof contract !== "object") return;
    for (const binding of (Array.isArray(contract.inputBindings) ? contract.inputBindings : [])) {
      if (!ids.has(binding?.fromTaskId)) errors.push(`${task.title}의 입력 바인딩 Task가 존재하지 않습니다.`);
      else if (!(Array.isArray(task.dependencies) ? task.dependencies : []).includes(binding.fromTaskId)) errors.push(`${task.title}의 입력 바인딩 Task를 선행 Task로 연결해 주세요.`);
    }
    if (contract.reworkPolicy?.targetTaskId && !ids.has(contract.reworkPolicy.targetTaskId)) errors.push(`${task.title}의 재작업 대상 Task가 존재하지 않습니다.`);
  });
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const task = workflow.tasks.find(item => item.id === id);
    if (task && Array.isArray(task.dependencies) && task.dependencies.some(visit)) return true;
    visiting.delete(id); visited.add(id); return false;
  }
  if (workflow.tasks.some(task => task && visit(task.id))) errors.push("Task 연결에 순환 관계가 있습니다. 선행 관계를 확인해 주세요.");
  return errors;
}
