/**
 * Autenticación: registro, login, verificación de email y tokens de recuperación de contraseña.
 * Usa DRIVE_CONFIG.SPREADSHEET_ID (definido en backend/Drive.js) como fuente única del ID del Sheet.
 */

// Dominio corporativo obligatorio para poder registrarse — cualquier otro correo se rechaza
// antes de tocar la hoja "Usuarios".
const DOMINIO_CORREO_PERMITIDO = '@oxohotel.com';

// ==================== Límite de intentos (fuerza bruta y abuso de correo) ====================
// Contadores por correo en CacheService. Al llegar al máximo, la acción queda bloqueada hasta que pase la ventana.
// (La caché no es atómica: con peticiones simultáneas el contador puede quedarse algo corto, pero el límite sigue acotando el ataque.)
const LIMITE_INTENTOS_ = {
  login: { max: 10, segundos: 900 },              // contraseñas equivocadas
  codigoRegistro: { max: 5, segundos: 900 },      // códigos de verificación de correo equivocados
  codigoRecuperacion: { max: 5, segundos: 900 },  // códigos de recuperación equivocados
  envioCodigo: { max: 5, segundos: 3600 }         // correos con código enviados a una misma dirección
};

function claveIntentos_(tipo, email) {
  return 'intentos_' + tipo + '_' + String(email || '').trim().toLowerCase();
}

function intentosAgotados_(tipo, email) {
  try {
    const n = parseInt(CacheService.getScriptCache().get(claveIntentos_(tipo, email)) || '0', 10);
    return n >= LIMITE_INTENTOS_[tipo].max;
  } catch (e) {
    return false;
  }
}

function sumarIntento_(tipo, email) {
  try {
    const cache = CacheService.getScriptCache();
    const clave = claveIntentos_(tipo, email);
    const n = parseInt(cache.get(clave) || '0', 10) + 1;
    cache.put(clave, String(n), LIMITE_INTENTOS_[tipo].segundos);
  } catch (e) {}
}

function limpiarIntentos_(tipo, email) {
  try { CacheService.getScriptCache().remove(claveIntentos_(tipo, email)); } catch (e) {}
}

function mensajeDemasiadosIntentos_(tipo) {
  const minutos = Math.round(LIMITE_INTENTOS_[tipo].segundos / 60);
  return 'Demasiados intentos. Espera ' + minutos + ' minutos e inténtalo de nuevo.';
}

/** Código de 6 dígitos con azar criptográfico (getUuid es v4 aleatorio; Math.random no es seguro para secretos). */
function codigoAleatorio6_() {
  const hex = Utilities.getUuid().replace(/-/g, '');
  return String(100000 + (parseInt(hex.substring(0, 12), 16) % 900000));
}

/** Cierra todas las sesiones activas de un usuario (p. ej. tras restablecer su contraseña). */
function cerrarSesionesDeUsuario_(idUsuario) {
  try {
    const hoja = obtenerSpreadsheet_().getSheetByName('Sesiones');
    if (!hoja || hoja.getLastRow() < 2) return;
    const rango = hoja.getRange(2, 1, hoja.getLastRow() - 1, 6);
    const filas = rango.getValues();
    const cache = CacheService.getScriptCache();
    let cambios = false;
    filas.forEach(function (f) {
      if (String(f[1]) === String(idUsuario) && f[5] === 'Activa') {
        f[5] = 'Cerrada';
        cambios = true;
        try { cache.remove('session_' + String(f[2])); } catch (e) {}
      }
    });
    if (cambios) hoja.getRange(2, 6, filas.length, 1).setValues(filas.map(function (f) { return [f[5]]; }));
  } catch (e) {
    Logger.log('Aviso cerrarSesionesDeUsuario_: ' + e);
  }
}

// ==================== Funciones Criptográficas y de Salting ====================

function generarSalt_() {
  // 16 bytes de un digest de dos UUID v4 (azar criptográfico)
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  return Utilities.base64Encode(digest.slice(0, 16));
}

function calcularHashContrasenaConSalt_(password, salt) {
  const saltUtilizado = salt || generarSalt_();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(password) + saltUtilizado);
  const hashHex = Utilities.base64Encode(digest);
  return saltUtilizado + '$' + hashHex;
}

function verificarPassword_(passwordIngresado, passwordEnBD) {
  if (!passwordIngresado || !passwordEnBD) {
    return { valido: false, requiereMigracion: false };
  }

  const strBD = String(passwordEnBD).trim();
  const partes = strBD.split('$');

  if (partes.length === 2) {
    const salt = partes[0];
    const hashEsperado = partes[1];
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(passwordIngresado) + salt);
    const hashCalculado = Utilities.base64Encode(digest);
    return { valido: (hashCalculado === hashEsperado), requiereMigracion: false };
  }

  // Soporte retrocompatible para contraseñas legadas (SHA-256 plano sin salt)
  const digestLegado = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(passwordIngresado));
  const hashLegado = Utilities.base64Encode(digestLegado);
  const esValido = (hashLegado === strBD);

  return { valido: esValido, requiereMigracion: esValido };
}

// ==================== Gestión de Tokens de Sesión ====================

