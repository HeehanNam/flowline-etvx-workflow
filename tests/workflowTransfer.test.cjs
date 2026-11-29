const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadModules}=require('./helpers/loadModules.cjs');
const modules=loadModules(['data/developmentTemplates','services/workflowTransfer','domain/workflowModel','domain/workflowEngine']);
const transfer=modules['services/workflowTransfer'];
const model=modules['domain/workflowModel'];
const source=modules['data/developmentTemplates'].getDevelopmentTemplates()[0].workflow;

test('template clone remaps task, subtask, binding pointers and rework references',()=>{
  const clone=transfer.cloneWorkflowAsTemplate(source);
  const oldIds=new Set(source.tasks.map(task=>task.id));
  assert.notEqual(source.id,clone.id);
  for(const task of clone.tasks){
    assert.ok(!oldIds.has(task.id));
    assert.ok(task.dependencies.every(id=>clone.tasks.some(item=>item.id===id)));
    assert.ok(clone.tasks.some(item=>item.id===task.executionContract.reworkPolicy.targetTaskId));
    for(const binding of task.executionContract.inputBindings){
      assert.ok(!oldIds.has(binding.fromTaskId));
      assert.equal(binding.inputPointer,'/context/upstream/'+binding.fromTaskId);
    }
    assert.ok(task.executionContract.steps.every(step=>!step.subtaskId||task.subtasks.some(item=>item.id===step.subtaskId)));
  }
  assert.equal(model.validateWorkflow(clone).length,0);
  assert.equal(JSON.stringify(source),JSON.stringify(modules['data/developmentTemplates'].getDevelopmentTemplates()[0].workflow));
});

test('workflow v1/v2 round trips preserve extensions and strip runtime authority',()=>{
  const dirty=structuredClone(source);
  dirty.governance={attempts:[{attemptId:'old'}]};
  dirty.tasks[0].completionToken='old';dirty.tasks[0].publishedOutputs={secret:'old'};dirty.tasks[0].execution={activeAttemptId:'old'};
  dirty.tasks[0].futureExtension={opaque:'retained'};
  for(const version of [1,2]){
    const copy=transfer.parseWorkflow(JSON.stringify({format:'flowline-workflow',version,workflow:dirty}));
    assert.equal(copy.governance,undefined);
    for(const field of ['completionToken','publishedOutputs','execution']) assert.equal(copy.tasks[0][field],undefined);
    assert.equal(copy.tasks[0].futureExtension.opaque,'retained');
    assert.equal(copy.tasks[0].planning.estimatedHours,dirty.tasks[0].planning.estimatedHours);
    assert.equal(model.validateWorkflow(copy).length,0);
  }
  assert.equal(JSON.parse(transfer.serializeWorkflow(source)).version,2);
});

test('unsupported contracts remain intact and cannot execute',()=>{
  const future=structuredClone(source);future.tasks[0].executionContract={contractVersion:'8.0',opaque:'preserve'};
  const copy=transfer.parseWorkflow(JSON.stringify(future));
  assert.equal(copy.tasks[0].executionContract.opaque,'preserve');
  assert.ok(model.validateWorkflow(copy).length);
  assert.throws(()=>modules['domain/workflowEngine'].startInstance(copy));
  assert.throws(()=>transfer.parseWorkflow(JSON.stringify({format:'flowline-workflow',version:80,workflow:future})));
});

test('cyclic imports stay editable without recursive normalization failure',()=>{
  const cyclic=structuredClone(source);cyclic.tasks[0].dependencies=[cyclic.tasks[1].id];
  cyclic.tasks.forEach(task=>delete task.position);
  const copy=transfer.parseWorkflow(JSON.stringify(cyclic));
  assert.ok(copy.tasks.every(task=>Number.isFinite(task.position.x)));
  assert.ok(model.validateWorkflow(copy).some(message=>message.includes('순환')));
});

test('legacy missing dependencies keep their sequential meaning during import',()=>{
  const legacy={id:'old',name:'old',tasks:[{id:'a',title:'A',checklist:[{id:'same-check',text:'A',required:true}]},{id:'b',title:'B',checklist:[{id:'same-check',text:'B',required:true}]}]};
  const copy=transfer.parseWorkflow(JSON.stringify(legacy));
  assert.equal(copy.tasks[1].dependencies[0],copy.tasks[0].id);
  assert.notEqual(copy.tasks[0].checklist[0].id,copy.tasks[1].checklist[0].id);
  const run=modules['domain/workflowEngine'].startInstance(copy);
  assert.equal(run.tasks[0].status,'ready');assert.equal(run.tasks[1].status,'blocked');
  assert.equal(run.governance,undefined);
});
