// Glow Strike room server: a tiny relay. It only forwards messages between the host and the players of a room.
const http = require('http');
const { WebSocketServer } = require('ws');

const server = http.createServer((req, res) => res.end('Glow Strike server is running'));
const wss = new WebSocketServer({ server });
const rooms = new Map(); // code -> { host, clients: Map(id -> socket) }
let nextId = 1;

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (data) => {
    const m = data.toString();
    if (!ws.room) { // first message: HOST:code or JOIN:code
      const [cmd, code] = m.split(':');
      if (cmd === 'HOST') {
        if (rooms.has(code)) return ws.send('ERR:That room code is already in use, create the room again');
        rooms.set(code, { host: ws, clients: new Map() });
        ws.room = code; ws.role = 'host'; ws.send('OK');
      } else if (cmd === 'JOIN') {
        const r = rooms.get(code);
        if (!r) return ws.send('ERR:No room with this code');
        ws.id = String(nextId++); ws.room = code; ws.role = 'client';
        r.clients.set(ws.id, ws); ws.send('OK'); r.host.send('C:' + ws.id);
      }
      return;
    }
    const r = rooms.get(ws.room);
    if (!r) return;
    if (ws.role === 'host') { // "@id|message" goes to one player
      const i = m.indexOf('|');
      if (m.startsWith('@') && i > 0) {
        const c = r.clients.get(m.slice(1, i));
        if (c && c.readyState === 1) c.send(m.slice(i + 1));
      }
    } else if (r.host.readyState === 1) {
      r.host.send(ws.id + '|' + m);
    }
  });

  ws.on('close', () => {
    const r = rooms.get(ws.room);
    if (!r) return;
    if (ws.role === 'host') {
      r.clients.forEach((c) => { c.send('ERR:The host left the room'); c.close(); });
      rooms.delete(ws.room);
    } else {
      r.clients.delete(ws.id);
      if (r.host.readyState === 1) r.host.send('D:' + ws.id);
    }
  });
});

setInterval(() => wss.clients.forEach((ws) => {
  if (!ws.alive) return ws.terminate();
  ws.alive = false; ws.ping();
}), 25000);

server.listen(process.env.PORT || 8080, () => console.log('Glow Strike server ready'));
