import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPage,ok,refuse} from '../../../test/page-harness.mjs';
import {createBilibiliApp} from '../src/client/index.mjs';

function fixture(t,{lang='zh-CN'}={}){const calls=[],record={id:'full-reading-1',characterId:'deepseek',readingMode:'full-v1',visual:true,state:'paused',pauseReason:'BILI_FULL_PLAN_CONFIRMATION_REQUIRED',video:{videoId:'BV12345678',title:'Full fixture',url:'https://www.bilibili.com/video/BV12345678'},startedAt:Date.now()},parts=[{cid:123,page:1,title:'Current',duration:153},{cid:456,page:2,title:'Other',duration:40}],reading={readingId:record.id,readingMode:'full-v1',phase:'awaiting-confirmation',confirmed:false,planHash:'immutable-plan',currentCid:123,parts:[parts[0]],availableParts:parts,config:{sampleSeconds:.5,windowSeconds:6},model:{label:'Frozen image model'},frameCount:306,sheetCount:26,windowCount:26,cueCount:140,textCharacters:20000,estimatedCalls:12,sheetRef:'full:fixture',source:'original-video',media:{audio:'platform-subtitles'},cells:[{index:1,start:0,end:.5}],sheets:[{sheetRef:'full:fixture',cid:123,from:0,to:6}],progress:{completed:0,total:166}};
 const page=mountPage(t,createBilibiliApp,async(action,payload)=>{calls.push({action,payload});if(action==='readiness')return ok({mode:'runtime'});if(action==='settings.read')return ok({accountId:'10001',settings:{autonomousEnabled:true,visualAutoApproved:true,sampleSeconds:.5,windowSeconds:6,maxConcurrent:1,dailyWatchLimit:5,dailyCommentLimit:3,commentMode:'off',commentConsent:false,shareMode:'record-only',resumeMode:'idle',connectionRef:'bili',modelConnectionRef:'model',defaultCharacterId:'deepseek',startMinute:0,endMinute:1440},characters:[{id:'deepseek',name:'DeepSeek'}],connections:[{id:'bili',kind:'bilibili',name:'Bili'},{id:'model',kind:'model',name:'Image model'}],timeZone:'UTC'});if(action==='reading.pending.list')return ok([]);if(action==='history.list')return ok([record]);if(action==='schedule.list')return ok([]);if(action==='quota.read')return ok({day:'2026-11-01',rows:[],limits:{watch:5,comment:3}});if(action==='reading.get')return ok(reading);if(action==='reading.image')return ok({dataUrl:'data:image/png;base64,aGVsbG8='});if(action==='reading.open')return ok({opened:true});if(action==='reading.confirm'){reading.confirmed=true;reading.phase='reading';return ok({id:record.id,readingMode:'full-v1',state:'understanding'});}if(action==='reading.replan')return ok({...record,id:'full-reading-2'});if(action==='reading.pause'||action==='reading.stop')return ok({paused:true});return refuse('UNEXPECTED_'+action);},{lang});
 return {page,calls,reading};
}
async function open(page,lang='zh-CN'){await page.settle();await page.click(lang==='en'?'History':'观看记录');await page.click(lang==='en'?'View storyboard':'查看分镜');await page.settle();}
test('complete plan preview names model, all counts, parameters and original-video source before confirmation',async t=>{const {page,calls}=fixture(t);await open(page);const text=page.text();for(const value of ['完整精读计划预览','Frozen image model','306 / 26 / 26 / 140','0.5','6','字幕原文按编号和字符位置完整分页','原视频固定采样'])assert.ok(text.includes(value),value);assert.ok(!text.includes('共用额度'));assert.ok(!text.includes('16次调用额度已用完'));assert.equal(calls.filter(c=>c.action==='reading.confirm').length,0);await page.click('确认整份计划并开始');assert.deepEqual(calls.find(c=>c.action==='reading.confirm').payload,{activityId:'full-reading-1',confirmed:true,planHash:'immutable-plan'});});
test('selecting all P requests a fresh preview instead of mutating or confirming the old frozen plan',async t=>{const {page,calls}=fixture(t);await open(page);await page.click('全部P');await page.click('更新预览');assert.deepEqual(calls.find(c=>c.action==='reading.replan').payload,{activityId:'full-reading-1',config:{sampleSeconds:.5,windowSeconds:6},selectedCids:[123,456]});assert.equal(calls.filter(c=>c.action==='reading.confirm').length,0);});
test('new settings show both independent time parameters and preserve existing-plan wording',async t=>{const {page}=fixture(t);await page.settle();await page.click('设置');assert.ok(page.text().includes('抽帧间隔（秒）'));assert.ok(page.text().includes('每段阅读时长（秒）'));assert.ok(page.text().includes('保存仅影响新任务'));});
test('a known malformed paid response explains retention and disables replay through Continue',async t=>{const {page,reading,calls}=fixture(t);reading.confirmed=true;reading.phase='paused';reading.modelReason='BILI_FULL_MATERIAL_NOT_COMPLETED';reading.needsReview=false;await open(page);assert.ok(page.text().includes('原回执已保留'));assert.equal(page.button('继续阅读').props.disabled,true);assert.equal(calls.filter(c=>c.action==='reading.continue').length,0);});

