import test from 'node:test';
import assert from 'node:assert/strict';
import {runFullReading} from '../src/full-reading.mjs';

function fixture({summary=false,failureCause='MEMORY_CONTEXT_CAPACITY',failures=0,unknown=false,invalid=false,incomplete=false,externalResults=false,summaryResponse=null}={}){let record=null,completed=false,models=0;const results=new Map(),calls=[],a={id:'activity',video:{videoId:'BV12345678',cid:1},fullConfig:{sampleSeconds:.5,windowSeconds:6},connectionRef:'account',modelConnectionRef:'model'},c={contextToken:'context'},lease={leaseId:'lease',generation:1},material={videoId:a.video.videoId,items:[{id:'frame-1',imageRef:'full:sheet-1'},{id:'frame-2',imageRef:'full:sheet-2'}],sourceRefs:[],coverage:'frames'},understanding={summary:'Visible fact',notes:'Uncertain audio.',evidenceRefs:['frame-1'],completedMaterial:true,shareWorthy:false,commentWorthy:false,shareText:'',interestTags:[]},state=()=>({readingMode:'full-v1',confirmed:true,phase:completed?'completed':'reading',planHash:'plan',coverage:{complete:completed},parts:[{cid:1}]}),host={async invoke(method,payload){calls.push({method,payload});if(method==='connections.request'){if(payload.operation.endsWith('.prepare')||payload.operation.endsWith('.get'))return state();if(payload.operation.endsWith('.read'))return {batchId:'batch-'+models,stepKind:summary?'summary':'segment',summaryOutputChars:720,inputHash:'hash',material,visualMaterialRefs:['full:sheet-1','full:sheet-2']};throw Error(payload.operation);}if(method==='models.request'){models++;if(unknown)throw Object.assign(Error('Unknown'),{code:'SOCIAL_MODEL_RESULT_UNKNOWN'});if(models<=failures)throw Object.assign(Error('Proven unsubmitted'),{code:'SOCIAL_MODEL_NOT_SUBMITTED',causeCode:failureCause});completed=true;if(summaryResponse)return summaryResponse(structuredClone(understanding));return {requestId:'request',understanding:invalid?{completedMaterial:true}:incomplete?{...understanding,completedMaterial:false}:understanding};}throw Error(method);}};
 return {run:()=>runFullReading({a,c,lease,host,materials:[],check:async()=>{},readRecord:()=>record,writeRecord:v=>{record=structuredClone(v);},...(externalResults?{writeResult:value=>{results.set(value.stepId,structuredClone(value));return 'external:'+value.stepId;},readResult:stepId=>results.get(stepId)}:{})}),calls,get record(){return record;},get models(){return models;}};
}
test('only proven pre-submission capacity failures retry, at most two, without discarding required images',async()=>{const f=fixture({failures:2}),result=await f.run();assert.equal(f.models,3);assert.equal(result.complete,true);const models=f.calls.filter(c=>c.method==='models.request');assert.ok(models.every(c=>c.payload.visualMaterialRefs.length===2));assert.equal(f.calls.filter(c=>c.payload.operation==='video.fullReading.read'&&c.payload.parameters.shrink===true).length,2);assert.equal(f.record.pending,null);});
test('a third proven pre-submission failure pauses with no uncertain submission and no infinite retry',async()=>{const f=fixture({failures:3});await assert.rejects(f.run(),{code:'SOCIAL_MODEL_NOT_SUBMITTED'});assert.equal(f.models,3);assert.equal(f.record.pending,null);assert.equal(f.record.phase,'paused');});
test('unknown submission remains pending and a subsequent runner refuses to submit again',async()=>{const f=fixture({unknown:true});await assert.rejects(f.run(),{code:'SOCIAL_MODEL_RESULT_UNKNOWN'});assert.equal(f.models,1);assert.ok(f.record.pending);await assert.rejects(f.run(),{code:'BILI_VISION_UNCERTAIN'});assert.equal(f.models,1);});
test('a known paid malformed response is retained as invalid rather than unknown and cannot be replayed',async()=>{const f=fixture({invalid:true});await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});assert.equal(f.models,1);assert.equal(f.record.pending,null);assert.equal(f.record.phase,'paused');assert.equal(Object.values(f.record.invalidReceipts)[0].providerRequestId,'request');await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});assert.equal(f.models,1);});
test('external batch receipts keep the checkpoint small and recover a completed result without another model call',async()=>{const f=fixture({externalResults:true}),result=await f.run();assert.equal(result.complete,true);assert.equal(f.models,1);assert.ok(Object.values(f.record.results).every(x=>x.resultRef&&!Object.hasOwn(x,'material')&&!Object.hasOwn(x,'understanding')));assert.equal((await f.run()).complete,true);assert.equal(f.models,1);});

