// This fixture is only started by load.js on the loopback interface.
import {portal,settings} from '../server.js';
import {join} from 'node:path';
const cfg={...settings(),database:join(process.argv[2],'bench.sqlite')};
const {store,server}=portal(cfg);
const n=Number(process.argv[3]);
store.tx(()=>{
  for(let i=1;i<=n;i++) {
    const judge=i+100;
    store.sql('INSERT INTO judges VALUES(?,?,?,?,?,?,1)').run(judge,'L'+i,'Load '+i,'load'+i+'@example.test','Test','Healthcare');
    for(const team of [1,2,3])store.sql('INSERT INTO assignments(judge_id,team_id,assigned_by,assigned_at) VALUES(?,?,?,?)')
      .run(judge,team,'fixture',Date.now());
  }
});
server.listen({host:'127.0.0.1',port:0,backlog:4096},()=>process.send(server.address().port));
process.on('disconnect',()=>server.close(()=>process.exit(0)));
