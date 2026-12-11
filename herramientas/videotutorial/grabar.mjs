// Graba el videotutorial de OXO Docs sobre datos ficticios, con voz de narradora y música suave.
//   node herramientas/videotutorial/grabar.mjs induccion-acanti
// Salida: manual/videos/videotutorial-<nombre>.mp4
// Sirve dist/index.html (haz antes `node build.js`) con el backend SIMULADO (manual/fuente/mock-data.js):
// no toca la hoja ni Drive reales y no envía nada.
// Necesita: Playwright (el de «Proyecto - Priority Owners/pruebas-e2e»), Chrome, y `pip install imageio-ffmpeg edge-tts numpy`.
// La voz la genera edge-tts (servicio en línea de Microsoft): solo viaja el texto del guion.
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(AQUI, '../..');
const require = createRequire(import.meta.url);
const mock = require(path.join(DIR, 'manual/fuente/mock-data.js'));
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/Sistemas/Documents/Proyectos/Proyecto - Priority Owners/pruebas-e2e/node_modules/playwright');
const guiones = { ...(await import('./guion-induccion.mjs')) };

const QUE = process.argv[2] || 'induccion-acanti';
const SALIDA = path.join(DIR, 'manual/videos'); fs.mkdirSync(SALIDA, { recursive: true });
const W = 1440, H = 810; // 16:9; con factor 1.3333 sale a 1920×1080

function buscarFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  return execFileSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
}
const FFMPEG = buscarFfmpeg();
const PYTHON = process.env.PYTHON_VOZ || 'python';
const VOZ = process.env.VOZ || 'es-CO-SalomeNeural';

// Todo lo visual vive en la página: oscurecer, foco, cursor y rótulo. Van a la capa superior (popover)
// para verse también sobre los <dialog> modales de OXO Docs.
const INYECTADO = `(() => {
  const montar = () => {
    if (window.__v) return;
    const css = \`
    #v-foco,#v-rotulo,#v-cursor{margin:0;padding:0;border:0;background:transparent;overflow:visible;inset:auto;color:inherit}
    #v-foco{position:fixed;pointer-events:none;border:3px solid #C4972B;border-radius:12px;opacity:0;
      box-shadow:0 0 0 200vmax rgba(14,22,18,.72);transition:left .75s cubic-bezier(.4,0,.2,1),top .75s cubic-bezier(.4,0,.2,1),width .75s cubic-bezier(.4,0,.2,1),height .75s cubic-bezier(.4,0,.2,1),opacity .5s}
    #v-foco::after{content:"";position:absolute;inset:-9px;border:3px solid rgba(196,151,43,.6);border-radius:18px;animation:v-pulso 1.6s ease-out infinite}
    @keyframes v-pulso{0%{transform:scale(.97);opacity:.95}100%{transform:scale(1.07);opacity:0}}
    #v-rotulo{position:fixed;left:50%;transform:translateX(-50%);max-width:min(900px,86vw);background:#2b4136;color:#fff;
      font:700 24px/1.3 'Plus Jakarta Sans',system-ui,sans-serif;padding:16px 28px;border-radius:12px;border-left:6px solid #C4972B;box-shadow:0 10px 34px rgba(0,0,0,.45);
      opacity:0;transition:opacity .4s,top .5s,bottom .5s}
    #v-rotulo small{display:block;font-weight:400;font-size:18px;opacity:.88;margin-top:5px}
    #v-cursor{position:fixed;pointer-events:none;width:30px;height:30px;left:-60px;top:-60px;opacity:0;transition:left .95s cubic-bezier(.4,0,.2,1),top .95s cubic-bezier(.4,0,.2,1),opacity .3s;filter:drop-shadow(0 3px 4px rgba(0,0,0,.5))}
    .v-onda{position:fixed;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:rgba(196,151,43,.55);border:2px solid #fff;animation:v-onda .7s ease-out forwards}
    @keyframes v-onda{to{transform:scale(5);opacity:0}}\`;
    const st = document.createElement('style'); st.textContent = css; (document.head || document.documentElement).appendChild(st);
    const mk = (id) => { const d = document.createElement('div'); d.id = id; d.setAttribute('popover', 'manual'); document.documentElement.appendChild(d); return d; };
    const foco = mk('v-foco'), rot = mk('v-rotulo'), cur = mk('v-cursor');
    cur.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M4 2l15 9-6.5 1.6L9.5 19z" fill="#fff" stroke="#2b4136" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const subir = () => [foco, rot, cur].forEach((d) => { try { d.hidePopover(); } catch (e) {} try { d.showPopover(); } catch (e) {} });
    let visible = false;
    const scroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 4) return p; } return null; };
    window.__v = {
      subir,
      foco(x, y, w, h) {
        subir();
        if (!visible) { foco.style.transition = 'none'; }
        foco.style.left = x + 'px'; foco.style.top = y + 'px'; foco.style.width = w + 'px'; foco.style.height = h + 'px';
        if (!visible) { void foco.offsetWidth; foco.style.transition = ''; }
        foco.style.opacity = '1'; visible = true;
      },
      sinFoco() { foco.style.opacity = '0'; visible = false; },
      rotulo(t, s, arriba) {
        subir();
        rot.innerHTML = t + (s ? '<small>' + s + '</small>' : '');
        if (arriba) { rot.style.top = '26px'; rot.style.bottom = 'auto'; } else { rot.style.bottom = '30px'; rot.style.top = 'auto'; }
        rot.style.opacity = '1';
      },
      sinRotulo() { rot.style.opacity = '0'; },
      cursor(x, y) { subir(); cur.style.opacity = '1'; cur.style.left = x + 'px'; cur.style.top = y + 'px'; },
      sinCursor() { cur.style.opacity = '0'; },
      onda(x, y) { const o = document.createElement('div'); o.className = 'v-onda'; o.setAttribute('popover', 'manual'); o.style.left = x + 'px'; o.style.top = y + 'px'; document.documentElement.appendChild(o); try { o.showPopover(); } catch (e) {} setTimeout(() => o.remove(), 800); },
      centrar(el, ms) {
        return new Promise((ok) => {
          const s = scroller(el); const r = el.getBoundingClientRect();
          const alto = s ? s.clientHeight : innerHeight; const tope = s ? s.getBoundingClientRect().top : 0;
          const ini = s ? s.scrollTop : scrollY; const max = (s ? s.scrollHeight - s.clientHeight : document.documentElement.scrollHeight - innerHeight);
          const objetivo = Math.max(0, Math.min(max, r.height > alto * 0.7 ? ini + (r.top - tope) - 90 : ini + (r.top - tope) - (alto - r.height) / 2));
          if (Math.abs(objetivo - ini) < 6) return ok();
          const t0 = performance.now();
          const paso = (t) => { const k = Math.min(1, (t - t0) / ms); const e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; const y = ini + (objetivo - ini) * e; s ? (s.scrollTop = y) : scrollTo(0, y); k < 1 ? requestAnimationFrame(paso) : ok(); };
          requestAnimationFrame(paso);
        });
      },
    };
  };
  if (document.documentElement) montar(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); montar(); } }).observe(document, { childList: true });
  document.addEventListener('DOMContentLoaded', montar);
})();`;

