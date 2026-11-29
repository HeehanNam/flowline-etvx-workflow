const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadModules}=require('./helpers/loadModules.cjs');
const modules=loadModules(['services/workflowStructure','data/developmentTemplates','domain/workflowModel']);
const structure=modules['services/workflowStructure'];
const make=()=>structuredClone(modules['data/developmentTemplates'].getDevelopmentTemplates()[0].workflow);
const validate=modules['domain/workflowModel'].validateWorkflow;

test('removing a catalogue prerequisite updates generated bindings and permits a standalone start',()=>{
  const w=make(),removed=w.tasks[0].id;
  structure.assertTaskCanBeRemoved(w,removed);
  w.tasks=w.tasks.filter(task=>task.id!==removed);
  w.tasks.forEach(task=>task.dependencies=task.dependencies.filter(id=>id!==removed));
  structure.synchronizeGeneratedBindings(w);
  assert.equal(w.tasks[0].executionContract.inputBindings.length,0);
  assert.equal(validate(w).length,0);
});

test('graph changes update generated bindings without overwriting custom pointers',()=>{
  const w=make(),task=w.tasks[2],parent=w.tasks[0];
  task.dependencies=[parent.id];structure.synchronizeGeneratedBindings(w);
  assert.equal(task.executionContract.inputBindings[0].fromTaskId,parent.id);
  task.executionContract.inputBindings[0].inputPointer='/custom';
  const previous=JSON.stringify(task.executionContract.inputBindings);
  task.dependencies=[];structure.synchronizeGeneratedBindings(w);
  assert.equal(JSON.stringify(task.executionContract.inputBindings),previous);
  assert.ok(validate(w).some(message=>message.includes('입력 바인딩')));
  assert.throws(()=>structure.assertTaskCanBeRemoved(w,parent.id),/입력 바인딩/);
});

test('workflow validation reports missing binding/rework targets and v1 contracts before execution',()=>{
  const w=make();w.schemaVersion=1;
  w.tasks[1].executionContract.inputBindings[0].fromTaskId='missing';
  w.tasks[0].executionContract.reworkPolicy.targetTaskId='missing';
  const errors=validate(w);
  assert.ok(errors.some(message=>message.includes('schemaVersion 2')));
  assert.ok(errors.some(message=>message.includes('입력 바인딩 Task가 존재')));
  assert.ok(errors.some(message=>message.includes('재작업 대상 Task')));
});
