// Glow Strike room server: a tiny relay. It only forwards messages between the host and the players of a room.
// Rooms survive short connection drops: the host has 90 s and each player 45 s to reconnect.
const http = require('http');
const { WebSocketServer } = require('ws');

const server = http.createServer((req, res) => res.end('Glow Strike server is running'));
const wss = new WebSocketServer({ server });
const rooms = new Map(); // code -> { host, hostTimer, clients: Map(id -> { ws, timer }) }
let nextId = 1;
const open = (ws) => ws && ws.readyState === 1;

function closeRoom(code, why) {
  const r = rooms.get(code);
  if (!r) return;
  r.clients.forEach((c) => { clearTimeout(c.timer); if (open(c.ws)) { c.ws.send('ERR:' + why); c.ws.close(); } });
  rooms.delete(code);
}

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (data) => {
    const m = data.toString();
    if (!ws.room) { // first message: HOST:code  or  JOIN:code[:id]
      const [cmd, code, oldId] = m.split(':');
      if (cmd === 'HOST') {
        const r = rooms.get(code);
        if (r && r.host === null) { // the host is coming back
          clearTimeout(r.hostTimer);
          r.host = ws; ws.room = code; ws.role = 'host'; ws.send('OK');
          r.clients.forEach((c, id) => ws.send('C:' + id));
        } else if (r) {
          return ws.send('ERR:That room code is already in use, create the room again');
        } else {
          rooms.set(code, { host: ws, hostTimer: null, clients: new Map() });
          ws.room = code; ws.role = 'host'; ws.send('OK');
        }
      } else if (cmd === 'JOIN') {
        const r = rooms.get(code);
        if (!r) return ws.send('ERR:No room with this code');
        let id = oldId;
        const rec = id && r.clients.get(id);
        if (rec) { clearTimeout(rec.timer); rec.ws = ws; } // a player is coming back
        else { id = String(nextId++); r.clients.set(id, { ws, timer: null }); if (open(r.host)) r.host.send('C:' + id); }
        ws.id = id; ws.room = code; ws.role = 'client'; ws.send('OK:' + id);
      }
      return;
    }
    const r = rooms.get(ws.room);
    if (!r) return;
    if (ws.role === 'host') { // "@id|message" goes to one player
      const i = m.indexOf('|');
      if (m.startsWith('@') && i > 0) {
        const c = r.clients.get(m.slice(1, i));
        if (c && open(c.ws)) c.ws.send(m.slice(i + 1));
      }
    } else if (open(r.host)) {
      r.host.send(ws.id + '|' + m);
    }
  });

  ws.on('close', () => {
    const code = ws.room;
    const r = rooms.get(code);
    if (!r) return;
    if (ws.role === 'host' && r.host === ws) {
      r.host = null;
      r.hostTimer = setTimeout(() => closeRoom(code, 'The host left the room'), 90000);
    } else if (ws.role === 'client') {
      const c = r.clients.get(ws.id);
      if (c && c.ws === ws) {
        c.ws = null;
        c.timer = setTimeout(() => { r.clients.delete(ws.id); if (open(r.host)) r.host.send('D:' + ws.id); }, 45000);
      }
    }
  });
});

setInterval(() => wss.clients.forEach((ws) => {
  if (!ws.alive) return ws.terminate();
  ws.alive = false; ws.ping();
}), 25000);

server.listen(process.env.PORT || 8080, () => console.log('Glow Strike server ready'));
