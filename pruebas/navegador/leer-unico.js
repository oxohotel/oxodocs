// leerDatos_: copia al instante + datos frescos por detrás, esqueleto solo si no hay copia, sin repintar si nada cambió,
// respuestas viejas descartadas y una copia que nunca tapa un rechazo del servidor.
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
  // Servidor de pruebas: la acción obtenerPrueba responde según "plan" (datos, demora, rechazo o corte de red)
  let plan = { datos: ['a'], demora: 0, modo: 'ok' }; const llamadas = [];
  let favoritosLentos = 0;
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('http://127.0.0.1') || u.startsWith('data:')) return req.continue();
    if (/script\.google\.com\/macros/.test(u)) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const b = JSON.parse(req.postData() || '{}'); llamadas.push(b.action);
      const enviar = (cuerpo, demora) => setTimeout(() => req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(cuerpo) }), demora || 0);
      if (b.action === 'obtenerPrueba') {
        const p = Object.assign({}, plan, { datos: plan.datos.slice() });
        if (p.modo === 'red') return setTimeout(() => req.abort(), p.demora);
        if (p.modo === 'rechazo') return enviar({ success: true, data: { success: false, message: 'No tienes acceso a esto' } }, p.demora);
        return enviar({ success: true, data: { success: true, items: p.datos } }, p.demora);
      }
      if (b.action === 'obtenerFavoritosDetallados') return enviar({ success: true, data: responder(b.action, b.args || []) }, favoritosLentos);
      let data = b.action === 'registrarAuditoria' ? { success: true } : responder(b.action, b.args || []);
      return enviar({ success: true, data }, 0);
    }
    if (/fonts\.g|acabrales-oxohotel/.test(u)) return req.continue(); req.abort();
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle2' });
  await page.evaluate(s => { localStorage.clear(); localStorage.setItem('currentUser', JSON.stringify(s)); localStorage.setItem('appCacheVersion', JSON.stringify('1')); }, SESION);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.btn-hotel-carpetas'); await dormir(1500);

  // Ayuda dentro de la página: llama a leerDatos_ y devuelve lo que pasó (en orden)
  await page.evaluate(() => {
    window.probar = (extra) => { const ev = []; const cfg = Object.assign({
      accion: 'obtenerPrueba', args: [], clave: 'prueba',
      extraer: r => r.items,
      alEsperar: () => ev.push('esqueleto'),
      pintar: (d, i) => ev.push('pintar:' + d.join(',') + (i.desdeCopia ? '(copia)' : '')),
      alError: (m, i) => ev.push('error:' + m + (i.hayCopia ? '(conCopia)' : '') + (i.red ? '(red)' : '(rechazo)'))
    }, extra || {}); return leerDatos_(cfg).then(d => ({ ev, d })); };
  });
  const llamar = (extra) => page.evaluate(e => window.probar(e), extra || null);
  const copiaLocal = () => page.evaluate(() => Object.keys(localStorage).filter(k => /^oxoCache:prueba:/.test(k)).length);

  // 1. Sin copia: esqueleto, luego pinta y guarda
  plan = { datos: ['a'], demora: 200, modo: 'ok' };
  let r = await llamar();
  ok(JSON.stringify(r.ev) === JSON.stringify(['esqueleto', 'pintar:a']), '1. sin copia: primero el esqueleto y luego los datos → ' + r.ev.join(' | '));
  ok(await copiaLocal() === 1, '1b. los datos quedan guardados como copia de esa persona');

  // 2. Con copia y servidor lento: pinta la copia al instante, sin esqueleto
  plan = { datos: ['a'], demora: 1500, modo: 'ok' };
  let t0 = Date.now(); const p2 = page.evaluate(() => { window.__r2 = null; window.probar().then(x => { window.__r2 = x; }); return new Promise(res => setTimeout(() => res(null), 100)); });
  await p2; const rapido = await page.evaluate(() => 0);
  await dormir(100);
  ok(await page.evaluate(() => window.__r2 === null), '2. el servidor tarda 1,5 s y la promesa sigue esperando…');
  await dormir(1600);
  r = await page.evaluate(() => window.__r2);
  ok(r && JSON.stringify(r.ev) === JSON.stringify(['pintar:a(copia)']), '2b. …pero la copia ya se había pintado, sin esqueleto, y como los datos no cambiaron NO se repinta → ' + (r && r.ev.join(' | ')));

  // 3. Con copia y datos distintos: copia primero, datos nuevos después
  plan = { datos: ['a', 'b'], demora: 100, modo: 'ok' };
  r = await llamar();
  ok(JSON.stringify(r.ev) === JSON.stringify(['pintar:a(copia)', 'pintar:a,b']), '3. con cambios: copia al instante y luego lo nuevo → ' + r.ev.join(' | '));

  // 4. Con copia y sin red: silencio (hayCopia); el contenido anterior se queda
  plan = { datos: [], demora: 50, modo: 'red' };
  r = await llamar();
  ok(r.ev.length === 2 && r.ev[0] === 'pintar:a,b(copia)' && /^error:.*\(conCopia\)\(red\)$/.test(r.ev[1]), '4. sin red y con copia: se avisa con hayCopia=true para que la pantalla no se rompa → ' + r.ev.join(' | '));
  ok(await copiaLocal() === 1, '4b. un fallo de red NO borra la copia');

  // 5. El servidor rechaza: el aviso sale SIEMPRE y la copia se borra
  plan = { datos: [], demora: 50, modo: 'rechazo' };
  r = await llamar();
  ok(r.ev[r.ev.length - 1] === 'error:No tienes acceso a esto(rechazo)', '5. un rechazo del servidor se muestra aunque hubiera copia → ' + r.ev.join(' | '));
  ok(await copiaLocal() === 0 && r.d === null, '5b. y la copia se borra');

  // 6. Sin copia y sin red: error normal (no hayCopia)
  plan = { datos: [], demora: 50, modo: 'red' };
  r = await llamar();
  ok(JSON.stringify(r.ev.slice(0, 1)) === '["esqueleto"]' && /\(red\)$/.test(r.ev[1]) && r.ev[1].indexOf('conCopia') === -1, '6. sin copia y sin red: esqueleto y luego el error → ' + r.ev.join(' | '));

  // 7. Respuestas viejas: la 1ª tarda más que la 2ª y NO debe pisarla
  plan = { datos: ['x'], demora: 100, modo: 'ok' }; await llamar(); // deja copia 'x'
  plan = { datos: ['vieja'], demora: 1200, modo: 'ok' };
  const primera = page.evaluate(() => { window.__v = []; return leerDatos_({ accion: 'obtenerPrueba', clave: 'carrera', extraer: r => r.items, pintar: d => window.__v.push(d.join(',')) }).then(() => 1); });
  await dormir(150);
  plan = { datos: ['nueva'], demora: 100, modo: 'ok' };
  await page.evaluate(() => leerDatos_({ accion: 'obtenerPrueba', clave: 'carrera', extraer: r => r.items, pintar: d => window.__v.push(d.join(',')) }));
  await primera; await dormir(200);
  const pintados = await page.evaluate(() => window.__v);
  ok(JSON.stringify(pintados) === '["nueva"]', '7. una respuesta vieja que llega tarde se descarta y no pisa la nueva → ' + JSON.stringify(pintados));

  // 8. Copia en memoria: no toca el navegador y se borra con limpiarCachesVista_
  plan = { datos: ['m'], demora: 50, modo: 'ok' };
  await llamar({ clave: 'secreta', copia: 'memoria' });
  ok(await page.evaluate(() => !Object.keys(localStorage).some(k => /oxoCache:secreta/.test(k))), '8. con copia "memoria" no se guarda nada en el navegador');
  r = await llamar({ clave: 'secreta', copia: 'memoria' });
  ok(r.ev[0] === 'pintar:m(copia)', '8b. pero la segunda vez sí hay copia al instante');
  await page.evaluate(() => limpiarCachesVista_());
  r = await llamar({ clave: 'secreta', copia: 'memoria' });
  ok(r.ev[0] === 'esqueleto', '8c. "Recargar sistema" / cerrar sesión (limpiarCachesVista_) borra también las copias en memoria');

  // 9. olvidarCopiaVista_
  await llamar(); ok(await copiaLocal() === 1, '9. (preparación) hay copia');
  await page.evaluate(() => olvidarCopiaVista_('prueba'));
  ok(await copiaLocal() === 0, '9b. olvidarCopiaVista_ la quita');

  // 10. Pantallas reales: Favoritos tarda 1,5 s pero la 2ª vez se ve al instante
  favoritosLentos = 0;
  await page.evaluate(() => document.getElementById('navFavoritos') && document.getElementById('navFavoritos').click());
  await page.waitForFunction(() => document.querySelectorAll('.home-content #favoritosGrid .apartado-item, .home-content #favoritosGrid .apartado-vacio').length > 0, { timeout: 5000 });
  ok(true, '10. la pantalla de Favoritos carga con la lectura única');
  favoritosLentos = 2000;
  await page.evaluate(() => document.getElementById('navInicio').click()); await dormir(300);
  await page.evaluate(() => document.getElementById('navFavoritos').click());
  const t1 = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('.home-content #favoritosGrid .apartado-item, .home-content #favoritosGrid .apartado-vacio').length > 0, { timeout: 1500 }).catch(() => {});
  ok(Date.now() - t1 < 1000 && await page.evaluate(() => document.querySelectorAll('.home-content #favoritosGrid .apartado-skeleton').length === 0), '10b. 2ª vez con servidor lento (2 s): Favoritos se ve en ' + (Date.now() - t1) + ' ms y sin esqueleto');

  ok(errores.length === 0, '11. sin errores de JavaScript en la página' + (errores.length ? ': ' + errores[0] : ''));
  await browser.close(); server.close();
  console.log(fallos ? '\n' + fallos + ' FALLA(S)' : '\nTODAS LAS PRUEBAS PASARON'); process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
