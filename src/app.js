import{captureScroll,restoreScroll}from"./utils/scrollPosition.js";
import{setupLocalAi}from"./components/localAi.js";
import{escapeHtml}from"./utils/html.js";
import{seedState}from"./data/seed.js";import{ApiRepository}from"./infrastructure/apiRepository.js";import{createChecklistItem,createSubtask,createTask,createWorkflow,duplicateTask,normalizeState,validateWorkflow}from"./domain/workflowModel.js";import{completeTask,reconcileInstanceStructure,resetTask,startInstance,startTask,toggleChecklist,toggleSubtask}from"./domain/workflowEngine.js";import{buildRunReport,cloneWorkflowAsTemplate,downloadText,parseWorkflow,safeFilename,serializeWorkflow}from"./services/workflowTransfer.js";import{connectionRoute}from"./components/workflowMap.js";import{renderLayout}from"./components/layout.js";import{renderDashboard}from"./components/dashboard.js";import{renderWorkflowEditor}from"./components/workflowEditor.js";import{renderRuns}from"./components/runView.js";
window.FlowlineCompatibility.markModuleLoaded();const repo=new ApiRepository(seedState);const root=document.querySelector("#app");window.FlowlineCompatibility.showStartupLoading();
Promise.all([repo.load(),fetch("/api/auth").then(r=>r.ok?r.json():{configured:false,user:null}).catch(()=>({configured:false,user:null}))]).then(async ([loadedState,auth])=>{let state=normalizeState(loadedState),ui={selectedTaskId:null,selectedConnection:null,editingTaskId:null,resetTaskId:null,templateRunId:null,runEditMode:false,drag:null,expandedTaskIds:[],mapZoom:.85};repo.save(state);
const NAME_KEY="flowline.displayName";
async function saveIdentity(name){
 if(repo.mode==="local"){auth.user={name:name.trim(),id:null,username:"",provider:"local"};return;}
 const response=await fetch("/api/auth/name",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name})});
 if(response.status===404||response.status===405)throw Error("실행 중인 서버에 이름 저장 기능이 없습니다. 서버를 종료한 뒤 수정된 프로젝트 폴더에서 python app.py로 다시 시작하고 Ctrl+F5를 눌러 주세요.");
 if(!(response.headers.get("content-type")||"").includes("application/json"))throw Error("서버가 예상하지 못한 응답을 반환했습니다. 서버 실행 창의 오류와 실행 폴더를 확인해 주세요.");
 const data=await response.json();if(!response.ok)throw Error(data.error||"이름 저장에 실패했습니다.");if(!data.user?.name)throw Error("서버 응답에 사용자 정보가 없습니다.");auth.user=data.user;
}
if(!auth.user||auth.user.provider==="local"){
 let saved;try{saved=localStorage.getItem(NAME_KEY);}catch{}
 if(saved){try{await saveIdentity(saved);}catch{auth.user=null;}}
}
ui.nameDialog=!auth.user;
setupLocalAi(root,()=>{
 const run=state.activeView==="runs"?selectedRun():null;
 const workflow=run?run.definitionSnapshot:state.activeView==="workflows"?selectedWorkflow():null;
 const task=workflow?.tasks.find(t=>t.id===ui.selectedTaskId)||(run?workflow.tasks.find(t=>run.tasks.some(r=>r.taskId===t.id&&["ready","in_progress"].includes(r.status))):null)||workflow?.tasks[0];
 if(!task)return null;
 return {runId:run?.id||null,workflowId:workflow.id,taskId:task.id,context:JSON.stringify({workflow:workflow.name,task:{title:task.title,entry:task.entry,instructions:task.instructions,exit:task.exit,subtasks:task.subtasks.map(t=>t.title),checklist:task.checklist.map(t=>t.text),memo:task.memo}},null,2)};
},(target,text)=>{
 const run=target.runId?state.instances.find(r=>r.id===target.runId):null;
 if(target.runId&&selectedRun()?.id!==target.runId)throw Error("원래 선택한 실행 건으로 돌아온 뒤 반영하세요.");
 const workflow=target.runId?run?.definitionSnapshot:state.workflows.find(w=>w.id===target.workflowId);
 const task=workflow?.tasks.find(t=>t.id===target.taskId);
 if(!task)throw Error("원래 Task가 삭제되어 반영할 수 없습니다.");
 syncOpenTaskForm();task.memo=(task.memo?task.memo+"\n\n":"")+text;
 workflow.updatedAt=new Date().toISOString();if(run)run.updatedAt=workflow.updatedAt;
 commit();
});
function sidebarActions() {
 const user = auth.user;
 const local = user?.provider === "local";
 const name = user ? user.name + (local ? "" : ` (@${user.username})`) : "사용자 이름 입력 필요";
 return `<div class="sidebar-actions">
  <button type="button" class="nav-item" data-action="open-local-ai">로컬 AI</button>
  <div class="sidebar-user"><span>${escapeHtml(name)}</span>
  ${local ? '<button type="button" data-action="change-name">이름 변경</button>' : user ? '<form method="post" action="/auth/logout"><button type="submit">로그아웃</button></form>' : ""}
  </div>
  ${auth.configured && (!user || local) ? '<a href="/auth/gitlab">GitLab 로그인</a>' : ""}
 </div>`;
}
function identityDialog() {
 if (!ui.nameDialog) return "";
 return `<div class="modal-backdrop identity-backdrop"><section class="task-modal identity-modal" role="dialog" aria-modal="true" aria-label="사용자 이름"><h2>사용자 이름</h2><p>체크리스트와 Subtask에 표시할 이름을 입력해 주세요.</p><form data-form="identity"><label>이름<input name="name" maxlength="80" required autocomplete="name" value="${escapeHtml(auth.user?.name || "")}"></label><small>이 브라우저에서 기억합니다. 공유 PC에서는 사용 전에 이름을 확인해 주세요.</small><p role="alert" class="identity-error"></p><button class="primary" type="submit">시작하기</button></form></section></div>`;
}
root.addEventListener("submit",async e=>{
 if(e.target.dataset.form!=="identity")return;
 e.preventDefault();e.stopImmediatePropagation();const form=e.target,button=form.querySelector("button");button.disabled=true;
 try{const name=String(new FormData(form).get("name")||"").trim();if(!name||name.length>80)throw Error("이름을 1~80자로 입력해 주세요.");await saveIdentity(name);try{localStorage.setItem(NAME_KEY,name);}catch{}ui.nameDialog=false;render();}
 catch(error){form.querySelector(".identity-error").textContent=error.message;button.disabled=false;}
});

