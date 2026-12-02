/* Servidor do Tornex: serve o jogo e o modo online (WebSocket, sem dependências).
   Uso:  node server.js   e abra  http://SEU-IP:3000  (Tornex.html fica na mesma pasta) */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const EQUIPE = { 'the nex':'Dono', 'zteuz':'Sub dono' };
const J = new Map(); let proximo = 1;

const server = http.createServer((req, res) => {
  if(req.url.split('?')[0] === '/' || req.url.split('?')[0] === '/Tornex.html'){
    fs.readFile(path.join(__dirname, 'Tornex.html'), (e, d) => {
      if(e){ res.writeHead(500); res.end('Coloque o Tornex.html na mesma pasta do server.js'); return; }
      res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }); res.end(d);
    });
  }else{ res.writeHead(404); res.end(); }
});

const frame = (txt, op = 1) => {
  const b = Buffer.from(txt), n = b.length; let h;
  if(n < 126) h = Buffer.from([0x80 | op, n]);
  else if(n < 65536){ h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
  else{ h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([h, b]);
};
const enviar = (j, o) => { if(j.sock.writable) j.sock.write(frame(JSON.stringify(o))); };
const todos = (o, menos) => J.forEach(j => { if(j !== menos) enviar(j, o); });
const cor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const num = v => (typeof v === 'number' && isFinite(v)) ? Math.max(-1000, Math.min(1000, v)) : 0;
const pub = j => ({ id:j.id, nick:j.nick, cargo:j.cargo, roupa:j.roupa, x:j.x, y:j.y, z:j.z, yaw:j.yaw });

function limpaRoupa(r, cargo){
  r = r || {};
  const o = { pele:cor(r.pele) ? r.pele : '#232327', camiseta:cor(r.camiseta) ? r.camiseta : '#f4f4f4', calca:cor(r.calca) ? r.calca : '#0c0c0e',
    rosto:r.rosto === 'meu' ? 'meu' : 'sorriso', chapeu:!!r.chapeu, espada:!!r.espada, abobora:!!r.abobora };
  if(!cargo){ o.chapeu = false; o.abobora = false; if(o.rosto === 'meu') o.rosto = 'sorriso'; } /* itens exclusivos da equipe */
  return o;
}
function sair(j){ if(!J.has(j.id)) return; J.delete(j.id); todos({ t:'saiu', id:j.id }); try{ j.sock.destroy(); }catch(e){} }

function mensagem(j, m){
  if(m.t === 'oi' && !j.nick){
    const nick = String(m.nick || '').trim().slice(0, 24); if(!nick) return;
    const k = nick.toLowerCase();
    J.forEach(o => { if(o.nick && o.nick.toLowerCase() === k) sair(o); }); /* mesma conta entrando de novo: a conexão antiga sai */
    j.nick = nick; j.cargo = EQUIPE[k] || ''; j.roupa = limpaRoupa(m.roupa, j.cargo);
    enviar(j, { t:'lista', id:j.id, jogadores:[...J.values()].filter(o => o !== j && o.nick).map(pub) });
    todos({ t:'entrou', j:pub(j) }, j);
  }else if(!j.nick) return;
  else if(m.t === 'p'){ j.x = num(m.x); j.y = Math.max(0, num(m.y)); j.z = num(m.z); j.yaw = num(m.yaw); j.amp = Math.max(0, Math.min(1, num(m.amp))); j.vy = num(m.vy); }
  else if(m.t === 'pedir'){
    const a = J.get(+m.para); if(!a || a === j || a.nick.toLowerCase() === j.nick.toLowerCase()) return; /* ninguém adiciona a si mesmo */
    enviar(a, { t:'pedido', de:j.id, nick:j.nick, roupa:j.roupa });
  }else if(m.t === 'resp'){
    const a = J.get(+m.para); if(!a || a === j) return;
    enviar(a, { t:'resp', de:j.id, nick:j.nick, ok:!!m.ok });
  }
}

server.on('upgrade', (req, sock) => {
  if(req.url !== '/ws' || !req.headers['sec-websocket-key']){ sock.destroy(); return; }
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
    crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64') + '\r\n\r\n');
  const j = { id:proximo++, sock, nick:'', cargo:'', roupa:null, x:0, y:0, z:0, yaw:0, amp:0, vy:0, vivo:true };
  J.set(j.id, j); let buf = Buffer.alloc(0);
  sock.setNoDelay(true);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while(buf.length >= 2){
      const op = buf[0] & 15, mask = buf[1] & 128; let n = buf[1] & 127, o = 2;
      if(n === 126){ if(buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; }
      else if(n === 127){ if(buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; }
      if(n > 65536 || !mask){ sair(j); return; }
      if(buf.length < o + 4 + n) return;
      const k = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n));
      for(let i = 0; i < n; i++) p[i] ^= k[i & 3];
      buf = buf.subarray(o + 4 + n);
      if(op === 8){ sair(j); return; }
      if(op === 9) sock.write(frame(p.toString(), 10));
      else if(op === 10) j.vivo = true;
      else if(op === 1){ try{ mensagem(j, JSON.parse(p.toString())); }catch(e){} }
    }
  });
  sock.on('close', () => sair(j)); sock.on('error', () => sair(j));
});

/* posições de todos, ~15 vezes por segundo */
setInterval(() => {
  const e = [...J.values()].filter(j => j.nick).map(j => [j.id, j.x, j.y, j.z, j.yaw, j.amp, j.vy]);
  if(e.length > 1) todos({ t:'est', e });
}, 66);
/* derruba conexões mortas */
setInterval(() => J.forEach(j => { if(!j.vivo) sair(j); else{ j.vivo = false; if(j.sock.writable) j.sock.write(frame('', 9)); } }), 20000);

server.listen(PORT, () => console.log('Tornex online em http://localhost:' + PORT));
