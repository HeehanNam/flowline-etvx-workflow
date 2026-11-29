const {JSDOM}=require('jsdom');
const {test}=require('node:test');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const path=require('node:path').resolve(__dirname,'..');
const dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost:5051/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window;
let savedState=null,started=false,startError=null,saveCount=0,failNextSave=false;
w.structuredClone=structuredClone;w.confirm=()=>true;w.scrollTo=()=>{};
w.FlowlineCompatibility={markModuleLoaded(){},showStartupLoading(){},markStartupComplete(){started=true},showStartupError(e){startError=e;}};
w.fetch=async(url,options={})=>{
 const json=(value,ok=true)=>({ok,status:ok?200:422,headers:{get:()=> 'application/json'},json:async()=>structuredClone(value)});
 if(url==='/api/auth')return json({configured:true,user:{id:42,name:'품질 담당',username:'quality'}});
 if(url==='/api/state'){
  if(options.method==='PUT'){if(failNextSave){failNextSave=false;return json({error:'Synthetic save failure'},false);}savedState=JSON.parse(options.body).state;saveCount++;return json({saved:true,state:savedState});}
  return json({state:savedState});
 }
 throw Error('Unexpected request '+url);
};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const q=selector=>{const node=w.document.querySelector(selector);assert.ok(node,'missing '+selector);return node;};
async function click(selector){q(selector).click();await delay(30);}
async function submit(selector,values){const form=q(selector);for(const [key,value]of Object.entries(values||{}))form.elements[key].value=value;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await delay(50);}
test('bundled app supports catalogue, WBS editing, separate demo actor, approval and downstream inputs', async(t)=>{
 t.after(()=>dom.window.close());
 w.eval(fs.readFileSync(path+'/src/app.bundle.js','utf8'));
 for(let i=0;i<30&&!started&&!startError;i++)await delay(20);
 if(startError)throw startError;assert.ok(started);
 await click('[data-action="navigate"][data-view="workflows"]');
 await click('[data-action="open-template-library"]');
 assert.equal(w.document.querySelectorAll('.template-library-card').length,7);
 await click('[data-action="apply-development-template"]');
 const definition=savedState.workflows.at(-1),taskId=definition.tasks[0].id;
 assert.equal(definition.tasks.length,5);
 // Real app settings submit must keep the WBS in the approval contract aligned.
 await click('[data-action="open-task-settings"][data-task-id="'+taskId+'"]');
 const form=q('form[data-form="task"]');form.elements.planningWbsCode.value='PROJECT.1';form.elements.planningDifficulty.value='';
 await submit('form[data-form="task"]');
 assert.equal(savedState.workflows.at(-1).tasks[0].executionContract.traceability.wbsId,'PROJECT.1');
 assert.equal(savedState.workflows.at(-1).tasks[0].planning.difficulty,'');
 await click('[data-action="start-run"]');
 await submit('form[data-form="start-run"]',{name:'DOM integration run'});
 q('form[data-form="ai-begin-attempt"]').elements.authorName.value='개발자';
 q('form[data-form="ai-begin-attempt"]').elements.reviewerName.value='검토자';
 await click('[data-action="ai-fill-demo-inputs"]');
 assert.equal(JSON.parse(q('textarea[name="inputsJson"]').value).authorActorId,'demo:개발자');
 await submit('form[data-form="ai-begin-attempt"]');
 assert.equal(savedState.instances[0].governance.attempts.length,1,q('#toast').textContent);
 await click('[data-action="ai-run-demo"]');
 for(const input of [...w.document.querySelectorAll('[data-action="toggle-subtask"],[data-action="toggle-check"]')]){
  await click('[data-action="'+input.dataset.action+'"][data-item-id="'+input.dataset.itemId+'"]');
 }
 await click('[data-action="ai-validate"]');
 assert.ok(q('[data-action="complete-task"]').disabled,'completion should wait for approval');
 await click('[data-action="switch-demo-actor"]');
 await submit('form[data-form="demo-actor"]',{name:'검토자'});
 assert.match(q('.login-status').textContent,/품질 담당/,'real GitLab identity must remain');
 await submit('form[data-form="ai-approval"]',{decision:'approved',reason:'모의 검증 증거 확인'});
 assert.equal(q('[data-action="complete-task"]').disabled,false,q('#toast').textContent);
 await click('[data-action="complete-task"]');
 assert.equal(savedState.instances[0].tasks[0].status,'completed');
 assert.equal(savedState.instances[0].tasks[1].status,'ready');
 assert.equal(savedState.instances[0].governance.attempts[0].approvals[0].actorId,'demo:검토자');
 // Next task gets the previous accepted result automatically.
 await click('[data-action="ai-fill-demo-inputs"]');
 const upstream=JSON.parse(q('textarea[name="inputsJson"]').value).context.upstream;
 assert.ok(upstream[taskId]);
 // Failed persistence stays visible and can be retried without losing the edited state.
 failNextSave=true;
 await click('[data-action="navigate"][data-view="workflows"]');
 assert.match(q('.save-error').textContent,/Synthetic save failure/);
 await click('[data-action="retry-save"]');
 assert.equal(w.document.querySelector('.save-error'),null);
 assert.equal(savedState.instances[0].tasks[0].status,'completed');
 assert.ok(saveCount>=16);
});