for(const lang of ['zh-CN','en']){
 const en=lang==='en',covered={complete:true,images:{completed:314,total:314},cues:{completed:156,total:156}};
 for(const phase of ['reading','paused','failed','unknown'])test(lang+': full material coverage with unfinished notes preserves '+phase,async t=>{
  const {page,reading}=fixture(t,{lang});Object.assign(reading,{confirmed:true,phase,coverage:structuredClone(covered),progress:{completed:314,total:314},needsReview:phase==='unknown'});await open(page,lang);const text=page.text();assert.ok(text.includes('314 / 314'));assert.ok(text.includes(phase==='reading'?(en?'The frames and subtitles have been read; notes are being organized.':'画面与字幕已读完，正在整理感想。'):(en?'The frames and subtitles have been read; the notes are not complete.':'画面与字幕已读完，感想尚未完成。')));const label=phase==='reading'?(en?'Organizing notes':'正在整理感想'):phase==='paused'?(en?'Reading paused':'阅读已暂停'):phase==='failed'?(en?'Reading failed':'阅读失败'):(en?'Previous request needs review':'上次请求结果待核对');assert.ok(text.includes(label));assert.ok(!text.includes(en?'Reading completed':'阅读完成'));assert.ok(!text.includes(en?'Reading the frames':'正在阅读画面'));
 });
 for(const code of ['BILI_FULL_SUMMARY_NO_PROGRESS','BILI_FULL_SUMMARY_GRAPH_CHANGED'])test(lang+': '+code+' explains retained consolidation without requesting a new viewing',async t=>{
  const {page,reading,calls}=fixture(t,{lang});Object.assign(reading,{confirmed:true,phase:'paused',coverage:structuredClone(covered),progress:{completed:314,total:314},modelReason:code});await open(page,lang);const text=page.text();assert.ok(text.includes(en?'This consolidation did not shorten the notes. The result was saved, and further calls are paused.':'本次整理未能缩短笔记，结果已保存，已暂停后续调用。'));assert.ok(text.includes(en?'Reading paused':'阅读已暂停'));assert.ok(!text.includes(en?'Check the account':'检查账号'));assert.ok(!text.includes(en?'Start a separate reading':'请开始新阅读'));assert.equal(calls.filter(call=>call.action==='reading.confirm'||call.action==='reading.continue').length,0);
 });
 test(lang+': a complete but invalid schema retains the receipt without claiming coverage or asking for replay',async t=>{
  const {page,reading,calls}=fixture(t,{lang});Object.assign(reading,{confirmed:true,phase:'paused',modelReason:'BILI_FULL_MATERIAL_NOT_COMPLETED',needsReview:false});await open(page,lang);const text=page.text();assert.ok(text.includes(en?'Its original receipt is retained and reading coverage was not increased.':'原回执已保留，未增加阅读覆盖'));assert.ok(text.includes(en?'This request will not be submitted again automatically.':'本次不会自动重新收费调用'));assert.ok(!text.includes(en?'Start a separate reading':'请开始新阅读'));assert.equal(page.button(en?'Continue reading':'继续阅读').props.disabled,true);assert.equal(calls.filter(call=>call.action==='reading.continue').length,0);
 });
 test(lang+': numeric coverage progress alone does not claim complete material or completed notes',async t=>{
  const {page,reading}=fixture(t,{lang});Object.assign(reading,{confirmed:true,phase:'reading',coverage:{complete:false},progress:{completed:314,total:314}});await open(page,lang);const text=page.text();assert.ok(text.includes(en?'Reading the frames':'正在阅读画面'));assert.ok(!text.includes(en?'The frames and subtitles have been read':'画面与字幕已读完'));assert.ok(!text.includes(en?'Reading completed':'阅读完成'));
 });
 test(lang+': only a completed phase labels the full reading completed',async t=>{
  const {page,reading}=fixture(t,{lang});Object.assign(reading,{confirmed:true,phase:'completed',coverage:structuredClone(covered),progress:{completed:314,total:314}});await open(page,lang);const text=page.text();assert.ok(text.includes(en?'Reading completed':'阅读完成'));assert.ok(!text.includes(en?'notes are being organized':'正在整理感想'));assert.ok(!text.includes(en?'the notes are not complete':'感想尚未完成'));
 });
}

