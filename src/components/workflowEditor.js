import { escapeHtml, taskSchedule } from "../utils/html.js";
import { workflowMap } from "./workflowMap.js";

export function renderWorkflowEditor(state,ui){
 const wf=state.workflows.find(w=>w.id===state.selectedWorkflowId)||state.workflows[0];
 if(!wf)return `<section class="page workflow-page"><div class="empty"><strong>Workflow가 없습니다</strong><button class="primary" data-action="new-workflow">새 Workflow</button></div></section>`;
 const task=wf.tasks.find(t=>t.id===ui.selectedTaskId)||wf.tasks[0];
 const editing=wf.tasks.find(t=>t.id===ui.editingTaskId);
 return `<section class="page workflow-page"><div class="toolbar"><label>Workflow<select data-action="select-workflow">${state.workflows.map(w=>`<option value="${w.id}" ${w.id===wf.id?"selected":""}>${escapeHtml(w.name)}</option>`).join("")}</select></label><div class="toolbar-actions"><button class="secondary" data-action="import-workflow">⇩ Import</button><input class="visually-hidden" type="file" data-workflow-import accept="application/json,.json"><button class="secondary" data-action="export-workflow" data-workflow-id="${wf.id}">⇧ Export</button><button class="secondary" data-action="new-workflow">+ 새 Workflow</button><button class="primary" data-action="start-run" data-workflow-id="${wf.id}">▶ 실행 시작</button></div></div><div class="workspace canvas-workspace"><div class="canvas-panel"><div class="canvas-head"><div><span class="eyebrow">VERSION ${wf.version}</span><h2>${escapeHtml(wf.name)}</h2><p>${escapeHtml(wf.description||"설명을 입력해 주세요.")}</p><small class="drag-hint">빈 공간을 우클릭하여 Task를 추가할 수 있습니다. 화살표를 클릭하면 양 끝점을 바꿀 수 있고, Task 더블클릭 시 설정이 열립니다.</small></div><button type="button" class="secondary canvas-add-task" data-action="add-task">＋ Task 추가</button></div>${workflowMap(wf,null,task&&task.id,ui.expandedTaskIds,ui.mapZoom,ui.selectedConnection,ui.canvasHeight)}</div><aside class="detail-panel workflow-side">${workflowForm(wf)}${task?`<div class="selected-task-summary"><span class="eyebrow">SELECTED TASK</span><strong>${escapeHtml(task.title)}</strong><p>${escapeHtml(task.assignee)} · ${escapeHtml(task.priority)}</p><button class="secondary full" data-action="open-task-settings" data-task-id="${task.id}">Task 설정 열기</button></div>`:""}</aside></div><div class="workflow-footer"><button type="button" class="secondary danger" data-action="delete-workflow" data-workflow-id="${wf.id}">Delete Workflow</button></div>${editing?`<div class="modal-backdrop"><section class="task-modal" role="dialog" aria-modal="true" aria-label="Task 설정" data-action="modal-panel">${taskForm(editing,wf,true)}</section></div>`:""}</section>`;
}

function workflowForm(w){return `<div class="panel-title"><span class="eyebrow">WORKFLOW INFO</span><h3>기본 정보</h3></div><form data-form="workflow" data-workflow-id="${w.id}"><label>이름<input name="name" value="${escapeHtml(w.name)}" required></label><label>설명<textarea name="description">${escapeHtml(w.description)}</textarea></label><label>Owner<input name="owner" value="${escapeHtml(w.owner)}"></label><button class="primary full">저장</button></form>`;}
function itemsEditor(items,t,kind,scope){const sub=kind==="subtask";return `<div class="check-editor">${items.map(i=>`<div data-sort-row data-item-id="${i.id}" data-task-id="${t.id}" data-kind="${kind}" data-scope="${scope}"><span class="item-drag-handle" draggable="true" title="드래그하여 순서 변경" aria-label="드래그하여 순서 변경">⠿</span><input name="${sub?"subtask_text":"check_text"}_${i.id}" value="${escapeHtml(sub?i.title:i.text)}"><label class="mini-check"><input type="checkbox" name="${sub?"subtask_required":"check_required"}_${i.id}" ${i.required?"checked":""}>필수</label><button type="button" data-action="delete-${kind}" data-scope="${scope}" data-task-id="${t.id}" data-item-id="${i.id}">×</button></div>`).join("")}<button type="button" class="text-button" data-action="add-${kind}" data-scope="${scope}" data-task-id="${t.id}">+ ${sub?"Subtask":"체크 항목"}</button></div>`;}

