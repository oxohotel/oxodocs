// Guion del videotutorial de inducción a OXO Docs, pensado para el equipo de Hotel Acanti Miraflores.
// `libreto` es lo que dice la voz; `guion` es lo que pasa en pantalla (la voz siempre habla DESPUÉS de que algo se ve).

const HOTEL = 'Hotel Acanti Miraflores';

export const induccion_acanti = {
  hotel: HOTEL,
  portadaTitulo: 'Bienvenido a OXO Docs',
  portadaSub: 'Tu repositorio de documentos · ' + HOTEL,
  cierreSub: 'Si tienes dudas, escríbele al equipo de Tecnología de OxoHotel',
  // Persona ficticia con rol de Usuario (el que tendrá la mayoría del equipo del hotel)
  sesion: {
    ID_Usuario: '4', Nombre_Completo: 'Laura Martínez', Email: 'laura.martinez@oxohotel.com',
    ID_Rol: 1, Rol_ID: 1, Rol: 'Usuario', Estado: 'Activo', token: 'token-demo-video', cacheVersion: '1',
  },
  libreto: {
    portada: 'Te damos la bienvenida a O X O Docs, el repositorio de documentos de OxoHotel. En este video te mostramos, en pocos minutos, cómo empezar a usarlo en ' + HOTEL + '.',
    que_es: 'O X O Docs es el lugar central donde se guardan los documentos importantes de la compañía, ordenados por hotel y por área. Así nada se pierde cuando alguien cambia de cargo, y todos encuentran lo que necesitan en un solo sitio.',
    login: 'Se ingresa desde el navegador, con tu correo corporativo de OxoHotel y tu contraseña.',
    crear: 'Si es tu primera vez, elige Crear cuenta.',
    datos: 'Escribe tu nombre, tu correo corporativo y una contraseña de mínimo ocho caracteres.',
    propiedad: 'Después selecciona tu hotel. Busca ' + HOTEL + ' y márcalo. Si trabajas en más de una propiedad, puedes elegir varias.',
    codigo: 'Al terminar te llega un código de verificación a tu correo, que vale quince minutos. Escríbelo en pantalla para confirmar tu cuenta. Luego, un administrador revisa y aprueba tu acceso, y ya puedes iniciar sesión.',
    inicio: 'Esta es la pantalla de inicio. Arriba te saluda, y debajo tienes tus documentos recientes y tus favoritos, para volver rápido a lo que más usas.',
    menu: 'A la izquierda está el menú. Al pasar el cursor se expande, y desde ahí llegas a tus hoteles, a los favoritos y a los recientes.',
    buscador: 'Con el buscador de arriba encuentras hoteles, carpetas y archivos desde cualquier pantalla. Para abrirlo al instante, usa Control K.',
    campana: 'En la campana llegan los avisos importantes de la compañía.',
    barra: 'Aquí cambias entre modo claro y modo oscuro, y aquí está tu perfil, con el cierre de sesión.',
    hotel: 'Para llegar a tus documentos, elige ' + HOTEL + ' en el menú.',
    areas: 'Cada hotel está organizado por áreas, como Alimentos y Bebidas, Recursos Humanos o Mantenimiento. Cada área guarda sus propios documentos.',
    carpeta: 'Entra a un área para ver sus carpetas. Por ejemplo, esta es la de IT.',
    ruta: 'Arriba ves la ruta donde estás, y con un clic vuelves a cualquier nivel.',
    archivos: 'Dentro de las carpetas están los archivos. Al pulsar uno, se abre en Google Drive.',
    filtrar: 'Y con este campo filtras lo que ves en la carpeta actual.',
    favorito: 'La estrella marca una carpeta o un archivo como favorito, para tenerlo siempre a la mano en el inicio.',
    subir: 'Para guardar un documento, pulsa Nuevo Archivo.',
    subir2: 'Elige el archivo desde tu computador, o tráelo desde Google Drive.',
    privacidad: 'Lo más importante: tú decides quién puede verlo. Con este botón eliges si lo ve todo el equipo, solo tú, todos menos algunas personas, o un grupo.',
    privacidad2: 'Estas son las opciones. Escoge la que corresponda al documento, y recuerda que los documentos sensibles no deben quedar abiertos a todos.',
    favoritos: 'En Favoritos y en Recientes encuentras lo que marcaste y lo último que abriste.',
    perfil: 'En tu perfil puedes cambiar tu nombre, tu contraseña y tus preferencias de notificaciones.',
    roles: 'Una nota sobre permisos: crear áreas y carpetas, y administrar usuarios, le corresponde a los administradores. Si no ves un botón, es porque tu rol no lo incluye; solicítalo al equipo de Tecnología.',
    manual: 'Y si te queda alguna duda, abajo del menú está el Manual de usuario completo.',
    consejo: 'Un último consejo: sube a tu carpeta los documentos que manejas por tu cargo, con nombres claros. Así el hotel siempre tiene su información ordenada.',
    fin: 'Eso es todo. Bienvenido a O X O Docs. Si tienes dudas, escríbele al equipo de Tecnología. ¡Gracias!',
  },
  async guion({ pg, BASE, clicar, señalar, rotuloSolo, escribir, limpiar, pausa, v, sesion }) {
    const sinFoco = async () => { await v('sinFoco'); await v('sinRotulo'); await v('sinCursor'); };
    // ── 1. Qué es y cómo ingresar (con la pantalla de inicio de sesión de fondo)
    await rotuloSolo('OXO Docs', 'El repositorio central de documentos de OxoHotel', 'que_es');
    await señalar('#loginForm', 'Inicia sesión', 'Con tu correo corporativo y tu contraseña', { voz: 'login', arriba: true });
    await señalar('.link-switch[data-form="register"]', 'Primera vez: Crear cuenta', '', { voz: 'crear', clic: true, pad: 8, arriba: true });
    await pg.waitForSelector('#registerForm', { state: 'visible' }); await pausa(900);
    await escribir('#registerName', 'Laura Martínez'); await escribir('#registerEmail', 'laura.martinez@oxohotel.com');
    await señalar('#registerName', 'Tus datos', 'Nombre, correo corporativo y contraseña de 8 o más caracteres', { voz: 'datos', sinCentrar: true, pad: 8, arriba: false });
    await escribir('#registerHotelesBuscar', 'Acanti');
    await pausa(600);
    await pg.evaluate(() => { const c = document.querySelector('#registerHoteles input[type=checkbox]'); if (c) c.click(); });
    await señalar('#registerHoteles', 'Elige tu hotel', HOTEL, { voz: 'propiedad', arriba: false });
    await rotuloSolo('Código de verificación', 'Llega a tu correo y vale 15 minutos', 'codigo');
    await sinFoco();

    // ── 2. Ya con sesión: el inicio
    await pg.evaluate((s) => {
      localStorage.setItem('currentUser', JSON.stringify(s));
      localStorage.setItem('appCacheVersion', JSON.stringify('1'));
      localStorage.setItem('temaHome', JSON.stringify('light'));
    }, sesion);
    await pg.goto(BASE, { waitUntil: 'domcontentloaded' });
    await pg.waitForSelector('#vistaHome:not(.oculto)', { timeout: 20000 });
    await pg.waitForSelector('.btn-hotel-carpetas', { state: 'attached', timeout: 20000 });
    await pg.waitForFunction(() => document.querySelectorAll('#seccionRecientes .apartado-item').length > 0 && document.querySelectorAll('#seccionFavoritos .apartado-item').length > 0, null, { timeout: 20000 });
    await pausa(1800);
    await señalar('#homeSaludo', 'Tu inicio', 'Recientes y favoritos', { voz: 'inicio', sinCentrar: true, arriba: false });

    // ── 3. Menú, buscador y barra superior
    await pg.hover('#homeSidebar'); await pausa(700);
    await señalar('#homeSidebar', 'El menú', 'Hoteles, favoritos y recientes', { voz: 'menu', sinCentrar: true, pad: 4, hover: true, arriba: false });
    await señalar('#navbarSearchWrapper', 'El buscador', 'Atajo: Ctrl + K', { voz: 'buscador', sinCentrar: true, arriba: false });
    await escribir('#navbarSearchInput', 'presupuesto'); await pausa(2200);
    await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await pausa(600);
    await pg.evaluate(() => document.activeElement && document.activeElement.blur()); await pausa(400);
    await clicar('#btnNotificaciones');
    await señalar('#notifDropdown', 'Avisos', 'Comunicados importantes de la compañía', { voz: 'campana', sinCentrar: true, arriba: false });
    await pg.mouse.click(700, 500); await pausa(700);
    await señalar('#btnTema', 'Modo claro u oscuro', 'Y tu perfil, al lado', { voz: 'barra', sinCentrar: true, clic: true, arriba: false });
    await pausa(1200); await clicar('#btnTema', { espera: 1200 });
    await sinFoco();

    // ── 4. Hotel → áreas → carpetas → archivos
    await pg.hover('#homeSidebar'); await pausa(500);
    await clicar('#btnExpandirColapsarTodo', { espera: 1200 });
    await señalar('.btn-hotel-carpetas[data-hotel-id="H1"]', HOTEL, 'Elígelo en el menú', { voz: 'hotel', sinCentrar: true, hover: true, clic: true, arriba: false });
    await pg.waitForSelector('.carpeta-card', { state: 'visible', timeout: 15000 }); await pausa(1500);
    await señalar('#carpetasGrid', 'Las áreas del hotel', 'Cada una guarda sus propios documentos', { voz: 'areas', arriba: true });
    await señalar('.carpeta-card:has(.carpeta-nombre:text-is("IT"))', 'Entra a un área', 'Por ejemplo, IT', { voz: 'carpeta', clic: true, arriba: true });
    await pg.waitForSelector('.carpeta-en-explorador', { state: 'visible', timeout: 15000 }); await pausa(1000);
    await clicar('.carpeta-en-explorador:has-text("Presupuestos 2027")', { espera: 1500 });
    await pg.waitForSelector('.archivo-card[data-archivo-id]', { state: 'visible', timeout: 15000 }); await pausa(1200);
    await señalar('#rutaCarpetasBreadcrumb', 'Dónde estás', 'Hotel / Área / Carpeta', { voz: 'ruta', sinCentrar: true, arriba: false });
    await señalar('#archivosGrid', 'Los archivos', 'Un clic y se abren en Google Drive', { voz: 'archivos', arriba: true });
    await señalar('#inputBuscadorArchivos', 'Filtra la carpeta', '', { voz: 'filtrar', sinCentrar: true, arriba: false });
    await señalar('.archivo-card .btn-favorito', 'Favorito', 'La estrella lo deja a la mano', { voz: 'favorito', arriba: false, pad: 8 });

    // ── 5. Subir un documento y decidir su privacidad
    await señalar('#btnSubirArchivos', 'Nuevo Archivo', 'Para guardar un documento', { voz: 'subir', sinCentrar: true, clic: true, arriba: false });
    await pg.waitForSelector('#panelLateral #inputArchivoModal', { state: 'attached', timeout: 10000 }); await pausa(900);
    await señalar('#panelLateral #tabDrive', 'Desde tu computador o desde Drive', '', { voz: 'subir2', sinCentrar: true, arriba: false, pad: 14 });
    await pg.setInputFiles('#panelLateral #inputArchivoModal', { name: 'Informe_Mensual_Mantenimiento.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(482 * 1024, 7) });
    await pg.waitForFunction(() => document.querySelector('#panelLateral #listaArchivosSeleccionados')?.children.length > 0, null, { timeout: 8000 }); await pausa(900);
    await señalar('#panelLateral #btnAbrirSelectorPermisos', 'Privacidad', 'Tú decides quién lo ve', { voz: 'privacidad', clic: true, arriba: false });
    await pg.waitForSelector('#modalPermisosContent input[name="privacidad"]', { state: 'attached', timeout: 10000 }); await pausa(2600);
    await señalar('#modalPermisosContent', 'Quién puede verlo', 'Todos · Solo yo · Todos menos algunos · Un grupo', { voz: 'privacidad2', sinCentrar: true, arriba: false, pad: 4 });
    await sinFoco();
    await pg.evaluate(() => document.querySelector('#overlayPermisosArchivo .btn-cerrar-modal')?.click()); await pausa(900);
    await pg.evaluate(() => document.querySelector('#panelLateral #btnCancelarModalSubir')?.click()); await pausa(1100);

    // ── 6. Favoritos, perfil, permisos y manual
    await pg.hover('#homeSidebar'); await pausa(500);
    await clicar('#navFavoritos', { espera: 1500 });
    await pg.waitForSelector('#favoritosGrid .apartado-item', { state: 'visible', timeout: 15000 }); await pausa(900);
    await señalar('#favoritosGrid', 'Favoritos y Recientes', 'Lo que marcaste y lo último que abriste', { voz: 'favoritos', arriba: true });
    await clicar('#btnPerfil', { espera: 900 });
    await señalar('#btnVerPerfil', 'Tu perfil', 'Nombre, contraseña y notificaciones', { voz: 'perfil', sinCentrar: true, clic: true, arriba: false });
    await pausa(1800);
    await rotuloSolo('Permisos según tu rol', 'Si no ves un botón, pídelo a Tecnología', 'roles');
    await pg.hover('#homeSidebar'); await pausa(600);
    await señalar('#btnManualUsuario', 'Manual de usuario', 'La guía completa, siempre a un clic', { voz: 'manual', sinCentrar: true, hover: true, arriba: true });
    await rotuloSolo('Un consejo', 'Sube los documentos de tu cargo, con nombres claros', 'consejo');
  },
};
