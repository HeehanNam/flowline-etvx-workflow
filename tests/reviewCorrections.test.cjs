const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadModules}=require('./helpers/loadModules.cjs');
const modules=loadModules(['domain/structuredData','domain/aiNativeEngine','domain/workflowEngine','data/developmentTemplates']);
const data=modules['domain/structuredData'],ai=modules['domain/aiNativeEngine'],engine=modules['domain/workflowEngine'];
const roles=[{roleId:'author',actorId:'a'},{roleId:'reviewer',actorId:'r'},{roleId:'aiReviewer',actorId:'ai'},{roleId:'runner',actorId:'runner'}];
const actor={id:'a',name:'Author'};
const workflow=()=>{
  const w=structuredClone(modules['data/developmentTemplates'].getDevelopmentTemplates()[0].workflow);
  w.tasks=w.tasks.slice(0,1);return w;
};
const output=summary=>({schemaVersion:1,simulation:true,summary,deliverables:[{id:'d',title:'Result',content:summary,evidenceRefs:[]}],limitations:['Synthetic evidence only']});
function toolWorkflow(toolId){
  const w=workflow(),c=w.tasks[0].executionContract;
  c.steps.push({stepId:'tool-step',title:'tool',kind:'deterministic',roleId:'runner',dependsOn:[],toolId,subtaskId:null});
  c.toolPolicy.allowedTools=[{toolId,adapterVersion:'1.0.0',requestSchemaRef:'urn:flowline:schema:tool-request:1',resultSchemaRef:toolId==='ai-review'?'urn:flowline:schema:activity-output:1':'urn:flowline:schema:tool-result:1',effects:['read_source','write_evidence'],timeoutSeconds:10,maxAttempts:2,allowedRoleIds:['runner']}];
  c.gates.find(g=>g.validator==='activity.tool_receipts').params.requiredToolIds=[toolId];
  return w;
}
function receipt(run,id,toolId,suffix,result,status='succeeded'){
  const a=ai.getActiveAttempt(run,id),invocationId='inv-'+suffix,artifactId='artifact-'+suffix;
  const request={toolId,invocationId,attemptId:a.attemptId,inputDigest:a.inputDigest,artifactIds:[...a.evidenceRefs],profileId:'synthetic'};
  return {artifacts:[{artifactId,kind:toolId==='ai-review'?'activity_output':'static_report',mediaType:'application/json',content:result}],toolInvocations:[{
    invocationId,attemptId:a.attemptId,stepId:'tool-step',toolId,adapterVersion:'1.0.0',idempotencyKey:invocationId,executorActorId:'runner',request,requestDigest:data.digest(request),status,startedAt:a.entryDecision.evaluatedAt,finishedAt:a.entryDecision.evaluatedAt,resultArtifactId:artifactId,error:status==='failed'?'Synthetic failure':null,simulation:true,provenance:{executionClaim:'mock'}
  }]};
}
function begin(w){const id=w.tasks[0].id;let run=engine.startInstance(w);run=ai.beginAttempt(run,id,ai.getSuggestedInputs(run,id,actor),actor,{roleBindings:roles});return {run,id};}
function verify(run,id){for(const s of run.definitionSnapshot.tasks[0].subtasks)run=engine.toggleSubtask(run,id,s.id,actor);for(const c of run.definitionSnapshot.tasks[0].checklist)run=engine.toggleChecklist(run,id,c.id,actor);return ai.validateAttempt(run,id,actor);}

test('unregistered schema prototype names cannot bypass input/output validation',()=>{
  for(const ref of ['__proto__','constructor','toString','hasOwnProperty']){
    assert.equal(data.hasSchema(ref),false);
    assert.ok(data.validateSchema(ref,{unrelated:true}).length);
    const w=workflow();w.tasks[0].executionContract.inputSchemaRef=ref;
    assert.ok(ai.validateExecutionContract(w.tasks[0]).length);
  }
  assert.throws(()=>data.canonicalJson(new Array(2)),/JSON/);
});

test('unsupported reviewer quorum and ambiguous tool-step reuse fail before starting',()=>{
  const w=workflow();w.tasks[0].executionContract.approvalPolicy.quorum=2;
  assert.throws(()=>engine.startInstance(w),/quorum/);
  const tools=toolWorkflow('static-analysis'),c=tools.tasks[0].executionContract;
  c.steps.push({...c.steps.at(-1),stepId:'second-step',dependsOn:['tool-step']});
  assert.throws(()=>engine.startInstance(tools),/하나의 step/);
});

test('a preserved failed tool report does not invalidate a later successful retry',()=>{
  let {run,id}=begin(toolWorkflow('static-analysis'));
  const report={schemaVersion:1,simulation:true,toolId:'static-analysis',status:'failed',analyzer:{name:'mock',version:'1'},configurationDigest:data.digest(ai.getActiveAttempt(run,id).inputs),requestedTranslationUnits:['src.c'],analyzedTranslationUnits:[],unprocessedTranslationUnits:['src.c'],diagnostics:[],limitations:['Synthetic']};
  run=ai.recordResult(run,id,{...receipt(run,id,'static-analysis','failed',report,'failed'),output:output('draft')},actor);
  const passed={...report,status:'succeeded',analyzedTranslationUnits:['src.c'],unprocessedTranslationUnits:[]};
  run=ai.recordResult(run,id,receipt(run,id,'static-analysis','passed',passed),actor);
  run=verify(run,id);
  const a=ai.getActiveAttempt(run,id);
  assert.equal(a.toolInvocations.length,2);
  assert.equal(a.validations.find(g=>g.gateId==='G-TOOLS').result,'pass');
});

test('AI retries compare the latest receipt to the current output and preserve older evidence',()=>{
  let {run,id}=begin(toolWorkflow('ai-review'));
  const first=output('first draft'),second=output('revised draft');
  run=ai.recordResult(run,id,{...receipt(run,id,'ai-review','first',first),output:first},actor);
  run=ai.recordResult(run,id,{...receipt(run,id,'ai-review','second',second),output:second},actor);
  run=verify(run,id);
  const a=ai.getActiveAttempt(run,id);
  assert.equal(a.toolInvocations.length,2);
  assert.equal(a.validations.find(g=>g.gateId==='G-TOOLS').result,'pass');
  assert.equal(ai.getArtifactContent(run,'artifact-first').summary,'first draft');
});
