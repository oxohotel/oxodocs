/**
 * Configuración del sistema y recordatorios semanales de uso.
 *
 * Cada semana (por defecto, los lunes a las 8 a. m.) se revisa qué hoteles llevan tiempo sin subir archivos y se avisa por correo a
 * los administradores de esa propiedad, con un solo correo por persona que reúne todos sus hoteles. Cuando un hotel pasa de cierto
 * número de días sin actividad, el aviso también llega a los superadministradores (escalamiento).
 *
 * Todo se controla desde la hoja "Configuracion" (pantalla de Configuración, solo superadministradores):
 *  - recordatorios_activos   interruptor general. Nace en «no»: nada se envía hasta que alguien lo encienda a propósito.
 *  - hoteles_piloto          si trae hoteles, solo esos entran (para empezar con pocos). Vacío = todos.
 *  - correos_excluidos       personas que NO reciben ningún correo automático del sistema (recordatorios ni avisos).
 *
 * La parte que decide (actividadPorHotel_, planRecordatorios_) trabaja solo con datos que se le pasan: no lee hojas ni envía correos, así
 * se prueba sin Apps Script. Lo que envía correos pasa siempre por enviarCorreoAutomatico_, que aplica la lista de excluidos.
 */

var CONFIG_SISTEMA_DEFECTO_ = [
  ['recordatorios_activos', 'no', 'Interruptor general de los recordatorios semanales por correo («si» o «no»).'],
  ['recordatorios_dia', 'lunes', 'Día de la semana en que se envían.'],
  ['recordatorios_hora', '8', 'Hora a la que se envían (0 a 23, hora de Bogotá).'],
  ['dias_inactividad', '30', 'Días sin subir ningún archivo para considerar inactivo a un hotel.'],
  ['dias_escalamiento', '60', 'Días sin actividad a partir de los cuales el aviso también llega a los superadministradores.'],
  ['hoteles_piloto', '', 'Si tiene identificadores de hoteles separados por coma, solo esos reciben recordatorios. Vacío = todos.'],
  ['correos_excluidos', 'jcgalindo@oxohotel.com', 'Correos que NO reciben ningún correo automático del sistema, separados por coma.'],
  ['resumen_destinatarios', '', 'Correos que reciben cada semana el resumen con todos los hoteles inactivos. Vacío = nadie.']
];
var CORREOS_EXCLUIDOS_SEGURIDAD_ = ['jcgalindo@oxohotel.com']; // se aplica aunque la hoja no se pueda leer
var DIAS_SEMANA_ = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
var RECORDATORIOS_MAX_FILAS_ = 15;
var RECORDATORIOS_DISPARADOR_ = 'enviarRecordatoriosSemanales';

// ==================== Configuración ====================

function hojaConfiguracion_() {
  const ss = obtenerSpreadsheet_();
  const hoja = obtenerOCrearHoja_(ss, 'Configuracion', ['Clave', 'Valor', 'Descripcion']);
  const existentes = {};
  hoja.getDataRange().getValues().slice(1).forEach(function (f) { existentes[String(f[0] || '').trim()] = true; });
  const faltantes = CONFIG_SISTEMA_DEFECTO_.filter(function (d) { return !existentes[d[0]]; });
  if (faltantes.length) hoja.getRange(hoja.getLastRow() + 1, 1, faltantes.length, 3).setValues(faltantes);
  return hoja;
}

/** Valores de configuración (texto). Lo que falte o no se pueda leer cae en el valor por defecto. */
function leerConfiguracion_() {
  const guardado = cacheObtener_('config_sistema');
  if (guardado) return guardado;
  const generacion = cacheGeneracion_();
  const cfg = {};
  CONFIG_SISTEMA_DEFECTO_.forEach(function (d) { cfg[d[0]] = d[1]; });
  try {
    hojaConfiguracion_().getDataRange().getValues().slice(1).forEach(function (f) {
      const clave = String(f[0] || '').trim();
      if (clave) cfg[clave] = String(f[1] == null ? '' : f[1]).trim();
    });
    cacheGuardar_('config_sistema', cfg, 300, generacion);
  } catch (e) {
    Logger.log('leerConfiguracion_: se usan los valores por defecto (' + e + ')');
  }
  return cfg;
}