function crearSesionUsuario_(usuario) {
  const token = Utilities.getUuid() + '-' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(Math.random()) + Date.now())).substring(0, 16).replace(/[+/=]/g, 'x');
  const ahora = new Date();
  const expiracion = new Date(ahora.getTime() + 24 * 60 * 60 * 1000); // 24 horas

  const infoSesion = {
    idUsuario: String(usuario.ID_Usuario),
    nombre: usuario.Nombre_Completo,
    email: usuario.Email,
    idRol: usuario.ID_Rol,
    rol: usuario.Rol,
    exp: expiracion.getTime()
  };

  // Guardar en Script Cache (rápido para validaciones consecutivas, TTL 6 horas máx de Apps Script)
  try {
    const cache = CacheService.getScriptCache();
    cache.put('session_' + token, JSON.stringify(infoSesion), 21600);
  } catch (e) {
    Logger.log('Aviso CacheService en crearSesion: ' + e);
  }

  // Persistir en la hoja Sesiones para durabilidad
  try {
    const ss = obtenerSpreadsheet_();
    let hojaSesiones = ss.getSheetByName('Sesiones');
    if (!hojaSesiones) {
      hojaSesiones = ss.insertSheet('Sesiones');
      hojaSesiones.appendRow(['ID_Sesion', 'ID_Usuario', 'Token', 'Fecha_Creacion', 'Fecha_Expiracion', 'Estado']);
    }
    const nuevoId = 'SES-' + Date.now();
    agregarFilaSegura_(hojaSesiones, function () { return [nuevoId, usuario.ID_Usuario, token, ahora, expiracion, 'Activa']; }, { soloEscribir: true });
    limpiarSesionesSiHaceFalta_(hojaSesiones); // backend/Sesiones.js: solo actúa si la hoja pasó el límite
  } catch (e) {
    Logger.log('Aviso persistir Sesiones en Sheet: ' + e);
  }

  return token;
}

/**
 * Valida un token de sesión y devuelve los datos del usuario autenticado o null si es inválido/expirado.
 */
function obtenerUsuarioPorToken(token) {
  if (!token) return null;
  const tokenStr = String(token).trim();
  if (!tokenStr) return null;

  // 1. Verificar Cache
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get('session_' + tokenStr);
    if (cached) {
      const data = JSON.parse(cached);
      if (data.exp && Date.now() < data.exp) {
        data.cacheVersion = PropertiesService.getScriptProperties().getProperty('APP_CACHE_VERSION') || '1';
        return data;
      }
    }
  } catch (e) {
    Logger.log('Aviso CacheService en obtenerUsuarioPorToken: ' + e);
  }

  // 2. Si expiró de la caché o no está, consultar la hoja Sesiones
  try {
    const ss = obtenerSpreadsheet_();
    const hojaSesiones = ss.getSheetByName('Sesiones');
    if (!hojaSesiones) return null;

    // Se busca la fila del token (sin descargar toda la hoja, que crece con cada inicio de sesión)
    const filaToken = buscarFilaEnColumna_(hojaSesiones, 3, tokenStr);
    const datos = filaToken === -1 ? [] : [null, hojaSesiones.getRange(filaToken, 1, 1, 6).getValues()[0]];
    for (let i = datos.length - 1; i >= 1; i--) {
      if (String(datos[i][2]) === tokenStr && datos[i][5] === 'Activa') {
        const fechaExp = datos[i][4];
        if (fechaExp && new Date() > new Date(fechaExp)) {
          hojaSesiones.getRange(filaToken, 6).setValue('Expirada');
          return null;
        }

        const idUsuario = String(datos[i][1]);
        const perfil = obtenerPerfilUsuario(idUsuario);
        if (perfil && perfil.success && perfil.usuario) {
          const info = {
            idUsuario: idUsuario,
            nombre: perfil.usuario.Nombre_Completo,
            email: perfil.usuario.Email,
            idRol: perfil.usuario.ID_Rol,
            rol: perfil.usuario.Rol,
            exp: new Date(fechaExp).getTime()
          };

          // Re-poblar caché
          try {
            CacheService.getScriptCache().put('session_' + tokenStr, JSON.stringify(info), 21600);
          } catch (err) {}

          const cacheVersion = PropertiesService.getScriptProperties().getProperty('APP_CACHE_VERSION') || '1';
          info.cacheVersion = cacheVersion;

          return info;
        }
      }
    }
  } catch (e) {
    Logger.log('Error en obtenerUsuarioPorToken: ' + e);
  }

  return null;
}

function cerrarSesionUsuario(token) {
  if (!token) return { success: true };
  const tokenStr = String(token).trim();

  try {
    CacheService.getScriptCache().remove('session_' + tokenStr);
  } catch (e) {}

  try {
    const ss = obtenerSpreadsheet_();
    const hojaSesiones = ss.getSheetByName('Sesiones');
    if (hojaSesiones) {
      const fila = buscarFilaEnColumna_(hojaSesiones, 3, tokenStr);
      if (fila !== -1) hojaSesiones.getRange(fila, 6).setValue('Cerrada');
    }
  } catch (e) {
    Logger.log('Aviso cerrarSesionUsuario: ' + e);
  }

  return { success: true };
}

