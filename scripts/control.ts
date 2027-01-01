import {createServer, type IncomingMessage} from 'node:http';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {WebSocketServer, WebSocket} from 'ws';
import {vault, start, view, loadWorld, configure} from '../src/server/vault';
import {playTurn} from '../src/server/turn';
import {loadCampaign} from '../src/storage/story-files';
import {EMPTY_KEYS} from '../src/storage/types';
import {SceneConflictError} from '../src/storage/scene';

// One isolated, offline test campaign. Bind only to the host's private Tailscale address.
type Peer = {UserID:number; TailscaleIPs:string[]};
const net: {Self:Peer;Peer:Record<string,Peer>} = JSON.parse(execFileSync('tailscale',['status','--json'],{encoding:'utf8'}));
const host = net.Self.TailscaleIPs.find(ip=>ip.startsWith('100.'));
if (!host || !net.Self.UserID || !process.env.MYTHE2_DATA_DIR) throw Error('Requires Tailscale and a dedicated test vault');
const allowed = new Set([host,...Object.values(net.Peer).filter(p=>p.UserID===net.Self.UserID).flatMap(p=>p.TailscaleIPs)]);
const port = 39480, authority = `${host}:${port}`, storyId = 'remote-demo';
const page = readFileSync('scripts/control.html');
const permitted = (req:IncomingMessage) => req.headers.host===authority && allowed.has(req.socket.remoteAddress ?? '');
const server = createServer((req,res)=>{
  if(!permitted(req)||req.url!=='/'||req.method!=='GET') return res.writeHead(403).end();
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src ws://${authority}; frame-ancestors 'none'; base-uri 'none'`}).end(page);
});
const sockets = new WebSocketServer({noServer:true,maxPayload:12000});
server.on('upgrade',(req,socket,head)=>{
  if(!permitted(req)||req.url!=='/sync'||req.headers.origin!==`http://${authority}`) return socket.destroy();
  sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws,req));
});
async function initial(){
  const saved=await vault(async tx=>{
    await start(tx,storyId,'char-aurion');
    await configure(tx,{provider:'standin',keys:EMPTY_KEYS});
    return view((await loadCampaign(tx,storyId))!);
  });
  return saved.messages.length ? saved : playTurn({storyId,kind:'open',requestId:'opening',revision:saved.revision});
}
async function main(){
  let state=await initial(), busy=false;
  const world=await vault(loadWorld);
  function send(ws:WebSocket,error=''){
    if(ws.readyState!==WebSocket.OPEN)return;
    if(ws.bufferedAmount>256000)return ws.terminate();
    const receipt=state.latest?.receipt;
    ws.send(JSON.stringify({revision:state.revision,busy,error,count:sockets.clients.size,marks:receipt?.marks,day:receipt?.day,
      place:world.files.find(f=>f.id===state.story.place_id)?.name, messages:state.messages.slice(-6),canUndo:state.messages.length>1}));
  }
  function broadcast(){for(const ws of sockets.clients)send(ws);}
  sockets.on('connection',ws=>{
    broadcast();
    ws.on('close',broadcast);
    ws.on('error',()=>ws.terminate());
    let alive=true;
    ws.on('pong',()=>{alive=true;});
    const pulse=setInterval(()=>{if(!alive)return ws.terminate();alive=false;ws.ping();},15000);
    ws.once('close',()=>clearInterval(pulse));
    ws.on('message',async raw=>{
      if(busy)return send(ws,'Another device is taking a turn.');
      busy=true;
      let error='';
      try{
        const {kind,revision,requestId,text,mode}=JSON.parse(raw.toString());
        if(!['turn','continue','undo','retry'].includes(kind))throw Error();
        broadcast();
        state=await playTurn({storyId,kind,revision,requestId,text,mode});
      }catch(e){error=e instanceof SceneConflictError?'Scene changed. Check before resending.':'Turn rejected. Check your action, location and balance.';}
      finally{busy=false;broadcast();if(error)send(ws,error);}
    });
  });
  server.listen(port,host,()=>console.log(`MythE2 controller http://${authority} · offline sample`));
}
void main();