function listaDeTexto_(valor) {
  return String(valor == null ? '' : valor).split(/[,;\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
}

function numeroConfig_(valor, porDefecto, minimo, maximo) {
  const n = parseInt(valor, 10);
  if (isNaN(n)) return porDefecto;
  return Math.min(maximo, Math.max(minimo, n));
}

function correosExcluidos_() {
  let lista = CORREOS_EXCLUIDOS_SEGURIDAD_.slice();
  try { lista = lista.concat(listaDeTexto_(leerConfiguracion_().correos_excluidos)); } catch (e) {}
  return lista.map(function (c) { return c.toLowerCase(); });
}

function correoExcluido_(email) {
  return correosExcluidos_().indexOf(String(email || '').trim().toLowerCase()) !== -1;
}

/**
 * Único camino para los correos AUTOMÁTICOS del sistema (recordatorios y avisos): quita a quien está en la lista de excluidos y no envía
 * nada si ya no queda nadie. Los códigos de seguridad (iniciar sesión, restablecer contraseña) no pasan por aquí: los pide la propia persona.
 * Devuelve true si se envió algo.
 */
function enviarCorreoAutomatico_(opciones) {
  const excluidos = correosExcluidos_();
  const limpiar = function (lista) {
    return listaDeTexto_(lista).filter(function (c) { return excluidos.indexOf(c.toLowerCase()) === -1; });
  };
  const para = limpiar(opciones.to);
  const copia = limpiar(opciones.bcc);
  if (!para.length && !copia.length) return false;
  const envio = Object.assign({}, opciones);
  envio.to = para.length ? para.join(',') : copia[0];
  const copiaFinal = para.length ? copia : copia.slice(1);
  if (copiaFinal.length) envio.bcc = copiaFinal.join(','); else delete envio.bcc;
  MailApp.sendEmail(envio);
  return true;
}

// ==================== Lo que decide (sin hojas ni correos) ====================

function fechaDeHoja_(valor) {
  if (valor instanceof Date) return isNaN(valor.getTime()) ? null : valor;
  if (valor === null || valor === undefined || valor === '') return null;
  const d = new Date(valor);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Por hotel: cuándo se subió el último archivo, cuántos en la ventana y cuántos días lleva sin actividad. Si nunca se subió nada, se cuenta
 * desde que se dio de alta el hotel (un hotel recién creado todavía no está atrasado).
 * hoteles: [{ID_Hotel, Nombre_Hotel, Fecha_Creacion}]  carpetas: [{ID_Carpeta, ID_Hotel}]  archivos: [{ID_Carpeta, Fecha_Creacion}]
 */
function actividadPorHotel_(hoteles, carpetas, archivos, ahora, diasVentana) {
  const hotelDeCarpeta = {};
  carpetas.forEach(function (c) { hotelDeCarpeta[String(c.ID_Carpeta)] = String(c.ID_Hotel); });
  const info = {};
  hoteles.forEach(function (h) {
    const id = String(h.ID_Hotel);
    info[id] = { id: id, nombre: String(h.Nombre_Hotel || id), alta: fechaDeHoja_(h.Fecha_Creacion), ultimo: null, recientes: 0, total: 0 };
  });
  const msDia = 86400000;
  archivos.forEach(function (a) {
    const id = hotelDeCarpeta[String(a.ID_Carpeta)];
    const fecha = fechaDeHoja_(a.Fecha_Creacion);
    if (!id || !info[id] || !fecha) return;
    const h = info[id];
    h.total++;
    if (!h.ultimo || fecha > h.ultimo) h.ultimo = fecha;
    if ((ahora - fecha) / msDia <= diasVentana) h.recientes++;
  });
  return Object.keys(info).map(function (id) {
    const h = info[id];
    const referencia = h.ultimo || h.alta;
    h.diasSinActividad = referencia ? Math.max(0, Math.floor((ahora - referencia) / msDia)) : null;
    return h;
  });
}

/**
 * Quién recibe qué. Devuelve { envios: [{email, nombre, hoteles, escalado}], omitidos: [{email, motivo}], sinResponsable: [hotel], inactivos }.
 *  - Administrador (rol 2): sus hoteles inactivos (todos, si administra "TODOS").
 *  - Superadministrador (rol 3): solo los hoteles que llegaron al escalamiento.
 *  - Quien esté en correos_excluidos no recibe nada. Cuentas que no estén activas, tampoco.
 * usuarios: [{id, nombre, email, rol, estado, hoteles}]
 */
function planRecordatorios_(actividad, usuarios, cfg) {
  const umbral = numeroConfig_(cfg.dias_inactividad, 30, 1, 3650);
  const escalamiento = Math.max(umbral, numeroConfig_(cfg.dias_escalamiento, 60, 1, 3650));
  const piloto = listaDeTexto_(cfg.hoteles_piloto);
  const excluidos = listaDeTexto_(cfg.correos_excluidos).concat(CORREOS_EXCLUIDOS_SEGURIDAD_).map(function (c) { return c.toLowerCase(); });

  const inactivos = actividad.filter(function (h) {
    if (piloto.length && piloto.indexOf(h.id) === -1) return false;
    return h.diasSinActividad === null || h.diasSinActividad >= umbral;
  }).sort(function (a, b) { return (b.diasSinActividad === null ? -1 : b.diasSinActividad) - (a.diasSinActividad === null ? -1 : a.diasSinActividad); });

  const envios = [], omitidos = [], cubiertos = {};
  usuarios.forEach(function (u) {
    if (String(u.estado || '').toLowerCase() !== 'activo') return;
    const rolId = String(obtenerInfoRol_(u.rol).id);
    let propios = [];
    if (rolId === '2') {
      propios = esAccesoTotalHoteles_(u.hoteles)
        ? inactivos
        : inactivos.filter(function (h) { return listaHotelesDeValor_(u.hoteles).indexOf(h.id) !== -1; });
    } else if (rolId === '3') {
      propios = inactivos.filter(function (h) { return h.diasSinActividad !== null && h.diasSinActividad >= escalamiento; });
    }
    if (!propios.length) return;
    const email = String(u.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    if (excluidos.indexOf(email.toLowerCase()) !== -1) { omitidos.push({ email: email, motivo: 'excluido' }); return; }
    propios.forEach(function (h) { if (rolId === '2' && !esAccesoTotalHoteles_(u.hoteles)) cubiertos[h.id] = true; });
    envios.push({
      email: email, nombre: u.nombre || '', rol: rolId, hoteles: propios,
      escalado: rolId === '3'
    });
  });
  const sinResponsable = inactivos.filter(function (h) { return !cubiertos[h.id]; });
  return { envios: envios, omitidos: omitidos, sinResponsable: sinResponsable, inactivos: inactivos, umbral: umbral, escalamiento: escalamiento };
}

function textoUltimaActividad_(h) {
  if (!h.ultimo) return 'Aún no sube archivos';
  return 'Hace ' + h.diasSinActividad + ' día' + (h.diasSinActividad === 1 ? '' : 's');
}

function filasHotelesCorreo_(hoteles) {
  const mostrados = hoteles.slice(0, RECORDATORIOS_MAX_FILAS_);
  const filas = mostrados.map(function (h) {
    return '<tr>' +
      '<td style="padding: 9px 10px; border-bottom: 1px solid #E8E3DA; font-size: 14px; color: #19211E; font-weight: 700;">' + escaparHtmlCorreo_(h.nombre) + '</td>' +
      '<td style="padding: 9px 10px; border-bottom: 1px solid #E8E3DA; font-size: 13px; color: #66706B; text-align: right; white-space: nowrap;">' + escaparHtmlCorreo_(textoUltimaActividad_(h)) + '</td>' +
    '</tr>';
  }).join('');
  const resto = hoteles.length - mostrados.length;
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #FFFFFF; border: 1px solid #E8E3DA; border-radius: 12px; margin: 0 0 20px;">' + filas + '</table>' +
    (resto > 0 ? parrafoCorreo_('…y ' + resto + ' propiedad' + (resto === 1 ? '' : 'es') + ' más.') : '');
}

function correoRecordatorio_(envio, umbral) {
  const cuantos = envio.hoteles.length;
  const asunto = 'Recordatorio semanal: ' + cuantos + (cuantos === 1 ? ' propiedad sin actividad' : ' propiedades sin actividad') + ' - Repositorio de Documentos';
  const intro = envio.escalado
    ? 'Estas propiedades llevan mucho tiempo sin subir documentos al Repositorio y necesitan seguimiento:'
    : 'Estas propiedades que administras llevan al menos ' + umbral + ' días sin subir documentos al Repositorio:';
  const html = plantillaCorreo_('Propiedades sin actividad',
    parrafoCorreo_('Hola' + (envio.nombre ? ' <strong>' + escaparHtmlCorreo_(String(envio.nombre).split(' ')[0]) + '</strong>' : '') + ',') +
    parrafoCorreo_(intro) +
    filasHotelesCorreo_(envio.hoteles) +
    parrafoCorreo_('Mantener los documentos al día en el Repositorio ayuda a que todo el equipo encuentre lo que necesita en un solo lugar.') +
    botonCorreo_('Abrir el Repositorio', URL_APLICACION_),
    'Recibes este aviso una vez por semana, mientras haya propiedades sin actividad. Si no deseas recibirlo, pídele a un superadministrador que te incluya en la lista de excluidos.');
  return { asunto: asunto, html: html };
}

// ==================== Lo que lee y envía ====================

function leerTablaComoObjetos_(nombreHoja) {
  const hoja = obtenerSpreadsheet_().getSheetByName(nombreHoja);
  if (!hoja) return [];
  const datos = hoja.getDataRange().getValues();
  if (datos.length < 2) return [];
  const enc = datos[0].map(function (h) { return String(h || '').trim(); });
  return datos.slice(1).map(function (fila) {
    const o = {};
    enc.forEach(function (h, i) { if (h) o[h] = fila[i]; });
    return o;
  });
}

function semanaDelAnio_(fecha) {
  const d = new Date(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()));
  const dia = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dia);
  const inicio = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + '-S' + Math.ceil(((d - inicio) / 86400000 + 1) / 7);
}

/**
 * Calcula (y, si no es simulacro, envía) los recordatorios. Opciones: { simular, forzar, ahora }.
 *  - simular: no envía nada; devuelve a quién le llegaría qué.
 *  - sin forzar, respeta el interruptor general y no envía dos veces en la misma semana.
 */
function ejecutarRecordatorios_(opciones) {
  opciones = opciones || {};
  const cfg = leerConfiguracion_();
  const ahora = opciones.ahora || new Date();
  const encendido = String(cfg.recordatorios_activos).toLowerCase() === 'si';
  if (!opciones.simular && !encendido) return { success: true, enviados: 0, motivo: 'Los recordatorios están apagados en la configuración.' };

  const semana = semanaDelAnio_(ahora);
  const propiedades = PropertiesService.getScriptProperties();
  if (!opciones.simular && !opciones.forzar && propiedades.getProperty('RECORDATORIOS_ULTIMA_SEMANA') === semana) {
    return { success: true, enviados: 0, motivo: 'Ya se enviaron los recordatorios de esta semana.' };
  }

  const umbral = numeroConfig_(cfg.dias_inactividad, 30, 1, 3650);
  const actividad = actividadPorHotel_(leerTablaComoObjetos_('Hoteles'), leerTablaComoObjetos_('Carpetas'), leerTablaComoObjetos_('Archivos'), ahora, umbral);
  const usuarios = obtenerUsuariosLite_().usuarios.filter(function (u) { return u.id; });
  const plan = planRecordatorios_(actividad, usuarios, cfg);

  const resumen = {
    success: true, simulado: !!opciones.simular, semana: semana,
    hotelesTotales: actividad.length, hotelesInactivos: plan.inactivos.length, umbralDias: plan.umbral, escalamientoDias: plan.escalamiento,
    piloto: listaDeTexto_(cfg.hoteles_piloto),
    envios: plan.envios.map(function (e) {
      return { email: e.email, nombre: e.nombre, escalado: e.escalado, hoteles: e.hoteles.map(function (h) { return { nombre: h.nombre, diasSinActividad: h.diasSinActividad }; }) };
    }),
    omitidos: plan.omitidos,
    sinResponsable: plan.sinResponsable.map(function (h) { return h.nombre; }),
    enviados: 0
  };
  if (opciones.simular) return resumen;

  plan.envios.forEach(function (envio) {
    try {
      const c = correoRecordatorio_(envio, plan.umbral);
      if (enviarCorreoAutomatico_({ noReply: true, to: envio.email, name: CORREO_NOMBRE_REMITENTE_, subject: c.asunto, htmlBody: c.html })) resumen.enviados++;
    } catch (e) {
      Logger.log('Recordatorio no enviado a ' + envio.email + ': ' + e);
    }
  });

  const destinoResumen = listaDeTexto_(cfg.resumen_destinatarios);
  if (destinoResumen.length && plan.inactivos.length) {
    try {
      enviarCorreoAutomatico_({
        noReply: true, to: destinoResumen.join(','), name: CORREO_NOMBRE_REMITENTE_,
        subject: 'Resumen semanal de actividad: ' + plan.inactivos.length + ' de ' + actividad.length + ' propiedades sin actividad',
        htmlBody: plantillaCorreo_('Resumen semanal de actividad',
          parrafoCorreo_('Propiedades con ' + plan.umbral + ' días o más sin subir documentos, de más a menos atrasadas:') +
          filasHotelesCorreo_(plan.inactivos) + botonCorreo_('Abrir el Repositorio', URL_APLICACION_))
      });
    } catch (e) { Logger.log('Resumen semanal no enviado: ' + e); }
  }
  propiedades.setProperty('RECORDATORIOS_ULTIMA_SEMANA', semana);
  return resumen;
}

/** Función que ejecuta el disparador semanal. */
function enviarRecordatoriosSemanales() {
  const lock = LockService.getScriptLock();
  tomarCandado_(lock, 30000);
  try {
    return ejecutarRecordatorios_({});
  } finally {
    liberarCandado_(lock);
  }
}

/** (Re)crea el disparador semanal según la configuración, o lo quita si los recordatorios están apagados. */
function instalarDisparadorRecordatorios_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === RECORDATORIOS_DISPARADOR_) ScriptApp.deleteTrigger(t);
  });
  const cfg = leerConfiguracion_();
  if (String(cfg.recordatorios_activos).toLowerCase() !== 'si') return false;
  const indice = DIAS_SEMANA_.indexOf(String(cfg.recordatorios_dia).toLowerCase());
  const dias = [ScriptApp.WeekDay.SUNDAY, ScriptApp.WeekDay.MONDAY, ScriptApp.WeekDay.TUESDAY, ScriptApp.WeekDay.WEDNESDAY,
    ScriptApp.WeekDay.THURSDAY, ScriptApp.WeekDay.FRIDAY, ScriptApp.WeekDay.SATURDAY];
  ScriptApp.newTrigger(RECORDATORIOS_DISPARADOR_).timeBased()
    .onWeekDay(dias[indice === -1 ? 1 : indice]).atHour(numeroConfig_(cfg.recordatorios_hora, 8, 0, 23)).create();
  return true;
}

