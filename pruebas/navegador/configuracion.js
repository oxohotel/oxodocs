// Pantalla de Configuración (recordatorios semanales): solo la ve un superadministrador; carga, guarda, simula y se cierra al cambiar de sección.
const http = require('http'), fs = require('fs'), { puppeteer, CHROME, REPO } = require('./_comun');
const { responder, SESION } = require(REPO + 'manual/fuente/mock-data.js');
const dormir = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };

const CONFIG = () => ({ success: true, items: [
  { clave: 'recordatorios_activos', valor: 'no', descripcion: '' }, { clave: 'recordatorios_dia', valor: 'lunes', descripcion: '' },
  { clave: 'recordatorios_hora', valor: '8', descripcion: '' }, { clave: 'dias_inactividad', valor: '30', descripcion: '' },
  { clave: 'dias_escalamiento', valor: '60', descripcion: '' }, { clave: 'hoteles_piloto', valor: 'H1', descripcion: '' },
  { clave: 'correos_excluidos', valor: 'jcgalindo@oxohotel.com', descripcion: '' }, { clave: 'resumen_destinatarios', valor: '', descripcion: '' }] });
const HOTELES = { success: true, hoteles: [{ idHotel: 'H1', nombre: 'Distrito', modulo: 'Operación' }, { idHotel: 'H2', nombre: '84DC', modulo: 'Operación' }, { idHotel: 'H5', nombre: 'Waya <b>', modulo: 'Otros' }] };
const PREVIA = { success: true, simulado: true, hotelesTotales: 3, hotelesInactivos: 2, umbralDias: 30, escalamientoDias: 60, piloto: ['H1'],
  envios: [{ email: 'a3@x.com', nombre: 'Luis Admin', escalado: false, hoteles: [{ nombre: '84DC', diasSinActividad: 45 }] }],
  omitidos: [{ email: 'jcgalindo@oxohotel.com', motivo: 'excluido' }], sinResponsable: ['Waya <b>'], enviados: 0 };

async function abrirPagina(browser, server, rol) {
  const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
  await page.setRequestInterception(true);
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  const llamadas = [];
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('http://127.0.0.1') || u.startsWith('data:')) return req.continue();
    if (/script\.google\.com\/macros/.test(u)) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      const b = JSON.parse(req.postData() || '{}'); llamadas.push(b);
      let data;
      if (b.action === 'validarCredenciales') data = { success: true, user: Object.assign({}, SESION, { ID_Rol: rol, Rol_ID: rol, Rol: rol === 3 ? 'Superadministrador' : 'Usuario' }) };
      else if (['registrarAuditoria', 'cerrarSesionUsuario'].includes(b.action)) data = { success: true };
      else if (b.action === 'obtenerConfiguracionSistema') data = CONFIG();
      else if (b.action === 'obtenerHotelesParaRegistro') data = HOTELES;
      else if (b.action === 'guardarConfiguracionSistema') data = { success: true, message: 'Configuración guardada.', programado: false };
      else if (b.action === 'previsualizarRecordatorios') data = PREVIA;
      else if (b.action === 'enviarRecordatoriosAhora') data = { success: true, enviados: 4 };
      else data = responder(b.action, b.args || []);
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, data }) });
    }
    if (/fonts\.g|acabrales-oxohotel/.test(u)) return req.continue(); req.abort();
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle2' });
  await page.type('#loginEmail', 'cruiz@oxohotel.com'); await page.type('#loginPassword', 'cualquiera1');
  await page.click('#loginBtn');
  await page.waitForSelector('.btn-hotel-carpetas'); await dormir(2800);
  return { page, errores, llamadas };
}

