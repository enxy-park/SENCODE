const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 3000);
const MAX_BODY = 12 * 1024 * 1024;
const providers = {
  gemini: { key: 'GEMINI_API_KEY', model: (process.env.GEMINI_MODEL && process.env.GEMINI_MODEL !== 'gemini-2.5-flash') ? process.env.GEMINI_MODEL : 'gemini-3.5-flash-lite' },
  groq: { key: 'GROQ_API_KEY', model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile' },
  openrouter: { key: 'OPENROUTER_API_KEY', model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free' }
};
const limits = new Map();
const MAX_MESSAGES = 24;
const MAX_MESSAGE_CHARS = 30000;
setInterval(() => { const cutoff=Date.now()-600000; for (const [ip,item] of limits) if (item.start<cutoff) limits.delete(ip); }, 600000).unref?.();

function send(res, status, body, type='application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function sseText(line) {
  if (!line.startsWith('data:')) return '';
  const raw = line.slice(5).trim();
  if (!raw || raw === '[DONE]') return '';
  try {
    const obj = JSON.parse(raw);
    return obj.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  } catch { return ''; }
}
async function streamGemini(messages, system, key, model, res, signal) {
  const contents = messages.map(m => {
    const parts = [];
    if (m.content) parts.push({ text: String(m.content) });
    for (const img of (m.images || [])) {
      if (img.data && /^image\/(png|jpeg|webp|gif)$/.test(img.mimeType || '')) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
    }
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(key);
  const response = await fetch(url, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.7, maxOutputTokens: 8192 } })
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error('Gemini HTTP ' + response.status + ' : ' + detail);
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) {
      const text = sseText(line);
      if (text) res.write(text);
    }
  }
  res.end();
}
async function streamCompatible(provider, messages, system, key, model, res, signal) {
  const base = provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
  const normalized = [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content || '' }))];
  const response = await fetch(base, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, ...(provider === 'openrouter' ? { 'HTTP-Referer': 'https://sencode.onrender.com', 'X-Title': 'SunuIA' } : {}) },
    body: JSON.stringify({ model, messages: normalized, stream: true, temperature: 0.7, max_tokens: 8192 })
  });
  if (!response.ok) throw new Error(provider + ' HTTP ' + response.status + ' : ' + (await response.text()).slice(0, 1000));
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      try { const text = JSON.parse(raw).choices?.[0]?.delta?.content; if (typeof text === 'string' && text) res.write(text); } catch {}
    }
  }
  res.end();
}
async function handleChat(req, res, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'Corps de requête invalide.' });
  const messages = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  if (!messages.length) return send(res, 400, { error: 'Écris un message pour commencer.' });
  if (messages.some(m => !m || !['user','assistant'].includes(m.role) || typeof m.content !== 'string' || m.content.length > MAX_MESSAGE_CHARS)) return send(res, 400, { error: 'Message invalide ou trop volumineux.' });
  const totalChars = messages.reduce((n,m)=>n+m.content.length,0);
  if (totalChars > 180000) return send(res, 413, { error: 'Conversation trop volumineuse. Réduis le contenu envoyé.' });
  const baseSystem = String(body.system || 'Tu es SunuIA, un assistant IA conversationnel, naturel, attentif et fiable. Réponds dans la langue et le registre de l’utilisateur, avec un ton chaleureux, clair et spontané. Tiens compte de l’historique, ne redemande pas les informations déjà données et pose une seule question si une précision est indispensable. Pour une demande simple, réponds simplement; pour un sujet complexe, structure la réponse sans multiplier les listes. Ne prétends jamais être humain ni avoir des émotions ou des souvenirs personnels. N’invente aucune information ou action. Les réponses ordinaires doivent être rédigées en langage naturel, jamais en code ou en JSON. Ne fournis du code que si l’utilisateur le demande ou si la tâche l’exige.').slice(0, 6000);
  const system = baseSystem + '\\n\\nRÈGLES DE QUALITÉ : réponds une seule fois. Ne duplique jamais une phrase, un paragraphe, une section ou la réponse entière. Ne répète pas la question. Vérifie la cohérence et supprime les répétitions avant de terminer. N'affirme pas qu'une technologie est présente sans preuve dans le contexte. Distingue faits vérifiés et hypothèses. Pour les tableaux, utilise une syntaxe Markdown standard sur plusieurs lignes avec en-tête et séparateur. Privilégie une réponse claire, naturelle et proportionnée.';
  const requested = body.model || 'auto';
  const order = requested === 'auto' ? ['gemini', 'groq', 'openrouter'] : [requested];
  const imagePresent = messages.some(m => Array.isArray(m.images) && m.images.length);
  const errors = [];
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  for (const name of order) {
    const p = providers[name];
    if (!p) continue;
    const key = process.env[p.key];
    if (!key) { errors.push(name + ' : clé absente'); continue; }
    if (imagePresent && name !== 'gemini') { errors.push(name + ' : images prises en charge par Gemini uniquement'); continue; }
    try {
      if (name === 'gemini') return await streamGemini(messages, system, key, p.model, res, controller.signal);
      return await streamCompatible(name, messages, system, key, p.model, res, controller.signal);
    } catch (e) {
      if (controller.signal.aborted) return;
      errors.push(e.message);
      console.error('[SunuIA provider]', name, e.message);
      if (res.headersSent) { if (!res.writableEnded) res.end(); return; }
    }
  }
  return send(res, 502, { error: errors.join('\n') || 'Aucun fournisseur IA configuré.' });
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return send(res, 200, { status: 'ok', version: '1.6', providers: Object.fromEntries(Object.entries(providers).map(([n,p]) => [n, Boolean(process.env[p.key])])) });
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    const now = Date.now(), item = limits.get(ip) || { start: now, count: 0 };
    if (now - item.start > 600000) { item.start = now; item.count = 0; }
    item.count++; limits.set(ip, item);
    if (item.count > 20) return send(res, 429, { error: 'Limite temporaire atteinte. Réessaie dans quelques minutes.' });
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (declaredLength > MAX_BODY) return send(res, 413, { error: 'Requête trop volumineuse. Limite : 12 Mo.' });
    let size = 0, chunks = [], tooLarge = false;
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { tooLarge = true; chunks = []; } else if (!tooLarge) chunks.push(chunk); });
    req.on('end', async () => {
      if (tooLarge) return send(res, 413, { error: 'Requête trop volumineuse. Limite : 12 Mo.' });
      try { await handleChat(req, res, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { console.error('[SunuIA]', e); if (!res.headersSent) send(res, e instanceof SyntaxError ? 400 : 500, { error: e instanceof SyntaxError ? 'JSON invalide.' : 'Erreur interne du serveur.' }); else if (!res.writableEnded) res.end(); }
    });
    return;
  }
  send(res, 404, { error: 'Route introuvable.' });
});
server.listen(PORT, '0.0.0.0', () => console.log('SunuIA 1.6 prêt sur le port ' + PORT));