for(const lang of ['zh-CN','en'])test(lang+': a receipt-recovered paused DTO keeps Continue available without automatically resuming',async t=>{
 const {page,reading,calls}=fixture(t,{lang});Object.assign(reading,{activityId:'full-reading-1',confirmed:true,phase:'paused',modelReason:null,pauseReason:'receipt-recovered',needsReview:false,coverage:{complete:true,images:{completed:1,total:1},cues:{completed:1,total:1}},results:[{stepId:'batch-1',summary:'Original fenced observation',notes:'Original fenced detail',evidenceRefs:['frame-1']}]});await open(page,lang);assert.equal(page.button(lang==='en'?'Continue reading':'继续阅读').props.disabled,false);assert.ok(!page.text().includes(lang==='en'?'The model returned an incomplete schema or evidence.':'模型已返回，但字段或证据不完整。'));assert.equal(calls.filter(call=>call.action==='reading.continue'||call.action==='reading.confirm').length,0);
});

for(const lang of ['zh-CN','en'])test(lang+': F2 a known rejected batch requires a separate cost confirmation tied to the visible receipt',async t=>{
 const en=lang==='en',{page,reading,calls}=fixture(t,{lang});
 const retryBatch={stepId:'failed-batch',inputHash:'input',providerRequestId:'payment',revision:7};
 Object.assign(reading,{confirmed:true,phase:'paused',modelReason:'BILI_FULL_MATERIAL_NOT_COMPLETED',needsReview:false,retryBatch});
 await open(page,lang);
 const label=en?'Retry this batch':'重试这批材料';
 await page.click(label);
 assert.ok(page.text().includes(en?'may be billed again':'可能再次收费'));
 await page.click(en?'Cancel':'取消');
 assert.equal(page.count('reading.continue'),0);
 await page.click(label);
 await page.click(en?'Confirm retry and continue':'确认重试并继续');
 assert.deepEqual(calls.find(c=>c.action==='reading.continue').payload,{activityId:reading.readingId,confirmed:true,planHash:reading.planHash,retryBatch});
 assert.equal(page.count('reading.continue'),1);
});
for(const [code,phrase] of [['BILI_FULL_MEDIA_TIMEOUT','下载视频超时'],['BILI_FULL_ORIGINAL_UNAVAILABLE','取不到原视频'],['BILI_VISION_UNCERTAIN','上次模型请求结果待核对'],['MODEL_OUTPUT_TRUNCATED','模型回复被截断']])
 test('F2 explains '+code+' without offering a paid retry',async t=>{
  const {page,reading}=fixture(t);
  Object.assign(reading,{confirmed:true,phase:'paused',modelReason:code,needsReview:code==='BILI_VISION_UNCERTAIN'});
  await open(page);
  assert.ok(page.text().includes(phrase));
  assert.equal(page.all(node=>node.type==='button'&&page.textOf(node)==='重试这批材料').length,0);
 });