const MAP_HEIGHT_KEY = "flowline.canvasHeight";
try {
 const savedHeight = Number(localStorage.getItem(MAP_HEIGHT_KEY));
 if (savedHeight >= 420 && savedHeight <= 1500) ui.canvasHeight = savedHeight;
} catch {}

function saveCanvasHeight() {
 try { localStorage.setItem(MAP_HEIGHT_KEY, String(ui.canvasHeight)); } catch {}
}

function resizeCanvas(handle, height) {
 const min = Number(handle.getAttribute("aria-valuemin"));
 const max = Number(handle.getAttribute("aria-valuemax"));
 ui.canvasHeight = Math.min(max, Math.max(min, Math.round(height)));
 handle.closest(".map-frame").style.setProperty("--canvas-height", `${ui.canvasHeight}px`);
 handle.setAttribute("aria-valuenow", ui.canvasHeight);
}

let canvasResize;
root.addEventListener("pointerdown", event => {
 const handle = event.target.closest("[data-map-resize]");
 if (!handle || event.button !== 0 || canvasResize) return;
 event.preventDefault();
 handle.focus({ preventScroll: true });
 handle.setPointerCapture(event.pointerId);
 canvasResize = { handle, pointerId: event.pointerId, startY: event.clientY,
  height: Number(handle.getAttribute("aria-valuenow")) };
});
root.addEventListener("pointermove", event => {
 if (canvasResize?.pointerId !== event.pointerId) return;
 resizeCanvas(canvasResize.handle, canvasResize.height + event.clientY - canvasResize.startY);
});
root.addEventListener("lostpointercapture", event => {
 if (canvasResize?.pointerId !== event.pointerId) return;
 canvasResize = null;
 if (ui.canvasHeight !== undefined) saveCanvasHeight();
});
root.addEventListener("keydown", event => {
 const handle = event.target.closest("[data-map-resize]");
 if (!handle || !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
 event.preventDefault();
 const current = Number(handle.getAttribute("aria-valuenow"));
 const height = event.key === "Home" ? Number(handle.getAttribute("aria-valuemin"))
  : event.key === "End" ? Number(handle.getAttribute("aria-valuemax"))
  : current + (event.key === "ArrowUp" ? -20 : 20);
 resizeCanvas(handle, height);
 saveCanvasHeight();
});

function addTask(position) {
 if (!structureEditing()) return;
 const workflow = selectedWorkflow();
 const last = workflow.tasks.at(-1);
 const task = createTask({
  title: `Task ${workflow.tasks.length + 1}`,
  dependencies: last ? [last.id] : [],
  position: position || (last ? { x: last.position.x + 310, y: last.position.y } : { x: 80, y: 90 }),
  checklist: [createChecklistItem("완료 기준을 확인했다")]
 });
 workflow.tasks.push(task);
 workflow.updatedAt = new Date().toISOString();
 ui.selectedTaskId = task.id;
 ui.editingTaskId = task.id;
 ui.selectedConnection = null;
 if (state.activeView === "runs") reconcileSelectedRun(`실행 중 “${task.title}” Task를 추가했습니다.`);
 commit();
}

function canvasPoint(event, canvas) {
 const rect = canvas.getBoundingClientRect();
 return { x: (event.clientX - rect.left) / ui.mapZoom, y: (event.clientY - rect.top) / ui.mapZoom };
}

function closeCanvasMenu() {
 root.querySelector(".canvas-context-menu")?.remove();
}

function canvasBackground(target) {
 const area = target.closest("[data-zoom-area]");
 if (!area || target.closest("[data-task-card], [data-connection], [data-reconnect-end], .map-zoom-controls, .connection-inspector")) return null;
 return area;
}

let canvasPan;
let suppressPanClick = false;
root.addEventListener("pointerdown", event => {
 suppressPanClick = false;
 if (event.pointerType !== "mouse" || event.button !== 0 || canvasPan) return;
 const area = canvasBackground(event.target);
 if (!area) return;
 // A scrollbar or the canvas frame itself should retain its native behavior.
 const bounds = area.getBoundingClientRect();
 const x = event.clientX - bounds.left - area.clientLeft;
 const y = event.clientY - bounds.top - area.clientTop;
 if (x < 0 || y < 0 || x >= area.clientWidth || y >= area.clientHeight) return;
 canvasPan = {
  area, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
  left: area.scrollLeft, top: area.scrollTop, moved: false
 };
});
document.addEventListener("pointermove", event => {
 const pan = canvasPan;
 if (!pan || pan.pointerId !== event.pointerId) return;
 if (!pan.area.isConnected) { finishCanvasPan(event); return; }
 const dx = event.clientX - pan.x, dy = event.clientY - pan.y;
 if (!pan.moved) {
  if (Math.hypot(dx, dy) < 4) return;
  pan.moved = true;
  pan.area.setPointerCapture(event.pointerId);
  pan.area.classList.add("canvas-panning");
 }
 pan.area.scrollLeft = pan.left - dx;
 pan.area.scrollTop = pan.top - dy;
});
function finishCanvasPan(event) {
 if (canvasPan?.pointerId !== event.pointerId) return;
 canvasPan.area.classList.remove("canvas-panning");
 suppressPanClick = event.type === "pointerup" && canvasPan.moved;
 canvasPan = null;
}
document.addEventListener("pointerup", finishCanvasPan);
document.addEventListener("pointercancel", finishCanvasPan);
root.addEventListener("lostpointercapture", finishCanvasPan);

root.addEventListener("contextmenu", event => {
 const area = canvasBackground(event.target);
 const canvas = area?.querySelector("[data-workflow-canvas]");
 if (!canvas || !structureEditing()) return;
 event.preventDefault();
 closeCanvasMenu();
 const point = canvasPoint(event, canvas);
 const menu = document.createElement("button");
 menu.type = "button";
 menu.className = "secondary canvas-context-menu";
 menu.textContent = "＋ 이 위치에 Task 추가";
 root.append(menu);
 menu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - menu.offsetWidth - 8))}px`;
 menu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - menu.offsetHeight - 8))}px`;
 menu.focus({ preventScroll: true });
 menu.addEventListener("click", () => addTask({
  x: Math.max(16, Math.round(point.x)),
  y: Math.max(16, Math.round(point.y))
 }));
});
document.addEventListener("pointerdown", event => {
 if (!event.target.closest(".canvas-context-menu")) closeCanvasMenu();
});
document.addEventListener("scroll", closeCanvasMenu, true);
document.addEventListener("keydown", event => {
 if (event.key !== "Escape") return;
 closeCanvasMenu();
 if (ui.deleteWorkflowId) { ui.deleteWorkflowId = null; render(); }
});