function registrarUsuario(nombre, email, password, hotelesSolicitados) {
  const lock = LockService.getScriptLock();
  try {
    tomarCandado_(lock, 10000);

    const emailNormalizado = String(email || '').trim().toLowerCase();
    if (!emailNormalizado.endsWith(DOMINIO_CORREO_PERMITIDO)) {
      return { success: false, message: 'Solo se permiten correos ' + DOMINIO_CORREO_PERMITIDO, userId: null };
    }

    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");

    if (!hojaUsuarios) {
      return { success: false, message: "Error en la base de datos", userId: null };
    }

    const datos = hojaUsuarios.getDataRange().getValues();

    // Verificar email duplicado. Una solicitud que un administrador CERRÓ puede volver a registrarse con el mismo correo:
    // en ese caso se reutiliza su fila (mismo ID e historial) en lugar de crear otra.
    let filaReuso = -1;
    let idReuso = null;
    for (let i = 1; i < datos.length; i++) {
      if (datos[i][2] && datos[i][2].toLowerCase() === emailNormalizado) {
        if (String(datos[i][5]).trim() === ESTADO_SOLICITUD_CERRADA_) { filaReuso = i + 1; idReuso = datos[i][0]; break; }
        return { success: false, message: "Este email ya está registrado", userId: null };
      }
    }

    // Propiedades que solicita: solo las que se ofrecen en el formulario público
    const pedidas = listaDeIds_(hotelesSolicitados);
    const ofrecidas = (obtenerHotelesParaRegistro().hoteles || []).map(function (h) { return h.idHotel; });
    if (pedidas.length > MAX_PROPIEDADES_SOLICITADAS_ || pedidas.some(function (id) { return ofrecidas.indexOf(id) === -1; })) {
      return { success: false, message: 'Selecciona propiedades válidas de la lista', userId: null };
    }

    // Calcular siguiente ID basado en IDs existentes
    let nuevoId = 1;
    if (datos.length > 1) {
      for (let i = 1; i < datos.length; i++) {
        const idActual = parseInt(datos[i][0]);
        if (idActual >= nuevoId) {
          nuevoId = idActual + 1;
        }
      }
    }
    if (filaReuso !== -1) nuevoId = idReuso;

    const passwordHashConSalt = calcularHashContrasenaConSalt_(password);

    const hoy = new Date();
    const fechaRegistro = Utilities.formatDate(hoy, "GMT-5", "yyyy-MM-dd");

    // El rol se guarda como NÚMERO (1 = Usuario), igual que en el resto del sistema (antes se guardaba el texto "Usuario")
    asegurarListasDeHotelesComoTexto_(hojaUsuarios);
    const idxSolicitados = obtenerOAgregarColumna_(hojaUsuarios, 'Hoteles_Solicitados');
    const totalColumnas = Math.max(hojaUsuarios.getLastColumn(), 7, idxSolicitados + 1);
    const filaNueva = new Array(totalColumnas).fill('');
    [nuevoId, nombre, emailNormalizado, passwordHashConSalt, 1, "Pendiente_Verificacion", fechaRegistro].forEach(function (v, i) { filaNueva[i] = v; });
    filaNueva[idxSolicitados] = pedidas.join(',');

    if (filaReuso !== -1) {
      hojaUsuarios.getRange(filaReuso, 1, 1, totalColumnas).setValues([filaNueva]);
    } else {
      hojaUsuarios.appendRow(filaNueva);
    }
    invalidarCacheUsuarios_();
    registrarAuditoriaSimple_(nuevoId, 'Registro', 'Nuevo usuario registrado: ' + emailNormalizado, 'Usuarios');

    const envio = enviarCodigoVerificacion(emailNormalizado, nuevoId);
    if (!envio.success) {
      Logger.log('⚠️ Usuario ' + nuevoId + ' creado pero falló el envío del código: ' + envio.message);
    }

    return {
      success: true,
      message: "Te enviamos un código de verificación a tu correo. Ingrésalo para confirmar tu cuenta.",
      userId: nuevoId,
      requiereVerificacion: true
    };
  } catch (error) {
    Logger.log("Error en registrarUsuario: " + error.toString());
    return { success: false, message: "Error al registrar el usuario: " + error.toString(), userId: null };
  } finally {
    liberarCandado_(lock);
  }
}

/**
 * Genera un código de 6 dígitos, lo guarda en "Verificacion_Email" (vence en 15 minutos) y lo
 * envía por correo. Se usa tanto al registrarse como para "reenviar código" desde el panel de
 * verificación (ver scripts/AuthVerificacion.html).
 */
