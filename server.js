const http = require('http'), fs = require('fs'), path = require('path');
const env = { ...process.env };
const secretsFile = path.join(__dirname, 'cles.txt');
if (fs.existsSync(secretsFile)) {
  for (const l of fs.readFileSync(secretsFile, 'utf8').split(/\r?\n/)) {
    const i = l.indexOf('=');
    if (i > 0 && !l.trim().startsWith('#')) env[l.slice(0, i).trim()] ||= l.slice(i + 1).trim();
  }
}
const P = [
  ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'GEMINI'],
  ['groq', 'https://api.groq.com/openai/v1/chat/completions', 'GROQ'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions', 'OPENROUTER']
];
async function chat(req, res, b) {
  const messages = b.messages || [];
  if (!messages.length) throw Error('Écris un message pour commencer.');
  const image = Array.isArray(messages[messages.length - 1].content);
  const errors = [];
  for (const [name, url, k] of P) {
    if (!env[k + '_API_KEY'] || (b.model !== 'auto' && b.model !== name) || (image && name !== 'gemini')) continue;
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    let r;
    try {
      r = await fetch(url, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env[k + '_API_KEY'] }, body: JSON.stringify({ model: env[k + '_MODEL'], stream: true, messages: [{ role: 'system', content: b.system || 'Tu es SENCODE, un assistant utile. Réponds naturellement en français. Ne donne du code que si on te le demande.' }, ...messages] }) });
    } catch (e) { errors.push(name + ' injoignable'); continue; }
    if (!r.ok) { errors.push(name + ' : erreur ' + r.status + (r.status === 429 ? ' (quota atteint)' : '')); continue; }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Model': name });
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) if (l.startsWith('data:')) {
        try { const v = JSON.parse(l.slice(5)).choices?.[0]?.delta?.content; if (v) res.write(v); } catch {}
      }
    }
    return res.end();
  }
  throw Error(errors.join(', ') || 'Aucune clé API configurée dans les variables Render.');
}
const limits = new Map();
http.createServer((req, res) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').toString().split(',')[0].trim();
  const now = Date.now(), entry = limits.get(ip) || { start: now, count: 0 };
  if (now - entry.start > 600000) { entry.start = now; entry.count = 0; }
  if (req.method === 'POST' && req.url === '/api/chat') {
    entry.count++; limits.set(ip, entry);
    if (entry.count > 15) return res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Limite temporaire atteinte. Réessaie dans quelques minutes.');
  }
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(__dirname, 'public/index.html')));
  }
  if (req.method !== 'POST' || req.url !== '/api/chat' || !req.headers['content-type']?.includes('application/json')) return res.writeHead(404).end();
  let data = [], size = 0;
  req.on('data', c => { size += c.length; if (size > 8e6) req.destroy(); else data.push(c); });
  req.on('end', async () => {
    try { await chat(req, res, JSON.parse(Buffer.concat(data))); }
    catch (e) { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(e.message); }
  });
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('SENCODE prêt sur le port ' + (process.env.PORT || 3000)));