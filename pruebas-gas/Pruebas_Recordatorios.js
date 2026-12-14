/**
 * Recordatorios semanales y configuración con servicios REALES: hoja "Configuracion", fechas que devuelve Sheets, candado, propiedades del
 * script, disparadores de tiempo y los correos capturados (nunca se envía uno de verdad).
 */
function registrarPruebasRecordatorios_() {
  suite_('Recordatorios reales', function () {
    const antes = function (dias) { return new Date(Date.now() - dias * 86400000); };
    const HANDLER = 'enviarRecordatoriosSemanales';
    const disparadoresDelModulo = function () {
      return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === HANDLER; });
    };
    const quitarDisparadores = function () { disparadoresDelModulo().forEach(function (t) { ScriptApp.deleteTrigger(t); }); };
    const filaDeArchivo = function (id, idCarpeta, fecha) {
      const f = new Array(ENCABEZADOS_PRUEBA_.Archivos.length).fill('');
      f[0] = id; f[1] = idCarpeta; f[2] = 'df-' + id; f[3] = id + '.pdf'; f[10] = fecha;
      return f;
    };

    /** Deja la hoja Configuracion vacía (se vuelve a crear sola con sus valores) y los datos de partida con fechas de antigüedad conocidas. */
    function prepararDatos_() {
      quitarDisparadores();
      PropertiesService.getScriptProperties().deleteProperty('RECORDATORIOS_ULTIMA_SEMANA');
      const cfg = hojaDePrueba_('Configuracion', ['Clave', 'Valor', 'Descripcion']);
      vaciarHoja_(cfg);
      cacheBorrar_('config_sistema');

      // Hoteles: Distrito (activo), 84DC (45 días), Hotel Secreto (sin archivos, alta hace 100 días; el nombre trae HTML), futuro y corporativo (recién creados)
      const hoteles = hojaDePrueba_('Hoteles'); vaciarHoja_(hoteles);
      escribirFilas_(hoteles, [['H1', 'Distrito', 'M1', 'carpeta-h1', antes(400)], ['H2', '84DC', 'M1', 'carpeta-h2', antes(400)],
        ['H3', 'Hotel <b>Secreto</b>', 'M2', 'carpeta-h3', antes(100)], ['H4', 'Hotel Futuro', 'M3', 'carpeta-h4', antes(10)], ['HC', 'Corporativo', 'M4', 'carpeta-hc', antes(10)]]);
      const carpetas = hojaDePrueba_('Carpetas'); vaciarHoja_(carpetas);
      escribirFilas_(carpetas, [['C1', 'H1', '', 'IT', 'd1', antes(300), ''], ['C2', 'H2', '', 'IT', 'd2', antes(300), ''], ['C2b', 'H2', '', 'Sub', 'd2b', antes(200), 'C2']]);
      const archivos = hojaDePrueba_('Archivos'); vaciarHoja_(archivos);
      escribirFilas_(archivos, [filaDeArchivo('A1', 'C1', antes(5)), filaDeArchivo('A2', 'C2b', antes(45))]);

      // Dos cuentas del presidente (administrador y superadministrador, con y sin mayúsculas) que NO deben recibir nada
      const usuarios = hojaDePrueba_('Usuarios');
      const filas = usuariosFicticios_().concat([
        [7, 'Presidente', 'jcgalindo@oxohotel.com', HASH_FICTICIO_, 2, 'Activo', '2026-01-01', 'TODOS'],
        [8, 'Presidente Super', 'JCGalindo@OxoHotel.com', HASH_FICTICIO_, 3, 'Activo', '2026-01-01', '']]);
      vaciarHoja_(usuarios); escribirFilas_(usuarios, filas);
      limpiarCachesDePrueba_();
      nuevaEjecucion_();
      CORREOS_CAPTURADOS_ = [];
    }
    const destinos = function () { return CORREOS_CAPTURADOS_.map(function (c) { return String(c.para).toLowerCase(); }).sort(); };

    prueba_('la hoja Configuracion se crea sola, con los 8 ajustes y todo apagado', function () {
      prepararDatos_();
      const cfg = leerConfiguracion_();
      const hoja = hojaDePrueba_('Configuracion');
      afirmarIgual_(hoja.getLastRow(), 9, 'encabezado + 8 ajustes');
      afirmarIgual_(cfg.recordatorios_activos, 'no', 'nace apagado');
      afirmar_(cfg.correos_excluidos.indexOf('jcgalindo@oxohotel.com') !== -1, 'jcgalindo está en la lista de excluidos desde el principio');
      nuevaEjecucion_();
      afirmarIgual_(leerConfiguracion_().dias_inactividad, '30', 'se lee igual desde la hoja y el caché');
    });

    prueba_('mide cada hotel con las fechas reales de Sheets y decide a quién avisar', function () {
      prepararDatos_();
      const r = ejecutarRecordatorios_({ simular: true });
      afirmar_(r.success && r.simulado, 'el simulacro responde');
      afirmarIgual_(r.hotelesTotales, 5, 'los 5 hoteles de la hoja');
      afirmarIgual_(r.hotelesInactivos, 2, 'inactivos: 84DC (45 días) y Hotel Secreto (100); el nuevo y el corporativo llevan 10 días');
      const por = {}; r.envios.forEach(function (e) { por[e.email] = e; });
      afirmarIgual_(Object.keys(por).sort(), ['admin.84dc@pruebas.oxo', 'admin.todos@pruebas.oxo', 'sa@pruebas.oxo'], 'quién recibiría');
      afirmarIgual_(por['admin.84dc@pruebas.oxo'].hoteles.map(function (h) { return h.nombre; }), ['84DC'], 'el administrador de 84DC solo recibe lo suyo');
      afirmarIgual_(por['admin.todos@pruebas.oxo'].hoteles.length, 2, 'con TODOS: los dos inactivos en un solo correo');
      afirmar_(por['sa@pruebas.oxo'].escalado && por['sa@pruebas.oxo'].hoteles.length === 1, 'el superadministrador solo recibe lo escalado (100 días)');
      afirmar_(!por['admin.distrito@pruebas.oxo'], 'Distrito está al día: su administrador no recibe nada');
      afirmarIgual_(r.omitidos.length, 2, 'las dos cuentas del presidente quedan omitidas por exclusión');
      afirmarIgual_(CORREOS_CAPTURADOS_.length, 0, 'un simulacro no envía nada');
    });

    prueba_('apagado no envía; encendido envía un correo por persona, con noReply y sin tocar al presidente', function () {
      prepararDatos_();
      const apagado = ejecutarRecordatorios_({});
      afirmarIgual_([apagado.enviados, CORREOS_CAPTURADOS_.length], [0, 0], 'recién creado el sistema no sale nada');

      const guardado = guardarConfiguracionSistema(tokenDePrueba_(1), { recordatorios_activos: 'si' });
      afirmar_(guardado.success === true, 'el superadministrador enciende los recordatorios: ' + (guardado.message || ''));
      quitarDisparadores();
      nuevaEjecucion_();
      const r = ejecutarRecordatorios_({});
      afirmarIgual_(r.enviados, 3, 'tres personas');
      afirmarIgual_(destinos(), ['admin.84dc@pruebas.oxo', 'admin.todos@pruebas.oxo', 'sa@pruebas.oxo'], 'a quiénes llegó');
      afirmar_(CORREOS_CAPTURADOS_.every(function (c) { return c.noReply; }), 'todos salen con noReply');
      afirmar_(!CORREOS_CAPTURADOS_.some(function (c) { return /jcgalindo/i.test(c.para + c.bcc); }), 'ninguno llega al presidente');
      const html = CORREOS_CAPTURADOS_.filter(function (c) { return c.para === 'admin.todos@pruebas.oxo'; })[0].html;
      afirmar_(html.indexOf('Hotel &lt;b&gt;Secreto&lt;/b&gt;') !== -1 && html.indexOf('<b>Secreto</b>') === -1, 'el nombre del hotel va escapado');
      afirmar_(html.indexOf('Aún no sube archivos') !== -1 && html.indexOf('Hace 45 días') !== -1, 'el correo cuenta el atraso con fechas reales');
      nota_('Asunto de ejemplo: ' + CORREOS_CAPTURADOS_[0].asunto + ' · tamaño del HTML: ' + html.length + ' caracteres');
    });

    prueba_('la misma semana no se repite (propiedad real del script) y forzar sí envía', function () {
      prepararDatos_();
      afirmar_(guardarConfiguracionSistema(tokenDePrueba_(1), { recordatorios_activos: 'si' }).success, 'encender');
      quitarDisparadores(); nuevaEjecucion_();
      afirmarIgual_(ejecutarRecordatorios_({}).enviados, 3, 'primera vez');
      CORREOS_CAPTURADOS_ = []; nuevaEjecucion_();
      const segunda = ejecutarRecordatorios_({});
      afirmarIgual_([segunda.enviados, CORREOS_CAPTURADOS_.length], [0, 0], 'segunda vez la misma semana');
      afirmarIgual_(ejecutarRecordatorios_({ forzar: true }).enviados, 3, 'forzado vuelve a enviar');
    });

    prueba_('la función que ejecuta el disparador corre con el candado real', function () {
      prepararDatos_();
      afirmar_(guardarConfiguracionSistema(tokenDePrueba_(1), { recordatorios_activos: 'si' }).success, 'encender');
      quitarDisparadores(); nuevaEjecucion_();
      const r = enviarRecordatoriosSemanales();
      afirmarIgual_(r.enviados, 3, 'envía lo mismo que la ejecución directa');
    });

    prueba_('el disparador semanal real se crea, se reemplaza y se quita', function () {
      prepararDatos_();
      try {
        const t = tokenDePrueba_(1);
        const g1 = guardarConfiguracionSistema(t, { recordatorios_activos: 'si', recordatorios_dia: 'viernes', recordatorios_hora: '9' });
        afirmar_(g1.success && g1.programado === true, 'al encender se programa: ' + JSON.stringify(g1));
        let ds = disparadoresDelModulo();
        afirmarIgual_(ds.length, 1, 'un solo disparador');
        afirmar_(ds[0].getEventType() === ScriptApp.EventType.CLOCK, 'es de tiempo (reloj)');
        nuevaEjecucion_();
        guardarConfiguracionSistema(t, { recordatorios_dia: 'miercoles', recordatorios_hora: '7' });
        afirmarIgual_(disparadoresDelModulo().length, 1, 'al cambiar el día se reemplaza, no se duplica');
        nuevaEjecucion_();
        const g3 = guardarConfiguracionSistema(t, { recordatorios_activos: 'no' });
        afirmar_(g3.success && g3.programado === false, 'al apagar no queda programado');
        afirmarIgual_(disparadoresDelModulo().length, 0, 'sin disparador');
      } finally { quitarDisparadores(); }
    });

    prueba_('solo un superadministrador puede ver, cambiar, simular o enviar', function () {
      prepararDatos_();
      const contarAuditoria_ = function () { return hojaDePrueba_('Auditoria').getDataRange().getValues().filter(function (f) { return f[3] === 'CONFIGURACION_SISTEMA'; }).length; };
      const auditoriaAntes = contarAuditoria_();
      const admin = tokenDePrueba_(2), normal = tokenDePrueba_(5), sa = tokenDePrueba_(1);
      afirmar_(obtenerConfiguracionSistema(admin).success === false, 'el administrador no ve la configuración');
      afirmar_(guardarConfiguracionSistema(admin, { dias_inactividad: '5' }).success === false, 'el administrador no la cambia');
      afirmar_(previsualizarRecordatorios(normal).success === false, 'un usuario normal no simula');
      afirmar_(enviarRecordatoriosAhora(normal).success === false, 'ni envía');
      afirmar_(obtenerConfiguracionSistema('token-inventado').success === false, 'sin sesión válida no hay acceso');
      const v = obtenerConfiguracionSistema(sa);
      afirmar_(v.success && v.items.length === 8, 'el superadministrador ve los 8 ajustes');
      afirmar_(guardarConfiguracionSistema(sa, { dias_inactividad: '90', dias_escalamiento: '30' }).success === false, 'el escalamiento menor que la inactividad se rechaza');
      afirmarIgual_(leerConfiguracion_().dias_inactividad, '30', 'lo rechazado no se guardó');
      afirmar_(enviarRecordatoriosAhora(sa).success === false, '«enviar ahora» con el interruptor apagado se niega');
      afirmarIgual_(contarAuditoria_(), auditoriaAntes, 'lo rechazado no deja rastro de cambio');
    });

    prueba_('guardar un cambio queda en la hoja y en la auditoría, y se ve al instante', function () {
      prepararDatos_();
      const sa = tokenDePrueba_(1);
      afirmar_(guardarConfiguracionSistema(sa, { dias_inactividad: '20', correos_excluidos: 'jcgalindo@oxohotel.com; otra@pruebas.oxo' }).success, 'guardar');
      nuevaEjecucion_();
      const cfg = leerConfiguracion_();
      afirmarIgual_([cfg.dias_inactividad, cfg.correos_excluidos], ['20', 'jcgalindo@oxohotel.com, otra@pruebas.oxo'], 'se lee lo nuevo');
      afirmar_(hojaDePrueba_('Auditoria').getDataRange().getValues().some(function (f) { return f[3] === 'CONFIGURACION_SISTEMA'; }), 'queda en la auditoría');
      CORREOS_CAPTURADOS_ = [];
      afirmar_(enviarCorreoAutomatico_({ to: 'otra@pruebas.oxo', subject: 's', htmlBody: 'h', noReply: true }) === false, 'el nuevo excluido deja de recibir correos automáticos');
      afirmarIgual_(CORREOS_CAPTURADOS_.length, 0, 'y no se capturó ninguno');
    });
  });
}