function enviarCodigoVerificacion(email, idUsuario) {
  try {
    if (intentosAgotados_('envioCodigo', email)) {
      return { success: false, message: 'Ya enviamos varios códigos a este correo. Espera una hora e inténtalo de nuevo.' };
    }
    sumarIntento_('envioCodigo', email);
    const ss = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hoja = ss.getSheetByName('Verificacion_Email');
    if (!hoja) return { success: false, message: 'Hoja Verificacion_Email no encontrada' };

    let idUsuarioResuelto = idUsuario;
    if (!idUsuarioResuelto) {
      const hojaUsuarios = ss.getSheetByName('Usuarios');
      const datosUsuarios = hojaUsuarios ? hojaUsuarios.getDataRange().getValues() : [];
      for (let i = 1; i < datosUsuarios.length; i++) {
        if (String(datosUsuarios[i][2]).toLowerCase() === String(email).toLowerCase()) {
          idUsuarioResuelto = datosUsuarios[i][0];
          break;
        }
      }
    }

    const codigo = codigoAleatorio6_();
    const ahora = new Date();
    const expiracion = new Date(ahora.getTime() + 15 * 60 * 1000);

    const datos = hoja.getDataRange().getValues();
    let nuevoId = 1;
    for (let i = 1; i < datos.length; i++) {
      const idActual = parseInt(datos[i][0]);
      if (idActual >= nuevoId) nuevoId = idActual + 1;
    }

    agregarFilaSegura_(hoja, function () { return [nuevoId, idUsuarioResuelto || '', email, codigo, ahora, expiracion, 'Activo']; }, { soloEscribir: true });

    MailApp.sendEmail({
      noReply: true, // sale de noreply@oxohotel.com (cuenta de Google Workspace que despliega)
      to: email,
      name: CORREO_NOMBRE_REMITENTE_,
      subject: 'Tu código de verificación - Repositorio de Documentos',
      htmlBody: plantillaCorreo_('Confirma tu cuenta',
        parrafoCorreo_('Hola,') +
        parrafoCorreo_('Recibimos tu registro en el Repositorio de Documentos de OxoHotel. Ingresa el siguiente código para confirmar tu correo:') +
        codigoCorreo_(codigo) +
        parrafoCorreo_('⏱️ Este código es válido por <strong>15 minutos</strong> y puede usarse una sola vez.'),
        'Si tú no solicitaste esto, puedes ignorar este correo sin problema.')
    });

    return { success: true, message: 'Código enviado' };
  } catch (error) {
    Logger.log('Error enviarCodigoVerificacion: ' + error);
    return { success: false, message: error.toString() };
  }
}

/**
 * Confirma el código enviado a "email". Si es válido y no venció, marca la cuenta como
 * "Pendiente_Aprobacion" — el correo ya quedó confirmado, pero aún falta que un administrador
 * le dé acceso (ver backend/Roles.js: aprobarUsuario) antes de poder iniciar sesión.
 */
function verificarCodigoRegistro(email, codigo) {
  try {
    if (intentosAgotados_('codigoRegistro', email)) {
      return { success: false, message: mensajeDemasiadosIntentos_('codigoRegistro') };
    }
    const ss = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hoja = ss.getSheetByName('Verificacion_Email');
    if (!hoja) return { success: false, message: 'Hoja Verificacion_Email no encontrada' };

    const datos = hoja.getDataRange().getValues();
    let filaValida = -1;
    for (let i = datos.length - 1; i >= 1; i--) {
      if (String(datos[i][2]).toLowerCase() === String(email).toLowerCase() &&
          String(datos[i][3]) === String(codigo) &&
          datos[i][6] === 'Activo') {
        filaValida = i;
        break;
      }
    }
    if (filaValida === -1) {
      sumarIntento_('codigoRegistro', email);
      return { success: false, message: 'Código incorrecto' };
    }

    const fechaExpiracion = datos[filaValida][5];
    if (fechaExpiracion && new Date() > new Date(fechaExpiracion)) {
      return { success: false, message: 'El código venció. Solicita uno nuevo.' };
    }

    limpiarIntentos_('codigoRegistro', email);
    hoja.getRange(filaValida + 1, 7).setValue('Usado');

    const hojaUsuarios = ss.getSheetByName('Usuarios');
    if (!hojaUsuarios) return { success: false, message: 'Hoja Usuarios no encontrada' };

    const datosUsuarios = hojaUsuarios.getDataRange().getValues();
    let filaUsuario = -1;
    for (let i = 1; i < datosUsuarios.length; i++) {
      if (String(datosUsuarios[i][2]).toLowerCase() === String(email).toLowerCase()) {
        filaUsuario = i + 1;
        break;
      }
    }
    if (filaUsuario === -1) return { success: false, message: 'Usuario no encontrado' };

    hojaUsuarios.getRange(filaUsuario, 6).setValue('Pendiente_Aprobacion'); // columna F = Estado
    invalidarCacheUsuarios_();
    notificarAprobadoresDeRegistro_(email); // avisa a quienes pueden resolver las propiedades que pidió (mejor esfuerzo)

    return {
      success: true,
      message: 'Correo verificado. Un administrador debe darte acceso antes de que puedas iniciar sesión.'
    };
  } catch (error) {
    Logger.log('Error verificarCodigoRegistro: ' + error);
    return { success: false, message: error.toString() };
  }
}