for(const [name,safety,code] of [['pending',{pending:{stepId:'unknown',requestId:'unchanged'}},'BILI_VISION_UNCERTAIN'],['invalid receipt',{invalidReceipts:{paid:{providerRequestId:'provider'}}},'BILI_FULL_MATERIAL_NOT_COMPLETED']])test('an existing plan synchronizes host confirmation before refusing '+name+' without erasing its safety checkpoint',async()=>{
 let record={readingMode:'full-v1',readingId:'activity',planHash:'plan',phase:'awaiting-confirmation',confirmed:false,results:{prior:{resultRef:'retained'}},pending:null,...structuredClone(safety)},models=0;
 const before=structuredClone(record),host={async invoke(method,payload){assert.equal(method,'connections.request');assert.equal(payload.operation,'video.fullReading.get');return {readingMode:'full-v1',readingId:'activity',planHash:'plan',confirmed:true,phase:'reading',results:{foreign:{}},pending:null,invalidReceipts:{}};}};
 await assert.rejects(runFullReading({a:{id:'activity',video:{videoId:'BV12345678',cid:1},connectionRef:'account'},c:{contextToken:'context'},lease:{leaseId:'lease',generation:1},host,materials:[],check:async()=>{},readRecord:()=>record,writeRecord:value=>{record=structuredClone(value);}}),{code});
 assert.equal(record.confirmed,true);assert.equal(record.phase,'reading');assert.deepEqual(record.results,before.results);assert.deepEqual(record.pending,before.pending);assert.deepEqual(record.invalidReceipts,before.invalidReceipts);assert.equal(models,0);
});


test('a known paid completedMaterial=false response is archived without local completed results or replay',async()=>{const f=fixture({incomplete:true,externalResults:true});await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});assert.equal(f.models,1);assert.equal(f.record.pending,null);assert.deepEqual(f.record.results,{});assert.equal(f.record.invalidReceipts['batch-0'].providerRequestId,'request');await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});assert.equal(f.models,1);});

test('non-capacity preflight failure is retained without shrinking or automatic retry',async()=>{const f=fixture({failures:2,failureCause:'SOCIAL_ACTIVITY_DEFERRED'});await assert.rejects(f.run(),{code:'SOCIAL_MODEL_NOT_SUBMITTED'});assert.equal(f.models,1);assert.equal(f.record.pending,null);assert.equal(f.record.modelReason,'SOCIAL_ACTIVITY_DEFERRED');assert.equal(f.calls.filter(c=>c.payload.parameters?.shrink===true).length,0);});

test('a summary preflight capacity failure pauses without reducing source or aggregation budgets blindly',async()=>{const f=fixture({summary:true,failures:2});await assert.rejects(f.run(),{code:'SOCIAL_MODEL_NOT_SUBMITTED'});assert.equal(f.models,1);assert.equal(f.record.pending,null);assert.equal(f.calls.filter(c=>c.payload.parameters?.shrink===true).length,0);});

test('a live paid summary uses only host-verified current evidence',async()=>{
 const validation={rule:'bili-full-summary-evidence-v2',ignoredEvidenceRefs:['earlier-note']};
 const f=fixture({summary:true,summaryResponse:understanding=>({requestId:'request',understanding:{...understanding,evidenceRefs:['frame-1','earlier-note']},fullReadingValidation:validation})});
 const result=await f.run();
 assert.equal(result.complete,true);
 assert.deepEqual(result.understanding.evidenceRefs,['frame-1']);
 assert.deepEqual(result.fullReadingValidation,validation);
 assert.equal(f.models,1);
});

for(const [name,refs,validation] of [
 ['unknown evidence',['frame-1','invented'],undefined],
 ['over-limit current evidence',['frame-1','frame-2','frame-1'],undefined],
 ['unverified evidence',['frame-1','earlier-note','invented'],{rule:'bili-full-summary-evidence-v2',ignoredEvidenceRefs:['earlier-note']}],
])test('a live paid summary rejects '+name,async()=>{
 const f=fixture({summary:true,summaryResponse:understanding=>({requestId:'request',understanding:{...understanding,evidenceRefs:refs},...(validation?{fullReadingValidation:validation}:{})})});
 await assert.rejects(f.run(),{code:validation?'BILI_FULL_RESULT_CONFLICT':'BILI_FULL_MATERIAL_NOT_COMPLETED'});
 assert.equal(f.models,1);
});

test('F2 full reading tolerates incidental model metadata without enabling sharing or replaying',async()=>{
 const f=fixture({summaryResponse:value=>{
  delete value.shareWorthy;delete value.shareText;delete value.commentWorthy;
  return {requestId:'paid',text:JSON.stringify({...value,confidence:.8,interestTags:['a','b','c','d','e','f']})};
 }});
 const result=await f.run();
 assert.deepEqual(result.understanding,{summary:'Visible fact',notes:'Uncertain audio.',evidenceRefs:['frame-1'],completedMaterial:true,shareWorthy:false,commentWorthy:false,shareText:'',interestTags:['a','b','c','d','e']});
 assert.equal((await f.run()).complete,true);assert.equal(f.models,1);
});
for(const changes of [{summary:'',notes:'   ',evidenceRefs:['frame-1','frame-1']},{summary:' '},{notes:' '},{evidenceRefs:[]},{evidenceRefs:['frame-1','frame-1']},{toolCall:'send'},{confidence:1,evidenceRefs:['frame-1','invented']},{completedMaterial:'true'},{interestTags:['a','b','c','d','e',{}]}])
 test('F2 never repairs authorization, completion or bad evidence from '+JSON.stringify(changes),async()=>{
  const f=fixture({summaryResponse:value=>({requestId:'paid',understanding:{...value,...changes}})});
  await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});
  await assert.rejects(f.run(),{code:'BILI_FULL_MATERIAL_NOT_COMPLETED'});
  assert.equal(f.models,1);assert.deepEqual(f.record.results,{});
 });