let renderedContext=null;
function render(){
 const context=[state.activeView,state.selectedWorkflowId,state.selectedInstanceId].join("|");
 const scroll=renderedContext===context?captureScroll(root):null;
 const content=state.activeView==="dashboard"?renderDashboard(state):state.activeView==="workflows"?renderWorkflowEditor(state,ui):renderRuns(state,ui);
 root.innerHTML=renderLayout(state,content,sidebarActions())+startRunDialog()+deleteWorkflowDialog()+identityDialog();
 updateConnectionPaths();
 if(scroll)restoreScroll(root,scroll);
 renderedContext=context;
}

function startRunDialog(){
 const workflow=state.workflows.find(w=>w.id===ui.startRunWorkflowId);if(!workflow)return "";
 return '<div class="modal-backdrop"><section class="task-modal identity-modal" role="dialog" aria-modal="true" aria-label="Workflow 실행 시작"><h2>Workflow 실행 시작</h2><form data-form="start-run"><label>실행 건 이름<input name="name" required maxlength="200" value="'+escapeHtml(workflow.name+' · '+new Date().toLocaleDateString("ko-KR"))+'"></label><div class="reset-actions"><button type="button" class="secondary" data-action="cancel-start-run">취소</button><button class="primary" type="submit">실행 시작</button></div></form></section></div>';
}

