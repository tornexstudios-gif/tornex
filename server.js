/* Tornex num arquivo só: o servidor online (WebSocket, sem dependências) e o jogo (HTML) juntos.
   Local:  node server.js  e abra http://localhost:3000
   Render: Build Command  echo ok   |   Start Command  node server.js */
const http = require('http'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const EQUIPE = { 'the nex':'Dono', 'zteuz':'Sub dono' };
const J = new Map(); let proximo = 1;

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if(u === '/health'){ res.writeHead(200); res.end('ok'); }
  else if(u === '/' || u === '/Tornex.html'){ res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JOGO); }
  else{ res.writeHead(404); res.end(); }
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

server.listen(PORT, '0.0.0.0', () => console.log('Tornex online em http://localhost:' + PORT));

/* ================= O JOGO (Tornex.html) ================= */
const JOGO = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1c1d22">
<title>Tornex</title>
<link href="https://fonts.googleapis.com/css2?family=Lilita+One&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%;overflow:hidden;background:#1c1d22;color:#f2f2f5;
  font-family:'Lilita One','Arial Rounded MT Bold',system-ui,sans-serif;user-select:none;-webkit-user-select:none}
#jogo{position:relative;height:100%;height:100dvh;max-width:480px;margin:0 auto;overflow:hidden}

/* ---------- telas ---------- */
.tela{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;padding:20px 40px 30px;display:flex;flex-direction:column;
  opacity:0;visibility:hidden;transform:translateX(60px) scale(.96);
  transition:opacity .35s,transform .45s cubic-bezier(.2,1.2,.35,1),visibility 0s .45s}
.tela.ativa{opacity:1;visibility:visible;transform:none;transition:opacity .35s,transform .45s cubic-bezier(.2,1.2,.35,1),visibility 0s}
.tela.saiu{transform:translateX(-60px) scale(.96)}

/* ---------- logo (fica parada entre o carregamento e o menu) ---------- */
#logoCaixa{position:absolute;left:0;right:0;top:44%;display:flex;justify-content:center;pointer-events:none;z-index:2;
  transform:translateY(-50%);transition:opacity .3s,transform .4s}
#logoCaixa.some{opacity:0;transform:translateY(-70%) scale(.8)}
#logo{width:72%;max-width:340px;filter:drop-shadow(0 10px 18px rgba(0,0,0,.5));
  animation:entraLogo .9s cubic-bezier(.2,1.5,.4,1) both,flutua 3s ease-in-out .9s infinite}
@keyframes entraLogo{from{opacity:0;scale:.2;rotate:-12deg}to{opacity:1;scale:1;rotate:0deg}}
@keyframes flutua{50%{translate:0 -9px}}

/* ---------- carregando ---------- */
#carregando{position:absolute;left:0;right:0;bottom:calc(22px + env(safe-area-inset-bottom));display:flex;justify-content:center;align-items:center;gap:11px;font-size:17px;letter-spacing:2px}
/* três pontinhos: sobem e descem em onda (0,6s) enquanto balançam de lado (2,4s) */
.pontos{display:flex;gap:5px;padding:0 4px}
.pontos i{width:6px;height:6px;animation:lado 1.2s cubic-bezier(.37,0,.63,1) infinite alternate}
.pontos b{display:block;width:6px;height:6px;border-radius:50%;background:#f2f2f5;animation:pula .3s cubic-bezier(.37,0,.63,1) infinite alternate}
.pontos i:nth-child(1),.pontos i:nth-child(1) b{animation-delay:-.4s}
.pontos i:nth-child(2),.pontos i:nth-child(2) b{animation-delay:-.2s}
@keyframes lado{from{transform:translateX(-3.3px)}to{transform:translateX(3.3px)}}
@keyframes pula{from{transform:translateY(4px)}to{transform:translateY(-4px)}}

/* ---------- botões ---------- */
.botao{position:relative;flex-shrink:0;width:100%;height:68px;border:0;border-radius:20px;font:inherit;font-size:24px;
  letter-spacing:2px;cursor:pointer}
.branco{background:#fff;color:#1c1d22;box-shadow:0 5px 0 #b4b6c2}
.vermelho{background:#d03333;color:#fff;box-shadow:0 5px 0 #861c1c}
.botao.desligado{background:#34363f;color:#777a88;box-shadow:0 5px 0 #26272e}
#menu{position:absolute;left:40px;right:40px;bottom:7%;display:none;flex-direction:column;gap:17px}
#menu.mostra{display:flex}
#menu .botao{animation:sobe .6s cubic-bezier(.2,1.4,.4,1) backwards}
#menu .botao:nth-child(2){animation-delay:.12s}
@keyframes sobe{from{opacity:0;transform:translateY(90px) scale(.8)}}

.voltar{align-self:flex-start;margin-left:-22px;width:48px;height:48px;border:0;border-radius:50%;background:none;color:#fff;cursor:pointer;flex-shrink:0}
/* ---------- data de nascimento ---------- */
.data{flex-shrink:0;margin-bottom:26px}
.titulos,.rodas{display:grid;grid-template-columns:1fr 1fr 1fr}
.titulos{text-align:center;color:#8d90a0;font-size:15px;letter-spacing:1px;margin:6px 0 4px}
.rodas{position:relative;height:200px}
.rodas::before{content:"";position:absolute;left:0;right:0;top:80px;height:40px;border-radius:12px;background:#303036;border:1px solid #4a4b53}
.roda{position:relative;height:200px;overflow-y:scroll;scroll-snap-type:y mandatory;scrollbar-width:none;cursor:grab;touch-action:pan-y;
  -webkit-mask-image:linear-gradient(transparent,#000 40%,#000 60%,transparent);mask-image:linear-gradient(transparent,#000 40%,#000 60%,transparent)}
.roda::-webkit-scrollbar{display:none}
.roda::before,.roda::after{content:"";display:block;height:80px}
.roda div{height:40px;line-height:40px;text-align:center;font-size:21px;color:#9a9dac;scroll-snap-align:center;transition:transform .15s,color .15s}
.roda div.sel{color:#fff;font-size:23px;transform:scale(1.08)}

/* ---------- campos ---------- */
label{display:block;font-size:19px;line-height:1.35;margin-bottom:12px}
.campo{position:relative;flex-shrink:0;margin-bottom:24px}
.campo input{width:100%;height:60px;padding:0 18px;border:2px solid #3b3d47;border-radius:14px;background:#25262c;color:#fff;font:inherit;font-size:19px;outline:0;
  user-select:text;-webkit-user-select:text;transition:border-color .2s,box-shadow .2s,transform .2s}
.campo input:focus{border-color:#d03333;box-shadow:0 0 0 4px rgba(208,51,51,.22);transform:scale(1.02)}
.senha input{padding-right:62px}
.olho{position:absolute;right:8px;bottom:8px;width:44px;height:44px;border:0;background:none;color:#aeb1bf;cursor:pointer}
.olho.aberto{color:#fff}
.olho .risco{display:none}.olho.aberto .risco{display:block}

.generos{display:grid;grid-template-columns:1fr 1fr;gap:14px;flex-shrink:0;margin-bottom:16px}
.genero{height:60px;border:2px solid #3b3d47;border-radius:14px;background:#25262c;color:#c9cbd5;font-size:20px;letter-spacing:0}
.genero.marcado{color:#fff}
.genero.marcado[data-g=F]{background:#ec4899;border-color:#ff8cc6;box-shadow:0 0 18px rgba(236,72,153,.55)}
.genero.marcado[data-g=M]{background:#2f7df6;border-color:#85b6ff;box-shadow:0 0 18px rgba(47,125,246,.55)}

#entrar .campo:first-of-type{margin-top:26px}
#entrar .botao{margin-top:40px}
#criar #motivo{margin-top:auto;min-height:22px;margin-bottom:12px;text-align:center;font-size:15px;color:#ff8080;flex-shrink:0}
.treme{animation:treme .4s}
@keyframes treme{20%,60%{translate:-9px 0}40%,80%{translate:9px 0}}

#aviso{position:absolute;z-index:10;left:24px;right:24px;top:14px;padding:15px;border-radius:16px;text-align:center;font-size:18px;background:#d03333;
  box-shadow:0 8px 24px rgba(0,0,0,.45);transform:translateY(-160%);visibility:hidden;transition:transform .45s cubic-bezier(.2,1.4,.4,1),visibility 0s .45s}
#aviso.mostra{transform:none;visibility:visible;transition:transform .45s cubic-bezier(.2,1.4,.4,1)}
#aviso.bom{background:#25a55a}

/* ---------- tela principal ---------- */
#jogo.largo{max-width:none}
#principal{padding:0;background:#26272c;overflow:hidden;overscroll-behavior:none}
.topo{display:flex;align-items:center;gap:8px;height:72px;padding:0 12px;flex-shrink:0}
.pesquisa{flex:1;min-width:0;display:flex;justify-content:flex-end;align-items:center;gap:8px}
#busca{flex:1;min-width:0;width:100%;height:40px;padding:0 14px;border:2px solid #d03333;border-radius:12px;background:#1c1d22;color:#fff;font:inherit;font-size:16px;outline:0;
  user-select:text;-webkit-user-select:text;transition:height .25s,font-size .25s,box-shadow .25s}
#busca::-webkit-search-cancel-button{-webkit-appearance:none}
.icone{width:40px;height:40px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border:0;border-radius:10px;background:none;color:#fff;cursor:pointer}
.icone:focus-visible{outline:2px solid #fff;outline-offset:2px}
#abrirPainel{background:none;box-shadow:none;border-radius:0;-webkit-tap-highlight-color:transparent;outline:none}
#abrirPainel:focus,#abrirPainel:active{background:none;outline:none}
html,body{overscroll-behavior:none}
.marca{display:flex;align-items:center;gap:4px;overflow:hidden;max-width:150px;flex-shrink:0;transition:max-width .3s,opacity .2s,margin .3s}
.marca img{width:92px;display:block}
/* quando clica na pesquisa ela fica maior */
.topo.pesquisando #busca{height:52px;font-size:19px;box-shadow:0 0 0 4px rgba(208,51,51,.25)}
@media (max-width:700px){.topo.pesquisando .marca{max-width:0;opacity:0;margin-right:-8px;visibility:hidden}}
@media (min-width:701px){#busca{max-width:360px;transition:max-width .3s,height .25s,font-size .25s}.topo.pesquisando #busca{max-width:640px}.marca img{width:120px}.marca{max-width:200px}}
#resultado{padding:30px 20px;text-align:center;color:#8d90a0;font-size:17px;overflow-wrap:anywhere}

#fundo{position:absolute;inset:0;z-index:7;background:rgba(0,0,0,.5);opacity:0;visibility:hidden;transition:opacity .3s,visibility .3s}
#painel{position:absolute;z-index:8;top:0;bottom:0;left:0;width:min(62%,260px);padding:16px 12px;background:#1c1d22;border-right:2px solid #d03333;
  display:flex;flex-direction:column;align-items:flex-start;transform:translateX(-100%);visibility:hidden;transition:transform .3s,visibility .3s}
#fundo.aberto{opacity:1;visibility:visible}
#painel.aberto{transform:none;visibility:visible}
#painel{overflow-y:auto}
#menuLado,#menuBaixo{align-self:stretch;display:flex;flex-direction:column;gap:2px}
#menuLado{margin-top:16px}
#linhaMenu{align-self:stretch;width:100%;margin:14px 0;border:0;border-top:2px solid #3a3c46;margin-top:auto}
.mi{display:block;width:100%;padding:12px 8px;border:0;border-radius:0;background:none;box-shadow:none;color:#fff;font:inherit;font-size:18px;text-align:left;cursor:pointer}
.mi.sair{color:#ff6b6b}


/* ---------- catálogo ---------- */
#meuNick{align-self:stretch;margin-top:18px;padding:0 8px;font-size:22px;overflow-wrap:anywhere}
#meuCargo{padding:2px 8px;color:#ff6b6b;font-size:16px}
#abrirCatalogo{position:absolute;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));width:72px;height:72px;margin-left:-36px;border-radius:50%;border:3px solid #fff;background:#d03333;color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.4)}
#catalogo{padding:0;overflow:hidden;background:linear-gradient(#8f93a0,#5d606b)}
#palco{position:relative;flex:1;min-height:0}
#boneco{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab;outline:0}
#boneco:focus-visible{outline:2px solid #fff;outline-offset:-4px}
#fecharCatalogo{position:absolute;top:12px;left:12px;background:rgba(28,29,34,.7);border-radius:50%;width:44px;height:44px}
#folha{flex-shrink:0;width:100%;max-width:760px;align-self:center;height:50%;display:flex;flex-direction:column;overflow:hidden;background:#1c1d22;border-radius:24px 24px 0 0;box-shadow:0 -8px 24px rgba(0,0,0,.35);transition:height .25s}
#folha.arrastando{transition:none}
#puxador{flex-shrink:0;height:30px;display:flex;align-items:center;justify-content:center;cursor:ns-resize;touch-action:none}
#puxador i{width:44px;height:5px;border-radius:3px;background:#7b7e8a}
#abas{flex-shrink:0;display:flex;gap:4px;overflow-x:auto;padding:0 10px;border-bottom:2px solid #31333c;scrollbar-width:none}
#abas button{flex:1 0 auto;padding:8px 8px 12px;margin-bottom:-2px;background:none;border:0;border-bottom:3px solid transparent;color:#8d90a0;font:inherit;font-size:16px;cursor:pointer}
#abas button[aria-selected=true]{color:#fff;border-bottom-color:#d03333}
#abas .divisor{flex:0 0 2px;align-self:center;height:22px;margin:0 6px 2px;border-radius:1px;background:#4a4d5a}
#itens .vazio{text-align:center;padding:28px 10px}
#subabas{flex-shrink:0;padding:12px 14px 0;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}
#subabas[hidden]{display:none}
#subabas button[aria-pressed=false]{background:none;color:#ff8080}
#subabas button{flex:0 0 auto;cursor:pointer;padding:8px 18px;border-radius:18px;border:2px solid #d03333;background:#d03333;color:#fff;font:inherit;font-size:15px}
#itens{flex:1;min-height:0;overflow-y:auto;padding:12px 14px calc(18px + env(safe-area-inset-bottom));color:#c9cbd5}
#itens h3{font-weight:400;font-size:16px;margin:2px 0 8px}
.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:10px;margin-bottom:16px}
.item{display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:6px;padding:8px 6px;min-width:0;border-radius:14px;border:2px solid #3b3d47;background:#25262c;color:#fff;font:inherit;font-size:13px;cursor:pointer}
.item[aria-pressed=true]{border-color:#d03333;background:#3a2427}
.item img{width:100%;max-width:110px;aspect-ratio:1;border-radius:10px;background:#9a9eaa}
.item i{width:56px;height:56px;border-radius:50%;border:2px solid #8d90a0}
.item:focus-visible,#abas button:focus-visible,#puxador:focus-visible,#abrirCatalogo:focus-visible{outline:2px solid #fff;outline-offset:-2px}

/* celulares baixinhos */
@media (max-height:740px){
  .data{margin-bottom:12px}.titulos{margin-top:0}
  .campo{margin-bottom:14px}label{font-size:17px;margin-bottom:7px}
  .campo input,.genero{height:52px}.generos{margin-bottom:8px}.botao{height:60px}.genero{height:52px}
}
#mapas{padding:6px 16px 120px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px}
.mapa{background:none;border:0;color:#fff;font:inherit;font-size:18px;cursor:pointer;text-align:center}
.mapa img,#folhaMapa img{width:100%;aspect-ratio:1;border-radius:14px;display:block;margin-bottom:6px}
#fundoMapa{position:absolute;inset:0;z-index:7;background:rgba(0,0,0,.5);opacity:0;visibility:hidden;transition:opacity .3s,visibility .3s}
#folhaMapa{position:absolute;z-index:8;left:0;right:0;bottom:0;max-width:520px;margin:0 auto;padding:18px 22px calc(20px + env(safe-area-inset-bottom));background:#1c1d22;border-radius:24px 24px 0 0;border-top:2px solid #d03333;
  display:flex;flex-direction:column;align-items:center;gap:12px;transform:translateY(105%);visibility:hidden;transition:transform .35s cubic-bezier(.2,1.1,.4,1),visibility 0s .35s}
#folhaMapa h2{font-weight:400;font-size:28px}
#folhaMapa img{width:min(68%,260px)}
#folhaMapa .botao{display:flex;align-items:center;justify-content:center}
#fundoMapa.aberto{opacity:1;visibility:visible}
#folhaMapa.aberto{transform:none;visibility:visible;transition:transform .35s cubic-bezier(.2,1.1,.4,1)}
#carga{padding:0;align-items:center;justify-content:center;text-align:center;overflow:hidden;background:#111}
#carga>*{position:relative}
#cargaFundo{position:absolute!important;inset:-20px;background-size:cover;background-position:center;filter:blur(16px) brightness(.45)}
#cargaFoto{width:min(62%,260px);aspect-ratio:1;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.6)}
#cargaNome{font-weight:400;font-size:30px;margin-top:16px}
#cargaAutor{font-size:18px;color:#c9cbd5;margin-top:4px}#cargaAutor b{font-weight:400;color:#fff}
#cargaBarra{width:min(60%,240px);height:8px;border-radius:4px;background:rgba(255,255,255,.2);margin-top:26px;overflow:hidden}
#cargaBarra i{display:block;height:100%;background:#fff;transform-origin:left;animation:enche 7s linear forwards}
@keyframes enche{from{transform:scaleX(0)}}
#fecharCarga{position:absolute;top:calc(14px + env(safe-area-inset-top));left:14px;background:rgba(28,29,34,.7);border-radius:50%;width:44px;height:44px;z-index:2}
#fecharCarga[hidden]{display:none}
#partida{padding:0;overflow:hidden;touch-action:none;background:
  radial-gradient(circle at 72% 16%,#fffbe6 0 16px,rgba(255,248,210,.35) 17px 56px,transparent 60px),
  linear-gradient(#2f80ed 0%,#5aaaf5 34%,#cfeaff 52%,#cfeaff 100%)}
#partida #boneco{cursor:default}
.hud{position:absolute;z-index:3;width:48px;height:48px;border-radius:14px;border:1px solid rgba(255,255,255,.28);background:rgba(24,26,32,.5);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
#btnMenu{top:calc(14px + env(safe-area-inset-top));left:14px}
#btnPulo{right:26px;bottom:calc(36px + env(safe-area-inset-bottom));width:80px;height:80px;border-radius:50%;background:rgba(255,255,255,.18)}
#joyBase{position:absolute;z-index:2;width:124px;height:124px;border-radius:50%;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.3);transform:translate(-50%,-50%);display:none;pointer-events:none}
#joyBase i{position:absolute;left:35px;top:35px;width:54px;height:54px;border-radius:50%;background:rgba(255,255,255,.5)}
.vidro{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.3)}
.vidro[hidden],#notif[hidden]{display:none}
.vd{width:min(92%,440px);padding:16px;border-radius:22px;background:rgba(24,26,32,.55);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.2);text-align:center}
.vd p.t{font-size:24px;margin:6px 0 16px}
.l3{display:flex;gap:10px}
.bt{flex:1;height:50px;border:0;border-radius:14px;font:inherit;font-size:16px;cursor:pointer;background:#fff;color:#1c1d22}
.bt.v{background:#d03333;color:#fff}.bt:disabled{opacity:.55}
#perfil{display:flex;align-items:center;gap:10px;margin-top:16px;text-align:left}
#perfil img,#notif img{width:56px;height:56px;border-radius:12px;background:#9a9eaa;flex-shrink:0}
#perfil .pn{flex:1;min-width:0}#perfil b{display:block;font-weight:400;font-size:21px;overflow-wrap:anywhere}#perfil small{color:#c9cbd5;font-size:14px}
#perfil .bt{flex:0 0 auto;height:42px;padding:0 12px;font-size:14px}
#nomes{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden}
#nomes button{position:absolute;transform:translate(-50%,-100%);pointer-events:auto;border:1px solid rgba(255,255,255,.3);border-radius:10px;padding:4px 10px;font:inherit;font-size:14px;color:#fff;background:rgba(24,26,32,.6);cursor:pointer;white-space:nowrap}
#nomes button{text-align:center}
#nomes button i{display:block;font-style:normal;font-weight:700;font-size:11px;letter-spacing:.6px;text-transform:uppercase;margin-bottom:2px}
#nomes button i.dn{color:#ffd54a}#nomes button i.sd{color:#b79cff}
#statusOn{position:absolute;z-index:3;top:calc(24px + env(safe-area-inset-top));left:72px;padding:5px 10px;border-radius:10px;font-size:13px;color:#fff;background:rgba(24,26,32,.5);pointer-events:none}
#vizinho .l3{margin-top:14px}
#notif{position:absolute;z-index:30;left:12px;right:12px;bottom:calc(14px + env(safe-area-inset-bottom));max-width:440px;margin:0 auto;padding:14px;border-radius:20px;background:rgba(24,26,32,.7);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.2);display:flex;flex-direction:column;gap:12px}
#notif .n1{display:flex;align-items:center;gap:12px;font-size:16px}
</style>
</head>
<body>
<main id="jogo">
  <div id="aviso" role="status"></div>

  <section id="inicio" class="tela ativa">
    <div id="carregando">Carregando <span class="pontos" aria-hidden="true"><i><b></b></i><i><b></b></i><i><b></b></i></span></div>
    <div id="menu">
      <button class="botao branco" data-ir="criar">Criar</button>
      <button class="botao vermelho" data-ir="entrar">Entrar</button>
    </div>
  </section>

  <div id="logoCaixa"><img id="logo" alt="Tornex" src="data:image/webp;base64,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"></div>

  <div id="criar" class="tela">
    <button type="button" class="voltar" data-ir="inicio" aria-label="Voltar"></button>
    <div class="data">
      <div class="titulos"><span>Dia</span><span>Mês</span><span>Ano</span></div>
      <div class="rodas"><div class="roda" id="dia"></div><div class="roda" id="mes"></div><div class="roda" id="ano"></div></div>
    </div>
    <div class="campo"><label for="nick">Crie um nick</label><input id="nick" class="nick" maxlength="20" spellcheck="false"></div>
    <div class="campo senha"><label for="senha">Uma senha precisa de mais de 3 caracteres</label><input id="senha" type="password" maxlength="40" autocomplete="new-password"><button type="button" class="olho" aria-label="Mostrar senha"></button></div>
    <div class="generos">
      <button type="button" class="botao genero" data-g="F" aria-pressed="false">Feminino</button>
      <button type="button" class="botao genero" data-g="M" aria-pressed="false">Masculino</button>
    </div>
    <p id="motivo" aria-live="polite"></p>
    <button type="button" class="botao vermelho desligado" id="btnCriar">Criar</button>
  </div>

  <div id="entrar" class="tela">
    <button type="button" class="voltar" data-ir="inicio" aria-label="Voltar"></button>
    <div class="campo"><label for="nick2">Coloque seu nick</label><input id="nick2" class="nick" maxlength="20" spellcheck="false" autocomplete="username"></div>
    <div class="campo senha"><label for="senha2">Coloque sua senha</label><input id="senha2" type="password" maxlength="40" autocomplete="current-password"><button type="button" class="olho" aria-label="Mostrar senha"></button></div>
    <button type="button" class="botao vermelho" id="btnEntrar">Entrar</button>
  </div>
  <section id="principal" class="tela">
    <header class="topo">
      <div class="marca">
        <button type="button" class="icone" id="abrirPainel" aria-label="Abrir menu" aria-expanded="false"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
        <img id="logoPequena" alt="Tornex">
      </div>
      <div class="pesquisa" id="formBusca" role="search">
        <input id="busca" type="search" placeholder="Pesquisar" aria-label="Pesquisar jogos" enterkeyhint="search" autocomplete="off" maxlength="40">
        <button type="button" class="icone" id="btnBusca" aria-label="Pesquisar"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg></button>
      </div>
    </header>
    <div id="resultado" aria-live="polite"></div>
    <div id="mapas"><button type="button" class="mapa" id="cartaoMapa"><img id="fotoMapa" alt=""><span>Baseplate</span></button></div>
    <div id="fundoMapa"></div>
    <div id="folhaMapa" role="dialog" aria-label="Baseplate"><h2>Baseplate</h2><img id="fotoMapa2" alt=""><button type="button" class="botao vermelho" id="jogar" aria-label="Jogar"><svg width="36" height="36" viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="#fff"/></svg></button></div>
    <button type="button" id="abrirCatalogo" aria-label="Abrir catálogo"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-1 3-7 3-8 0Z"/></svg></button>
    <div id="fundo"></div>
    <aside id="painel" aria-label="Menu">
      <button type="button" class="icone" id="fecharPainel" aria-label="Fechar menu"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <p id="meuNick"></p><p id="meuCargo"></p>
      <nav id="menuLado" aria-label="Opções"><button type="button" class="mi" data-menu="configuracoes"><span>Configurações</span></button><button type="button" class="mi" data-menu="grupos"><span>Grupos</span></button><button type="button" class="mi" data-menu="codigo"><span>Resgatar código</span></button><button type="button" class="mi" data-menu="mensagens"><span>Mensagens</span></button><button type="button" class="mi" data-menu="trocas"><span>Troca de itens</span></button><button type="button" class="mi" data-menu="ajuda"><span>Ajuda e segurança</span></button></nav><hr id="linhaMenu"><nav id="menuBaixo"><button type="button" class="mi" data-menu="studio"><span>Tornex Studio</span></button><button type="button" class="mi sair" data-menu="sair"><span>Sair da conta</span></button></nav>
    </aside>
  </section>
  <section id="carga" class="tela">
    <div id="cargaFundo"></div>
    <button type="button" class="icone" id="fecharCarga" aria-label="Voltar" hidden><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <img id="cargaFoto" alt=""><h2 id="cargaNome">Baseplate</h2><p id="cargaAutor">Feito por <b>The nex</b></p><div id="cargaBarra"><i></i></div>
  </section>

  <section id="partida" class="tela">
    <button type="button" class="hud" id="btnMenu" aria-label="Menu"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
    <div id="nomes"></div><div id="statusOn"></div>
    <div id="joyBase"><i id="joyKnob"></i></div>
    <button type="button" class="hud" id="btnPulo" aria-label="Pular"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
    <div class="vidro" id="pausa" hidden><div class="vd">
      <div class="l3"><button type="button" class="bt v" data-p="sair">Sair</button><button type="button" class="bt" data-p="regen">Regenerar</button><button type="button" class="bt" data-p="cont">Continuar no jogo</button></div>
      <div id="perfil"><img id="perfilFoto" alt=""><div class="pn"><b id="perfilNick"></b><small id="perfilArroba"></small></div></div>
    </div></div>
    <div class="vidro" id="vizinho" hidden><div class="vd"><div id="perfil"><img id="vizFoto" alt=""><div class="pn"><b id="vizNick"></b><small id="vizArroba"></small></div><button type="button" class="bt" id="vizAmigo">Adicionar amigo</button></div><div class="l3"><button type="button" class="bt" id="vizFechar">Fechar</button></div></div></div>
    <div class="vidro" id="confirma" hidden><div class="vd"><p class="t">Você tem certeza?</p><div class="l3"><button type="button" class="bt v" data-c="sim">Sim</button><button type="button" class="bt" data-c="nao">Não</button></div></div></div>
  </section>

  <div id="notif" hidden><div class="n1"><img id="notifFoto" alt=""><span id="notifTexto"></span></div><div class="l3"><button type="button" class="bt" id="aceitar">Aceitar</button><button type="button" class="bt v" id="recusar">Recusar</button></div></div>

  <section id="catalogo" class="tela">
    <div id="palco">
      <canvas id="boneco" tabindex="0" aria-label="Seu personagem. Arraste para girar."></canvas>
      <button type="button" class="icone" id="fecharCatalogo" aria-label="Voltar"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4 7 12l8 8"/></svg></button>
    </div>
    <div id="folha">
      <div id="puxador" role="button" tabindex="0" aria-label="Subir ou descer o catálogo"><i></i></div>
      <nav id="abas" role="tablist">
        <button type="button" role="tab" data-aba="avatares" aria-selected="true">Avatares</button>
        <button type="button" role="tab" data-aba="corpo" aria-selected="false">Corpo</button>
        <button type="button" role="tab" data-aba="roupas" aria-selected="false">Roupas</button>
        <button type="button" role="tab" data-aba="acessorios" aria-selected="false">Acessórios</button>
        <span class="divisor" role="separator" aria-hidden="true"></span>
        <button type="button" role="tab" data-aba="loja" aria-selected="false">Loja</button>
      </nav>
      <div id="subabas" hidden><button type="button" data-sub="cabeca" aria-pressed="true">Cabeça</button><button type="button" data-sub="rosto" aria-pressed="false">Rosto</button><button type="button" data-sub="frente" aria-pressed="false">Frente</button><button type="button" data-sub="costas" aria-pressed="false">Costas</button><button type="button" data-sub="cintura" aria-pressed="false">Cintura</button><button type="button" data-sub="maos" aria-pressed="false">Mãos</button></div>
      <div id="itens"></div>
    </div>
  </section>
</main>

<script>
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

/* ---------- ícones ---------- */
$$('.voltar').forEach(b => b.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4 7 12l8 8"/></svg>');
$$('.olho').forEach(b => b.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12q4-7 10-7t10 7q-4 7-10 7T2 12Z"/><circle cx="12" cy="12" r="3"/><path class="risco" d="M4 20 20 4"/></svg>');

/* ---------- troca de telas ---------- */
let atual = 'inicio';
function irPara(id){
  if(id === atual) return;
  $('#' + atual).classList.remove('ativa');
  $('#' + atual).classList.toggle('saiu', id !== 'inicio');
  $('#' + id).classList.remove('saiu');
  $('#' + id).classList.add('ativa');
  $('#logoCaixa').classList.toggle('some', id !== 'inicio');
  $('#jogo').classList.toggle('largo', id === 'principal' || id === 'catalogo' || id === 'partida');
  $('#' + id).scrollTop = 0;
  atual = id;
  if(id === 'criar') posicionarRodas();
}

/* depois de 4 segundos aparecem os botões */
setTimeout(() => {
  $('#carregando').style.display = 'none';
  $('#menu').classList.add('mostra');
}, 4000);

$$('[data-ir]').forEach(b => b.addEventListener('click', () => irPara(b.dataset.ir)));

/* ---------- rodas da data ---------- */
const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const hoje = new Date();
const anos = []; for(let a = hoje.getFullYear(); a >= 1940; a--) anos.push(a);
const escolha = { dia: 0, mes: 0, ano: anos.indexOf(2012) };

function preencher(id, lista){
  const r = $('#' + id);
  r.innerHTML = lista.map(v => \`<div>\${v}</div>\`).join('');
  marcar(id);
}
function marcar(id){
  [...$('#' + id).children].forEach((el, i) => el.classList.toggle('sel', i === escolha[id]));
}
function ajustarDias(){
  const total = new Date(anos[escolha.ano], escolha.mes + 1, 0).getDate();
  if($('#dia').children.length === total) return;
  escolha.dia = Math.min(escolha.dia, total - 1);
  preencher('dia', Array.from({length: total}, (_, i) => i + 1));
  $('#dia').scrollTop = escolha.dia * 40;
}
function posicionarRodas(){
  requestAnimationFrame(() => ['dia','mes','ano'].forEach(id => $('#' + id).scrollTop = escolha[id] * 40));
}
preencher('mes', meses);
preencher('ano', anos);
ajustarDias();

['dia','mes','ano'].forEach(id => {
  const r = $('#' + id);
  r.addEventListener('scroll', () => {
    if(atual !== 'criar') return;
    const i = Math.max(0, Math.min(r.children.length - 1, Math.round(r.scrollTop / 40)));
    if(i === escolha[id]) return;
    escolha[id] = i; marcar(id);
    if(id !== 'dia') ajustarDias();
  });
  /* tocar num número leva até ele */
  r.addEventListener('click', e => {
    const i = [...r.children].indexOf(e.target);
    if(i >= 0) r.scrollTo({top: i * 40, behavior: 'smooth'});
  });
});

/* ---------- nick, senha e gênero ---------- */
let genero = null;
/* nick: só letras, números e espaço */
$$('.nick').forEach(c => {
  const limpar = () => {
    const limpo = c.value.replace(/[^\\p{L}\\p{N} ]/gu, '').replace(/ {2,}/g, ' ').replace(/^ /, '');
    if(limpo !== c.value){ c.value = limpo; tremer(c); }
    conferir();
  };
  c.addEventListener('input', e => { if(e.isComposing) conferir(); else limpar(); });
  c.addEventListener('compositionend', limpar);
  c.addEventListener('blur', limpar);
});
$('#senha').addEventListener('input', conferir);

$$('.genero').forEach(b => b.addEventListener('click', () => {
  genero = b.dataset.g;
  $$('.genero').forEach(o => {
    o.classList.toggle('marcado', o === b);
    o.setAttribute('aria-pressed', o === b);
  });
  conferir();
}));

$$('.olho').forEach(b => b.addEventListener('click', () => {
  const c = b.parentElement.querySelector('input');
  c.type = c.type === 'password' ? 'text' : 'password';
  b.classList.toggle('aberto', c.type === 'text');
}));

function nickValido(n){ return /^[\\p{L}\\p{N} ]+$/u.test(n) && n.trim().length > 0; }

/* o botão Criar só fica vermelho com tudo preenchido e um nick livre */
function oQueFalta(){
  const nick = $('#nick').value.trim();
  if(nickValido(nick) && lerContas()[chave(nick)]) return 'Esse nick já existe, escolha outro';
  const falta = [];
  if(!nickValido(nick)) falta.push('nick');
  if($('#senha').value.length <= 3) falta.push('senha com mais de 3 caracteres');
  if(genero === null) falta.push('gênero');
  return falta.length ? 'Falta: ' + falta.join(', ') : '';
}
function conferir(){
  const falta = oQueFalta();
  $('#btnCriar').classList.toggle('desligado', falta !== '');
  /* só avisa depois que a pessoa começou a preencher */
  const comecou = $('#nick').value || $('#senha').value || genero;
  $('#motivo').textContent = comecou ? falta : '';
}

function tremer(el){
  el.classList.remove('treme'); void el.offsetWidth; el.classList.add('treme');
}
let tempoAviso;
function avisar(texto, bom){
  const a = $('#aviso');
  a.textContent = texto;
  a.classList.toggle('bom', !!bom);
  a.classList.add('mostra');
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => a.classList.remove('mostra'), 2600);
}

/* toque no botão ou Enter no teclado */
function aoEnviar(botao, campos, fazer){
  $(botao).addEventListener('click', fazer);
  $$(campos).forEach(c => c.addEventListener('keydown', e => {
    if(e.key === 'Enter' && !e.isComposing){ e.preventDefault(); fazer(); }
  }));
}

/* ---------- contas (salvas só neste aparelho) ---------- */
/* contas fixas da equipe */
const EQUIPE = {
  'u:the nex': { nick:'The nex', cargo:'Dono', senha:'5646ee894c9c1d08ca3856cbfb0d0669e9aceacc1c8bbb190ef14cbcf2a9563c' },
  'u:zteuz': { nick:'Zteuz', cargo:'Sub dono', senha:'e7e349e6a6995314bce23061455ae76c57fa4e8886c8c52162c948e648f6d4c1' }
};
let memoria = {};
function lerContas(){
  let salvas = memoria;
  try{ salvas = JSON.parse(localStorage.getItem('tornex_contas')) || memoria; }catch(e){}
  return { ...salvas, ...EQUIPE };
}
function salvarContas(c){
  memoria = c;
  try{ localStorage.setItem('tornex_contas', JSON.stringify(c)); }catch(e){}
}
const chave = n => 'u:' + n.trim().toLowerCase();
/* SHA-256: funciona em qualquer navegador, com ou sem https */
function embaralhar(texto){
  const primos = []; for(let n = 2; primos.length < 64; n++) if(primos.every(p => n % p)) primos.push(n);
  const frac = v => ((v - Math.floor(v)) * 4294967296) >>> 0;
  const K = primos.map(p => frac(Math.cbrt(p))), H = primos.slice(0,8).map(p => frac(Math.sqrt(p)));
  const b = [...new TextEncoder().encode(texto)], bits = b.length * 8;
  b.push(128); while(b.length % 64 !== 56) b.push(0);
  for(let i = 7; i >= 0; i--) b.push(Math.floor(bits / 2**(8*i)) & 255);
  const r = (x,n) => (x >>> n) | (x << (32-n));
  for(let o = 0; o < b.length; o += 64){
    const w = [];
    for(let i = 0; i < 64; i++) w[i] = i < 16 ? (b[o+4*i]<<24 | b[o+4*i+1]<<16 | b[o+4*i+2]<<8 | b[o+4*i+3]) >>> 0
      : (w[i-16] + (r(w[i-15],7)^r(w[i-15],18)^(w[i-15]>>>3)) + w[i-7] + (r(w[i-2],17)^r(w[i-2],19)^(w[i-2]>>>10))) >>> 0;
    let [a,B,c,d,e,f,g,h] = H;
    for(let i = 0; i < 64; i++){
      const t1 = (h + (r(e,6)^r(e,11)^r(e,25)) + ((e&f)^(~e&g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a,2)^r(a,13)^r(a,22)) + ((a&B)^(a&c)^(B&c))) >>> 0;
      [h,g,f,e,d,c,B,a] = [g,f,e,(d+t1)>>>0,c,B,a,(t1+t2)>>>0];
    }
    [a,B,c,d,e,f,g,h].forEach((v,i) => H[i] = (H[i]+v) >>> 0);
  }
  return H.map(v => v.toString(16).padStart(8,'0')).join('');
}

aoEnviar('#btnCriar', '#criar input', async () => {
  const nick = $('#nick').value.trim(), senha = $('#senha').value;
  const falta = oQueFalta();
  if(falta){ conferir(); $('#motivo').textContent = falta; tremer($('#btnCriar')); avisar(falta); return; }
  const hash = await embaralhar(chave(nick) + ':' + senha);
  const contas = lerContas();
  if(contas[chave(nick)]) return; /* toque duplo */
  const d = escolha;
  contas[chave(nick)] = { nick, senha: hash, genero,
    nascimento: \`\${anos[d.ano]}-\${String(d.mes+1).padStart(2,'0')}-\${String(d.dia+1).padStart(2,'0')}\` };
  salvarContas(contas);
  $('#nick').value = ''; $('#senha').value = ''; genero = null;
  $$('.genero').forEach(o => { o.classList.remove('marcado'); o.setAttribute('aria-pressed', false); });
  conferir();
  abrirPrincipal(contas[chave(nick)]);
});

aoEnviar('#btnEntrar', '#entrar input', async () => {
  const nick = $('#nick2').value.trim(), senha = $('#senha2').value;
  const botao = $('#btnEntrar');
  if(!nick || !senha){ tremer(botao); avisar('Coloque seu nick e sua senha'); return; }
  const hash = await embaralhar(chave(nick) + ':' + senha);
  const conta = lerContas()[chave(nick)];
  if(!conta || conta.senha !== hash){ tremer(botao); avisar('Nick ou senha errados'); return; }
  $('#nick2').value = ''; $('#senha2').value = '';
  abrirPrincipal(conta);
});

/* ---------- tela principal ---------- */
$('#logoPequena').src = $('#logo').src;
function abrirPrincipal(conta){
  usuario = conta; fotos = {}; carregarRoupa();
  if(programa) desenharRosto();
  $('#meuNick').textContent = conta.nick;
  $('#meuCargo').textContent = conta.cargo || '';
  document.activeElement.blur();
  $('#aviso').classList.remove('mostra');
  irPara('principal');
}
const topo = $('.topo');
$('#formBusca').addEventListener('focusin', () => topo.classList.add('pesquisando'));
$('#formBusca').addEventListener('focusout', e => {
  if(!$('#formBusca').contains(e.relatedTarget)) topo.classList.remove('pesquisando');
});
/* a lupa não tira o foco antes do clique */
$('#btnBusca').addEventListener('pointerdown', e => e.preventDefault());
aoEnviar('#btnBusca', '#busca', () => {
  const texto = $('#busca').value.trim();
  if(!texto){ $('#busca').focus(); return; }
  $('#resultado').textContent = 'Nenhum jogo encontrado para "' + texto + '"';
  $('#busca').blur();
});
$('#busca').addEventListener('input', () => { if(!$('#busca').value) $('#resultado').textContent = ''; });

function painel(abrir){
  $('#painel').classList.toggle('aberto', abrir);
  $('#fundo').classList.toggle('aberto', abrir);
  $('#abrirPainel').setAttribute('aria-expanded', abrir);
}
$('#abrirPainel').addEventListener('click', () => painel(true));
$('#fecharPainel').addEventListener('click', () => painel(false));
$('#fundo').addEventListener('click', () => painel(false));
document.addEventListener('keydown', e => { if(e.key === 'Escape') painel(false); });

$$('[data-menu]').forEach(b => b.addEventListener('click', () => {
  const a = b.dataset.menu;
  if(a === 'sair'){ painel(false); irPara('inicio'); avisar('Você saiu da conta', true); }
  else avisar(b.textContent + ': em breve');
}));

/* ================= CATÁLOGO ================= */
/* skin do personagem walk: UVs + textura */
const UVS = [0.55518,0.87109,0.46436,0.87109,0.46436,0.75391,0.55518,0.75391,0.55811,0.87109,0.55518,0.87891,0.46436,0.87891,0.46143,0.87109,0.46143,0.75391,0.46436,0.74609,0.55518,0.74609,0.55811,0.75391,0.55811,0.37891,0.55811,0.49609,0.55518,0.49609,0.55518,0.37891,0.46436,0.49609,0.46436,0.37891,0.46143,0.49609,0.46143,0.37891,0.49658,0.23828,0.49658,0.35547,0.45264,0.35547,0.45264,0.23828,0.46143,0.74609,0.46143,0.62891,0.46436,0.62891,0.55518,0.62891,0.55811,0.62891,0.55811,0.74609,0.34717,0.35547,0.34717,0.23828,0.39111,0.23828,0.39111,0.35547,0.55811,0.50391,0.55518,0.50391,0.46436,0.50391,0.46143,0.50391,0.46436,0.62109,0.46143,0.62109,0.55518,0.62109,0.55811,0.62109,0.70166,0.62109,0.61084,0.62109,0.61084,0.50391,0.70166,0.50391,0.70459,0.62109,0.70166,0.62891,0.61084,0.62891,0.60791,0.62109,0.60791,0.50391,0.61084,0.49609,0.70166,0.49609,0.70459,0.50391,0.70459,0.62891,0.70459,0.74609,0.70166,0.74609,0.61084,0.74609,0.60791,0.74609,0.60791,0.62891,0.54932,0.23828,0.54932,0.35547,0.50537,0.35547,0.50537,0.23828,0.60791,0.99609,0.60791,0.87891,0.61084,0.87891,0.61084,0.99609,0.70166,0.87891,0.70166,0.99609,0.70459,0.87891,0.70459,0.99609,0.3999,0.35547,0.3999,0.23828,0.44385,0.23828,0.44385,0.35547,0.70459,0.75391,0.70166,0.75391,0.61084,0.75391,0.60791,0.75391,0.61084,0.87109,0.60791,0.87109,0.70166,0.87109,0.70459,0.87109,0.26221,0.87109,0.17139,0.87109,0.17139,0.75391,0.26221,0.75391,0.26514,0.87109,0.26221,0.87891,0.17139,0.87891,0.16846,0.87109,0.16846,0.75391,0.17139,0.74609,0.26221,0.74609,0.26514,0.75391,0.26514,0.37891,0.26514,0.49609,0.26221,0.49609,0.26221,0.37891,0.17139,0.49609,0.17139,0.37891,0.16846,0.49609,0.16846,0.37891,0.60205,0.23828,0.60205,0.35547,0.55811,0.35547,0.55811,0.23828,0.16846,0.74609,0.16846,0.62891,0.17139,0.62891,0.26221,0.62891,0.26514,0.62891,0.26514,0.74609,0.66357,0.35547,0.66357,0.23828,0.70752,0.23828,0.70752,0.35547,0.26514,0.50391,0.26221,0.50391,0.17139,0.50391,0.16846,0.50391,0.17139,0.62109,0.16846,0.62109,0.26221,0.62109,0.26514,0.62109,0.40869,0.62109,0.31787,0.62109,0.31787,0.50391,0.40869,0.50391,0.41162,0.62109,0.40869,0.62891,0.31787,0.62891,0.31494,0.62109,0.31494,0.50391,0.31787,0.49609,0.40869,0.49609,0.41162,0.50391,0.41162,0.62891,0.41162,0.74609,0.40869,0.74609,0.31787,0.74609,0.31494,0.74609,0.31494,0.62891,0.65478,0.23828,0.65478,0.35547,0.61084,0.35547,0.61084,0.23828,0.31494,0.99609,0.31494,0.87891,0.31787,0.87891,0.31787,0.99609,0.40869,0.87891,0.40869,0.99609,0.41162,0.87891,0.41162,0.99609,0.14795,0.21094,0.14795,0.09375,0.19189,0.09375,0.19189,0.21094,0.41162,0.75391,0.40869,0.75391,0.31787,0.75391,0.31494,0.75391,0.31787,0.87109,0.31494,0.87109,0.40869,0.87109,0.41162,0.87109,0.11572,0.49609,0.024902,0.49609,0.024902,0.25391,0.11572,0.25391,0.11865,0.49609,0.11572,0.50391,0.024902,0.50391,0.021973,0.49609,0.021973,0.25391,0.024902,0.24609,0.11572,0.24609,0.11865,0.25391,0.11865,0.50391,0.11865,0.62109,0.11572,0.62109,0.024902,0.62109,0.021973,0.62109,0.021973,0.50391,0.33765,0.24023,0.33765,0.35742,0.24683,0.35742,0.24683,0.24023,0.021973,0.99609,0.021973,0.87891,0.024902,0.87891,0.024902,0.99609,0.11572,0.87891,0.11572,0.99609,0.11865,0.87891,0.11865,0.99609,0.14795,0.35742,0.14795,0.24023,0.23877,0.24023,0.23877,0.35742,0.11865,0.62891,0.11572,0.62891,0.024902,0.62891,0.021973,0.62891,0.024902,0.87109,0.021973,0.87109,0.11572,0.87109,0.11865,0.87109,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.88086,0.98438,0.90981,0.76979,0.91748,0.76562,0.92126,0.76562,0.91504,0.76979,0.90331,0.78164,0.90977,0.78164,0.89897,0.79938,0.90625,0.79938,0.89745,0.82031,0.90501,0.82031,0.89745,0.92969,0.90501,0.92969,0.89897,0.95062,0.90625,0.95062,0.90331,0.96836,0.90977,0.96836,0.90981,0.98021,0.91504,0.98021,0.91748,0.98438,0.92126,0.98438,0.92553,0.76562,0.92095,0.76979,0.91707,0.78164,0.91447,0.79938,0.91356,0.82031,0.91356,0.92969,0.91447,0.95062,0.91707,0.96836,0.92095,0.98021,0.92553,0.98438,0.93017,0.76562,0.92736,0.76979,0.92499,0.78164,0.9234,0.79938,0.92284,0.82031,0.92284,0.92969,0.9234,0.95062,0.92499,0.96836,0.92736,0.98021,0.93017,0.98438,0.93503,0.76562,0.93409,0.76979,0.93329,0.78164,0.93275,0.79938,0.93256,0.82031,0.93256,0.92969,0.93275,0.95062,0.93329,0.96836,0.93409,0.98021,0.93503,0.98438,0.93997,0.76562,0.94091,0.76979,0.94171,0.78164,0.94225,0.79938,0.94244,0.82031,0.94244,0.92969,0.94225,0.95062,0.94171,0.96836,0.94091,0.98021,0.93997,0.98438,0.94483,0.76562,0.94764,0.76979,0.95001,0.78164,0.9516,0.79938,0.95216,0.82031,0.95216,0.92969,0.9516,0.95062,0.95001,0.96836,0.94764,0.98021,0.94483,0.98438,0.94947,0.76562,0.95405,0.76979,0.95793,0.78164,0.96053,0.79938,0.96144,0.82031,0.96144,0.92969,0.96053,0.95062,0.95793,0.96836,0.95405,0.98021,0.94947,0.98438,0.95374,0.76562,0.95996,0.76979,0.96523,0.78164,0.96875,0.79938,0.96999,0.82031,0.96999,0.92969,0.96875,0.95062,0.96523,0.96836,0.95996,0.98021,0.95374,0.98438,0.95752,0.76562,0.96519,0.76979,0.97169,0.78164,0.97603,0.79938,0.97755,0.82031,0.97755,0.92969,0.97603,0.95062,0.97169,0.96836,0.96519,0.98021,0.95752,0.98438];
const TEX_SKIN = "data:image/png;base64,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BAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIoDizYEG50kNQvTasX19UegYAAAD+MXcAAAAAQAJ1lR6A6vetJ590F8kE506NieVHO1sm/f8zRW1jpUe4YsrnBis9wlUzmf6cLuaJb8+t9Agk17mj09+/wIQiAEACIs3E8qP2f630CAAAJOQRAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABOoqPQCTw8v/+USlR7jqbn30a5UeAQAAYNzcAQAAAAAJCAAAAACQgAAAAAAACRRnFiwoV3oIqteG9euLiIg1q9dM+vOoc0dnUekZAAAAxssdAAAAAJCAXwEAUshwlwpMNF/99/2VHoFxKmobKz0C47R+5VvuWATelwAAl+BbTz7pIrJKvbx6TaVHAACAivIIAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAnUb1q8vKj0EAAAAcHW5AwAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABAQAAAAASEAAAAAAgAQEAAAAAEqir9ABMDp07OotKzwAAAMD7cwcAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACQgAAAAAEACAgAAAAAkIAAAAABAAgIAAAAAJCAAAAAAQAICAAAAACRQV+kBAK6Fzh2dRaVngGy+clulJwAA/pYAAJdgw/r1LiIBAICq5BEAAAAASEAAAAAAgAQEAAAAAEhAAAAAAIAEBAAAAABIQAAAAACABP4fgTdQGwcum8QAAAAASUVORK5CYII=";
const OBJ = \`g Player1
v 0.065 101.945 0.5
v 0.065 100.075 0.5
v 0.935 100.075 0.5
v 0.935 101.945 0.5
v 0.065 102.01 0.435
v 0 101.945 0.435
v 0 100.075 0.435
v 0.065 100.01 0.435
v 0.935 100.01 0.435
v 1 100.075 0.435
v 1 101.945 0.435
v 0.935 102.01 0.435
v 0.065 102.01 0.435
v 0.065 102.01 -0.435
v 0 101.945 -0.435
v 0 101.945 0.435
v 0 100.075 -0.435
v 0 100.075 0.435
v 0.065 100.01 -0.435
v 0.065 100.01 0.435
v 0.065 100.01 0.435
v 0.065 100.01 -0.435
v 0.935 100.01 -0.435
v 0.935 100.01 0.435
v 0.935 100.01 0.435
v 0.935 100.01 -0.435
v 1 100.075 -0.435
v 1 101.945 -0.435
v 0.935 102.01 -0.435
v 0.935 102.01 0.435
v 0.935 102.01 0.435
v 0.935 102.01 -0.435
v 0.065 102.01 -0.435
v 0.065 102.01 0.435
v 0.065 102.01 -0.435
v 0.065 101.945 -0.5
v 0.065 100.075 -0.5
v 0.065 100.01 -0.435
v 0.935 100.075 -0.5
v 0.935 100.01 -0.435
v 0.935 101.945 -0.5
v 0.935 102.01 -0.435
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 0 -1
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 1 0
f 1/1 2/2 3/3
f 1/1 3/3 4/4
f 1/1 5/5 6/6
f 1/1 6/6 7/7
f 1/1 7/7 2/2
f 2/2 7/7 8/8
f 2/2 8/8 9/9
f 2/2 9/9 3/3
f 3/3 9/9 10/10
f 3/3 10/10 11/11
f 3/3 11/11 4/4
f 4/4 11/11 12/12
f 4/4 12/12 5/5
f 4/4 5/5 1/1
f 13/13 14/14 15/15
f 13/13 15/15 16/16
f 16/16 15/15 17/17
f 16/16 17/17 18/18
f 18/18 17/17 19/19
f 18/18 19/19 20/20
f 21/21 22/22 23/23
f 21/21 23/23 24/24
f 25/25 26/26 27/27
f 25/25 27/27 10/10
f 10/10 27/27 28/28
f 10/10 28/28 11/11
f 11/11 28/28 29/29
f 11/11 29/29 30/30
f 31/31 32/32 33/33
f 31/31 33/33 34/34
f 35/35 36/36 15/15
f 15/15 36/36 37/37
f 15/15 37/37 17/17
f 17/17 37/37 38/38
f 38/38 37/37 39/39
f 38/38 39/39 40/40
f 40/40 39/39 27/27
f 27/27 39/39 41/41
f 27/27 41/41 28/28
f 28/28 41/41 42/42
f 42/42 41/41 36/36
f 42/42 36/36 35/35
f 41/41 39/39 37/37
f 41/41 37/37 36/36
g Player2
v -0.935 101.945 0.5
v -0.935 100.075 0.5
v -0.065 100.075 0.5
v -0.065 101.945 0.5
v -0.935 102.01 0.435
v -1 101.945 0.435
v -1 100.075 0.435
v -0.935 100.01 0.435
v -0.065 100.01 0.435
v 0 100.075 0.435
v 0 101.945 0.435
v -0.065 102.01 0.435
v -0.935 102.01 0.435
v -0.935 102.01 -0.435
v -1 101.945 -0.435
v -1 100.075 -0.435
v -0.935 100.01 -0.435
v -0.935 100.01 0.435
v -0.935 100.01 0.435
v -0.935 100.01 -0.435
v -0.065 100.01 -0.435
v -0.065 100.01 0.435
v -0.065 100.01 0.435
v -0.065 100.01 -0.435
v 0 100.075 -0.435
v 0 100.075 0.435
v 0 101.945 -0.435
v 0 101.945 0.435
v -0.065 102.01 -0.435
v -0.065 102.01 0.435
v -0.065 102.01 0.435
v -0.065 102.01 -0.435
v -0.935 102.01 -0.435
v -0.935 102.01 0.435
v -0.935 102.01 -0.435
v -0.935 101.945 -0.5
v -0.935 100.075 -0.5
v -0.935 100.01 -0.435
v -0.065 100.075 -0.5
v -0.065 100.01 -0.435
v -0.065 101.945 -0.5
v -0.065 102.01 -0.435
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 0 -1
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 1 0
f 43/43 44/44 45/45
f 43/43 45/45 46/46
f 43/43 47/47 48/48
f 43/43 48/48 49/49
f 43/43 49/49 44/44
f 44/44 49/49 50/50
f 44/44 50/50 51/51
f 44/44 51/51 45/45
f 45/45 51/51 52/52
f 45/45 52/52 53/53
f 45/45 53/53 46/46
f 46/46 53/53 54/54
f 46/46 54/54 47/47
f 46/46 47/47 43/43
f 55/55 56/56 57/57
f 55/55 57/57 48/48
f 48/48 57/57 58/58
f 48/48 58/58 49/49
f 49/49 58/58 59/59
f 49/49 59/59 60/60
f 61/61 62/62 63/63
f 61/61 63/63 64/64
f 65/65 66/66 67/67
f 65/65 67/67 68/68
f 68/68 67/67 69/69
f 68/68 69/69 70/70
f 70/70 69/69 71/71
f 70/70 71/71 72/72
f 73/73 74/74 75/75
f 73/73 75/75 76/76
f 77/77 78/78 57/57
f 57/57 78/78 79/79
f 57/57 79/79 58/58
f 58/58 79/79 80/80
f 80/80 79/79 81/81
f 80/80 81/81 82/82
f 82/82 81/81 67/67
f 67/67 81/81 83/83
f 67/67 83/83 69/69
f 69/69 83/83 84/84
f 84/84 83/83 78/78
f 84/84 78/78 77/77
f 83/83 81/81 79/79
f 83/83 79/79 78/78
g Player3
v 1.065 103.945 0.5
v 1.065 102.075 0.5
v 1.935 102.075 0.5
v 1.935 103.945 0.5
v 1.065 104.01 0.435
v 1 103.945 0.435
v 1 102.075 0.435
v 1.065 102.01 0.435
v 1.935 102.01 0.435
v 2 102.075 0.435
v 2 103.945 0.435
v 1.935 104.01 0.435
v 1.065 104.01 0.435
v 1.065 104.01 -0.435
v 1 103.945 -0.435
v 1 103.945 0.435
v 1 102.075 -0.435
v 1 102.075 0.435
v 1.065 102.01 -0.435
v 1.065 102.01 0.435
v 1.065 102.01 0.435
v 1.065 102.01 -0.435
v 1.935 102.01 -0.435
v 1.935 102.01 0.435
v 1.935 102.01 0.435
v 1.935 102.01 -0.435
v 2 102.075 -0.435
v 2 103.945 -0.435
v 1.935 104.01 -0.435
v 1.935 104.01 0.435
v 1.935 104.01 0.435
v 1.935 104.01 -0.435
v 1.065 104.01 -0.435
v 1.065 104.01 0.435
v 1.065 104.01 -0.435
v 1.065 103.945 -0.5
v 1.065 102.075 -0.5
v 1.065 102.01 -0.435
v 1.935 102.075 -0.5
v 1.935 102.01 -0.435
v 1.935 103.945 -0.5
v 1.935 104.01 -0.435
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 0 -1
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 1 0
f 85/85 86/86 87/87
f 85/85 87/87 88/88
f 85/85 89/89 90/90
f 85/85 90/90 91/91
f 85/85 91/91 86/86
f 86/86 91/91 92/92
f 86/86 92/92 93/93
f 86/86 93/93 87/87
f 87/87 93/93 94/94
f 87/87 94/94 95/95
f 87/87 95/95 88/88
f 88/88 95/95 96/96
f 88/88 96/96 89/89
f 88/88 89/89 85/85
f 97/97 98/98 99/99
f 97/97 99/99 100/100
f 100/100 99/99 101/101
f 100/100 101/101 102/102
f 102/102 101/101 103/103
f 102/102 103/103 104/104
f 105/105 106/106 107/107
f 105/105 107/107 108/108
f 109/109 110/110 111/111
f 109/109 111/111 94/94
f 94/94 111/111 112/112
f 94/94 112/112 95/95
f 95/95 112/112 113/113
f 95/95 113/113 114/114
f 115/115 116/116 117/117
f 115/115 117/117 118/118
f 119/119 120/120 99/99
f 99/99 120/120 121/121
f 99/99 121/121 101/101
f 101/101 121/121 122/122
f 122/122 121/121 123/123
f 122/122 123/123 124/124
f 124/124 123/123 111/111
f 111/111 123/123 125/125
f 111/111 125/125 112/112
f 112/112 125/125 126/126
f 126/126 125/125 120/120
f 126/126 120/120 119/119
f 125/125 123/123 121/121
f 125/125 121/121 120/120
g Player4
v -1.935 103.945 0.5
v -1.935 102.075 0.5
v -1.065 102.075 0.5
v -1.065 103.945 0.5
v -1.935 104.01 0.435
v -2 103.945 0.435
v -2 102.075 0.435
v -1.935 102.01 0.435
v -1.065 102.01 0.435
v -1 102.075 0.435
v -1 103.945 0.435
v -1.065 104.01 0.435
v -1.935 104.01 0.435
v -1.935 104.01 -0.435
v -2 103.945 -0.435
v -2 102.075 -0.435
v -1.935 102.01 -0.435
v -1.935 102.01 0.435
v -1.935 102.01 0.435
v -1.935 102.01 -0.435
v -1.065 102.01 -0.435
v -1.065 102.01 0.435
v -1.065 102.01 0.435
v -1.065 102.01 -0.435
v -1 102.075 -0.435
v -1 102.075 0.435
v -1 103.945 -0.435
v -1 103.945 0.435
v -1.065 104.01 -0.435
v -1.065 104.01 0.435
v -1.065 104.01 0.435
v -1.065 104.01 -0.435
v -1.935 104.01 -0.435
v -1.935 104.01 0.435
v -1.935 104.01 -0.435
v -1.935 103.945 -0.5
v -1.935 102.075 -0.5
v -1.935 102.01 -0.435
v -1.065 102.075 -0.5
v -1.065 102.01 -0.435
v -1.065 103.945 -0.5
v -1.065 104.01 -0.435
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 0 -1
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 1 0
f 127/127 128/128 129/129
f 127/127 129/129 130/130
f 127/127 131/131 132/132
f 127/127 132/132 133/133
f 127/127 133/133 128/128
f 128/128 133/133 134/134
f 128/128 134/134 135/135
f 128/128 135/135 129/129
f 129/129 135/135 136/136
f 129/129 136/136 137/137
f 129/129 137/137 130/130
f 130/130 137/137 138/138
f 130/130 138/138 131/131
f 130/130 131/131 127/127
f 139/139 140/140 141/141
f 139/139 141/141 132/132
f 132/132 141/141 142/142
f 132/132 142/142 133/133
f 133/133 142/142 143/143
f 133/133 143/143 144/144
f 145/145 146/146 147/147
f 145/145 147/147 148/148
f 149/149 150/150 151/151
f 149/149 151/151 152/152
f 152/152 151/151 153/153
f 152/152 153/153 154/154
f 154/154 153/153 155/155
f 154/154 155/155 156/156
f 157/157 158/158 159/159
f 157/157 159/159 160/160
f 161/161 162/162 141/141
f 141/141 162/162 163/163
f 141/141 163/163 142/142
f 142/142 163/163 164/164
f 164/164 163/163 165/165
f 164/164 165/165 166/166
f 166/166 165/165 151/151
f 151/151 165/165 167/167
f 151/151 167/167 153/153
f 153/153 167/167 168/168
f 168/168 167/167 162/162
f 168/168 162/162 161/161
f 167/167 165/165 163/163
f 167/167 163/163 162/162
g Player5
v -0.935 103.945 0.5
v -0.935 102.075 0.5
v 0.935 102.075 0.5
v 0.935 103.945 0.5
v -0.935 104.01 0.435
v -1 103.945 0.435
v -1 102.075 0.435
v -0.935 102.01 0.435
v 0.935 102.01 0.435
v 1 102.075 0.435
v 1 103.945 0.435
v 0.935 104.01 0.435
v -0.935 104.01 0.435
v -0.935 104.01 -0.435
v -1 103.945 -0.435
v -1 102.075 -0.435
v -0.935 102.01 -0.435
v -0.935 102.01 0.435
v -0.935 102.01 0.435
v -0.935 102.01 -0.435
v 0.935 102.01 -0.435
v 0.935 102.01 0.435
v 0.935 102.01 0.435
v 0.935 102.01 -0.435
v 1 102.075 -0.435
v 1 102.075 0.435
v 1 103.945 -0.435
v 1 103.945 0.435
v 0.935 104.01 -0.435
v 0.935 104.01 0.435
v 0.935 104.01 0.435
v 0.935 104.01 -0.435
v -0.935 104.01 -0.435
v -0.935 104.01 0.435
v -0.935 104.01 -0.435
v -0.935 103.945 -0.5
v -0.935 102.075 -0.5
v -0.935 102.01 -0.435
v 0.935 102.075 -0.5
v 0.935 102.01 -0.435
v 0.935 103.945 -0.5
v 0.935 104.01 -0.435
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 0 1
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -1 0 0
vn -1 0 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 1 0 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 0 -1
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 -1 0
vn 0 0 -1
vn 0 1 0
f 169/169 170/170 171/171
f 169/169 171/171 172/172
f 169/169 173/173 174/174
f 169/169 174/174 175/175
f 169/169 175/175 170/170
f 170/170 175/175 176/176
f 170/170 176/176 177/177
f 170/170 177/177 171/171
f 171/171 177/177 178/178
f 171/171 178/178 179/179
f 171/171 179/179 172/172
f 172/172 179/179 180/180
f 172/172 180/180 173/173
f 172/172 173/173 169/169
f 181/181 182/182 183/183
f 181/181 183/183 174/174
f 174/174 183/183 184/184
f 174/174 184/184 175/175
f 175/175 184/184 185/185
f 175/175 185/185 186/186
f 187/187 188/188 189/189
f 187/187 189/189 190/190
f 191/191 192/192 193/193
f 191/191 193/193 194/194
f 194/194 193/193 195/195
f 194/194 195/195 196/196
f 196/196 195/195 197/197
f 196/196 197/197 198/198
f 199/199 200/200 201/201
f 199/199 201/201 202/202
f 203/203 204/204 183/183
f 183/183 204/204 205/205
f 183/183 205/205 184/184
f 184/184 205/205 206/206
f 206/206 205/205 207/207
f 206/206 207/207 208/208
f 208/208 207/207 193/193
f 193/193 207/207 209/209
f 193/193 209/209 195/195
f 195/195 209/209 210/210
f 210/210 209/209 204/204
f 210/210 204/204 203/203
f 209/209 207/207 205/205
f 209/209 205/205 204/204
g Player6
v 0.293904 103.932 0.293904
v 0.212561 103.909 0.212561
v 0.246242 103.909 0.172421
v 0.340475 103.932 0.238403
v 0.362864 103.997 0.362864
v 0.420362 103.997 0.29434
v 0.408941 104.094 0.408941
v 0.47374 104.094 0.331717
v 0.425121 104.209 0.425121
v 0.492484 104.209 0.344841
v 0.425121 104.811 0.425121
v 0.492484 104.811 0.344841
v 0.408941 104.926 0.408941
v 0.47374 104.926 0.331717
v 0.362864 105.023 0.362864
v 0.420362 105.023 0.29434
v 0.293904 105.088 0.293904
v 0.340475 105.088 0.238403
v 0.212561 105.111 0.212561
v 0.246242 105.111 0.172421
v 0.272442 103.909 0.127042
v 0.376701 103.932 0.175658
v 0.465087 103.997 0.216874
v 0.524145 104.094 0.244413
v 0.544883 104.209 0.254083
v 0.544883 104.811 0.254083
v 0.524145 104.926 0.244413
v 0.465087 105.023 0.216874
v 0.376701 105.088 0.175658
v 0.272442 105.111 0.127042
v 0.290363 103.909 0.0778026
v 0.40148 103.932 0.107576
v 0.495681 103.997 0.132817
v 0.558624 104.094 0.149683
v 0.580727 104.209 0.155605
v 0.580727 104.811 0.155605
v 0.558624 104.926 0.149683
v 0.495681 105.023 0.132817
v 0.40148 105.088 0.107576
v 0.290363 105.111 0.0778026
v 0.299462 103.909 0.0261996
v 0.414061 103.932 0.0362257
v 0.511214 103.997 0.0447254
v 0.576129 104.094 0.0504048
v 0.598925 104.209 0.0523991
v 0.598925 104.811 0.0523991
v 0.576129 104.926 0.0504048
v 0.511214 105.023 0.0447254
v 0.414061 105.088 0.0362257
v 0.299462 105.111 0.0261996
v 0.299462 103.909 -0.0261996
v 0.414061 103.932 -0.0362257
v 0.511214 103.997 -0.0447254
v 0.576129 104.094 -0.0504048
v 0.598925 104.209 -0.0523991
v 0.598925 104.811 -0.0523991
v 0.576129 104.926 -0.0504048
v 0.511214 105.023 -0.0447254
v 0.414061 105.088 -0.0362257
v 0.299462 105.111 -0.0261996
v 0.290363 103.909 -0.0778026
v 0.40148 103.932 -0.107576
v 0.495681 103.997 -0.132817
v 0.558624 104.094 -0.149683
v 0.580727 104.209 -0.155605
v 0.580727 104.811 -0.155605
v 0.558624 104.926 -0.149683
v 0.495681 105.023 -0.132817
v 0.40148 105.088 -0.107576
v 0.290363 105.111 -0.0778026
v 0.272442 103.909 -0.127042
v 0.376701 103.932 -0.175658
v 0.465087 103.997 -0.216874
v 0.524145 104.094 -0.244413
v 0.544883 104.209 -0.254083
v 0.544883 104.811 -0.254083
v 0.524145 104.926 -0.244413
v 0.465087 105.023 -0.216874
v 0.376701 105.088 -0.175658
v 0.272442 105.111 -0.127042
v 0.246242 103.909 -0.172421
v 0.340475 103.932 -0.238403
v 0.420362 103.997 -0.29434
v 0.47374 104.094 -0.331717
v 0.492484 104.209 -0.344841
v 0.492484 104.811 -0.344841
v 0.47374 104.926 -0.331717
v 0.420362 105.023 -0.29434
v 0.340475 105.088 -0.238403
v 0.246242 105.111 -0.172421
v 0.212561 103.909 -0.212561
v 0.293904 103.932 -0.293904
v 0.362864 103.997 -0.362864
v 0.408941 104.094 -0.408941
v 0.425121 104.209 -0.425121
v 0.425121 104.811 -0.425121
v 0.408941 104.926 -0.408941
v 0.362864 105.023 -0.362864
v 0.293904 105.088 -0.293904
v 0.212561 105.111 -0.212561
v 0 105.111 0
v 0.212561 105.111 -0.212561
v 0.184554 105.111 -0.237284
v 0.145987 105.111 -0.262777
v 0.09506 105.111 -0.28518
v 0.0331964 105.111 -0.298768
v -0.0331964 105.111 -0.298768
v -0.09506 105.111 -0.28518
v -0.145987 105.111 -0.262777
v -0.184554 105.111 -0.237284
v -0.212561 105.111 -0.212561
v -0.237284 105.111 -0.184554
v -0.262777 105.111 -0.145987
v -0.28518 105.111 -0.09506
v -0.298768 105.111 -0.0331964
v -0.298768 105.111 0.0331964
v -0.28518 105.111 0.09506
v -0.262777 105.111 0.145987
v -0.237284 105.111 0.184554
v -0.212561 105.111 0.212561
v -0.184554 105.111 0.237284
v -0.145987 105.111 0.262777
v -0.09506 105.111 0.28518
v -0.0331964 105.111 0.298768
v 0.0331964 105.111 0.298768
v 0.09506 105.111 0.28518
v 0.145987 105.111 0.262777
v 0.184554 105.111 0.237284
v 0.212561 105.111 0.212561
v 0.246242 105.111 0.172421
v 0.272442 105.111 0.127042
v 0.290363 105.111 0.0778026
v 0.299462 105.111 0.0261996
v 0.299462 105.111 -0.0261996
v 0.290363 105.111 -0.0778026
v 0.272442 105.111 -0.127042
v 0.246242 105.111 -0.172421
v -0.293904 103.932 0.293904
v -0.212561 103.909 0.212561
v -0.172421 103.909 0.246242
v -0.238403 103.932 0.340475
v -0.362864 103.997 0.362864
v -0.29434 103.997 0.420362
v -0.408941 104.094 0.408941
v -0.331717 104.094 0.47374
v -0.425121 104.209 0.425121
v -0.344841 104.209 0.492484
v -0.425121 104.811 0.425121
v -0.344841 104.811 0.492484
v -0.408941 104.926 0.408941
v -0.331717 104.926 0.47374
v -0.362864 105.023 0.362864
v -0.29434 105.023 0.420362
v -0.293904 105.088 0.293904
v -0.238403 105.088 0.340475
v -0.212561 105.111 0.212561
v -0.184554 105.111 0.237284
v -0.127042 103.909 0.272442
v -0.175658 103.932 0.376701
v -0.216874 103.997 0.465087
v -0.244413 104.094 0.524145
v -0.254083 104.209 0.544883
v -0.254083 104.811 0.544883
v -0.244413 104.926 0.524145
v -0.216874 105.023 0.465087
v -0.175658 105.088 0.376701
v -0.145987 105.111 0.262777
v -0.0778026 103.909 0.290363
v -0.107576 103.932 0.40148
v -0.132817 103.997 0.495681
v -0.149683 104.094 0.558624
v -0.155605 104.209 0.580727
v -0.155605 104.811 0.580727
v -0.149683 104.926 0.558624
v -0.132817 105.023 0.495681
v -0.107576 105.088 0.40148
v -0.09506 105.111 0.28518
v -0.0261996 103.909 0.299462
v -0.0362257 103.932 0.414061
v -0.0447254 103.997 0.511214
v -0.0504048 104.094 0.576129
v -0.0523991 104.209 0.598925
v -0.0523991 104.811 0.598925
v -0.0504048 104.926 0.576129
v -0.0447254 105.023 0.511214
v -0.0362257 105.088 0.414061
v -0.0331964 105.111 0.298768
v 0.0261996 103.909 0.299462
v 0.0362257 103.932 0.414061
v 0.0447254 103.997 0.511214
v 0.0504048 104.094 0.576129
v 0.0523991 104.209 0.598925
v 0.0523991 104.811 0.598925
v 0.0504048 104.926 0.576129
v 0.0447254 105.023 0.511214
v 0.0362257 105.088 0.414061
v 0.0331964 105.111 0.298768
v 0.0778026 103.909 0.290363
v 0.107576 103.932 0.40148
v 0.132817 103.997 0.495681
v 0.149683 104.094 0.558624
v 0.155605 104.209 0.580727
v 0.155605 104.811 0.580727
v 0.149683 104.926 0.558624
v 0.132817 105.023 0.495681
v 0.107576 105.088 0.40148
v 0.09506 105.111 0.28518
v 0.127042 103.909 0.272442
v 0.175658 103.932 0.376701
v 0.216874 103.997 0.465087
v 0.244413 104.094 0.524145
v 0.254083 104.209 0.544883
v 0.254083 104.811 0.544883
v 0.244413 104.926 0.524145
v 0.216874 105.023 0.465087
v 0.175658 105.088 0.376701
v 0.145987 105.111 0.262777
v 0.172421 103.909 0.246242
v 0.238403 103.932 0.340475
v 0.29434 103.997 0.420362
v 0.331717 104.094 0.47374
v 0.344841 104.209 0.492484
v 0.344841 104.811 0.492484
v 0.331717 104.926 0.47374
v 0.29434 105.023 0.420362
v 0.238403 105.088 0.340475
v 0.184554 105.111 0.237284
v -0.293904 103.932 -0.293904
v -0.212561 103.909 -0.212561
v -0.246242 103.909 -0.172421
v -0.340475 103.932 -0.238403
v -0.362864 103.997 -0.362864
v -0.420362 103.997 -0.29434
v -0.408941 104.094 -0.408941
v -0.47374 104.094 -0.331717
v -0.425121 104.209 -0.425121
v -0.492484 104.209 -0.344841
v -0.425121 104.811 -0.425121
v -0.492484 104.811 -0.344841
v -0.408941 104.926 -0.408941
v -0.47374 104.926 -0.331717
v -0.362864 105.023 -0.362864
v -0.420362 105.023 -0.29434
v -0.293904 105.088 -0.293904
v -0.340475 105.088 -0.238403
v -0.212561 105.111 -0.212561
v -0.237284 105.111 -0.184554
v -0.272442 103.909 -0.127042
v -0.376701 103.932 -0.175658
v -0.465087 103.997 -0.216874
v -0.524145 104.094 -0.244413
v -0.544883 104.209 -0.254083
v -0.544883 104.811 -0.254083
v -0.524145 104.926 -0.244413
v -0.465087 105.023 -0.216874
v -0.376701 105.088 -0.175658
v -0.262777 105.111 -0.145987
v -0.290363 103.909 -0.0778026
v -0.40148 103.932 -0.107576
v -0.495681 103.997 -0.132817
v -0.558624 104.094 -0.149683
v -0.580727 104.209 -0.155605
v -0.580727 104.811 -0.155605
v -0.558624 104.926 -0.149683
v -0.495681 105.023 -0.132817
v -0.40148 105.088 -0.107576
v -0.28518 105.111 -0.09506
v -0.299462 103.909 -0.0261996
v -0.414061 103.932 -0.0362257
v -0.511214 103.997 -0.0447254
v -0.576129 104.094 -0.0504048
v -0.598925 104.209 -0.0523991
v -0.598925 104.811 -0.0523991
v -0.576129 104.926 -0.0504048
v -0.511214 105.023 -0.0447254
v -0.414061 105.088 -0.0362257
v -0.298768 105.111 -0.0331964
v -0.299462 103.909 0.0261996
v -0.414061 103.932 0.0362257
v -0.511214 103.997 0.0447254
v -0.576129 104.094 0.0504048
v -0.598925 104.209 0.0523991
v -0.598925 104.811 0.0523991
v -0.576129 104.926 0.0504048
v -0.511214 105.023 0.0447254
v -0.414061 105.088 0.0362257
v -0.298768 105.111 0.0331964
v -0.290363 103.909 0.0778026
v -0.40148 103.932 0.107576
v -0.495681 103.997 0.132817
v -0.558624 104.094 0.149683
v -0.580727 104.209 0.155605
v -0.580727 104.811 0.155605
v -0.558624 104.926 0.149683
v -0.495681 105.023 0.132817
v -0.40148 105.088 0.107576
v -0.28518 105.111 0.09506
v -0.272442 103.909 0.127042
v -0.376701 103.932 0.175658
v -0.465087 103.997 0.216874
v -0.524145 104.094 0.244413
v -0.544883 104.209 0.254083
v -0.544883 104.811 0.254083
v -0.524145 104.926 0.244413
v -0.465087 105.023 0.216874
v -0.376701 105.088 0.175658
v -0.262777 105.111 0.145987
v -0.246242 103.909 0.172421
v -0.340475 103.932 0.238403
v -0.420362 103.997 0.29434
v -0.47374 104.094 0.331717
v -0.492484 104.209 0.344841
v -0.492484 104.811 0.344841
v -0.47374 104.926 0.331717
v -0.420362 105.023 0.29434
v -0.340475 105.088 0.238403
v -0.237284 105.111 0.184554
v -0.246242 103.909 -0.172421
v -0.212561 103.909 -0.212561
v -0.184554 103.909 -0.237284
v -0.165325 103.909 -0.165325
v -0.272442 103.909 -0.127042
v -0.190255 103.909 -0.135896
v -0.290363 103.909 -0.0778026
v -0.214901 103.909 -0.0921002
v -0.299462 103.909 -0.0261996
v -0.231455 103.909 -0.033065
v -0.299462 103.909 0.0261996
v -0.231455 103.909 0.033065
v -0.290363 103.909 0.0778026
v -0.214901 103.909 0.0921002
v -0.272442 103.909 0.127042
v -0.190255 103.909 0.135896
v -0.246242 103.909 0.172421
v -0.165325 103.909 0.165325
v -0.212561 103.909 0.212561
v -0.172421 103.909 0.246242
v -0.145987 103.909 -0.262777
v -0.135896 103.909 -0.190255
v -0.118089 103.909 -0.118089
v -0.143204 103.909 -0.0859226
v -0.16376 103.909 -0.0327521
v -0.16376 103.909 0.0327521
v -0.143204 103.909 0.0859226
v -0.118089 103.909 0.118089
v -0.135896 103.909 0.190255
v -0.127042 103.909 0.272442
v -0.09506 103.909 -0.28518
v -0.0921002 103.909 -0.214901
v -0.0859226 103.909 -0.143204
v -0.0708536 103.909 -0.0708536
v -0.09506 103.909 -0.0316867
v -0.09506 103.909 0.0316867
v -0.0708536 103.909 0.0708536
v -0.0859226 103.909 0.143204
v -0.0921002 103.909 0.214901
v -0.0778026 103.909 0.290363
v -0.0331964 103.909 -0.298768
v -0.033065 103.909 -0.231455
v -0.0327521 103.909 -0.16376
v -0.0316867 103.909 -0.09506
v -0.0236179 103.909 -0.0236179
v -0.0236179 103.909 0.0236179
v -0.0316867 103.909 0.09506
v -0.0327521 103.909 0.16376
v -0.033065 103.909 0.231455
v -0.0261996 103.909 0.299462
v 0.0331964 103.909 -0.298768
v 0.033065 103.909 -0.231455
v 0.0327521 103.909 -0.16376
v 0.0316867 103.909 -0.09506
v 0.0236179 103.909 -0.0236179
v 0.0236179 103.909 0.0236179
v 0.0316867 103.909 0.09506
v 0.0327521 103.909 0.16376
v 0.033065 103.909 0.231455
v 0.0261996 103.909 0.299462
v 0.09506 103.909 -0.28518
v 0.0921002 103.909 -0.214901
v 0.0859226 103.909 -0.143204
v 0.0708536 103.909 -0.0708536
v 0.09506 103.909 -0.0316867
v 0.09506 103.909 0.0316867
v 0.0708536 103.909 0.0708536
v 0.0859226 103.909 0.143204
v 0.0921002 103.909 0.214901
v 0.0778026 103.909 0.290363
v 0.145987 103.909 -0.262777
v 0.135896 103.909 -0.190255
v 0.118089 103.909 -0.118089
v 0.143204 103.909 -0.0859226
v 0.16376 103.909 -0.0327521
v 0.16376 103.909 0.0327521
v 0.143204 103.909 0.0859226
v 0.118089 103.909 0.118089
v 0.135896 103.909 0.190255
v 0.127042 103.909 0.272442
v 0.184554 103.909 -0.237284
v 0.165325 103.909 -0.165325
v 0.190255 103.909 -0.135896
v 0.214901 103.909 -0.0921002
v 0.231455 103.909 -0.033065
v 0.231455 103.909 0.033065
v 0.214901 103.909 0.0921002
v 0.190255 103.909 0.135896
v 0.165325 103.909 0.165325
v 0.172421 103.909 0.246242
v 0.212561 103.909 -0.212561
v 0.246242 103.909 -0.172421
v 0.272442 103.909 -0.127042
v 0.290363 103.909 -0.0778026
v 0.299462 103.909 -0.0261996
v 0.299462 103.909 0.0261996
v 0.290363 103.909 0.0778026
v 0.272442 103.909 0.127042
v 0.246242 103.909 0.172421
v 0.212561 103.909 0.212561
v 0.293904 103.932 -0.293904
v 0.212561 103.909 -0.212561
v 0.184554 103.909 -0.237284
v 0.238403 103.932 -0.340475
v 0.362864 103.997 -0.362864
v 0.29434 103.997 -0.420362
v 0.408941 104.094 -0.408941
v 0.331717 104.094 -0.47374
v 0.425121 104.209 -0.425121
v 0.344841 104.209 -0.492484
v 0.425121 104.811 -0.425121
v 0.344841 104.811 -0.492484
v 0.408941 104.926 -0.408941
v 0.331717 104.926 -0.47374
v 0.362864 105.023 -0.362864
v 0.29434 105.023 -0.420362
v 0.293904 105.088 -0.293904
v 0.238403 105.088 -0.340475
v 0.212561 105.111 -0.212561
v 0.184554 105.111 -0.237284
v 0.145987 103.909 -0.262777
v 0.175658 103.932 -0.376701
v 0.216874 103.997 -0.465087
v 0.244413 104.094 -0.524145
v 0.254083 104.209 -0.544883
v 0.254083 104.811 -0.544883
v 0.244413 104.926 -0.524145
v 0.216874 105.023 -0.465087
v 0.175658 105.088 -0.376701
v 0.145987 105.111 -0.262777
v 0.09506 103.909 -0.28518
v 0.107576 103.932 -0.40148
v 0.132817 103.997 -0.495681
v 0.149683 104.094 -0.558624
v 0.155605 104.209 -0.580727
v 0.155605 104.811 -0.580727
v 0.149683 104.926 -0.558624
v 0.132817 105.023 -0.495681
v 0.107576 105.088 -0.40148
v 0.09506 105.111 -0.28518
v 0.0331964 103.909 -0.298768
v 0.0362257 103.932 -0.414061
v 0.0447254 103.997 -0.511214
v 0.0504048 104.094 -0.576129
v 0.0523991 104.209 -0.598925
v 0.0523991 104.811 -0.598925
v 0.0504048 104.926 -0.576129
v 0.0447254 105.023 -0.511214
v 0.0362257 105.088 -0.414061
v 0.0331964 105.111 -0.298768
v -0.0331964 103.909 -0.298768
v -0.0362257 103.932 -0.414061
v -0.0447254 103.997 -0.511214
v -0.0504048 104.094 -0.576129
v -0.0523991 104.209 -0.598925
v -0.0523991 104.811 -0.598925
v -0.0504048 104.926 -0.576129
v -0.0447254 105.023 -0.511214
v -0.0362257 105.088 -0.414061
v -0.0331964 105.111 -0.298768
v -0.09506 103.909 -0.28518
v -0.107576 103.932 -0.40148
v -0.132817 103.997 -0.495681
v -0.149683 104.094 -0.558624
v -0.155605 104.209 -0.580727
v -0.155605 104.811 -0.580727
v -0.149683 104.926 -0.558624
v -0.132817 105.023 -0.495681
v -0.107576 105.088 -0.40148
v -0.09506 105.111 -0.28518
v -0.145987 103.909 -0.262777
v -0.175658 103.932 -0.376701
v -0.216874 103.997 -0.465087
v -0.244413 104.094 -0.524145
v -0.254083 104.209 -0.544883
v -0.254083 104.811 -0.544883
v -0.244413 104.926 -0.524145
v -0.216874 105.023 -0.465087
v -0.175658 105.088 -0.376701
v -0.145987 105.111 -0.262777
v -0.184554 103.909 -0.237284
v -0.238403 103.932 -0.340475
v -0.29434 103.997 -0.420362
v -0.331717 104.094 -0.47374
v -0.344841 104.209 -0.492484
v -0.344841 104.811 -0.492484
v -0.331717 104.926 -0.47374
v -0.29434 105.023 -0.420362
v -0.238403 105.088 -0.340475
v -0.184554 105.111 -0.237284
v -0.212561 103.909 -0.212561
v -0.293904 103.932 -0.293904
v -0.362864 103.997 -0.362864
v -0.408941 104.094 -0.408941
v -0.425121 104.209 -0.425121
v -0.425121 104.811 -0.425121
v -0.408941 104.926 -0.408941
v -0.362864 105.023 -0.362864
v -0.293904 105.088 -0.293904
v -0.212561 105.111 -0.212561
vn 0.267717 -0.92126 0.267717
vn 0 -1 0
vn 0 -1 0
vn 0.314961 -0.92126 0.220472
vn 0.503937 -0.708661 0.503937
vn 0.582677 -0.708661 0.409449
vn 0.653543 -0.385827 0.653543
vn 0.755906 -0.385827 0.527559
vn 0.708661 0 0.708661
vn 0.818898 0 0.574803
vn 0.708661 0 0.708661
vn 0.818898 0 0.574803
vn 0.653543 0.385827 0.653543
vn 0.755906 0.385827 0.527559
vn 0.503937 0.708661 0.503937
vn 0.582677 0.708661 0.409449
vn 0.267717 0.92126 0.267717
vn 0.314961 0.92126 0.220472
vn 0 1 0
vn 0 1 0
vn 0 -1 0
vn 0.346457 -0.92126 0.165354
vn 0.637795 -0.708661 0.299213
vn 0.834646 -0.385827 0.393701
vn 0.905512 0 0.425197
vn 0.905512 0 0.425197
vn 0.834646 0.385827 0.393701
vn 0.637795 0.708661 0.299213
vn 0.346457 0.92126 0.165354
vn 0 1 0
vn 0 -1 0
vn 0.370079 -0.92126 0.102362
vn 0.685039 -0.708661 0.181102
vn 0.889764 -0.385827 0.23622
vn 0.968504 0 0.259843
vn 0.968504 0 0.259843
vn 0.889764 0.385827 0.23622
vn 0.685039 0.708661 0.181102
vn 0.370079 0.92126 0.102362
vn 0 1 0
vn 0 -1 0
vn 0.377953 -0.92126 0.0314961
vn 0.700787 -0.708661 0.0629921
vn 0.92126 -0.385827 0.0787402
vn 1 0 0.0866142
vn 1 0 0.0866142
vn 0.92126 0.385827 0.0787402
vn 0.700787 0.708661 0.0629921
vn 0.377953 0.92126 0.0314961
vn 0 1 0
vn 0 -1 0
vn 0.377953 -0.92126 -0.0314961
vn 0.700787 -0.708661 -0.0629921
vn 0.92126 -0.385827 -0.0787402
vn 1 0 -0.0866142
vn 1 0 -0.0866142
vn 0.92126 0.385827 -0.0787402
vn 0.700787 0.708661 -0.0629921
vn 0.377953 0.92126 -0.0314961
vn 0 1 0
vn 0 -1 0
vn 0.370079 -0.92126 -0.102362
vn 0.685039 -0.708661 -0.181102
vn 0.889764 -0.385827 -0.23622
vn 0.968504 0 -0.259843
vn 0.968504 0 -0.259843
vn 0.889764 0.385827 -0.23622
vn 0.685039 0.708661 -0.181102
vn 0.370079 0.92126 -0.102362
vn 0 1 0
vn 0 -1 0
vn 0.346457 -0.92126 -0.165354
vn 0.637795 -0.708661 -0.299213
vn 0.834646 -0.385827 -0.393701
vn 0.905512 0 -0.425197
vn 0.905512 0 -0.425197
vn 0.834646 0.385827 -0.393701
vn 0.637795 0.708661 -0.299213
vn 0.346457 0.92126 -0.165354
vn 0 1 0
vn 0 -1 0
vn 0.314961 -0.92126 -0.220472
vn 0.582677 -0.708661 -0.409449
vn 0.755906 -0.385827 -0.527559
vn 0.818898 0 -0.574803
vn 0.818898 0 -0.574803
vn 0.755906 0.385827 -0.527559
vn 0.582677 0.708661 -0.409449
vn 0.314961 0.92126 -0.220472
vn 0 1 0
vn 0 -1 0
vn 0.267717 -0.92126 -0.267717
vn 0.503937 -0.708661 -0.496063
vn 0.653543 -0.385827 -0.653543
vn 0.708661 0 -0.708661
vn 0.708661 0 -0.708661
vn 0.653543 0.385827 -0.653543
vn 0.503937 0.708661 -0.496063
vn 0.267717 0.92126 -0.267717
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn 0 1 0
vn -0.267717 -0.92126 0.267717
vn 0 -1 0
vn 0 -1 0
vn -0.220472 -0.92126 0.314961
vn -0.496063 -0.708661 0.503937
vn -0.409449 -0.708661 0.582677
vn -0.653543 -0.385827 0.653543
vn -0.527559 -0.385827 0.755906
vn -0.708661 0 0.708661
vn -0.574803 0 0.818898
vn -0.708661 0 0.708661
vn -0.574803 0 0.818898
vn -0.653543 0.385827 0.653543
vn -0.527559 0.385827 0.755906
vn -0.496063 0.708661 0.503937
vn -0.409449 0.708661 0.582677
vn -0.267717 0.92126 0.267717
vn -0.220472 0.92126 0.314961
vn 0 1 0
vn 0 1 0
vn 0 -1 0
vn -0.165354 -0.92126 0.346457
vn -0.299213 -0.708661 0.637795
vn -0.393701 -0.385827 0.834646
vn -0.425197 0 0.905512
vn -0.425197 0 0.905512
vn -0.393701 0.385827 0.834646
vn -0.299213 0.708661 0.637795
vn -0.165354 0.92126 0.346457
vn 0 1 0
vn 0 -1 0
vn -0.102362 -0.92126 0.370079
vn -0.181102 -0.708661 0.685039
vn -0.23622 -0.385827 0.889764
vn -0.259843 0 0.968504
vn -0.259843 0 0.968504
vn -0.23622 0.385827 0.889764
vn -0.181102 0.708661 0.685039
vn -0.102362 0.92126 0.370079
vn 0 1 0
vn 0 -1 0
vn -0.0314961 -0.92126 0.377953
vn -0.0629921 -0.708661 0.700787
vn -0.0787402 -0.385827 0.92126
vn -0.0866142 0 1
vn -0.0866142 0 1
vn -0.0787402 0.385827 0.92126
vn -0.0629921 0.708661 0.700787
vn -0.0314961 0.92126 0.377953
vn 0 1 0
vn 0 -1 0
vn 0.0314961 -0.92126 0.377953
vn 0.0629921 -0.708661 0.700787
vn 0.0787402 -0.385827 0.92126
vn 0.0866142 0 1
vn 0.0866142 0 1
vn 0.0787402 0.385827 0.92126
vn 0.0629921 0.708661 0.700787
vn 0.0314961 0.92126 0.377953
vn 0 1 0
vn 0 -1 0
vn 0.102362 -0.92126 0.370079
vn 0.181102 -0.708661 0.685039
vn 0.23622 -0.385827 0.889764
vn 0.259843 0 0.968504
vn 0.259843 0 0.968504
vn 0.23622 0.385827 0.889764
vn 0.181102 0.708661 0.685039
vn 0.102362 0.92126 0.370079
vn 0 1 0
vn 0 -1 0
vn 0.165354 -0.92126 0.346457
vn 0.299213 -0.708661 0.637795
vn 0.393701 -0.385827 0.834646
vn 0.425197 0 0.905512
vn 0.425197 0 0.905512
vn 0.393701 0.385827 0.834646
vn 0.299213 0.708661 0.637795
vn 0.165354 0.92126 0.346457
vn 0 1 0
vn 0 -1 0
vn 0.220472 -0.92126 0.314961
vn 0.409449 -0.708661 0.582677
vn 0.527559 -0.385827 0.755906
vn 0.574803 0 0.818898
vn 0.574803 0 0.818898
vn 0.527559 0.385827 0.755906
vn 0.409449 0.708661 0.582677
vn 0.220472 0.92126 0.314961
vn 0 1 0
vn -0.267717 -0.92126 -0.267717
vn 0 -1 0
vn 0 -1 0
vn -0.314961 -0.92126 -0.220472
vn -0.496063 -0.708661 -0.496063
vn -0.582677 -0.708661 -0.409449
vn -0.653543 -0.385827 -0.653543
vn -0.755906 -0.385827 -0.527559
vn -0.708661 0 -0.708661
vn -0.818898 0 -0.574803
vn -0.708661 0 -0.708661
vn -0.818898 0 -0.574803
vn -0.653543 0.385827 -0.653543
vn -0.755906 0.385827 -0.527559
vn -0.496063 0.708661 -0.496063
vn -0.582677 0.708661 -0.409449
vn -0.267717 0.92126 -0.267717
vn -0.314961 0.92126 -0.220472
vn 0 1 0
vn 0 1 0
vn 0 -1 0
vn -0.346457 -0.92126 -0.165354
vn -0.637795 -0.708661 -0.299213
vn -0.834646 -0.385827 -0.393701
vn -0.905512 0 -0.425197
vn -0.905512 0 -0.425197
vn -0.834646 0.385827 -0.393701
vn -0.637795 0.708661 -0.299213
vn -0.346457 0.92126 -0.165354
vn 0 1 0
vn 0 -1 0
vn -0.370079 -0.92126 -0.102362
vn -0.685039 -0.708661 -0.181102
vn -0.889764 -0.385827 -0.23622
vn -0.968504 0 -0.259843
vn -0.968504 0 -0.259843
vn -0.889764 0.385827 -0.23622
vn -0.685039 0.708661 -0.181102
vn -0.370079 0.92126 -0.102362
vn 0 1 0
vn 0 -1 0
vn -0.377953 -0.92126 -0.0314961
vn -0.700787 -0.708661 -0.0629921
vn -0.92126 -0.385827 -0.0787402
vn -1 0 -0.0866142
vn -1 0 -0.0866142
vn -0.92126 0.385827 -0.0787402
vn -0.700787 0.708661 -0.0629921
vn -0.377953 0.92126 -0.0314961
vn 0 1 0
vn 0 -1 0
vn -0.377953 -0.92126 0.0314961
vn -0.700787 -0.708661 0.0629921
vn -0.92126 -0.385827 0.0787402
vn -1 0 0.0866142
vn -1 0 0.0866142
vn -0.92126 0.385827 0.0787402
vn -0.700787 0.708661 0.0629921
vn -0.377953 0.92126 0.0314961
vn 0 1 0
vn 0 -1 0
vn -0.370079 -0.92126 0.102362
vn -0.685039 -0.708661 0.181102
vn -0.889764 -0.385827 0.23622
vn -0.968504 0 0.259843
vn -0.968504 0 0.259843
vn -0.889764 0.385827 0.23622
vn -0.685039 0.708661 0.181102
vn -0.370079 0.92126 0.102362
vn 0 1 0
vn 0 -1 0
vn -0.346457 -0.92126 0.165354
vn -0.637795 -0.708661 0.299213
vn -0.834646 -0.385827 0.393701
vn -0.905512 0 0.425197
vn -0.905512 0 0.425197
vn -0.834646 0.385827 0.393701
vn -0.637795 0.708661 0.299213
vn -0.346457 0.92126 0.165354
vn 0 1 0
vn 0 -1 0
vn -0.314961 -0.92126 0.220472
vn -0.582677 -0.708661 0.409449
vn -0.755906 -0.385827 0.527559
vn -0.818898 0 0.574803
vn -0.818898 0 0.574803
vn -0.755906 0.385827 0.527559
vn -0.582677 0.708661 0.409449
vn -0.314961 0.92126 0.220472
vn 0 1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0 -1 0
vn 0.267717 -0.92126 -0.267717
vn 0 -1 0
vn 0 -1 0
vn 0.220472 -0.92126 -0.314961
vn 0.503937 -0.708661 -0.496063
vn 0.409449 -0.708661 -0.582677
vn 0.653543 -0.385827 -0.653543
vn 0.527559 -0.385827 -0.755906
vn 0.708661 0 -0.708661
vn 0.574803 0 -0.818898
vn 0.708661 0 -0.708661
vn 0.574803 0 -0.818898
vn 0.653543 0.385827 -0.653543
vn 0.527559 0.385827 -0.755906
vn 0.503937 0.708661 -0.496063
vn 0.409449 0.708661 -0.582677
vn 0.267717 0.92126 -0.267717
vn 0.220472 0.92126 -0.314961
vn 0 1 0
vn 0 1 0
vn 0 -1 0
vn 0.165354 -0.92126 -0.346457
vn 0.299213 -0.708661 -0.637795
vn 0.393701 -0.385827 -0.834646
vn 0.425197 0 -0.905512
vn 0.425197 0 -0.905512
vn 0.393701 0.385827 -0.834646
vn 0.299213 0.708661 -0.637795
vn 0.165354 0.92126 -0.346457
vn 0 1 0
vn 0 -1 0
vn 0.102362 -0.92126 -0.370079
vn 0.181102 -0.708661 -0.685039
vn 0.23622 -0.385827 -0.889764
vn 0.259843 0 -0.968504
vn 0.259843 0 -0.968504
vn 0.23622 0.385827 -0.889764
vn 0.181102 0.708661 -0.685039
vn 0.102362 0.92126 -0.370079
vn 0 1 0
vn 0 -1 0
vn 0.0314961 -0.92126 -0.377953
vn 0.0629921 -0.708661 -0.700787
vn 0.0787402 -0.385827 -0.92126
vn 0.0866142 0 -1
vn 0.0866142 0 -1
vn 0.0787402 0.385827 -0.92126
vn 0.0629921 0.708661 -0.700787
vn 0.0314961 0.92126 -0.377953
vn 0 1 0
vn 0 -1 0
vn -0.0314961 -0.92126 -0.377953
vn -0.0629921 -0.708661 -0.700787
vn -0.0787402 -0.385827 -0.92126
vn -0.0866142 0 -1
vn -0.0866142 0 -1
vn -0.0787402 0.385827 -0.92126
vn -0.0629921 0.708661 -0.700787
vn -0.0314961 0.92126 -0.377953
vn 0 1 0
vn 0 -1 0
vn -0.102362 -0.92126 -0.370079
vn -0.181102 -0.708661 -0.685039
vn -0.23622 -0.385827 -0.889764
vn -0.259843 0 -0.968504
vn -0.259843 0 -0.968504
vn -0.23622 0.385827 -0.889764
vn -0.181102 0.708661 -0.685039
vn -0.102362 0.92126 -0.370079
vn 0 1 0
vn 0 -1 0
vn -0.165354 -0.92126 -0.346457
vn -0.299213 -0.708661 -0.637795
vn -0.393701 -0.385827 -0.834646
vn -0.425197 0 -0.905512
vn -0.425197 0 -0.905512
vn -0.393701 0.385827 -0.834646
vn -0.299213 0.708661 -0.637795
vn -0.165354 0.92126 -0.346457
vn 0 1 0
vn 0 -1 0
vn -0.220472 -0.92126 -0.314961
vn -0.409449 -0.708661 -0.582677
vn -0.527559 -0.385827 -0.755906
vn -0.574803 0 -0.818898
vn -0.574803 0 -0.818898
vn -0.527559 0.385827 -0.755906
vn -0.409449 0.708661 -0.582677
vn -0.220472 0.92126 -0.314961
vn 0 1 0
vn 0 -1 0
vn -0.267717 -0.92126 -0.267717
vn -0.496063 -0.708661 -0.496063
vn -0.653543 -0.385827 -0.653543
vn -0.708661 0 -0.708661
vn -0.708661 0 -0.708661
vn -0.653543 0.385827 -0.653543
vn -0.496063 0.708661 -0.496063
vn -0.267717 0.92126 -0.267717
vn 0 1 0
f 211/211 212/212 213/213
f 213/213 214/214 211/211
f 215/215 211/211 214/214
f 214/214 216/216 215/215
f 217/217 215/215 216/216
f 216/216 218/218 217/217
f 219/219 217/217 218/218
f 218/218 220/220 219/219
f 221/221 219/219 220/220
f 220/220 222/222 221/221
f 223/223 221/221 222/222
f 222/222 224/224 223/223
f 225/225 223/223 224/224
f 224/224 226/226 225/225
f 227/227 225/225 226/226
f 226/226 228/228 227/227
f 229/229 227/227 228/228
f 228/228 230/230 229/229
f 214/214 213/213 231/231
f 231/231 232/232 214/214
f 216/216 214/214 232/232
f 232/232 233/233 216/216
f 218/218 216/216 233/233
f 233/233 234/234 218/218
f 220/220 218/218 234/234
f 234/234 235/235 220/220
f 222/222 220/220 235/235
f 235/235 236/236 222/222
f 224/224 222/222 236/236
f 236/236 237/237 224/224
f 226/226 224/224 237/237
f 237/237 238/238 226/226
f 228/228 226/226 238/238
f 238/238 239/239 228/228
f 230/230 228/228 239/239
f 239/239 240/240 230/230
f 232/232 231/231 241/241
f 241/241 242/242 232/232
f 233/233 232/232 242/242
f 242/242 243/243 233/233
f 234/234 233/233 243/243
f 243/243 244/244 234/234
f 235/235 234/234 244/244
f 244/244 245/245 235/235
f 236/236 235/235 245/245
f 245/245 246/246 236/236
f 237/237 236/236 246/246
f 246/246 247/247 237/237
f 238/238 237/237 247/247
f 247/247 248/248 238/238
f 239/239 238/238 248/248
f 248/248 249/249 239/239
f 240/240 239/239 249/249
f 249/249 250/250 240/240
f 242/242 241/241 251/251
f 251/251 252/252 242/242
f 243/243 242/242 252/252
f 252/252 253/253 243/243
f 244/244 243/243 253/253
f 253/253 254/254 244/244
f 245/245 244/244 254/254
f 254/254 255/255 245/245
f 246/246 245/245 255/255
f 255/255 256/256 246/246
f 247/247 246/246 256/256
f 256/256 257/257 247/247
f 248/248 247/247 257/257
f 257/257 258/258 248/248
f 249/249 248/248 258/258
f 258/258 259/259 249/249
f 250/250 249/249 259/259
f 259/259 260/260 250/250
f 252/252 251/251 261/261
f 261/261 262/262 252/252
f 253/253 252/252 262/262
f 262/262 263/263 253/253
f 254/254 253/253 263/263
f 263/263 264/264 254/254
f 255/255 254/254 264/264
f 264/264 265/265 255/255
f 256/256 255/255 265/265
f 265/265 266/266 256/256
f 257/257 256/256 266/266
f 266/266 267/267 257/257
f 258/258 257/257 267/267
f 267/267 268/268 258/258
f 259/259 258/258 268/268
f 268/268 269/269 259/259
f 260/260 259/259 269/269
f 269/269 270/270 260/260
f 262/262 261/261 271/271
f 271/271 272/272 262/262
f 263/263 262/262 272/272
f 272/272 273/273 263/263
f 264/264 263/263 273/273
f 273/273 274/274 264/264
f 265/265 264/264 274/274
f 274/274 275/275 265/265
f 266/266 265/265 275/275
f 275/275 276/276 266/266
f 267/267 266/266 276/276
f 276/276 277/277 267/267
f 268/268 267/267 277/277
f 277/277 278/278 268/268
f 269/269 268/268 278/278
f 278/278 279/279 269/269
f 270/270 269/269 279/279
f 279/279 280/280 270/270
f 272/272 271/271 281/281
f 281/281 282/282 272/272
f 273/273 272/272 282/282
f 282/282 283/283 273/273
f 274/274 273/273 283/283
f 283/283 284/284 274/274
f 275/275 274/274 284/284
f 284/284 285/285 275/275
f 276/276 275/275 285/285
f 285/285 286/286 276/276
f 277/277 276/276 286/286
f 286/286 287/287 277/277
f 278/278 277/277 287/287
f 287/287 288/288 278/278
f 279/279 278/278 288/288
f 288/288 289/289 279/279
f 280/280 279/279 289/289
f 289/289 290/290 280/280
f 282/282 281/281 291/291
f 291/291 292/292 282/282
f 283/283 282/282 292/292
f 292/292 293/293 283/283
f 284/284 283/283 293/293
f 293/293 294/294 284/284
f 285/285 284/284 294/294
f 294/294 295/295 285/285
f 286/286 285/285 295/295
f 295/295 296/296 286/286
f 287/287 286/286 296/296
f 296/296 297/297 287/287
f 288/288 287/287 297/297
f 297/297 298/298 288/288
f 289/289 288/288 298/298
f 298/298 299/299 289/289
f 290/290 289/289 299/299
f 299/299 300/300 290/290
f 292/292 291/291 301/301
f 301/301 302/302 292/292
f 293/293 292/292 302/302
f 302/302 303/303 293/293
f 294/294 293/293 303/303
f 303/303 304/304 294/294
f 295/295 294/294 304/304
f 304/304 305/305 295/295
f 296/296 295/295 305/305
f 305/305 306/306 296/296
f 297/297 296/296 306/306
f 306/306 307/307 297/297
f 298/298 297/297 307/307
f 307/307 308/308 298/298
f 299/299 298/298 308/308
f 308/308 309/309 299/299
f 300/300 299/299 309/309
f 309/309 310/310 300/300
f 311/311 312/312 313/313
f 311/311 313/313 314/314
f 311/311 314/314 315/315
f 311/311 315/315 316/316
f 311/311 316/316 317/317
f 311/311 317/317 318/318
f 311/311 318/318 319/319
f 311/311 319/319 320/320
f 311/311 320/320 321/321
f 311/311 321/321 322/322
f 311/311 322/322 323/323
f 311/311 323/323 324/324
f 311/311 324/324 325/325
f 311/311 325/325 326/326
f 311/311 326/326 327/327
f 311/311 327/327 328/328
f 311/311 328/328 329/329
f 311/311 329/329 330/330
f 311/311 330/330 331/331
f 311/311 331/331 332/332
f 311/311 332/332 333/333
f 311/311 333/333 334/334
f 311/311 334/334 335/335
f 311/311 335/335 336/336
f 311/311 336/336 337/337
f 311/311 337/337 338/338
f 311/311 338/338 339/339
f 311/311 339/339 340/340
f 311/311 340/340 341/341
f 311/311 341/341 342/342
f 311/311 342/342 343/343
f 311/311 343/343 344/344
f 311/311 344/344 345/345
f 311/311 345/345 346/346
f 311/311 346/346 347/347
f 311/311 347/347 312/312
f 348/348 349/349 350/350
f 350/350 351/351 348/348
f 352/352 348/348 351/351
f 351/351 353/353 352/352
f 354/354 352/352 353/353
f 353/353 355/355 354/354
f 356/356 354/354 355/355
f 355/355 357/357 356/356
f 358/358 356/356 357/357
f 357/357 359/359 358/358
f 360/360 358/358 359/359
f 359/359 361/361 360/360
f 362/362 360/360 361/361
f 361/361 363/363 362/362
f 364/364 362/362 363/363
f 363/363 365/365 364/364
f 366/366 364/364 365/365
f 365/365 367/367 366/366
f 351/351 350/350 368/368
f 368/368 369/369 351/351
f 353/353 351/351 369/369
f 369/369 370/370 353/353
f 355/355 353/353 370/370
f 370/370 371/371 355/355
f 357/357 355/355 371/371
f 371/371 372/372 357/357
f 359/359 357/357 372/372
f 372/372 373/373 359/359
f 361/361 359/359 373/373
f 373/373 374/374 361/361
f 363/363 361/361 374/374
f 374/374 375/375 363/363
f 365/365 363/363 375/375
f 375/375 376/376 365/365
f 367/367 365/365 376/376
f 376/376 377/377 367/367
f 369/369 368/368 378/378
f 378/378 379/379 369/369
f 370/370 369/369 379/379
f 379/379 380/380 370/370
f 371/371 370/370 380/380
f 380/380 381/381 371/371
f 372/372 371/371 381/381
f 381/381 382/382 372/372
f 373/373 372/372 382/382
f 382/382 383/383 373/373
f 374/374 373/373 383/383
f 383/383 384/384 374/374
f 375/375 374/374 384/384
f 384/384 385/385 375/375
f 376/376 375/375 385/385
f 385/385 386/386 376/376
f 377/377 376/376 386/386
f 386/386 387/387 377/377
f 379/379 378/378 388/388
f 388/388 389/389 379/379
f 380/380 379/379 389/389
f 389/389 390/390 380/380
f 381/381 380/380 390/390
f 390/390 391/391 381/381
f 382/382 381/381 391/391
f 391/391 392/392 382/382
f 383/383 382/382 392/392
f 392/392 393/393 383/383
f 384/384 383/383 393/393
f 393/393 394/394 384/384
f 385/385 384/384 394/394
f 394/394 395/395 385/385
f 386/386 385/385 395/395
f 395/395 396/396 386/386
f 387/387 386/386 396/396
f 396/396 397/397 387/387
f 389/389 388/388 398/398
f 398/398 399/399 389/389
f 390/390 389/389 399/399
f 399/399 400/400 390/390
f 391/391 390/390 400/400
f 400/400 401/401 391/391
f 392/392 391/391 401/401
f 401/401 402/402 392/392
f 393/393 392/392 402/402
f 402/402 403/403 393/393
f 394/394 393/393 403/403
f 403/403 404/404 394/394
f 395/395 394/394 404/404
f 404/404 405/405 395/395
f 396/396 395/395 405/405
f 405/405 406/406 396/396
f 397/397 396/396 406/406
f 406/406 407/407 397/397
f 399/399 398/398 408/408
f 408/408 409/409 399/399
f 400/400 399/399 409/409
f 409/409 410/410 400/400
f 401/401 400/400 410/410
f 410/410 411/411 401/401
f 402/402 401/401 411/411
f 411/411 412/412 402/402
f 403/403 402/402 412/412
f 412/412 413/413 403/403
f 404/404 403/403 413/413
f 413/413 414/414 404/404
f 405/405 404/404 414/414
f 414/414 415/415 405/405
f 406/406 405/405 415/415
f 415/415 416/416 406/406
f 407/407 406/406 416/416
f 416/416 417/417 407/407
f 409/409 408/408 418/418
f 418/418 419/419 409/409
f 410/410 409/409 419/419
f 419/419 420/420 410/410
f 411/411 410/410 420/420
f 420/420 421/421 411/411
f 412/412 411/411 421/421
f 421/421 422/422 412/412
f 413/413 412/412 422/422
f 422/422 423/423 413/413
f 414/414 413/413 423/423
f 423/423 424/424 414/414
f 415/415 414/414 424/424
f 424/424 425/425 415/415
f 416/416 415/415 425/425
f 425/425 426/426 416/416
f 417/417 416/416 426/426
f 426/426 427/427 417/417
f 419/419 418/418 428/428
f 428/428 429/429 419/419
f 420/420 419/419 429/429
f 429/429 430/430 420/420
f 421/421 420/420 430/430
f 430/430 431/431 421/421
f 422/422 421/421 431/431
f 431/431 432/432 422/422
f 423/423 422/422 432/432
f 432/432 433/433 423/423
f 424/424 423/423 433/433
f 433/433 434/434 424/424
f 425/425 424/424 434/434
f 434/434 435/435 425/425
f 426/426 425/425 435/435
f 435/435 436/436 426/426
f 427/427 426/426 436/436
f 436/436 437/437 427/427
f 429/429 428/428 212/212
f 212/212 211/211 429/429
f 430/430 429/429 211/211
f 211/211 215/215 430/430
f 431/431 430/430 215/215
f 215/215 217/217 431/431
f 432/432 431/431 217/217
f 217/217 219/219 432/432
f 433/433 432/432 219/219
f 219/219 221/221 433/433
f 434/434 433/433 221/221
f 221/221 223/223 434/434
f 435/435 434/434 223/223
f 223/223 225/225 435/435
f 436/436 435/435 225/225
f 225/225 227/227 436/436
f 437/437 436/436 227/227
f 227/227 229/229 437/437
f 438/438 439/439 440/440
f 440/440 441/441 438/438
f 442/442 438/438 441/441
f 441/441 443/443 442/442
f 444/444 442/442 443/443
f 443/443 445/445 444/444
f 446/446 444/444 445/445
f 445/445 447/447 446/446
f 448/448 446/446 447/447
f 447/447 449/449 448/448
f 450/450 448/448 449/449
f 449/449 451/451 450/450
f 452/452 450/450 451/451
f 451/451 453/453 452/452
f 454/454 452/452 453/453
f 453/453 455/455 454/454
f 456/456 454/454 455/455
f 455/455 457/457 456/456
f 441/441 440/440 458/458
f 458/458 459/459 441/441
f 443/443 441/441 459/459
f 459/459 460/460 443/443
f 445/445 443/443 460/460
f 460/460 461/461 445/445
f 447/447 445/445 461/461
f 461/461 462/462 447/447
f 449/449 447/447 462/462
f 462/462 463/463 449/449
f 451/451 449/449 463/463
f 463/463 464/464 451/451
f 453/453 451/451 464/464
f 464/464 465/465 453/453
f 455/455 453/453 465/465
f 465/465 466/466 455/455
f 457/457 455/455 466/466
f 466/466 467/467 457/457
f 459/459 458/458 468/468
f 468/468 469/469 459/459
f 460/460 459/459 469/469
f 469/469 470/470 460/460
f 461/461 460/460 470/470
f 470/470 471/471 461/461
f 462/462 461/461 471/471
f 471/471 472/472 462/462
f 463/463 462/462 472/472
f 472/472 473/473 463/463
f 464/464 463/463 473/473
f 473/473 474/474 464/464
f 465/465 464/464 474/474
f 474/474 475/475 465/465
f 466/466 465/465 475/475
f 475/475 476/476 466/466
f 467/467 466/466 476/476
f 476/476 477/477 467/467
f 469/469 468/468 478/478
f 478/478 479/479 469/469
f 470/470 469/469 479/479
f 479/479 480/480 470/470
f 471/471 470/470 480/480
f 480/480 481/481 471/471
f 472/472 471/471 481/481
f 481/481 482/482 472/472
f 473/473 472/472 482/482
f 482/482 483/483 473/473
f 474/474 473/473 483/483
f 483/483 484/484 474/474
f 475/475 474/474 484/484
f 484/484 485/485 475/475
f 476/476 475/475 485/485
f 485/485 486/486 476/476
f 477/477 476/476 486/486
f 486/486 487/487 477/477
f 479/479 478/478 488/488
f 488/488 489/489 479/479
f 480/480 479/479 489/489
f 489/489 490/490 480/480
f 481/481 480/480 490/490
f 490/490 491/491 481/481
f 482/482 481/481 491/491
f 491/491 492/492 482/482
f 483/483 482/482 492/492
f 492/492 493/493 483/483
f 484/484 483/483 493/493
f 493/493 494/494 484/484
f 485/485 484/484 494/494
f 494/494 495/495 485/485
f 486/486 485/485 495/495
f 495/495 496/496 486/486
f 487/487 486/486 496/496
f 496/496 497/497 487/487
f 489/489 488/488 498/498
f 498/498 499/499 489/489
f 490/490 489/489 499/499
f 499/499 500/500 490/490
f 491/491 490/490 500/500
f 500/500 501/501 491/491
f 492/492 491/491 501/501
f 501/501 502/502 492/492
f 493/493 492/492 502/502
f 502/502 503/503 493/493
f 494/494 493/493 503/503
f 503/503 504/504 494/494
f 495/495 494/494 504/504
f 504/504 505/505 495/495
f 496/496 495/495 505/505
f 505/505 506/506 496/496
f 497/497 496/496 506/506
f 506/506 507/507 497/497
f 499/499 498/498 508/508
f 508/508 509/509 499/499
f 500/500 499/499 509/509
f 509/509 510/510 500/500
f 501/501 500/500 510/510
f 510/510 511/511 501/501
f 502/502 501/501 511/511
f 511/511 512/512 502/502
f 503/503 502/502 512/512
f 512/512 513/513 503/503
f 504/504 503/503 513/513
f 513/513 514/514 504/504
f 505/505 504/504 514/514
f 514/514 515/515 505/505
f 506/506 505/505 515/515
f 515/515 516/516 506/506
f 507/507 506/506 516/516
f 516/516 517/517 507/507
f 509/509 508/508 518/518
f 518/518 519/519 509/509
f 510/510 509/509 519/519
f 519/519 520/520 510/510
f 511/511 510/510 520/520
f 520/520 521/521 511/511
f 512/512 511/511 521/521
f 521/521 522/522 512/512
f 513/513 512/512 522/522
f 522/522 523/523 513/513
f 514/514 513/513 523/523
f 523/523 524/524 514/514
f 515/515 514/514 524/524
f 524/524 525/525 515/515
f 516/516 515/515 525/525
f 525/525 526/526 516/516
f 517/517 516/516 526/526
f 526/526 527/527 517/517
f 519/519 518/518 349/349
f 349/349 348/348 519/519
f 520/520 519/519 348/348
f 348/348 352/352 520/520
f 521/521 520/520 352/352
f 352/352 354/354 521/521
f 522/522 521/521 354/354
f 354/354 356/356 522/522
f 523/523 522/522 356/356
f 356/356 358/358 523/523
f 524/524 523/523 358/358
f 358/358 360/360 524/524
f 525/525 524/524 360/360
f 360/360 362/362 525/525
f 526/526 525/525 362/362
f 362/362 364/364 526/526
f 527/527 526/526 364/364
f 364/364 366/366 527/527
f 528/528 529/529 530/530
f 530/530 531/531 528/528
f 532/532 528/528 531/531
f 531/531 533/533 532/532
f 534/534 532/532 533/533
f 533/533 535/535 534/534
f 536/536 534/534 535/535
f 535/535 537/537 536/536
f 538/538 536/536 537/537
f 537/537 539/539 538/538
f 540/540 538/538 539/539
f 539/539 541/541 540/540
f 542/542 540/540 541/541
f 541/541 543/543 542/542
f 544/544 542/542 543/543
f 543/543 545/545 544/544
f 546/546 544/544 545/545
f 545/545 547/547 546/546
f 531/531 530/530 548/548
f 548/548 549/549 531/531
f 533/533 531/531 549/549
f 549/549 550/550 533/533
f 535/535 533/533 550/550
f 550/550 551/551 535/535
f 537/537 535/535 551/551
f 551/551 552/552 537/537
f 539/539 537/537 552/552
f 552/552 553/553 539/539
f 541/541 539/539 553/553
f 553/553 554/554 541/541
f 543/543 541/541 554/554
f 554/554 555/555 543/543
f 545/545 543/543 555/555
f 555/555 556/556 545/545
f 547/547 545/545 556/556
f 556/556 557/557 547/547
f 549/549 548/548 558/558
f 558/558 559/559 549/549
f 550/550 549/549 559/559
f 559/559 560/560 550/550
f 551/551 550/550 560/560
f 560/560 561/561 551/551
f 552/552 551/551 561/561
f 561/561 562/562 552/552
f 553/553 552/552 562/562
f 562/562 563/563 553/553
f 554/554 553/553 563/563
f 563/563 564/564 554/554
f 555/555 554/554 564/564
f 564/564 565/565 555/555
f 556/556 555/555 565/565
f 565/565 566/566 556/556
f 557/557 556/556 566/566
f 566/566 567/567 557/557
f 559/559 558/558 568/568
f 568/568 569/569 559/559
f 560/560 559/559 569/569
f 569/569 570/570 560/560
f 561/561 560/560 570/570
f 570/570 571/571 561/561
f 562/562 561/561 571/571
f 571/571 572/572 562/562
f 563/563 562/562 572/572
f 572/572 573/573 563/563
f 564/564 563/563 573/573
f 573/573 574/574 564/564
f 565/565 564/564 574/574
f 574/574 575/575 565/565
f 566/566 565/565 575/575
f 575/575 576/576 566/566
f 567/567 566/566 576/576
f 576/576 577/577 567/567
f 569/569 568/568 578/578
f 578/578 579/579 569/569
f 570/570 569/569 579/579
f 579/579 580/580 570/570
f 571/571 570/570 580/580
f 580/580 581/581 571/571
f 572/572 571/571 581/581
f 581/581 582/582 572/572
f 573/573 572/572 582/582
f 582/582 583/583 573/573
f 574/574 573/573 583/583
f 583/583 584/584 574/574
f 575/575 574/574 584/584
f 584/584 585/585 575/575
f 576/576 575/575 585/585
f 585/585 586/586 576/576
f 577/577 576/576 586/586
f 586/586 587/587 577/577
f 579/579 578/578 588/588
f 588/588 589/589 579/579
f 580/580 579/579 589/589
f 589/589 590/590 580/580
f 581/581 580/580 590/590
f 590/590 591/591 581/581
f 582/582 581/581 591/591
f 591/591 592/592 582/582
f 583/583 582/582 592/592
f 592/592 593/593 583/583
f 584/584 583/583 593/593
f 593/593 594/594 584/584
f 585/585 584/584 594/594
f 594/594 595/595 585/585
f 586/586 585/585 595/595
f 595/595 596/596 586/586
f 587/587 586/586 596/596
f 596/596 597/597 587/587
f 589/589 588/588 598/598
f 598/598 599/599 589/589
f 590/590 589/589 599/599
f 599/599 600/600 590/590
f 591/591 590/590 600/600
f 600/600 601/601 591/591
f 592/592 591/591 601/601
f 601/601 602/602 592/592
f 593/593 592/592 602/602
f 602/602 603/603 593/593
f 594/594 593/593 603/603
f 603/603 604/604 594/594
f 595/595 594/594 604/604
f 604/604 605/605 595/595
f 596/596 595/595 605/605
f 605/605 606/606 596/596
f 597/597 596/596 606/606
f 606/606 607/607 597/597
f 599/599 598/598 608/608
f 608/608 609/609 599/599
f 600/600 599/599 609/609
f 609/609 610/610 600/600
f 601/601 600/600 610/610
f 610/610 611/611 601/601
f 602/602 601/601 611/611
f 611/611 612/612 602/602
f 603/603 602/602 612/612
f 612/612 613/613 603/603
f 604/604 603/603 613/613
f 613/613 614/614 604/604
f 605/605 604/604 614/614
f 614/614 615/615 605/605
f 606/606 605/605 615/615
f 615/615 616/616 606/606
f 607/607 606/606 616/616
f 616/616 617/617 607/607
f 609/609 608/608 618/618
f 618/618 619/619 609/609
f 610/610 609/609 619/619
f 619/619 620/620 610/610
f 611/611 610/610 620/620
f 620/620 621/621 611/611
f 612/612 611/611 621/621
f 621/621 622/622 612/612
f 613/613 612/612 622/622
f 622/622 623/623 613/613
f 614/614 613/613 623/623
f 623/623 624/624 614/614
f 615/615 614/614 624/624
f 624/624 625/625 615/615
f 616/616 615/615 625/625
f 625/625 626/626 616/616
f 617/617 616/616 626/626
f 626/626 627/627 617/617
f 628/628 629/629 630/630
f 630/630 631/631 628/628
f 632/632 628/628 631/631
f 631/631 633/633 632/632
f 634/634 632/632 633/633
f 633/633 635/635 634/634
f 636/636 634/634 635/635
f 635/635 637/637 636/636
f 638/638 636/636 637/637
f 637/637 639/639 638/638
f 640/640 638/638 639/639
f 639/639 641/641 640/640
f 642/642 640/640 641/641
f 641/641 643/643 642/642
f 644/644 642/642 643/643
f 643/643 645/645 644/644
f 646/646 644/644 645/645
f 645/645 647/647 646/646
f 631/631 630/630 648/648
f 648/648 649/649 631/631
f 633/633 631/631 649/649
f 649/649 650/650 633/633
f 635/635 633/633 650/650
f 650/650 651/651 635/635
f 637/637 635/635 651/651
f 651/651 652/652 637/637
f 639/639 637/637 652/652
f 652/652 653/653 639/639
f 641/641 639/639 653/653
f 653/653 654/654 641/641
f 643/643 641/641 654/654
f 654/654 655/655 643/643
f 645/645 643/643 655/655
f 655/655 656/656 645/645
f 647/647 645/645 656/656
f 656/656 657/657 647/647
f 649/649 648/648 658/658
f 658/658 659/659 649/649
f 650/650 649/649 659/659
f 659/659 660/660 650/650
f 651/651 650/650 660/660
f 660/660 661/661 651/651
f 652/652 651/651 661/661
f 661/661 662/662 652/652
f 653/653 652/652 662/662
f 662/662 663/663 653/653
f 654/654 653/653 663/663
f 663/663 664/664 654/654
f 655/655 654/654 664/664
f 664/664 665/665 655/655
f 656/656 655/655 665/665
f 665/665 666/666 656/656
f 657/657 656/656 666/666
f 666/666 667/667 657/657
f 659/659 658/658 668/668
f 668/668 669/669 659/659
f 660/660 659/659 669/669
f 669/669 670/670 660/660
f 661/661 660/660 670/670
f 670/670 671/671 661/661
f 662/662 661/661 671/671
f 671/671 672/672 662/662
f 663/663 662/662 672/672
f 672/672 673/673 663/663
f 664/664 663/663 673/673
f 673/673 674/674 664/664
f 665/665 664/664 674/674
f 674/674 675/675 665/665
f 666/666 665/665 675/675
f 675/675 676/676 666/666
f 667/667 666/666 676/676
f 676/676 677/677 667/667
f 669/669 668/668 678/678
f 678/678 679/679 669/669
f 670/670 669/669 679/679
f 679/679 680/680 670/670
f 671/671 670/670 680/680
f 680/680 681/681 671/671
f 672/672 671/671 681/681
f 681/681 682/682 672/672
f 673/673 672/672 682/682
f 682/682 683/683 673/673
f 674/674 673/673 683/683
f 683/683 684/684 674/674
f 675/675 674/674 684/684
f 684/684 685/685 675/675
f 676/676 675/675 685/685
f 685/685 686/686 676/676
f 677/677 676/676 686/686
f 686/686 687/687 677/677
f 679/679 678/678 688/688
f 688/688 689/689 679/679
f 680/680 679/679 689/689
f 689/689 690/690 680/680
f 681/681 680/680 690/690
f 690/690 691/691 681/681
f 682/682 681/681 691/691
f 691/691 692/692 682/682
f 683/683 682/682 692/692
f 692/692 693/693 683/683
f 684/684 683/683 693/693
f 693/693 694/694 684/684
f 685/685 684/684 694/694
f 694/694 695/695 685/685
f 686/686 685/685 695/695
f 695/695 696/696 686/686
f 687/687 686/686 696/696
f 696/696 697/697 687/687
f 689/689 688/688 698/698
f 698/698 699/699 689/689
f 690/690 689/689 699/699
f 699/699 700/700 690/690
f 691/691 690/690 700/700
f 700/700 701/701 691/691
f 692/692 691/691 701/701
f 701/701 702/702 692/692
f 693/693 692/692 702/702
f 702/702 703/703 693/693
f 694/694 693/693 703/703
f 703/703 704/704 694/694
f 695/695 694/694 704/704
f 704/704 705/705 695/695
f 696/696 695/695 705/705
f 705/705 706/706 696/696
f 697/697 696/696 706/706
f 706/706 707/707 697/697
f 699/699 698/698 708/708
f 708/708 709/709 699/699
f 700/700 699/699 709/709
f 709/709 710/710 700/700
f 701/701 700/700 710/710
f 710/710 711/711 701/701
f 702/702 701/701 711/711
f 711/711 712/712 702/702
f 703/703 702/702 712/712
f 712/712 713/713 703/703
f 704/704 703/703 713/713
f 713/713 714/714 704/704
f 705/705 704/704 714/714
f 714/714 715/715 705/705
f 706/706 705/705 715/715
f 715/715 716/716 706/706
f 707/707 706/706 716/716
f 716/716 717/717 707/707
f 709/709 708/708 718/718
f 718/718 719/719 709/709
f 710/710 709/709 719/719
f 719/719 720/720 710/710
f 711/711 710/710 720/720
f 720/720 721/721 711/711
f 712/712 711/711 721/721
f 721/721 722/722 712/712
f 713/713 712/712 722/722
f 722/722 723/723 713/713
f 714/714 713/713 723/723
f 723/723 724/724 714/714
f 715/715 714/714 724/724
f 724/724 725/725 715/715
f 716/716 715/715 725/725
f 725/725 726/726 716/716
f 717/717 716/716 726/726
f 726/726 727/727 717/717\`;
/* braço direito levantado 90° para a frente (pivô no ombro) quando segura a espada */
const ID = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], BRACO = [1,0,0,0, 0,0,1,0, 0,-1,0,0, 0,1,-1,1];
const DONOS = ['Dono','Sub dono'];
const dono = () => !!usuario && DONOS.includes(usuario.cargo);
const padrao = () => ({ pele:'#232327', camiseta:'#f4f4f4', calca:'#0c0c0e', rosto:dono() ? 'meu' : 'sorriso', chapeu:false, espada:false, abobora:false });
let usuario = null, aba = 'avatares', subaba = 'cabeca';
let roupa = padrao();

const PELES = [['Preta','#232327'],['Marrom','#7a4a2e'],['Morena','#b97a50'],['Clara','#f0c3a0'],['Cinza','#bcbcbc']];
const CAMISETAS = [['Branca','#f4f4f4'],['Vermelha','#e62222'],['Azul','#2465d8'],['Preta','#17171a']];
const CALCAS = [['Preta','#0c0c0e'],['Azul','#2149a0'],['Cinza','#6b6e76'],['Branca','#e8e8ea']];

/* ---------- 3D ---------- */
const tela3d = $('#boneco');
const gl = tela3d.getContext('webgl', { antialias:true, alpha:true });
let programa, partes = {}, partesT = {}, chapeu = [], espada = [], atualizaFogo = () => {}, desenharFogo = () => {}, desenharAbobora = () => {}, texturaRosto, giro = 0.35;

const corRGB = h => [1,3,5].map(i => parseInt(h.slice(i, i+2), 16) / 255);
const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const vet = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const uni = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const ponto = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

function malha(pos, nor, uv){
  const b = d => { const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return x; };
  return { p:b(pos), n:b(nor), t:uv ? b(uv) : null, total:pos.length / 3 };
}

/* corpo: o mesmo personagem do arquivo walk, parado */
function montarCorpo(){
  const V = [], N = [], G = {}; let g;
  for(const linha of OBJ.split('\\n')){
    const p = linha.split(' ');
    if(p[0] === 'v') V.push([+p[1], +p[2] - 103.01, +p[3]]);
    else if(p[0] === 'vn') N.push([+p[1], +p[2], +p[3]]);
    else if(p[0] === 'g'){ g = p[1]; G[g] = { p:[], n:[], c:[], u:[] }; }
    else if(p[0] === 'f') p.slice(1).forEach(c => { const [v,n] = c.split('/'); G[g].p.push(...V[v-1]); G[g].n.push(...N[n-1]); const o = CENTRO[g], q = V[v-1]; G[g].c.push(q[0]-o[0], q[1]-o[1], q[2]-o[2]); G[g].u.push(UVS[(v-1)*2], UVS[(v-1)*2+1]); });
  }
  const nomes = { Player1:'pernaD', Player2:'pernaE', Player3:'bracoD', Player4:'bracoE', Player5:'torso', Player6:'cabeca' };
  for(const k in G){ partes[nomes[k]] = malha(G[k].p, G[k].n); partesT[nomes[k]] = malha(G[k].c, G[k].n, G[k].u); }
}
const CENTRO_K = { pernaD:[.5,-2,0], pernaE:[-.5,-2,0], bracoD:[1.5,0,0], bracoE:[-1.5,0,0], torso:[0,0,0], cabeca:[0,1.5,0] };
const CENTRO = { Player1:[.5,-2,0], Player2:[-.5,-2,0], Player3:[1.5,0,0], Player4:[-1.5,0,0], Player5:[0,0,0], Player6:[0,1.5,0] };

/* ---------- skin e animações do personagem walk (andar e pular) ---------- */
const SKIN = (() => {
  const FRAMES = [[[0.0007, -0.1555, -0.0942, -1.68561, 0.00081, 3.07929], [-0.0, 1.0167, -0.0, -1.62789, -0.02564, -3.08782], [-1.0023, -1.0272, -0.0878, 0.00583, -1.50853, 0.3313], [0.9369, 0.4258, 0.1887, -0.64977, 1.17667, 0.40755], [0.9903, -0.9545, -0.104, -3.11871, 1.50855, -2.69671], [-1.0018, 0.358, -0.0527, -2.6706, -1.17576, -2.92429]], [[0.0008, -0.1575, -0.1014, -1.69433, 0.00098, 3.09226], [-0.0, 1.0167, -0.0, -1.61966, -0.02009, -3.097], [-1.0263, -1.0386, -0.6043, 0.0143, -1.52143, 0.55287], [0.9435, 0.4185, 0.1607, -0.72128, 1.22134, 0.4433], [0.9871, -0.9098, -0.188, -3.1127, 1.5215, -2.82098], [-0.9953, 0.3647, -0.0242, -2.61804, -1.21075, -2.91747]], [[0.0004, -0.1209, -0.0963, -1.68818, 0.00047, 3.11438], [-0.0, 1.0167, 0.0, -1.62642, -0.01091, -3.11279], [-1.018, -0.8959, -0.8039, 0.018, -1.54363, 0.529], [0.9541, 0.4067, 0.1155, -0.92451, 1.31716, 0.66656], [0.9867, -0.8636, -0.3404, -3.11756, 1.54359, -3.0414], [-0.9832, 0.3771, 0.0212, -2.45887, -1.30848, -2.73805]], [[-0.0, -0.0825, -0.0867, -1.67633, 0.0, -3.14159], [-0.0, 1.0167, 0.0, -1.6384, 0.0008, -3.13206], [-0.9959, -0.7114, -0.8266, -0.34764, -1.5708, 0.0], [0.9674, 0.3926, 0.0623, -1.50772, 1.40001, 1.34135], [0.9959, -0.9179, -0.3715, -0.07149, 1.5708, 0.0], [-0.9681, 0.3927, 0.0744, -1.90717, -1.40532, -2.09071]], [[-0.0002, -0.0912, -0.0833, -1.67219, -0.00024, -3.10625], [-0.0, 1.0167, -0.0, -1.64208, 0.01602, 3.12592], [-0.9734, -0.633, -0.6395, -3.12983, -1.53539, -3.10946], [0.9858, 0.3738, -0.0047, -2.44851, 1.33059, 2.46494], [1.0024, -1.0089, -0.1739, 0.00356, 1.53539, -0.2016], [-0.9494, 0.4124, 0.141, -0.86435, -1.3382, -0.85862]], [[-0.0005, -0.1365, -0.0894, -1.67973, -0.00052, -3.08283], [-0.0, 1.0167, -0.0, -1.63385, 0.02581, 3.10932], [-0.9776, -0.8079, -0.3218, -3.12183, -1.51207, 2.85051], [0.9993, 0.3603, -0.0474, -2.65828, 1.20599, 2.85099], [0.9935, -0.994, 0.056, 0.00214, 1.51197, -0.22436], [-0.9382, 0.4244, 0.1834, -0.65677, -1.20589, -0.47279]], [[-0.0007, -0.1555, -0.0942, -1.68561, -0.00081, -3.07929], [-0.0, 1.0167, 0.0, -1.62784, 0.02716, 3.10678], [-0.9903, -0.9545, -0.104, -3.11871, -1.50855, 2.69671], [1.0018, 0.358, -0.0527, -2.6706, 1.17576, 2.92429], [1.0023, -1.0272, -0.0878, 0.00583, 1.50853, -0.3313], [-0.9369, 0.4258, 0.1887, -0.64977, -1.17667, -0.40755]], [[-0.0008, -0.1575, -0.1014, -1.69433, -0.00098, -3.09226], [-0.0, 1.0167, 0.0, -1.61956, 0.02161, 3.11604], [-0.9871, -0.9099, -0.188, -3.1127, -1.5215, 2.82098], [0.9953, 0.3647, -0.0242, -2.61804, 1.21075, 2.91747], [1.0263, -1.0386, -0.6043, 0.0143, 1.52143, -0.55287], [-0.9435, 0.4185, 0.1607, -0.72128, -1.22134, -0.4433]], [[-0.0004, -0.1209, -0.0963, -1.68818, -0.00047, -3.11438], [-0.0, 1.0167, -0.0, -1.62634, 0.01236, 3.13175], [-0.9867, -0.8636, -0.3403, -3.11756, -1.54359, 3.0414], [0.9832, 0.3771, 0.0212, -2.4587, 1.30856, 2.73788], [1.018, -0.8959, -0.8039, 0.01795, 1.54363, -0.52904], [-0.9541, 0.4067, 0.1155, -0.92475, -1.31722, -0.6668]], [[0.0, -0.0825, -0.0867, -1.67633, 0.0, -3.14159], [-0.0, 1.0167, 0.0, -1.6384, 0.0008, -3.13206], [-0.9959, -0.9179, -0.3715, -0.07149, -1.5708, 0.0], [0.9681, 0.3927, 0.0744, -1.90669, 1.40535, 2.09023], [0.9959, -0.7114, -0.8266, -0.34764, 1.5708, 0.0], [-0.9674, 0.3926, 0.0623, -1.50772, -1.40001, -1.34135]], [[0.0002, -0.0834, -0.083, -1.67193, 0.00017, 3.11437], [-0.0, 1.0167, 0.0, -1.64266, -0.01097, -3.11279], [-1.003, -0.995, -0.2538, 0.00469, -1.54356, 0.19213], [0.9535, 0.408, 0.1258, -1.02047, 1.37388, 1.06454], [0.9769, -0.6262, -0.7013, -3.13089, 1.54364, 3.02508], [-0.9813, 0.3783, 0.0107, -2.30395, -1.36357, -2.27201]], [[0.0005, -0.1365, -0.0894, -1.67973, 0.00052, 3.08283], [-0.0, 1.0167, 0.0, -1.63391, -0.02434, -3.09027], [-0.9935, -0.994, 0.056, 0.00214, -1.51197, 0.22436], [0.9382, 0.4244, 0.1834, -0.65664, 1.20582, 0.47266], [0.9776, -0.8079, -0.3218, -3.12183, 1.51207, -2.85051], [-0.9993, 0.3603, -0.0474, -2.65828, -1.20599, -2.85099]]];
  const NAMES = ["RootJoint","Neck","Left Hip","Right Shoulder","Right Hip","Left Shoulder"];
  const qmul = (a,b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
  const qaxis = (i,a) => { const q = [0,0,0,Math.cos(a/2)]; q[i] = Math.sin(a/2); return q; };
  const euler = (x,y,z) => qmul(qmul(qaxis(0,x), qaxis(1,y)), qaxis(2,z));
  function slerp(a,b,t){
    let d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]; if(d < 0){ b = b.map(v => -v); d = -d; }
    if(d > .9995){ const r = a.map((v,i) => v+(b[i]-v)*t), n = Math.hypot(...r); return r.map(v => v/n); }
    const th = Math.acos(d), s = Math.sin(th), w1 = Math.sin((1-t)*th)/s, w2 = Math.sin(t*th)/s; return a.map((v,i) => v*w1+b[i]*w2);
  }
  function fromPQ(p,q){
    const [x,y,z,w] = q;
    const r = [1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)];
    return [r[0],r[3],r[6],0, r[1],r[4],r[7],0, r[2],r[5],r[8],0, p[0],p[1],p[2],1];
  }
  function mul(a,b){ const o = new Array(16); for(let c = 0; c < 4; c++) for(let r = 0; r < 4; r++){ let s = 0; for(let k = 0; k < 4; k++) s += a[k*4+r]*b[c*4+k]; o[c*4+r] = s; } return o; }
  function invRigid(m){
    const o = new Array(16); for(let c = 0; c < 3; c++) for(let r = 0; r < 3; r++) o[c*4+r] = m[r*4+c];
    o[3] = o[7] = o[11] = 0; o[15] = 1; for(let r = 0; r < 3; r++) o[12+r] = -(m[r*4]*m[12]+m[r*4+1]*m[13]+m[r*4+2]*m[14]); return o;
  }
  const lerpCF = (a,b,t) => ({ p:a.p.map((v,i) => v+(b.p[i]-v)*t), q:slerp(a.q,b.q,t) });
  const H = Math.PI/2, qRJ = euler(-H,0,Math.PI), qL = euler(0,-H,0), qR = euler(0,H,0);
  const JT = {
    "RootJoint":{ c0:{p:[0,0,0],q:qRJ}, c1:{p:[0,0,0],q:qRJ} },
    "Neck":{ c0:{p:[0,1,0],q:qRJ}, c1:{p:[0,-.5,0],q:qRJ} },
    "Left Hip":{ c0:{p:[-1,-1,0],q:qL}, c1:{p:[-.5,1,0],q:qL} },
    "Right Hip":{ c0:{p:[1,-1,0],q:qR}, c1:{p:[.5,1,0],q:qR} },
    "Left Shoulder":{ c0:{p:[-1,.5,0],q:qL}, c1:{p:[.5,.5,0],q:qL} },
    "Right Shoulder":{ c0:{p:[1,.5,0],q:qR}, c1:{p:[-.5,.5,0],q:qR} } };
  const KF = FRAMES.map(fr => { const o = {}; NAMES.forEach((n,i) => { const a = fr[i]; o[n] = { p:[a[0],a[1],a[2]], q:euler(a[3],a[4],a[5]) }; }); return o; });
  const N = KF.length, C1inv = {}; for(const n of NAMES) C1inv[n] = invRigid(fromPQ(JT[n].c1.p, JT[n].c1.q));
  /* pulo: [fase 0..1, ângulo dos braços (graus), ângulo da perna direita (graus)] */
  const JK = [[0,0,0],[.12,0,0],[.26,125,26],[.38,148,40],[.58,148,40],[.74,50,6],[.82,0,0],[1,0,0]], D = Math.PI/180, LEGZ = .5, AOX = .5, AOY = .5;
  const sm = t => t*t*(3-2*t);
  function jumpAt(u){
    let k = 0; while(k < JK.length-2 && u > JK[k+1][0]) k++;
    const a = JK[k], b = JK[k+1], t = sm(Math.min(1, Math.max(0, (u-a[0])/(b[0]-a[0]))));
    return { arm:(a[1]+(b[1]-a[1])*t)*D, leg:(a[2]+(b[2]-a[2])*t)*D };
  }
  /* wW = peso de andar, wJ = peso de pular, time = quadro (0..12), jt = fase do pulo (0..1) */
  function pose(wW, wJ, time, jt){
    const i1 = Math.floor(time) % N, i2 = (i1+1) % N, a = time - Math.floor(time), cf = {}, js = jumpAt(jt);
    for(const n of NAMES){
      let c = JT[n].c0;
      if(wW > 0) c = lerpCF(c, lerpCF(KF[i1][n], KF[i2][n], a), sm(wW));
      if(wJ > 0){
        const r = JT[n].c0; let t = r;
        if(n === "Right Shoulder") t = { p:[r.p[0]+AOX*js.arm/Math.PI, r.p[1]+AOY*js.arm/Math.PI, r.p[2]], q:qmul(qaxis(2,js.arm), r.q) };
        else if(n === "Left Shoulder") t = { p:[r.p[0]-AOX*js.arm/Math.PI, r.p[1]+AOY*js.arm/Math.PI, r.p[2]], q:qmul(qaxis(2,-js.arm), r.q) };
        else if(n === "Right Hip") t = { p:[r.p[0], r.p[1], r.p[2]-LEGZ*js.leg/(40*D)], q:r.q };
        c = lerpCF(c, t, sm(wJ));
      }
      cf[n] = fromPQ(c.p, c.q);
    }
    const torso = mul(cf["RootJoint"], C1inv["RootJoint"]);
    const membro = j => mul(mul(torso, cf[j]), C1inv[j]);
    return { torso, cabeca:membro("Neck"), pernaE:membro("Left Hip"), pernaD:membro("Right Hip"), bracoE:membro("Left Shoulder"), bracoD:membro("Right Shoulder") };
  }
  return { pose, N };
})();
/* estado da animação do jogador */
const PW = { w:0, j:0, t:0 };
/* quem não é da equipe e está com o visual padrão usa a skin do walk (a equipe mantém a skin própria) */
const skinOn = (r = roupa, d = dono()) => !!partesT.torso && !d && r.pele === '#232327' && r.camiseta === '#f4f4f4' && r.calca === '#0c0c0e' && r.rosto === 'sorriso' && !r.espada && !r.chapeu && !r.abobora;
function desenharSkin(um, base, P){
  for(const k of ['torso','cabeca','pernaD','pernaE','bracoD','bracoE']){
    if(k === 'torso'){ gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2,2); }
    um(partesT[k], '#ffffff', false, base ? m4(base, P[k]) : P[k]);
    if(k === 'torso') gl.disable(gl.POLYGON_OFFSET_FILL);
  }
}
function ligaUV(m){
  const a = gl.getAttribLocation(programa, 'uv');
  if(m.t){ gl.bindBuffer(gl.ARRAY_BUFFER, m.t); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0); }
  else gl.disableVertexAttribArray(a);
  gl.uniform1f(gl.getUniformLocation(programa, 'usk'), m.t ? 1 : 0);
}

/* chapéu de pedreiro: o mesmo formato do arquivo enviado */
function montarChapeu(){
  const RX = 1, RZ = 1.25, A = 1.2, ESC = .56, BASE = 1.5 + .31;
  const suave = (a,b,x) => { const t = Math.max(0, Math.min(1, (x-a)/(b-a))); return t*t*(3-2*t); };
  const sino = (x,c,w) => Math.exp(-Math.pow((x-c)/w, 2));
  const nervura = (x,y,z) => (.16*sino(x,0,.2) + .085*(sino(x,.62,.15) + sino(x,-.62,.15))) * suave(.05,.45,y) * (1-suave(.45,.9,z)) * suave(-1,-.55,z);
  const casco = (x,y,z,o) => { const k = (1 + nervura(x,y,z)) * o; return [x*RX*k, Math.pow(Math.max(0,y),.9)*A*k, z*RZ*(1 - .06*z)*k]; };
  const noCasco = (x,z,o) => casco(x, Math.sqrt(Math.max(0, 1-x*x-z*z)), z, o);
  const branco = { p:[], n:[] }, preto = { p:[], n:[] };
  /* converte para o espaço do personagem (a frente dele é -Z) */
  const por = (m, v, n) => { m.p.push(-v[0]*ESC, v[1]*ESC + BASE, -v[2]*ESC); m.n.push(-n[0], n[1], -n[2]); };
  const tri = (m,a,b,c) => { const n = uni(vet(sub(b,a), sub(c,a))); [a,b,c].forEach(v => por(m,v,n)); };
  const quad = (m,a,b,c,d) => { tri(m,a,b,c); tri(m,a,c,d); };

  /* casco liso */
  const NU = 96, NV = 32, P = [], Nn = [];
  for(let j = 0; j <= NV; j++) for(let i = 0; i <= NU; i++){
    const f = i/NU*Math.PI*2, t = j/NV*Math.PI/2;
    P.push(casco(Math.sin(t)*Math.cos(f), Math.cos(t), Math.sin(t)*Math.sin(f), 1)); Nn.push([0,0,0]);
  }
  const idx = [];
  for(let j = 0; j < NV; j++) for(let i = 0; i < NU; i++){
    const a = j*(NU+1)+i, b = a+NU+1;
    idx.push([a,a+1,b+1], [a,b+1,b]);
  }
  idx.forEach(t => { const n = vet(sub(P[t[1]],P[t[0]]), sub(P[t[2]],P[t[0]])); t.forEach(v => n.forEach((q,k) => Nn[v][k] += q)); });
  idx.forEach(t => t.forEach(v => por(branco, P[v], uni(Nn[v]))));

  /* aba com pala na frente */
  const volta = (rx,rz,ext,y) => Array.from({length:97}, (_,i) => { const a = i/96*Math.PI*2, s = Math.sin(a), f = s > 0 ? s*s : 0; return [Math.cos(a)*(rx+.12*f), y, s*rz + ext*f]; });
  const fa = volta(1.12,1.32,.2,.18), fb = volta(1.12,1.32,.2,0), da = volta(.95,1.19,0,.18), db = volta(.95,1.19,0,0);
  for(let i = 0; i < 96; i++){
    const j = i+1;
    quad(preto, fa[i],da[i],da[j],fa[j]); quad(preto, fb[i],fb[j],db[j],db[i]);
    quad(preto, fa[i],fa[j],fb[j],fb[i]); quad(preto, da[i],db[i],db[j],da[j]);
  }

  /* tubo: listras e pino */
  function tubo(pts, r1, r2){
    const aneis = pts.map((c,i) => {
      const d = uni(sub(pts[Math.min(i+1,pts.length-1)], pts[Math.max(i-1,0)]));
      const u = uni(vet(d, Math.abs(d[0]) > .9 ? [0,0,1] : [1,0,0])), w = vet(d,u);
      const r = r1 + (r2-r1)*i/(pts.length-1);
      return Array.from({length:9}, (_,k) => { const a = k/8*Math.PI*2, n = [0,1,2].map(q => u[q]*Math.cos(a) + w[q]*Math.sin(a)); return [c.map((v,q) => v + n[q]*r), n]; });
    });
    for(let i = 0; i < aneis.length-1; i++) for(let k = 0; k < 8; k++)
      [[i,k],[i+1,k],[i+1,k+1],[i,k],[i+1,k+1],[i,k+1]].forEach(([a,b]) => por(preto, ...aneis[a][b]));
  }
  [-.36,.36,-.9,.9].forEach(c => {
    const lim = Math.sqrt(Math.max(.02, 1-c*c))*.9, pts = [];
    for(let z = -lim; z <= Math.min(lim,.6); z += .04) pts.push(noCasco(c,z,1.012));
    const r = Math.abs(c) > .5 ? .018 : .026;
    tubo(pts, r, r);
  });
  tubo([[0,1.32,0],[0,1.42,0],[0,1.52,0]], .09, .07);
  for(let k = 0; k < 20; k++){ const a = k/20*Math.PI*2, b = (k+1)/20*Math.PI*2; tri(preto, [0,1.52,0], [Math.cos(b)*.07,1.52,Math.sin(b)*.07], [Math.cos(a)*.07,1.52,Math.sin(a)*.07]); }

  /* fecho da frente e presilhas dos lados */
  function caixa(c, t, rx, ry, rz){
    const gira = ([x,y,z]) => {
      [x,y] = [x*Math.cos(rz)-y*Math.sin(rz), x*Math.sin(rz)+y*Math.cos(rz)];
      [x,z] = [x*Math.cos(ry)+z*Math.sin(ry), -x*Math.sin(ry)+z*Math.cos(ry)];
      [y,z] = [y*Math.cos(rx)-z*Math.sin(rx), y*Math.sin(rx)+z*Math.cos(rx)];
      return [x+c[0], y+c[1], z+c[2]];
    };
    const q = (x,y,z) => gira([x*t[0]/2, y*t[1]/2, z*t[2]/2]);
    [[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]], [[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]], [[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1]],
     [[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1]], [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]], [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]]
     .forEach(f => quad(preto, ...f.map(v => q(...v))));
  }
  const fecho = noCasco(0,.8,1.02); fecho[1] += .02;
  caixa(fecho, [.34,.16,.05], -.75, 0, 0);
  [1,-1].forEach(s => [.5,-.45].forEach(z => {
    const y = .36, x = Math.sqrt(Math.max(.05, 1 - (z/RZ)**2 - (y/A)**2))*RX;
    caixa([s*(x+.02), y, z], [.1,.2,.3], 0, s*(z > 0 ? -.15 : .15), -s*.3);
  }));
  chapeu = [[malha(branco.p, branco.n), '#f4f4f4'], [malha(preto.p, preto.n), '#15171b']];
}

/* Espada do Fogo Branco (do arquivo espada-3d): na mão direita, parada, lâmina para cima */
function montarEspada(){
  const S = .09, SZ = .16, K = S/SZ, O = [1.5, 1, -1.85];
  const M = () => ({ p:[], n:[] }), escuro = M(), branco = M(), fogo = M();
  const pos = (x,y,z) => [O[0] + x*S, O[1] + (y+5.8)*S, O[2] + z*SZ];
  const tri = (m,a,b,c) => { const n = uni(vet(sub(b,a), sub(c,a))); [a,b,c].forEach(v => { m.p.push(...v); m.n.push(...n); }); };
  const quad = (m,a,b,c,d) => { tri(m,a,b,c); tri(m,a,c,d); };
  const faixa = (m, A, B, T) => {
    for(let i = 0; i < A.length-1; i++){
      for(const z of [T/2, -T/2]) quad(m, pos(...A[i],z), pos(...B[i],z), pos(...B[i+1],z), pos(...A[i+1],z));
      for(const L of [A,B]) quad(m, pos(...L[i],T/2), pos(...L[i+1],T/2), pos(...L[i+1],-T/2), pos(...L[i],-T/2));
    }
  };
  const barra = (m, a, b, w, d, zc = 0) => {
    const dx = b[0]-a[0], dy = b[1]-a[1], l = Math.hypot(dx,dy) || 1, px = -dy/l*w/2, py = dx/l*w/2, h = d/2;
    const c = (p,s,z) => pos(p[0] + s*px, p[1] + s*py, z + zc);
    for(const z of [h,-h]) quad(m, c(a,-1,z), c(b,-1,z), c(b,1,z), c(a,1,z));
    for(const s of [-1,1]) quad(m, c(a,s,h), c(b,s,h), c(b,s,-h), c(a,s,-h));
    for(const q of [a,b]) quad(m, c(q,-1,h), c(q,1,h), c(q,1,-h), c(q,-1,-h));
  };
  const octa = (m, c, r, sy) => {
    const V = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].map(v => pos(c[0] + v[0]*r, c[1] + v[1]*r*sy, v[2]*r*K));
    for(const t of [2,3]) [[0,4],[4,1],[1,5],[5,0]].forEach(([i,j]) => tri(m, V[t], V[i], V[j]));
  };
  const cil = (m, c, r, h, tampa) => {
    const q = (a,y) => pos(c[0] + Math.cos(a)*r, y, Math.sin(a)*r*K);
    for(let i = 0; i < 16; i++){
      const a = i/16*6.2832, b = (i+1)/16*6.2832, y0 = c[1] - h/2, y1 = c[1] + h/2;
      quad(m, q(a,y0), q(b,y0), q(b,y1), q(a,y1));
      if(tampa) tri(m, pos(c[0],y1,0), q(a,y1), q(b,y1));
    }
  };
  const Q = (a,c,b,t) => [0,1].map(k => (1-t)*(1-t)*a[k] + 2*(1-t)*t*c[k] + t*t*b[k]);

  /* lâmina escura com contorno, filete e runas brancas */
  faixa(escuro, [[-2.2,.5],[-2,27],[0,34]], [[2.2,.5],[2,27],[0,34]], 1.5);
  const o = [[-2.2,.5],[-2,27],[0,34],[2,27],[2.2,.5]];
  for(let i = 0; i < 4; i++) barra(branco, o[i], o[i+1], .3, 1.7);
  for(const z of [-.8,.8]){
    barra(branco, [0,1.5], [0,29.5], .18, .1, z);
    for(let i = 0; i < 8; i++) for(const sx of [-1,1]){
      const cy = 3.5 + i*3.1, r = sx*.5, dx = Math.sin(r)*.5, dy = Math.cos(r)*.5;
      barra(branco, [sx*.8 + dx, cy - dy], [sx*.8 - dx, cy + dy], .12, .1, z);
    }
  }
  /* guarda em asas */
  const Po = [[0,-1.2],[3.5,-1.2]], Pi = [];
  for(let i = 1; i <= 8; i++) Po.push(Q([3.5,-1.2],[8.5,-1.2],[11.5,4],i/8));
  for(let i = 0; i <= 4; i++) Pi.push(Q([0,2],[3,1.9],[6,.9],i/4));
  for(let i = 1; i <= 5; i++) Pi.push(Q([6,.9],[9.5,-.6],[11.5,4],i/5));
  for(const sx of [-1,1]){
    const f = L => L.map(([x,y]) => [x*sx,y]);
    faixa(escuro, f(Po), f(Pi), 1.6);
    for(const L of [f(Po), f(Pi)]) for(let i = 0; i < 9; i++) barra(branco, L[i], L[i+1], .35, 1.8);
  }
  octa(branco, [0,.4], 1.1, 1.4);
  /* cabo e pomo */
  cil(escuro, [0,-5.8], .9, 9.2, true);
  for(let y = -2; y > -10; y -= 1.05) cil(branco, [0,y], .97, .16);
  octa(escuro, [0,-12], 1.9, 1.4); cil(branco, [0,-12], 1.92, .2);
  /* fogo branco: nuvem de partículas granuladas, como no espada-3d.html */
  const at = document.createElement('canvas'); at.width = at.height = 256;
  const g = at.getContext('2d');
  for(let n = 0; n < 4; n++){
    g.save(); g.translate((n%2)*128, (n>>1)*128); g.beginPath(); g.rect(0,0,128,128); g.clip();
    const r = g.createRadialGradient(64,64,0,64,64,64);
    if(n < 3){
      r.addColorStop(0,'rgba(255,255,255,.35)'); r.addColorStop(.6,'rgba(235,242,255,.1)'); r.addColorStop(1,'rgba(235,242,255,0)');
      g.fillStyle = r; g.fillRect(0,0,128,128);
      for(let i = 0; i < 330; i++){
        const a = Math.random()*6.283, d = Math.pow(Math.random(),.7)*54, k = 1.3 + Math.random()*4.2;
        g.fillStyle = 'rgba(255,255,255,' + (.25 + Math.random()*.6)*(1 - d/60) + ')';
        g.beginPath(); g.arc(64 + Math.cos(a)*d, 64 + Math.sin(a)*d, k, 0, 7); g.fill();
      }
    }else{
      r.addColorStop(0,'#fff'); r.addColorStop(.4,'rgba(255,255,255,.5)'); r.addColorStop(1,'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0,0,128,128);
    }
    g.restore();
  }
  const txF = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, txF);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, at);
  [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
    .forEach(([k,v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
  const sh = (t, c) => { const o = gl.createShader(t); gl.shaderSource(o, c); gl.compileShader(o); return o; };
  const P2 = gl.createProgram();
  gl.attachShader(P2, sh(gl.VERTEX_SHADER, 'attribute vec3 p;attribute vec2 q;attribute float a;uniform mat4 vp;varying vec2 u;varying float al;void main(){u=q;al=a;gl_Position=vp*vec4(p,1.);}'));
  gl.attachShader(P2, sh(gl.FRAGMENT_SHADER, 'precision mediump float;uniform sampler2D tx;varying vec2 u;varying float al;void main(){vec4 t=texture2D(tx,u);gl_FragColor=vec4(t.rgb,t.a*al);}'));
  gl.linkProgram(P2);
  const LP = gl.getAttribLocation(P2,'p'), LQ = gl.getAttribLocation(P2,'q'), LA = gl.getAttribLocation(P2,'a'), buf = gl.createBuffer();
  const PS = Array.from({length:470}, (_,i) => ({ v:false, e:i >= 410, c:i%3, l:0, m:1, x:0, y:0, z:0, vx:0, vy:0, vz:0, s:1, k:0, vr:0, r:0 }));
  let tt = 0;
  const nasce = d => {
    const f = Math.pow(Math.random(), .8), R = Math.random;
    d.x = (R() - .5)*4*(1 - f*.9); d.y = .5 + f*32; d.z = (R() - .5)*1.6;
    if(d.e){ d.vx = (R() - .5)*3; d.vy = 5 + R()*7; d.vz = (R() - .5)*3; d.m = 1 + R()*1.2; d.s = .35 + R()*.3; }
    else{ d.vx = R() - .5; d.vy = 3 + R()*5 + f*3; d.vz = R() - .5; d.m = 1.3 + R()*1.5; d.s = R() < .3 ? 9 : 5 + R()*3.5; }
    d.l = 0; d.k = R()*9; d.vr = (R() - .5)*1.2; d.r = R()*6.28; d.v = true;
  };
  atualizaFogo = dt => {
    tt += dt;
    for(const d of PS){
      if(!d.v){ if(Math.random() < dt*(d.e ? 1.5 : 2.2)) nasce(d); continue; }
      d.l += dt;
      if(d.l >= d.m){ d.v = false; continue; }
      d.x += (d.vx + Math.sin(tt*3 + d.k)*.8)*dt; d.y += d.vy*dt; d.z += (d.vz + Math.cos(tt*2.6 + d.k)*.8)*dt; d.r += d.vr*dt;
    }
  };
  desenharFogo = (VP, rx, ry, tf) => {
    const V = new Float32Array(PS.length*36); let n = 0;
    for(const d of PS){
      if(!d.v) continue;
      const u = d.l/d.m, z = d.e ? d.s*(1 - u*.7) : d.s*(.7 + u*.6);
      const al = d.e ? (1 - u)*.9 : Math.sin(Math.PI*Math.min(1, u*1.1))*.6;
      const w = z*S/2, h = z*1.15*S/2, c = (q => tf ? tf(q) : q)(pos(d.x, d.y, d.z*K)), cr = Math.cos(d.r), sr = Math.sin(d.r);
      const cell = d.e ? 3 : d.c, cx = (cell%2)*.5, cy = (cell>>1)*.5;
      for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
        const qx = (a*cr - b*sr)*w, qy = (a*sr + b*cr)*h;
        V.set([c[0] + rx[0]*qx + ry[0]*qy, c[1] + rx[1]*qx + ry[1]*qy, c[2] + rx[2]*qx + ry[2]*qy, cx + (a+1)/4, cy + (1-b)/4, al], n); n += 6;
      }
    }
    if(!n) return;
    gl.useProgram(P2);
    gl.uniformMatrix4fv(gl.getUniformLocation(P2,'vp'), false, VP);
    gl.bindTexture(gl.TEXTURE_2D, txF);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, V.subarray(0,n), gl.DYNAMIC_DRAW);
    [[LP,3,0],[LQ,2,12],[LA,1,20]].forEach(([l,c,o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l,c,gl.FLOAT,false,24,o); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, n/6);
    gl.depthMask(true); gl.disable(gl.BLEND);
    [LP,LQ,LA].forEach(l => gl.disableVertexAttribArray(l));
    gl.bindTexture(gl.TEXTURE_2D, texturaRosto);
    gl.useProgram(programa);
  };
  for(let i = 0; i < 150; i++) atualizaFogo(1/30);
  espada = [[malha(escuro.p, escuro.n), '#17171d'], [malha(branco.p, branco.n), '#ffffff']];
}

/* Abóbora Azul (do abobora-azul-3d.html, que usava Three.js) refeita no WebGL do jogo: casca com buracos, plasma, chifres brilhantes, fogo e faíscas */
let PB, PF;
const ABM = [-1,0,0,0, 0,1,0,0, 0,0,-1,0, 0,1.7,0,1];
function montarAbobora(){
  const TW = 2048, TH = 1024, FB = -.8, FH = 4.95;
  const halfW = py => { const d = (py - 790)/(py < 790 ? 310 : 315), a = Math.min(1, Math.abs(d)); return 362*Math.sqrt(Math.max(.0001, 1 - Math.pow(a,3))); };
  const mapPt = (px,py) => { const f = Math.min(.995, Math.max(.005, (py-482)/623)), th = Math.acos(1-2*f), s = Math.max(-.98, Math.min(.98, (px-612)/halfW(py))); return [(.25 + Math.asin(s)/(2*Math.PI))*TW, th/Math.PI*TH]; };
  const trace = (c, pts, closed) => {
    const o = [], n = closed ? pts.length : pts.length-1;
    for(let i = 0; i < n; i++){ const a = pts[i], b = pts[(i+1)%pts.length]; for(let k = 0; k < 8; k++) o.push([a[0]+(b[0]-a[0])*k/8, a[1]+(b[1]-a[1])*k/8]); }
    if(!closed) o.push(pts[pts.length-1]);
    c.beginPath(); o.forEach(([x,y],i) => { const m = mapPt(x,y); i ? c.lineTo(m[0],m[1]) : c.moveTo(m[0],m[1]); }); if(closed) c.closePath();
  };
  const CUTOUTS = [
    [[342,690],[378,642],[530,628],[548,652],[528,735],[472,762],[380,728]],
    [[645,668],[660,628],[755,616],[838,640],[856,688],[826,722],[780,742],[700,762],[652,722]],
    [[582,686],[620,696],[646,792],[636,806],[522,798],[546,748]],
    [[376,985],[390,928],[432,902],[498,896],[622,958],[690,954],[736,914],[776,935],[810,998],[796,1042],[756,1052],[712,1022],[622,1040],[606,1014],[502,1006],[496,1040],[436,1046],[386,1020]]];
  const CRACKS = [[[698,488],[712,520],[726,556],[752,590],[748,640]],[[455,548],[430,580],[390,605],[372,640]],[[822,735],[850,768],[870,800],[868,860],[880,905]],[[375,885],[372,905],[378,925]]];

  /* textura da casca: preta com rachaduras e borda azul; os buracos são transparentes */
  const cv = document.createElement('canvas'); cv.width = TW/2; cv.height = TH/2;
  const c = cv.getContext('2d'); c.scale(.5,.5);
  c.fillStyle = '#121213'; c.fillRect(0,0,TW,TH);
  let sd = 7; const rnd = () => { sd = sd*16807 % 2147483647; return (sd-1)/2147483646; };
  for(let i = 0; i < 1800; i++){ const g = Math.floor(8 + rnd()*38); c.fillStyle = 'rgba(' + g + ',' + g + ',' + (g+4) + ',.07)'; c.beginPath(); c.arc(rnd()*TW, rnd()*TH, 2 + rnd()*16, 0, 7); c.fill(); }
  c.save(); c.strokeStyle = '#040405'; c.lineWidth = 4; c.lineJoin = c.lineCap = 'round'; CRACKS.forEach(p => { trace(c,p,false); c.stroke(); }); c.restore();
  c.save(); c.strokeStyle = '#2f6bff'; c.lineWidth = 16; c.lineJoin = 'round'; c.shadowColor = '#2f6bff'; c.shadowBlur = 10; CUTOUTS.forEach(p => { trace(c,p,true); c.stroke(); }); c.restore();
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; CUTOUTS.forEach(p => { trace(c,p,true); c.fill(); c.fill(); });
  const tx = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tx);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.activeTexture(gl.TEXTURE0);

  /* esfera amassada em gomos (mesma forma do original) */
  const WS = 96, HS = 64, P = [], UV = [], N = [], I = [];
  for(let j = 0; j <= HS; j++) for(let i = 0; i <= WS; i++){
    const ph = i/WS*Math.PI*2, th = j/HS*Math.PI, x0 = -Math.cos(ph)*Math.sin(th), y0 = Math.cos(th), z0 = Math.sin(ph)*Math.sin(th);
    const r = Math.hypot(x0,z0), phi = Math.atan2(z0,-x0), lobe = 1 + .05*Math.cos(8*(phi - Math.PI/2))*Math.pow(r,1.4);
    const sh = Math.max(0,(y0-.55)/.45), k = lobe*(1 - .1*sh*sh);
    P.push([x0*k, (y0 > 0 ? y0*.87 - .1*Math.exp(-r*r/.05) : y0*.9 + .07*Math.exp(-r*r/.05)), z0*k]);
    UV.push(i/WS, 1 - j/HS); N.push([0,0,0]);
  }
  for(let j = 0; j < HS; j++) for(let i = 0; i < WS; i++){
    const a = j*(WS+1)+i, b = a+WS+1;
    for(const t of [[a,b,a+1],[b,b+1,a+1]]){
      const n = vet(sub(P[t[1]],P[t[0]]), sub(P[t[2]],P[t[0]])), m = [0,1,2].map(k => (P[t[0]][k]+P[t[1]][k]+P[t[2]][k])/3);
      if(ponto(n,m) < 0) t.reverse();
      I.push(...t); const n2 = vet(sub(P[t[1]],P[t[0]]), sub(P[t[2]],P[t[0]])); t.forEach(v => n2.forEach((q,k) => N[v][k] += q));
    }
  }
  for(let j = 0; j <= HS; j++){ const a = N[j*(WS+1)], b = N[j*(WS+1)+WS], s = a.map((v,k) => v + b[k]); N[j*(WS+1)] = s; N[j*(WS+1)+WS] = s; }

  /* chifres brilhantes: tubos ao longo de curvas */
  const AP = [], AN = [], AU = [], AI = [];
  const cr = (pts, t) => { const n = pts.length-1, f = t*n, i = Math.min(n-1, Math.floor(f)), u = f-i, p0 = pts[Math.max(i-1,0)], p1 = pts[i], p2 = pts[i+1], p3 = pts[Math.min(i+2,n)];
    return [0,1,2].map(k => .5*(2*p1[k] + (-p0[k]+p2[k])*u + (2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*u*u + (-p0[k]+3*p1[k]-3*p2[k]+p3[k])*u*u*u)); };
  const antler = (sx, rot, ox) => {
    const xf = (v, pt) => { let x = v[0]*sx*1.25, y = v[1]*1.25, z = v[2]*1.25; const cs = Math.cos(rot), sn = Math.sin(rot); [x,z] = [x*cs + z*sn, -x*sn + z*cs]; return pt ? [x+ox, y-.05, z] : [x,y,z]; };
    const tube = (px, r0, r1, gs, tag) => {
      const pts = px.map((p,i) => [(p[0]-612)/360, (1105-p[1])/360 - .88, .06*Math.sin(i*1.7 + tag)]), seg = 40, rad = 8, base = AP.length/3; let uN = null;
      for(let i = 0; i <= seg; i++){
        const t = i/seg, pt = cr(pts,t), d = uni(sub(cr(pts,Math.min(1,t+.01)), cr(pts,Math.max(0,t-.01))));
        uN = uN ? uni(sub(uN, d.map(v => v*ponto(uN,d)))) : uni(vet(d, Math.abs(d[1]) > .9 ? [1,0,0] : [0,1,0]));
        const B = vet(d,uN), rr = (r0 + (r1-r0)*Math.pow(t,.9))*(1 + .12*Math.sin(t*23 + tag*5));
        for(let j = 0; j <= rad; j++){
          const a = j/rad*Math.PI*2, n = [0,1,2].map(k => Math.cos(a)*uN[k] + Math.sin(a)*B[k]);
          AP.push(...xf(pt.map((v,k) => v + rr*n[k]), true)); AN.push(...xf(n, false)); AU.push(gs + (1-gs)*t, j/rad);
        }
      }
      for(let i = 0; i < seg; i++) for(let j = 0; j < rad; j++){ const a = base + i*(rad+1) + j, b = a+rad+1; AI.push(a,b,a+1,b,b+1,a+1); }
    };
    tube([[440,566],[400,545],[330,500],[270,440],[210,390],[150,350],[100,300],[60,240],[45,200]], .085, .02, 0, .3);
    [[[270,440],[235,468],[190,488],[150,500],[128,482],[118,450]], [[262,432],[272,395],[282,360],[286,342]], [[150,350],[165,300],[160,255],[150,218]],
     [[210,390],[226,345],[216,300],[192,268]], [[60,240],[85,200],[100,160],[105,148]], [[330,500],[318,470],[322,440]]].forEach((t,k) => tube(t, .04, .004, .25, k + 1.3));
  };
  antler(1, 0, .34); antler(-1, .08, -.34);

  const bf = (d, alvo, T) => { const b = gl.createBuffer(); gl.bindBuffer(alvo, b); gl.bufferData(alvo, new T(d.flat ? d.flat() : d), gl.STATIC_DRAW); return b; };
  const casca = { p:bf(P, gl.ARRAY_BUFFER, Float32Array), n:bf(N, gl.ARRAY_BUFFER, Float32Array), q:bf(UV, gl.ARRAY_BUFFER, Float32Array), i:bf(I, gl.ELEMENT_ARRAY_BUFFER, Uint16Array), total:I.length };
  const chifres = { p:bf(AP, gl.ARRAY_BUFFER, Float32Array), n:bf(AN, gl.ARRAY_BUFFER, Float32Array), q:bf(AU, gl.ARRAY_BUFFER, Float32Array), i:bf(AI, gl.ELEMENT_ARRAY_BUFFER, Uint16Array), total:AI.length };

  /* shaders */
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const prog = (v, f) => { const g = gl.createProgram(); gl.attachShader(g, sh(gl.VERTEX_SHADER, v)); gl.attachShader(g, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(g); return g; };
  const HP = '#ifdef GL_FRAGMENT_PRECISION_HIGH\\nprecision highp float;\\n#else\\nprecision mediump float;\\n#endif\\n';
  PB = prog('attribute vec3 p,n;attribute vec2 q;uniform mat4 vp,mo;varying vec3 vn,w,op;varying vec2 u;void main(){u=q;op=p;vn=(mo*vec4(n,0.)).xyz;vec4 a=mo*vec4(p,1.);w=a.xyz;gl_Position=vp*a;}',
    HP + \`uniform sampler2D tx;uniform float md,t;uniform vec3 olho,luz;varying vec3 vn,w,op;varying vec2 u;
    float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
    float no(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
    float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*no(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
    vec3 gr(float g){vec3 a=vec3(.043,.043,.063),b=vec3(.1,.25,.88),c=vec3(.18,.42,1.),d=vec3(.55,.72,1.);return g<.47?a:g<.55?mix(a,b,(g-.47)/.08):g<.8?mix(b,c,(g-.55)/.25):mix(c,d,(g-.8)/.2);}
    void main(){
      vec3 n=normalize(vn),v=normalize(olho-w);if(dot(n,v)<0.)n=-n;float d=max(dot(n,luz),0.);
      if(md<.5){vec4 c=texture2D(tx,u);if(c.a<.5)discard;float em=clamp((c.b-max(c.r,c.g)-.15)*4.,0.,1.);
        vec3 r=c.rgb*(.8+1.5*d)+vec3(.1,.1,.12)*pow(1.-max(dot(n,v),0.),2.5)+vec3(.12)*pow(max(dot(n,normalize(luz+v)),0.),20.);
        gl_FragColor=vec4(mix(r,c.rgb*1.4,em),1.);}
      else if(md<1.5){vec3 q=op*3.2;float tt=t*.22;
        vec3 ww=vec3(fb(q+vec3(0.,tt,0.)),fb(q+vec3(5.2,1.3,-tt)),fb(q+vec3(-tt,2.8,4.4)));
        float nn=fb(q*1.1+ww*1.8+vec3(0.,-tt*.6,0.));float vein=pow(1.-abs(nn*2.-1.),4.),cl=smoothstep(.25,.8,nn);
        gl_FragColor=vec4((vec3(.015,.03,.55)*.7+vec3(.08,.2,1.)*cl*.9+vec3(.55,.75,1.)*vein*.8)*.78,1.);}
      else{vec3 g=gr(u.x);gl_FragColor=vec4(g*(1.25+.3*d),1.);}
    }\`);
  PF = prog('attribute vec3 p;attribute vec2 q,k;uniform mat4 vp;varying vec2 u,kk;void main(){u=q;kk=k;gl_Position=vp*vec4(p,1.);}',
    HP + \`uniform float t;varying vec2 u,kk;
    float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.1+vec2(3.7,1.9);a*=.5;}return s;}
    void main(){
      vec3 col;
      if(kk.x>.5){vec2 c=u-.5;float d=length(c);if(d>.5)discard;float a=pow(1.-d*2.,1.6);
        col=mix(vec3(.75,.9,1.),vec3(.12,.3,1.),smoothstep(0.,.35,kk.y));col=mix(col,vec3(.02,.05,.5),smoothstep(.35,1.,kk.y));
        col*=a*smoothstep(0.,.08,kk.y)*(1.-smoothstep(.55,1.,kk.y))*.9;}
      else{float y=u.y,x=u.x-.5;vec2 p=vec2(x*3.9,y*3.3-t*1.25);float n=fb(p),n2=fb(p*1.9+vec2(4.,-t*.8));
        float w=mix(.3,.19,smoothstep(.3,.42,y))*mix(1.,.5,smoothstep(.4,1.,y));float d=abs(x+(n-.5)*.45*(.25+y));
        float body=1.-smoothstep(w*.2,w,d);float top=1.-smoothstep(.45,1.,y+(n2-.5)*.5);body*=smoothstep(0.,.07,y)*top;
        col=mix(vec3(.02,.05,.6),vec3(.1,.3,1.),body)*body*(.8+n2*.8)+vec3(.7,.88,1.)*pow(body,3.)*.9;}
      gl_FragColor=vec4(col,max(col.r,max(col.g,col.b)));
    }\`);

  const sem = Array.from({length:150}, () => [Math.random(), Math.random(), Math.random(), Math.random()]), bufF = gl.createBuffer();
  const smooth = (a,b,x) => { const q = Math.max(0, Math.min(1, (x-a)/(b-a))); return q*q*(3-2*q); };
  /* cam = { olho, luz, rx, ry } (olho e luz do mundo, rx/ry = direita/cima da câmera); mo = matriz da cabeça */
  desenharAbobora = (VP, cam, mo) => {
    const T = performance.now()/1000, U = (g,n) => gl.getUniformLocation(g,n), esc = Math.hypot(mo[0], mo[1], mo[2]), usados = [];
    const liga = (g, nome, b, n, passo, ini) => { const l = gl.getAttribLocation(g, nome); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, passo, ini); usados.push(l); };
    gl.useProgram(PB);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.uniform1i(U(PB,'tx'), 2); gl.uniformMatrix4fv(U(PB,'vp'), false, VP); gl.uniform3fv(U(PB,'olho'), cam.olho); gl.uniform3fv(U(PB,'luz'), cam.luz); gl.uniform1f(U(PB,'t'), T);
    const malha3 = (m, md, mat) => {
      ['p','n'].forEach(k => liga(PB, k, m[k], 3, 0, 0)); liga(PB, 'q', m.q, 2, 0, 0);
      gl.uniform1f(U(PB,'md'), md); gl.uniformMatrix4fv(U(PB,'mo'), false, mat);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i); gl.drawElements(gl.TRIANGLES, m.total, gl.UNSIGNED_SHORT, 0);
    };
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    malha3(casca, 0, mo);
    gl.disable(gl.CULL_FACE); malha3(chifres, 2, mo);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); malha3(casca, 1, m4(mo, [.97,0,0,0, 0,.97,0,0, 0,0,.97,0, 0,0,0,1]));
    gl.disable(gl.CULL_FACE);
    usados.splice(0).forEach(l => gl.disableVertexAttribArray(l));
    /* fogo e faíscas: quadrados voltados para a câmera, brilho aditivo */
    const hz = uni([cam.rx[0], 0, cam.rx[2]]), V = [];
    const quad = (a, b, c2, d, k0, k1, k2) => [[a,0,0],[b,1,0],[c2,1,1],[a,0,0],[c2,1,1],[d,0,1]].forEach(([p,u,v]) => V.push(p[0], p[1], p[2], u, v, k0, k1));
    const cb = ap4(mo, [0,FB,0]), ct = ap4(mo, [0,FB+FH,0]), hw = hz.map(v => v*1.4*esc);
    quad(cb.map((v,k) => v - hw[k]), cb.map((v,k) => v + hw[k]), ct.map((v,k) => v + hw[k]), ct.map((v,k) => v - hw[k]), 0, 0);
    sem.forEach(s => {
      const life = (T*(.16 + s[0]*.16) + s[1]) % 1, ang = s[2]*6.2831 + life*3*(s[3]-.5), rad = (.12 + .6*s[3])*(1 - life*.6)*(.4 + .6*smooth(0,.3,life));
      const c0 = ap4(mo, [Math.cos(ang)*rad + Math.sin(life*9 + s[0]*20)*.07*life, FB + life*FH*.95, Math.sin(ang)*rad]), hs = (.07 + .2*s[0])*(1 - life*.6)*.5*esc;
      const gx = cam.rx.map(v => v*hs), gy = cam.ry.map(v => v*hs);
      quad(c0.map((v,k) => v - gx[k] - gy[k]), c0.map((v,k) => v + gx[k] - gy[k]), c0.map((v,k) => v + gx[k] + gy[k]), c0.map((v,k) => v - gx[k] + gy[k]), 1, life);
    });
    gl.useProgram(PF);
    gl.uniformMatrix4fv(U(PF,'vp'), false, VP); gl.uniform1f(U(PF,'t'), T);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufF); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
    liga(PF, 'p', bufF, 3, 28, 0); liga(PF, 'q', bufF, 2, 28, 12); liga(PF, 'k', bufF, 2, 28, 20);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, V.length/7);
    gl.depthMask(true); gl.disable(gl.BLEND);
    usados.forEach(l => gl.disableVertexAttribArray(l));
    gl.activeTexture(gl.TEXTURE0); gl.useProgram(programa);
  };
}

/* rosto desenhado na frente da cabeça */
const olhos = new Image();
olhos.onload = () => { if(programa){ fotos = {}; desenharRosto(); desenhar(); } };
olhos.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAhwAAAG0CAYAAAB5Wf5iAADRf0lEQVR42u2915IdObIEGIGsu///v8NE7MMOZ0+jwwWyKEoAZm1NUSyJg3R4uIg466yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss84666yzzjrrrLPOOuuss37NyvMtOOuzrqr61/7NzPr5dz9/rf4deruzzvode/Z1v3X79Oef/dynZ3+e9VXW2/kWnPXZAAY7gDsQ8l7wctZZ791LCHR0e0wBZQdUn3VWHIbjrLPedxtcD1ywp2vZ37VzoB/gcdav2KcbZ3Chvbruv7NHzzqA46yzfs8t8X+HcAMy2EHd/d0KRNY/+9/BvVLa8MVzDvnDYix7ZgXGYg91f1ebQKXdl697+OzTsw7gOOssQBcvoOL1YC0CNHLZ1/Pl3/98u9d/9/NtusO7+718GJyD/WuO7DrNz7JH0T7smLZc9h5i5dR+e31t1P/3aeV8Aep1dCBnHcBx1lkLDd3cAtdDN8neLbCXi9wEGSsS4O8CsSEHfHyP0QgAGmHsLZud2Hw/RV4rxT7u2Z9nHcBx1ncU0yFAwFiHBAdvgX+raOun1DYFIIzSPlT3xwIXbFzSjPKCsBgKLJcBrNnb2Iyb+LgHeJx1AMdZXx5srMCB6SzYwf5kT7sgIs3bZvf+CjE353D/0CO8FGB0HceVEH+G0Bp1oz4XXCC9UgmmpBDgOKOXsw7gOOvLWQLBTdBhHqoBKO5+zuVgrwcCPmfG3opTl0P9H3921l/dnz8fsrP78829okZ9ip1Iwfyhf+8AnxKMYp2x4FkHcJz14SnpRovxD2fJ8mf5jpk2O9DXUQp6m4qIYTxE6heAj/Xjxpmp/71xiRB5sof2DqOWSjsRvQja2ef18PXiAvrpCqLPOPCsAzjO+muAY0PM2f1dEoaAOUiSfIw0QcLTg7q7QZbxMOsAyD/+zTnI/1geRgLtRIrzEY09UoAIJfBMY8RXG2NGZ886gulw7L9n9511AMdZf5KaLnHzCzGrdsWiDsWdwmmSho1RHsAPQIo6+A+V/WvdTjvOpwSAo8JzpSCgkI1+IhuQ6rIi8cDh8mikokYth+k46wCOs/6WPiMfzLzznZoNZw+XYFl2gUMYFDV6OJTzsboH6DnYdcw3+RmMDXfSztmYpiU7ifOEaTQGGMl1X9skr6Ha3NslRKdnT551AMdZf8RhEsTG+mTPpbAP5hLkpQR2KW6Z6rDftsOK2Xxt6EIGu5WeA54nfUbvOkkSGuewc7t/5rqgijB6DCw44lMGcmvTalsMFJ911gEcZ/2OiPEyKOYkN8AyaW435TM3RippRJ+7N7/cAB0BKPUCb9t+vZk5dwrsvhvT1oCMHXbNeXCj9+vYY518DVdAXQ34Vqmm9U5WjoLlk2Z61gEcZ/2qg32sEckGo5Hm7DuEluNJQFiKuXgYgr/YEOiVORdXAr0yI60L3eq/eQQ++jnmBru2a7fOB/kwtfFxikTzzw2L9o5mI8D4RIHzw8CddQDHWb/UfdId7F1niXM7rJfZ8+7+dMAIYklcViEf2hGdmXgZ1tnXhwobtXx5sSkRhTr7swQ4zXeUpLlAGgEEl5FjwV3ufqwN9i/eoUM6rMdZdL2db8FZQICX5MYUjWgNjRN2mYcuqCs3uiZSWFZDuAV2xjP1UHy4M57KncyQryo0FSOTEuxA93b5oPvEYTG6tx2mndX9mbPXVpmfd5pjmNfv42w+7r9ep1UVZwR41mE4znJvkbk5y36Psr82qOs0HCdO0uITweiuTRaq+8Mf1+y4Cz6tvXYjnXbXGaWYrgT7q34h+7aTLrqbqxHvyO6IDbFpNfv5ycc4wOMAjrPO+KTcJFAVcLSbzLgDLhDbgW5nZcz1y9CSFBGAxiat3b2/2Hz/6G1b4OQkRP6NPIUOZJh70WWEakNcHCYI3snv2E3TTSPaX+2JAmzErk22Y/HW7+cEbOQUhXUHeBzAcdY3D0pyD833UL9FoqDVA6REkFiYuQZJ5t8lMgy6AzcBtewEiaUBIrq/n2anBhSZqkP/T9HgxMoaG6O5jD3mwWXsUFmbAsH1DtGzo6lI4+fddQclAL/d1zeNj99pjCYB/RWNAP0AjwM4zvo+rIaKGt8N7XJBSz6w2O40xZaZ3ujaXVWfinNjnIZ9ViWUhpkgqbIZ/pUW+bvYDxB9X+aD3hWH5obl1HWbOC6Up3v0iSOrGqG2qz1xRnAsOybB3kMghL6uftq8j77jAI6zvo8gtAS42GU7nmQf5EaJVedwKTPv4wkgQfkHsREcVuAwVh9HjWKcQjl025UZIu8t6hKx945YU4GAMDtMciPYa7dmPozMmffau+tBdPmu9oOxH92IZNcyq/qGzpjlAI6zvmhuwTAiv7vfD0EV7xzqaY5mdm6gudlF8d4+lBA21xnvi0h3ezCmEM6WaYO0vjesQ6PLxxAdJwoclMm45ebDn41KkiSCOuOZFMFau4zIU/YiBKB1w+mUjdsdBQZJz50nxv8AjrO+bjR5beQSOOmNT8uuWK38bq5GmmwHizjf1V+wUYeby5EkcEnN3XdABBO/qq85nah1ATIUo1abDEGIfZomA5ZmH8ouE+LatsuwTrvjvA6Mxkba6AxvjJhgrzKxaQLNU9sfdADHARxnfe7cgoo9wWcKsZ4CLs5BPTZZi90shGmK8naaOBPMqRngQA+VacZLs4/ZiQPZmptjl3RtjkYoV24ETzmjkxROlN39EhsjvdzQI+VG8mmYI7va1PzssB4KXOyyGSrGf/58mzXC/wCPAzjO+pzhXbXJWKCbZ4DQL5cm33UTsGrv3HwwhHm73zn8pyksrXc2yTojF+RgUdZfJwOE2TOTfK252dzrjvjyHaOKXReLA1yetCEz5oX1s6C9sDv+c5JMnffngGxmse2YknfriM6KkzR61u8HGo0wdD3Y3BwNleo4jGCt3BSEqr4WxcBEozuJDXFsGHkYT4LOaoOid4q20BrCUhobia+uNqfI56D0N0mspcrRse7Denjhqkan9CvyZdw9V0QzVRuMS/6C70FuJOUyrVQSZjAN9u9/aaUrg3aAx2E4zvpYFd3uwZgb8+cUYOBXhTWF0cDJ9AUKBKnZd4qb2C5lHIb+wqGwVZfGJBHXtUGhu3oTNnrJB4myKQDME9v2bk6MqwfZEa46+TFpuIwCaDLQSK02cjTcBNwy37/L4CEHy7/e7ug7DuA46+NHQafhLGEdE2GCijSipGMjWyHeEdyUZoRzmA6OMoq0wnQLpGErZPZBN0uhK39z2ZPaTKaMhyO03EjSzIaJiAelfk5vST5oPd5hPvKBlXtn5Dc3GbMdiyyzh5ehJVGvD/m5nVK4AzjO+vv13G5mgQManLHGEPN4B8i4SYs7eQ5u1kZt7vsyeiach8I0ospDBDXVgzAn9wGGbr6pcjs2RgXxC8K1ftXbKDZjNCOLNOPw44HepMzQL8Z0FRnJuPsYgVUEjNmem2Y/0A4TwuLwDxA5gOOs3wg21AM6QfNqgVk7s8sqFiTNxMgUza7OPHq8HIpD5DaU+WBwOypiI4Brx6bYjVQYK+KUdu10sjg5DU8TM3Pj7R2QXEKjEw/yO1Ls3SegpoAuio013iMufvogf/LQdwSj3dtM0H/09HP9B/A4gOMAjrN+ncW1RMkZEqCxw69ITHRu3AxTHLQp6ubdm7KTY5DmOCDfEfDluE/cOGo3wKkeztvTiK2uDY2Jy3wwMWiC27NT2OcKf0OAYbS38p3uF+ToSjKKY2xfCcDn2KOLjF/ioSbDAcJl5NggcC5ff4fhOIDjrN+j1VC3p133R5HDNR+MXYowLO/pnXCjotGDjhVYjYeBXbugIE0Rp+pLcds8yxR4xgMwszOicgsAOxeDsweUWHkYGox4uPcdS2+aaaIpMl/+kVdhtr4ip9UU+4qBnI7hcAPwinwOabQpw9fYa4rya5bHWQdwnPU+cegQYkhXpNn93RCaC+f9OZ9DblR/u+VdnfI/zQcnG2U4N8GnM+gSotFdUd4TsWEJOvzJWeImiq6gdIoRSpqOpXi4h58IppkQW4XhOaM+BiiQC0uliNaGaBS9zTRYDLXHdoE+fV0dpuMAjrN+LbNRZkSzc+A5OQM7f+aKVceDPABnXFOGU6KMHImOpkaWUzdATN0Wlc5CqfjVLXHHsVDAhvnes8VhIHZcHU87enKzmVaJpsMcxeQ7tTFPHswdaGYfCwFrF1yUOS4swZio9mNbh3R0HQdwnPXM7prG6MA9KB0RJ2M6hmHBVWxGbHZcOF0cak+77pTaGCUgMajLUNTm51EGTa1uu+iBNTeDyuIXJW+W4W5RGqAnzF6Y+8tlOtwMmyLAq8weIEdcyjpPygCuyvY9hc6kG2E6bEf3b3aadP/1OjiA4wCOszTYSJLaWZv5GQnsfQoguGMU1Xnh6ElG7CU4PqkB323edB66k2gqtix+RubGLj29m/Gw4+gp46HvpGi6ImClEypDcLqTtBsbdQCxoQEpg9lIUg2/qyFKErE/G1GzoyVizEcK8FHEvTUFYGaADJbPHcBxAMdZnjiUxYSncUDviOISqOoDAIIdmysDPjtR2s4tsh7EOq+HYZrR4jthR3Oz4VXdAKcYwbzXNukktj4Rirrf2yTOqp3itdx8rQzjc3L2bG64osKIAy8CqhzGwhEpF3k9OOM9lhqqBKZl7uG5ADLmeqmj6TiA49uDi67We9OV4YZqObRwkkM6DFrbpbuTgJCdFMh66HjZtbTuJj+WyFeYooo+zNn2zsjFsbXWhqaEPfyC2K0r3l+g5oa9pdEa67w2Uli0a4PlyHeIcYMImt0xQxFLcLcHpgDQZYwYd3M81J87AEe+Lg7wOIDjWwIOkq2hmIgi3n4nxpyxEur/QXILHNX+NA713BgXBbH2OTdxN5iLpUGWoJWTpDC6Og8nMbJEHkOJjBKnfTZEPkqZ4y4n4jzN3p+dluJubw3A6ilWwrkMMIZyAlDEIvdLAL+5EVPPmItaAIQjLlX7N8GengQsuLH+NmA/gOMAju8e5rWTCVAiR8MFHAhUJAkrSpOOLvBvn7Avu0VZig2pDf1GPOi4YImhzlzcyThI04aovtbcACq5MQaoB3qHMl4DuVGSplJzkcVW6ZZ2Qs6U9shNaVUJtLF522cM3wRgoUCInRqHzA2mA4EfBnbKdF1VnC6WAzi+KdAYpho/jBHGE33Gzu/TKHzr5t9p1KcnKX/bcSU4IlFHgFcE2JVgTWoDCCAA0YU8hTF/f5JrsOMsiA2WyBn91UZux262SwqWxAHbrsi0NrRMDCCVEQz2Ht0N2z/IyVIAdIQYC6L9yRwl1WgymGMlNrVPwZJaj3X2AI7vElG+k0ao2JAdkOGGdLG/Hw+ZiR0xq2OpzQ3nScZePoCybT6JcY7wMzlCHNxFoq1Zc2gR62GQP9/RxDihW0XyOFx79dP9oxJxHY3UblBYPUhh3U0JLcNx5fx5B36ZLZa9jTvuSPJvdrI8VlE11aAcwHEAx3eyvYbBGrihWM7hlw8Bx/p3Q8yqnc9jZ1avsg3eW/FdYu69w2ioAjRGTyPAUMQyWBsPG2VvTND2mUQwWUbUPrvZO43HaYqJh+gJcl4/wwQWZX5+ZYTelTGeqg1AWA/0PlMEwDk9KmsK6TREsKwDKIzXmAveJ+phOWDjAI7v1IkyjMOxNsYl6lB1mQz2tjsx5w6TMzbSS9O4TQd5KIag98sUnZZwopRhbSyzCEsFN7ntnqzcLcSfvZfh2MlzcYE1+/sSQNbZq6p/6BWAl5n2G6Q8Lzc1GCXEvE4QndpTbonbDKw/UpHpO3byMMaNYYaX/ePfHOBxAMd3yNgYpECJ3abch3qKj6veJjfim+MdLEoITUcRYatyldSGPTYJQImN97ljW90J9XLGLmUGmsVGrsiu88exp+4InB3AsSPCfmKXdcXWbr5MbWpjSjAYqtF4GsCiYzuU7ucVdJT5OmAgZMa+XXb39dO6Yw7oOIDjq45QdvohENMxTEbAyRpIoNN40lGRZqjSk1TH3Px+OfPuFBHKKcrWnhx6tRnI5M7ja/NhkaaLpn6RbuNJG+wIn1ELY286+RnuuNJhaFxLt5PquvtrlfSpBJ4FGDsGdFfGQ33sDK+B1hFSK7dKC2LOeOUAjq/IbKyH6xCV6rF5s0tjdJGmWC7B2zuMy+6vy8ge2W0DVa2sYbpPdgq0dsciT8YoSYR1QVo9n7AcSqSaZqx5GYxBmcD1vdZvx7I6CEMzDHF2GUB4mHH0KoMjNsO5Vt3Gz8/p3mhrRXkdyNnSvU2aOo4ycj3iwfgIfg8P6DiA41MmiYJwL+emFeYoI9/xdkiXMQhA2bUq7vxazeKLBDeVSMGcImAqRClWbAhHWUPs3EheZGr+Gb6+w5lfsyZcJ8cBdX+4oBDthbHRysoakneASxC2b9Vt7HQGjQ2bcTdeLRHD/yRIrjbK2NC+myS3Q9ltmQh6kvCxJ+MUu832AI4DOL6KQDTNqPACo4giDpEENyym88iFzdhJJnVvkkN8rg41XRusBhPjMd2GI4SsxtURRnpjxTMBn6Pz2BGMBgAFIWhnN5NDtQGjbJM03EuuFbxjVpQWyYlSz80QPFUPsNtHM5vitRQJtrUxTmHupzJAS5F9/8TqOjfErWkwGS4oz6PpOIDjq5Ww7c6i3b4HR4SJHvzjIdD4FSMVJjAcYr7vjEDSACSuiLKE2LRLW+wORXajdMYaZbAR9Y6gMwVsVCusm6USpk4iRfuqGl3uMGtlWMtLAOcyQ/3K6J8pAYJTOEXcYC4FYkuAZLT3p8miICZwmp9L/Cp3TGbOk0p6AMeHBxuv8blm3PiOyBNZVGvD4privzBbXZ0elk7cit5ubNbdvz5MJrG3pnCbpAFE3NTP9ZAs4wYaIA/hPTZBdcCm0bvhFs2N8ASQO7qbIWytzuujwB57IvrMZpSyq20KoSUKoTEKEJIVIo5c5b44IAKNVMoEHN3rwQUbZWiSXGYxjdfMEZIewPFpXSlJKtpR/gTK6dhpWHWSFEf4qnw3j0P92dh4f8Owvq6Hr/N2JYKVkthqi9huC/Q+TIPWdujvaYpCy+iKYW87Nxp1S9zqXZAdQqfjOlE6ADCW15DzmnOBOgILQzTX1ka6KAMl6KHc7aMSaaKMLdllN7rPBwERxeDtZILExujIqQs4/SsHcHz4MUptWD6d29YwD8IytRqM1dhJJ1UsS/c1DCIOdPpWgqj4nYTQnddEmWFgJdpga/OADSE23RHIORoNN0DMDUBzI/hdazNjE9B+GQaoTeNi4JbI7fQbZaO/YDkdKfbfJPkZLC8jNh74DCisws4pyt/cjzNjz2KudB5lhKO1WSQHdBzA8ZniyncTQxXocA7WMHUaYzNPA0VBO4c7YlUQ8EgRM12iBXVlRsp4DSSJjN6ty2a3tTKDlJ4KAXdqu9NMrgxxYLvMg1tb7+qSXBEy0y+xvTDEfhzGKCceJIKmYOWccRxKBHXjw5GAUwVzlTlyeQUXuSEydbM6dt0qMCjtgI4DOD5y1saOIC42AMOutoK5UJLMvXfm3Syvozusx8aoxmGJSgjunDm5o+1wq+KnGeK1cwN0BKNK6PdegNL1tQzwcdzsDZVQqvbBe3RLTg4Ms4y7+qsCicIqbbSMEDAnZ2Ia1fElAEWJwK8OmNTGXp5E96HK4HbAUxmi1RJ24QM4DuD4EO2v3cPUrbBmdO7YOHQRaEiTFnYO5zBGNQOI7HZ0HyxpEo1QUoR1hXHbDNLQ2QnP3GRQFYTUvZ/54FANowU2RMHWk9HKbsJmmhboFEWBKB23GqCbG8Fl635WeRsFXotqJIhGXjvCUseqmkLAGQCkTBL0xYSd09A3Ia1HmTqlArkdYdrHHdEqbJk9T8ADOP5ouFfDcKQZ1eywISP8cC+mjVA3vTJts+zzez3UL3DgKz3KEGJBJaxLUTPPRi+Og8C1C6712LvAYW5oO8q0x+6kmKq8g12QUeELR1VOhtIMOa4UV8Cq4v3jASPjNhTHRghdEZFobAo8X0H2NFiLIiBimuwGcrM4Y5MZe2moXR4NY/XmAR0HcHxEzUZshAEFeSDviNyYUHMI2nls2P3U7W/971r+3QVATYQWrpZBaXdaDbcoDB1kI/a8/kEqvdn4Ax3IdzPTdloxXRGpm9gYhIpWMf07fStp2GAde3gYomg3kh+NLwewBqcZ5a7KAFMIcsvU86jG1jJ+PR8miNZLXHrHpE3wQJ8Gg1LvbJdl3S3OJeMfn/cBHQdw/ClmQynmndp5VGjmhnslAA0j9gV0I/ZCujoWZYDPIcTB3dHXaoyDwqqS9E+kKHXqxltTPOh3FPLdw2GaNPE0Oyeeshy7gCSEFsIpJdsJ+GLjt9GMEnccV+9tPA6D3URCUDfFlWmHVOCcY3l12YsiTpRpjAXRno4GrLjaprmhmcrmc0sDqEEgckDHARy/m93YEY+xGa/TaMkOtfEgojw3itwcQepoQIcLnNhNldl8B9FtqLm3yt+YjX1xGo2qigVRc+lJ4p3VLdTJIUgTlCi6XumTyszXcBxcyoY6BBApwe4xXZSzbwM4v5CLJ8MrR0vRp9I9JKehT2Bjig5UMOHpBGDDYUCYbgONYyax47raKRU6ttNYe7pXDuD4I4AjAWXstsPuPNRVrfsQLhSV+KkEpSyI7FWvEeABoN6nO19PUxeyk9oYRjFVbOgoYiPF0dFuKBAzBYU8jdHRk8rzNLtoUkTMKzeLm//ijkqCvAaCMJQpwsiYZiRMsalr2+4yL9i+ys2o8mnusXXPz2aMUsbHQWDbYVBcUOAm87qvu/b1cUDHARy/y5ESm9XqOxkbrmjzFUCMzYAut0elu7ExJoM5VsZGGmOR983cPGXucWWfdcqfwhTShbiZ1eYhyW59SheyVtvnhpg0HnwPd8BFmK8BV5fhJuYOc9zoaj+Gke2SwgJbxh6eIsxL2ZwZEJ5CsxEAmEzxuliZi7mRVBrgYwRozVVi1TDHLzuXjgM8DuD45dZXx3O/ky+xc4hVo5ofwI0yTCX/iH3762j+/SAlWQPM1kNoWlJYggcpsXLm5soeO4046tdD/hZx0wlubGnaGWd4sc9zI2djJ6mUFYepxFFHl1NkD+yADCfC3AX1aaT+jtAuFcRqDDNELgRAnE0LcJr7JQyQ4QhJJ3ngO/+hUeEUKaluGirrW0nwfXRASp56+wM4fjez4bRblrhRxaYLpIRIc4fhcFiPEGxGNCLRDuxcBIx0N+bxcKZem/t6J1hJHTZOquMUIxgGNMI4wIMUdhU4XJ1bMIra3jljHLBQRpicAzJKaDWGKQxNEloXIP/DFciWkeXB9lcattcU+9fRYLCo/iBAeArth2sBZ9oQ1iirYthdcek0XEF5nCv+ejvfAu5IMcOKdlMHXdFomre+EZ4iP43UT/V2QzS9IkEpA12TAA1k9S0Q9JVmNoeycBaw3hYAk0VSOVm4U5HAsmy6N6YATaM5KBOEPLE49zTyTHIj6tzt7lFJtEMwY+8ZUeamBioMy/Z7O30GYCbGZhHgAA/UuXz+HVvSpflO8Hk4Dcvdz32C/Z5Ntk2Q1NZsPs8UkfLKplxCOPyP1/BpmD0Mx6+ILA8SulXmeOSpIySIK0TlbSRgIFDo1iAAonsgDAJOOqAwwq8EZ1/fEJHjan87YUroUOmKqkJQu7WZpNh1ZDAKu0uKVDdhV7X/q84XlYwbxJE0ACPiNMG645QU4tEgbF1uJK0iDUwZAXVOkSBzKk0ixnRYszLssUh7wdJESzB5qra+COuxU5g4hX6LtssePccBHL+yHyU2RGmDWPSegg2WdeF2p7gCUuaGYToQ53NzNSPKWaCEdmWI+MqocY+HArOdkUgZLbFqnOJ8PhmeIj8MlwrroSnBDpQxfkTW0yChXDsjxQBgozadXV3ujnO+ssbYbowyTSCNhKQlRJ+OWHQK4XM3Vpmisr4epI6qVtpJelRm6JI5Nx79uFcO4Hgf2PhvuNcAB2M8zNFI0reQxm0riQ32apotd/5T/26YY5Y0hH7uSCdMIR8aX6QZoqQU/Wm4RtK4tZUh1HN7V6bZ41IGve0q8p2gNTf6OwzLaRo/9yS5GI4eaUfkrfRFbHyk+n1SaG5SjCcUUA3xQGYP/GmKPifRXkzy98rxNTcs5ioPJMz3pZqUla7jgI44Gg4Pgf27I2WYM26nkroLthqhS9TUQejcyFzh6GgcMEggitiPsTEeGSRlVKW1dt/DLr10hm4qZSOUFK2Vc3nbaaSBhmEbDGIjDvK2aVhfw9CZpBCQOjkVJfROblbLCN2uzICtsom7GiJVgri+LqYJPpLoEwqcHyhJNM2H6miAwACjvklya1aGZy7v5+f34jbOyAAakWnor1gHzWh0Iky8zoLW0kzRPUDjMBzbseXOnHknvGpNClVJoO9hJ4aIMr+EvmNsjluuDcCksjxiA9yxJNFhjl1ig72IDUYimjAkNksPcxwTJFKaaTiSxK3vuBwYUxEgJXOnqbgMizRL3Q1g196J/EfMogo6Gw/P1jSyHlL094QY4aFRRVcRP1+6faZZVT/B/5WDZf2674249WkwHGHoRJzCt9i5TPx8phyW4wAOlCJa4samrKwRe37/MASZKXIJBmE3UEYG0oIM4/cBytrS+HyZHsQJ+wqT1mYBbUowGuSwCVEtX6ZIVNlmVchXCcFdAFo4w+tMKaHhUAxeEH0HizlPYTtNUUsfZGziaEPSYDjGpjuN7bFhAjoVRa/q6ZVtVVlR7wY4l9BuMGGqo8GYQisS4t+qsePOeCVEX0s2oC3PaOWMVFQD7DD6D0rEN6s6eaTRqM0bWG4GeylLbZI00SFSTmNDWJqGeyXNBlIWX+3Sm0luiKyRNohSPghz0FkRB4mrns33Yr608U4BOEo8/AagpWdDSXeBVUkyNaLJZ3ETPVMAjwAjP+ZueZJRUwYbV6KGIIyAtBJgLcToDzFoawDdWPYUE4F2ezXA6HAuo4vV9j5JP0xn9x7E0ZNgv9byNcZmPH+Jzpvd7JkhwOQBHN9UJOpmaIQIn2LFVBGeO+USB29sOk9SUMMKYKD3cTWHMaLBx8sD8uf3882Ypw8jQdSx2YaRIcG6R1Qz7Ij/v1Z+CicMaqHt8hLmy/e5lkM1AXCYyzy+A0wOy3ktb3+Rn0MJsWSYfULIqeKOFx1G0In8H8v34WlicJqag90HknJNJBBBJrFbB2kqvl72+M+/u5Y9OcBrBwGcEGC40y9NoSNZ8zpus/+nTPa/CPhhz4yTz/HdRypG3kaYwtBhHKgpOh2Gqd1w3CRDZHewWPSLjGNUBghjMlAmxzAFgu4tWP2betBlMcmhzEYkU7RVPrXOzne0ZKoqetUyy26KSKw7DBbQqaFnHUKu0DMMV9gAI0tm7x0CiO2cvyUYEFXAx1pYs9lHaBQygaZj3Yt3Y52dRjdLmTqPnTyQAF9ThnauFAjXmxtVACqROOMbx5+/HUdKpXEglMk4hDFa6VwlO3kVuREIhg7nsSFMHcv7YMmhA3zMYYpO2UhlJ7EyHrRzJjk8LhA5PkCuB3KTsJtnkJ6VamjrIMCoE7UN8MBKI9hoNOOVIjXqrH2VgYiIPT2F6gPKDXYjwWjGif5nwu8yszNcMWkYkd6jGcMVSZxd3VVT/B0TmmYztpmAkVhdNTdgRF7/PpvPZ5CviXXWJPi+DDAaTfJ1xC/6WR/A8U20G0WsaTuHzA4YGebfjw17aRhjkRDggoGNYbph0L+LTYdNbURf7zoBOi2Dk4mhEkC7cYpTvjZJh4XjYBiih4XdltXD6WpASKf/GORnMsjY8YkddcfuqjQfOzb0nRC7XWa5xIWnyM9pAufbTeL5axk9TGCXTQOszwWgjgb0TgDSOyBdzZ5DFuAEEQbZiFDR9zrJ+DYAeFevryRi7QM4DtiAItAkokFlFXRGABcRXu5kWTzRaqy6jFjABmMuVBLqJUYsIWyxl0Gvd7kdTyPNVdFVNAcostC9jl3eGio7RfkWuqVOc9QxiBI/AahBKZcBZusROt4bWctZbPgQXSbMkeWClUFGdWMDhOwUzO1oNBTzFqCReAUXl9H6+qrR6ADtq07jNlN4uyyNC3y+2QhF2cgzgaB57SCqRkhcjQCbZaJMo/coRHfR6Vv5joBD6DYivC4OVb2tgoHWj3UZWQOj0XwUUOer/I0UrAUao3TMRTQ3xouMUdKYrYdgRtQDgNWsO6Vqqp2zC08qcPO6AOU7Gt3HAM6AAo4VJ4a8o76jEYM6bZhJ6OkOgFR44lBl9+5AxxV9VkaB10s+sLymyAJ5wnakkbOhHlzsYVYg1GodhQzAvmWjzViFpNfyMW7gsmLjxARjwu5zv0jIHSqCC1LghsIAVe2B05FjO4xes5++C/j47rbYMrQCbOQSxg2djWHULWqQW18QbYbKJkgBKC4xPkkAdH6+zZsRje4c4E8Ah1s3HyKDIgCVG41oM5sH+U1CvFYL32zm4BN8zEvUh8dywL4+IFIchExXgsDEIMxJAqdM52wZhislBPsXAgwPAW7DjPqPjeC6FA+hHVF/icI/FnrFEkRHM1rLZhzTjW7QyDAXAekEVlgGaLvPd4DvQ5e4Ohp2IoEFt8zRVwmHohL9tjqQ7wI63r55mmgRlOu4U1IISlOEdDEthKuwH8bhp0BDx2pchiNlkACwQcY9zKrIRjDI6ogCvqYhuouN6PECFfATMB9ofLKmkI7mMM3m/WXgUKKxAIwCo78Emo2O2blBpDbTaiRI3gyj9yQEq6FaWplgeghQPgz3imLfBnGouIDYKWYbZLSiguFSaJUKjEISsCPVjDA63cJYgHg2IGI0ICjByC+X12HHcEzS1DuaUdF80Hej3iZATQYa7x/A8QVHKimsa84mYK2XZcx7hzmGGUIDMTZvZ9cCKK6G3VCi1at5uw6QXMKmGyJcLEVPi6q3n5tJjV1PCppLo1v+BHHjKDb8IiFNE1DCynKLBHdMyNYJAFNQ3Sz0bhCHVxmiTjbyGOA1ptqVL+KucvQhOzUDamTLhL9hCoeVxbMDHXf8Mz30AqzDbPI3BgAWnaPj9d8H2IfRPPA7NmYNtxvN/qwGfAyQK6ICv5LkfEyT8QiR6vsP8HFGKl9fKJpmiFGYOQ/Onyl7XpgzYkYLO5TvEGMVJ9NjkHwP5E4ZANg4roNBmA007rpIN0iSkCLmsZ+gnK1LHL2Xm9hcPrdpuEqYgE6BDOXCSWEDvxZgxFJKk2icglTBh6mdSOHwSkPQrDRIsckaso+n2B82hmKAN8hIJch45XXf3oDVugVLuLJ62Tz4A9hqbzC+6b7GsVhgX7VqNxCclhiBjGasmQ9GKim0GqpQLhn7fgDH1+tKiXfY1pSdT+VFDHIAuSxFiNEKAx6j0WkgsHGRkLCxvI9o0lEHoZ0vwXK4t0sm4EXuDdVBUaQVtotNRjPmu7kNZvPvJik6U24ZNK/Ppp8lCShJIiSdQvTogPIQyboMZMam4NgJmnOAxNisCmA19o7QMEXkfjUgT7lWVpB8N0LnCcaDIR7ss2lfzUbfMZv6hrsBmZ1NG2WCuGd5J3oOAjoCjHHQ+TDMMDD2NUZmzu8yWjn19Fr8o4rDdhiLEHSxmwMwNvI2LgA8BrC5XoKaRv8FsdAOkc/hAg5FtytXSgoXx2zsfNEo/yexnnZ2wHthOWYzg+5yOGaThTGb+u8kuo4ygAwb+QxiBd+NlE/CgLBunxCdPmmOEZmGahjJvE4nEErKTcFUIc3GZRSNwYcZCAJbwcZctBUTAODZjLI6t8oqUL6JIHStrmdlaK/M203GgLMBFAMAqE4HwkIfd3tRWJfRjIj8TjqOt28mFK3NEYgT6jUEq+FY6FB/BMrpCDEuQczBZYxF1A1uZTeu5iDvxKRDMCnDyEpwW3hVKycaNQxgE5zNrFnVWq/piHeT6dLNy5Hl9vVAvURsdae3uMXhV80YSh2aBcTWrHgvjTyVMEC1Cu26QCx/52QZZndQktfWEMFm74k3DyIO7R7SN+j4GUvz6wCjniQgYwK78yuwuRpGEOWFVNOxxJjFtcIelb0NMaJM4oyJBjh1Iuz5AJy09t2fLMdXH6u8fYdRShNfnoR6i42SNXWIOrHIrobB1Xagw3H99TBAi8r3QLfCS6SNdl/zRViPMO2SrIBtNAdBxyZMcQCh6PBohJ5zKTzrFPIo2bGaG9sgzaABmjXLyDJQ7gWkMxgNyAhRWhYi4G6IfhM1fkQA4TI7i4ZRZNjl5yiW472AQ2l2EAgoAETXssFXsDIaFq5j+FAmxgRMx6pdWi3mXUJpNO2z0QAoxkoPAMgHeB0xJ1c8cB6FKO3Lqhr/36Pqa4OOt2/Ul7I7X05DXJcixjlJsVNs6DPQ36mMiiAz5mEkjbKMjqux0CLmZBidLhcQk4bhXAkQ+lRidLY+9IOAkQJulAIU7XpYJ4h1HuDWN8FNM0CfBbLMdvt4BC9tY4FTCaLNg6SGFmmVTSOLJZZ9FiYLkUCz5LQkD8KEqGC6IRwrZQIz5UBCmosBdDs30N50YxQUzjaX8YnrciqRZ4TCukbD0gUBKIMAihLZGCmSTUuIrJUTLk49/fdjN4ZIQFTdDjs3baeIyh297Fjz0J+/NaK6N3LQX4D5QADjIqJUdqgjdsTJRUgxJ0chYxM0U6qekwnGL7XMrAcoeVqzBuaizZjLn3URzKP5+ibpZCmSLpmgSbMLEEOgukQeSjQPwtwMgHPGbYiVuMwxIesTSgHEmcbkqa6sy31AAVqsV6WIxZqVra3AYgI3SgiRaALXzADMSIESvNGA/06HkQ8CvAYQgSdhAJ2sDgVMvlUI2Ns3EoU6+QMoyMvVDaCAKsfiGhu5Am4EeNdpEiQpdAjA0P3+aoDCRUY3l0g0vQi1jeyT1VDJaTBQ0QCOCW6UqHY7ARPyA3wsFDQ0FittF36UIJwpGrvhJM6FECxQGXkR6qGaJADKSddNQ9QZQlPRgZXLGMGgvRlC+Iz2ahGgyG7eRUaAbsV7NYmuN+m6mQ1rOBu2YBgifFQxP5tQuE6sn0DDEY1DphrQFGSk0o0iBwHxKlfjPcWRGd+EFXn7RjbYNG5jEX48MXuhDWNck5vjkacz5yFi0jtHydvG4XqRhNKr0WZcDUV9EUcBCzpD2QYjeNx5Z5ljDMfdKPzvJpNjLGVtd+Mm6Q5IJFKdJAIdjTzuRbPBulZYsiIqeBuhm5ADuFCKgAT0uhugd0jtfWbLZjkbF8mJSTEyRK/tImOlYLddYnUtEfJ1v/zc7sZmOpb9dzcPvvnyfbgBY4JcbTdhRFC3EOp5QQxLLftiNt/r1/CwG7i3UBFcEvtrmmV7ybQb4P8HcHzigC9VQR/i4eQ2ZaL3U6L5dYjRzdgcnzj0MAILSZJHO+bibfm7ECOXN8MlM4yCuUGEvywnIsltn83IxzLquJcQolhmzNloOEYzYy+QY7CK+qrJOUjSixGkgTaIRXaSpMVLNMEW0NOgiHMUUT+EqFq1ESeI5ndssGqs17F6w2QvmY4lQMAay3hAYGMSKzjab1OIQXMRlXZOkGhGfutrYpBiwrGArhtcuuYCMObC2qQZG18k/4alFKsWW/Y5MFZkvbR8ydHKd8nhyE16K40OlRAjlrFpiXVHKh0r4VbKu8FHTovsG9FxIFBzCbZkkLFK5zBwx2hBRGolEkNHI7r7OTJBs/UJgpXu5v1l8xCoRrmfIh55xj+tmSqFtIBbBoFqRpujvbzO2R3tBnKxqOyWXOyVabijHFfVAJ/HteznEOO/MsTpKPCL9aVMIgxdhaD34uwo4KxardwdexEiyyVAKmk0bEkQUN65VJLoPBggSHE5WdnkKfJSdtiMMEeX9ZU7Vt6+SfV8iKhyJ2zLGbfsgoYdJ0qaBVUoRbQ7MAe5FQb4859g400c2giUKMvsZUSvv44M0rw9BhBDuof6bNT8d1PW1oGMq2FK7sb+10WgIzdLNRQyskl2gsIEbzdJrXds3iJHeOmiCNyPhkFTzMIQyaJqJDJERgxL6R3EtluB6wjKyI0poi0qEieO7NddEN0trLivX+cPkPfSJdyu//4iACMJgxcNU5JNFP8000eTaFnWPXkLoOCMXVTC7MoEfrlsjrdvADYcxKsK2joxJqLsXaEoAxlhVnM7HSZItY8OXZZKev13z1wGe3G9HABXY6cdRj/LZehZRjO2SlHahjI4gmRr3MuoY7yMVzr1fZctsFLFXeooGskUCPOaRDQ4QOX8aBo1i+QdILaDPSiVA6sAIBnNbXOIX4fZE3QJBvAyGI4LsCgqQAyNdMdm9sYEgONe9vzr3rzjn2Ff1YDf7md2g6C6V0DzA4zyXnUXb83H78YWk7hsFOOxfj/v6Mscr+a1WYBtGssIqTZcKWg0xZKO3eLQAzg+6UiFPfCdLpUUM+l8x/sZRtbAAFkF7r9BIxak2+iyNy4wTrkI/fwmqPHLEPy5TBJL42Q5B3O5ca2HT9dsWeQhcAt9wiQNlTeIUR9NT0aBA6zA3Dqb5tCfb/+2ISot05niAuxOKHwZGg82frnIOCWF/qhzcLnZNkqYXhsBUtNwO9Wi/xkvD9q7YbK67/lNHp6vYPYSAGndLzdwwnTC1kke7kniyVcAPwmz0bErBbqRVOy5iq5HjrDByhe/Esvx9kXBBaucdwvcGEgoUpC2k78xTBYExTMjAZu6BXbMRZCCt6sBExdgLq6G5VCAxJmdB6moZ22dnXh3GsVLs2nRzKbTZIIQsVcx292MYzoW4zaK3GoBPtkwJgHEglMIPkvEMaMZeZl6DEf35HT4OIVqY2N84jqrhgFsVEpusF4NYZOsJmEThcwNoB26FofVCkKuph+l22NriNgPEuTV7YGVCbyaz78WxmI0FwfE9hZ4myLMhNOpVSBXY5KiODcMLJvX1DwjlQ/al/LfX6uocqfALYm7QVlmXRvse9JG1cHn3BY7S+oArMRFGA30d8jVcpEZ+QXm8+whE8IFFCS7ohNSRtNrko3QboBxxhoPPch8PJebXTZW22pm9VczErmaGfk6ZrmIY0W1jjKwPogFnb0+Bgl1G4YdHI0AkVvKYfreml+j/cpYEuWAQxH0bKRSzcig0xrdTdvzXPbBD+A66YLAXschP0SWCNL4TPIAngQoZAM6UODXaJwytyHmdJKjA4xcpujXKuP9lAIhyzPu0zIeX1nDkaR4x9VuROjytjDcJrFRPT9EpgbKrhim2DTAbTEA7dwBj9c/e2s0Hgp0oNHJMASBw+itQYfHBAfeDTQeq8Xw54PkRwMqZkM7r6OJLmMjGxDTBYx18dDdGGOAsi2kX0kQ/9wBryBR6QiUp5Hs6+ognL4g9jpBUf4IQL8te+4idlvGyhUpapzk+xvAORUC8F5NtsxcGJEErMFsxJCvoPkNWFDfAMs2SazAHTznpYyG2bF83AEac5VotAznYglr7RTPhQFK6VDBXK2p2ZlZn5nxePuiYlGVWOcg3DAi0XNznKKYD6cCewCWIIzK92EclugQ7tiNNwAs3prfr7bF7n0n0ZME6cwIIRpNcIPvgog6keU6Xvm/RbtxL7kZad7yu1lzLgLTAAVzQbpWqgEvE4CMrv+CNccyx0WQfhvEgCjLtmK1XJcTYwQvA1ij19VlAGKUmDka9g1lxUSTfDlJDsdqj73Bz+QnCPm/ZtSyBmdlo0tCjMxFrKyjSdIdJO68K3S7wfd1NiAKBXsNEAuPupkmee24ttjc7Gr5UoFgb19Mu4ECb1L4ocMMBHMTQGNzjOK+nWrWZEK2AOVrg0SbXyRno5t7Xy+W2Tcg1rtEEJiTnRAgcZRpd7pZ+CS9KgUikd+A66QLRJrLoTeWW+ZsYs27AKJ7OcSTlLSxQrmbZCUEEdo6tHCSwjYEPi4QOz4EE5jEcaWcWp1W42q0UB3oWF+Hb4FTUwfJG+kssyoJ9nVMMkWc+SRCyh/gNTIW18nPf/uDOLxG6JDFNZWUiWFH405hl76rYYiCOAkLsCvdswIVLZZgOkLopTq2dZipv3UAx8eKME8jIMYZkSTxR2do58sTkDFIsFcYNzyn0luJ3IYQg3Zai7cFbPwf+PdoTOPYYxPEmo8mLhuN1Dph6GjcH2uvymxuWV3iZwLrK2qNHc2NNBuQkoCyLVBlX0QAOIDwdD2Is/keVaN/YWOsAcBIgP2JrOUofjxJbgbL6rgAQ5cAaLyBj3sJQLOT51OAYq+FbQrRozJJ78+9xJ1no90Yi2bjXi4OP8QD8UfzNV3AiREg7CwXC3o2bA4S0Xb7eTZaCzRWGSLsK0m6aBhNskn0O2mM1f73zDsajo9bPb/m8CuREwMMO0FhO+2vivZl/0+je4Q97NGBiwR1HfX8thzgaA6+umIucSu9SK242/YbpJoe6TZG40a5QQdKNmBhNM6WXG7/K33NxITrzPoGOpMumvwiQtDOlTLIQRkkmCqFjsN5TTBW4yKlhO5rhO1jxG4MMnJE45kwciKCdC6VSMANMlpZ9+vdsBFj2bPVvD7viPhPw7wh0fOPF31HNiOiCfI01tf2TZjkuYR7FdGoIZfMbEZ6UwheRwPqo8koUVHoXa1AkiAwR19yAMefdqaInhOlsC/TveJabNELAHm1hzlKieZ2OIBa/xK3rsvsSrmaG+Eb0GpcYhbeWQ6RGJbN9UMAwTSit4uMDkZDG89lHFJNl0rHZFTTABvklhZLqNJoHjRzGeEEafRM0CCbzYNgNn8eRkSzqgfYzU3pRhEorMspb0syEmTx/Jdpr70MR00YluASwkQEOO5lVNHZqzt7djSM3Fhi++OF1egA1+tevAiDcS2i69m4T1D4XQHx/wDlb11AWcdmDuDYSiOZdB3JFGAhFUgYpmD4X+dZVX1KluOzj1SGocFw7LBqHIOyN3YiyN23v4RwFB20F3g/b8vM8wKtmKjY7SI5HG9Eu4EyOC7xsLhAQJNDUasOkAIZFAUsirPJ17gbVmE2bzPAv5sNE3GD3IMLxLXPRovSzfZTqO1n/LvmXd20okktZZHNl+HQGgK0DyKKRu6sizilrgUsI/aDFSAqx0qI7qQ0dGYF+nOCVL+vD8WOQRugFPD17X40IKLA2G998P4AD/h1D10NUL6axNRstFAFCgu7LpYBAPUAgl0ECnIBUTcZ1SBmYqeKnlln878REJ8KeLx9kUZYlfKmSqYc/7WT2RHmqCWFih7pFlCnSIA8gjdDs5Ek6KgbnbwthzJjNt6EDiSNqvvOzlsNLapq0wMkbiLb3GycKNkwF69g7l7Yj9FEot8k/vsm4sELaFNGExsd4OZ0Nbe/KQDF7pyalbApITRjOlYgHeB7gtgKNS7pGDmWMsoSTIPU1LvnzzTizZm1djYdINEwEwkiyRHw6YDM1eS8TAH2UwCme9mvnVvkatwoSdwdqLvGYZa6t0O6FJbAW6L0LUVYWGbm/Kxajs/uUlEBX8pzneL9DYMmdu2vKk1RRaUP0WAZzcGJ7LKoTO0iYxXFcAxjpDLA75mG44kI14mJXtXzBZI510N8TUMcTeZBNuMR1JnyI3px6E1K3HLRcrB49i79EFVzo1IsJ7tmghZflaWiADpqClaR/SvIfWscVRcIn0OheBeI9x9CvJ2AXWJnRvcwniCDA6XE5gKe19FKB3Lv5WH++n7+AzI4crGNd3HnF0gk7WyuA7xehrDWJknyVSN1xnaMRr/V6a3StMSq1tgC8ef1MwQsjoYj/rZYtMTsz215jdCCN9eREiQz4mrezwUEcgpoRJOJ4bhTLjLf7mbd3Z9f5O2d0QpzGiRJk1RR2UhoVaA8TOVcMMtr5wjIxc46GsHaGwge6xiRG/TAzKaTosviGABAdJX1QbIG0I3qMjQ1w9BvDGI576LNmR6JaZLeAJPhjh1RJsd6sRjNRYOls04QphagHVi1BI/FtfSj0Ro5oYaXGFP/n6isj0UXgv5+BTx3I9pMMTYdDRNRD2IWwqyZR46UEjqd+eDziDUU7IxU/sxIxdVnlNFpoGjPIMyDw4iEOHBH4FAoVuueRDSneiVU6+sbSRJ9A4LRTkg6GtGoGq0MYpEcxGaJOkLSnYsCcVg2vvl76bSoJbcgGmakA7xvzdveDTsRSy/GXL53a6R1kcRHpoxH7gj1ukrCHA4DzKOH9xBv37F7zB31tvw6yBjlarI2BmiMTXCJcLJ+ugd7t5cH6OuZIBm3gGbolWlYQe8lGKw3ks77msSrxt43uCh2Oo1Vm7FaZ6MB2QnYiLW7JZrXShJ2cZqGA5YJ5b6mioC2Y4v9C+MUpeFwdRZKLKco+y45MUUrZBr2P9Ujohwpg+QVoNHKRcYoqETu9ZB/IyOWN6H8Xw/8AjqWBLfG2HCodL++Gso7GmaiG1ussdOrADQWgdtb/DP6HIUBBUgczSZj4AJ23y5KG82bRwM6JqGDd6Ll1biBJY4mYbqGcFqx0d0lxKOoSwWNegZoIXUSjVXXR6ddqoZtqwZwry2y3XilRDLuj+VhnQCgrHt/Nq6OACWK3ZhiCECRZOSSzb/rXpvZ2HbD1Ap237NbVAckGKGokL02+vyzsByfXcPBIpPDyM8I4uXu/s0Q7Iiq4WalU0j8uSsuHcRmqiLVLzASeQNU9dvChLwBi+wF2JT190GEsqN5oKPwrxKRwxl9zHk1YsyrscYWSSxdtTO3cDq93kD/01R0B8go6JIXUQz0BJH+RfIBgtD3CGTH5tgyCHjOhsYfxC7LNEQo1C5JcVvHZFykJdbpSmLAuAwgglwsXYz9BImfAUZqV/Nv1lHe69u/kTCwzn3VOT+uxhbe5V8UKWQMQ8MRzeeSokwvieW1A84lLK0uK5GBrfMsOO0wHL9xlFJi5pibM7GIvc4T1+4WzQvtCi6Qy4ZOVhbANNX/SKDa3RDfAEPxJoAHCgVj5WxdDwYCXmFU0Q/wcB3kxT2AM2SdIxeIbe7AyHrAvr2MS65GY3SRA/YN2HALiO46zUmnA0C2zNk4ILob2BDR5kHGLk/2tsrBYA3HrPEYNcR2+qkA7KIKOmMJyOhB0qW9vjVMxmjSa6vp6Xll297AWPhevu7bjLcPcnuPxvqqmnGrGemUGEujMcQAIHo0l40QseclmKrOcqtCwUqMThKUNs4DOH6vFbZIeJa6TVVoF0kYc7nYAB4qTwDpQIaR+zFEn0Q2N8hBqOUBBKFKPLqOY96a96EEsEkabNn3sEzWK4zW01Vnsc57V0ZjPYgvkBp6Lw+nSdT+E3S1/ADx4xPEO6919oMkjA5goe3aOlUAnjN+HEQoehEtE+oyUQzfZYCMS7xOEuRuBBn/DMAGqREUu9Em6dNR+1lZ/Tt2gp2pP5YxXoIRZbfPUINxNj0pKGdj18nS1dnfwEqb5ugeZdwUKFhkNfexvHZTZAjlZ0sgffukuRuq38QVarFxzNiwXOZGV0qS0Ymyz7LGy0Fo4hR6iVwO3remTwJpNS6hC1EOFCaGDWMctMN0oXFCNO2oo3ENoMbI2bAd0ThSZpPDUUvA0d3kgPz89z+asc06N74apT4qoELx7knq6oMIQoukwIaxxy/Qo9KxGiiuPA19xmWMWN6az+ESuSJDAI40coGQ8LBI0isq8Vs/z9Ue2z0L7qXorUtE7sDHDXQa3UO/mlHoaPZyiZbuBCFfBT7GbLRM6OspEACJYtNVwmgZfxcbDbT/+LPPouN4+4SaDUefUURE6tpj3Y4HdVMIcBtSVfFhPoSVY4WFJyGKmcWbs3p5VHqFbo0hirCcKGwnVVZRpSGCeCbIsrjAfHc2n8861nhr5txT9DhcQHSXYOzT9cSUoK8ZDXyFXwGwE0PPXg9BWoyTdJ6ovX3F/180yHpSrgZADOFYS9H/E0SwXg3LNkBI12zOl9nE6781EfsDCDy77Ix82bNBQGcClgO5UkYD9Dsg0ekwEowk7yXzA8Wlh2gRH4A9VDkajCEZwi0WQrAaAngehuMXN8KWwV5EaE95CPFabVCQKmY7yU0nTMZkiCAwldlxgTTRbDQYCmww9sPpoGA23jCZjAEqocMQRzJXUoIyswQirvXmlotttROTXdEXSt0ApASwKHbdFFdTznaTkDsENIYAYkEycELk1wTIpVFpvENkZrzuozdiye5cKIgBUUWJCWzaKqOnSPx1Ao1MlxKbIPocaSg65mBl294alg899GrRJ3V6qDQyNObL971A3woDHgO4XlLsu2mMxcsUgaa4JLP3PUTFggIjdVwqv4fdYOMQx34W5q3YAQVKM6BSMxmLkWbOhtJtpMjBuAjYSDAH/3kzZCmjbyCHo7tJKiDCQr1SgIghZqHoAMnG/RFNB0U0D+wCDpHuwXQD/VEsTpkAM+513j5JPXhn+13DwwZxsLj2TTfmX7GJrEWYuazYfn9lP1agHCBEjI1R1H5lezeMse80xNBJxoOzERi+ipcDaI5+sgP3olOaZAT3o9FsXIugtRaWritSu4wOlmxySEajXblAcNoA7phonDpMnIkE63cDKKbQj6U4n8q5mH904PH2ye2wLA0xhV0qQ5e3sdFIGsxGGLqNMD6fEO2vw7ipobHHG3CPsBslKnh7M5w1Tjmb0w7b0aOX4WBiSnhUJz2aA+dqRhm5AImOlahFh3GDg/xaPscJ+iQGCBir5kERjXCtwOe41nkP4aIIk/Xb6RgaAsCrdtdL6IzQnr9I/ot7jijRrKPlSPAzDMGWIDHiaMZw6367wNfzg7RVR8N0BHGPITvraGzdk3S8BAjU68SjRSrqGSgeJLxrNK/d3Gwk32lgZuLRT5HJ8fbJxilKc1Hkz9jtwqVCd0YhZTguOsowRRV9Zy8NYxY+GifJW/QhXknsg/9nFmJ1c/W3DdtjAhqUzZnDZKYSuFGKODK6npHRJDyORmjaUbiDzLujEfBdpNQrGgts16aJgMwFgAXrRwlBLQ9hhQ1TIHyRPqAO6F5NfwrTLilGMMx9OkhTcRImK819OoAbZYJfI9HmW7NH8mUfVNN98sqK1PK9LsBSdA/JMvUaE4xSCow4ETBhqbY30d1MwHYE0XN0+g8koK0NbaLjTKnPouN4+4TOlABCndi0uIZA4g7QcDM7hsi/YICJMQ6O+DRBJDizql7glvhG0kMvY+Y+BAMyTKGhOsSf/LyRjqFLG10ts7mwHW9ABR9gpBFA9Z7LQV/NwTvByKWahNA1lyEaDUot1tgQOQQlxHedXiNBWNYQFQKDaJKG0BIp9iSFLdcRkKO9NX4Ts+u0na57u3uQdzH6qzV21X5cS14Ncz7N5t+yAKsJUlJZadsAI6IB2MFBAvE6J+QUbOhoPu8SI1+mxenOi3RYkY/Mcrx9wlbYMvI1dnQaLH00NgBFglKpnf+GOVpgM2yWqvhGgpLGIiB9W2yyb4TGvsRBPowxSpJQrzRvi7/iQB9gXj0WoICYjAluYVMklI5Go/E6nrlA222ALINq2AokaEW9LWxEGYYFHY0cLmErDQG0hygKvBpb+AU+xkV6i5SeaKfQ8XeMlGfzsy4hqC7SPYTYq7dmj12EuapFkL7+G5QfE03qKcvbCJKmmyClOIF4dICLxQANsimeSwOwp9mMetjYd0c8Gh8ddLx9InZDvTCe0ulO7LIK+3J+HUbfitshwQDKRZoy07AQdoDjIgmOF6j0HuRzcBNbg7SJxm8WJw/woh+Euu7AxABiwGp+rqinZQBXSzVAKIANNxunQ1dkdYFwpiSjSdWk6WZXJLi5olK1bpzCrNjXkuJ7GZkdYezZPwWIERO7ukAmYBEG6AupBkysOp8LvN3/Nfk0HZh9AyzHj/i36+WKfyfjJqiiH+ABzhw9KFyrG7ug0VAAbVc0oOLeNDEoDUcSAeoRjf4iCjHNWGvW6ZAbL+IU45whDlZXZc+yKBB1xz6mU03fMRNv4PdvYOY9iNDOSW0MMlIaf/EQ726RBWja0RxeaBaNhJYTHOqrbuMVXPxYHipdDPkQiYfV9HEEcCEEGNsg6toBHMpy+vrz7nQc694MY4Q3SILo1YCMILbX3z3me9InxdJrg2RezOaWH42u4xUMdK6Te3n/E6TKlhitvNpzJ9BdoFZZBERQUnQBDQXrDkrTbl+kQLLTi5UhdmcjmvnRQcfbJ3Ol7PxwnMTREJn4yDeegpIfoZsz0cNUaTfSTBpVaZ6oYO2tqfAeIJV0J259Z7QUgFb/G2s0wVkJaN9uXs7mzdEEcw0CAqrJLCgSGb3GpK+JqV1uR9ewqTRUXbW66gtiv49GUxFGsm4SgDuAluoCAlBHC9ZdGuIv7tMAvSdp3MLROKUbTbw1D743ICAdRFy67uXRgIwhKuwnAAOIIUZx/jvBbG7uRpLQLgRapsgFYsVuGXFEo79SvxEgMIY5U5wY8tgoYGIJnrnRLquARBgPc6dDJcAt7jL6JwbJ8kiQKDrIGOUS1sFOYDjiYwBeZ6wQDR08lpTQaHo1mLq/Sw99A7XfV1NX3gldEfvRHWyX6OhIoe9A2qYwNU1rLkenQ0pzdDgI88bAkMoV+Sj7dBgNrnMRBXdJushJd4HAu7HkflxgD00AYLrm2FreZ+dWucl4JUCMeYIKe8XMTdC8iy7CnQaFhYBNouNgzzSoA/mIOo63j6jfyMxadBxuoFcJ3/+OYFPdcIb5eaGq7QLq9zKCvFCk8tpNcIERy/pnb+DwVYmLAwCJQWLZVadGfABWI4TdrQjgcG9N12J7ncsD+bUFdoJOii42vWMxVg3HJPa+0TghrmZsFAQoMnZKgfZ1/4YhVr6E/TVNHVEJhmP8JV3R7j59dTZlIyhGTarr7fleAGc0jNq9ZHgUSfIcoOtkAstpgZZmVoiWIJ6gjOdCmXbUFOOWahxnBc7qEP1FqhAuPlMux9sHr6FX444I3by4IyTdcbK44T8IMA1QWsRK3hiVzMYqKhjJjXXu2I8UJXSoWTPMB3N80NEeA5tdYudsosi7fJEfy3iiXr7f93KodC20qGyuAyrVBC0h2neIIrwORI7NgsOreR1cRqAdYtW6vwtDjJ1kxJLNz+Uj7tM3citn6czdyG29DL1mdLwtKaOvMf0d61GC7VidKG/g7UtU07PzHI1pRgPEyniusHj6m2gsHLvsFFZYCiZ+go2PAjw+HOBY2I000/hSzNBiw7q3CzLc0rECoIF9zIsISh2GJoWeYhAQhBT8bIxzEfuhCkb7qDdGRmFOEvbTzYnnUpYV5GY5Ae0d5KYaZHQyG41GNQFOXbjYBEr9FG2eAWbo+aAvaIj9N0gkuZNm6oKP/OBgI0A2BAOhsZSfZZOzEcDWPZoI86sZk/xY2LirGSd2VtkVuHR7b5qXGFX5jpwnSRgiFt1QoDMFJYaWcKEwt0rLzByGw7PCvje8y0kJzUbM41pec0MbEhvjnAFGMerzGuI/FWSkCttYVwrreHGTWz8L2GB5HQlEll1UMzpsi9Db1TSCXk22RjYx54jF6Ojpbtb/1lDk1Yxwwsir6JI5EWOXhF1bNR0hQuxCgPch9AvRCE3jk+xV5DBCwsUugnwde95Ltks2BYKz0TAM0OC6dp9MoLNIohtKkDQ6RAcTqqsvUVsfIGG4Y1SmSMuuTYEpAkz/Yj4+Euj4bOVtSbobgtgPd0DCbpNriJrqDC+5UIkpw3i4oxruJHoO1LFykUAlpv4P0JOgmnfHJzrEA1jyBrCTTtAKOUyx3gR/fpO22m7mvjpmZpMsyoKhUtDNZbAcyA6uYvwTWGqRI0v1Hg1D9I1eg59tn4aR2dDZmgc4b1+B8tsL+JiNMwXZVLtk0BKvhQI6og6oJ2HgXgH6HVwH6CTJTiOtNEFgX/ezmoTdKKNQ8cNmcrx9pFGKCP1Sddgh0G8QC5jSi4SwruZGJHkI10oa+R1BOlUGEImGACUXyN1g9lYn98O58X62QzzAg7eaQqdsMjfQXu3SD9dwrx+giGoCt0EBeywaWXZx6LWhcQrzoc1YhcvIs+nGdyou/zIblhm78Zn36STiQ+TcuF7+7D/Ln8+F/ZokSOwV8L6ehW8v73eAllj2cykDWKAsjjA6uFIAiGlcRFK8jpDOhoGYAXJyPjToePvgiJzZD93o8jIiwmPjY6BytYs4UFRpWzceYbNmZvVLkJx4gcCkV2r6/8BBfIlRzRBjpCFe9J/xEA9SyJREazEWHQfKbxhNGFOReTYS0M2mQ6Lr1WDZH7Xxmh1CuDeaTpUEaaEBXFOqJNAVqbLkzgRpm/mJ92mRMUEAu3Y0oV1jEZVei1slQf7GaPpVonGuTMCITAIuipzV6hx2syxQGFgY1fIM9IWRz6F0GygN9UPZZN8+qDOFPeRLBLIgIKLaZp3DtIQdlmVpIKZkkMhnd9Y8hMDuIo6T1zm4UxLHPi8HQCQJdvqsC1niLtA4WaIxOEB3yiCpu11tdoKDeoLCOnSYDXaQBXeOpQjTS9Jfwirkk7i7xoadPEUj8fygNu0n63oZf3RCXtT1MUkyaAcuqgEaXYfNFEDgbt5/gMTR2HQMDjLeQLbaAOxiCEEpe20V+f6XyXbIfpXjUvG6U1wWRAk3y9igRbIglLsiBRvjpIeysYV6P2nmduwczhfJPWBC3EGK51ZA8hXARicYLWI77L5XrwVtNwj06eq4A8yqYxHwdc6CIur5LgMhw6/ODpG9ksYYbpC22AHGiWEImMPoPBrAkv4V1gDW1BClbytQWB0iF3C0zIVFnU1kf5F4/wKajCk6eBIA9K6IsGMdlQOyyMUWXYhTAAUng6P789pkTL434FissNU82MsYnYQ5N0ZMQ5maEeVE2f19GQdrirdJoq0YpjVwCIvvMF0uQ8zqXWbpM4KOEJQqO/RR7DM6eJFbpJrArwAH6t2EjDkq/ScZJUU0RmPDyaUEoAO0w7q6qPyN9fIfWexcwMY/G0DdMXJrq+wAzMfP3I4BQEotP6sJAAMahySJOl9t4K9MShk5M8z6OhqXlxq3hrDHBwElCMRMUnl/AMcvUF074SspZm8hxDxpODBKUK9J2JIgwWAq/EtVeKNI5wuEf10gHjrN1Ea3lfeKr7cGGKEkeTuUj4CU+51ItUAhVDdOSSDmi+XmqbIGgrB6CaLPhxgbDjEiHJuCbeXuYq/78UXGKGyfpgCNRQBegFGdcyka4EHdRY13TbcT/GyL2NPTyHVK8ZpdxznV2FDT0HKUcFVO8XpTz8UufbWOhuPfI5XaqOotQI+pG2AaHS271HAIEOH2szgCTOf9DGF9VQd7mmVYKRIlUQnSVwQbIfz4KPYcAYggIlCU01HgMJ4vor7ZzK4HYEqc+myHUexcSGNjtKg0SjuWd2cc+1VZuGh6dzrg2tk9k1hPs3GgvDUC0gne706QYYAsD/azH0AHxfqAWLIpy95QoEDVypcxBkEJpKX0jn8bdHy0kYoam6Rhgd39t05UuQrU6cYzwxBNDjMFkWkuLpBbcJEY8ySZG12/yjAOcMUadfqXrwo6kohEUbIhO1yjySBY2YxryeCoJkWymlK5FcBPks6YwIrHxilBHhjKEp6GY4u9FtheRcxHfXGgESBZNIADJEAY3es5cTfOlbkAA2arR5oSp2yzSEFdNvschXKxc5o5RrpmZZUUmgQcIGdYitj1ABqv6uInDsOhAcUO/ZVGT8rT5NIU0eWxSfO67ZSq6TKBon+AUqxLVMy7GRssyCxEv8ZXPszD0HQUYDtGI6rr2I5bVNMz22ottPgk7EYS0OE4AsJwj7ASt2HE+3dFbo7QGjltxjcAHagsbRILaDagtrOyrmfJCoqHEBoPAcbTFI1OYgtO8fBmujtU5KaMBGGWxTkWXWaHbYWm35rhaNwpJfQSsamxCKPVMkTxmwIvTvGYGtG4TEeaRW2d1uJ6QF2GeCDsMh7f4RAPEh9dQn3eMWN3A0ZnIxAt4r7qit0mCcJT7IUSv6Xx+knhxlKA/xKvkwBFbrEhMv8Oa4CeHnbDZ46QzrUyG5ZjACYkNm2uQfQcQcbunS6kE36WaCcvw7Za77iwlGlqKHcM+jdBx9sHuwmmiORVB6TT/lobM99hPIiDlJClmGmnsKSuf/dG8gtUCdUQFkEkzivQnJnm11ffCGgEUIyrgKIyOiC6ILC17h4VrQVxGqzV2TdIMUzzFjbM0eUwCgST6Dkcp5a6GBQJAPtO+zQ2rJ9o1DeaWPOxgI67iRZ3zyHVq9Kxg0EcLkn2cjYOsSkAeIDxIwIQrzkj09RtODqPZHb6bztSacraStRg74xFnIdhmJqPnVt8F8ikmmXHZuZGV2sfYpzhRkqHWb6WIpk1vkAHxa+4Oa5R4R3NOklXxBQjkQt0rYSRBVDAeuh4+pWQVDUFu2WHoylKc16zowHmYbAa8c3YDZfGT6AfSqMFuBuPoYvQJLUMsYhdswHhnW4pX7JtmEjUGV9EUxu/w1Qww0OQ12uBkDFlt/3X23130WhtqsFL3E6S/CAcZK/GIuz9sMZXlZSo8kLGAx3ISisPUwvyJHjMGUtd8f3WEH571Tr5erjfwPo3QGfLaPQc62GZIHq9iE6DBSKFaPTciRtXji3EclwkM0aBsu+iMVJajhT7tzYSQpnbqMjbzYUtmYDtQMJRp7CzY/9GwxQmGFkGiFgvAtQmYDsnAB8FLh3TdL/8i+X4ziOVAIpfBQbcKuxh5Ag4s8EwRajZtG0OIVB72v2QxjhoEOCBqMw0q8LZ92Z803m4MyNnvvwkD/Br0WGwuPBYgEc2gOVa2j2L1Nh3VfSMtXEYjYuAWEd3NMJjSZzXUX4DG+yO7qgDIyi1+W0pdctFJDqXEcu1iKFHY6ntMmRUPDlrllXOqQFeV4MAhHUUwkC8+l4jPVeKfI8QkelnpNLYYYcQLLHNsiPaC3MsUoIGdsLIUlC5LlPhtq0q18j6+7cmACwF47FTjlVNHHJ884O8DKC7PthvUh2eIKuDlW8VSG6cDUMSQstRhrhPAaMRnph0EP1QBz7cC8l3s8LulLuFAMOvbAbL1hgNU3EBkHA17Mirhuk2nSodc1HAhdVpQKbYOyVaYdGFoghbHwJ0FBDC7ghUs6r+KugYf1q38ardAHZY9xbIqCw0stnVXMSD0czaOhlkjKJmyEMADCea/AIW12xEh0xTMoyfVff33xlsKB2SO0Ioo4yMZbZ0ugg0Zgsxaw8i8OzAkNM03LEaAcTKTs4GYyJrQ8vxHfdpEHbAGX+F6bpDDJYz3nUvP065YAhxbGxo1crspAmRC7PTjF5G0N4//t2D7rLPyXA0yMqpAl4rtlXKo8NIKHEjE/24QVgB4pGd1NAwXuhO+dVlpjdeopXTGefExhz1u4MOVsiE2l+LxOKzfIEgs+Ik8/sEepAUI8QwCsBCMBgXaTh2kildxiOWEdN3X4jRYjHnnZ6izJ8TcuhNIoTuUnGnYLJR1Ploxg8pkkhR1DnTbhXZg0p7kYFThUN0puRHq6p/+8D5G+7YJImoaRdgoGz7bJiUYQg/HSvseuipanhV4R2ipVVVd1+gKly1he7eCM5YRWdepAgtQsmD1YCBaWilusPyMirpy9RYhVEV3wHlJCWCrHCwjLHq/Ka2bdfOrfbPAC4QZWHtcj0mOdvZqKOLOd9hvRTzFSDavUucLrM0LQ29BwMkSRJSUSaHk+nxdUYqyxhFFaG5t+kSCWxuSdsOq8BU+U5GBTpgI/yo8yHCtcbm+1Lvj2lSyqj5Pge5l4SrOoEYW+W6o5Tm5zLHJyFGf8zVpFJHL4NhczQbT0ai332fDvIQVmxuNPt0COsy22dO/L3TAjyM/JduPH8RgMJcTSXyX8rciyWec2XopuLbtsX+l8YpwHKo2Zrrm2YiUOewKUIljsX1obI9nEPYKSrK2Cs8CtAxwdpfx4btVf0Mzq1RA10m/ErSxTLE26zanFt0u2TjSkkxGiphiw3B2KDywkuA5tgA9gyE1NEZ0X06wSiwmgKx1X1UwPLq1EZ0oGWCZtkiepICAV538LF5GUGRzF4eRPiZpMK+Y+anGfNQ5gW8/rZb5e1vMBwPvtgyWyFDHL7O6CM2qOIyEg13brFOzgUrwWJpfV2pG+tvGcbnHURQesBGD8JuodmYoVuGo6mbZ7dT1AaLqOhpWPFiQwgXDVh3WcEOzCurObpooNyRs7yclRSOFGSlDcFkvd7WZ6PjGIu+I0Dhm5O9kcYzA4HoEuObIp0rbuI1i1lYxzW1OVL5MGmIfxp0KIFXmWxGGiFiaeZnsCS5FLNFFHG+03yoRKtBitrcPA6l9g5jrJIGZXfEoj6QLnDrDzEiYSWCq1MqBTjd7deJhwA6RNruMABsEoARhl7qV5Y6foexSpiv892E4hRMl7I9u2NrJ3NFaSlcJ0iaqa3xTkBQG6CxBUV/y6ny9gEP4BS13uoW0wERtWl3kkhH7NlmY8PhkWSENBq9R4EDdoj/QgR97QYqnXHKM/EosnjP4DPZEm2ZASjlCRJKS9R0K/W7M8rYAbAqVG6YAvM0orrPPvX2aglxYzSupyn6bpC4dM3ucBmMAO6rMD/3FI6sIC26RXpoClwIbtHQG02wmNsiW+B5Mv4mAzL+cqR5LaEs7039Uxn5KexD6u9Q/gezCyqqcgj9RRjZC0GABhKmPkXIaYizDk2911vhPHxdoDqMivhBcjUc8Fkblu0AezAMNs4J7GOR5WHqZs7aA2sqgyPM0ZmqVSgCOIcZ/OayzrsFd24mhtJO7aRJh9la+2EFpG8fJJfAZT6e2DGTBHGFOe9jm2VsiESDPJhrI6MjRMDTEC+2sdGq6VLQR7+xH67E+hdQyysCLYOMIpPErWdjiXQ+d/dAvh6Ut4VBW4cIJkOvqzr79LGzSvXwoHZpNCaZ4tKi9CJdm3aZ7ash2JYSrHkK/YRKFXUaX12rbJLSRdQe+zOEs/6kgHT8xfyNnVx4V3fhIMA0DiV10x9moVWK+OoSwUnurZeBCmWBZD55FQB2wMazQ/za7OspJ0HQuEmy4DeWbjuE42THvqjaXB0tSJnCVXXWnL36TEAa4rIyRDAjsnQ/YbYUy5cPtCtOrUSQ/bwzKox3PPOe5Hr8dKnMv8H0vf1FZoOlGubmiIJtyHpAiymfeQn9iEN/lxESNhrnQRrAQs25Vc/LID55l0Y/a0+zpG4pc4M5m024FbqFFbhtJanzdtqeh5mXsQvYUSFihDeOOsD4fWOVCu1OKrAXGeC9jbNrJ/PI+fsALpROPzdNxoGVwLHLdZrpw11i8I5bJUEsxddjOF6oGyf6em4cDCXKscaDF06YN7AgsbhJDujxC4LE0kDUjrIbofp4ePM4633zcfbQLACCnRhpBS7Rg71MzUWKPh4UTFeGCNV1JqjX+BGL/ro+oBJnbAi2i2l3XHH+MMdzYYhdFYurPk6Ji2Vs6IxiQ1+YxgWgu9Bk/He08qcAyPgLGRzTZALckUcZMbWuADQIBawy8bv5XJoOF5fCVJYsldDHZquD3Bhz00J3li/ITQGyd6ynSiw3QMW3Sq91bbkIZJeRSBoGMEri1tmxEdYBHL8lNXct7FOx9mNDqOzEE7hdUGHmCan0a6at2wmBdDu90ty/tSE1YJUjXyba3PEUu/Mu5bd24mYLfG+G8WBVFLSTaBdm/oFblJYGkkfvsyvOCiMA7dDU73NUvT5EZzO6G+TnMYwMA/Vx0Tx9CE1PCmfJ2vczQKIkAy+XeZNVkdGH3fg14IKJ6mMjP0MFvanmY0dfl+I1kYQ9VOaAMkaFY7PWwGkyVs8ANpqJbxP8tYxUfsXtcHc+6/y7FN8jBCwm0KioYCKFZhVd6Vif0mBcWMrpDgtzlv/ac273rojMOWidn/NqYVVjv2GKVt2RyAjtWnH3ZZgVB2ftFQ8WYZ+HocNxmLd8xzgwN/a6Yglj43ONjTFJGVqZJD+LMi6w7GP8layk8QGK2967JhGzjdh3UJRZKucU9oQhaluV3XOD3QjT7uf0UgzTfRMPDvuznoFpVo3N9tF4mD+gnCrDeBAMo1vCAUU7h3caqY559ukvYTkiYisgMTb1aK5uzGEH0mCPnYvTIPt2hNeVVIQdLgNE1yarPwlz8y/G409ZY8cn3/DuOCUNy20aGRyj+b7tbD724iiT/krDRhbidjmEQNbN4Dh22F/nVNm1gDvle2nYrZ25s5MCOsSec8Kfwih6e89+O6O/Xz9acUH0IGMKF8AO8yxSH2MYY4ggRYlhapDc7xXS1al0V/asGOEXvn1N0ejGre5J62anxC2i+Xg6O0vAnowNL3WKvohhoPDYCLZhL9QRXmBaCtX6OcTfd5C7wHkY9lP0vi7gPAnShnw1jcNq9OYo+p3X5LV5uz7M259NinZ/1t0D/9pspg4jQdodSaQpUE0R8rXDuqkuIDeV+D37OzcEpZ8bcCwIam6KRouEeKl5GgIFnUBoBSplNvC5cbppAhFnYw1jQ6t49GG2HSapgj7r19wa6yG7l0bL7zDHEEkYizRvpm5Rllsk9ySF2KHNz3pf4miKOO/aGJW4LGwaTsQnwGhHqJ/kgqscUUmcJvWAyWC6kDLsuv8Tp2fmH0kcHR9kI7tzrCc2rafi051yNpSEmObn955DkX1vdjoH0P/rgTj3rF9rNdwtAkTgu8x0znyQvuuk0A7jVvuEHdkV6p71a0bbKYLgEojolRiUsa8lWIexORZ0MoXKePCnmSD61JI93tEgmwjUvMRUfOnyNvWgdxtcS8y73PCjArP0HX3ITiztDrBJU8Oxo7Ye4oU4za+vDm392wLAHKHczmvG6SUZsQ8yckOY7LTH7uZzOK+905/ya58VtfHATsMa6mqCYiO/RtXOOy3XKmOojDZol8Xc0aU4+i/rmfRz8vDlNBwNXYPQX71TzR+GEMg5eMqciydhFdybWpIZW5kHqWu9clNMnVS8YzOMXz4X37Uiu/S3OzvOBzdYp7MkhdD6CXuyw3ocUPxnXCuu0FRlArFnQZFLkdKVsXTU2ni2xMML5E6XimMkKPP7TgMyv5xLBSCoAp9PkW9WAgtrEQFpCWoskV3InBPW0owZxvzbHc+om55KlnwimsqNsLVziP/6w3v3gduB3ktoNJxWZGWrdffUbqS7Alz1QON01p9jqZ2+HBbYNR6M1jqAUublyK2AcJmKvyU0/5Vg8fMCjk26xqVJ1Z/XQ/HYuvlr47bmfk+dgDHlQkhQ7Oa4Bt5jb4uj5fjjLgCHeXCZqrEBJBwgXMYhnRu/d2zeYwOwuJUCZ/kPOfXQHkAc6TCuw2Sb8wEgGpuMAytWdBlhh2lkScBPdYBs/PWvZ85XtcWmIWpxCtacgiZ1M6oH4MZNRRwPgFSJh8kwQVI+iJ5OU3AU5o31rF8jyEPsXWw+cN3xSjaNyPHgIHsqiHZAR5ijzrP+rg6pzCLCHfa3Yr+Ha2dM7jz0s2HXWTlabV7Q3Auycr44koU6wV97sbrsB+sg8RIC0rExH3wSzbuTpqeCcIbxsecGHZgPgdlZv67QLUl1fDXJgbuaHsWgDENUjV4baRZQjdDC8KdK/wOO/wwodmPkFZtRJFhx56LqCi9dMTECEQMIV3e1VrXRS6Uq7B85WP5UY+z4YGFH8RupaSd9TQEYtgnHi4ajQG19bbz4EpRcDcPiymjvnZ+LuhHUOYN/yyzcTS58coOK2LcIDsNlMh6EKjmR/8xtc3REf6ei3nm7sckWO/tAjSQG2SduBUSKh3kFb/HeqaFXH6dAdtUwtCxqtJmGsePzAI6fiGkDNbnJbU7A168S7CnbUQqPeIWvGdmlrFMUwa0z7zJsrLUh5Dsx0b8HIO8wUGhUOAkodjMQ1DzbZQzTuI05wDliL3Pk7NHf66RyUkFR/oYbfJdGUzKzdJfpntpxnZToKGGgozbG/jvdR0kCNUt8H9rn9qcDHL8ouYxZ79g3sgx6tswHqRtty15cTEFdJiWGWhLVrLuaTgo3C8VxFh2W4/fNw8vQ+qibzHhA8ap2ShXs9OTjPB3X7eg+zvp1QY1ucu4QORWDPHCdy6d7QQzBgqizrDbjFHbC/cpgA9OQFTh5Hijo62uNVBbwsfuQKiOjQwlsXMvTrkBSNQDuMCQdXRwPb4K5Wd0dTQtvPLBknvWcqi4SFb2buuveoJyPkSLeH7lH4p05IE8AS24UXJ31XFNXhqbGOfvKOKNVjcSOe6M2gJOKLX/akRKGDqOM5u9fpbvJX0wU/FXA8SQi/PWHMDc3oboplsj6j4diHofCexpjnQYdV8TPXkbt/dj4vE5yY/xWrVEYLZD1IMTuvbHqO63IRV7TO3vOublN4aaps09/+XMjRSlYbiR6hgi5UiFhYbrvcqluT/O1kaaN9XdoFMsEKwW+ng81Vhx/IHuj/vv7IVwPylalbnGo4E2Bk2n4w5lSuYh9qjaU9063SZENfZHPeRigxYn/dQ6Ts35txsGO6NJhu1wPf21eJAqAigJMiHvzSoOFPPvw72iNSlStp8EC7zCwabwmSpR8MvFrGWFysclADuA4c+svcsNBowrjaOHeVyxvq3h/1HMZCvudvhalimZAph4KV9NIThzNxh3EA77ePIeZp7HzYDrU9J+jqtXILx/srzQ7JWKpqd8R4dUDjUg+qEJ3Z+4HlPy5M73MpNpJmryHsMU+CYYsc4TnZl+4bcXKKpwNEAmDoXG6xZI0n389DccLWkIhKhW+eG53HJEPv8ZO7e/WD7+Of4YQ9jztfygR+oI2c5mppUEqkw/Y+P03Rsbcdf9nILk2Q4PcYDG2h6eR4ZIP2lxr+W8eEPxhMmPUKGtHT7YT5rbTbbKj4ykjnkCxLbU8Q9IYI7EQsTBH/mkw6Mp++yVzOJCdqDYsU/Eg0z4fbLQEM0AnEIs1Y6rNW004Um3oV8oUa7kbc5wxyl9hAJ2sgCGo0wA3qQ7szE1FvivI3k0jdYSxO8zFASa/fp+yPipnT9TGfkkzE2annPLJOO8Cl7IkzLPz2q54f1DdDrCDr49PaYs1RVvv7UzZFYw+tdY5QOJ6+X5O045bxD6bAOCUmXcwzIplpwk2wSFzDvE/Q1M/cWtUA2CTiM3mf/8bmwekKs16b5kUet2dcraPlceBLilpXr52czt2igHDHLMPAkiu+P+DHbveLFesOYy8Jzcr5GkmFR2rfHaXSvxCkVqat0GHKdllOxD1XUKoowJgwoildjfRE0q8Nmbl54D/czT1zmFfQjzmpJWmYEFShN3VptgtNnp96ghFPwUoTmJVVZbSYWTJpBjTh+GecePDhwAnu89Ql8lh41ClYSrz/P9r0QbjA7Ziuje7nQrvNG6AbsDVE1YG3QSH0fMSmxYu9j0qYmvbieL9LF08X6GjAs1Ya0MoWZtBRmXkhKjgpveE+jmJlPWLwPhZz/dqCedFkewMBCyeCP7d5NowAriUYcABIWnoNNgYvER66I4QOzfkB7/dqTI++MH7O50x+cDyF8Bu+lSIhBTJ3e1hmnSig2Sn2QRbp7ztw+39XUW+shuWCd5rw3r+NOdjp+n2I3Q1ndU/oB3GK01HkSq6DLNQsMzk0jBF+KwYc8fhVyBvSiVau/qa7jX7R4Wif7uefidkSG3O2mAX1AtE/UByM5jF6SUpk35zdCYVfmhNGpT4sRj+fZZDFVvtZNjspC3utHA6B9d8IAjfGbdWnPj9+ACsNGJqJ3jojQ3W7qmIcscps+bEDALoa6PuPjY6XfIX7HtXV/U/sPOV6+ndBxtCZvFO+pTNqtnnM4mrRtkZy3jBpjkjdb/HKqHRHdnsWnnPerbmO9iNMizODlAYD8+G3KCPd8LMdsOmTsHg32fk3BTnJE4451yqjcyK2mRWGDuwExT2pKyxmkiG2gSAu0F/X1rDkb/w36vxQZqb30Wiw0TJSQ7L3R90bTYs/goK+wCLj5XNkeZBFaA1VomDw7zJqcPWzRooI3kyjCbQOnqNDyH4D2LrVwmdabTR5js+L9WLggSiRQTLLErc6ZYpYUzIB8xSbaS0/iuS4k+Efn1k0V/FM/o0N4t3yvhBplFehWZ8OwCgxIMlF+Sb5my9NlPzfoVl86xfHxm9o4BXxYI7fUC7le+1IW4uU9Bam7fEsz4O01HmGbTLyrkAowwgXxuizJ2umTRARj5gS572tqQRpPflos3Rw7HegazrwZyx3snCVJMop7421WcyTWDkvkjSdOR0m7ce2jbP+rWHdwmnlTtmqF/o+CjyWk6QNVOANSnDlrtzHtSDxMazft8Z/3puTPGw3I1LqOZ9TwJMUoxqUqT8hhFXXpsJ0gwUvedS9wSIfHmGIzesVy7QYBHqSjzK5nbsfT4JakpCf09wy1uR6AysFZmbt814EC51wMfvzePIDYU5Ej47o4chqutVwikD1k7T8Y7YM0W8/2Hg/vy57bhS3HO4SDWDKzAtI/doCj1Jbl5mE5y9Jb7OMNyEjni0Nu3vf+UCOT7AmEQdrrtiSSWGROFdbK6WYvbsjGhKzAjDRLkl/Nmqjps9jGrjhXdW/HbhaG26Qlx2bHe0lqSzoQxHmGpqZv0/6POfhjA7z/79rWO/Eq2pamw2BUgo8kBNIyTOOd8m+DzcM9tlt9Gl8Vc/9HdCwf7x/fmKbbHuwbODooN0nbAfwiQjjHxYslW/MM6ZbfK5AI/aYFLcpNUiL6ZziP+ZUKWd/pB6YBV0b387M/Kd+bHaa087UfKdmpiz9kfjzq07N90aAQKwYtOtp5wqJVx68TDZsx5ajeeGwaCMi7E0GnxlW+yTW5ZzCE3R9urGI3cz6kkU1cjFMsTMrjbm1U56X0fllXFrZj55ZbE868+MGOcmvTqFaI6VaCW5Zb5n9sveV4lqADddNR70KJ31PqeKqzco8+IyTW3D616fsRebMAljxhrCh3DRlMkyv/dCinRPTtJw+7qqqs9dT//QK1/v0ArkwxFFGLZaZzbn2nHTLLerDVYoASB6/Xpvcvso8dDJ08D5YYBImvH7aeqWckP53u212gwPy81wvPeEGp19Gn+sxI3lcLCxmGLg5ktI2G5ZYBoODZWdVOG5XuoX5CgxRoiBpHwQ1lZ/Qzj62wBHg5ZKzH1r4xbznmK32EzYLIHOnwKsMGbfK1OBvs5pimtLsBhIsOWIEM/6dRT1r6qyD3ETVdS4Y5v7FYLNBKFHrg7jiRPgrPft1Sl+jivjPITOYhoC6Ni4ta+fxyTupRIMdpHSwqf1GLE5/kjS51Ibr8l65/jnYwKOnzOhZTa0OzpR7aqO4NMJ3XLoO3cunA9Efa5jZwoRUm0c/GX+vcsanfV3cjqQwHKKbBfnIO/m6DfolMiNzx2JxKcZ9x9CCPgr7YVneedkNR1NylGYjTtvNj/TYRT57bSuxoO031zcXKglfP6CuH5k5X0qJs/4IOF4v3WkAmZCTl22+/bO5qkHNGuRQC+lnmdU3m4TrRPxvs4xJ3Cy7IygpkHXHbDx66nppw/IXXdRPqgPD6Hkd9lKpeKvZQ/ODeoYfS9PfsyvH+/lL2DvENMxm31QxJmUGyLWKS6qtYCh11/fBNzEwkLvOi2Vw7I2YxZ2+2jyU7tUANhgD+0U+gY3Sjk2Rx9BAolQLoaTGIeoKsdXXkamfonZ5G28350R07kt/nn7+HtGLSVspDusmGoNrkXYGsacPA2LZG2MdqKh8I8t9veC451RdCfInMQ1yJg75+2cPcgY8FfwcJO9l+YzJIyRpjJBxINI8xAutH88s3+3cPS3jlQaxKTibndCXhS1tDvDLcN+m6TYbYIQJbYZJ9BiuMJalYUwFwCCbsKukOoc3H+3Xwjd6hDwng1on+Q2qTQ7temCYhcNZ9adD/Zdni6gP9oUu5P9ks2+mS8P93iQ54HiDdzxskoWfeKMUhkiT8am72nxTcM9U+CZ/TlHKi9fSG4W2qTBgOzc5CfYpPVQnDejH+NMkVlRIp3OTVgtYitDL+gQLA7z0J/D+/eBjtqI656mXZqBBQY4ZzwbQYZ5+5yGs6YefNw6BYR/dKySZjS4+7OcZrt2p/dwLNLds0GlNSvmpt6RFfJk3J4ioHJujP/jy2g4gHD0aa28S/symkwlFqoAMWdUMzfy+JUIy8ncUDkMiKbLDY1LGWVeZ/1ae+E0hWAlxn9uDLQTj+ze4tj4w6G844XGRjT53GgvPev3iZeniM5nzqcpzpwJLnFlZBA92dMpBNMFsj9YrABza+ZD4b7DOucvCND7nDkcYjbksBRuBn1teK6jUVXXBqWnbnW5abuNxQkQYPSibqZOAVIZwTvuLPEAjt/jQMmNG04R2jqJ7XS+g+5FY5IyRWw7D4MQn+88ezI+Ykx/kZ9hblwmGfiehnWXie0RCAgjfZSBn5227hSvLbdd+YkL8o+yH+ODHbhOwJHTrlcGeGBdK6oVNok/e20vRArsKWxljgpbzdrZbWSG7lQpg94/N8hfZzXcoYRjo8HSuQGWuIUqMWqZSbfxTstgbFofT9ronxOMMuC7o0tQjEmJfeqK31OImjsxdBjgJx8w8urinAZzFCZoq24a8alFo4aAVFGfTnLbjtbBDWtRlsEhLIiK0kNgYyfIJkjGwgSb9gaCrdhMjMxjjf3tLbFl5GbsHGAqH8FlLorQ3WiPO62hBbRVtfGAUEFh8+zVP+KoUg/6Muz8uXGJYvoRB9S4Iz52eds5x51CzzRC/FSiaT4Yx34dhsNATiXGE/kODYFrESojdpx5x3fHDrXZGlqi4pt9nxLQ6agILkX88KGvf3+bcoUXCMeyWZDd9DYU9rGR+FiG3sJheByL464Q9LAbvy+Hw21FRayYU9CphMxpuPhYYnQaF1xUariOiKYQbSrA/NTBksY5Qp+dn96lsnHQzk1UmkYpmgInk8QquzYw5e+2KS3jZjDJDa/I+OYO3UNRRux6ivTVs34d0HDYvwIUMDvogsybSyTXqlyE3BznTWN8w1wA3QMgDY3SWfFuTQYDHSk0YCmiw98jWGadVGkIRp2cqAKM5A5gYLq5MHRKKdKz1fd8vrNc7uMCDpI2qrQbCDFP0rnghhU5ORY7gKFE1PhuEA1KxpuEMi6xoadA7GXeJo5w9O+kNyrLqLrJFXkQTxCLXkBouoJZldWxU2v+nsCz94amneXtv0kAhgOGC3SdpDHmKxPIsNCxFPoL5QLsLraTmBCeJrWWcNA8zfnIL2mL7SyyDwVDZRY1JWhV3UHN1TyAp1EAp6hlpaTuDvAyyuemOeevTfChaqTPgf7r7YXq9lgmKHEE1bXxmpiAhciGSn5PLw/7essQ400jEfWsX8PElbiYoT0ziZNjbtjB4xeIk112DGmWXN2d0oS4Boky6zySaEX+6jh8/Cmg8V+mI80kQjf0xI0uZqjbYRmcJLoyKGFWNY8CbXZvil0t/RSe+a5IiTE++RFDZT454Egh+g2R9qlyVxxGrssamIZbyWHtpngYMZt4GdkeRTJj5mk6/i17lZ3HSc4vlBUzjTj7MsMdi1xOXdPBFNbxFO7CEKF26vmXsaf1cOy69Te1TeMTUMpljCzqHSIxJRZSOpF1g3czZ5WbkCJzoAyrYvdvJhk7KYHgFD0DsZGPctbzwDsFKFHZ2dxgORhYYRcB9nqc4vcsw+O9SvqONZpnn/4RMIJs892+7ADnFJ0rZYSJKWDjip9ZA2015W4z9jJr1Pdxbur9HCfO12Y4FqZjJ+o2RZ+IixTTcIIoUeU0Cq2qaQtkDAsrZ5uEwptg099gzq7K35xMhh0G6az3Z9DEhtYnRMKn20RbZiPxDI9hm0Y0dDW5NCqxd+fAPvqiP1NLn4Y+Qzn8prDMTjEed9iKElHq6rkxTAYxNlw4YTjRnmSWhGCrazMJ/FMzHLkxv00jvngnPtkBOuiFE0ay4jQ82hW+Y6REaVYajh9Fke9WSDulcmftUdTMSVJCQIZ+RpOAWuYeKeBgCRI9jRqe5zsEpEqTpF7b8wR//bbMDWWBLSI47ZiAu4mzRwJVxQB0VlUn2Xrn+dSFPLLvR8a+U80RirpOrHoQVfElRyr5QH0eGxvGQZVphF2lkQ2gLFmuJiObn00HGl6Fpinm8tm8KG4TjKmNfUKVfo36n0XNd3/GrKbOOMUd0yHbLdNooPEMS4VcHzqs9K0DO/nAwXPWc8Eoczo5MQFTJDJP07GiLnW5CaB2x4xlulpykx2eZp8Va1ZmCd5/lN3444Dj5YtzIrN3buDOplKKdTVvvoNnGpSRdeDEsCOEjMYlkzxslM24DNV//IKRy1lezHIIAV2JZuLdERhiA6a43U0D1Nxmtgejy8Ns8XQDxE4uRzzO4HC1Amgc4jDaQUCpI/5NojVzYwpywxmGAHmawKY2C/F2QyWpVutPg42PFPzlRj7vCF7KsCAqQdwOSNgBL+yG8PNrvkWPRRlWtGn0W7AbaZJSuvnAtnWWb/92dDZTREZPYx9O4BpxYu9L3ETRHL6MsWWJNF+Uj3Pq6f9cj0oJIOmOwW6yZycRITP79q5erTbCyKJ5JjmjvDRjGdIY+e8mZq+/zu86UlEFS07gVBoHTZppdml+/Nx8ACuKLsQYpwMUt6CuQwhT782bSBjBZmft7ffcCMALEHiXpmMEvZ9JguZ2rNlT5LkUEUQHEU478elldCIdkfPzhNGdnAlW8HcThlbp1cIAoSwXxEnQnYRNjOb8dKP4S6SeqhTXNBmOMoWn9aWDvx6o8+MXZz2osCPXyZEbISxlHqpOSqN7k0B/dy8vEtaz4WQ9vMeudZYfwBXk+69K1EJoiJQrC+kvQghQb/I+Qti2Wc9PmN8zlhI8z9Z7PE5xnFNlgtdpAlzFmu3qOWaT2MxGQyHYhp9napri5zKYa0cQ+lQM/S1HKrkhSGQi0BQz3jLmfnOjNTUN9B2xb+cLkYUx3xGqNBewMZfirglcDTO0W+Akj/7apk1nrFAGuERhP2x8UqZmhz2E0uxPCRLyxAAFS+Odhog8j6PqXUwc0yekYOLU5Qhp1Vj/TpAo/t3iTGUfLzH6cDVTqrcqN0asT6YH+WqJ/bKAo6rQzMhNMXR1G0+q6gvcspQotEjNtnOTZLXy6sU0yY1xCvfB7ts9KeI7y48gZpZrxxWi6NyV2bobp8vcAD9hAPoytRpTuGWm+JzcKvBdhvKsf3+/U4SzdZcjR8ej9sFs9q5qnHW0PQrEx/K6WbUb04g1n+ZlY6cxNo18qp2Mkq/LcACniiOMjAdFbLuulQJ0WxkHWZkPYwYuaqkOLzOQqQwK725umLch3KoN8HFYDp+9ys067BB7JY04fGc8o9gKBk5rQ9uhhKlTRKAHuT0XiWqvh2D67Fv/Nt/pdBBj4fxclY5oms6uIg7DEMJLVgpaZhQDctqkeDunZX2aHz8FAfBb19sHUDyPRoS5/p0LINIUzyQphormwE0DZU6QdZEgJndGxCUaXl/ZlmGwNT/fDoV8MYdAgveTy8/i9d+Oo+N498E9Dc0P02ykCHabILvCCc0KUZHNmJsSws3u34xl/yHdUy5ZNejAT6EVO2uvrXSae5kFEU7xZ/HAGprCFTON2HDVkxUkJiENHZXTBZTCCNExTKz/Kj9afMEfjTZvolQVDTrFiCEeFLmpm02aDowCIVsqCW8aGf5hoONpvLiYshvR8o4tsoSi+9wc358qqNiDMiLvp0FHo5unG1bnfm6OJbY20k07AOLO7sdh5GJnnML6k3aLBFlu0NxgpVg/1DSE96rx1gUpZRgFJknRLiNmnaUNZ/hdR39dNPpHGY6qSlFTn8I65CLxfHDwp0mBF9F2jIbVeD0Up8EKsBfyBWbz3Y1P9VZUM0aay/uZy81T+cRfv95xzmxr5JThiW8RqCsCft0CN8cZptxJuVmoNhpWYwU5Fxh11rI3132qLPa17PeT0bGf+1BmmNs0nRslitWY5d8NgnMA+wR6lS4qPcUzokjTdhllhbv5T0gsOjf7Wb4G4HiAqLrALzbeSKOZdRiUUz1IO02wUV+BQjQHZneYVvPwd5wLs3GnjAUw/AQD9wKCulvnAIFfTqZJnYMcanhyoxVyxp5tu7ut3WR0w5wmbg5NNqI6BjpGA9S7KPX7Zf8Pk8WcC2Ae5Mw4+/OZ2FEBgXVv3Rv267npjmJOvTTj0tXr1YltCMMkUGQ8xUaZJcAfes0imcBf2/dvH2RzpzgI1DyWPfi6hr9LjHPUHO4SXSlu6do02ZW5HOyjmScOA4iMl7fN5u+mUDlno/vo2IxzkHtpjcoCuiOmm0QsfBPRsmMvncRS6gDx9fKw3r4S3MSyASTIEjzIQex2KJ2lb9NI/HuL8Dc28nOTRlEhYZB6+luIo+eDuAKmwSqzlXwnJyoJuHDa0z+MM2t8gtn2jl1I2U9ThP8U0ZGk2fSq3B31cB7vUJjM8tplGEzx9kXoezR2GqfQzWLsSgQOlZHV4VDDCFzcRrqjY2Gd5M9VZkyBmXkQCnqK143ToOu0ex5g7I2RA8QJoHPiJv1UXTdUgDNJuY1U7gXr/3GYDvRcYPkkCbQiSiwaRgZIB+whsP5bORxv8TFbM1fKdjxILEW3xmF4+Au8kMZyq5+Ly0ZpPzp2ZC6jFwViAij5uwfR3Sj/fzTzbkZRZsOCMDvYyTnQ9KzqcGC2v0kSPUvcOks4VcJU20fjIqsGTK0up9nomsby9wH0SCqAqcDsWh34h+XghYJFgB9Kgr1B7ssNwgjXluBbOK/CDGBcww3d/iKnCwa1cTOAg4IrJ2l5dUY/WwAyM+e3G6lkZpk+4CKWH9YSm6bewqm5V+U6BWbHbDyy/pt60VV0NttVILpS3ZfRAsrmpj9n5tfyOUXjBggh8Mqj42j3R25QqiX8+og6nsLq6uYUqBtigkyC2WimVrCfjeCzYxyuxqY9iBW9E5JGY7XPh8LX+GZR5syBp9iyaNjVu3n72wTDk0SCM1auBHhhglQlnnZDK+cvuoQVSIgOIwX6Q6y3D8Zs5MaDy4mWzQdimSL6DifStoBupBNbdQyKSwWisc0EAtGxbNbXQ/xa5uhzOexX7cgk8/cRvYDvHOL+SBDZlSeZG1cj1FP0NpvVszFFAro4G7vevYCAETh3ZggGY913q+tlBSZJ4t6zAS/XAcb/uLGniMAvYXcuso/VyM7VWCj2I4RdvHN13cv/Q4zGVTdKGhqNIueGw4gmefsPAzrePtBGd2h6pHhPEBimZl1h5ICsYs1smIXXB3SKOGCnRRYJNNEBzQ7tWBIpX28c1/JQyJc94dyAnZvidwcdOz97lgqKDmr0QNixRDO9Q4lDrhN5Jgi6G2CPDqCnSEHrd8AkSfR5LeB7LgLq785ylCmez0bvgNqskTB0GpXqswFALlBHItMgmUPKnVWmgwud/2lkbhSQFZTx/PzwPUHjEwUhseK2p2JT1XeSRpy4E7OcxBoZm3XgcwEPqtWzozvZbP8WXQZI76Eaa7/rAX6LvcSshZ3QDgV5TSHkLNFpMY2mT/T+EX1+i5TGaTi7pgioK1BA6IKkXSbqO3WnIEfKFDohNCpRYtEi7IcrrEdaJuXuusH+mc057jR87xas1YP0bMWGfLj1VxmOn0pZoOVY8yuQxiJJ4mASjcF6887mpnMF1nAgTcYlEt/SGJV07AqilWdTk5zLC+3H8ufXC8Mxl88b5Xc4tqsgt9YR37s3xS3xC7MIsIR2Yxrzb+WOYZqOXMBUgpvZetO7QEZGxzbMwA6fAtkfw2At2A3yu+7Vm4RXORehMIK5JhCE3g0bUuQiNI3RzARA1EmRDuM1sOOcDGO0GQabrNpwaaro3+hO+cgulQAv/tx4e6dRzxGOvr4I38gDZHWdJBiv3MvbzZfD924YkAGSGbvGwkFidlcAUqJcyWn7ZJ9nAlfR/U2DlqYxWnFGHyo2eRo2WMdSulLRzkGJelNGIwDNxqkSSxjYvYwuYxGQqmRUFLB0ATCcZ5Tyj7PAcVswm+q9OFUmcZ1M0Sc0iXW/0ykh1s1pCA8hRlVAnrEdTuS5SnlVHSpsnFJNynecHI6wwpJSzLvcPoUy2ljdyvASI4U0Wi+nUDVP8iJ8Wu3czVlv8SKfhpK7e5Hd38wqO4nAsgQ4QFkWiJqexv+D7InbqJMv0WmBGmXRyK6MyOoyxkJM2zHBflQttfXNgbEq+GMi0GlaXKfIe0FjtJsIPqcJElDG0SQ5OLvjeFVbMc0cJ8VqqCC7eq0WOQxHT/cUaVlFUeZMuTuAtTPBn4dA+8qxgTICZmM5LZGBgfpU1s+hSxXtDuarEc9lY1UswrIksHomETp9N1HeJAp1R6uAMjcm0HQEqepWFsJJYq3LTC0s8ZqaoHRqLPuriIB0zemYyyhlEkdZgXOhYz1vkkb8lXUbaeRPMA1QZ3sNMg6ppsl4CgZFpaFO8/LojjrKbLB1LtJpRDHUw1FtqHjzj8BwvH1wRX+YpVDK1VKildOpqQ/RsZKgVj6BtiMBK5AgUrq7MXeV9GMBLAnq5xPU2f98Uf1YHEDrzH40nS9dB0x+w1I3ZxyheiFCsAOrKHMaYkrU2OnMl7s9Ogntu+6TNZMDAYxa+lPmMhJMwmR0uqGukyhFUN13AcedPV+NXYoAhADsWQjmrghb7ebGpMEQpDFeUXbaMq24SsvxxOCgRigfPnTx7YO/GEZzyLEuhhTNsykK1xLcinJDN4J0IvNFpBlE/IZeWAkYjwFe+K+Mxf0CGDoKey17uxqx6WhCwuJlPt6VcwUQ2Y5vlCo6G41PEUX8NN/mBuK6ElZAFi9ezefp2nq74C+ULprkcjEabccri3E3/w7po2YDWpJkcpTBen7lCvoiIzi3++QmozUner4Eu4FeIzcZwU1RMucwJ0gLleC1XYaFN83UUyfLgwKVj8BufETAkYYHvKNwE0SRJ9F/IHoqQEjXAD/k0VTHKyodJY8WGJeg6vgBXgy5HACvh+6PFyV/NDkc879v87b8+d2ELXWhX0nC0r4D4LjBQRTCcYIcKiEO2Als2HMjW2MCHUOJQCJ120JV9KNxRuQyZolmdFpgLNqlkU5Qb7+yHiluwPnFhaLrw7JjKhRgZZb6TisWQJM0jbCwMNxYt/E6c7qDEJuRpg1WMYaqm8oBFF2E/4e1xn4YwPFfBFZVNUxnSm4iPeVWQQmlIRJP53KbYgxFEQDTofxsRh+xBI6tdfMrq7Fuyvu/gOJ6ARcXeHFnw5pEMwfvAEg24WSda+crWguR/bKM1lMWG32DW6N7YIe4PSpBdIKo9lgAeDWJs69g4l4A77XsiQlq66sB9itgvwADiMYo62tzNCmp+UWZONZhFSCr4jZyWTrnym2AkCLx47shd+pzKgPETMMwMIFAmY1P54ZNNkGI3TRqBT7ceOVDHfr/BRtIZBNAdBZgbIKSD1Wr3mhGErJ9b0keVR8TiTVzmUXnMs9mUdIjekHsAB9/NMLcbD72aD6n9eMM8r1H34uvVg+OZtPM09/RxQ41fJND9iYFbxPcLMv4XIuE3r0nQVhVBqSYY6M92LnxshE2p3hN1xcEHZPUqJdoAO5cbtGUsL3uxx+NC+7Hf//rLLRsdMOyPKZRaFjL5WCXCdlNiVYRA4ppD1OkjSYF+VHGKR9dNIo0GExwOcxelO5wu4iGw70hzKWhtYBATrk+quk1uZf3MwnbkI14dDTz/+vlz+8XwLQGiRVoykVFXGmwOl9ttOKUswXRQdwkjnkCGx0SlQbJ5uhuiSlyA5hFvcSo826Yr2hajHPpXemAxgAheiuwGOC1UUDYPZpMnVXg+lVcK9OI1XacGSql+BVslGG3vwVYYGFht4gIQJlDLFMjiAA7HnS8MCvsJM2xSnDqClUP4CD22Nosfgsj6dCJTUc6kjSdMWkUuaHgsgko5bmMSQJoN5jAaTRdKj9eAEcuL+LRCElftQk/NR5X03KboCfjK/es/CB0tLo5OXbAtfY7NscoThJpmnbaBFR3mo6yWADraMYxrHL+9eD+uQ+TzNonAR/IgZNN8ulXKXebopId/f8HGVX8WM6X+wVsIHbjJvt0Et3TLWrpa7MLSlVXhCnUVBeKMJyTjubDyZeKo+H4PWmku+2v1Vg0B7HIoXHOehgxBTJ6yCKxJ1L2j4UOXAWkN0h4HETsdTdjkLspqZtAn5ELQxJEs/AVnQBlhE+xG9NNxhuT9KjcokviNrtGWEqj0y7rHJijcZJNAtDRqHA2gtxo9l1nvw3AthUQZAcAHZ9de3SHX7OuwrtmM964lwvND+KmUlqkSertp9HWWpuOE/aaDSHuDuHcCpKbwQrfdgSp/9jnHyXK/MMDjoXlSCJmSuFNTjFDRrNj1OsyDJCzxiinSENFtsKLgKUCIqHZhH4FOKjvRlfRUeCIFh+LCHWAkRGzGaMq8a94c2RWP3R4s/wNxIjcIBjMqRKfxh5FYVHZsBSd2PoimSS1jFNGw8SNRaTdfezXJtPRjHI6F8wgWhFndPvZrNohLNfI5tqNQH4s++5uxh1MbFpGeaXKmGHFcwr4F2imnYY1XDkQnTGHShJ1ykT/pQH5CTY+kn7jMzEcSCBTQCzqts/mQvMiRiJJyuhoDiJkdUXjEGSPRd0Q2VTTs6joBGzHvfS5JBDLMq3JDfIXuptsgSyGz5jsqG5HtXx/dnoZpjGvDpF7UGYYGDssp0EJM/HbmvR7g4d7gQyOa3GnJBnV1X/Ps9EwG6uTajYgeDa5Hwn0I/kJ92qZWRuIMWBM272wGR3AqGbM4lQr3ETDVEa1Qwg9R5mFbQHyarrvV25EpHfPs/nOBvT4iGDjowMONDZJkSxa8cwF0Y1JgiQRpmjyc5BrGUVo64jmItkWc7nhvYFMjlzKskK4dUajI4nl85kkM4E1+6KivM9SO18i7yIaIWcQSnmKXhJWDc/cLSVGJ91+vYEWgmmiJnhdohC/bLQb3RgmI+I/L2zHBayCE+g9uj0bC9AYRBA7wUj1M4ENFe6mHClTCES7lNEJXCzr+OUmjJ3SJk0B+pGTbIqRSJAQPEcjwjpUVLT5rm7ESYs9gMPsVgkSulUCZExgh6t3eJaLVFyXkbGBPu8SqXSDsBdzqQ1P0OC6JoWO5v/3AnDmohOJZRxSID59NLHT0czCxyIC/Cy6jdgIznI1Gnfz/1tkHLAyv1toN9QhHQ1LowB9LQ/x2USdR5MZ02mVhsiVWV8jP4DOIgHjNwBA7sYwXRhgfgJHygR9UGqcgSypiMl4/bNYBKe3odXo8mfSBEO3SDOdxCLb/bs7tJV1Gk4SlvHklodWYyN/wn4cwGFQQ9WMD4Ko2N322SQPkyShOOrz7QRoqG9lBBc03Q2LkIAeTpBMihT6q3vlXgSpsSSTrsDlJsAoiXBURch/ZGHeBCE+E6Q1MpBQxmE+m7rvamzYN2EzwmRFdtqRg1QOoMK2apJEu1CwVWO0Mh9dZ89NWnq7XpebBPp1Gg1WuHV9It3GDihGOqJb/PcfkskxwQhGBYj9MBm8aYbqTVNnMcXrIUXR4QThcmUIUsMsEv2wRW1fQcPhPvTzwd9Vo0yfpB+FKdyLbLS5COiSgB0UJc6aamdDSa/sRJfdcTeZHNMAHINEynd0PCrwWh9SH03TUcYBFKLBEh0y9zLXLmAFZBQ3O7BRiVsIMWGA9ttu3twJrweILp9AK9QJmrsE0GrcWZ3uo5b49FjSSFHc+WzCwrozCEX6fwawgfpTgjygJwjquskeW8WlP4igtAPstxjjIO3RJCMXt7oesZozdOFbdxENkhyqtCQz/ByOPLbYZ2OVAVwpaeg9mNA0AFXqtM5OUqQToN2VVdYHqLafYg6dIiAHgQ6UwhpES7JqP4K02HZuoQFid18fAN3t9KOAjmpiy6dIE+xAB4p3vsGvCzAcZVR+70Q5d5ZJ5K6aZEQRzSgmSdpnl8GB0nNXK/e1uMLW19vP0cq1fD9H8zEKACPkJCtwGRgfyC01ifhXxXijfVqL7oLFl6/MRwEHFXqdIMdMCUvsNDJvlONFZWo4yaOsdVZWyZMRDCs+rHixxB7R6K+pq49NIU2YYs8QtD8KILrAwzpEbPRcWI4ks/4LuDyUAyWaw3XtSrkBALkBQzKaqvr/W37/ClB+vLgHCohzJwB+r5bIvym4c1gM1Yvyo9FT3EBsxxoua0lwRM4V1sAZZgYBAh3I6YEqB0aTojuaz2dlPdaeoNfAL1Ty1mXhDFB21VloETOZYtzSaZX+BqsxwbhZMRpFdBFrYNcNQAVyVBVgPUpkbUzimEH6poj9TA6lESlQWsje9xQX3STPBlcHwj63OAzH+8Wj7OHP/t9FbrNxShAQohLmCjAWAay0zMK70tYK3EzyMTudRoIxylyAxli6YtZb7hq+dIGP+/rzusxG3rthov6G7dUtW5rETrj+DGaTzoi0HtWkNN6E3UBOmgnYDYceRtqpEu3P1bAAHQO4NsqOJul2tcGy1swkotEbgKWbvE91ttwLY/e34son0NCUkUPxo3mwI40RAsnM1q3+TRkpvEHYka5VeZpgZIoeFnWJ3E0iRSAoTScLKkE9Go5fZJHdtcemwXQkEI1NMW/rRGadmri7QXVpo9MQW64UcucQ6Q7LLkPjbmboswEfgySUdpTsLYDBAFX13by+m6H+buDB6N4SmRWOxgJVaTsK/B8gAOxuZuxB3CiTgNICc/4U7CBjBtcsDhQ6N4SVOhqNVWfxfGs+3zWVl6WKduzNaBhJ1B5dS4rxnxifIJ1GkgfoTfJcbsOmfTeJoj+A9VUVEjKLbRngxKkMuIn7Ro1GmGOFBZAVeU05vUxBur0qPtn6jKLR3UAwlCQ6G6tbAvajGlARQixa5NAchGJjQGI2VfOOCv9qaL6x3GjQ7TRBhPnqZnnttPjPy94qoG9JIZYK8LX/rsPc8cqXCFvrbmEsp6C7gbliObdFNszoZ3WgFtFOsbFKEvZhiJbnNXdmHfn93Mc/RMrp+O+erIahW8W5A+SAoLFJgovGmp76O4FGkJsyExsHcYr8IK6SH8C98qOxxrLRCkrLvQl7F4IRiY3XQJCxYxEXlwLyU9QBJOkLcqPnUeL0ARzvHau81NfnOzQdKX4fRrx5AlAyQdZFkhyN7gWRzax7dbYgMepsRho3SFrsFPrR6DVysR6OpWF2NhkJnVMhGjvwBBqT7mZZhPl5b+qjqlzfmQWzKu0y6ObuVrnqNSZwrdyLI4PlboRxSAapEUhQjFYC8CfI32BJpGsnywAjoHoRiUYTpT4FqEY9MF3C6CRAKog27Ffs1RvoTByB4xT7sOtOYSmiP8h+vkHQ1g3GNWVavNnYETEPkwCGMIC3EouitNDa0IWxcEkVjR4feYzymcvb3AZYlUKaYmSDHozOqGaCf3eJjZvgIbxaSS8RE94FGN3goTDBXBu5CV5//fZy6Pzf8qK+QDBZJ6S6wEw/GwCGgs46F4ST71LkduAc3ozCvUmk8jQdKpN0qBSwBwZIaAzQCsvYjQkEaqx7KA1n2QBCzdG8fqppmU1jPp4g+OtuWL4O7L4RF0oBdhTpvu7G1u6CjwmANqPoUQ/JFE6QFQz8eGGGZpMcOoF49DaYuTJdVtOI7J9GKdsU4GFuaLUyvMC8MFJvdyPpUZzDpxivfJrmQ8BudDRsNlqBFOCkwMMV3dRdAJLiAd6NchJ8fQHeZjQPaWR97b6+IDP1IMr7JD8H1muTTXdNmOmVzOasGiGZLz9FXsFuP8oNbopd8iJS3HfiUDZnv4X4jR3YAXIGpnifYTTjTsMC2I0z2UUhRchfgrBA9HpjHzuNagLFsiIX2jRC4pzKcfYzUBqIG+iBXkO8fjS187dR4NaxHmg/38KyinpcVi0KYxfDBDNhjFaDnAEhXh9OTHqYwZb/a4c9I5XfN1rpHr4TUKQJRG+xWW8/jQI4lOWRBvPixISv4xXUd9FV1KOocfQxZmOR/QGAyQ9wuA7CoKzjnkuAYcRs5EYPQRr9O8p1gvpRbtE7UeBAvoH75BaKeSauKzD7zuZ9pBjvqayANSvnJiJv1NK8/lxGw4TcTS3AaPZZLOO/ewn7emus4LWMYgo04nYx7QM4bJzk445+Z2dUNsAwjXTbCdpfJ7Fp/+cFaPxotBpTaI06QF0k6Mt1qNzia0B9K8qFEkT46WRwpHEJCsJWPYmDqPhkLdufbaSym8OhXCrstlWiRK5IedUAzaoFqttnc5CiEqrRjC+QwHR90E/QjxFkNv1qSXz770EUgGnpHkAXGDW9PgRG4+iZoKwuAROh2oLdamkW1DPNeXiROu+bCPM6yyHqXrlNZwxiaqY4GNEtLzc6hTr9wmws6GmIqUfzGruAlbDrZrmXvfJj2V/ZAJtsfp1k3Nol/6reJtROHUawVJBsFTQqKaOc7T8NizFB/gvTekwS2T9FoF0JxqJEfTxjkdjrNTZix1VMOcu0CZDMrLQg9Rm1G58WcLyMVlKwCCofYFcnggBI1yEyQdHUXGq2UWX9bGbOAySQdtTwbFiO1/TFBBv7bgK6JrEQr9//qylpS2PWvs7oa7nZJmix7Q6Isdmm6MxlneIzxHK8Mhg/GkthkZjo7oEQpFFzAnvrBEBDNWXOwDbLtSgwSOIsstWump9a9sBYBKWMGVntq0iv0QHtbF5nHdDohKS16KoGYXLCYEjdHIciwV+OULREN8psxiXd6OQH+PPZhIXdonX2FpqOMB/8k1y6VGrobFpiGfhIAGjCcJmESK1mBoc0+lcO4PiFYWBltPF1AGKY4tIkNFkaY5k1SbQrd0PJhmuCaYIbZBlhY0EK39YDKZvirJU5uYAmBgGfG7wwRpOHUE3teIC23wC5HJMc+EWcF5PY3u7m7yaIcWYzcnQoT9C+6dSDd7fNINHWO5HMAcAHsnkX0f50+gtk6+5aZZMwZV3bcL4Auotkwtwkb6OW8SVqar6bHJFJxrtlgpIQ/SdhFPWhUV+BUcmPBSAzwPGjYem6dN3utTKb/qApAAmL7A8ghp3ke1OGkL/AmA11E7Em2DCcLtMcnfzDvXk0HH/OsaL0EczeWiRcJYHwlD3ALjJmSZF6OpcDtxvNBNBrzGYMwjQnc9kDE0Sav1Z9D5Kr8fPj/D9N5sGaCLke7Kq7oxO8oq9FNSx2D0t2MEyRtxEEVExRN3+/HMqTzLYLiOum0G0gcKT6HqYh1J2NbiOA/TsFM3Y3ro4BauTv5e/my9+9gc8FNc+ub3sBcDHA2bBmenTZHUMwGQNcnFKMUcrImlBuqbsRMv8gzqnOGqtGKCUaZ9Fo4zbdKWvLtONWKdGUnALUJBFPO50qrAbAaUSPtRHWiIs4gOMXiUirqi5DJBjAVjkMVXoHMFgmR4GAowAJowVK0waoo48mOvsCNlGUvXEDMWkC4V82tssuDCybQ/sVsFzgFp1kPj9AGmQaAivHLsYOkjKChhSwYPXerHuiyOGsZtG3UM5P0kJZYNyGEg8nYfESsFMJWKlVPDwI0F5B8A3YlatpNr7Bg3/92AOwlNlkdUyQXRPAlRZN062rV5si1Iplutxg3NeBiR8AXPxnYSiQNkPlcyAQFCZL4YpBnb93WYcpGnmdbpQnwZaoLfZoOP6kY6U55MJIGWXAIkn4UAo6dIJE0lr0EdWI57oHf5CQoQFGKdN0CEQTUx7NbL17H7PRl7y6WJAaewJHwAUEs68H/wA9MEk6b9hctER3imMLZUmgtwAdP0CyowIyql57Nu22U3ydXR5MgZEA2mezeYgHqKBfHR3dZeBq6Ol17NIxBT/31n9egPhP0PHW6ITmi/bodS9eYNR3N2PZWtqU1/NkEtHoMB9M09AfuHqiWxSv3QBs/Gf5/yQi0Gm4UZwqgE4EHcJ5o/I7ysjl6UbSqpOo+/kwgagKEIPBYJ8JZHwJhuMnjZSZ86XGPkgj3yAPoxSpomgDsYhaVCa3MhpduFEC4BFgDj1JQiLqT5mgaA2FlF2LW+UVcPxovn//T3OodxqVAcR6qLFzgJu0YjVSaBeiEZuxW1Zt6DJWW+AP8DbrfH2KdFGUwjjJoViE6SgAGDvAyXIpRhM+h2LCq2Hl1n93NYD8ah7cN/mZJxjlvf75W/MQWv98AFEzapJF2TQry1GiGA/R9zdoOy0izPwhGl8R2OjGLj8Ai1JkfMPGh2EIXRUrgkBHCA3HNAGdkyDqnjkspXd9HXxaoPElRiovs6sy/OtBdBglwoRSlMNNo0wOxe1eoDAuQJncJCmK67y7gNjuBtXhXQJod3iuLMMPcCC+NfbXaBT+owFJY6GmJ0hpRGFQAdgmBEjRQ1zRuGp8omhl9OsfRl9KgJtiGV0TART1kzysESvUiUEHiKxP8t8kYtHXvp4BbOKj+ZpX6/UK9K9Fq3Qt/zabJNeO9UH5Ihl7wXhh3MJX1nCSVFHmGqllRPIKhv8DRiwTdKpMQ/T5Q2g3ymhMvkFUOrO4qrTRKRhPlirtpBSry9AkvUSfLtzrK+dwKMGMAhYFZtOjGZEEyRsYYkN2D9LZUMIrOEBqdxQM9spkDNEYu86YR3j2rARjlU77sTIa1/L3PxpnABthdcwPuz1OYnFOEI6lqOpuTn2LcrY1rdE5kEukJlYTpDaNMqm5cYNG4twEltoEmS5dO+sKHkcDcDoNyNWwZJ01tpbxDGponk1BXJGOlmpErEn252h+zwIJqxlrFdARBBkZ3KRtmI1XfjTg4gcBC9PUZTCx801GLQGYvBu8JspMxGV6DacVmgl5nbC3IjEBsFX2MzlSvhzgACrdNBpjlZtlitFJEmFqN46ZgGKbYDwySI19CovebMR+HWNxk3mhSoDswmte/3tb3t8V/3a+1JJNso5ScmE5UMOoYjpYUBWLI2b6DcROdDTyDzJ6KTKSKVI/33WooJuuKqsKEXgUIOGVdZZkY3FGqZ3ZhHt18ePXEsr1tvx+NKDjP8teu8wHz2jedr4ItK8GLA0AhLtWavT9cirSA6TdIsBRQqtxNxbYH028+Q3GJixfo5osD5R2WkD87GpWwgAeqsxwkkp5pQNx9GIlwt2oAL6qzkjlAzIc9bDIbRIrrEoYnaCGuhO9zYbVmCDTIsiLJRrxKCq/CtDQOkCMc/d13qS98CKHYjYz8S5A6TWO+loO8tkc4EGYDtaZU0agktPhcJOb2gS3QjVSYSDjJlkDjsBVWSpDjFum6CDKBjRO8HoZjfU8gAspybjzEg+hVbehDvkimRyjaUkejcYkRXbMBKGFRXRLzJkSor4dgeNXsPEfYIlFYXXsfRaJMr/J+A/ZVbvOlNvQYiDwoZghNoKcIvArTLbQCez6x374CuOULwE4liCwNEHHJDcONmObJF8jyccaYBSSoqdjiNCjJOObDpiMpX7+bsSYtWQaJBC4se/XaHpRqkllLNLlMpb/UNpoEjeF405xit+QTTWABXACYd0tRipTiP8CRJ8zRX4YD+QwmZ9JxosJ5tFhBHiNxmqKRp/VtLYW2DdXQ0/nC/iYgO17a9iSsbyGut9fQquCytwczQwCj4h5S1CQ1llb/wNYjwlGM6jXpJoxxy2yOZyxCrKoI4t4iCC7SdhdZZ1FFuUEbDOy60+h1/nH7z/7KOXLAA4h7AzgemBR5ROkgKbR01JEl1GiVniCW1s2D+RsHhxdUdrr1/4zhfFaHpRrCdYrk/EmBKVzUfBf4NB+fbi8LVbE7qZ4LSzM1YxVomGkdsBGhi5tm+JQ7w69H4btUKnpEaBh4IJV0hdx4bB0xO5A7caJg3TrMAV+kbED0kaM5SE4llj9arRXKxjpbN/rA+2t6SkaZN9eDfjq9myIXqYQexI9FG8SUNe5VH6A/fqfxlmF3ocaK/4gbNtsckNcgXYQ4FKG7VZpOnYaXsMAOE5hG0qFri/0jP4agOO/LIfTiTJJ70oQO6vSfKzWz85aN4XNdgJ7HdJyvFKLFyiv6tIcg6SrrkFJKW4CV/iVzZ0NuBPrrXT72lx7NXkkaQLBMsFGkXjoAo4R1UtRDT3NbnoTqPQnEZVG8/BB9Luq206h+M+mITaNNOAJMlVY0m43Zuk6flZw+qNJCw3QkvzWZHp0TMYrWL4WJuGtCfpLEvMeguko0GA6hX5DPfxRYugPMP64Rc28Y329QfnaqkVyszUmYeJYvs56IStRCOcGdrGCNaYLYYmiX259GYZjscm6Nb4lXvRh5G5Ec5gWiTDvHmwJcjOisZIGEFAWAFqzaWMtcDNdH+JMtHU1L+IfQNMxG8viKsAbS1z0AFbYznI5gAiPzkVJlPEk7ZvMpVLA/lfExVIib2OSG6xzi+sCi1glvauyj2UckaTTJkmmzCC1Ap2QeDajxtG4xi4S7DVB+u9ccjrmwp6M5nIxSBR/Er0R26ssM8Wpor+bvhQWuX+DArabaDWYBul+ILouMSq5hT5pJ31U1RogRilDO1hcnYbKV6mvkLvxlUcqqv9BsRUTNFrOJnAKOVVm9MmeSmyaxKUSpntlAmvrbNibCWribzPUBr1Ir+Z2iD7fQUSnowl9WiOjWZ6D08JZIgwIlbSp2PEb2Pac9s6buFLUmCcI5byCg7nZaBkilAoJdYcQf7Kuk9mAjS4ivRpRZzdOvRrHVYH8l9k0O+ciag4gfh5NiF83Zhli9FdgdBDgwVhEr3ET+2o3HvlhxJEr3VLH+q3dQ6oynkX0O6m7zv+LWOOVg2s3rjxJ6/Knjiz/doAD5HGUiCgfBhWfoPStgK5D1duvY48L9LB0AKILOypQBDWAsDSb/Ixoxh5r6+3V3O4uAPB+LCOR0Wg43paDZoD/VlB2EfFoEB1HGBbDEhHK07DBlphfOwFiBSKdO9DTuRSioalL5AcEKbNic+Ui8edFHrgs4ns0DN2q11kD7pgNeoDXxb0ITH/+99aAnwvEoQ8AItIExWnkooQItUKg9cfyZz+AvuMWAtNpiDWVyLQasKF0TEGi0RmDchuFb07VfRDQEaKDyBWsw+6nryIU/bIMx8tYJc28jRKzVAVcUHKhYlVQRHo3UklwwFzEdnsB8NIJ7y6UbLfc8NZY6JXJ+dHcNlk53fqgHw193c3vZ0NXDwIaE+SXsECfady+WPvmDWKVi5RqTWHVYzXb7BB2dBuTiJnLEGVPYqceIH48wc/1NsSlAwjwijAlF8hhQaFfA0SZX42WIxsXVQc8hnHJCWKDR5k+KDqfaS0m+LdT5My8thx34HqKELIfjXD5Np0q03CUOKVqkzCeKRJII/ayUlzB6b9ee4fh+DyFbg67oUYuRTz16GGWzWggmjFDiI6WaliMsdzyUQrfCkRuAE4CtFmyyPMO3V/Ni/lqwMMFXqRvDUhZ1f1XM1piORzDqIAuMIZQ1ddTREiXKJ5iWpAC2R4lXCwOi4LK+9zZtaSASVkgEkpOwIDczV4IADTG8vO7FmfNAEzJquF4W/bYW1MemC+vpwRJo0M4VViAXoixJQupu4nN+gbdPGsHzw3Ey7dwrLAU0SnGKLeh8XAf7F0T8BSjwAlK2or0/kzTZcT6hiA78hWBxpfVcCyOlSLx4F37JIopD0EjBxBqhuhSGQBwDEGxsnTNCWjqCdotJ3gRdYd894LuSqReAdPVtMGigKUEzAY72AdJbgwzc+MmLo5J2IV7iWmfAiiUYfubwPIYjdOFBRdNcbtjMdlhzKhZsm82I4whrMujAdkJ6gC6Mcm9fKxB2pZHI/bswMck1u3RMBZIs4ESSUuEkSHrZZfOeT/o+plAXzFJKuhNQr1COK6CaDOYvVu9RrrXIwPi7CyYJoCYG8wHqgP4F6uemTPiuFQ+5WgF2GW7W9YAoWBJoogn6EEY8W8h6ggvVW6COXiXU7Aq7df8g7vJ9eg6XNYxS4hiOPaCmA24WB9mF4iLnmSUkk2o0gDZDQWAUpIEzSlul1PYZQPMv5lQNAjwCHBjXG+aYVDOE/zsiwjhSmTOFAnOW+2g97KXL+C0mk2EfjUtx3eTTXM14PoCD/zXn9VoOlUu4FgZjdC00xGp33daFJXdgIB9gHwKNTK5TaeIW1DI8mJKVNRHIyZFLjEF1gtcEtyMjRIlakxEqkK8psl+xAEc8emFpCzyWsWYp9ggnWaCJQgOI3BsNmK9WOjiC6SPRgMgBijUWhs2UQdMJ7oLENEcJItkPUxfwca9MB1XE/wUAIw4n0uSBMHZfB9YuuEkDoEQ6aFlCNq6nI/bsMgWscMWSVichgAuxaGYYqxSjUg0QaHbmtWx5naMxt67smRdCVxnqS2hk1rdUvei3biAILQDziXGKWFkyEwjeXOSALCbpOOWSBUt4XhxRo0FXjt3w6SW+dpBnUG5fOzcFHgy1gmBkzLBxr9s6F95lPKlAQdpkJ2k2bWrNGcPrQEstdWwA0OEkBUQxyFREUqv6wSnQVIhq3mQF7FMrn//n5db4d18bhcY7ayhSa8CvNnYJdfb5TpKusDDbKUzpxBKIrHXLQ4+psuYgt6tzUTTaY5QurFQgnl0kb4IlTGA3EFdZ9ArgLgbEDyApTXI6221eicAHl1uRwIw3EWYvwZ7rX+eL38XxP6axNGTRPgaIlOiA6IF3CG7WRgqg2MF2qpmPgQTwgrd1OtP9U5NQ3DKwu6cNljlTqzNtNkDOL5ANkcRRkJV2EdzcIUBUkI003aAoRPyXaCyupaHL2JJUCjYmlTaxbNPoa4fzQN/AjCw3hwn0HJkc5BXM6/Phr1JQaOyA2ICR800QAKqkw9Dfa9SFadRWDbJ38VG+BErOWT5MigYDCWQDvDAjWbc0o3VOsD+1oheL9LojPpYZjMCSeAES/A5dr1IiuVAZwC72auH7904QyZxqpSwgDNm4wdxVN3ga7hNh0oR8bTKDYoNjZLz9lMwGQ4D/I/gyiMajc/rWHnRcqha7SBgBDEbTshY18+SIgZ3ADamSyCdzRjlAuVCLPEQFcBlA0AGUHVfzUP7EmxONS6aATptglgQ1zwE1n7KEkfDDAFzGi9ZeikL7pqb9kDFljAxW6f7SPA9SVL8NoCrZYAb/Wjs2gU0Dp3+oRNIv4KPH0AgOojouJq9P4CDah2tdI3PKzAZAKSxkW8JwXGQTpUimh9my76Jo2WKOHDUbIw+/65hNkxWY5JyNWaVVTUMqk3ZCcBToXkLKf/1wca3YDiAgDTJzJ+h0hR/vs6cWeYGY2EK3Jqu5UXZ2VfHEmg0l4PvxyLAnGDWHYDFSeAiqAZ4rO93gH/XWQ2ZC6Ur4BpgLBbEocEOjQIUsDsSKUEThzh0GagJoCUJATZUrwMaqzi3uRs0Kd8AlN9AfJ0AtHQpowkA8mhAzQhe6hiNk2XN8VhB8N2M9dbP9W7YOdasjBKQb6LRCeD8uEEAXAdOfiz78oeI1mc9KCqmfJqMYBlsDUteZQBDZXuEsN8WYaXcjpUvnyz6XUcqjOlwWI8Ah2k0N7RBaOFsysmQ1iOMrpbRiE0DZA9MYBXsnCoJbInRfP4DPKiQaC8bwWsn6MtlhIREeZPEZqMY847avoFlt4wRiTooFUNyk5tilzKa5OBMkSjKfj+J1bXM7I0OxBYpMevGKrNxlHRjtmwajgdgyzodVzXMYzajutkA4ZVVuxuxKLKuB/iYKkYeaXFQyFYJVkyF0DGmrWMjbqPnZQr7Kxuf1EZAV5LQO4eVKPE+ykiILfI+v3zmxrcFHKLYLY3xSBAKtMBtpUjS5QAC0m6+PMCtDo0/kNZiZUCQjRSFLq1i0O6WV0CbwqKpUXx2NpbIAJR4NamWuWFPi4YKDqHXCFO46VZmlxHZ7AAbxlyE6I8J0g+kRHLdmA4xG0FK2brAsSAjlmpEz3cDbLqa+SR6kmpC5oaRHNrtd3Q+JBCpp5ET4f6eBcF1APfeEEmXkY1RRMcRBDipunkG/gP0z7AGXuVKUUFeSfpTIFj/LqOUb8dwANDhCkzTUOcHSKdLULk+xCGDRKU3GDWgVNMJIponcd9MwhAEaOlEmpVs2Jgu56BLDU3AeLx+vRd5uIVhR+tuINMYiyh1OwIhtxFBXmbMObvpTYMiVup71nSMRNglQPxoAHOQ7pWVyZgg1TNFW3I2+SwDCEgT5NSU2KdBIvkDaDwccfoEIwPVE8L0P+tY7jYq4JmwmbEnXZZMGHoU5jqZm6msO1bxTqw8Nyy1bORS3y3s61sCjgV8zKoaQKvRjR5QfXcSFX8CGrezARaYZYdILy0gVkMfd+2yGAuIYboNlfSotC5jmXdfJEKeHebdjD2N+Hl1W2F6B9SLEuLQmkaIUZh2wABCuQCjG6bdqOZArQYQphDCTaJ7QvHmE+wpBDJROVw2ceWd1XQAW/cgrEUCyy5zoSTZjyqnpAN6iDWcm4D3Fu3C09QjTZIIikaBs3GuuCwdSiB1uoDCsLVOMRYJIeyfoZt+kQNyp9DtAI7PznL8l+lgQV1M7JmiKRPdEFmVfZI5eEfxMk3GDXINRnN7K5CciNppC0Syj0WN34lFu+K4JLP5JOmuo7m5JmGdwrTDIttbBxIcxmDncGXgZOf9OmVtTFh3GwAthRqf5b9MAgTSYLqCOGFmM+ooAkKS7KOxsGclAHCKPczKBYOwINEAhNwsMUNapNoEIyEK1hxRKGNcmECUjUqY9X0a7EiZFwl2TrDGYnjuHA3H9wAdqMMkjQ3klMOl2Q47QdPpbObRA9CAg+QdTEAdB1HnBwjYmiDH463RciBhLGKGOpsi6pxI0JGT4gUfIEFU3ULQLSvECGUSV4gzrlHOl05IWEaqKHLhMKZnhG68DNCPMsX7SmJtLfNBfjdA4CLvoxqmJEE2h9JROTX0Qeb7LvNRZAzKAEaKaHBnbBcGqFi1GSzXY5elQe6ce1PImcbHdJgSNUbJwILR+RNkmCP+r/X8jW+6mtjzJFkP2eRPICtmGn+P+kDU4TWMvxtA6BZN4dQgceIXoJ07lf4gPSijsQ6GKLgK8bUGaedEITshbvysuh11QJTI+ZikL2c2YxcVLqYEhGGADaYxCcO+HUZ4XoqStiL7iekcUB7HaMaEAyTUqtfTAH0oQ7Au6HNjOrEBWNEkgCMMRm0F07cRBV6GeDkEqzFBnLorbkXC1psIRh1Qj/QrRV7zjEmKDaBS39mVcjQcIcWESlCaRjx5gF8nEJYOEUQWQFh3NZ8LcsKgcK9qmjaR2G0AzcYqAi0SHR3AvriCj7sBMh0YnOTzfW+KILLlsdKmac6MmYhN2WsLAJUinxOzxqaIyFfx74jl68oLJ3CtXA0L0gmrB2A1oil8W9NXE2TEDNDQ3DloWClbNmxhEOHgbPY1086wW/kkYkoHxLqCZTU6YeLoEELpIKFlO3u7hGNFaS9UpxBimoJoyPJnwNd3Bh1v35zdUFRmmsIeVFLGqNRoqNmL0PvMwYJGBiyxdI0Hn00g0gDpogWSJC9wKJcYqdQS5DUIGOhCnFghVppggxX43aQgyq3DLuNgnGK00jlZssnhKBH4xCx9sxGUso4VpDlIYYWNpmMlxEile0iPZdx3k/LCAYBKgdfS696/gRYlCGsSJMo8QLrqBGLnFEFtTjfIJDf9DhA4zJvScNSD/yYBG3NTPxXidfieAredScK3Zja+PcPxYpOtF12HM2stooVA4KOLLe9o2dtslEXOlQkiz7tDESVKDhDc1Gk75jKW6XI5ZiMcTTDyyYbOXA/hSW6UZbSXBrnlM599J1zLBiykIYoLERXtPDRC/H4K8Sf6WlA6a4nG5WkUk91kFFEgInwIVgGVs6030gu8bWfxHkQrhEYfSG+EROZDlOFNATScGz0bJbBwOicDg2k4prCGlxHd7mo61ChxksCwMirnwxSdo1ylM0o5ttjsSnNKdKKUEIgiVLvzPh2rLfs7xJwESTVFQUkrdV2i9XIKMR6yHxahyovQ2CyEjYnxSjAbJejWCR72KCysDOq4RAlViBruHbcKU+C7wrgUzF00gVxB8mUS/FyrAe6OrucGI7okXS0h4vgRaO8i1sNMLkbFhCyYEP3sGGsxydtNo1Nkmv1B3ftmo8Ta6AxC2irlNGHfJ0ds6vZswcLO13qNAzi+8fq5AQjoSOJYcQ6WIg6LIk2zAcKRwvD5d4BmNuwFy0NglHE0dtdaxKcp+jHY77tKb6XX2LEfOvXSAebsUxxY0xR1ltlwyTI4AszIu9hrdasrMrJTe1pZwLvQOJau2f38q0nnRA/sBKxcNJXyAyTuzkbXkY3GhLEtbvN0GOBYjXGnyZqpALF6oN1QbqsgmTEIUJeZKFri9TXDjx13Lhvb/ShnlHIAhxqzKOFPiIbYAg/0IjPulSUY5GGMNvWaczFA8RbKxkBvE6BqO5qPk+Zh3IU2FbnxpUHph/j5pLCJJnmwTtOBsh5oNwB+zq1NpZtO0f4apiKf3eq6hMUUYISFdXWjggCBXkFssGVktgQZRyih95oVE2SM2gGTQS4RQXRNDBirkd9OkFaYXTwss+M2GpGd0cgU46AizF4IlwobDTKQkgZwUBbYf11qzxP2AI5/iUibgrfcFI0miAZnAWFd4dAAD0k1xpnEIXCDfItq2mWzKYSbDWXd9bOMxvo3xNz+zWgSVcK7NAOVpjj4a8OFEqCddYrgoLlxC0S3wTRm3CFunuoGp5ISHXFcATZtkO87AqkBnCsD5HEge3uCQLAJWMhV1J2NY2GIwq4yg77cG7N6gCMrK/u5T9GRUuZoxNEdldnCHKCYMEzmbpd1cF9TjMk5IOMADj1e+e+sbf4XdCClObNApXk4K0fFbMqkUBvnAPHoa/dKNhbYAN0v0YSOrTXk2dwK1x6Vm+SX3OElS7oUNAIfBZIbd8YuTCOBWIVJbmIoajxEURUT47nK+hJdMtXsiVJFVKa4FOkcWMNsGQ6XDoSg3qEbCFJv0BbLoscTOHBUCiVjecLMQHFHFtMQWAbQXkwTZOyUqyG9RohRY4i8kVo0Z0+qDFKE+6HXygEXJ/jreY39f389CN2JEjRRrDPTQwTpZxhNRkb3sS5xuxtA+DZEqNgQjZnZBIp1oWeotnuQz005hBTdHgIwhjk7n2Rm3oEFBChKUNldJXeE14zpUMgBgFGXXJkb4yfnbEHCUCdAL4zwtyJBcgrUDlHEFoEdXxc5A8oAGTvaI+SyyIUVnEAbwRqqWV8LG7E4yaQh9Bqsij7Jx2XuMFVMqLRVThkcK4E8DMcBHI9TSJlOwClnWunbK7hafR1BXAYLMEQKJ6KT18ZWN820AwxDfC3scwwSI83m/Y7wTo0BppHZ4cYwhzEvV0LTEId0GI6FMG2xIayKAcLBHPYuxetEvQ1zgiQpGVT7N4zwriRJqWz/5obAfEdMqkrBSoRkTfNBi4DEbXSVqH4fFPw1RUvzkxyPNd/FBeqo3HAaDphjfz2A431Mx39ZDqZAH0SRPkQTahhvow627hY3wEM/REQ5OqTXOvgg+QghmjWTAJM0mSBW+V2GcydJoBKjwx2haBDbbAldyBSZAMiK60ZgJwESyMGQxPrHbu0pCtmCsBsBgCljSpIInhngTSNBNAgrw8BJEHYujEh4pBVx2lLdgCz1tjcpFnQzPMr4t53guoTVvNNLTTF6URoMt+4+DuCIo+H4DZbZVc/Bch12bi9B6uyTpIoOMGsfhkU3Ghsg0m8UyAW4CfCpJu2x05jU5mgpjFskE5QiZwIS4TqKdKcSm0WPO4dkGKFPYQAZlqh5g7HOFILpAom3aehBBnBsTcAmlDFOK6LfmI0YezS9Jl0YHtvrYYz4dtOLd1gOZkFNUXyG9sg0dBbTzMKoDcYiTPYiNpkKJ0k0RCKwJTA9YOMAjl8dgV7gYclcKCzEaMexgvI02EHE9A+zscgOEubViVqZZmUu73MQHUaYuRuMEXFukUV6KhjQCKHTCLMwjdHPabARtVE+pW5nSUKhCoBpxhQVydOYwKY6mtj6EE6sADUCBQSoBdJ8qwE1KYCt0oKUGfXuxmCrvdoB2hTOKTZWcZuLWfdPkCh+Zp11xc/o60cJwE/iyZVr69vXzJ+Ryp8BHSkemClo/jQEcCFGJwGq3B2aGek+mCg0yPglRB19CiEoYysUjR5G8Jl6aKUJPGKDSVhnvlOADideWaWTotTRNDIIIvYshsoyniKRFv0sgwR6pTliQ/vNEXQnEKGOBpyEqd1I4fJJ8ywusQ9jIzmW2bPd3JgyhZwhuoDCCO3qUnZThOqVwRyqADzH0fW/n+kBHAdw/E4RaVfSpm5EBRI0A8yc2QE9iE7CATBMHBoEXCDHSghNCXuIDPGw2hEeqr3N7IkFxmQBhJPqICpikUXx5GFWXyPNBwIvRfIhiuSFsBTcin1nihPpPYILrhMUCrqizyR19UV0RkjQGgD0O+LlNJkOJ35+ArapADjswruY7TqavcdC6SZgQpQjRGkwnLHM0yr5KV7v9HJyQMcBHL/TLlsbB5Kyzrr0bSwhROqQdQCHsu0OIrpDIEkxJq6oUAlJgwgQS+hp3DC33bnvzuFZBlgp0ZuinAeshE2FQJVggmJDJOmCRQYYBtnnig0b4bnIQghMFYPDMkcch0+KALUdJoOxUhOwGzuhddNwW7HQMfa6SQLU3VyOaRS2KTBRitk4PSlxNBy/q132ZWOpaHMnXbRLV0yhOVj/foB5dogbHopC70YSP628awdFLUmj2bTNhgBSqAgPATd2c53CjdLFaye4FYZJS4chgAvQdRLANRIbQjrW+KpYEmdsxL4PaYSmsYcrq59PAHYUwC6RRstK5q5FTBtktIhADEsDLvI1lQAcTt+NApC5UfZXQPiruleCAI6dXpNpMnWxKaSOjfC6Is+DuV5EzzoMx++2y4bI5FBMRmyOQxz6OAHdjNITWZDSAPZY53MIQktHeCFoO3oUl6beYTRU6JJSxjsCOCeKPIwEx3jYlhlmGqMzFlAW0K4dGGkdQriXVM5GGPqfIaLOkYXXESynkTyMhLgKqLCE2hBjlJ2cGJbxMjdZjWlmXoSRVYPyR9J8vTkjROTCWt2LZ5RyAMcf1XakoPbDfOgioekwxyJBytbUyGVsgJkQuR2MBg/T5uqOnGKj4K77Pk3BaoRI5wzzwe7OkMvQgZRh4XPL2VyNwE7KaBquC2VldkYtasQSIryLjU8q/GRg5Ki6RCx6N/ZIMzpbOTicn3stVvcg7EQI4XMYDbPK5p3CSl6mzZdZrRUwm6DluNYE0cNsHMDxN50r3QNviEOYuVuGccMLMVMeQFXPHDAF3m6QW+YwPp8Q/SgJBH0IKJSRAhvg+6rEkIj2zeVgzvAFnkHGKAlmzV06401GHNMAG7Ext44Nhw8T4Za5v8sI0EpTj7STaJrk34QJillkOxujsLA0Zc9kWo40dEdB8jW6LJa5kedxm1kbjt6oxKimBCs3TZ0LG3v+65JxwMYBHH8bdLg39zJ0DDs2UGfkkCQlMUwWpQAAuQjjwkSeaca7O66HMsGGsrwqvUEBDc5OAmSJg7AaHcEMbdeb4eUIsL6UFO+HNewmCekKkNBb4QVlqfhylUiaws6q7NlB9CJppISWEQaoivEy/BFAgfc5Dc1EbT70WXGcMw5JY4QSmzHtabpWkrCVrH7+AI4DOP46ABmGcyLMGGRn3KCARjRW1jDBiWJFUsSrj42RSIQXWc1YDqe/Is0MjjDm37HJEEzT48+i0dkcfIbXt8EeXI7D4cl5stP021nOswnqGmAUgTqKhpnpEea4kcWRO8FlKUSkYYpt1c+b6TtUqWAYlfZliEd3StJcuyuz6+5cGMrM2YjjSDmA4yPndCSpSk9x41PW2kFADYsFV50Ug4xXVH8LY05YF0WFlzi6y3CkeCCgm/iagOlWWDNBWm0EeTmxylOAGcSedN0czigpjNTL9wIPpxBxB4yPpizRZQ3zwefkjElLuG5KuMkcoXM0wVjR/N7pWpmb4ugSIxE3L2OKoD0VeR7mn6l8jfmq1zjMxgEcn0nTodJIO2BQ5vhEaR/YwcsAQpLW1mFmfwwRfhabh30ZQlE2/1dR8mWyHtU8FEKAiF37LGIapin8c1NTU1DOASL5kcXb0dYEid6PB4Lj3GyQVaFdabKVIdjDEloVNwtGNR+XCKrqrNO3yTKEAQZCMBvovzT7gYKEku24tNj3rAVBB2AcwPGZRitB4pQZfewq+dmNbWUpyqyzd29/qE12J7DL+bPY0HGUyEhI8kBNQ/HvzMfDmHnv0MzObLlIt0Rsfl0IkCSxbbJ8DVaq5zBZrjYnTb1GAPssSgq9zLqCXYuwmyya4ted6LgTFGdoW6nLAExjtOKUszkjliROEzVuDNFT5AhwD7NxAMeHz+jIBweoc/BWPK90j43ae3SDHKIG3E0FVU6bEM25SVJFFXALI7I7xUM+TXbCYT6cLgc3u8N5v2mAj2iafQtoDarJftnRa+yMMMIQYqcJMp4IseOBwNURNpe5RxkwnqCd1xlbTFPMGSZAYbqL+XBPI8Gna+fedWzV6zjlAI4DOD6LpqPMaG93Th0btPOT8LAwxiQhtCKoDyY2szpCfL9i0w5b4qHHmlWnmXUwjflzGHR4bqYlsgdKGoduGEmMKIDKGTe4oxUFJlyRtcuuuYBHjTvDtMGrJNIUIlO1J9ck3bkZu7+T31GiNLADOpME662ZGEVGQiriPWMvEO9fWRvnSXYAx1exzO44UdwyrBA5BGFkdjiumBDppu772L1RFqgCTzMXwmFNytBuZOyJP1mVNnvfk1hZVfZHiICyFHS0cuu4t/0wAYPLGIzgI7bc3HPDdIq5Fu80qgWC1NmXycCt4t8kQmUmEO0EyAni9uuB6JmF2Lnx7E6jssNkWKOT40Y5gOOrOFfCULgnOZR2k0zTnHnHZux5iMyMYbI3KqRppelvozxLHfJlWGOLaEOmSB91QoVcpgGxItOlhDdYGqXlYK26bJ8+Adyqtt1xsbhFcaMRw7K8jZ20XAaSSrimSghPZ/P7NMvR0N5KkmSrGLZbxIpPQ5sUjbNG6Z/S/HozNhwtB2gcwPEVmY4ENyH28HVuXq7VVNHGTmPtTqy0aoctQcOXSB11xk/MjshsryUq3XduWgVoZXTDRM6UYY5bWL5GiVs2iot+EmvOHFwMoDpM34hneinHFjtMJodl7ahuGcd+7KaOxkZ3yo5IOcwiwAn+v9vO6ug7cgE8qAOlRE/N0WscwPEtLLOqtEpZDAcBGgnGELu18LkRhuQwIAGsssxeOTbn5GG6XNwHtQpccqPCVVPlOnt35tWxecsLA0Q4QUhhamIifD0SKx5kBWmog6gesCyO8FrZfl/Hi9MAQLNJ9O3AaGxEn7NGVQU6ciMVVGVlqIoAR0C683pSQOq4UQ7g+JZMR27OuhVwKbPxsnvQK9HdCM/xEkalfMWeuj8NAWkBMKHEp6p/IQkjwGjbHZ1FiBm1IzrNxj2QRg4HqkefQsOyc64Mo9I+zX/v7pMk+6F739n8GrFvZYCfMFiLJKO9NMZbbGRYRqCbsz+ZA8tpRFZuq2jGOLkJIhSrKEeGR7NxAMdXzucow+YasS80DVGS9V7RXRpAwtV7pLh9ummTbA1xMNfm7T7InDxNt8c03z6XubiKLk8xJw8S1jWJS8dNFi1jrMcAI9OGsNZYN+hNjSRdIK323tg4U1XHShox+qy8rQxxsBqX7IxdJukpKSJEVSmgaYAWlRp6BKIHcHzrKvsC0eYqsTGAoNKdj8emDVAlh4bBbjhzdXQTdefw8cBFwfoo1KghNlJJleI+ifXPYTdCxKE7n5sbesaAmKNp2BGWOqB8kAf3DnhFQMctX1P7ehoJpArM7fxsWJdIEMDgjBmRJslhTnb3b5GckSAtyWEA6f99X49+4wCO7zBacccKzmglxNiEKe3HZpMrcpG4o5xdl44rIKzNPY7aUoswIzN0MRrKSkgRehQGRTxDR5Wvh62Kww6RwOp8v3ZYuh0nSopxDErxrU23SxijwXooElWALg1gvAMCdxgRNTJRQADV26fRiZKb4xE3sKsDHJOJpA/LcQDH6V7hkdBDhIiV6Fxh9e9pPARY/wo70N2v0f0cCoR6xUbIF9NthMigcEV6aYrhAuRxlEmhF/hakJ2SHeK50cPCHCoueGDMRIhQMLZHZ6PRcEaQTz/+k3Rb9P4nGYUpRgPtE1TsNwnIyKZyPkFRHGLAbrHPd/VOLKRPMTKHyTiA49uOWErYZHdujo6oLkErbW1oJ5BTZoSugR+mXXAHiJRgPQbJ2HBujCplMzctsSkOVDZGUeFhsanBmO6WJfS+6+BIEtXNxNBDhLgp9muYGTBBwHiZDAoanU7izHLYDTSCY+FgO6MXR5A5N3QdOxk174khdxi/lWmsAzgO4DhMhy/ofAJM2Ky6CPDYjX1+2ha6E5SmRiWqPKuMEYszPy8BXlg4UYiD3bGyToOafjrzVwwP0oHkZgJpPHSwpCHCDCOKH2l7xkaWS+d6UYxYCsdKiQRSNXopoWeYxIXllq3t5Gq4ibgsih99TV0+TSs4PUDjAI4DPDjwUE4Tt6vFtfElKeNyw5IcF4EzgsnN/ZpEm5CA6QgDKOw+pHc7KXZueA7D4YAOV/2PWJ2dNFEmhq5NgOGMMVK01uamhik2ovaZEHUSATdKFE3jZ6KA4txk41TTa5gMyS4TsqPtUJbZLvr9MBsHcJxlCkrfU1m/U6+9G00doNq+s6YWGbs4hXfMaYKAh1MgVh3tatxSYwPABLAOqtthChq6zBFNbhz2rlMnzDZUt649Tet4kJ9tGaPFCl3iVhtsWwiQnuT7lsS5xCLOC1hppxjRKW3ONJJKw4hN301Hncv3g1ljrXFoZs71XD2A4wCOs/ZARxjujp2UxxRhSSoVVMWYO/tubDpSlGtA3cB3NA4KGDi19rEhFHWAiNObEqQ7JY1Z+k5p207CqLLKMubALenbKUQMw5LugBBVOqiyYFI4iNxMlB2WzdFv7AII923RPkd7mEXwT1bCeEDGARxn+cBjPLhxPW2rTfM2qqLOnYr5Cr/TosSN2QUXyKaYhhvFcW84N0OXvYgHfShuoFmGnyWy+4BL8lAvAmoVgAhzH+RGwq7STCmdiPt6LPE1lJmSGyQdlookG81DNI6TCD8i3NVVxGbUuCxXM/bqARsHcJz1i+LQy0hPdAOUwqC3Vex0gBAmNb5QzZu7bI+6hXdsDRPzpfEgp4VQIs7ZaauNzcbZ2mRo0nwfDgPkioTDDLhDyZspgOV7HF4779cRVccGI1dmBodKjlVgtjb2EHNKTZHdwrQVTulcmfqqzvZ9gMYBHGf9xhGL2z1R4kBeLYhj4xaYYNaaxv5LkajKYrPLGLekKZobDx+6MzyHR5lqfKXTYELRX6U3yQ0Aw6LzXXDhlL/VQzCaG3+ewr6bhlibdaOkCZRrY5S1ZtLMBwVvT8SeIUZ3RcaFTz+vIK/BIw49gOOsX9DBUhsuFle5v5O1saP/yEYEhoK/6oFQlLVxMsV/mqORNLtIdh/u3SE6QJBSbFho46FrZheI7PSDKHbOHcNUeIm1bhVAmsAbFbaFsfdzU18Uph4oG0trArFnGILMNJ0gLGgrBcCY5piuNvc1BdkHbBzAcdafc7EUseXtlE0lUd87LpfaSGJU4x8nu6AedFMkSSst8PaOvVQJOp2H+3xnTwb6PBPcgHfpe6enZlffkOYZNcTNf4Rv3S2hHUoDXO0UvTENUZIRSbB4bqLRSaPR2A0Ei00gUhvMnpsUCkdJB2gcwHHWnwMdXaJmGodwGtZEd25dJiNSG62drisiDUFeCKqcOUiSgBCXmnZo9DIyN9xMgiR/PkV7bglnT5kiXefccV0sZQpOEySE7nS3pGDB1F4dppspN1gONX5h+4T15rgdJqo7SO1l9+OlKFj819dyCtgO4Djrz3exhHkAO8FbYc6335MM6gr3Qohl0SG1k0Y6SCtlGuFEsRHAVRsukjItrfWwC0ZFQw8zFCw3OmySgIHYKDgroy/IYTQUU1IPxaZphHhl7Nlb8x37KkjWyjQD4dy4/diIL8+Nkd+/9vkBGAdwnPWHQMcLst/tWdkFCDu14WUo/p0xixKcpmEFzQfWxCeJjjuNnW53S5qhTWz8MzcK5xCIUlQ9G+e5rJVyh5RZce+AmTRSQRnrVw90T/Ugw4Tt39pIxY3Nty3Biqgk2jKrApSmAwGRzMx5ngIHcJz1l8DHK6VoWmHROGEQ9iQejkFUf4abClkP9m9t7PMyiuGKtLC6QlNkD3wyo98VtLKHRG7mjeyMS2ozcZSFYznNs05LsRo1MtDpvtZKvJ6U3TqNfciag8sID3MBcJHPjdlhWeiZw3TUmhZ66uQP4DjrYzlbXLFbGDkbJYSp7hw+Ngu53IdJ/aIbZbxz/LHbY+I4S9z3W+bXHQ9dLk+/f79iH9Zm5sXTEV4+GOvERqS7iil3Q752On5qI0elNkYzLjtRm9kvxb72n8zGARwHcJz18USlY/MmuDPucISpBSjxfCBSjQ2RYm2KTMMUrKUIAYsNSts94N0599yg1p1ApRQ3VPagdFix2Bi37WZuOLkzRdqRd6L0cyM91QV2+TDIzWGwHBHq3NSFxAMbravj+Dk6PiOUAzjO+qiAg4xYdpNGGS2eSyZGkbm4IxBE4MOJSw+jeyIfxHbviPOKzPxzM0fDYSrqHeFdOw2kT1IyY8MimpvgI0l6bAp7NxJAjwf9PKwcsDbScRnIKVLytjNq2WkOdliPMjp7YkN/BIH/YTIO4Djr89feP80teOKOqY2/LyO4yRmpOCAiRVYFAzYlnCm5obQv0QI6N2yuYbAq8gDvmjY3xh5MxBm/yMkUDwTPbpEgE7xO09K9uyfDZCwCaCnqgbPF1W44gMZh4WrHdXOAxgEcZ33uEYuTOBoPuzF29RiOXTc3aOf3pDqGcGCE0amiVPjOQT8J8EIjHoc2jwcPmn9ZDxUAad6m+1wGYH+QYHU3FMzdPztBc09HOjtnbjVi2SBBevVAVBybYW87ehDHrSUjzldB6NFqHMBx1tcAHt3B7jbTljHDdnI10OzbyflYxzeTWDLrwVz8PZHm8Yv7WNLoV0FgrER0e65sxuuhvx7+681z/XfANRWmffZJ/kUYtup6CJDjDwKOEMm1YbIebnjYk7262wW0xbJ0wOIAjgM4zvo62R1haDrKsBKWUd61m/9RG+OZElbIpzf/95ScPbk1Oj0T+bAXBf75CiA6QOEc+uxtBfjYbQPOh1bsNLVDYcabI4CTAkTkQ9FxmGDaBceO3uPpv3Es3ieS/ACOs75xPLqr2GehSTsH9TCbZVlUdW24EnYCkfKdte3qwVDmDTXMuHHr81MR0L/6Rrl+rBX0Ln/+ZGyiEmmT7J/abK19Mn5BlfFpRJTnxjgvBaP1xA5dZqZLbFTJn/6TAzjOOsDjcQ7G05IsFbNeD26l9WCsYpdDGQp/17niZm/kpg1RMhkfqW9iAR/DYLbc8ZybkfHkLMwHDIq7bztnShgFZ7ujuBAi5TCstG52DNRqnFP4AI6zDvAIMl/Ph/0WT8R+ZWSJKHusyugoozcljPwCN2HU/RxKhD4xG2J8liKrTh9iCoKdfp3csE3nRg4GcqSMd56zKrp9J6RtChH0rnU2zdA5KiA9IOOsAzjO2mE7lB02jFRQJujLh/kNZeg2Utg3J3AJxC9wezjA571aki9zsAs3zK+wxbpZGWUA63zAaMQ7ND9KtJmbepAwrLUOk0HHiQdsnHUAx1nosN+JI0chXfWOfot4UPC124+SRh5H928mSSPNB9kH77KwfvVa7ob5qA1x83t7fkKIpmszyp9pSpjLKAWrUKQb6WkgXJm2XVuQfNZZB3CctZtYGqZ4dFd0577/J+mW7qFXRrmWEoKGKGJTWo0tQPLdDnQhemaFabsgNkhLrdt4G6L0bTfxdSce/T1WVycqfaA9fMrVzjqA46zfleHhxKcHGZ/sxFPv7ufayDxwo6bjYeX3E0urHJd8ZXZjY2/mRv9JGnuxDJEoAyA7dt96AJR3tERPCvom0WT8489Xwe8BGWcdwHHW72Q/BjnAkwR87eg9FOApUv0dJvtSm3X1u30sjlMmI2KyVE8WwnXyZf6xH11RqduAOxaxbm70DiGgMYitezdrJQ1XlCOOLgKC/vW+zv47a2e9nW/BWe8978k8vUTDaKeLcMutuvc339FXkRsUdAo3C5uZT/K20mkiwtu+563pnw+9EnqKLmLbYedu4p5x3DRd/scEr4m5EShXpM+HCZcnYDbQ1zLPvjvrMBxnfYaCuNxsd91Jekyht8h3ugFi48aXD+LQy2Utzlz8l4hNxztAtSo+ZKxJGpogBlRZ0Z/bApsCRE9zjHiYjbMO4Djrr8/Ra6O/oh6mSIbZGou0INMICquHhW87JVvyAD8A433ZHi9/NoSAc1d0vKM5yk0NkRu01e3leOiOYgDngIyzDuA462PP0omoLx6wHSmcHhn79d9pJorGO+PNv62l9QN3B6UItCtDR5Sb5XI7Z++W9XQjKZfubTQuOXvzrAM4zvrsDhdnhOI6VsoICNspW3uP7TCOnfVzsCCEnWNslgOeh7kP8kFbLMvQcASjuQuADyg+6wCOs75iS21sOlgcW+xO0qOTgbEjMD0A43PqPHbZiNgQNqfRhvskzVayGJk5meDz7NGzDuA46zswHjs0dBqiuNhonc3NUjRlvz12wa+btvveFltVaFgPgIhd9PdqG87MeX7SZx3Acda30HeYAMTNSyiRd+DEnyv3yb9Eeq+Jiuv/z0/8c7NwYJ/mmkHxAk6Y6HOQ3Ix8OJqTKbUdo3j25lkHcJx1DvvmMAZNorEZc54k+8JJgGTR5OcA/0aul+7hLbqHHL1RGfkdluOJfZ7nJ3nWARxnnbUxfhEaEOY6mIYQtYwsg3/9/hzm39Nqq9gPUWevrKj5jmj8sy/POoDjrLN+l/ZD0N9PxKPhgIozPjn7UbBw9XCEEmY8f8tunD151gEcZ531a8OcUhz4u8mkJ+TorD8Fkt3Y8nSyXA4APusAjrPO+gOU9qboL06K4lmfwK0VZ1xy1gEcZ531DXQi5ztz1p8AyX/z/Z111llnnfXBbpNnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWedddZZZ5111llnnXXWWWd9svX/AqDjyetqMbgPAAAAAElFTkSuQmCC';
const chaveRosto = r => r.rosto + (corRGB(r.pele)[0] < .35 ? "e" : "c");
let rostoChave = "";
function desenharRosto(r = roupa){
  rostoChave = chaveRosto(r);
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.lineJoin = x.lineCap = 'round';
  const forma = (desenho, cor) => { x.beginPath(); desenho(); x.fillStyle = cor; x.fill(); };
  if(r.rosto === 'meu'){
    /* só os olhos brancos brilhando (imagem enviada), sem boca */
    const k = 140/341; /* distância entre os olhos na textura / na imagem */
    if(olhos.complete && olhos.naturalWidth) x.drawImage(olhos, 256 - (767.5-228)*k, 218 - (516-80)*k, 1080*k, 872*k);
  }else{
    const escuro = corRGB(r.pele)[0] < .35, cor = escuro ? '#fff' : '#0d0d0f';
    for(const ex of [200,312]) forma(() => x.ellipse(ex,205,15,34,0,0,Math.PI*2), cor);
    x.strokeStyle = cor; x.lineWidth = 17; x.beginPath(); x.moveTo(165,310); x.quadraticCurveTo(256,410,347,310); x.stroke();
  }
  gl.bindTexture(gl.TEXTURE_2D, texturaRosto);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}

function iniciar3d(){
  if(programa || !gl) return;
  const feito = (tipo, codigo) => { const s = gl.createShader(tipo); gl.shaderSource(s, codigo); gl.compileShader(s); return s; };
  programa = gl.createProgram();
  gl.attachShader(programa, feito(gl.VERTEX_SHADER, \`attribute vec3 p,n;attribute vec2 uv;uniform mat4 vp,mo;varying vec3 vn,lp,vo,op;varying vec2 vuv;
    void main(){vuv=uv;vo=n;op=p;vec4 w=mo*vec4(p,1.);vn=(mo*vec4(n,0.)).xyz;lp=w.xyz;gl_Position=vp*w;}\`));
  gl.attachShader(programa, feito(gl.FRAGMENT_SHADER, \`precision mediump float;uniform vec3 cor,olho,luz;uniform sampler2D tx,sk;uniform float face,usk;uniform vec4 fg;varying vec3 vn,lp,vo,op;varying vec2 vuv;
    void main(){vec3 n=normalize(vn),v=normalize(olho-lp);if(dot(n,v)<-.15)n=-n;
      vec3 c=usk>.5?texture2D(sk,vuv).rgb:cor;float d=max(dot(n,luz),0.),h=n.y*.5+.5;
      vec3 r=c*(.5+.22*h+.38*d)+vec3(.20)*pow(1.-max(dot(n,v),0.),3.)+vec3(.10)*pow(max(dot(n,normalize(luz+v)),0.),18.);
      if(face>.5&&vo.z<-.15){vec4 t=texture2D(tx,vec2(.5-op.x/1.2,.5-(op.y-1.5)/1.2));r=r*(1.-t.a)+t.rgb;}
      r=mix(r,fg.rgb,fg.a*clamp((length(olho-lp)-30.)/190.,0.,1.));gl_FragColor=vec4(r,1.);}\`));
  gl.linkProgram(programa);
  gl.useProgram(programa);
  texturaRosto = gl.createTexture();
  gl.uniform1i(gl.getUniformLocation(programa,'tx'), 0); gl.uniform1i(gl.getUniformLocation(programa,'sk'), 1);
  const txS = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, txS);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128,128,128,255]));
  gl.activeTexture(gl.TEXTURE0);
  const imgS = new Image();
  imgS.onload = () => {
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, txS);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imgS);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    if(typeof desenhar === 'function') desenhar();
  };
  imgS.src = TEX_SKIN;
  montarCorpo(); montarChapeu(); montarEspada(); montarAbobora(); desenharRosto();
}

/* desenha o personagem; "foco" serve para as miniaturas */
function pintar(w, h, o){
  gl.viewport(0,0,w,h); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  const prop = w/h, t = Math.tan(35*Math.PI/360);
  const dist = Math.max(o.altura/2/t, o.largura/2/(t*prop));
  const ax = o.x || 0, alvo = [ax,o.meio,0], olho = [ax - Math.sin(o.giro)*dist, o.meio + dist*o.cima, -Math.cos(o.giro)*dist];
  const z = uni(sub(olho,alvo)), x = uni(vet([0,1,0],z)), y = vet(z,x), f = 1/t, perto = .1, longe = 200;
  const A = (longe+perto)/(perto-longe), B = 2*longe*perto/(perto-longe);
  const tx = -ponto(x,olho), ty = -ponto(y,olho), tz = -ponto(z,olho);
  const VP = [
    f/prop*x[0], f*y[0], A*z[0], -z[0],  f/prop*x[1], f*y[1], A*z[1], -z[1],
    f/prop*x[2], f*y[2], A*z[2], -z[2],  f/prop*tx, f*ty, A*tz+B, -tz];
  gl.uniformMatrix4fv(gl.getUniformLocation(programa,'vp'), false, VP);
  const U = n => gl.getUniformLocation(programa, n);
  gl.uniform3fv(U('olho'), olho); gl.uniform4fv(U('fg'), [0,0,0,0]);
  gl.uniform3fv(U('luz'), uni([z[0] + x[0]*.5, .9, z[2] + x[2]*.5]));
  const um = (m, cor, face, mo) => {
    ligaUV(m); gl.uniformMatrix4fv(U('mo'), false, mo || ID);
    [['p',m.p],['n',m.n]].forEach(([nome,b]) => { const a = gl.getAttribLocation(programa,nome); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,3,gl.FLOAT,false,0,0); });
    gl.uniform3fv(U('cor'), corRGB(cor)); gl.uniform1f(U('face'), face ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, m.total);
  };
  if(!o.soChapeu && !o.soEspada && !o.soAbobora && skinOn()) desenharSkin(um, null, SKIN.pose(0,0,0,0));
  else if(!o.soChapeu && !o.soEspada && !o.soAbobora){
    um(partes.torso, roupa.camiseta); if(!roupa.abobora) um(partes.cabeca, roupa.pele, true);
    um(partes.bracoD, roupa.pele, false, roupa.espada ? BRACO : null); um(partes.bracoE, roupa.pele);
    um(partes.pernaD, roupa.calca); um(partes.pernaE, roupa.calca);
  }
  if(o.soChapeu || roupa.chapeu) chapeu.forEach(([m,cor]) => um(m, cor));
  if(o.soEspada || roupa.espada){ espada.forEach(([m,cor]) => um(m, cor)); desenharFogo(VP, x, y); }
  if(o.soAbobora || roupa.abobora) desenharAbobora(VP, { olho, luz:uni([z[0] + x[0]*.5, .9, z[2] + x[2]*.5]), rx:x, ry:y }, ABM);
}
const corpoInteiro = () => roupa.abobora ? { giro, meio:1.5, altura:10.6, largura:6.6, cima:.08 } : roupa.espada ? { giro, meio:.9, altura:8.6, largura:5.6, cima:.08 } : { giro, meio:.02, altura:7, largura:4.7, cima:.08 };

function desenhar(){
  if(atual !== 'catalogo' || !programa) return;
  const r = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(tela3d.clientWidth*r)), h = Math.max(1, Math.round(tela3d.clientHeight*r));
  if(tela3d.width !== w || tela3d.height !== h){ tela3d.width = w; tela3d.height = h; }
  pintar(w, h, corpoInteiro());
}
function miniatura(opcoes, troca){
  const antes = roupa;
  roupa = Object.assign(padrao(), troca); desenharRosto();
  tela3d.width = tela3d.height = 220;
  pintar(220, 220, opcoes);
  const url = tela3d.toDataURL();
  roupa = antes; desenharRosto();
  return url;
}
if(window.ResizeObserver) new ResizeObserver(() => desenhar()).observe(tela3d);

/* arrastar para girar o personagem (ele fica parado) */
let xAntes = null;
tela3d.addEventListener('pointerdown', e => { xAntes = e.clientX; tela3d.setPointerCapture(e.pointerId); });
tela3d.addEventListener('pointermove', e => { if(xAntes === null) return; giro -= (e.clientX - xAntes)*.012; xAntes = e.clientX; desenhar(); });
['pointerup','pointercancel'].forEach(n => tela3d.addEventListener(n, () => xAntes = null));
tela3d.addEventListener('keydown', e => { if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){ giro += e.key === 'ArrowLeft' ? .25 : -.25; desenhar(); } });

/* ---------- itens ---------- */
let fotos = {};
function salvarRoupa(){
  if(!usuario) return;
  try{ localStorage.setItem('tornex_roupa_' + chave(usuario.nick), JSON.stringify(roupa)); }catch(e){}
  memoriaRoupa[chave(usuario.nick)] = {...roupa};
}
const memoriaRoupa = {};
function carregarRoupa(){
  let salva = memoriaRoupa[chave(usuario.nick)];
  try{ salva = JSON.parse(localStorage.getItem('tornex_roupa_' + chave(usuario.nick))) || salva; }catch(e){}
  roupa = Object.assign(padrao(), salva);
  if(!dono()){ if(roupa.rosto === 'meu') roupa.rosto = 'sorriso'; roupa.chapeu = false; roupa.abobora = false; }
}
function vestir(troca){
  Object.assign(roupa, troca);
  desenharRosto(); salvarRoupa(); listar(); desenhar();
}
function cartao(nome, marcado, aoTocar, foto, cor){
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'item'; b.setAttribute('aria-pressed', marcado);
  const v = document.createElement(foto ? 'img' : 'i');
  if(foto){ v.src = foto; v.alt = ''; } else v.style.background = cor;
  const t = document.createElement('span'); t.textContent = nome;
  b.append(v, t); b.addEventListener('click', aoTocar);
  return b;
}
function listar(){
  const lista = $('#itens'), focado = [...lista.querySelectorAll('.item')].indexOf(document.activeElement);
  lista.textContent = '';
  $('#subabas').hidden = aba !== 'acessorios';
  const titulo = t => { const h = document.createElement('h3'); h.textContent = t; lista.appendChild(h); };
  const grade = cartoes => { const d = document.createElement('div'); d.className = 'grade'; d.append(...cartoes); lista.appendChild(d); };
  const cores = (lst, campo) => grade(lst.map(([n,c]) => cartao(n, roupa[campo] === c, () => vestir({[campo]:c}), null, c)));
  if(aba === 'avatares'){
    const meu = padrao(), igual = ['pele','camiseta','calca','rosto'].every(k => roupa[k] === meu[k]);
    grade([cartao('Meu avatar', igual, () => vestir({...meu, chapeu:roupa.chapeu, espada:roupa.espada, abobora:roupa.abobora}), fotos.avatar)]);
  }else if(aba === 'corpo'){
    titulo('Rosto');
    const rostos = [cartao('Sorriso', roupa.rosto === 'sorriso', () => vestir({rosto:'sorriso'}), fotos.sorriso)];
    if(dono()) rostos.unshift(cartao('Olhos brilhantes', roupa.rosto === 'meu', () => vestir({rosto:'meu'}), fotos.meu));
    grade(rostos);
    titulo('Cor da pele'); cores(PELES, 'pele');
  }else if(aba === 'roupas'){
    titulo('Camisetas'); cores(CAMISETAS, 'camiseta');
    titulo('Calças'); cores(CALCAS, 'calca');
  }else if(aba === 'loja'){
    const d = document.createElement('p'); d.className = 'vazio'; d.textContent = 'A loja chega em breve.'; lista.appendChild(d);
  }else{
    const aviso = t => { const d = document.createElement('p'); d.textContent = t; lista.appendChild(d); };
    if(subaba === 'cabeca'){
      if(dono()) grade([cartao('Capacete branco', roupa.chapeu, () => vestir({chapeu:!roupa.chapeu, abobora:false}), fotos.chapeu), cartao('Abóbora Azul', roupa.abobora, () => vestir({abobora:!roupa.abobora, chapeu:false}), fotos.abobora)]);
      else aviso('Os acessórios de cabeça são só para os donos do jogo por enquanto.');
    }else if(subaba === 'maos'){
      grade([cartao('Espada do Fogo Branco', roupa.espada, () => vestir({espada:!roupa.espada}), fotos.espada)]);
    }else aviso('Nenhum item aqui ainda.');
  }
  if(focado >= 0) lista.querySelectorAll('.item')[focado]?.focus({preventScroll:true});
}
$$('#subabas button').forEach(b => b.addEventListener('click', () => {
  subaba = b.dataset.sub;
  $$('#subabas button').forEach(o => o.setAttribute('aria-pressed', o === b));
  listar(); $('#itens').scrollTop = 0;
}));
$$('#abas button').forEach(b => b.addEventListener('click', () => {
  aba = b.dataset.aba;
  $$('#abas button').forEach(o => o.setAttribute('aria-selected', o === b));
  b.scrollIntoView({inline:'nearest', block:'nearest'});
  listar(); $('#itens').scrollTop = 0;
}));

/* ---------- quadrado que sobe e desce ---------- */
const folha = $('#folha'), puxador = $('#puxador');
let altura = .5, inicio = null;
const limites = () => { const t = $('#catalogo').clientHeight; return [Math.min(.4, 112/t), .5, .82]; };
function porAltura(a){
  const l = limites(); altura = Math.max(l[0], Math.min(l[2], a));
  folha.style.height = altura*100 + '%';
}
puxador.addEventListener('pointerdown', e => {
  inicio = { y:e.clientY, a:altura, moveu:false };
  puxador.setPointerCapture(e.pointerId); folha.classList.add('arrastando');
});
puxador.addEventListener('pointermove', e => {
  if(!inicio) return;
  if(Math.abs(e.clientY - inicio.y) > 5) inicio.moveu = true;
  porAltura(inicio.a + (inicio.y - e.clientY) / $('#catalogo').clientHeight);
});
function soltar(){
  if(!inicio) return;
  const l = limites(); folha.classList.remove('arrastando');
  if(!inicio.moveu) porAltura(altura > .65 ? l[0] : altura > .35 ? l[2] : l[1]);
  else porAltura(l.reduce((m,v) => Math.abs(v-altura) < Math.abs(m-altura) ? v : m));
  inicio = null;
}
puxador.addEventListener('pointerup', soltar);
puxador.addEventListener('pointercancel', soltar);
puxador.addEventListener('keydown', e => {
  const l = limites(), i = l.indexOf(l.reduce((m,v) => Math.abs(v-altura) < Math.abs(m-altura) ? v : m));
  if(e.key === 'ArrowUp' || e.key === 'ArrowDown'){ e.preventDefault(); porAltura(l[Math.max(0, Math.min(2, i + (e.key === 'ArrowUp' ? 1 : -1)))]); }
  if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); porAltura(l[(i+1)%3]); }
});

let ult = 0;
function animar(agora){
  const dt = Math.min((agora - ult)/1000, .05); ult = agora;
  if(atual === 'catalogo' && programa && (roupa.espada || roupa.abobora)){ if(roupa.espada) atualizaFogo(dt); desenhar(); }
  requestAnimationFrame(animar);
}
requestAnimationFrame(animar);

$('#abrirCatalogo').addEventListener('click', () => {
  irPara('catalogo');
  porAltura(.5);
  iniciar3d();
  if(!programa){ $('#itens').textContent = 'Este aparelho não conseguiu abrir o personagem 3D.'; return; }
  if(!fotos.avatar){
    const rosto = { giro:0, meio:1.45, altura:1.7, largura:1.7, cima:0 };
    fotos = {
      avatar: miniatura({ giro:.35, meio:-.45, altura:5.6, largura:4.4, cima:.08 }, {}),
      meu: miniatura(rosto, {rosto:'meu'}),
      sorriso: miniatura(rosto, {rosto:'sorriso'}),
      chapeu: miniatura({ giro:.6, meio:2.35, altura:1.45, largura:1.9, cima:.3, soChapeu:true }, {}),
      abobora: miniatura({ giro:0, meio:2.6, altura:6.2, largura:4.8, cima:.1, soAbobora:true }, {abobora:true}),
      espada: miniatura({ giro:.5, x:1.5, meio:2.8, altura:5.8, largura:3.4, cima:.05, soEspada:true }, {espada:true})
    };
  }
  listar(); desenhar();
});
$('#fecharCatalogo').addEventListener('click', () => irPara('principal'));

/* ================= mapa Baseplate ================= */
const FOTO = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const q = g.createLinearGradient(0,0,0,512); q.addColorStop(0,'#2f80ed'); q.addColorStop(.5,'#8cc8f8'); q.addColorStop(.6,'#cfeaff');
  g.fillStyle = q; g.fillRect(0,0,512,512);
  g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(390,105,34,0,7); g.fill();
  g.fillStyle = '#62676d'; g.fillRect(0,300,512,212);
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2;
  for(let i = -9; i <= 9; i++){ g.beginPath(); g.moveTo(256 + i*16,300); g.lineTo(256 + i*110,512); g.stroke(); }
  for(let k = 1; k <= 6; k++){ const y = 300 + k*k*5.9; g.beginPath(); g.moveTo(0,y); g.lineTo(512,y); g.stroke(); }
  const b = (cor,x,y,w,h) => { g.fillStyle = cor; g.fillRect(x,y,w,h); };
  b('#1c2b3f',228,420,24,48); b('#1c2b3f',260,420,24,48); b('#2d4a6b',222,350,68,74);
  b('#f0c3a0',196,350,24,74); b('#f0c3a0',292,350,24,74); b('#f0c3a0',228,298,56,54);
  b('#0b0f0d',240,316,10,10); b('#0b0f0d',262,316,10,10);
  return c.toDataURL();
})();
$$('#fotoMapa,#fotoMapa2,#cargaFoto').forEach(i => i.src = FOTO);
$('#cargaFundo').style.backgroundImage = 'url(' + FOTO + ')';
const abrirFolha = on => { $('#fundoMapa').classList.toggle('aberto', on); $('#folhaMapa').classList.toggle('aberto', on); };
$('#cartaoMapa').addEventListener('click', () => abrirFolha(true));
$('#fundoMapa').addEventListener('click', () => abrirFolha(false));
let tCarga = [];
$('#jogar').addEventListener('click', () => {
  abrirFolha(false); irPara('carga');
  const barra = $('#cargaBarra i'); barra.style.animation = 'none'; void barra.offsetWidth; barra.style.animation = '';
  $('#fecharCarga').hidden = true;
  tCarga = [setTimeout(() => { $('#fecharCarga').hidden = false; }, 4000), setTimeout(entrarJogo, 7000)];
});
$('#fecharCarga').addEventListener('click', () => { tCarga.forEach(clearTimeout); irPara('principal'); });

/* ---------- matrizes ---------- */
const m4 = (a,b) => { const r = []; for(let c = 0; c < 4; c++) for(let l = 0; l < 4; l++){ let t = 0; for(let k = 0; k < 4; k++) t += a[k*4+l]*b[c*4+k]; r[c*4+l] = t; } return r; };
const t4 = (x,y,z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
const ry4 = a => { const c = Math.cos(a), n = Math.sin(a); return [c,0,-n,0, 0,1,0,0, n,0,c,0, 0,0,0,1]; };
const rx4 = a => { const c = Math.cos(a), n = Math.sin(a); return [1,0,0,0, 0,c,n,0, 0,-n,c,0, 0,0,0,1]; };
const em4 = (pv,a) => m4(t4(...pv), m4(rx4(a), t4(-pv[0],-pv[1],-pv[2])));
const ap4 = (m,p) => [0,1,2].map(i => m[i]*p[0] + m[4+i]*p[1] + m[8+i]*p[2] + m[12+i]);

/* ---------- mundo: baseplate ---------- */
let mundo = null;
function montarMundo(){
  if(mundo) return;
  const H = 256, T = 8, A = {p:[],n:[]}, B = {p:[],n:[]};
  for(let i = -H; i < H; i += T) for(let j = -H; j < H; j += T){
    const m = ((i + j)/T & 1) ? A : B;
    [[i,0,j],[i+T,0,j],[i+T,0,j+T],[i,0,j],[i+T,0,j+T],[i,0,j+T]].forEach(q => { m.p.push(...q); m.n.push(0,1,0); });
  }
  mundo = [[malha(A.p,A.n), '#6f747a'], [malha(B.p,B.n), '#62676d']];
}
const UL = n => gl.getUniformLocation(programa, n);
function um2(m, cor, face, mo){
  [['p',m.p],['n',m.n]].forEach(([nome,b]) => { const a = gl.getAttribLocation(programa,nome); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,3,gl.FLOAT,false,0,0); });
  ligaUV(m); gl.uniformMatrix4fv(UL('mo'), false, mo || ID); gl.uniform3fv(UL('cor'), corRGB(cor)); gl.uniform1f(UL('face'), face ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, m.total);
}

/* ---------- jogador ---------- */
const ESPADA_NO_JOGO = false; /* true = mostrar a espada também dentro do jogo */
const J = { x:0, y:0, z:0, vy:0, yaw:0, ph:0, amp:0 }, C = { y:0, p:.35 };
let pausado = false, pedePulo = false, rodando = false, ultJ = 0;
const mov = { x:0, y:0 }, teclas = {};
function nascer(){ Object.assign(J, { x:(Math.random() - .5)*8, y:0, z:(Math.random() - .5)*8, vy:0, yaw:0, ph:0, amp:0 }); Object.assign(PW, { w:0, j:0, t:0 }); C.y = 0; C.p = .35; }

function passo(dt){
  if(pausado) return;
  let mx = mov.x + ((teclas.d || teclas.arrowright) ? 1 : 0) - ((teclas.a || teclas.arrowleft) ? 1 : 0);
  let my = mov.y + ((teclas.w || teclas.arrowup) ? 1 : 0) - ((teclas.s || teclas.arrowdown) ? 1 : 0);
  const len = Math.hypot(mx,my); if(len > 1){ mx /= len; my /= len; }
  const dx = -Math.sin(C.y)*my + Math.cos(C.y)*mx, dz = -Math.cos(C.y)*my - Math.sin(C.y)*mx, m = Math.min(1, len);
  if(m > .05){
    J.x = Math.max(-248, Math.min(248, J.x + dx*14*dt)); J.z = Math.max(-248, Math.min(248, J.z + dz*14*dt));
    const a = Math.atan2(-dx, -dz); let d = ((a - J.yaw + Math.PI*3) % (Math.PI*2)) - Math.PI;
    J.yaw += d*Math.min(1, dt*14);
  }
  J.amp += ((m > .05 ? m : 0) - J.amp)*Math.min(1, dt*10);
  J.ph += dt*11*Math.max(.3, J.amp);
  if(pedePulo && J.y <= 0){ J.vy = 24; }
  pedePulo = false;
  J.vy -= 65*dt; J.y += J.vy*dt;
  if(J.y <= 0){ J.y = 0; J.vy = 0; }
  const ap = (v,t) => t > v ? Math.min(v + dt*6, t) : Math.max(v - dt*6, t);
  PW.w = ap(PW.w, J.y <= 0 && J.amp > .1 ? 1 : 0); PW.j = ap(PW.j, J.y > 0 ? 1 : 0);
  PW.t = (PW.t + dt*(14*J.amp/16)*11.5) % SKIN.N;
}

/* desenha uma pessoa (eu ou outro jogador) com a roupa dela */
function pessoa(r, E, W, VP, olho, x, y, d){
  const base = m4(t4(E.x, E.y + 3, E.z), ry4(E.yaw));
  const P = SKIN.pose(W.w, W.j, W.t, .14 + .66*Math.max(0, Math.min(1, (24 - E.vy)/48)));
  if(skinOn(r, d)) desenharSkin(um2, base, P);
  else{
    if(chaveRosto(r) !== rostoChave) desenharRosto(r);
    const peca = (k, cor, face) => um2(partes[k], cor, face, m4(base, m4(P[k], t4(...CENTRO_K[k].map(v => -v)))));
    peca('torso', r.camiseta, false); if(!r.abobora) peca('cabeca', r.pele, true);
    peca('pernaD', r.calca, false); peca('pernaE', r.calca, false);
    peca('bracoD', r.pele, false); peca('bracoE', r.pele, false);
  }
  if(r.chapeu){ const bh = m4(base, m4(P.cabeca, t4(0,-1.5,0))); chapeu.forEach(([m,c]) => um2(m,c,false,bh)); }
  if(r.abobora){ const bh = m4(base, m4(P.cabeca, t4(0,-1.5,0))); desenharAbobora(VP, { olho, luz:uni([-.4,.85,.3]), rx:x, ry:y }, m4(bh, ABM)); }
  if(ESPADA_NO_JOGO && r.espada){ espada.forEach(([m,c]) => um2(m,c,false,base)); desenharFogo(VP, x, y, q => ap4(base,q)); }
}
function renderJogo(){
  const r = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(tela3d.clientWidth*r)), h = Math.max(1, Math.round(tela3d.clientHeight*r));
  if(tela3d.width !== w || tela3d.height !== h){ tela3d.width = w; tela3d.height = h; }
  gl.useProgram(programa);
  gl.viewport(0,0,w,h); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  const prop = w/h, t = Math.tan(27.5*Math.PI/180), D = 14;
  const alvo = [J.x, J.y*.5 + 3.4, J.z], olho = [alvo[0] + Math.sin(C.y)*Math.cos(C.p)*D, alvo[1] + Math.sin(C.p)*D, alvo[2] + Math.cos(C.y)*Math.cos(C.p)*D];
  const z = uni(sub(olho,alvo)), x = uni(vet([0,1,0],z)), y = vet(z,x), f = 1/t, perto = .5, longe = 500;
  const A = (longe+perto)/(perto-longe), B = 2*longe*perto/(perto-longe);
  const tx = -ponto(x,olho), ty = -ponto(y,olho), tz = -ponto(z,olho);
  const VP = [f/prop*x[0], f*y[0], A*z[0], -z[0],  f/prop*x[1], f*y[1], A*z[1], -z[1],
              f/prop*x[2], f*y[2], A*z[2], -z[2],  f/prop*tx, f*ty, A*tz+B, -tz];
  gl.uniformMatrix4fv(UL('vp'), false, VP);
  gl.uniform3fv(UL('olho'), olho); gl.uniform3fv(UL('luz'), uni([-.4,.85,.3])); gl.uniform4fv(UL('fg'), [.81,.92,1,1]);
  mundo.forEach(([m,c]) => um2(m,c));
  pessoa(roupa, J, PW, VP, olho, x, y, dono());
  for(const r of R.values()) pessoa(r.roupa, r, r.pw, VP, olho, x, y, r.dono);
  etiquetas(VP);
}
function loopJogo(agora){
  if(atual !== 'partida'){ rodando = false; return; }
  const dt = Math.min((agora - ultJ)/1000, .05); ultJ = agora;
  passo(dt); atualizaRemotos(dt); if(ESPADA_NO_JOGO && roupa.espada) atualizaFogo(dt); renderJogo();
  requestAnimationFrame(loopJogo);
}
function entrarJogo(){
  iniciar3d();
  if(!programa){ avisar('Este aparelho não conseguiu abrir o 3D'); irPara('principal'); return; }
  montarMundo(); desenharRosto(); nascer(); pausado = false; conectar();
  $('#partida').prepend(tela3d);
  irPara('partida');
  if(!rodando){ rodando = true; ultJ = performance.now(); requestAnimationFrame(loopJogo); }
}

/* ---------- controles: joystick flutuante, câmera, pulo ---------- */
const parte = $('#partida'), joyBase = $('#joyBase'), knob = $('#joyKnob');
let joy = null, cam = null;
parte.addEventListener('pointerdown', e => {
  if(pausado || e.target.closest('button,.vidro')) return;
  const r = parte.getBoundingClientRect();
  if(e.clientX - r.left < r.width/2 && !joy){
    joy = { id:e.pointerId, x:e.clientX, y:e.clientY };
    Object.assign(joyBase.style, { display:'block', left:(e.clientX - r.left) + 'px', top:(e.clientY - r.top) + 'px' });
    knob.style.transform = '';
  }else if(e.clientX - r.left >= r.width/2 && !cam) cam = { id:e.pointerId, x:e.clientX, y:e.clientY };
  else return;
  parte.setPointerCapture(e.pointerId);
});
parte.addEventListener('pointermove', e => {
  if(joy && e.pointerId === joy.id){
    let dx = e.clientX - joy.x, dy = e.clientY - joy.y; const l = Math.hypot(dx,dy), R = 50;
    if(l > R){ dx *= R/l; dy *= R/l; }
    mov.x = dx/R; mov.y = -dy/R; knob.style.transform = \`translate(\${dx}px,\${dy}px)\`;
  }else if(cam && e.pointerId === cam.id){
    C.y -= (e.clientX - cam.x)*.008; C.p = Math.max(.08, Math.min(1.1, C.p + (e.clientY - cam.y)*.005)); cam.x = e.clientX; cam.y = e.clientY;
  }
});
const soltarDedo = e => {
  if(joy && e.pointerId === joy.id){ joy = null; mov.x = mov.y = 0; joyBase.style.display = 'none'; }
  if(cam && e.pointerId === cam.id) cam = null;
};
['pointerup','pointercancel'].forEach(n => parte.addEventListener(n, soltarDedo));
$('#btnPulo').addEventListener('pointerdown', e => { e.stopPropagation(); pedePulo = true; });
addEventListener('keydown', e => { if(atual !== 'partida') return; const k = e.key.toLowerCase(); if(k === ' '){ pedePulo = true; e.preventDefault(); } teclas[k] = true; });
addEventListener('keyup', e => { teclas[e.key.toLowerCase()] = false; });

/* ---------- menu, sair e amigos ---------- */
const mostrar = (sel, on) => { $(sel).hidden = !on; };
let pedido = false;
function fotoJogador(){ iniciar3d(); return miniatura({ giro:.35, meio:1.3, altura:4.2, largura:3.4, cima:.05 }, {...roupa, espada:false}); }
$('#btnMenu').addEventListener('click', () => {
  pausado = true; mov.x = mov.y = 0;
  const foto = fotoJogador();
  $('#perfilFoto').src = foto; $('#notifFoto').src = foto;
  $('#perfilNick').textContent = usuario.nick;
  $('#perfilArroba').textContent = '@' + usuario.nick.toLowerCase().replace(/\\s+/g, '');
  mostrar('#pausa', true);
});
function sairJogo(){
  mostrar('#pausa', false); mostrar('#confirma', false); mostrar('#notif', false);
  pausado = false; desconectar(); desenharRosto();
  $('#palco').prepend(tela3d);
  irPara('principal');
}
$$('[data-p]').forEach(b => b.addEventListener('click', () => {
  const a = b.dataset.p;
  if(a === 'cont'){ mostrar('#pausa', false); pausado = false; }
  else if(a === 'regen'){ nascer(); mostrar('#pausa', false); pausado = false; }
  else{ mostrar('#pausa', false); mostrar('#confirma', true); }
}));
$$('[data-c]').forEach(b => b.addEventListener('click', () => {
  mostrar('#confirma', false);
  if(b.dataset.c === 'sim') sairJogo(); else mostrar('#pausa', true);
}));

/* ================= modo online ================= */
const R = new Map(), amigos = new Set(), enviados = new Set(), filaPedidos = [];
let ws = null, ultEnvio = 0, alvoPerfil = null, pedidoAtual = null, tentativa = 0;
const chaveAmigos = () => 'tornex_amigos_' + chave(usuario.nick);
function carregarAmigos(){ amigos.clear(); enviados.clear(); try{ JSON.parse(localStorage.getItem(chaveAmigos()) || '[]').forEach(n => amigos.add(n)); }catch(e){} }
function salvarAmigos(){ try{ localStorage.setItem(chaveAmigos(), JSON.stringify([...amigos])); }catch(e){} }
const arroba = n => '@' + n.toLowerCase().replace(/\\s+/g, '');
const enviar = o => { if(ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
function statusOnline(){ $('#statusOn').textContent = ws && ws.readyState === 1 ? 'Online · ' + (R.size + 1) + (R.size ? ' jogadores' : ' jogador') : (ws ? 'Conectando…' : 'Offline'); }
function conectar(){
  desconectar(); carregarAmigos();
  if(location.protocol === 'file:'){ $('#statusOn').textContent = 'Offline · abra pelo servidor (node server.js)'; return; }
  let meu;
  try{ meu = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); }catch(e){ ws = null; statusOnline(); return; }
  statusOnline();
  meu.onopen = () => { tentativa = 0; meu.send(JSON.stringify({ t:'oi', nick:usuario.nick, cargo:usuario.cargo || '', roupa })); statusOnline(); };
  meu.onmessage = ev => { if(ws !== meu) return; try{ receber(JSON.parse(ev.data)); }catch(e){} };
  meu.onclose = () => {
    if(ws !== meu) return;
    ws = null; R.clear(); limparEtiquetas(); statusOnline();
    if(atual === 'partida') setTimeout(() => { if(atual === 'partida' && !ws) conectar(); }, Math.min(1000*++tentativa, 6000));
  };
}
function desconectar(){ const w = ws; ws = null; if(w){ try{ w.close(); }catch(e){} } R.clear(); limparEtiquetas(); mostrar('#vizinho', false); alvoPerfil = null; }
const novoRemoto = j => R.set(j.id, { id:j.id, nick:j.nick, dono:!!j.cargo, cargo:j.cargo || '', roupa:Object.assign(padrao(), j.roupa), x:j.x, y:j.y, z:j.z, yaw:j.yaw, amp:0, vy:0, ax:j.x, ay:j.y, az:j.z, ayaw:j.yaw, aamp:0, pw:{ w:0, j:0, t:0 } });
const fotoDe = r => { iniciar3d(); return miniatura({ giro:.35, meio:1.3, altura:4.2, largura:3.4, cima:.05 }, {...r, espada:false}); };
function receber(m){
  if(m.t === 'lista'){ R.clear(); m.jogadores.forEach(novoRemoto); statusOnline(); }
  else if(m.t === 'entrou'){ novoRemoto(m.j); statusOnline(); }
  else if(m.t === 'saiu'){ R.delete(m.id); if(alvoPerfil === m.id){ mostrar('#vizinho', false); alvoPerfil = null; if(!pedidoAtual) pausado = false; } statusOnline(); }
  else if(m.t === 'est') m.e.forEach(([id,x,y,z,yaw,amp,vy]) => { const r = R.get(id); if(r) Object.assign(r, { ax:x, ay:y, az:z, ayaw:yaw, aamp:amp, vy }); });
  else if(m.t === 'pedido'){ filaPedidos.push(m); proximoPedido(); }
  else if(m.t === 'resp'){
    enviados.delete(chave(m.nick));
    if(m.ok){ amigos.add(chave(m.nick)); salvarAmigos(); avisar(m.nick + ' aceitou seu pedido. Agora vocês são amigos', true); }
    else avisar(m.nick + ' recusou seu pedido');
    estadoAmigo();
  }
}
function proximoPedido(){
  if(pedidoAtual || !filaPedidos.length) return;
  pedidoAtual = filaPedidos.shift();
  $('#notifFoto').src = fotoDe(pedidoAtual.roupa);
  $('#notifTexto').textContent = 'O jogador ' + pedidoAtual.nick + ' está querendo te adicionar';
  mostrar('#notif', true);
}
function responderPedido(ok){
  if(!pedidoAtual) return;
  enviar({ t:'resp', para:pedidoAtual.de, ok });
  if(ok){ amigos.add(chave(pedidoAtual.nick)); salvarAmigos(); avisar('Agora vocês são amigos', true); }
  pedidoAtual = null; mostrar('#notif', false); estadoAmigo(); proximoPedido();
}
$('#aceitar').addEventListener('click', () => responderPedido(true));
$('#recusar').addEventListener('click', () => responderPedido(false));

/* perfil de OUTRO jogador: só aqui existe o botão de adicionar (ninguém adiciona a si mesmo) */
function estadoAmigo(){
  const r = R.get(alvoPerfil), b = $('#vizAmigo'); if(!r) return;
  const k = chave(r.nick);
  b.hidden = k === chave(usuario.nick);
  b.disabled = amigos.has(k) || enviados.has(k);
  b.textContent = amigos.has(k) ? 'Amigos' : enviados.has(k) ? 'Pedido enviado' : 'Adicionar amigo';
}
function abrirPerfil(id){
  const r = R.get(id); if(!r || chave(r.nick) === chave(usuario.nick)) return;
  alvoPerfil = id; pausado = true; mov.x = mov.y = 0;
  $('#vizFoto').src = fotoDe(r.roupa); $('#vizNick').textContent = r.nick; $('#vizArroba').textContent = arroba(r.nick);
  estadoAmigo(); mostrar('#vizinho', true);
}
$('#vizAmigo').addEventListener('click', () => {
  const r = R.get(alvoPerfil); if(!r || chave(r.nick) === chave(usuario.nick)) return;
  enviar({ t:'pedir', para:r.id }); enviados.add(chave(r.nick)); estadoAmigo();
});
$('#vizFechar').addEventListener('click', () => { mostrar('#vizinho', false); alvoPerfil = null; pausado = false; });

/* outros jogadores: suaviza o movimento e anima andar/pular */
function atualizaRemotos(dt){
  const k = Math.min(1, dt*12), ap = (v,t) => t > v ? Math.min(v + dt*6, t) : Math.max(v - dt*6, t);
  for(const r of R.values()){
    r.x += (r.ax - r.x)*k; r.y += (r.ay - r.y)*k; r.z += (r.az - r.z)*k;
    r.yaw += (((r.ayaw - r.yaw + Math.PI*3) % (Math.PI*2)) - Math.PI)*k; r.amp += (r.aamp - r.amp)*k;
    const chao = r.y < .05;
    r.pw.w = ap(r.pw.w, chao && r.amp > .1 ? 1 : 0); r.pw.j = ap(r.pw.j, chao ? 0 : 1);
    r.pw.t = (r.pw.t + dt*(14*r.amp/16)*11.5) % SKIN.N;
  }
  const agora = performance.now();
  if(agora - ultEnvio > 66){ ultEnvio = agora; const q = v => Math.round(v*100)/100; enviar({ t:'p', x:q(J.x), y:q(J.y), z:q(J.z), yaw:q(J.yaw), amp:q(J.amp), vy:q(J.vy) }); }
}

/* nomes flutuando sobre os outros jogadores (toque no nome para abrir o perfil) */
const etq = new Map();
function limparEtiquetas(){ etq.forEach(e => e.remove()); etq.clear(); }
function etiquetas(VP){
  const W = parte.clientWidth, H = parte.clientHeight;
  for(const [id,e] of etq) if(id !== 'eu' && !R.has(id)){ e.remove(); etq.delete(id); }
  const eu = { id:'eu', nick:usuario.nick, cargo:usuario.cargo || '', roupa, x:J.x, y:J.y, z:J.z };
  for(const r of [eu, ...R.values()]){
    let e = etq.get(r.id);
    if(!e){ e = document.createElement('button'); e.type = 'button';
      if(r.cargo){ const t = document.createElement('i'); t.textContent = r.cargo; t.className = r.cargo === 'Dono' ? 'dn' : 'sd'; e.appendChild(t); }
      e.appendChild(document.createTextNode(r.nick));
      if(r.id === 'eu') e.style.pointerEvents = 'none'; else e.addEventListener('click', () => abrirPerfil(r.id)); $('#nomes').appendChild(e); etq.set(r.id, e); }
    const x = r.x, y = r.y + (r.roupa.abobora ? 7 : 5.8), z = r.z;
    const cw = VP[3]*x + VP[7]*y + VP[11]*z + VP[15];
    if(cw < 1 || cw > 90){ e.style.display = 'none'; continue; }
    e.style.display = 'block';
    e.style.left = ((VP[0]*x + VP[4]*y + VP[8]*z + VP[12])/cw*.5 + .5)*W + 'px';
    e.style.top = (.5 - (VP[1]*x + VP[5]*y + VP[9]*z + VP[13])/cw*.5)*H + 'px';
  }
}

</script>
</body>
</html>
`;