function validarCredenciales(email, password) {
  try {
    const emailBuscado = String(email || '').trim().toLowerCase();
    const passwordStr = String(password || '');

    if (!emailBuscado || !passwordStr) {
      return { success: false, message: "Por favor ingresa tu correo y contraseña", user: null };
    }

    if (intentosAgotados_('login', emailBuscado)) {
      return { success: false, message: mensajeDemasiadosIntentos_('login'), user: null };
    }

    const spreadsheet = obtenerSpreadsheet_();
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");

    if (!hojaUsuarios) {
      return { success: false, message: "Error: No se encontró la tabla de Usuarios", user: null };
    }

    if (hojaUsuarios.getLastRow() <= 1) {
      return { success: false, message: "No hay usuarios registrados en el sistema", user: null };
    }

    // Se busca solo la fila de ese correo (antes se descargaba y recorría la hoja de todos los usuarios en cada inicio de sesión)
    const filaUsuario = buscarFilaEnColumna_(hojaUsuarios, 3, emailBuscado);
    const datos = filaUsuario === -1 ? [] : [null, hojaUsuarios.getRange(filaUsuario, 1, 1, hojaUsuarios.getLastColumn()).getValues()[0]];

    for (let i = 1; i < datos.length; i++) {
      const row = datos[i];
      const emailEnBD = String(row[2] || '').trim().toLowerCase();
      const passwordHashEnBD = String(row[3] || '').trim();
      const rol = row[4] || 'Usuario';
      const estado = String(row[5] || '').trim();

      if (emailEnBD && emailEnBD === emailBuscado) {
        if (estado === "Pendiente_Verificacion") {
          return {
            success: false,
            message: "Debes verificar tu correo antes de iniciar sesión. Revisa tu bandeja de entrada.",
            user: null,
            requiereVerificacion: true
          };
        }
        if (estado === "Pendiente_Aprobacion") {
          return {
            success: false,
            message: "Tu cuenta está pendiente de aprobación por un administrador.",
            user: null
          };
        }
        if (estado === ESTADO_SOLICITUD_CERRADA_) {
          return { success: false, message: "Tu solicitud de acceso fue cerrada. Puedes volver a registrarte con este mismo correo.", user: null };
        }
        if (estado && estado !== "Activo") {
          return { success: false, message: "Esta cuenta ha sido desactivada", user: null };
        }

        const verificacion = verificarPassword_(passwordStr, passwordHashEnBD);

        if (verificacion.valido) {
          // Si el usuario tenía hash plano legado, auto-migrar al nuevo esquema con salt
          if (verificacion.requiereMigracion) {
            try {
              const nuevoHashConSalt = calcularHashContrasenaConSalt_(passwordStr);
              hojaUsuarios.getRange(filaUsuario, 4).setValue(nuevoHashConSalt);
              Logger.log('🔒 Contraseña de usuario ' + row[0] + ' migrada transparentemente a hash con salt');
            } catch (errMigracion) {
              Logger.log('Aviso al migrar hash de usuario: ' + errMigracion);
            }
          }

          const infoRol = typeof obtenerInfoRol_ === 'function' ? obtenerInfoRol_(rol) : { id: (parseInt(rol, 10) || 1), nombre: (rol === 3 || rol === '3' ? 'Superadministrador' : (rol === 2 || rol === '2' ? 'Administrador' : 'Usuario')) };
          const usuarioData = {
            ID_Usuario: row[0],
            Nombre_Completo: row[1],
            Email: row[2],
            ID_Rol: infoRol.id,
            Rol_ID: infoRol.id,
            Rol: infoRol.nombre,
            Estado: estado || 'Activo'
          };

          limpiarIntentos_('login', emailBuscado);
          // Generar token criptográfico firmado en el servidor
          const sessionToken = crearSesionUsuario_(usuarioData);
          usuarioData.token = sessionToken;

          return {
            success: true,
            message: "Credenciales válidas",
            user: usuarioData,
            token: sessionToken
          };
        }
        sumarIntento_('login', emailBuscado);
        return { success: false, message: "Email o contraseña incorrectos", user: null };
      }
    }

    sumarIntento_('login', emailBuscado);
    return { success: false, message: "Email o contraseña incorrectos", user: null };
  } catch (error) {
    Logger.log("Error en validarCredenciales: " + error.toString());
    return { success: false, message: "Error del servidor: " + error.toString(), user: null };
  }
}

function verificarEmailExistente(email) {
  try {
    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");

    if (!hojaUsuarios) {
      return { exists: false };
    }

    const datos = hojaUsuarios.getDataRange().getValues();

    for (let i = 1; i < datos.length; i++) {
      if (datos[i][2].toLowerCase() === email.toLowerCase()) {
        return { exists: true };
      }
    }

    return { exists: false };
  } catch (error) {
    Logger.log("Error en verificarEmailExistente: " + error.toString());
    return { exists: false };
  }
}

