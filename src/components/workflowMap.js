import { escapeHtml, taskSchedule } from "../utils/html.js";

const labels={blocked:"진입 대기",ready:"수행 가능",in_progress:"진행 중",completed:"완료"};
const priorities={low:"낮음",medium:"보통",high:"높음",critical:"긴급"};
const CARD_WIDTH=230, CARD_HEIGHT=142, ENDPOINT_OFFSET=20;

export function workflowMap(workflow,instance=null,selected=null,expandedIds=[],zoom=1,selectedConnection=null,canvasHeight){
 if(!workflow||!workflow.tasks.length)return `<div class="empty"><span>◇</span><strong>아직 Task가 없습니다</strong><p>첫 Task를 추가해 흐름을 만들어 보세요.</p></div>`;
 const width=Math.max(1100,...workflow.tasks.map(task=>task.position.x+CARD_WIDTH+180));
 const height=Math.max(620,...workflow.tasks.map(task=>task.position.y+CARD_HEIGHT+(expandedIds.includes(task.id)?task.subtasks.length*44+70:80)));
 const paths=workflow.tasks.flatMap(task=>task.dependencies.map(parentId=>connectionPath(workflow,parentId,task.id,selectedConnection))).join("");
 const endpoints=!instance&&selectedConnection?connectionEndpoints(workflow,selectedConnection):"";
 const inspector=!instance&&selectedConnection?connectionInspector(workflow,selectedConnection):"";
 return `<div class="map-frame" style="--canvas-height:${canvasHeight ?? 760}px"><div class="mindmap-wrap free-canvas-wrap" data-zoom-area><div class="map-zoom-controls"><button data-action="map-zoom-out" title="축소">−</button><strong>${Math.round(zoom*100)}%</strong><button data-action="map-zoom-in" title="확대">＋</button><i></i><button class="zoom-text" data-action="map-zoom-reset">100%</button><button class="zoom-text" data-action="map-zoom-fit">화면 맞춤</button></div>${inspector}<div class="workflow-canvas" data-workflow-canvas style="--map-zoom:${zoom};width:${width}px;height:${height}px"><svg class="connection-layer" width="${width}" height="${height}" aria-label="Task 연결선"><defs><marker id="arrow" markerWidth="9" markerHeight="9" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z"></path></marker></defs>${paths}${endpoints}</svg>${workflow.tasks.map((task,index)=>taskNode(task,workflow,instance,selected,expandedIds,index)).join("")}</div></div><div class="canvas-resize-handle" data-map-resize role="separator" tabindex="0" aria-orientation="horizontal" aria-label="캔버스 높이 조절" aria-valuemin="420" aria-valuemax="1500" aria-valuenow="${canvasHeight ?? 760}" title="아래쪽 테두리를 드래그해 높이 조절"></div></div>`;
}

function connectionPath(workflow,fromId,toId,selectedConnection){
 const from=workflow.tasks.find(task=>task.id===fromId),to=workflow.tasks.find(task=>task.id===toId);
 if(!from||!to)return "";
 const selected=selectedConnection&&selectedConnection.from===fromId&&selectedConnection.to===toId;
 const path=pathData(from.position,to.position);
 return `<path class="connection-hitarea" data-connection data-action="select-connection" data-from="${fromId}" data-to="${toId}" d="${path}"><title>${escapeHtml(from.title)} → ${escapeHtml(to.title)} · 클릭하여 조정</title></path><path class="task-connection ${(to.optionalDependencies||[]).includes(fromId)?"optional":""} ${selected?"selected":""}" data-connection data-action="select-connection" data-from="${fromId}" data-to="${toId}" d="${path}" marker-end="url(#arrow)" tabindex="0"><title>${escapeHtml(from.title)} → ${escapeHtml(to.title)} · 클릭하여 조정</title></path>`;
}

function connectionEndpoints(workflow,connection){
 const from=workflow.tasks.find(task=>task.id===connection.from),to=workflow.tasks.find(task=>task.id===connection.to);
 if(!from||!to)return "";
 const { source, destination } = connectionRoute(from.position, to.position);
 return `<g class="connection-endpoints"><circle class="connection-endpoint source" data-reconnect-end="source" data-from="${from.id}" data-to="${to.id}" cx="${source.x}" cy="${source.y}" r="11"><title>출발 Task 변경 · 다른 Task 영역에 놓기</title></circle><circle class="connection-endpoint destination" data-reconnect-end="destination" data-from="${from.id}" data-to="${to.id}" cx="${destination.x}" cy="${destination.y}" r="11"><title>도착 Task 변경 · 다른 Task 영역에 놓기</title></circle></g>`;
}