// ==================== Pantalla de Configuración (solo superadministradores) ====================

function exigirSuperadmin_(idUsuarioOToken) {
  const solicitante = resolverUsuarioSolicitante_(idUsuarioOToken);
  if (!solicitante || !solicitante.idUsuario) return { ok: false, message: 'Tu sesión venció. Inicia sesión de nuevo.' };
  const info = obtenerInfoRol_(obtenerRolDeUsuario_(solicitante.idUsuario));
  if (!info || String(info.id) !== '3') return { ok: false, message: 'Solo un superadministrador puede ver o cambiar la configuración del sistema.' };
  return { ok: true, idUsuario: solicitante.idUsuario };
}

function obtenerConfiguracionSistema(idUsuarioOToken) {
  const permiso = exigirSuperadmin_(idUsuarioOToken);
  if (!permiso.ok) return { success: false, message: permiso.message };
  const cfg = leerConfiguracion_();
  return {
    success: true,
    items: CONFIG_SISTEMA_DEFECTO_.map(function (d) { return { clave: d[0], valor: cfg[d[0]] == null ? d[1] : cfg[d[0]], descripcion: d[2] }; })
  };
}

/** Valida y deja normalizado cada valor. Devuelve { valores } o { error }. */
function validarConfiguracion_(entrada) {
  const salida = {};
  const claves = CONFIG_SISTEMA_DEFECTO_.map(function (d) { return d[0]; });
  const errorCorreos = function (texto) {
    const malos = listaDeTexto_(texto).filter(function (c) { return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c); });
    return malos.length ? 'Estos correos no son válidos: ' + malos.join(', ') : '';
  };
  for (let i = 0; i < claves.length; i++) {
    const k = claves[i];
    if (!(k in entrada)) continue;
    const v = String(entrada[k] == null ? '' : entrada[k]).trim();
    if (k === 'recordatorios_activos') {
      if (['si', 'no'].indexOf(v.toLowerCase()) === -1) return { error: 'El interruptor de recordatorios debe ser «si» o «no».' };
      salida[k] = v.toLowerCase();
    } else if (k === 'recordatorios_dia') {
      const d = v.toLowerCase().replace('é', 'e').replace('á', 'a');
      if (DIAS_SEMANA_.indexOf(d) === -1) return { error: 'El día debe ser uno de: ' + DIAS_SEMANA_.join(', ') + '.' };
      salida[k] = d;
    } else if (k === 'recordatorios_hora') {
      if (!/^\d{1,2}$/.test(v) || +v > 23) return { error: 'La hora debe ser un número de 0 a 23.' };
      salida[k] = String(+v);
    } else if (k === 'dias_inactividad' || k === 'dias_escalamiento') {
      if (!/^\d{1,4}$/.test(v) || +v < 1 || +v > 3650) return { error: 'Los días deben ser un número entre 1 y 3650.' };
      salida[k] = String(+v);
    } else if (k === 'correos_excluidos' || k === 'resumen_destinatarios') {
      const e = errorCorreos(v);
      if (e) return { error: e };
      salida[k] = listaDeTexto_(v).join(', ');
    } else if (k === 'hoteles_piloto') {
      salida[k] = listaDeTexto_(v).join(', ');
    }
  }
  const umbral = +(salida.dias_inactividad || entrada.dias_inactividad || 30);
  const esc = +(salida.dias_escalamiento || entrada.dias_escalamiento || 60);
  if (('dias_inactividad' in salida || 'dias_escalamiento' in salida) && esc < umbral) return { error: 'El escalamiento debe ser igual o mayor que los días de inactividad.' };
  return { valores: salida };
}

