// Demonstrate the real HTTP API against a disposable local database.
import {setup,teamLogin,pause} from '../tests/helper.js';
import {product} from '../product.js';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
let end;
const {call,login,change}=await setup({after:fn=>end=fn});
const steps=[];
async function capture(cookie,title,hint,page,paths){
  const data={};
  for(const p of ['me',...paths])data[p]=(await call(p,null,cookie)).data;
  steps.push({title,hint,page,data});
  console.log(steps.length+'. '+title+' — '+hint);
  return data;
}
try{
  const a=await login('admin'),j=await login('ananya');
  await capture('','Choose a role','Use a registered email and a single-use verification code. The local demo shows the code on screen.','login',[]);
  if(product.assignments){
    await capture(a,'Assign a team','Select an existing judge, choose eligible teams and review the change. The API demo assigns MedRelay to Dr. Rao.','assignments',['admin/board']);
    await change(a,{action:'assign',to:1,teams:[5]});
    await capture(j,'Review my teams','Dr. Rao now sees four teams including MedRelay. Each submission is checked against the current assignment.','teams',['judge/teams']);
  }
  if(product.schedule){
    const team=await teamLogin(call);
    await capture(team,'Rank time slots','The CardioFive leader chooses preferred times. The list is private and can be revised before the deadline.','availability',['schedule/overview']);
    await call('schedule/respond',{window:1,slots:[{id:1,preferred:false},{id:2,preferred:false}],notes:'Ready to present.'},team);
    await call('schedule/invite',{window:1,action:'remind'},a);
    await capture(a,'Collect availability','The organizer can check who responded and remind only those still missing.','availability',['schedule/overview']);
    const p=await capture(a,'Review a proposal','Review suggestions for teams and their judges. CareLoop needs manual confirmation. A conflicting batch is rejected in full.','plan',['schedule/overview','schedule/plan?window=1&edit=0']);
    const choices=p['schedule/plan?window=1&edit=0'].filter(t=>t.suggested);
    await call('schedule/book',{window:1,confirm:true,rows:choices.map(t=>({team:t.id,slot:t.suggested,stamp:t.stamp}))},a);
    await pause(30);
    const cal=await capture(j,'See scheduled calls','Dr. Rao can open the meeting details. Calendar and emails are simulated in this tour.','calendar',['schedule/overview']);
    const mt=cal['schedule/overview'].meetings.find(m=>m.team_id===1);
    assert(mt);await call('schedule/change',{action:'Completed',id:mt.id,revision:mt.revision},j);
  }
  if(product.scores){
    await capture(a,'Set the rubric','Finale criteria can be edited, reordered or disabled before freezing. Online judging already has a frozen version.','rubrics/Finale',['scores/rubrics?round=Finale']);
    const data=await capture(j,'Open assigned evaluations','Choose CardioFive in the Online round. The score is calculated again by the server.','scores/Online',['scores/list?round=Online']);
    const id=data['scores/list?round=Online'].rows.find(x=>x.team_id===1).assignment,path='scores/form?round=Online&assignment='+id;
    const f=(await call(path,null,j)).data;
    const b={assignment:id,round:'Online',revision:0,rubric:f.rubric.id,action:'draft',comments:'Clear demonstration.',marks:f.criteria.map((c,i)=>({id:c.id,value:[18,16,17,19,15][i]}))};
    await call('scores/write',{...b,marks:b.marks.slice(0,3)},j);
    await capture(j,'Resume a draft','The first three marks were saved. The judge can complete the remaining fields and confirm submission.','score/Online/'+id,[path,'judge/teams/1']);
    const e=await call('scores/write',{...b,revision:1,action:'submit',confirm:true},j);assert.equal(e.data.total_score,85);
    await capture(a,'Monitor progress','A submitted record is locked. The organizer can inspect its history, reopen it with a reason or export results.','scores/Online',['scores/list?round=Online']);
    await capture(a,'Inspect a locked score','CardioFive scored 85 out of 100. Only an authorized organizer can reopen a submitted score.','score/Online/'+id,[path]);
    await call('scores/reopen',{assignment:id,round:'Online',revision:2,reason:'Verify prototype result'},a);
    await call('scores/write',{...b,revision:3,action:'submit',confirm:true},j);
    const exported=await call('scores/export?round=Online&format=json',null,a);
    assert.equal(exported.data.submitted.length,1);
  }
  if(process.argv.includes('--html')){
    const {buildTour}=await import('./tour.js');
    buildTour(steps);
  }
  console.log('Verified '+product.title+'. Demo database will be removed.');
}finally{await end()}