function deleteWorkflowDialog() {
 const workflow = state.workflows.find(item => item.id === ui.deleteWorkflowId);
 if (!workflow) return "";
 return `<div class="modal-backdrop"><section class="reset-modal" role="dialog" aria-modal="true" aria-labelledby="delete-workflow-title">
 <h2 id="delete-workflow-title">Delete Workflow</h2>
 <p>“${escapeHtml(workflow.name)}” Workflow 정의를 삭제할까요?</p>
 <p class="reset-warning">기존 실행 기록은 계속 볼 수 있습니다.</p>
 <div class="reset-actions"><button type="button" class="secondary" data-action="cancel-delete-workflow">취소</button><button type="button" class="reset-confirm" data-action="confirm-delete-workflow">Delete Workflow</button></div>
 </section></div>`;
}
root.addEventListener("submit",e=>{
 if(e.target.dataset.form!=="start-run")return;
 e.preventDefault();e.stopImmediatePropagation();
 try{
  const workflow=state.workflows.find(w=>w.id===ui.startRunWorkflowId);if(!workflow)throw Error("Workflow를 찾을 수 없습니다.");
  const errors=validateWorkflow(workflow);if(errors.length)throw Error(errors[0]);
  const name=String(new FormData(e.target).get("name")||"").trim();if(!name)throw Error("실행 건 이름을 입력해 주세요.");
  const run=startInstance(workflow,name);state.instances.unshift(run);state.selectedInstanceId=run.id;state.activeView="runs";ui.startRunWorkflowId=null;ui.selectedTaskId=null;ui.runEditMode=false;commit();
 }catch(error){toast(error.message,"error");}
});
let itemDrag = null;
root.addEventListener("dragstart", e => {
 const handle=e.target.closest(".item-drag-handle");if(!handle)return;
 const row=handle.closest("[data-sort-row]");itemDrag={...row.dataset};
 e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",row.dataset.itemId);
 row.classList.add("item-dragging");
});
root.addEventListener("dragover", e => {
 const row=e.target.closest("[data-sort-row]");
 if(!row||!itemDrag||row.dataset.taskId!==itemDrag.taskId||row.dataset.kind!==itemDrag.kind||row.dataset.scope!==itemDrag.scope)return;
 e.preventDefault();e.dataTransfer.dropEffect="move";
 root.querySelectorAll(".item-drop-target").forEach(x=>x.classList.remove("item-drop-target"));row.classList.add("item-drop-target");
});
root.addEventListener("drop", e => {
 const row=e.target.closest("[data-sort-row]"),drag=itemDrag;
 if(!row||!drag||row.dataset.taskId!==drag.taskId||row.dataset.kind!==drag.kind||row.dataset.scope!==drag.scope)return;
 e.preventDefault();itemDrag=null;
 if(row.dataset.itemId===drag.itemId){row.classList.remove("item-drop-target","item-dragging");return;}
 try {
  syncOpenTaskForm();const task=taskForScope(drag.scope,drag.taskId),items=drag.kind==="subtask"?task.subtasks:task.checklist;
  const from=items.findIndex(x=>x.id===drag.itemId);if(from<0)return;
  const to=items.findIndex(x=>x.id===row.dataset.itemId);if(to<0)return;
  const [item]=items.splice(from,1);items.splice(to,0,item);
  if(drag.scope==="run")reconcileSelectedRun(`“${task.title}”의 ${drag.kind==="subtask"?"Subtask":"체크리스트"} 순서를 변경했습니다.`);
  commit();
 } catch(error){toast(error.message,"error");}
});
root.addEventListener("dragend",()=>{itemDrag=null;root.querySelectorAll(".item-drop-target,.item-dragging").forEach(x=>x.classList.remove("item-drop-target","item-dragging"));});
function commit(){repo.save(state);render()}function toast(msg,kind="info"){const e=document.querySelector("#toast");e.textContent=msg;e.className=`toast show ${kind}`;setTimeout(()=>e.className="toast",2500)}
root.addEventListener("click",e=>{
 if (suppressPanClick && e.detail > 0) {
  suppressPanClick = false;
  return;
 }
 const t=e.target.closest("[data-action]");
 if (!t) {
  if (ui.selectedConnection && canvasBackground(e.target)) {
   ui.selectedConnection=null;
   render();
  }
  return;
 }
 const a=t.dataset.action;try{if(a==="change-name"){ui.nameDialog=true;render();return;}
 if(a==="modal-panel")return
 if(a==="navigate"){state.activeView=t.dataset.view;ui.selectedTaskId=null;ui.selectedConnection=null;ui.editingTaskId=null;ui.runEditMode=false;commit()}
 if(a==="select-task"){clearTimeout(ui.clickTimer);ui.clickTimer=setTimeout(()=>{ui.selectedTaskId=t.dataset.taskId;ui.selectedConnection=null;render()},220);return}
 if(a==="duplicate-task"){syncOpenTaskForm();const runScope=t.dataset.scope==="run",w=runScope?selectedRun().definitionSnapshot:selectedWorkflow(),source=w.tasks.find(x=>x.id===t.dataset.taskId);if(!source)throw Error("복사할 Task가 없습니다.");const copy=duplicateTask(source);w.tasks.push(copy);w.updatedAt=new Date().toISOString();if(runScope)reconcileSelectedRun("Task를 복사했습니다.");ui.selectedTaskId=copy.id;ui.editingTaskId=copy.id;ui.selectedConnection=null;commit();toast("Task를 복사했습니다. 완료 상태는 복사하지 않습니다.","success");return}
 if(a==="toggle-connection-required"){if(!structureEditing())return;const task=selectedWorkflow().tasks.find(x=>x.id===t.dataset.to),from=t.dataset.from;if(!task?.dependencies.includes(from))return;const optional=task.optionalDependencies||[];task.optionalDependencies=optional.includes(from)?optional.filter(id=>id!==from):[...optional,from];selectedWorkflow().updatedAt=new Date().toISOString();if(state.activeView==="runs")reconcileSelectedRun("선행 완료 필수 여부를 변경했습니다.");commit();return}
 if(a==="select-connection"){ui.selectedConnection={from:t.dataset.from,to:t.dataset.to};render();return}
 if(a==="clear-connection-selection"){ui.selectedConnection=null;render();return}
 if(a==="delete-connection"){if(confirm("이 Task 연결을 삭제할까요?")){removeConnection(t.dataset.from,t.dataset.to);if(state.activeView==="runs")reconcileSelectedRun("실행 중 Task 연결을 삭제했습니다.");ui.selectedConnection=null;commit();toast("Task 연결을 삭제했습니다.","success")}return}
 if(a==="toggle-run-edit"){ui.runEditMode=!ui.runEditMode;ui.selectedConnection=null;ui.editingTaskId=null;render();return}
 if(a==="open-task-settings"){ui.selectedTaskId=t.dataset.taskId;ui.editingTaskId=t.dataset.taskId;render()}
 if(a==="close-task-settings"){ui.editingTaskId=null;render()}
 if(a==="open-reset-dialog"){ui.resetTaskId=t.dataset.taskId;render()}
 if(a==="close-reset-dialog"){ui.resetTaskId=null;render()}
 if(a==="open-template-dialog"){ui.templateRunId=selectedRun()?.id||null;render();return}
 if(a==="close-template-dialog"){ui.templateRunId=null;render();return}
 if(a==="toggle-map-subtasks"){const id=t.dataset.taskId;ui.expandedTaskIds=ui.expandedTaskIds.includes(id)?ui.expandedTaskIds.filter(item=>item!==id):[...ui.expandedTaskIds,id];render()}
 if(a==="map-zoom-in")setMapZoom(ui.mapZoom+.1)
 if(a==="map-zoom-out")setMapZoom(ui.mapZoom-.1)
 if(a==="map-zoom-reset")setMapZoom(1)
 if(a==="map-zoom-fit"){const wrap=t.closest("[data-zoom-area]"),canvas=wrap.querySelector("[data-workflow-canvas]");setMapZoom(Math.min((wrap.clientWidth-24)/canvas.offsetWidth,(wrap.clientHeight-60)/canvas.offsetHeight))}
 if(a==="import-workflow"){root.querySelector("[data-workflow-import]")?.click();return}
 if(a==="export-workflow"){const workflow=state.workflows.find(item=>item.id===t.dataset.workflowId);downloadText(`${safeFilename(workflow.name)}.flowline.json`,serializeWorkflow(workflow));toast("Workflow JSON을 다운로드했습니다.","success");return}
 if(a==="download-run-report"){const run=selectedRun();downloadText(`${safeFilename(run.name)}_report.html`,buildRunReport(run),"text/html;charset=utf-8");toast("실행 현황 리포트를 다운로드했습니다.","success");return}
 if(a==="new-workflow"){const w=createWorkflow({name:`새 Workflow ${state.workflows.length+1}`});state.workflows.push(w);state.selectedWorkflowId=w.id;ui.selectedTaskId=null;commit()}
 if(a==="add-task"){addTask();return}
 if(a==="add-check"){syncOpenTaskForm();const task=taskForScope(t.dataset.scope,t.dataset.taskId);task.checklist.push(createChecklistItem("새 확인 항목"));if(t.dataset.scope==="run")reconcileSelectedRun(`“${task.title}”에 체크 항목을 추가했습니다.`);commit()}
 if(a==="delete-check"){syncOpenTaskForm();const task=taskForScope(t.dataset.scope,t.dataset.taskId);task.checklist=task.checklist.filter(i=>i.id!==t.dataset.itemId);if(t.dataset.scope==="run")reconcileSelectedRun(`“${task.title}”의 체크 항목을 삭제했습니다.`);commit()}
 if(a==="add-subtask"){syncOpenTaskForm();const task=taskForScope(t.dataset.scope,t.dataset.taskId);task.subtasks.push(createSubtask());if(t.dataset.scope==="run")reconcileSelectedRun(`“${task.title}”에 Subtask를 추가했습니다.`);commit()}
 if(a==="delete-subtask"){syncOpenTaskForm();const task=taskForScope(t.dataset.scope,t.dataset.taskId);task.subtasks=task.subtasks.filter(i=>i.id!==t.dataset.itemId);if(t.dataset.scope==="run")reconcileSelectedRun(`“${task.title}”의 Subtask를 삭제했습니다.`);commit()}
 if(a==="delete-task"){if(!confirm("이 Task를 삭제할까요?"))return;const runScope=t.dataset.scope==="run",w=runScope?selectedRun().definitionSnapshot:selectedWorkflow();if(w.tasks.length===1)throw Error("마지막 Task는 삭제할 수 없습니다.");const title=w.tasks.find(x=>x.id===t.dataset.taskId)?.title||"Task";w.tasks=w.tasks.filter(x=>x.id!==t.dataset.taskId);w.tasks.forEach(x=>{x.dependencies=x.dependencies.filter(id=>id!==t.dataset.taskId);x.optionalDependencies=(x.optionalDependencies||[]).filter(id=>id!==t.dataset.taskId)});if(runScope)reconcileSelectedRun(`실행 중 “${title}” Task를 삭제했습니다.`);ui.selectedTaskId=null;ui.selectedConnection=null;ui.editingTaskId=null;commit()}
 if(a==="delete-workflow"){
  ui.deleteWorkflowId=t.dataset.workflowId;render();root.querySelector('[data-action="cancel-delete-workflow"]')?.focus();return;
 }
 if(a==="cancel-delete-workflow"){ui.deleteWorkflowId=null;render();return}
 if(a==="confirm-delete-workflow"){
  state.workflows=state.workflows.filter(w=>w.id!==ui.deleteWorkflowId);
  ui.deleteWorkflowId=null;state.selectedWorkflowId=state.workflows[0]?.id||null;
  ui.selectedTaskId=null;ui.editingTaskId=null;ui.selectedConnection=null;commit();return;
 }
 if(a==="start-run"){const w=state.workflows.find(w=>w.id===t.dataset.workflowId),errors=validateWorkflow(w);if(errors.length)throw Error(errors[0]);ui.startRunWorkflowId=w.id;render();root.querySelector("form[data-form=start-run] input")?.focus();return}
 if(a==="cancel-start-run"){ui.startRunWorkflowId=null;render();return}
 if(a==="open-run"){state.selectedInstanceId=t.dataset.runId;state.activeView="runs";ui.selectedTaskId=null;ui.runEditMode=false;commit()}
 if(a==="start-task")updateRun(r=>startTask(r,t.dataset.taskId));if(a==="toggle-check")updateRun(r=>toggleChecklist(r,t.dataset.taskId,t.dataset.itemId,auth.user));if(a==="complete-task")updateRun(r=>completeTask(r,t.dataset.taskId));
 if(a==="toggle-subtask")updateRun(r=>toggleSubtask(r,t.dataset.taskId,t.dataset.itemId,auth.user));
}catch(err){toast(err.message,"error")}});
root.addEventListener("change",e=>{const a=e.target.dataset.action;if(a==="select-workflow"){state.selectedWorkflowId=e.target.value;ui.selectedTaskId=null;ui.selectedConnection=null;commit()}if(a==="select-run"){state.selectedInstanceId=e.target.value;ui.selectedTaskId=null;ui.selectedConnection=null;ui.editingTaskId=null;ui.runEditMode=false;commit()}});
root.addEventListener("change",async e=>{const input=e.target.closest("[data-workflow-import]");if(!input?.files?.[0])return;try{const workflow=parseWorkflow(await input.files[0].text()),errors=validateWorkflow(workflow);if(errors.length)throw Error(errors[0]);state.workflows.push(workflow);state.selectedWorkflowId=workflow.id;ui.selectedTaskId=workflow.tasks[0]?.id||null;ui.selectedConnection=null;commit();setTimeout(()=>toast("Workflow JSON을 가져왔습니다.","success"),0)}catch(error){toast(error.message,"error")}finally{input.value=""}});
root.addEventListener("submit",e=>{if(e.target.getAttribute("action")==="/auth/logout")return;e.preventDefault();const f=e.target,d=new FormData(f);if(f.dataset.form==="task-memo"){const run=selectedRun(),task=run.definitionSnapshot.tasks.find(item=>item.id===f.dataset.taskId);task.memo=String(d.get("memo")||"").trim();run.updatedAt=new Date().toISOString();commit();setTimeout(()=>toast("메모를 저장했습니다.","success"),0);return}if(f.dataset.form==="save-run-template"){const run=state.instances.find(item=>item.id===ui.templateRunId)||selectedRun(),workflow=cloneWorkflowAsTemplate(run.definitionSnapshot,String(d.get("name")||""));workflow.description=String(d.get("description")||workflow.description).trim();state.workflows.push(workflow);state.selectedWorkflowId=workflow.id;state.activeView="workflows";ui.templateRunId=null;ui.runEditMode=false;ui.selectedTaskId=workflow.tasks[0]?.id||null;ui.selectedConnection=null;commit();setTimeout(()=>toast("현재 실행본을 Workflow 템플릿으로 저장했습니다.","success"),0);return}if(f.dataset.form==="reset-task"){const index=state.instances.findIndex(item=>item.id===state.selectedInstanceId);state.instances[index]=resetTask(state.instances[index],f.dataset.taskId,d.get("resetScope"));ui.resetTaskId=null;commit();setTimeout(()=>toast("선택한 범위의 Task를 Reset했습니다.","success"),0);return}if(f.dataset.form==="workflow"){const w=state.workflows.find(w=>w.id===f.dataset.workflowId);w.name=d.get("name").trim();w.description=d.get("description").trim();w.owner=d.get("owner").trim();w.updatedAt=new Date().toISOString()}if(f.dataset.form==="task"){const runScope=f.dataset.scope==="run",w=runScope?selectedRun().definitionSnapshot:selectedWorkflow(),t=w.tasks.find(t=>t.id===f.dataset.taskId),before=structuredClone(t);writeTaskFromForm(t,d);const errors=validateWorkflow(w).filter(message=>message.includes("순환")||message.includes("선행 Task 연결"));if(errors.length){Object.assign(t,before);throw Error(errors[0])}w.updatedAt=new Date().toISOString();if(runScope)reconcileSelectedRun(`실행 중 “${t.title}” Task 절차를 수정했습니다.`);ui.editingTaskId=null}commit();setTimeout(()=>toast("서버에 저장했습니다.","success"),0)});
root.addEventListener("dblclick",e=>{const connection=e.target.closest("[data-connection]");if(connection&&structureEditing()){const from=connection.dataset.from,to=connection.dataset.to;if(confirm("이 Task 연결을 삭제할까요?")){removeConnection(from,to);if(state.activeView==="runs")reconcileSelectedRun("실행 중 Task 연결을 삭제했습니다.");ui.selectedConnection=null;commit();toast("Task 연결을 삭제했습니다.","success")}return}const card=e.target.closest("[data-task-card]");if(card&&structureEditing()&&!e.target.closest(".connection-handle")){clearTimeout(ui.clickTimer);ui.selectedTaskId=card.dataset.taskId;ui.editingTaskId=card.dataset.taskId;render()}});
root.addEventListener("mousedown",e=>{const endpoint=e.target.closest("[data-reconnect-end]");if(e.button!==0||!endpoint||!structureEditing())return;e.preventDefault();e.stopPropagation();const workflow=selectedWorkflow(),from=workflow.tasks.find(item=>item.id===endpoint.dataset.from),to=workflow.tasks.find(item=>item.id===endpoint.dataset.to),canvas=root.querySelector("[data-workflow-canvas]"),svg=canvas.querySelector(".connection-layer"),preview=document.createElementNS("http://www.w3.org/2000/svg","path");preview.setAttribute("class","preview-connection reconnect-preview");preview.setAttribute("marker-end","url(#arrow)");svg.append(preview);ui.reconnectDrag={end:endpoint.dataset.reconnectEnd,fromId:from.id,toId:to.id,from,to,canvas,preview,hover:null};document.body.classList.add("connecting","reconnecting")});
root.addEventListener("mousedown",e=>{const handle=e.target.closest("[data-connect-output]");if(e.button!==0||!handle||!structureEditing())return;e.preventDefault();e.stopPropagation();const workflow=selectedWorkflow(),from=workflow.tasks.find(item=>item.id===handle.dataset.taskId),canvas=root.querySelector("[data-workflow-canvas]"),svg=canvas.querySelector(".connection-layer"),preview=document.createElementNS("http://www.w3.org/2000/svg","path");preview.setAttribute("class","preview-connection");preview.setAttribute("marker-end","url(#arrow)");svg.append(preview);ui.connectionDrag={fromId:from.id,from,canvas,preview,hover:null};document.body.classList.add("connecting")});
root.addEventListener("mousedown",e=>{const card=e.target.closest("[data-task-card]");if(e.button!==0||!card||!structureEditing()||e.target.closest(".subtask-toggle,.connection-handle"))return;e.preventDefault();const task=selectedWorkflow().tasks.find(item=>item.id===card.dataset.taskId);ui.drag={id:task.id,startX:e.clientX,startY:e.clientY,origin:{...task.position},card,moved:false};card.classList.add("dragging")});
document.addEventListener("mousemove",e=>{if(!ui.drag)return;const dx=(e.clientX-ui.drag.startX)/ui.mapZoom,dy=(e.clientY-ui.drag.startY)/ui.mapZoom;if(Math.abs(dx)+Math.abs(dy)>3)ui.drag.moved=true;const task=selectedWorkflow().tasks.find(item=>item.id===ui.drag.id);task.position={x:Math.max(16,Math.round((ui.drag.origin.x+dx)/16)*16),y:Math.max(16,Math.round((ui.drag.origin.y+dy)/16)*16)};ui.drag.card.style.left=`${task.position.x}px`;ui.drag.card.style.top=`${task.position.y}px`;updateConnectionPaths(task.id)});
document.addEventListener("mousemove", e => {
 const drag = ui.reconnectDrag;
 if (!drag) return;
 const target = reconnectDropTarget(e.clientX, e.clientY, drag.end);
 const boxes = canvasTaskBoxes(drag.canvas);
 const cursor = { ...canvasPoint(e, drag.canvas), width: 0, height: 0 };
 const moving = boxes.get(target?.dataset.taskId) || cursor;
 const from = drag.end === "source" ? moving : boxes.get(drag.fromId);
 const to = drag.end === "destination" ? moving : boxes.get(drag.toId);
 if (from && to) drag.preview.setAttribute("d", connectionRoute(from, to).path);
 if (drag.hover !== target) drag.hover?.classList.remove("connection-hover");
 drag.hover = target;
 target?.classList.add("connection-hover");
});
document.addEventListener("mousemove", e => {
 const drag = ui.connectionDrag;
 if (!drag) return;
 const target = reconnectDropTarget(e.clientX, e.clientY, "destination");
 const boxes = canvasTaskBoxes(drag.canvas);
 const cursor = { ...canvasPoint(e, drag.canvas), width: 0, height: 0 };
 const source = boxes.get(drag.fromId);
 if (source) drag.preview.setAttribute("d", connectionRoute(source, boxes.get(target?.dataset.taskId) || cursor).path);
 if (drag.hover !== target) drag.hover?.classList.remove("connection-hover");
 drag.hover = target;
 if (target?.dataset.taskId !== drag.fromId) target?.classList.add("connection-hover");
});
document.addEventListener("mouseup",()=>{if(!ui.drag)return;ui.drag.card.classList.remove("dragging");const moved=ui.drag.moved;ui.drag=null;if(moved){commit();setTimeout(()=>toast("Task 위치를 서버에 저장했습니다.","success"),0)}});
document.addEventListener("mouseup",e=>{if(!ui.reconnectDrag)return;const drag=ui.reconnectDrag,target=reconnectDropTarget(e.clientX,e.clientY,drag.end);drag.hover?.classList.remove("connection-hover");drag.preview.remove();document.body.classList.remove("connecting","reconnecting");ui.reconnectDrag=null;if(!target)return;const targetId=target.dataset.taskId,newFrom=drag.end==="source"?targetId:drag.fromId,newTo=drag.end==="destination"?targetId:drag.toId;if(newFrom===drag.fromId&&newTo===drag.toId)return;if(newFrom===newTo){toast("Task를 자기 자신과 연결할 수 없습니다.","error");return}const workflow=selectedWorkflow(),snapshot=new Map(workflow.tasks.map(task=>[task.id,{dependencies:[...task.dependencies],optionalDependencies:[...(task.optionalDependencies||[])]}])),oldTarget=workflow.tasks.find(task=>task.id===drag.toId),newTarget=workflow.tasks.find(task=>task.id===newTo);if(!oldTarget||!newTarget)return;const wasOptional=(oldTarget.optionalDependencies||[]).includes(drag.fromId);oldTarget.dependencies=oldTarget.dependencies.filter(id=>id!==drag.fromId);oldTarget.optionalDependencies=(oldTarget.optionalDependencies||[]).filter(id=>id!==drag.fromId);const merged=newTarget.dependencies.includes(newFrom);if(!merged){newTarget.dependencies.push(newFrom);if(wasOptional)newTarget.optionalDependencies=[...(newTarget.optionalDependencies||[]),newFrom];}if(validateWorkflow(workflow).some(message=>message.includes("순환"))){restoreDependencies(workflow,snapshot);toast("순환 연결은 만들 수 없습니다.","error");return}if(state.activeView==="runs")reconcileSelectedRun("실행 중 Task 연결 관계를 변경했습니다.");ui.selectedConnection={from:newFrom,to:newTo};commit();toast(merged?"기존 연결과 병합하고 원래 화살표를 이동했습니다.":`${drag.end==="source"?"출발":"도착"} Task를 변경했습니다.`,"success")});
document.addEventListener("mouseup",e=>{if(!ui.connectionDrag)return;const drag=ui.connectionDrag,target=reconnectDropTarget(e.clientX,e.clientY,"destination");drag.hover?.classList.remove("connection-hover");drag.preview.remove();document.body.classList.remove("connecting");ui.connectionDrag=null;if(!target||target.dataset.taskId===drag.fromId)return;const workflow=selectedWorkflow(),task=workflow.tasks.find(item=>item.id===target.dataset.taskId);if(task.dependencies.includes(drag.fromId)){toast("이미 연결된 Task입니다.","error");return}task.dependencies.push(drag.fromId);if(validateWorkflow(workflow).some(message=>message.includes("순환"))){task.dependencies=task.dependencies.filter(id=>id!==drag.fromId);toast("순환 연결은 만들 수 없습니다.","error");return}if(state.activeView==="runs")reconcileSelectedRun("실행 중 Task 연결을 추가했습니다.");ui.selectedConnection={from:drag.fromId,to:task.id};commit();toast("Task 연결을 저장했습니다.","success")});
root.addEventListener("wheel", event => {
 const overCanvas = event.target.closest("[data-zoom-area]");
 if ((!overCanvas && !event.target.closest(".workflow-page .detail-panel")) || !event.deltaY || !event.cancelable) return;
 if (event.ctrlKey && !overCanvas) return;
 event.preventDefault();
 if (event.ctrlKey) {
  setMapZoom(ui.mapZoom + (event.deltaY < 0 ? .1 : -.1));
  return;
 }
 const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
 window.scrollBy({ top: event.deltaY * unit, behavior: "instant" });
}, { passive: false });
function canvasTaskBoxes(canvas) {
 return new Map([...canvas.querySelectorAll("[data-task-card]")].map(card => {
  const node = card.querySelector(".canvas-node");
  const width = node.offsetWidth;
  return [card.dataset.taskId, {
   x: card.offsetLeft, y: card.offsetTop, width, height: node.offsetHeight,
   bottomAnchor: card.querySelector(".subtask-toggle") ? width - 8 : width / 2
  }];
 }));
}

