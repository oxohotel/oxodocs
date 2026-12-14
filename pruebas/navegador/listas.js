// Filtros y paginación: Usuarios (27 personas), Logs (60 registros), «Mis propiedades» (20 hoteles) y el menú lateral que se abre con el logo.
const http = require('http'), fs = require('fs'), { puppeteer, CHROME, REPO } = require('./_comun');
const { responder, SESION } = require(REPO + 'manual/fuente/mock-data.js');
const dormir = ms => new Promise(r => setTimeout(r, ms));
let fallos = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };

const HOTELES = Array.from({ length: 20 }, (_, i) => ({ idHotel: 'X' + i, nombre: 'Hotel Prueba ' + (i + 1), carpetas: [] }));
const MODULOS = [{ idModulo: 'M1', nombre: 'Hoteles en operación', orden: 1, hoteles: HOTELES }];
const USUARIOS = Array.from({ length: 27 }, (_, i) => ({
  id: 'U' + i, nombre: 'Persona ' + (i + 1), email: 'persona' + (i + 1) + '@oxohotel.com',
  rol: i % 9 === 0 ? 'Administrador' : 'Usuario', rol_id: i % 9 === 0 ? 2 : 1, estado: i === 5 ? 'Pendiente_Aprobacion' : 'Activo',
  hoteles_permitidos: i % 2 ? 'X1' : 'X2', hoteles_lista: [i % 2 ? 'Hotel Prueba 2' : 'Hotel Prueba 3'], solicitudes: []
}));
const LOGS = Array.from({ length: 60 }, (_, i) => ({
  fecha: new Date(2026, 11, 1 + (i % 28), 10, i % 60).toISOString(), usuarioNombre: i % 3 ? 'Ana Gómez' : 'Luis Pérez', usuarioEmail: 'x@oxohotel.com',
  tipo: i % 4 ? 'Login' : 'CAMBIO_ROL', descripcion: 'Acción número ' + (i + 1), estado: i % 10 ? 'Exitosa' : 'Fallida'
}));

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
      if (b.action === 'validarCredenciales') data = { success: true, user: Object.assign({}, SESION, { ID_Rol: 3, Rol_ID: 3, Rol: 'Superadministrador' }) };
      else if (['registrarAuditoria', 'cerrarSesionUsuario'].includes(b.action)) data = { success: true };
      else if (b.action === 'obtenerModulosConHoteles') data = MODULOS;
      else if (b.action === 'obtenerDatosInicio') data = { modulos: MODULOS, idsFavoritos: [], actividad: { success: true, actividad: [] }, favoritos: { success: true, favoritos: [] }, pendientes: 0, avisos: null };
      else if (b.action === 'obtenerUsuariosParaGestion') data = { success: true, usuarios: USUARIOS };
      else if (b.action === 'obtenerRegistrosAuditoria') data = { success: true, registros: LOGS };
      else data = responder(b.action, b.args || []);
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, data }) });
    }
    if (/fonts\.g|acabrales-oxohotel/.test(u)) return req.continue(); req.abort();
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/', { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle2' });
  await page.type('#loginEmail', 'cruiz@oxohotel.com'); await page.type('#loginPassword', 'cualquiera1');
  await page.click('#loginBtn');
  await page.waitForSelector('.propiedad-card'); await dormir(2200);

  // ---- Menú lateral: se abre y se cierra solo con el logo
  const ancho = () => page.$eval('#homeSidebar', n => Math.round(n.getBoundingClientRect().width));
  ok(await ancho() > 200, '1. el menú arranca abierto');
  await page.mouse.move(20, 300); await dormir(400);
  ok(await ancho() > 200, '1b. pasar el mouse no lo cambia');
  await page.click('#btnSidebarAlternar'); await dormir(500); await page.mouse.move(900, 400); await dormir(300);
  ok(await ancho() < 120, '1c. al pulsar el logo se cierra');
  await page.hover('#homeSidebar'); await dormir(500);
  ok(await ancho() < 120, '1d. con el menú cerrado, pasar el mouse tampoco lo abre');
  await page.click('#btnSidebarAlternar'); await dormir(500);
  ok(await ancho() > 200 && await page.$eval('#btnSidebarAlternar', n => n.getAttribute('aria-expanded')) === 'true', '1e. al pulsar otra vez se abre');
  // 1f. con una petición al servidor en espera, el menú lateral sigue respondiendo (solo cambia la presentación)
  await page.evaluate(() => { window.__sueltaEspera = esperaEmpezar_(); });
  await page.click('#btnSidebarAlternar'); await dormir(500);
  ok(await ancho() < 120, '1f. con el servidor en espera el logo igual cierra el menú');
  await page.click('#btnSidebarAlternar'); await dormir(500);
  ok(await ancho() > 200, '1g. y lo vuelve a abrir');
  await page.evaluate(() => window.__sueltaEspera());

  // ---- Mis propiedades: 8 por página con filtro
  ok(await page.$$eval('.propiedad-card', n => n.length) === 8, '2. «Mis propiedades» muestra 8 de 20');
  ok(await page.$eval('#inputBuscadorPropiedades', n => !n.classList.contains('oculto')), '2b. aparece el filtro porque hay más de 8');
  await page.click('#propiedadesPie [data-ir="3"]'); await dormir(200);
  ok(await page.$$eval('.propiedad-card', n => n.length) === 4, '2c. la tercera página trae las 4 restantes');
  await page.type('#inputBuscadorPropiedades', 'prueba 17'); await dormir(400);
  ok(await page.$$eval('.propiedad-card', n => n.map(c => c.textContent).join()).then(t => /Hotel Prueba 17/.test(t)), '2d. filtrar por nombre encuentra la propiedad');

  // ---- Usuarios
  await page.hover('#homeSidebar'); await dormir(300);
  await page.click('#navUsuarios'); await page.waitForSelector('.usuario-fila'); await dormir(600);
  ok(await page.$$eval('.usuario-fila', n => n.length) === 10, '3. Usuarios muestra 10 por página (de 27)');
  ok((await page.$eval('#usuariosPie .paginador-info', n => n.textContent)).includes('1–10 de 27'), '3b. dice «Mostrando 1–10 de 27»');
  await page.click('#usuariosPie [data-ir="3"]'); await dormir(300);
  ok(await page.$$eval('.usuario-fila', n => n.length) === 7, '3c. la página 3 trae 7');
  await page.select('#usuariosFiltros select[data-clave="rol"]', 'Administrador'); await dormir(300);
  ok(await page.$$eval('.usuario-fila', n => n.length) === 3, '3d. filtrar por rol Administrador deja 3 personas (y vuelve a la página 1)');
  await page.click('#usuariosFiltros .lista-limpiar'); await dormir(300);
  await page.type('#inputBuscadorUsuarios', 'persona27@'); await dormir(400);
  ok(await page.$$eval('.usuario-fila', n => n.length) === 1, '3e. buscar por correo encuentra a una persona');
  await page.click('#usuariosFiltros .lista-limpiar'); await dormir(300);
  await page.select('#usuariosFiltros select[data-clave="hotel"]', 'Hotel Prueba 2'); await dormir(300);
  ok((await page.$eval('#usuariosPie .paginador-info', n => n.textContent)).includes('de 13'), '3f. filtrar por hotel cuenta 13 personas');
  await page.click('#usuariosFiltros .lista-limpiar'); await dormir(200);
  await page.select('#usuariosFiltros select[data-clave="estado"]', 'Pendiente_Aprobacion'); await dormir(300);
  ok(await page.$$eval('.usuario-fila', n => n.length) === 1, '3g. filtrar por estado pendiente deja 1');
  await page.type('#inputBuscadorUsuarios', 'zzz'); await dormir(400);
  ok(await page.$eval('#usuariosGrid', n => /Ningún usuario coincide/.test(n.textContent)), '3h. sin coincidencias, lo explica en vez de dejar la lista vacía');

  // ---- Logs
  await page.hover('#homeSidebar'); await dormir(300);
  await page.click('#navLogs'); await page.waitForSelector('.log-fila'); await dormir(600);
  ok(await page.$$eval('.log-fila', n => n.length) === 25, '4. Logs muestra 25 por página (de 60)');
  await page.select('#logsFiltros select[data-clave="estado"]', 'Fallida'); await dormir(300);
  ok(await page.$$eval('.log-fila', n => n.length) === 6, '4b. filtrar por estado «Fallida» deja 6');
  await page.click('#logsFiltros .lista-limpiar'); await dormir(300);
  await page.select('#logsFiltros select[data-clave="usuario"]', 'Luis Pérez'); await dormir(300);
  ok(await page.$$eval('.log-fila', n => n.length) === 20, '4c. filtrar por usuario deja 20');
  await page.click('#logsFiltros .lista-limpiar'); await dormir(300);
  await page.$eval('#logsFiltros input[data-clave="desde"]', n => { n.value = '2026-12-20'; n.dispatchEvent(new Event('change', { bubbles: true })); }); await dormir(300);
  const filasDesde = await page.$$eval('.log-fila', n => n.length);
  ok(filasDesde > 0 && filasDesde < 60, '4d. el filtro de fecha «desde» reduce la lista: ' + filasDesde);

  // 6. Modales del perfil: los avisos de validación se muestran y el apartado se llama «Bitácora»
  ok(await page.$eval('#navLogs .sidebar-label', n => n.textContent.trim()) === 'Bitácora', '6a. el menú dice «Bitácora»');
  await page.evaluate(() => mostrarVistaPerfil()); await dormir(1200);
  await page.evaluate(() => abrirModalCambiarContrasena()); await dormir(400);
  await page.click('#btnConfirmarContrasena'); await dormir(300);
  ok(await page.$eval('#errorContrasenaActual', n => n.classList.contains('visible') && /actual/i.test(n.textContent)), '6b. sin contraseña actual se muestra el aviso');
  await page.type('#inputContrasenaActual', 'x'); await page.type('#inputContrasenaNueva', 'corta'); await page.click('#btnConfirmarContrasena'); await dormir(300);
  ok(await page.$eval('#errorContrasenaNueva', n => n.classList.contains('visible') && /8 caracteres/.test(n.textContent)), '6c. una contraseña corta muestra el aviso');
  ok((await page.$eval('#modalCambiarContrasena .modal-content', n => getComputedStyle(n).textAlign)) === 'left', '6d. el modal del perfil se alinea a la izquierda');
  await page.keyboard.press('Escape'); await dormir(400);
  await page.evaluate(() => abrirModalEditarPerfil()); await dormir(400);
  await page.$eval('#inputNombreCompleto', n => { n.value = 'ab'; });
  await page.click('#btnGuardarPerfil'); await dormir(300);
  ok(await page.$eval('#errorNombreCompleto', n => n.classList.contains('visible')), '6e. un nombre muy corto muestra el aviso');
  await page.keyboard.press('Escape'); await dormir(300);

  // 7. Configuración se ve aunque antes se haya visitado otra sección (la plantilla oculta no debe quedar con display:none)
  await page.evaluate(() => document.getElementById('navUsuarios').click()); await dormir(800);
  await page.evaluate(() => document.getElementById('navConfiguracion').click()); await dormir(1200);
  ok(await page.evaluate(() => { const c = document.querySelector('.home-content #configuracionContainer'); return !!c && c.offsetHeight > 200; }), '7. Configuración se muestra tras haber visitado Usuarios');

  ok(errores.length === 0, '5. sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fallos ? '\n' + fallos + ' FALLO(S)' : '\nTODO OK'); process.exit(fallos ? 1 : 0);
})();