function registrarAuditoria(actionData) {
  try {
    const spreadsheet = obtenerSpreadsheet_();
    const hojaAuditoria = spreadsheet.getSheetByName("Auditoria");

    if (!hojaAuditoria) {
      Logger.log("Hoja Auditoria no encontrada");
      return { success: false };
    }

    const ahora = new Date();
    const fechaHora = Utilities.formatDate(ahora, "GMT-5", "yyyy-MM-dd HH:mm:ss");

    let nuevoId;
    agregarFilaSegura_(hojaAuditoria, function () {
      nuevoId = siguienteIdAuditoria_(hojaAuditoria); // dentro del candado: IDs sin repetir
      return [
        nuevoId,
        actionData.usuarioId || "",
        actionData.emailUsuario || "",
        actionData.tipo || "Sin especificar",
        actionData.descripcion || "",
        actionData.entidadAfectada || "General",
        fechaHora,
        actionData.estado || "Exitosa"
      ];
    });

    Logger.log("Auditoría registrada: " + nuevoId);
    return { success: true };
  } catch (error) {
    Logger.log("Error en registrarAuditoria: " + error.toString());
    return { success: false };
  }
}

/**
 * Genera un código de seguridad de 6 dígitos para recuperación de contraseña,
 * lo registra en la hoja "Recuperacion_Contraseña" (válido por 15 minutos)
 * y lo envía por correo electrónico con MailApp.
 */
function solicitarCodigoRecuperacion(email) {
  try {
    const emailNormalizado = String(email || '').trim().toLowerCase();
    if (!emailNormalizado) {
      return { success: false, message: 'Por favor ingresa tu correo electrónico' };
    }

    if (!emailNormalizado.endsWith(DOMINIO_CORREO_PERMITIDO)) {
      return { success: false, message: 'El correo debe ser corporativo (' + DOMINIO_CORREO_PERMITIDO + ')' };
    }

    if (intentosAgotados_('envioCodigo', emailNormalizado)) {
      return { success: false, message: 'Ya enviamos varios códigos a este correo. Espera una hora e inténtalo de nuevo.' };
    }
    sumarIntento_('envioCodigo', emailNormalizado);

    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");
    if (!hojaUsuarios) {
      return { success: false, message: "Error en la base de datos de usuarios" };
    }

    const datosUsuarios = hojaUsuarios.getDataRange().getValues();
    let usuarioEncontrado = null;
    for (let i = 1; i < datosUsuarios.length; i++) {
      if (datosUsuarios[i][2] && String(datosUsuarios[i][2]).trim().toLowerCase() === emailNormalizado) {
        usuarioEncontrado = {
          id: datosUsuarios[i][0],
          nombre: datosUsuarios[i][1],
          email: datosUsuarios[i][2],
          estado: datosUsuarios[i][5]
        };
        break;
      }
    }

    if (!usuarioEncontrado) {
      return { success: false, message: 'No hay ninguna cuenta registrada con el correo ' + emailNormalizado };
    }

    if (usuarioEncontrado.estado === 'Inactivo') {
      return { success: false, message: 'Esta cuenta ha sido desactivada. Contacta al administrador.' };
    }

    let hojaRecuperacion = spreadsheet.getSheetByName("Recuperacion_Contraseña");
    if (!hojaRecuperacion) {
      hojaRecuperacion = spreadsheet.insertSheet("Recuperacion_Contraseña");
      hojaRecuperacion.appendRow([
        'ID_Recuperacion', 'Email_Usuario', 'Token_Unico', 'Fecha_Creacion', 'Fecha_Expiracion', 'Estado', 'Nueva_Contraseña_Hash'
      ]);
    }

    const datosRecup = hojaRecuperacion.getDataRange().getValues();
    let nuevoId = 1;
    for (let i = 1; i < datosRecup.length; i++) {
      const idActual = parseInt(datosRecup[i][0]);
      if (idActual >= nuevoId) nuevoId = idActual + 1;
      // Inactivar códigos previos activos para este email
      if (String(datosRecup[i][1]).trim().toLowerCase() === emailNormalizado && datosRecup[i][5] === 'Activo') {
        hojaRecuperacion.getRange(i + 1, 6).setValue('Reemplazado');
      }
    }

    const codigo = codigoAleatorio6_();
    const ahora = new Date();
    const expiracion = new Date(ahora.getTime() + 15 * 60 * 1000); // 15 minutos

    hojaRecuperacion.appendRow([
      nuevoId,
      emailNormalizado,
      codigo,
      Utilities.formatDate(ahora, "GMT-5", "yyyy-MM-dd HH:mm:ss"),
      Utilities.formatDate(expiracion, "GMT-5", "yyyy-MM-dd HH:mm:ss"),
      "Activo",
      ""
    ]);

    // Enviar correo con formato corporativo
    const nombreDestinatario = usuarioEncontrado.nombre ? usuarioEncontrado.nombre.split(' ')[0] : 'Usuario';
    MailApp.sendEmail({
      noReply: true, // sale de noreply@oxohotel.com (cuenta de Google Workspace que despliega)
      to: emailNormalizado,
      name: 'Repositorio OxoHotel',
      subject: 'Tu código de recuperación de contraseña - OxoHotel',
      htmlBody:
        '<div style="font-family: \'Segoe UI\', Roboto, Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 28px; background-color: #FCFBF9; border: 1px solid #E8E3DA; border-radius: 16px; color: #19211E;">' +
          '<div style="text-align: center; margin-bottom: 24px;">' +
            '<h2 style="color: #3D5A4C; margin: 0 0 6px; font-size: 22px; font-weight: 800;">Restablecer Contraseña</h2>' +
            '<p style="color: #66706B; font-size: 13px; margin: 0;">Repositorio de Documentos OxoHotel</p>' +
          '</div>' +
          '<p style="font-size: 14px; line-height: 1.6; color: #19211E; margin-bottom: 16px;">Hola <strong>' + nombreDestinatario + '</strong>,</p>' +
          '<p style="font-size: 14px; line-height: 1.6; color: #19211E; margin-bottom: 24px;">Recibimos una solicitud para restablecer la contraseña de tu cuenta. Ingresa el siguiente código de seguridad en la plataforma:</p>' +
          '<div style="text-align: center; margin: 28px 0;">' +
            '<div style="display: inline-block; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #C4972B; background: #FFFFFF; padding: 14px 28px; border-radius: 12px; border: 2px dashed #C4972B; box-shadow: 0 4px 12px rgba(196,151,43,0.15);">' +
              codigo +
            '</div>' +
          '</div>' +
          '<p style="font-size: 13px; color: #66706B; line-height: 1.6; margin-bottom: 20px;">⏱️ Este código es válido por <strong>15 minutos</strong> y puede ser usado una sola vez.</p>' +
          '<p style="font-size: 12px; color: #9EA6A0; line-height: 1.5; margin: 0; border-top: 1px solid #E8E3DA; padding-top: 16px;">Si no solicitaste este cambio, puedes ignorar este correo sin problema. Tu contraseña actual no sufrirá ningún cambio.</p>' +
        '</div>'
    });

    return {
      success: true,
      message: 'Te enviamos un código de 6 dígitos a ' + emailNormalizado + '. Revisa tu bandeja de entrada.'
    };
  } catch (error) {
    Logger.log("Error en solicitarCodigoRecuperacion: " + error.toString());
    return { success: false, message: "Error al enviar el código de recuperación: " + error.toString() };
  }
}