function guardarConfiguracionSistema(idUsuarioOToken, valores) {
  const permiso = exigirSuperadmin_(idUsuarioOToken);
  if (!permiso.ok) return { success: false, message: permiso.message };
  if (!valores || typeof valores !== 'object') return { success: false, message: 'No llegó ninguna configuración para guardar.' };
  const validado = validarConfiguracion_(valores);
  if (validado.error) return { success: false, message: validado.error };

  const lock = LockService.getScriptLock();
  tomarCandado_(lock, 15000);
  try {
    const hoja = hojaConfiguracion_();
    const datos = hoja.getDataRange().getValues();
    Object.keys(validado.valores).forEach(function (clave) {
      let fila = -1;
      for (let i = 1; i < datos.length; i++) { if (String(datos[i][0] || '').trim() === clave) { fila = i + 1; break; } }
      if (fila === -1) {
        const d = CONFIG_SISTEMA_DEFECTO_.filter(function (x) { return x[0] === clave; })[0];
        hoja.appendRow([clave, validado.valores[clave], d ? d[2] : '']);
      } else {
        hoja.getRange(fila, 2).setValue(validado.valores[clave]);
      }
    });
    cacheBorrar_('config_sistema');
  } finally {
    liberarCandado_(lock);
  }

  let disparador = null;
  try { disparador = instalarDisparadorRecordatorios_(); } catch (e) { Logger.log('No se pudo programar el disparador: ' + e); }
  try { registrarAuditoriaSimple_(permiso.idUsuario, 'CONFIGURACION_SISTEMA', 'Cambió: ' + Object.keys(validado.valores).join(', '), 'Configuracion'); } catch (e) {}
  return { success: true, message: 'Configuración guardada.', programado: disparador };
}

/** Simulacro: a quién le llegaría qué esta semana, sin enviar nada. */
function previsualizarRecordatorios(idUsuarioOToken) {
  const permiso = exigirSuperadmin_(idUsuarioOToken);
  if (!permiso.ok) return { success: false, message: permiso.message };
  return ejecutarRecordatorios_({ simular: true });
}

/** Envío inmediato (botón de la pantalla de Configuración). Solo con el interruptor general encendido. */
function enviarRecordatoriosAhora(idUsuarioOToken) {
  const permiso = exigirSuperadmin_(idUsuarioOToken);
  if (!permiso.ok) return { success: false, message: permiso.message };
  if (String(leerConfiguracion_().recordatorios_activos).toLowerCase() !== 'si') {
    return { success: false, message: 'Enciende primero los recordatorios en la configuración.' };
  }
  const lock = LockService.getScriptLock();
  tomarCandado_(lock, 30000);
  try {
    return ejecutarRecordatorios_({ forzar: true });
  } finally {
    liberarCandado_(lock);
  }
}
