import { ensure } from './common.js';
import { statSync,createReadStream } from 'node:fs';
import { join,extname } from 'node:path';
export function makeJudge({sql},cfg) {
  function filePath(key) {
    return /^[a-z0-9][a-z0-9_.-]{0,149}$/i.test(key) ? join(cfg.files,key) : null;
  }
  function list(user) {
    const rows=sql(`SELECT t.id,t.external_team_id,t.name,t.college,t.domain,t.title,t.problem_id,
      a.assigned_at,'Pending' AS evaluation FROM profiles t JOIN assignments a ON t.id=a.team_id
      WHERE a.judge_id=? ORDER BY a.assigned_at DESC,t.id`).all(user.judge_id);
    if(cfg.scores)for(const t of rows){
      const records=sql(`SELECT e.status FROM evaluations e JOIN assignments a ON a.id=e.assignment_id WHERE a.judge_id=? AND a.team_id=? AND e.round='Online'`).get(user.judge_id,t.id);
      t.evaluation='Online · '+(records?.status||'Not started');
    }
    return rows;
  }
  function detail(user,id) {
    const t=sql(`SELECT t.* FROM profiles t JOIN assignments a ON t.id=a.team_id
      WHERE a.judge_id=? AND t.id=?`).get(user.judge_id,id);
    ensure(t,404,'This team is unavailable or has been reassigned.');
    t.members=sql('SELECT name,role,email,phone FROM team_members WHERE team_id=? ORDER BY id').all(id);
    t.files=sql('SELECT id,kind,file_key,uploaded_at FROM submissions WHERE team_id=? ORDER BY file_key').all(id)
      .flatMap(f=>{
        const path=filePath(f.file_key), stat=path && statSync(path,{throwIfNoEntry:false});
        return stat?.isFile()?[{id:f.id,kind:f.kind,name:f.file_key,size:stat.size,uploaded:f.uploaded_at}]:[];
      });
    return t;
  }
  function download(user,id,res) {
    // Never use a client-provided filename or a cached list of assignments.
    const f=sql(`SELECT s.kind,s.file_key FROM submissions s JOIN assignments a ON s.team_id=a.team_id
      WHERE a.judge_id=? AND s.id=?`).get(user.judge_id,id);
    const path=f && filePath(f.file_key);
    const stat=path && statSync(path,{throwIfNoEntry:false});
    ensure(stat?.isFile(),404,'This attachment is unavailable or access has changed.');
    const preview=f.kind==='preview' && extname(path)==='.png';
    const mime=preview?'image/png':extname(path)==='.pptx'?
      'application/vnd.openxmlformats-officedocument.presentationml.presentation':'application/octet-stream';
    res.writeHead(200,{'Content-Type':mime,'Content-Length':stat.size,
      'Content-Disposition':(preview?'inline':'attachment')+'; filename="'+f.file_key+'"'});
    const file=createReadStream(path);
    file.on('error',()=>res.destroy());
    res.on('close',()=>file.destroy());
    file.pipe(res);
  }
  return {list,detail,download};
}
