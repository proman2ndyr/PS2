// Single-process change signals. No names, team information or contact data are sent.
// The browser repeats the normal, authorized request for any data it needs.
export function makeEvents(auth) {
  const connections=new Map();
  function subscribe(req,res,u) {
    res.writeHead(200,{
      'Content-Type':'text/event-stream',
      'X-Accel-Buffering':'no',
      'Cache-Control':'private, no-store, no-transform'
    });
    res.write(': connected\n\n');
    connections.set(res,{req,id:u.judge_id});
    res.on('close',()=>connections.delete(res));
  }
  function notify(ids) {
    for (const [res,entry] of connections)
      if (ids.includes(entry.id)) res.write('data: changed\n\n');
  }
  function heartbeat() {
    for (const [res,{req,id}] of connections) {
      if (auth.session(req)?.judge_id!==id) res.end('data: expired\n\n');
      else res.write(': keep-alive\n\n');
    }
  }
  return {subscribe,notify,heartbeat};
}
