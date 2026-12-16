const assert=require('node:assert/strict');
const fs=require('node:fs');
module.exports=async function(req){
  const code=fs.readFileSync(__dirname+'/../dist/ai-reading/main.js','utf8');
  const Panel=new Function('require','module',code+'\nsetLocale("zh-CN");return Panel')(req,{});
  const wait=n=>new Promise(r=>setTimeout(r,n));
  let calls=0,configured=0;
  const config={profiles:[{name:'test',base:'mock',model:'mock'}],defaults:{},lang:'中文'};
  const p=new Panel(document.createElement('div'),{settings:config,persist(){},configure(){configured++;},ask:()=>async(messages,delta)=>{
    calls++;const answer=messages.at(-1).content;
    await wait(answer==='first'?600:20);delta(answer);return answer;
  }});
  const turns=[];
  p.bind({title:'Demo',path:'demo.pdf',coverage:'1',doc:[{text:'test',page:1}],session:{turns,translations:[]}});
  const pick=text=>p.queueTranslation({text,page:1},()=>true);
  pick('discard');pick('first');await wait(280);
  assert.equal(calls,1);
  pick('second');await wait(660);
  assert.equal(calls,2);
  assert.deepEqual(turns.map(t=>t.answer),['second']);
  pick('second');await wait(300);assert.equal(calls,2);
  config.enabled=false;pick('offline');await wait(300);
  assert.equal(calls,2);assert.equal(configured,0);
  config.enabled=true;config.autoTranslate=false;pick('manual');await wait(300);assert.equal(calls,2);
  p.dispose();return 'Selection OK: rapid selection, stale stream, duplicate, offline, manual';
}
