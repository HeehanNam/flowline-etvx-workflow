import { createId } from "../utils/id.js";
import { initializeGovernance, usesAiNative, validateExecutionContract, guardGovernedInteraction, completeGovernedTask, prepareGovernedReset, reconcileGovernance, auditGovernedMutation } from "./aiNativeEngine.js";
const now = () => new Date().toISOString();
const event = (type, message) => ({ id: createId("event"), at: now(), type, message });

export function startInstance(workflow, name) {
  workflow.tasks.forEach(task => { const errors = validateExecutionContract(task); if (errors.length) throw new Error(errors.join("\n")); });
  const createdAt = now();
  const instance = {
    id: createId("run"), workflowId: workflow.id, workflowVersion: workflow.version,
    name: name && name.trim() || `${workflow.name} 실행`, status: "active", createdAt,
    updatedAt: createdAt, completedAt: null, definitionSnapshot: structuredClone(workflow),
    tasks: workflow.tasks.map(task => ({ taskId: task.id, status: task.dependencies.length ? "blocked" : "ready", startedAt: null, completedAt: null, subtasks: task.subtasks.map(item => ({ itemId: item.id, completed: false })), checklist: task.checklist.map(item => ({ itemId: item.id, checked: false })) })),
    history: [event("instance_started", `“${workflow.name}” 실행을 시작했습니다.`)]
  };
  return initializeGovernance(instance);
}
export const getTaskDefinition = (instance, taskId) => instance.definitionSnapshot.tasks.find(t => t.id === taskId);
export function requiredChecksComplete(instance, taskId) {
  const runTask = instance.tasks.find(t => t.taskId === taskId);
  const definition = getTaskDefinition(instance, taskId);
  const checksDone = definition.checklist.filter(i => i.required).every(i => { const item = runTask.checklist.find(c => c.itemId === i.id); return item && item.checked; });
  const subtasksDone = definition.subtasks.filter(i => i.required).every(i => { const item = runTask.subtasks.find(c => c.itemId === i.id); return item && item.completed; });
  return checksDone && subtasksDone;
}
export function startTask(instance, taskId) {
  guardGovernedInteraction(instance, taskId);
  const next = structuredClone(instance), task = next.tasks.find(t => t.taskId === taskId);
  if (!task || task.status !== "ready") throw new Error("현재 시작할 수 없는 Task입니다.");
  task.status = "in_progress"; task.startedAt = now(); next.updatedAt = now();
  next.history.unshift(event("task_started", `“${getTaskDefinition(next, taskId).title}” 업무를 시작했습니다.`)); return auditGovernedMutation(next, "task_started", taskId);
}
export function toggleChecklist(instance, taskId, itemId, actor) {
  guardGovernedInteraction(instance, taskId);
  const next = structuredClone(instance), task = next.tasks.find(t => t.taskId === taskId);
  if (!task || !["ready", "in_progress"].includes(task.status)) throw new Error("현재 체크할 수 없는 Task입니다.");
  if (task.status === "ready") { task.status = "in_progress"; task.startedAt = now(); }
  const check = task.checklist.find(c => c.itemId === itemId);
  if (!actor) throw new Error("사용자 이름을 먼저 입력해 주세요.");
  check.checked = !check.checked; check.checkedBy = check.checked ? actor.name : null; check.checkedUserId = check.checked ? actor.id : null; check.checkedAt = check.checked ? now() : null; next.updatedAt = now();
  next.history.unshift(event("checklist_changed", actor.name + " · 체크리스트 " + (check.checked ? "체크" : "해제"))); return auditGovernedMutation(next, "checklist_changed", taskId, actor);
}
export function toggleSubtask(instance, taskId, itemId, actor) {
  guardGovernedInteraction(instance, taskId);
  if (!actor) throw new Error("사용자 이름을 먼저 입력해 주세요.");
  const next = structuredClone(instance), task = next.tasks.find(t => t.taskId === taskId);
  if (!task || !["ready", "in_progress"].includes(task.status)) throw new Error("현재 수행할 수 없는 Task입니다.");
  if (task.status === "ready") { task.status = "in_progress"; task.startedAt = now(); }
  const subtask = task.subtasks.find(item => item.itemId === itemId); subtask.completed = !subtask.completed;
  subtask.checkedBy = subtask.completed ? actor.name : null;
  subtask.checkedUserId = subtask.completed ? actor.id : null;
  subtask.checkedAt = subtask.completed ? now() : null;
  next.updatedAt = now();
  next.history.unshift(event("subtask_changed", actor.name + " · Subtask " + (subtask.completed ? "체크" : "해제"))); return auditGovernedMutation(next, "subtask_changed", taskId, actor);
}