function connectionInspector(workflow,connection){
 const from=workflow.tasks.find(task=>task.id===connection.from),to=workflow.tasks.find(task=>task.id===connection.to);
 if(!from||!to)return "";
 return `<div class="connection-inspector"><span class="connection-swatch">↗</span><div><small>SELECTED CONNECTION</small><strong>${escapeHtml(from.title)} <b>→</b> ${escapeHtml(to.title)}</strong><p>파란 원형 끝점을 원하는 Task 카드나 포트로 드래그하세요.</p></div><button class="connection-type" data-action="toggle-connection-required" data-from="${from.id}" data-to="${to.id}" title="실선: 선행 완료 필수 / 점선: 완료 무관">${(to.optionalDependencies||[]).includes(from.id)?"점선 · 비필수":"실선 · 필수"}</button><button data-action="delete-connection" data-from="${from.id}" data-to="${to.id}" title="연결 삭제">⌫</button><button data-action="clear-connection-selection" title="선택 해제">×</button></div>`;
}

export function connectionRoute(from, to) {
 const a = { width: CARD_WIDTH, height: CARD_HEIGHT, ...from };
 const b = { width: CARD_WIDTH, height: CARD_HEIGHT, ...to };
 const dx = (b.x + b.width / 2) - (a.x + a.width / 2);
 const dy = (b.y + b.height / 2) - (a.y + a.height / 2);
 const gapX = Math.abs(dx) - (a.width + b.width) / 2;
 const gapY = Math.abs(dy) - (a.height + b.height) / 2;
 const vertical = gapY > gapX;
 const direction = (vertical ? dy : dx) < 0 ? -1 : 1;
 const anchor = (box, side) => vertical
  ? { x: box.x + (side > 0 ? box.bottomAnchor ?? box.width / 2 : box.width / 2), y: box.y + (side > 0 ? box.height : 0) }
  : { x: box.x + (side > 0 ? box.width : 0), y: box.y + box.height / 2 };
 const start = anchor(a, direction);
 const end = anchor(b, -direction);
 const gap = vertical ? gapY : gapX;
 const bend = Math.max(8, gap * .4);
 const offset = Math.min(ENDPOINT_OFFSET, Math.max(5, gap / 3));
 const move = (point, distance) => ({
  x: point.x + (vertical ? 0 : direction * distance),
  y: point.y + (vertical ? direction * distance : 0)
 });
 const control1 = move(start, bend);
 const control2 = move(end, -bend);
 return {
  path: `M ${start.x} ${start.y} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${end.x} ${end.y}`,
  source: move(start, offset),
  destination: move(end, -offset)
 };
}

export function pathData(from, to) {
 return connectionRoute(from, to).path;
}

function taskNode(task,workflow,instance,selected,expandedIds,index){
 const run=instance&&instance.tasks.find(item=>item.taskId===task.id),status=run?run.status:"definition";
 const deps=task.dependencies.map(id=>{const parent=workflow.tasks.find(item=>item.id===id);return parent&&parent.title+((task.optionalDependencies||[]).includes(id)?" (비필수)":"")}).filter(Boolean);
 const expanded=expandedIds.includes(task.id),subtaskState=id=>{const value=run&&run.subtasks.find(item=>item.itemId===id);return value&&value.completed};
 return `<div class="canvas-task-group ${selected===task.id?"selected":""}" data-task-card data-task-id="${task.id}" style="left:${task.position.x}px;top:${task.position.y}px">${instance?"":`<button class="connection-handle input" data-connect-input data-task-id="${task.id}" title="여기에 연결"></button><button class="connection-handle output" data-connect-output data-task-id="${task.id}" title="드래그하여 Task 연결">＋</button>`}<button class="flow-node canvas-node ${status} priority-${task.priority}" data-action="select-task" data-task-id="${task.id}"><div class="node-top"><span class="task-kind">TASK ${String(index+1).padStart(2,"0")}</span>${run?`<span class="status-pill ${status}">${labels[status]}</span>`:`<span class="priority-badge">${priorities[task.priority]}</span>`}</div><strong>${escapeHtml(task.title)}<small class="task-schedule">${escapeHtml(taskSchedule(task))}</small></strong><span class="assignee">${escapeHtml(task.assignee)}</span><span class="dependency-label">${deps.length?`← ${escapeHtml(deps.join(", "))}`:"⚡ 시작 Task"}</span><div class="node-checks"><span>${task.subtasks.filter(item=>run?.subtasks.some(value=>value.itemId===item.id&&value.completed)).length}/${task.subtasks.length} subtask · ${task.checklist.filter(item=>run?.checklist.some(value=>value.itemId===item.id&&value.checked)).length}/${task.checklist.length} check</span></div></button>${task.subtasks.length?`<button class="subtask-toggle ${expanded?"open":""}" data-action="toggle-map-subtasks" data-task-id="${task.id}"><span>${expanded?"−":"＋"}</span> Subtask ${task.subtasks.length}개 ${expanded?"접기":"보기"}</button>`:""}${expanded?`<div class="map-subtasks">${task.subtasks.map((sub,subIndex)=>`<div class="subtask-grid-row ${subtaskState(sub.id)?"done":""}"><span class="elbow"><i></i><b>›</b></span><div class="map-subtask"><i>${subIndex+1}</i><span>${escapeHtml(sub.title)}</span>${sub.required?"<em>필수</em>":""}</div></div>`).join("")}</div>`:""}</div>`;
}