function generarTokenRecuperacion(email) {
  return solicitarCodigoRecuperacion(email);
}

/**
 * Valida el código de 6 dígitos ingresado por el usuario sin alterar la contraseña todavía.
 * Permite al frontend avanzar a la fase de captura de nueva contraseña.
 */
function validarCodigoRecuperacion(email, codigo) {
  try {
    const emailNormalizado = String(email || '').trim().toLowerCase();
    const codigoStr = String(codigo || '').trim();

    if (!emailNormalizado || !codigoStr) {
      return { success: false, message: "El correo y el código son obligatorios" };
    }

    if (intentosAgotados_('codigoRecuperacion', emailNormalizado)) {
      return { success: false, message: mensajeDemasiadosIntentos_('codigoRecuperacion') };
    }

    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaRecuperacion = spreadsheet.getSheetByName("Recuperacion_Contraseña");
    if (!hojaRecuperacion) {
      return { success: false, message: "No se encontró el registro de recuperación" };
    }

    const datosRecup = hojaRecuperacion.getDataRange().getValues();
    let filaValida = -1;

    for (let i = datosRecup.length - 1; i >= 1; i--) {
      const emailFila = String(datosRecup[i][1] || '').trim().toLowerCase();
      const codigoFila = String(datosRecup[i][2] || '').trim();
      const estadoFila = String(datosRecup[i][5] || '').trim();

      if (emailFila === emailNormalizado && codigoFila === codigoStr && estadoFila === 'Activo') {
        filaValida = i;
        break;
      }
    }

    if (filaValida === -1) {
      sumarIntento_('codigoRecuperacion', emailNormalizado);
      return { success: false, message: "El código ingresado es incorrecto o no existe." };
    }

    const fechaExp = datosRecup[filaValida][4];
    if (fechaExp) {
      const fechaExpDate = new Date(fechaExp);
      if (new Date() > fechaExpDate) {
        hojaRecuperacion.getRange(filaValida + 1, 6).setValue('Expirado');
        return { success: false, message: "El código ha vencido (validez 15 minutos). Solicita uno nuevo." };
      }
    }

    return { success: true, message: "Código verificado correctamente" };
  } catch (error) {
    Logger.log("Error en validarCodigoRecuperacion: " + error.toString());
    return { success: false, message: "Error al validar el código: " + error.toString() };
  }
}

/**
 * Valida el código de 6 dígitos ingresado por el usuario y actualiza su contraseña
 * en la hoja "Usuarios" directamente sin salir de la plataforma.
 */
