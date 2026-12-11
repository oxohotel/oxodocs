// Los modales usan <dialog> nativo: modal real (resto inerte), Escape y clic fuera cierran, los avisos quedan visibles encima.
const http = require('http'), fs = require('fs'), { puppeteer, CHROME, REPO } = require('./_comun');
const { responder, SESION } = require(REPO + 'manual/fuente/mock-data.js');
const dormir = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };

(async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(REPO + 'dist/index.html')); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
  await page.setRequestInterception(true);
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('http://127.0.0.1') || u.startsWith('data:')) return req.continue();
    if (/script\.google\.com\/macros/.test(u)) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const b = JSON.parse(req.postData() || '{}');
      let data;
      if (b.action === 'validarCredenciales') data = { success: true, user: SESION };
      else if (['registrarAuditoria', 'cerrarSesionUsuario'].includes(b.action)) data = { success: true };
      else data = responder(b.action, b.args || []);
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, data }) });
    }
    if (/fonts\.g|acabrales-oxohotel/.test(u)) return req.continue(); req.abort();
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle2' });
  await page.type('#loginEmail', 'cruiz@oxohotel.com'); await page.type('#loginPassword', 'cualquiera1'); await page.click('#loginBtn');
  await page.waitForSelector('.btn-hotel-carpetas'); await dormir(2000);

  // 1. Confirmación genérica
  await page.evaluate(() => showConfirmation('¿Seguro?', 'Prueba', () => { window.__confirmado = true; })); await dormir(350);
  const est = () => page.evaluate(() => { const d = document.getElementById('confirmacionGenericaModal'); return { tag: d.tagName, abierto: d.open, activo: d.classList.contains('active'), modal: d.matches(':modal') }; });
  let e = await est();
  ok(e.tag === 'DIALOG' && e.abierto && e.activo && e.modal, '1. la confirmación es un <dialog> abierto como modal (' + JSON.stringify(e) + ')');
  ok(await page.evaluate(() => { const r = document.getElementById('confirmacionGenericaModal').getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; }), '1b. cubre toda la pantalla (centrado como antes)');
  ok(await page.evaluate(() => { const c = document.querySelector('#confirmacionGenericaModal .modal-content').getBoundingClientRect(); return Math.abs((c.left + c.width / 2) - innerWidth / 2) < 2 && Math.abs((c.top + c.height / 2) - innerHeight / 2) < 2; }), '1c. la tarjeta queda centrada');
  ok(await page.evaluate(() => { const cs = getComputedStyle(document.getElementById('confirmacionGenericaModal'), '::backdrop'); return cs.backgroundColor === 'rgba(0, 0, 0, 0.55)'; }), '1d. el velo oscuro es el mismo (rgba 0,0,0,.55)');

  // 2. Aviso encima del dialog
  await page.evaluate(() => showNotification('Aviso de prueba', 'success', 0)); await dormir(600);
  ok(await page.evaluate(() => { const n = document.querySelector('.notification'); const r = n.getBoundingClientRect(); return n.matches(':popover-open') && r.width > 0 && getComputedStyle(n).display !== 'none'; }), '2. un aviso mostrado con el dialog abierto se ve por encima');
  ok(await page.evaluate(() => { const r = document.querySelector('.notification').getBoundingClientRect(); return Math.abs(r.top - 24) < 2 && Math.abs(innerWidth - r.right - 24) < 2; }), '2b. el aviso sigue arriba a la derecha (24px/24px)');
  await page.evaluate(() => { showNotification('Otro aviso antes', 'info', 0); }); await dormir(100);
  await page.evaluate(() => { cerrarConfirmacionGenerica(); showConfirmation('Otra', 'Otra', () => {}); }); await dormir(400);
  e = await est();
  ok(e.abierto && e.activo, '2c. cerrar y reabrir de inmediato deja el dialog abierto (sin cierre fantasma)');
  await page.evaluate(() => document.querySelectorAll('.notification').forEach(n => n.remove()));

  // 3. Escape y clic fuera
  await page.keyboard.press('Escape'); await dormir(450);
  e = await est();
  ok(!e.abierto && !e.activo, '3. Escape cierra la confirmación');
  await page.evaluate(() => showConfirmation('x', 'x')); await dormir(300);
  await page.mouse.click(5, 5); await dormir(450);
  e = await est();
  ok(!e.abierto, '3b. clic fuera (sobre el velo) cierra');
  await page.evaluate(() => showConfirmation('Confirmar de verdad', 'T', () => { window.__confirmado = true; })); await dormir(300);
  await page.evaluate(() => document.getElementById('confirmacionGenericaConfirmar').click()); await dormir(400);
  ok(await page.evaluate(() => window.__confirmado === true), '3c. Confirmar ejecuta la acción y cierra');

  // 4. Carga (loadingModal) visible sobre un dialog
  await page.evaluate(() => showConfirmation('x', 'x')); await dormir(300);
  await page.evaluate(() => showLoading()); await dormir(350);
  ok(await page.evaluate(() => { const l = document.getElementById('loadingModal'); return l.matches(':popover-open') && l.classList.contains('active') && getComputedStyle(l).visibility === 'visible'; }), '4. la pantalla "Procesando…" se ve por encima de un dialog');
  await page.evaluate(() => { hideLoading(); cerrarConfirmacionGenerica(); }); await dormir(500);
  ok(await page.evaluate(() => !document.getElementById('loadingModal').matches(':popover-open') && getComputedStyle(document.getElementById('loadingModal')).visibility === 'hidden'), '4b. al terminar la carga se oculta');

  // 5. Videotutorial dentro de la herramienta
  ok(await page.evaluate(() => !document.querySelector('iframe')), '5. antes de abrirlo no se carga nada de YouTube (sin iframe)');
  await page.evaluate(() => document.getElementById('btnVideoTutorial').click()); await dormir(500);
  ok(await page.evaluate(() => { const d = document.getElementById('dialogoVideotutorial'); const f = d && d.querySelector('iframe'); return !!d && d.open && d.matches(':modal') && !!f && /^https:\/\/www\.youtube-nocookie\.com\/embed\/wePWxrP9gUs/.test(f.src); }), '5b. el botón abre un dialog modal con el video incrustado (youtube-nocookie)');
  ok(await page.evaluate(() => { const a = document.querySelector('#dialogoVideotutorial .aviso-pie-video a'); return a.href === 'https://youtu.be/wePWxrP9gUs' && a.rel.includes('noopener'); }), '5c. enlace "Verlo en YouTube" correcto');
  await page.keyboard.press('Escape'); await dormir(300);
  ok(await page.evaluate(() => !document.getElementById('dialogoVideotutorial') && !document.querySelector('iframe')), '5d. Escape lo cierra y elimina el iframe (el video se detiene)');
  await page.evaluate(() => document.getElementById('btnVideoTutorial').click()); await dormir(400);
  await page.mouse.click(5, 5); await dormir(300);
  ok(await page.evaluate(() => !document.getElementById('dialogoVideotutorial')), '5e. clic fuera lo cierra');

  ok(errores.length === 0, 'sin errores de JS en la página' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fallos ? '\n' + fallos + ' fallos' : '\nTodo bien'); process.exit(fallos ? 1 : 0);
})();
