// Seguridad: nombres de hoteles, carpetas, archivos, personas y grupos con código malicioso ("<img onerror=...>", comillas que
// rompen un atributo) deben mostrarse como TEXTO y no ejecutar nada, en todas las pantallas que los pintan.
const http = require('http'), fs = require('fs'), { puppeteer, CHROME, REPO } = require('./_comun');
const { responder, SESION } = require(REPO + 'manual/fuente/mock-data.js');
const dormir = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };

const TAG = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
const ATTR = '" onmouseover="window.__xss=1" onfocus="window.__xss=1" autofocus x="';
const MALO = n => n + TAG + ATTR;                     // texto con etiqueta y comillas
const ARCHIVO_ALT = 'informe.pdf" onload="self[\'__xss\']=1" x="'; // la "extensión" (lo que va tras el último punto) rompe el atributo alt
const ARCHIVO_EXT = 'otro.<img src=x onerror=self[\'__xss\']=1>'; // sin puntos tras el último: lo que sigue se toma como "extensión"

(async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(REPO + 'dist/index.html')); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
  await page.setRequestInterception(true);
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  page.on('dialog', d => { errores.push('diálogo inesperado: ' + d.message()); d.dismiss(); });
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('http://127.0.0.1') || u.startsWith('data:')) return req.continue();
    if (/script\.google\.com\/macros/.test(u)) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const b = JSON.parse(req.postData() || '{}');
      let data = b.action === 'registrarAuditoria' ? { success: true } : responder(b.action, b.args || []);
      if (data && typeof data === 'object') data = JSON.parse(JSON.stringify(data));
      // Datos hostiles en todo lo que escriben las personas
      if (b.action === 'obtenerModulosConHoteles') data[0].hoteles[0].nombre = MALO('Hotel');
      if (b.action === 'obtenerCarpetasDelHotel' && data.carpetas) data.carpetas[0].nombre = MALO('Area');
      if (b.action === 'obtenerContenidoCarpeta') {
        (data.subcarpetas || []).forEach((c, i) => { c.nombre = MALO('Sub' + i); });
        // Garantiza archivos para revisar (el mock no los tiene en todas las carpetas)
        if (!(data.archivos || []).length) data.archivos = [0, 1, 2].map(i => ({ id: 'AX' + i, idCarpeta: b.args[0], nombre: 'x', extension: 'pdf', tamano: 100, fecha: new Date().toString(), driveFileId: 'd' + i, driveUrl: 'https://drive.google.com/x' }));
        (data.archivos || []).forEach((a, i) => { a.nombre = i === 0 ? ARCHIVO_ALT : i === 1 ? ARCHIVO_EXT : MALO('Arch' + i); a.driveUrl = 'javascript:window.__xss=1'; });
      }
      if (b.action === 'obtenerFavoritosDetallados' && data.favoritos) data.favoritos.forEach((f, i) => { f.nombre = MALO('Fav' + i); f.contexto = MALO('Ctx'); });
      if (b.action === 'obtenerRegistrosAuditoria' && data.registros) data.registros.forEach(r => { r.usuarioNombre = MALO('Usr'); r.descripcion = MALO('Desc'); });
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, data }) });
    }
    if (/fonts\.g|acabrales-oxohotel/.test(u)) return req.continue(); req.abort();
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle2' });
  await page.evaluate(s => { localStorage.clear(); localStorage.setItem('currentUser', JSON.stringify(s)); localStorage.setItem('appCacheVersion', JSON.stringify('1')); }, SESION);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.btn-hotel-carpetas'); await dormir(1500);

  // Revisa que nada se haya ejecutado y que no haya etiquetas/atributos colados dentro de la zona de contenido
  const limpio = async (donde) => {
    await dormir(400);
    const r = await page.evaluate(() => ({
      xss: window.__xss || 0,
      colados: document.querySelectorAll('img[src="x"], [onmouseover*="__xss"], [onfocus*="__xss"], [onload*="__xss"], [onerror*="__xss"]').length
    }));
    ok(r.xss === 0 && r.colados === 0, donde + ': no se ejecutó nada ni se coló ninguna etiqueta (xss=' + r.xss + ', colados=' + r.colados + ')');
  };
  const textoVisible = (sel) => page.evaluate(s => Array.from(document.querySelectorAll(s)).map(e => e.textContent).join(' | '), sel);

  await limpio('1. menú lateral con un hotel de nombre malicioso');
  ok(/<img src=x onerror=/.test(await textoVisible('#homeSidebar .btn-hotel-carpetas')), '1b. el nombre se ve como texto literal en el menú');

  await page.evaluate(() => document.querySelector('.btn-hotel-carpetas').click());
  await page.waitForSelector('.carpeta-card', { visible: true });
  await limpio('2. tarjetas de áreas con nombre malicioso');
  ok(/<img src=x onerror=/.test(await textoVisible('.carpeta-card .carpeta-nombre')), '2b. el nombre del área se ve como texto literal');

  // Abre un área que sí tenga contenido (el primero del mock está vacío)
  await page.evaluate(() => { const c = Array.from(document.querySelectorAll('.carpeta-card')).find(x => !/^0 /.test(x.querySelector('.carpeta-col-elementos').textContent.trim())); (c || document.querySelector('.carpeta-card')).click(); });
  await page.waitForSelector('.archivo-card', { visible: true, timeout: 8000 });
  await limpio('3. subcarpetas y archivos con nombres y extensiones maliciosos');
  ok((await textoVisible('.archivo-card .archivo-nombre')).indexOf('<img src=x onerror=') !== -1, '3b. los nombres de carpetas y archivos se ven como texto literal');
  ok(await page.evaluate(() => Array.from(document.querySelectorAll('.archivo-card img.archivo-icon')).every(i => !i.hasAttribute('onload') && !i.hasAttribute('x'))), '3c. la "extensión" con comillas no puede añadir atributos a la imagen');

  // Vista previa: href de Drive con javascript: debe neutralizarse
  const cuantos = await page.evaluate(() => ({ archivos: document.querySelectorAll('.archivo-card:not(.carpeta-en-explorador)').length, carpetas: document.querySelectorAll('.archivo-card.carpeta-en-explorador').length }));
  ok(cuantos.archivos >= 2, '3d. la prueba tiene archivos con nombre malicioso para revisar (' + cuantos.archivos + ' archivos, ' + cuantos.carpetas + ' subcarpetas)');
  const enlaces = await page.evaluate(() => { try { return typeof urlHttpsSegura_ === 'function' ? [urlHttpsSegura_('javascript:alert(1)'), urlHttpsSegura_('https://drive.google.com/x'), urlHttpsSegura_(null), urlHttpsSegura_(' JAVASCRIPT:1')] : null; } catch (e) { return null; } });
  ok(enlaces && enlaces[0] === '#' && enlaces[1] === 'https://drive.google.com/x' && enlaces[2] === '#' && enlaces[3] === '#', '3e. urlHttpsSegura_ solo deja pasar direcciones https:// → ' + JSON.stringify(enlaces));

  await page.evaluate(() => document.getElementById('navFavoritos').click());
  await page.waitForFunction(() => document.querySelectorAll('.home-content #favoritosGrid .apartado-item').length > 0, { timeout: 8000 });
  await limpio('4. favoritos con nombres y contexto maliciosos');

  await page.evaluate(() => { const l = document.getElementById('navLogs'); l.classList.remove('oculto'); l.click(); });
  await page.waitForFunction(() => document.querySelectorAll('.home-content .log-fila').length > 0, { timeout: 8000 });
  await limpio('5. historial (logs) con nombre y descripción maliciosos');

  // Ventana de privacidad: nombres y correos de otras personas y nombres de grupos (lo más delicado: lo ve quien sube un archivo)
  const privacidad = await page.evaluate((TAG, ATTR) => {
    const malo = n => n + TAG + ATTR;
    estadoPermisos_.usuariosDisponibles = [{ id: 'u1" onmouseover="window.__xss=1" x="', nombre: malo('Persona'), email: malo('correo') + '@oxohotel.com', restringido: false }];
    estadoPermisos_.misGrupos = [{ id: 'g1" onmouseover="window.__xss=1" x="', nombre: malo('Grupo'), integrantes: ['u1'] }];
    estadoPermisos_.grupoSeleccionado = estadoPermisos_.misGrupos[0].id;
    estadoPermisos_.nuevoGrupo = { nombre: malo('Nuevo'), integrantes: [] };
    estadoPermisos_.filtroActual = '';
    const host = document.createElement('div'); host.id = 'hostPrivacidad'; document.body.appendChild(host);
    const html = [];
    ['principal', 'grupos', 'crear_grupo'].forEach(v => {
      estadoPermisos_.vistaActual = v;
      host.innerHTML = v === 'principal' ? generarVistaPrincipal_() : v === 'grupos' ? generarVistaGrupos_() : generarVistaCrearGrupo_();
      html.push(host.querySelectorAll('img[src="x"], [onmouseover*="__xss"], [onfocus*="__xss"], [onload*="__xss"]').length);
    });
    host.innerHTML = generarVistaExcluidos_(); renderizarListaExcluidos_(); html.push(host.querySelectorAll('img[src="x"], [onmouseover*="__xss"]').length);
    host.innerHTML = generarVistaCrearGrupo_(); renderizarListaCrearGrupo_(); html.push(host.querySelectorAll('img[src="x"], [onmouseover*="__xss"]').length);
    mostrarModalSinPermisos_(malo('Sin permiso'));
    const fuera = Array.from(document.querySelectorAll('img[src="x"], [onmouseover*="__xss"]')).filter(e => !host.contains(e));
    html.push(fuera.length);
    return { colados: html, texto: host.textContent, fuera: fuera.map(e => e.outerHTML.slice(0, 160)) };
  }, TAG, ATTR);
  ok(privacidad.colados.every(n => n === 0), '6. ventana de privacidad (personas, correos, grupos, nuevo grupo, aviso de acceso): ningún elemento colado → ' + JSON.stringify(privacidad.colados));
  await dormir(300);
  ok((await page.evaluate(() => window.__xss || 0)) === 0, '6b. y no se ejecutó ningún código');

  // escaparHtml en atributos
  const esc = await page.evaluate(() => escaparHtml('a"b\'c<d>&e'));
  ok(esc === 'a&quot;b&#39;c&lt;d&gt;&amp;e', '7. escaparHtml también escapa comillas (sirve dentro de atributos) → ' + esc);

  ok(errores.length === 0, '8. sin errores de JavaScript ni diálogos en la página' + (errores.length ? ': ' + errores[0] : ''));
  await browser.close(); server.close();
  console.log(fallos ? '\n' + fallos + ' FALLA(S)' : '\nTODAS LAS PRUEBAS PASARON'); process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