const TARJETA = (t, s) => `<!doctype html><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&display=swap" rel="stylesheet">
<body style="margin:0;height:100vh;display:grid;place-items:center;background:linear-gradient(180deg,#2b4136,#1f3027);color:#fff;font-family:'Plus Jakarta Sans',system-ui,sans-serif;text-align:center">
  <div><div style="width:70px;height:6px;background:#C4972B;margin:0 auto 26px"></div><h1 style="font-size:54px;margin:0 0 14px;font-weight:800">${t}</h1><p style="font-size:26px;margin:0;opacity:.85">${s}</p></div>`;

const duracionDe = (f) => { try { execFileSync(FFMPEG, ['-i', f], { stdio: 'pipe' }); } catch (e) { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(e.stderr)); if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]); } return 3; };

/** Respuestas del backend simulado, con el hotel de la demostración y una persona ficticia con rol de Usuario. */
function responderDemo(action, args, G) {
  const r = mock.responder(action, args);
  return JSON.parse(JSON.stringify(r === undefined ? null : r).split('Hotel Bari').join(G.hotel));
}

async function grabar(clave) {
  const G = guiones[clave.replace(/-/g, '_')];
  if (!G) throw new Error('No hay guion para «' + clave + '».');
  const TMP = path.join(SALIDA, 'tmp-' + clave); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  const AUDIO = path.join(TMP, 'voz'); fs.mkdirSync(AUDIO);

  console.log('[' + clave + '] Generando la voz…');
  const DURACION = {};
  for (const [k, txt] of Object.entries(G.libreto)) {
    const f = path.join(AUDIO, k + '.mp3');
    // Caché de voces por texto: no se vuelve a pedir al servicio lo que no cambió
    const cache = path.join(SALIDA, '.voz-cache'); fs.mkdirSync(cache, { recursive: true });
    const hash = createHash('sha1').update(VOZ + '|' + txt).digest('hex').slice(0, 16);
    const guardada = path.join(cache, hash + '.mp3');
    if (fs.existsSync(guardada)) { fs.copyFileSync(guardada, f); DURACION[k] = duracionDe(f); continue; }
    for (let intento = 1; ; intento++) { // el servicio de voz es en línea: si falla un momento, se reintenta
      try { execFileSync(PYTHON, ['-m', 'edge_tts', '--voice', VOZ, '--rate=-4%', '--text', txt, '--write-media', f], { stdio: 'pipe' }); break; }
      catch (e) { if (intento >= 3) throw new Error('No se pudo generar la voz de «' + k + '» tras 3 intentos.'); }
    }
    fs.copyFileSync(f, guardada); DURACION[k] = duracionDe(f);
  }

  const navegador = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const BASE = 'http://oxo.test/';
  const ctx = await navegador.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1920 / W, locale: 'es-CO', timezoneId: 'America/Bogota' });
  const html = fs.readFileSync(path.join(DIR, 'dist/index.html'), 'utf8');
  await ctx.route('http://oxo.test/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route(/script\.google\.com\/macros/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    let data;
    if (b.action === 'validarCredenciales') data = { success: true, user: G.sesion };
    else if (['registrarAuditoria', 'cerrarSesionUsuario'].includes(b.action)) data = { success: true };
    else data = responderDemo(b.action, b.args || [], G);
    r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, data }) });
  });
  await ctx.route(/^https?:\/\/(?!oxo\.test|fonts\.g|script\.google|[a-z0-9-]+\.github\.io)/, (r) => r.abort());
  await ctx.addInitScript(INYECTADO);
  const pg = await ctx.newPage();
  const errores = [];
  pg.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  await pg.addInitScript(() => { try { if (location.hostname === 'oxo.test' && !sessionStorage.getItem('__ini')) { localStorage.clear(); sessionStorage.setItem('__ini', '1'); } } catch (e) {} });

  const marcas = []; let t0Pared = 0; let n = 0; let escrituras = Promise.resolve();
  const ENTRADAS = [];
  await pg.screencast.start({ size: { width: 1920, height: 1080 }, quality: 92, onFrame: ({ data, timestamp }) => {
    if (!marcas.length) t0Pared = Date.now();
    const i = n++; marcas.push(timestamp);
    escrituras = escrituras.then(() => fs.promises.writeFile(path.join(TMP, `f${String(i).padStart(6, '0')}.jpg`), data));
  } });

  const pausa = (ms) => pg.waitForTimeout(ms);
  const v = (fn, ...a) => pg.evaluate(([f, args]) => window.__v?.[f](...args), [fn, a]);
  const hablar = async (voz, minimo = 0) => {
    if (!DURACION[voz]) throw new Error('Falta la frase «' + voz + '» en el libreto.');
    ENTRADAS.push({ clave: voz, segundo: (Date.now() - t0Pared) / 1000 });
    await pausa(Math.max(minimo, DURACION[voz] * 1000 + 700));
  };
  const limpiar = async () => { await v('sinFoco'); await v('sinRotulo'); await v('sinCursor'); };
  async function señalar(sel, titulo, sub = '', { voz, clic = false, pad = 10, sinCentrar = false, arriba, hover = false } = {}) {
    const el = pg.locator(sel).first();
    await pg.waitForFunction(() => window.__v, null, { timeout: 10000 });
    await el.waitFor({ state: 'visible', timeout: 9000 }).catch(() => { throw new Error('No encontré «' + sel + '» (' + titulo + ')'); });
    await v('sinFoco'); await v('sinRotulo');
    if (!sinCentrar) { await el.evaluate((e) => window.__v.centrar(e, 1100)); await pausa(350); }
    let b = await el.boundingBox(); if (!b) return;
    if (b.width < 20 || b.height < 20) {
      const bp = await el.evaluate((e) => { for (let p = e.parentElement; p; p = p.parentElement) { const r = p.getBoundingClientRect(); if (r.width >= 200 && r.height >= 40) return { x: r.x, y: r.y, width: r.width, height: r.height }; } return null; }); if (bp) b = bp;
    }
    const alto = Math.min(b.height, H - 110 - Math.max(0, b.y)); const ancho = Math.min(b.width, W - 10 - Math.max(0, b.x));
    const cx = b.x + Math.min(b.width, ancho) / 2, cy = b.y + Math.min(b.height, alto) / 2;
    await v('cursor', Math.min(cx + 18, W - 40), Math.min(cy + 14, H - 20));
    if (hover) await pg.mouse.move(Math.min(cx, W - 40), Math.min(cy, H - 20));
    await pausa(450);
    await v('foco', Math.max(2, b.x - pad), Math.max(2, b.y - pad), ancho + pad * 2, alto + pad * 2);
    await v('rotulo', titulo, sub, arriba === undefined ? cy > H / 2 : arriba);
    await hablar(voz, 1500);
    if (clic) { await v('onda', cx + 18, cy + 14); await pausa(250); await el.click(); await pausa(700); }
  }
  /** Cursor, clic y espera, sin explicar: la voz nunca habla de una pantalla que aún no se ve. */
  async function clicar(sel, { espera = 1400 } = {}) {
    const el = pg.locator(sel).first();
    await el.waitFor({ state: 'visible', timeout: 9000 });
    await v('sinFoco'); await v('sinRotulo');
    await el.evaluate((e) => window.__v.centrar(e, 800)); await pausa(300);
    const b = await el.boundingBox(); const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await v('cursor', cx + 18, cy + 14); await pausa(1000);
    await v('onda', cx + 18, cy + 14); await pausa(250); await el.click(); await pausa(espera);
  }
  const rotuloSolo = async (t, s, voz) => { await v('sinFoco'); await v('rotulo', t, s, false); await hablar(voz, 1500); };
  const escribir = async (sel, texto, ms = 45) => { const el = pg.locator(sel).first(); await el.click(); await el.pressSequentially(texto, { delay: ms }); };

  await pg.setContent(TARJETA(G.portadaTitulo, G.portadaSub)); await hablar('portada', 3200);
  await pg.goto(BASE, { waitUntil: 'domcontentloaded' });
  await pg.waitForSelector('#loginForm', { timeout: 15000 }); await pausa(1800);

  await G.guion({ pg, mock, BASE, clicar, señalar, rotuloSolo, escribir, limpiar, pausa, hablar, v, sesion: G.sesion });

  await limpiar();
  await pg.setContent(TARJETA('¡Listo!', G.cierreSub)); await hablar('fin', 3800);
  await pg.screencast.stop(); await escrituras; await ctx.close(); await navegador.close();
  if (errores.length) console.log('Avisos de la página:', errores.slice(0, 5));
  fs.writeFileSync(path.join(SALIDA, 'pasos-' + clave + '.json'), JSON.stringify(ENTRADAS.map((e) => ({ voz: e.clave, segundo: Math.round(e.segundo * 10) / 10 })), null, 1));

  // ── Codificación a 30 cuadros por segundo a partir de las marcas de tiempo
  const fotos = fs.readdirSync(TMP).filter((f) => f.endsWith('.jpg')).sort();
  if (!fotos.length) throw new Error('No se capturaron fotogramas.');
  console.log('[' + clave + '] Fotogramas:', fotos.length);
  let t = marcas.slice(); const escala = (t[t.length - 1] - t[0]) > 2000 ? 1000 : 1; t = t.map((z) => (z - t[0]) / escala);
  const ruta = (f) => path.join(TMP, f).split(path.sep).join('/'); const NL = String.fromCharCode(10);
  const lista = fotos.map((f, i) => `file '${ruta(f)}'${NL}duration ${Math.max(0.005, ((i < fotos.length - 1 ? t[i + 1] : t[i] + 0.6) - t[i])).toFixed(4)}`).join(NL) + `${NL}file '${ruta(fotos[fotos.length - 1])}'${NL}`;
  fs.writeFileSync(path.join(TMP, 'lista.txt'), lista);
  const mudo = path.join(TMP, 'mudo.mp4');
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(TMP, 'lista.txt'), '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-movflags', '+faststart', mudo], { stdio: 'inherit' });
  const total = t[t.length - 1] + 0.6;

  const musica = path.join(TMP, 'musica.wav');
  execFileSync(PYTHON, [path.join(AQUI, 'musica.py'), String(total + 1), musica], { stdio: 'inherit' });

  const destino = path.join(SALIDA, `videotutorial-${clave}.mp4`);
  const args = ['-y', '-loglevel', 'error', '-i', mudo, '-i', musica];
  ENTRADAS.forEach((e) => args.push('-i', path.join(AUDIO, e.clave + '.mp3')));
  const retrasos = ENTRADAS.map((e, i) => `[${i + 2}:a]adelay=${Math.round((e.segundo + 0.25) * 1000)}|${Math.round((e.segundo + 0.25) * 1000)},volume=1.6[v${i}]`);
  const voces = ENTRADAS.map((_, i) => `[v${i}]`).join('');
  const filtro = [...retrasos, `${voces}amix=inputs=${ENTRADAS.length}:normalize=0:dropout_transition=0,asplit=2[voz][vozc]`,
    `[1:a]volume=0.5[mus]`, `[mus][vozc]sidechaincompress=threshold=0.02:ratio=8:attack=40:release=700[musd]`,
    `[voz][musd]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.95[sal]`].join(';');
  args.push('-filter_complex', filtro, '-map', '0:v', '-map', '[sal]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(total), destino);
  execFileSync(FFMPEG, args, { stdio: 'inherit' });
  if (!process.env.CONSERVAR_TMP) fs.rmSync(TMP, { recursive: true, force: true });
  console.log('[' + clave + '] Duración aprox.:', (total / 60).toFixed(1), 'min · Video:', destino);
}

for (const k of QUE.split(',')) await grabar(k);
