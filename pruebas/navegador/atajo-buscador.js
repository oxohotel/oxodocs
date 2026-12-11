// Ctrl K lleva el cursor al buscador desde cualquier parte; flechas y Enter eligen un resultado; Esc cierra. Los errores del servidor muestran su código.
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
  let modo = 'normal';
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('http://127.0.0.1') || u.startsWith('data:')) return req.continue();
    if (/script\.google\.com\/macros/.test(u)) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const b = JSON.parse(req.postData() || '{}');
      if (b.action === 'crearArea' && modo === 'error') return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: false, message: 'Algo salió mal de nuestro lado. Inténtalo de nuevo y, si sigue pasando, avisa a Tecnología con este código: a1b2c3d4', idError: 'a1b2c3d4' }) });
      if (b.action === 'crearArea' && modo === 'html') return req.respond({ status: 200, contentType: 'text/html', headers: cors, body: '<!DOCTYPE html><html><body>Error de Google</body></html>' });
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

  const enfocado = () => page.evaluate(() => document.activeElement && document.activeElement.id);
  ok(await enfocado() !== 'navbarSearchInput', '1. al entrar el cursor NO está en el buscador');
  ok(await page.evaluate(() => { const k = document.getElementById('navbarSearchAtajo'); return !!k && getComputedStyle(k).display !== 'none' && /Ctrl \+ K/.test(k.textContent); }), '1b. se ve la pista del atajo (Ctrl K) dentro del buscador');

  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control');
  ok(await enfocado() === 'navbarSearchInput', '2. Ctrl K lleva el cursor al buscador');
  await dormir(300);
  ok(await page.evaluate(() => getComputedStyle(document.getElementById('navbarSearchAtajo')).opacity === '0'), '2b. con el buscador activo la pista se esconde');

  await page.type('#navbarSearchInput', 'bari'); await dormir(500);
  const nRes = await page.evaluate(() => document.querySelectorAll('#navbarSearchResultados .busqueda-resultado').length);
  ok(nRes > 0, '3. escribir muestra resultados (' + nRes + ')');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.querySelectorAll('#navbarSearchResultados .busqueda-resultado.activo').length === 1 && document.querySelector('#navbarSearchResultados .busqueda-resultado').classList.contains('activo')), '4. la flecha abajo marca el primer resultado');
  await page.keyboard.press('ArrowUp');
  ok(await page.evaluate(() => { const l = document.querySelectorAll('#navbarSearchResultados .busqueda-resultado'); return l[l.length - 1].classList.contains('activo'); }), '4b. la flecha arriba desde el primero salta al último');

  await page.keyboard.press('Escape');
  ok(await page.evaluate(() => !document.getElementById('navbarSearchResultados').classList.contains('abierto')) && await page.evaluate(() => document.getElementById('navbarSearchInput').value === 'bari'), '5. Esc cierra los resultados y conserva lo escrito');
  await page.keyboard.press('Escape');
  ok(await page.evaluate(() => document.getElementById('navbarSearchInput').value === ''), '5b. un segundo Esc limpia el texto');
  await page.keyboard.press('Escape');
  ok(await enfocado() !== 'navbarSearchInput', '5c. un tercer Esc saca el cursor del buscador');

  await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control');
  await page.type('#navbarSearchInput', 'bari'); await dormir(500);
  await page.keyboard.press('Enter'); await page.waitForSelector('.carpeta-card', { visible: true, timeout: 8000 });
  ok(await page.evaluate(() => /Bari/.test(document.getElementById('hotelCarpetasTitulo').innerText)), '6. Enter abre el primer resultado sin usar el ratón');

  // Códigos de error y mensajes de red
  const textoAviso = () => page.evaluate(() => Array.from(document.querySelectorAll('.notification')).map(n => n.textContent).join(' | '));
  const llamarCrearArea = () => page.evaluate(() => new Promise(res => google.script.run.withSuccessHandler(() => res({ ok: true })).withFailureHandler(e => res({ msg: e.message, idError: e.idError, detalle: e.detalle })).crearArea('H', 'x', '1')));
  modo = 'error'; let r = await llamarCrearArea();
  ok(r.idError === 'a1b2c3d4' && /a1b2c3d4/.test(r.msg), '7. el error del servidor llega con su código a quien lo atiende: ' + r.idError);
  modo = 'html'; r = await llamarCrearArea();
  ok(/Google no respondió bien|El servidor de Google no respondió bien/.test(r.msg) && !/Unexpected|JSON|DOCTYPE/.test(r.msg), '8. si Google responde con una página de error se ve un mensaje claro, no «Unexpected token»: ' + r.msg);
  ok(!!r.detalle, '8b. el detalle técnico se conserva para la consola');
  await page.evaluate(() => window.showNotification('Algo salió mal de nuestro lado. Inténtalo de nuevo y, si sigue pasando, avisa a Tecnología con este código: a1b2c3d4', 'error', 3000));
  await dormir(3600); ok(/a1b2c3d4/.test(await textoAviso()), '9. el aviso con código sigue en pantalla pasados los 3 s normales (da tiempo a leerlo)');

  ok(errores.length === 0, '10. sin errores de JavaScript en la página' + (errores.length ? ': ' + errores[0] : ''));
  await browser.close(); server.close();
  console.log(fallos ? '\n' + fallos + ' FALLA(S)' : '\nTODAS LAS PRUEBAS PASARON'); process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