export function taskForm(task, workflow, modal = false, scope = "definition") {
 const others = workflow.tasks.filter(item => task.dependencies.includes(item.id));
 const run = scope === "run";
 const priorities = [["low", "낮음"], ["medium", "보통"], ["high", "높음"], ["critical", "긴급"]];
 return `<div class="panel-title">
  <div><span class="eyebrow">${run ? "RUN WORKFLOW" : "ETVX TASK"}</span><h3>${escapeHtml(task.title)}${escapeHtml(taskSchedule(task))}</h3></div>
  <div class="panel-actions">
   <button class="secondary task-copy" data-action="duplicate-task" data-scope="${scope}" data-task-id="${task.id}" type="button">Task 복사</button>
   ${modal ? '<button class="icon-button" data-action="close-task-settings" type="button" aria-label="닫기">×</button>' : ""}
  </div>
 </div>
 ${run ? '<p class="run-edit-notice">이 변경은 현재 실행 건에만 반영되며 원본 Workflow 정의는 유지됩니다.</p>' : ""}
 <form data-form="task" data-scope="${scope}" data-task-id="${task.id}">
  <div class="field-row task-title-fields">
   <label>Task 이름<input name="title" value="${escapeHtml(task.title)}" required></label>
   <label>우선순위<select name="priority">${priorities.map(([key, label]) => `<option value="${key}" ${task.priority === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
  </div>
  <div class="field-row task-schedule-fields">
   <label class="task-assignee">담당자 / 역할<input name="assignee" value="${escapeHtml(task.assignee)}"></label>
   <label>예정 시작일<input type="date" name="plannedStart" value="${escapeHtml(task.plannedStart || "")}"></label>
   <label>예정 종료일<input type="date" name="plannedEnd" value="${escapeHtml(task.plannedEnd || "")}"></label>
  </div>
  <fieldset class="dependency-editor"><legend>선행 Task · 실선만 완료 필수</legend>${others.length?others.map(x=>`<div class="dependency-row"><label><input type="checkbox" name="dependencies" value="${x.id}" checked>${escapeHtml(x.title)}</label><label class="dependency-type"><input type="checkbox" name="optionalDependencies" value="${x.id}" ${(task.optionalDependencies||[]).includes(x.id)?"checked":""}>비필수 (점선)</label></div>`).join(""):`<small>연결된 선행 Task가 없습니다.</small>`}<p>왼쪽 체크 해제: 연결 제거. 비필수 체크: 선행 완료 없이 진입 가능. 새 연결은 캔버스에서 추가하세요.</p></fieldset>
  <label class="etvx"><b>E</b><span>Entry · 진입 기준</span><textarea name="entry">${escapeHtml(task.entry)}</textarea></label>
  <label class="etvx"><b>T</b><span>Task · 수행 내용</span><textarea name="instructions">${escapeHtml(task.instructions)}</textarea></label>
  <div class="etvx subtask-section"><b>S</b><span>Subtask · 세부 수행 업무</span>${itemsEditor(task.subtasks,task,"subtask",scope)}</div>
  <div class="etvx"><b>V</b><span>Validation · 체크리스트</span>${itemsEditor(task.checklist,task,"check",scope)}</div>
  <label class="etvx"><b>X</b><span>Exit · 완료 기준</span><textarea name="exit">${escapeHtml(task.exit)}</textarea></label>
  <label>Task 메모<textarea name="memo">${escapeHtml(task.memo || "")}</textarea></label>
  <div class="task-footer-actions">
   <button class="secondary danger" data-action="delete-task" data-scope="${scope}" data-task-id="${task.id}" type="button">Delete</button>
   <button class="primary" type="submit">${run ? "현재 실행 건에 반영" : "변경사항 저장"}</button>
  </div>
 </form>`;
}