(async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(REPO + 'dist/index.html')); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  try {
    // ---- Quien no es superadministrador no ve la opción
    let s = await abrirPagina(browser, server, 1);
    ok(await s.page.$eval('#navConfiguracion', n => n.classList.contains('oculto')), '1. un usuario normal no ve «Configuración» en el menú');
    await s.page.close();

    // ---- Superadministrador
    s = await abrirPagina(browser, server, 3);
    const { page, errores, llamadas } = s;
    ok(await page.$eval('#navConfiguracion', n => !n.classList.contains('oculto')), '2. el superadministrador sí ve «Configuración»');
    await page.hover('.home-sidebar'); await dormir(600); await page.click('#navConfiguracion'); await page.waitForSelector('#configuracionContainer'); await dormir(900);
    ok(await page.$eval('#configuracionContainer', n => getComputedStyle(n).display !== 'none'), '3. al pulsarla se abre la pantalla');
    ok(llamadas.some(l => l.action === 'obtenerConfiguracionSistema') && llamadas.some(l => l.action === 'obtenerHotelesParaRegistro'), '3b. pide la configuración y la lista de propiedades');
    const estado = await page.evaluate(() => ({
      activo: document.getElementById('configActivos').checked, dia: document.getElementById('configDia').value, hora: document.getElementById('configHora').value,
      dias: document.getElementById('configDiasInactividad').value, esc: document.getElementById('configDiasEscalamiento').value,
      excl: document.getElementById('configExcluidos').value, chips: [...document.querySelectorAll('#configHoteles input')].map(c => c.value + (c.checked ? '*' : '')).join(','),
      estadoTxt: document.getElementById('configEstado').textContent, horas: document.getElementById('configHora').options.length
    }));
    ok(estado.activo === false && estado.dia === 'lunes' && estado.hora === '8' && estado.dias === '30' && estado.esc === '60', '4. muestra los valores guardados: apagado, lunes, 8:00, 30 y 60 días');
    ok(estado.horas === 24, '4b. la hora ofrece las 24 opciones');
    ok(estado.excl === 'jcgalindo@oxohotel.com', '4c. la lista de excluidos trae a jcgalindo');
    ok(estado.chips === 'H1*,H2,H5', '4d. las propiedades salen como casillas y la del piloto (H1) viene marcada: ' + estado.chips);
    ok(/Apagado/.test(estado.estadoTxt), '4e. el estado dice «Apagado» mientras el interruptor está apagado');
    ok(await page.$eval('#configHoteles', n => !/<b>/.test(n.innerHTML) && /&lt;b&gt;/.test(n.innerHTML)), '4f. el nombre de una propiedad con HTML se escapa');

    // ---- Guardar
    await page.evaluate(() => { const a = document.getElementById('configActivos'); a.checked = true; a.dispatchEvent(new Event('change')); });
    ok(await page.$eval('#configEstado', n => /Encendido/.test(n.textContent) && /lunes/.test(n.textContent)), '5. al encender, el estado dice cuándo se enviará');
    await page.type('#configExcluidos ~ .chips-editor input', 'otra@x.com,mala');
    const chipsVistos = await page.$$eval('#configExcluidos ~ .chips-editor .chip-correo', n => n.map(c => c.textContent.replace('×', '') + (c.classList.contains('invalido') ? '!' : '')));
    ok(chipsVistos.join('|') === 'jcgalindo@oxohotel.com|otra@x.com', '5b. al escribir una coma, el correo queda como etiqueta: ' + chipsVistos.join('|'));
    await page.click('#configExcluidos ~ .chips-editor input', { clickCount: 1 }); for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    ok(await page.$eval('#configExcluidos', n => n.value) === 'jcgalindo@oxohotel.com\notra@x.com', '5c. el texto a medias («mala») todavía no es una etiqueta ni se guarda');
    await page.keyboard.press('Tab');
    await page.click('[value="H2"]');
    llamadas.length = 0;
    await page.click('#configBtnGuardar'); await dormir(900);
    const guardado = llamadas.find(l => l.action === 'guardarConfiguracionSistema');
    ok(!!guardado, '6. «Guardar cambios» llama al servidor');
    const v = guardado && guardado.args[1];
    ok(v && v.recordatorios_activos === 'si' && v.hoteles_piloto === 'H1, H2' && v.correos_excluidos === 'jcgalindo@oxohotel.com, otra@x.com', '6b. envía lo que hay en pantalla: encendido, piloto H1 y H2, y los dos correos excluidos');
    ok(await page.evaluate(() => /Configuración guardada/.test(document.body.textContent)), '6c. avisa «Configuración guardada»');

    // ---- Ver a quién le llegaría
    llamadas.length = 0;
    await page.click('#configBtnPrevisualizar'); await dormir(1500);
    ok(llamadas.map(l => l.action).join() === 'guardarConfiguracionSistema,previsualizarRecordatorios', '7. «Ver a quién le llegaría» guarda y luego calcula, sin enviar nada: ' + llamadas.map(l => l.action).join());
    const panel = await page.$eval('#configResultado', n => ({ visible: !n.hidden, texto: n.textContent, html: n.innerHTML }));
    ok(panel.visible && /2 de 3 propiedades/.test(panel.texto) && /Luis Admin/.test(panel.texto) && /84DC \(45 d\)/.test(panel.texto), '7b. el panel resume: 2 de 3 propiedades, a quién y con qué atraso');
    ok(/Sin administrador asignado: Waya/.test(panel.texto) && /jcgalindo@oxohotel.com/.test(panel.texto) && !/<b>/.test(panel.html), '7c. avisa de la propiedad sin administrador y de los omitidos, con el HTML escapado');

    // ---- Enviar ahora (pide confirmación)
    llamadas.length = 0;
    await page.click('#configBtnEnviarAhora'); await dormir(600);
    ok(!llamadas.some(l => l.action === 'enviarRecordatoriosAhora'), '8. «Enviar ahora» no envía nada sin confirmar');
    const botonConfirmar = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find(b => /Enviar recordatorios|Confirmar|Aceptar|Sí/i.test(b.textContent) && b.offsetParent && !/Enviar ahora/.test(b.textContent)));
    if (botonConfirmar.asElement()) { await botonConfirmar.asElement().click(); await dormir(1800); }
    ok(llamadas.some(l => l.action === 'enviarRecordatoriosAhora'), '8b. tras confirmar, envía');

    // ---- Cambiar de sección la cierra
    await page.click('#navInicio'); await dormir(500);
    ok(await page.$eval('#configuracionContainer', n => getComputedStyle(n).display === 'none'), '9. al volver a Inicio, la pantalla de Configuración se cierra');
    await page.click('#navLogs'); await dormir(600);
    await page.hover('.home-sidebar'); await dormir(600); await page.click('#navConfiguracion'); await dormir(600);
    await page.click('#navLogs'); await dormir(600);
    ok(await page.$eval('#configuracionContainer', n => getComputedStyle(n).display === 'none'), '9b. al ir a Logs, también se cierra');
    ok(errores.length === 0, '10. sin errores de JavaScript en la página' + (errores.length ? ': ' + errores[0] : ''));
    await page.close();
  } finally { await browser.close(); server.close(); }
  console.log(fallos ? '\n' + fallos + ' FALLO(S)' : '\nTODO OK');
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