function updateConnectionPaths(taskId) {
 const canvas = root.querySelector("[data-workflow-canvas]");
 if (!canvas) return;
 const boxes = canvasTaskBoxes(canvas);
 const routes = new Map();
 for (const element of canvas.querySelectorAll("[data-connection], [data-reconnect-end]")) {
  const { from, to, reconnectEnd } = element.dataset;
  if (taskId && from !== taskId && to !== taskId) continue;
  if (!boxes.has(from) || !boxes.has(to)) continue;
  const key = JSON.stringify([from, to]);
  if (!routes.has(key)) routes.set(key, connectionRoute(boxes.get(from), boxes.get(to)));
  const route = routes.get(key);
  if (reconnectEnd) {
   const handle = route[reconnectEnd];
   element.setAttribute("cx", handle.x);
   element.setAttribute("cy", handle.y);
  } else {
   element.setAttribute("d", route.path);
  }
 }
}
function reconnectDropTarget(x, y, end) {
 const element = document.elementFromPoint(x, y);
 const port = end === "source" ? "[data-connect-output]" : "[data-connect-input]";
 return element?.closest(port) || element?.closest("[data-task-card]") || null;
}
function removeConnection(fromId,toId){const task=selectedWorkflow()?.tasks.find(item=>item.id===toId);if(task){task.dependencies=task.dependencies.filter(id=>id!==fromId);task.optionalDependencies=(task.optionalDependencies||[]).filter(id=>id!==fromId)}}
function restoreDependencies(workflow,snapshot){workflow.tasks.forEach(task=>{const old=snapshot.get(task.id);task.dependencies=[...(old?.dependencies||[])];task.optionalDependencies=[...(old?.optionalDependencies||[])]})}
function writeTaskFromForm(task,data){const start=String(data.get("plannedStart")||""),end=String(data.get("plannedEnd")||"");if(start&&end&&start>end)throw Error("예정 종료일은 시작일 이후여야 합니다.");task.plannedStart=start;task.plannedEnd=end;task.memo=String(data.get("memo")||"").trim();task.title=String(data.get("title")||task.title).trim();task.assignee=String(data.get("assignee")||"").trim()||"미지정";task.priority=data.get("priority")||"medium";task.dependencies=data.getAll("dependencies").filter(id=>id!==task.id);task.optionalDependencies=data.getAll("optionalDependencies").filter(id=>task.dependencies.includes(id));task.entry=String(data.get("entry")||"").trim();task.instructions=String(data.get("instructions")||"").trim();task.exit=String(data.get("exit")||"").trim();task.subtasks.forEach(item=>{item.title=String(data.get(`subtask_text_${item.id}`)||item.title).trim();item.required=data.has(`subtask_required_${item.id}`)});task.checklist.forEach(item=>{item.text=String(data.get(`check_text_${item.id}`)||item.text).trim();item.required=data.has(`check_required_${item.id}`)})}
function syncOpenTaskForm(){const form=root.querySelector('form[data-form="task"]');if(!form)return;const task=taskForScope(form.dataset.scope,form.dataset.taskId);if(task)writeTaskFromForm(task,new FormData(form))}
function taskForScope(scope,taskId){const workflow=scope==="run"?selectedRun()?.definitionSnapshot:selectedWorkflow();return workflow?.tasks.find(task=>task.id===taskId)}
function selectedRun(){return state.instances.find(item=>item.id===state.selectedInstanceId)||state.instances[0]}
function reconcileSelectedRun(message){const index=state.instances.findIndex(item=>item.id===selectedRun()?.id);if(index>=0)state.instances[index]=reconcileInstanceStructure(state.instances[index],message)}
function structureEditing(){return state.activeView==="workflows"||(state.activeView==="runs"&&ui.runEditMode)}
function setMapZoom(value){ui.mapZoom=Math.min(1.6,Math.max(.4,Math.round(value*10)/10));render()}function selectedWorkflow(){if(state.activeView==="runs"&&ui.runEditMode)return selectedRun()?.definitionSnapshot;return state.workflows.find(w=>w.id===state.selectedWorkflowId)||state.workflows[0]}function updateRun(fn){const i=state.instances.findIndex(x=>x.id===state.selectedInstanceId);state.instances[i]=fn(state.instances[i]);commit()}render();window.FlowlineCompatibility.markStartupComplete();
}).catch(error=>window.FlowlineCompatibility.showStartupError(error));
