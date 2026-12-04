const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const urls = new Map();
function moduleUrl(file) {
  file = path.resolve(__dirname, '../src', file);
  if (urls.has(file)) return urls.get(file);
  let source = fs.readFileSync(file, 'utf8');
  source = source.replace(/from\s*["']([^"']+)["']/g, (_, name) => 'from "' + moduleUrl(path.resolve(path.dirname(file), name)) + '"');
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  urls.set(file, url); return url;
}
const modules = Promise.all(['domain/workflowModel.js', 'domain/workflowEngine.js', 'services/workflowTransfer.js', 'components/workflowMap.js', 'components/workflowEditor.js'].map(file => import(moduleUrl(file))));
function fixture(model) {
  const a = model.createTask({title:'A', position:{x:80,y:90}});
  const b = model.createTask({title:'B', position:{x:400,y:90}, dependencies:[a.id], optionalDependencies:[a.id]});
  const c = model.createTask({title:'C', position:{x:720,y:90}, dependencies:[a.id,b.id], optionalDependencies:[b.id]});
  return {...model.createWorkflow({name:'test'}),tasks:[a,b,c]};
}
test('connection direction and handles follow the card edges in all four directions', async () => {
  const [, , , { connectionRoute }] = await modules;
  const source = { x: 200, y: 200, width: 230, height: 170 };
  const right = connectionRoute(source, { ...source, x: 550 });
  const left = connectionRoute(source, { ...source, x: -150 });
  const down = connectionRoute(source, { ...source, y: 500 });
  const up = connectionRoute(source, { ...source, y: -100 });
  assert.match(right.path, /^M 430 285 .* 550 285$/);
  assert.match(left.path, /^M 200 285 .* 80 285$/);
  assert.match(down.path, /^M 315 370 .* 315 500$/);
  assert.match(up.path, /^M 315 200 .* 315 70$/);
  assert.deepEqual(down.source, { x: 315, y: 390 });
  assert.deepEqual(down.destination, { x: 315, y: 480 });
});

test('design exposes the height control, header add action and lower delete action', async () => {
  const [model, , , , { renderWorkflowEditor }] = await modules;
  const workflow = fixture(model);
  const html = renderWorkflowEditor({ workflows: [workflow] }, {
    expandedTaskIds: [], mapZoom: 1, canvasHeight: 930
  });
  assert.match(html, /class="canvas-add-task|class="secondary canvas-add-task" data-action="add-task"/);
  assert.match(html, /data-map-resize role="separator"[^>]+aria-valuemin="420" aria-valuemax="1500" aria-valuenow="930"/);
  assert.match(html, /class="workflow-footer"><button[^>]+data-action="delete-workflow"[^>]+>Delete Workflow/);
});

test('Task settings group the requested fields and put actions in their new positions', async () => {
  const [model, , , , { taskForm }] = await modules;
  const workflow = fixture(model);
  for (const scope of ['definition', 'run']) {
    const html = taskForm(workflow.tasks[0], workflow, true, scope);
    assert.match(html, /task-title-fields">\s*<label>[^<]*<input name="title"[^>]*><\/label>\s*<label>[^<]*<select name="priority"/);
    assert.match(html, /task-schedule-fields">\s*<label[^>]+>[^<]*<input name="assignee"[^>]*><\/label>\s*<label>[^<]*<input[^>]*name="plannedStart"[^>]*><\/label>\s*<label>[^<]*<input[^>]*name="plannedEnd"/);
    assert.ok(html.indexOf('data-action="duplicate-task"') < html.indexOf('data-action="close-task-settings"'));
    assert.match(html, /name="exit"[\s\S]*name="memo"[\s\S]*task-footer-actions">\s*<button[^>]*data-action="delete-task"[^>]*>Delete<\/button>/);
  }
});

test('copy has fresh IDs and independent nested data, but preserves task content', async () => {
  const [m] = await modules;
  const source = m.createTask({title:'Original',memo:'memo',plannedStart:'2026-10-30',dependencies:['p'],optionalDependencies:['p'],subtasks:[m.createSubtask('sub')],checklist:[m.createChecklistItem('check')]});
  source.entry='';
  const copy = m.duplicateTask(source);
  assert.notEqual(copy.id,source.id); assert.equal(copy.entry,'');
  assert.equal(copy.memo,source.memo); assert.equal(copy.plannedStart,source.plannedStart);
  assert.notEqual(copy.subtasks[0].id,source.subtasks[0].id);
  assert.notEqual(copy.checklist[0].id,source.checklist[0].id);
  copy.dependencies.push('other'); copy.subtasks[0].title='changed';
  assert.deepEqual(source.dependencies,['p']); assert.equal(source.subtasks[0].title,'sub');
});
test('dashed links do not block, mixed links wait only for required predecessors', async () => {
  const [m,e] = await modules, w=fixture(m);
  let run=e.startInstance(w,'run');
  assert.deepEqual(run.tasks.map(t=>t.status),['ready','ready','blocked']);
  run=e.completeTask(run,w.tasks[0].id);
  assert.equal(run.tasks[2].status,'ready');
  assert.equal(run.tasks[1].status,'ready');
});
test('legacy links remain required and editing optionality recalculates runtime', async () => {
  const [m,e] = await modules, w=fixture(m);
  delete w.tasks[1].optionalDependencies;
  let run=e.startInstance(w,'run'); assert.equal(run.tasks[1].status,'blocked');
  run.definitionSnapshot.tasks[1].optionalDependencies=[w.tasks[0].id];
  run=e.reconcileInstanceStructure(run); assert.equal(run.tasks[1].status,'ready');
  run.definitionSnapshot.tasks[1].optionalDependencies=[];
  run=e.reconcileInstanceStructure(run); assert.equal(run.tasks[1].status,'blocked');
});
test('downstream reset ignores optional-only successors', async () => {
  const [m,e] = await modules, w=fixture(m);
  let run=e.startInstance(w,'run');
  run=e.completeTask(run,w.tasks[1].id); run=e.completeTask(run,w.tasks[0].id);
  run=e.resetTask(run,w.tasks[0].id,'downstream');
  assert.equal(run.tasks[1].status,'completed'); assert.equal(run.tasks[2].status,'blocked');
});
test('template import remaps optional links along with regular links', async () => {
  const [m,,transfer] = await modules, w=fixture(m);
  const copy=transfer.parseWorkflow(transfer.serializeWorkflow(w));
  assert.deepEqual(copy.tasks[1].optionalDependencies,[copy.tasks[0].id]);
  assert.deepEqual(copy.tasks[2].optionalDependencies,[copy.tasks[1].id]);
});
test('map renders dashed lines and settings expose copy and optional controls', async () => {
  const [m,,,map,editor] = await modules, w=fixture(m), b=w.tasks[1];
  const html=map.workflowMap(w,null,b.id,[],1,{from:w.tasks[0].id,to:b.id});
  assert.match(html,/task-connection optional/); assert.match(html,/toggle-connection-required/);
  const form=editor.taskForm(b,w,true);
  assert.match(form,/duplicate-task/); assert.match(form,/name="optionalDependencies"/);
});
