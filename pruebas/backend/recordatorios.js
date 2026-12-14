// Recordatorios semanales y configuración (backend/Recordatorios.js): medición por hotel, a quién se avisa, exclusiones, piloto, semana única,
// validación de la configuración y permisos. Sin Apps Script real: hojas y correos simulados.
const fs = require('fs'), vm = require('vm');
const REPO = require('path').join(__dirname, '..', '..') + '/';

class Hoja {
  constructor(n, filas) { this.nombre = n; this.filas = filas.map(f => f.slice()); }
  ancho() { return this.filas.reduce((m, f) => Math.max(m, f.length), 0); }
  pad(f) { const o = f.slice(); while (o.length < this.ancho()) o.push(''); return o; }
  getDataRange() { const s = this; return { getValues: () => s.filas.map(f => s.pad(f)) }; }
  getLastRow() { return this.filas.length; }
  getLastColumn() { return this.ancho(); }
  appendRow(f) { this.filas.push(f.slice()); }
  getRange(r, c, nr = 1, nc = 1) {
    const s = this;
    return {
      getValue() { return (s.filas[r - 1] || [])[c - 1]; },
      setValue(v) { while (s.filas.length < r) s.filas.push([]); while (s.filas[r - 1].length < c) s.filas[r - 1].push(''); s.filas[r - 1][c - 1] = v; },
      getValues() { const o = []; for (let i = 0; i < nr; i++) o.push(s.pad(s.filas[r - 1 + i] || []).slice(c - 1, c - 1 + nc)); return o; },
      setValues(v) { v.forEach((fila, i) => { while (s.filas.length < r + i) s.filas.push([]); fila.forEach((x, j) => { while (s.filas[r - 1 + i].length < c + j) s.filas[r - 1 + i].push(''); s.filas[r - 1 + i][c - 1 + j] = x; }); }); }
    };
  }
}

let reloj = 1000000;
const almacen = new Map();
const CacheServiceMock = { getScriptCache: () => ({
  get: k => { const e = almacen.get(k); return e && e.exp > reloj ? e.v : null; },
  getAll: ks => { const o = {}; ks.forEach(k => { const e = almacen.get(k); if (e && e.exp > reloj) o[k] = e.v; }); return o; },
  put: (k, v, ttl) => almacen.set(k, { v, exp: reloj + ttl * 1000 }),
  putAll: (o, ttl) => Object.keys(o).forEach(k => almacen.set(k, { v: o[k], exp: reloj + ttl * 1000 })),
  remove: k => almacen.delete(k)
}) };

const AHORA = new Date(2026, 11, 14, 8, 0, 0);
const dias = n => new Date(AHORA.getTime() - n * 86400000);
const U = (id, nombre, email, rol, hoteles, estado) => [id, nombre, email, 'h', rol, estado || 'Activo', '2026-01-01', hoteles];
const hojas = {
  Usuarios: new Hoja('Usuarios', [['ID_Usuario', 'Nombre_Completo', 'Email', 'Contraseña_Hash', 'Rol', 'Estado', 'Fecha_Registro', 'Hoteles_Permitidos'],
    U(1, 'Sara Super', 'sa@x.com', 3, ''), U(2, 'Ana Admin', 'a2@x.com', 2, 'H1'), U(3, 'Luis Admin', 'a3@x.com', 2, 'H1,H2'),
    U(4, 'Todos Admin', 'a4@x.com', 2, 'TODOS'), U(5, 'Normal', 'n5@x.com', 1, 'H1'), U(6, 'Presidente', 'jcgalindo@oxohotel.com', 2, 'TODOS'),
    U(7, 'Super Dos', 'sa2@x.com', 3, ''), U(8, 'Admin Inactivo', 'a8@x.com', 2, 'H1', 'Pendiente_Aprobacion'), U(9, 'Admin H4', 'a9@x.com', 2, 'H4'),
    U(10, 'Presi Super', 'JCGalindo@OxoHotel.com', 3, '')]),
  Roles: new Hoja('Roles', [['ID_Rol', 'Nombre_Rol']]),
  Modulos: new Hoja('Modulos', [['ID_Modulo', 'Nombre_Modulo', 'Orden'], ['M1', 'Operación', 1]]),
  Hoteles: new Hoja('Hoteles', [['ID_Hotel', 'Nombre_Hotel', 'ID_Modulo', 'DriveFolderId', 'Fecha_Creacion'],
    ['H1', 'Distrito', 'M1', 'fa', dias(400)], ['H2', '84DC', 'M1', 'fb', dias(400)], ['H3', 'Coco', 'M1', 'fc', dias(400)],
    ['H4', 'Nuevo', 'M1', 'fd', dias(10)], ['H5', 'Waya <b>', 'M1', 'fe', dias(100)]]),
  Carpetas: new Hoja('Carpetas', [['ID_Carpeta', 'ID_Hotel', 'ID_Plantilla', 'Nombre_Carpeta', 'DriveFolderId', 'Fecha_Creacion', 'ID_Padre'],
    ['C1', 'H1', '', 'IT', 'd1', dias(300), ''], ['C2', 'H2', '', 'IT', 'd2', dias(300), ''], ['C3', 'H3', '', 'IT', 'd3', dias(300), ''],
    ['C3b', 'H3', '', 'Sub', 'd3b', dias(200), 'C3'], ['C5', 'H5', '', 'IT', 'd5', dias(90), '']]),
  Archivos: new Hoja('Archivos', [['ID_Archivo', 'ID_Carpeta', 'DriveFileId', 'Nombre_Archivo', 'Fecha_Creacion'],
    ['A1', 'C1', 'x', 'a.pdf', dias(5)], ['A2', 'C2', 'x', 'b.pdf', dias(45)], ['A3', 'C3b', 'x', 'c.pdf', dias(70)], ['A4', 'C3', 'x', 'd.pdf', dias(2)]]),
  Sesiones: new Hoja('Sesiones', [['ID_Sesion', 'ID_Usuario', 'Token', 'Fecha_Creacion', 'Fecha_Expiracion', 'Estado']]),
  Auditoria: new Hoja('Auditoria', [['ID_Auditoria', 'ID_Usuario', 'Email_Usuario', 'Tipo_Accion', 'Descripcion', 'Entidad_Afectada', 'Fecha_Hora', 'Estado']])
};

