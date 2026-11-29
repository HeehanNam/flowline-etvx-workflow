const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadModules}=require('./helpers/loadModules.cjs');

test('failed saves reject and later saves still execute in order',async()=>{
  const calls=[];
  const {ApiRepository}=loadModules('infrastructure/apiRepository',{fetch:async(url,request)=>{
    calls.push(JSON.parse(request.body).state.value);
    return {ok:calls.length>1,json:async()=>calls.length===1?{error:'denied'}:{saved:true}};
  }});
  const repo=new ApiRepository({});
  const first=repo.save({value:1});
  const second=repo.save({value:2});
  await assert.rejects(first,/denied/);await second;
  assert.deepEqual(calls,[1,2]);
});

test('local storage quota failures propagate and enforced state is not persisted',async()=>{
  const {ApiRepository}=loadModules('infrastructure/apiRepository',{localStorage:{setItem(){throw Error('quota');}}});
  const repo=new ApiRepository({});repo.mode='local';
  await assert.rejects(repo.save({workflows:[],instances:[]}),/브라우저 저장/);
  await assert.rejects(repo.save({instances:[{governance:{mode:'enforced',simulation:false}}]}),/모의 실행/);
});