function restablecerPasswordConCodigo(email, codigo, nuevaPassword) {
  try {
    const emailNormalizado = String(email || '').trim().toLowerCase();
    const codigoStr = String(codigo || '').trim();
    const passwordStr = String(nuevaPassword || '').trim();

    if (!emailNormalizado || !codigoStr || !passwordStr) {
      return { success: false, message: "Todos los campos son obligatorios" };
    }

    if (passwordStr.length < 8) {
      return { success: false, message: "La nueva contraseña debe tener al menos 8 caracteres" };
    }

    if (intentosAgotados_('codigoRecuperacion', emailNormalizado)) {
      return { success: false, message: mensajeDemasiadosIntentos_('codigoRecuperacion') };
    }

    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaRecuperacion = spreadsheet.getSheetByName("Recuperacion_Contraseña");
    if (!hojaRecuperacion) {
      return { success: false, message: "No se encontró el registro de recuperación" };
    }

    const datosRecup = hojaRecuperacion.getDataRange().getValues();
    let filaValida = -1;

    for (let i = datosRecup.length - 1; i >= 1; i--) {
      const emailFila = String(datosRecup[i][1] || '').trim().toLowerCase();
      const codigoFila = String(datosRecup[i][2] || '').trim();
      const estadoFila = String(datosRecup[i][5] || '').trim();

      if (emailFila === emailNormalizado && codigoFila === codigoStr && estadoFila === 'Activo') {
        filaValida = i;
        break;
      }
    }

    if (filaValida === -1) {
      sumarIntento_('codigoRecuperacion', emailNormalizado);
      return { success: false, message: "Código incorrecto o no encontrado. Solicita uno nuevo." };
    }

    const fechaExp = datosRecup[filaValida][4];
    if (fechaExp) {
      const fechaExpDate = new Date(fechaExp);
      if (new Date() > fechaExpDate) {
        hojaRecuperacion.getRange(filaValida + 1, 6).setValue('Expirado');
        return { success: false, message: "El código ha vencido. Por favor solicita uno nuevo." };
      }
    }

    // Actualizar contraseña en Usuarios
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");
    if (!hojaUsuarios) {
      return { success: false, message: "Error en la base de datos de usuarios" };
    }

    const datosUsuarios = hojaUsuarios.getDataRange().getValues();
    let filaUsuario = -1;
    let idUsuario = null;

    for (let i = 1; i < datosUsuarios.length; i++) {
      if (String(datosUsuarios[i][2] || '').trim().toLowerCase() === emailNormalizado) {
        filaUsuario = i + 1;
        idUsuario = datosUsuarios[i][0];
        break;
      }
    }

    if (filaUsuario === -1) {
      return { success: false, message: "Usuario no encontrado en la base de datos" };
    }

    const passwordHashConSalt = calcularHashContrasenaConSalt_(passwordStr);

    // Columna D = Contraseña_Hash (columna 4)
    hojaUsuarios.getRange(filaUsuario, 4).setValue(passwordHashConSalt);

    // Marcar recuperación como 'Usado' y guardar hash opcional
    hojaRecuperacion.getRange(filaValida + 1, 6).setValue('Usado');
    hojaRecuperacion.getRange(filaValida + 1, 7).setValue(passwordHashConSalt);

    limpiarIntentos_('codigoRecuperacion', emailNormalizado);
    limpiarIntentos_('login', emailNormalizado);
    // Quien tuviera una sesión abierta con la contraseña anterior (p. ej. un tercero) la pierde
    cerrarSesionesDeUsuario_(idUsuario);

    // Registrar auditoría
    registrarAuditoria({
      usuarioId: idUsuario,
      emailUsuario: emailNormalizado,
      tipo: 'RECUPERACION_PASSWORD',
      descripcion: 'Restablecimiento de contraseña exitoso con código de seguridad',
      entidadAfectada: 'Usuarios',
      estado: 'Exitosa'
    });

    return {
      success: true,
      message: '¡Contraseña actualizada exitosamente! Ya puedes iniciar sesión con tu nueva contraseña.'
    };
  } catch (error) {
    Logger.log("Error en restablecerPasswordConCodigo: " + error.toString());
    return { success: false, message: "Error al restablecer la contraseña: " + error.toString() };
  }
}

/** Datos completos del usuario para la vista "Ver perfil" (la sesión local solo trae lo básico). */
function obtenerPerfilUsuario(idUsuario) {
  try {
    const spreadsheet = SpreadsheetApp.openById(DRIVE_CONFIG.SPREADSHEET_ID);
    const hojaUsuarios = spreadsheet.getSheetByName("Usuarios");

    if (!hojaUsuarios) {
      return { success: false, message: "Error en la base de datos", usuario: null };
    }

    const datos = hojaUsuarios.getDataRange().getValues();
    for (let i = 1; i < datos.length; i++) {
      if (String(datos[i][0]) === String(idUsuario)) {
        const rawRol = datos[i][4];
        const infoRol = typeof obtenerInfoRol_ === 'function' ? obtenerInfoRol_(rawRol) : { id: (parseInt(rawRol, 10) || 1), nombre: (rawRol === 3 || rawRol === '3' ? 'Superadministrador' : (rawRol === 2 || rawRol === '2' ? 'Administrador' : 'Usuario')) };
        return {
          success: true,
          usuario: {
            ID_Usuario: datos[i][0],
            Nombre_Completo: datos[i][1],
            Email: datos[i][2],
            ID_Rol: infoRol.id,
            Rol_ID: infoRol.id,
            Rol: infoRol.nombre,
            Estado: datos[i][5],
            Fecha_Registro: datos[i][6]
          }
        };
      }
    }

    return { success: false, message: "Usuario no encontrado", usuario: null };
  } catch (error) {
    Logger.log("Error en obtenerPerfilUsuario: " + error.toString());
    return { success: false, message: "Error al obtener el perfil", usuario: null };
  }
}