const correos = [];
const propiedades = {};
const disparadores = [];
const sandbox = {
  console, Logger: { log: () => {} }, Date, Math, JSON, Set,
  SpreadsheetApp: { flush() {}, openById: () => ({ getSheetByName: n => hojas[n] || null, insertSheet: n => (hojas[n] = new Hoja(n, [])) }) },
  CacheService: CacheServiceMock,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in propiedades ? propiedades[k] : '1'), setProperty: (k, v) => { propiedades[k] = v; } }) },
  LockService: { getScriptLock: () => ({ hasLock() { return false; }, waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
  MailApp: { sendEmail: o => correos.push(o) },
  ScriptApp: {
    WeekDay: { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 },
    getProjectTriggers: () => disparadores.map(d => ({ getHandlerFunction: () => d.fn, id: d })),
    deleteTrigger: t => { const i = disparadores.indexOf(t.id); if (i !== -1) disparadores.splice(i, 1); },
    newTrigger: fn => { const d = { fn }; const b = { timeBased: () => b, onWeekDay: x => { d.dia = x; return b; }, atHour: h => { d.hora = h; return b; }, create: () => { disparadores.push(d); return d; } }; return b; }
  },
  Utilities: { formatDate: () => '2026-12-14', getUuid: () => 'uuid-' + Math.random(), base64Encode: () => 'h' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2), computeDigest: () => [1], DigestAlgorithm: { SHA_256: 'x' } },
  ContentService: { createTextOutput: t => ({ texto: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  Session: { getScriptTimeZone: () => 'America/Bogota' }
};
vm.createContext(sandbox);
['Drive.js', 'Inicio.js', 'Cache.js', 'CacheArchivos.js', 'Metricas.js', 'Acceso.js', 'Roles.js', 'AlcanceAdmin.js', 'Usuario.js', 'Recursos.js', 'Avisos.js', 'Auth.js', 'Correos.js', 'Registro.js', 'Recordatorios.js']
  .forEach(f => vm.runInContext(fs.readFileSync(REPO + 'backend/' + f, 'utf8'), sandbox, { filename: f }));
vm.runInContext(fs.readFileSync(REPO + 'Code.js', 'utf8'), sandbox, { filename: 'Code.js' });
vm.runInContext('this.F = { actividadPorHotel_, planRecordatorios_, enviarCorreoAutomatico_, ejecutarRecordatorios_, validarConfiguracion_, leerConfiguracion_, obtenerConfiguracionSistema, guardarConfiguracionSistema, previsualizarRecordatorios, enviarRecordatoriosAhora, instalarDisparadorRecordatorios_, crearSesionUsuario_, ACCIONES_PERMITIDAS_, correoExcluido_ };', sandbox);
const F = sandbox.F;
const nuevaEjecucion = () => vm.runInContext('_memoCache_={};_spreadsheetEjecucion_=null;_cacheIndiceHojas_={};_genArchivos_=null', sandbox);
const sesion = id => { const u = hojas.Usuarios.filas.find(f => String(f[0]) === String(id)); return F.crearSesionUsuario_({ ID_Usuario: id, Nombre_Completo: u[1], Email: u[2], ID_Rol: u[4], Rol: 'x' }); };
const fijarConfig = (clave, valor) => {
  const h = hojas.Configuracion; const fila = h.filas.find(f => f[0] === clave); fila[1] = valor; almacen.clear(); nuevaEjecucion();
};

let fallos = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallos++; };
const nombres = e => e.hoteles.map(h => h.nombre).sort().join(',');
const porCorreo = (plan, email) => plan.envios.find(e => e.email.toLowerCase() === email.toLowerCase());

// ---------- 1. Medición por hotel
nuevaEjecucion();
const hoteles = sandbox.vm_hoteles = null;
const tabla = n => { const f = hojas[n].filas; return f.slice(1).map(r => Object.fromEntries(f[0].map((h, i) => [h, r[i]]))); };
const act = F.actividadPorHotel_(tabla('Hoteles'), tabla('Carpetas'), tabla('Archivos'), AHORA, 30);
const de = id => act.find(h => h.id === id);
ok(de('H1').diasSinActividad === 5 && de('H1').recientes === 1, '1. Distrito: último archivo hace 5 días y 1 en los últimos 30');
ok(de('H2').diasSinActividad === 45 && de('H2').recientes === 0, '1b. 84DC: 45 días, ninguno reciente');
ok(de('H3').diasSinActividad === 2 && de('H3').total === 2, '1c. Coco: la subcarpeta cuenta para su hotel (2 archivos), el último hace 2 días');
ok(de('H4').diasSinActividad === 10 && de('H4').ultimo === null, '1d. hotel nuevo sin archivos: se cuenta desde que se dio de alta (10 días)');
ok(de('H5').diasSinActividad === 100, '1e. hotel sin archivos desde hace 100 días: 100 días de atraso');

// ---------- 2. A quién se avisa
const cfgBase = { dias_inactividad: '30', dias_escalamiento: '60', hoteles_piloto: '', correos_excluidos: 'jcgalindo@oxohotel.com' };
const usuarios = tabla('Usuarios').map(u => ({ id: String(u.ID_Usuario), nombre: u.Nombre_Completo, email: u.Email, rol: u.Rol, estado: u.Estado, hoteles: u.Hoteles_Permitidos }));
const plan = F.planRecordatorios_(act, usuarios, cfgBase);
ok(plan.inactivos.map(h => h.nombre).join(',') === 'Waya <b>,84DC', '2. inactivos (≥30 días), de más a menos atrasado: Waya, 84DC (Nuevo con 10 días y los activos no entran)');
ok(porCorreo(plan, 'a2@x.com') === undefined, '2b. el administrador solo de Distrito (al día) no recibe nada: no se mandan correos de «todo bien»');
ok(nombres(porCorreo(plan, 'a3@x.com')) === '84DC', '2c. administrador de Distrito y 84DC: solo le llega 84DC');
ok(nombres(porCorreo(plan, 'a4@x.com')) === '84DC,Waya <b>', '2d. administrador con TODOS: recibe todos los inactivos en un solo correo');
ok(porCorreo(plan, 'n5@x.com') === undefined, '2e. un usuario normal nunca recibe recordatorios');
ok(porCorreo(plan, 'a8@x.com') === undefined, '2f. una cuenta que no está activa no recibe nada');
ok(porCorreo(plan, 'a9@x.com') === undefined, '2g. administrador del hotel nuevo (aún no atrasado): nada');
ok(nombres(porCorreo(plan, 'sa@x.com')) === 'Waya <b>' && porCorreo(plan, 'sa@x.com').escalado, '2h. superadministrador: solo lo que llegó al escalamiento (100 días); 84DC con 45 no');

// ---------- 3. Exclusiones
ok(porCorreo(plan, 'jcgalindo@oxohotel.com') === undefined && porCorreo(plan, 'JCGalindo@OxoHotel.com') === undefined, '3. jcgalindo no recibe nada ni como administrador (TODOS) ni como superadministrador, sin importar mayúsculas');
ok(plan.omitidos.length === 2 && plan.omitidos.every(o => o.motivo === 'excluido'), '3b. quedan registrados como omitidos por exclusión: ' + plan.omitidos.length);
const sinLista = F.planRecordatorios_(act, usuarios, Object.assign({}, cfgBase, { correos_excluidos: '' }));
ok(!porCorreo(sinLista, 'jcgalindo@oxohotel.com') && !porCorreo(sinLista, 'JCGalindo@OxoHotel.com'), '3c. aunque alguien borre la lista de la hoja, la protección de seguridad lo sigue excluyendo');

// ---------- 4. Piloto y hoteles sin responsable
const piloto = F.planRecordatorios_(act, usuarios, Object.assign({}, cfgBase, { hoteles_piloto: 'H2' }));
ok(piloto.inactivos.length === 1 && nombres(porCorreo(piloto, 'a3@x.com')) === '84DC' && nombres(porCorreo(piloto, 'a4@x.com')) === '84DC' && !porCorreo(piloto, 'sa@x.com'), '4. con piloto «H2» solo entra 84DC; el superadmin no recibe nada (no llegó a 60 días)');
ok(plan.sinResponsable.map(h => h.nombre).join(',') === 'Waya <b>', '4b. se informa qué hotel inactivo no tiene ningún administrador asignado: ' + plan.sinResponsable.map(h => h.nombre));

// ---------- 5. enviarCorreoAutomatico_
correos.length = 0;
F.enviarCorreoAutomatico_({ to: 'x@x.com', bcc: 'jcgalindo@oxohotel.com, y@x.com', subject: 's', htmlBody: 'h' });
ok(correos.length === 1 && correos[0].to === 'x@x.com' && correos[0].bcc === 'y@x.com', '5. quita al excluido de la copia oculta y deja a los demás');
correos.length = 0;
const r2 = F.enviarCorreoAutomatico_({ to: 'JCGALINDO@oxohotel.com', subject: 's', htmlBody: 'h' });
ok(correos.length === 0 && r2 === false, '5b. si el único destinatario está excluido, no se envía nada');
correos.length = 0;
F.enviarCorreoAutomatico_({ to: 'jcgalindo@oxohotel.com', bcc: 'a@x.com,b@x.com', subject: 's', htmlBody: 'h' });
ok(correos.length === 1 && correos[0].to === 'a@x.com' && correos[0].bcc === 'b@x.com', '5c. si «para» queda vacío, el primero de la copia pasa a ser «para»');

// ---------- 6. Ejecución completa
nuevaEjecucion(); almacen.clear(); correos.length = 0;
const apagado = F.ejecutarRecordatorios_({ ahora: AHORA });
ok(apagado.enviados === 0 && /apagados/.test(apagado.motivo) && correos.length === 0, '6. recién instalado, el interruptor nace apagado: no se envía nada');
const simulacro = F.ejecutarRecordatorios_({ simular: true, ahora: AHORA });
ok(simulacro.simulado && simulacro.envios.length === 4 && correos.length === 0, '6b. el simulacro lista a quién le llegaría (4 personas: 2 administradores y 2 superadministradores) sin enviar nada');
fijarConfig('recordatorios_activos', 'si');
nuevaEjecucion(); correos.length = 0;
const real = F.ejecutarRecordatorios_({ ahora: AHORA });
ok(real.enviados === 4 && correos.length === 4, '6c. encendido: se envía un correo a cada una de las 4 personas (' + real.enviados + ')');
ok(correos.every(c => c.noReply === true), '6d. todos salen con noReply');
ok(!correos.some(c => /jcgalindo/i.test(c.to + (c.bcc || ''))), '6e. ningún correo sale hacia jcgalindo');
const cuerpoAdmin = correos.find(c => c.to === 'a4@x.com');
ok(/&lt;b&gt;/.test(cuerpoAdmin.htmlBody) && !/Waya <b>/.test(cuerpoAdmin.htmlBody), '6f. el nombre del hotel se escapa en el correo (sin HTML inyectado)');
ok(/Aún no sube archivos/.test(cuerpoAdmin.htmlBody) && /Hace 45 días/.test(cuerpoAdmin.htmlBody), '6g. el correo dice «Hace 45 días» y «Aún no sube archivos»');
correos.length = 0; nuevaEjecucion();
const repetido = F.ejecutarRecordatorios_({ ahora: AHORA });
ok(repetido.enviados === 0 && correos.length === 0 && /Ya se enviaron/.test(repetido.motivo), '6h. una segunda ejecución la misma semana no vuelve a enviar');
const forzado = F.ejecutarRecordatorios_({ ahora: AHORA, forzar: true });
ok(forzado.enviados === 4 && correos.length === 4, '6i. forzar sí envía de nuevo');
const lunesSiguiente = new Date(AHORA.getTime() + 7 * 86400000);
correos.length = 0;
ok(F.ejecutarRecordatorios_({ ahora: lunesSiguiente }).enviados === 4, '6j. a la semana siguiente vuelve a enviar');
fijarConfig('resumen_destinatarios', 'jcgalindo@oxohotel.com'); correos.length = 0;
F.ejecutarRecordatorios_({ ahora: new Date(AHORA.getTime() + 14 * 86400000), forzar: true });
ok(!correos.some(c => /Resumen semanal/.test(c.subject)), '6k. el resumen semanal no sale si su único destinatario está excluido');
fijarConfig('resumen_destinatarios', 'jefe@x.com'); correos.length = 0;
F.ejecutarRecordatorios_({ ahora: new Date(AHORA.getTime() + 21 * 86400000), forzar: true });
ok(correos.some(c => /Resumen semanal/.test(c.subject) && c.to === 'jefe@x.com'), '6l. con un destinatario válido, el resumen sí sale');
fijarConfig('resumen_destinatarios', '');

// ---------- 7. Validación de la configuración
const v = o => F.validarConfiguracion_(o);
ok(v({ recordatorios_activos: 'quizá' }).error, '7. el interruptor solo acepta «si» o «no»');
ok(v({ recordatorios_hora: '25' }).error && !v({ recordatorios_hora: '23' }).error, '7b. la hora va de 0 a 23');
ok(v({ recordatorios_dia: 'Miércoles' }).valores.recordatorios_dia === 'miercoles', '7c. el día acepta tildes y mayúsculas');
ok(v({ recordatorios_dia: 'someday' }).error, '7d. un día inventado se rechaza');
ok(v({ dias_inactividad: '90', dias_escalamiento: '30' }).error, '7e. el escalamiento no puede ser menor que los días de inactividad');
ok(v({ correos_excluidos: 'mal-correo' }).error, '7f. un correo mal escrito se rechaza');
ok(v({ correos_excluidos: 'a@x.com; b@x.com' }).valores.correos_excluidos === 'a@x.com, b@x.com', '7g. los correos se normalizan a una lista con comas');

// ---------- 8. Permisos y guardado
nuevaEjecucion();
ok(F.obtenerConfiguracionSistema(sesion(2)).success === false, '8. un administrador no puede ver la configuración');
ok(F.guardarConfiguracionSistema(sesion(2), { dias_inactividad: '5' }).success === false, '8b. un administrador no puede cambiarla');
ok(F.previsualizarRecordatorios(sesion(5)).success === false && F.enviarRecordatoriosAhora(sesion(5)).success === false, '8c. un usuario normal tampoco puede previsualizar ni enviar');
ok(F.obtenerConfiguracionSistema('token-falso').success === false, '8d. sin sesión válida no hay acceso');
const tSA = sesion(1);
const cfgVista = F.obtenerConfiguracionSistema(tSA);
ok(cfgVista.success && cfgVista.items.length === 8 && cfgVista.items.find(i => i.clave === 'correos_excluidos').valor.includes('jcgalindo'), '8e. el superadministrador ve los 8 ajustes, con jcgalindo en la lista de excluidos');
nuevaEjecucion();
const g = F.guardarConfiguracionSistema(tSA, { recordatorios_dia: 'viernes', recordatorios_hora: '9', dias_inactividad: '20' });
ok(g.success && g.programado === true, '8f. guardar con los recordatorios encendidos programa el disparador');
ok(disparadores.length === 1 && disparadores[0].dia === 5 && disparadores[0].hora === 9 && disparadores[0].fn === 'enviarRecordatoriosSemanales', '8g. un solo disparador, el viernes a las 9');
F.guardarConfiguracionSistema(tSA, { recordatorios_activos: 'no' });
ok(disparadores.length === 0, '8h. apagar el interruptor quita el disparador');
ok(hojas.Configuracion.filas.find(f => f[0] === 'dias_inactividad')[1] === '20', '8i. el cambio quedó en la hoja de configuración');
ok(['obtenerConfiguracionSistema', 'guardarConfiguracionSistema', 'previsualizarRecordatorios', 'enviarRecordatoriosAhora'].every(a => F.ACCIONES_PERMITIDAS_.indexOf(a) !== -1), '8j. las 4 acciones están en la lista de acciones permitidas');
ok(hojas.Auditoria.filas.some(f => f[3] === 'CONFIGURACION_SISTEMA'), '8k. el cambio de configuración queda en la auditoría');
fijarConfig('recordatorios_activos', 'no');
ok(F.enviarRecordatoriosAhora(tSA).success === false, '8l. «enviar ahora» con el interruptor apagado se niega');

console.log(fallos ? '\n' + fallos + ' FALLO(S)' : '\nTODO OK');
process.exit(fallos ? 1 : 0);
