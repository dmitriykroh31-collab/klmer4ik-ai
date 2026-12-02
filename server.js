const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const PORT = process.env.PORT || 10000;
const API_KEY = process.env.AGNES_API_KEY;
const API_BASE = 'https://apihub.agnes-ai.com';
const PUBLIC_DIR = path.join(__dirname, 'public');

function send(res, code, data, type='application/json; charset=utf-8') {
  res.writeHead(code, {'Content-Type': type, 'Cache-Control':'no-store'});
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body='';
    req.on('data', chunk => { body += chunk; if (body.length > 150000) { reject(new Error('Request too large')); req.destroy(); }});
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); }});
    req.on('error', reject);
  });
}
function cleanError(text) {
  // Never return provider response headers or the secret key to the browser.
  return String(text || 'API request failed').replaceAll(API_KEY || '\u0000', '[hidden]').slice(0, 700);
}
async function apiFetch(url, options={}) {
  const response = await fetch(url, { ...options, headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type':'application/json', ...(options.headers||{}) }});
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = {message:text}; }
  if (!response.ok) throw new Error(cleanError(data?.message || data?.error?.message || data?.error || text || `HTTP ${response.status}`));
  return data;
}
const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/api/health') return send(res,200,{ok:true,apiKeyConfigured:Boolean(API_KEY)});
  if (req.method === 'POST' && url.pathname === '/api/videos') {
    if (!API_KEY) return send(res,503,{error:'Сервер ещё не настроен: добавь AGNES_API_KEY в секреты сервера.'});
    try {
      const body = await readJson(req);
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return send(res,400,{error:'Напиши описание видео.'});
      if (prompt.length > 1200) return send(res,400,{error:'Описание слишком длинное (максимум 1200 символов).'});
      const seconds = ['4','5','6','8','10','12'].includes(String(body.seconds)) ? String(body.seconds) : '5';
      const ratios = ['16:9','9:16','1:1','4:3','3:4','21:9'];
      const aspect_ratio = ratios.includes(body.aspect_ratio) ? body.aspect_ratio : '16:9';
      const result = await apiFetch(`${API_BASE}/v1/videos`, {method:'POST', body:JSON.stringify({model:'agnes-video-2.5-flash',prompt,mode:'text',seconds,size:'720P',aspect_ratio,n:1})});
      const video_id = result.video_id || result.id || result.task_id;
      if (!video_id) return send(res,502,{error:'Модель не вернула ID задачи. Попробуй позже.'});
      send(res,200,{video_id:String(video_id),model:'agnes-video-2.5-flash'});
    } catch (e) { send(res,502,{error:cleanError(e.message)}); }
    return;
  }
  const match = req.method === 'GET' && url.pathname.match(/^\/api\/videos\/([^/]+)$/);
  if (match) {
    if (!API_KEY) return send(res,503,{error:'Сервер ещё не настроен.'});
    try {
      const id = decodeURIComponent(match[1]);
      const result = await apiFetch(`${API_BASE}/agnesapi?video_id=${encodeURIComponent(id)}&model_name=agnes-video-2.5-flash`, {method:'GET',headers:{'Content-Type':'application/json'}});
      const status = String(result.status || result.data?.status || 'processing').toLowerCase();
      const videoUrl = result.url || result.video_url || result.data?.url || result.data?.video_url || result.output?.url || result.result?.url;
      const failed = ['failed','error','cancelled','canceled'].includes(status);
      const completed = ['completed','complete','success','succeeded','done'].includes(status) || Boolean(videoUrl);
      send(res,200,{status:completed?'completed':failed?'failed':'processing',videoUrl:completed?videoUrl:null,error:failed?cleanError(result.error || result.message || result.data?.error || 'Генерация не удалась.'):null,progress:result.progress || result.data?.progress || null});
    } catch(e) { send(res,502,{error:cleanError(e.message)}); }
    return;
  }
  if (req.method === 'GET') {
    const requested = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([.][.][/\\])+/, '').replace(/^[/\\]+/,'');
    const file = path.join(PUBLIC_DIR, requested);
    if (!file.startsWith(PUBLIC_DIR)) return send(res,403,{error:'Forbidden'});
    fs.readFile(file,(err,buf)=>{ if(err) return send(res,404,'Not found','text/plain; charset=utf-8'); const ext=path.extname(file); const type=ext==='.html'?'text/html; charset=utf-8':ext==='.css'?'text/css; charset=utf-8':ext==='.js'?'text/javascript; charset=utf-8':'application/octet-stream'; send(res,200,buf,type); });
    return;
  }
  send(res,404,{error:'Not found'});
});
server.listen(PORT,'0.0.0.0',()=>console.log(`k1mer4ik AI listening on ${PORT}`));