function unlockEligibleTasks(instance) {
  instance.tasks.filter(task => task.status === "blocked").forEach(runTask => {
    const definition = getTaskDefinition(instance, runTask.taskId);
    const ready = definition.dependencies.every(id => { const task = instance.tasks.find(item => item.taskId === id); return task && task.status === "completed"; });
    if (ready) runTask.status = "ready";
  });
}
export function completeTask(instance, taskId) {
  if (!requiredChecksComplete(instance, taskId)) throw new Error("필수 체크리스트를 모두 완료해 주세요.");
  const next = usesAiNative(instance) ? completeGovernedTask(instance, taskId) : structuredClone(instance), index = next.tasks.findIndex(t => t.taskId === taskId), task = next.tasks[index];
  if (!task || !["ready", "in_progress"].includes(task.status)) throw new Error("현재 완료할 수 없는 Task입니다.");
  task.status = "completed"; if (!task.startedAt) task.startedAt = now(); task.completedAt = now();
  unlockEligibleTasks(next);
  if (next.tasks.every(item => item.status === "completed")) { next.status = "completed"; next.completedAt = now(); }
  next.updatedAt = now(); next.history.unshift(event("task_completed", `“${getTaskDefinition(next, taskId).title}” 업무를 완료했습니다.`)); return next;
}

function connectedTaskIds(instance, taskId) {
  const result = new Set([taskId]);
  let changed = true;
  while (changed) {
    changed = false;
    instance.definitionSnapshot.tasks.forEach(definition => {
      if (!result.has(definition.id) && definition.dependencies.some(id => result.has(id))) {
        result.add(definition.id); changed = true;
      }
    });
  }
  return result;
}

export function resetTask(instance, taskId, scope = "task") {
  if (!getTaskDefinition(instance, taskId)) throw new Error("Reset할 Task를 찾을 수 없습니다.");
  if (!["task", "downstream"].includes(scope)) throw new Error("유효하지 않은 Reset 범위입니다.");
  if (usesAiNative(instance)) return prepareGovernedReset(instance, taskId, scope);
  const next = structuredClone(instance);
  const targetIds = scope === "downstream" ? connectedTaskIds(next, taskId) : new Set([taskId]);
  next.tasks.filter(task => targetIds.has(task.taskId)).forEach(task => {
    task.checklist.forEach(item => { item.checked = false; item.checkedBy = null; item.checkedAt = null; item.checkedUserId = null; });
    task.subtasks.forEach(item => { item.completed = false; item.checkedBy = null; item.checkedUserId = null; item.checkedAt = null; item.checkedUsername = null; });
    task.startedAt = null;
    task.completedAt = null;
    task.status = "blocked";
  });
  next.tasks.filter(task => targetIds.has(task.taskId)).forEach(task => {
    const definition = getTaskDefinition(next, task.taskId);
    task.status = definition.dependencies.every(id => { const parent = next.tasks.find(item => item.taskId === id); return parent && parent.status === "completed"; }) ? "ready" : "blocked";
  });
  next.status = "active";
  next.completedAt = null;
  next.updatedAt = now();
  const title = getTaskDefinition(next, taskId).title;
  const range = scope === "downstream" ? `연결된 후속 Task 포함 ${targetIds.size}개` : "현재 Task만";
  next.history.unshift(event("task_reset", `“${title}”을(를) Reset했습니다. (${range})`));
  return next;
}

export function reconcileInstanceStructure(instance, message = "실행 중 Workflow 절차를 수정했습니다.") {
  const next = usesAiNative(instance) ? reconcileGovernance(instance) : structuredClone(instance);
  const previous = new Map(next.tasks.map(task => [task.taskId, task]));
  next.tasks = next.definitionSnapshot.tasks.map(definition => {
    const current = previous.get(definition.id);
    const task = current || { taskId: definition.id, status: "blocked", startedAt: null, completedAt: null, subtasks: [], checklist: [] };
    const subtaskState = new Map((task.subtasks || []).map(item => [item.itemId, item]));
    const checklistState = new Map((task.checklist || []).map(item => [item.itemId, item]));
    task.subtasks = definition.subtasks.map(item => ({ ...subtaskState.get(item.id), itemId: item.id, completed: subtaskState.get(item.id)?.completed || false }));
    task.checklist = definition.checklist.map(item => ({ ...checklistState.get(item.id), itemId: item.id, checked: checklistState.get(item.id)?.checked || false }));
    return task;
  });
  next.tasks.forEach(task => {
    if (task.status === "completed") return;
    const definition = getTaskDefinition(next, task.taskId);
    const eligible = definition.dependencies.every(id => { const parent = next.tasks.find(item => item.taskId === id); return parent && parent.status === "completed"; });
    if (!eligible) task.status = "blocked";
    else if (task.status !== "in_progress") task.status = "ready";
  });
  const allCompleted = next.tasks.length > 0 && next.tasks.every(task => task.status === "completed");
  next.status = allCompleted ? "completed" : "active";
  next.completedAt = allCompleted ? (next.completedAt || now()) : null;
  next.updatedAt = now();
  next.history.unshift(event("workflow_edited", message));
  return initializeGovernance(next);
}
export const progressOf = instance => instance.tasks.length ? Math.round(instance.tasks.filter(t => t.status === "completed").length / instance.tasks.length * 100) : 0;
