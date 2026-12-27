// Los secretos locales (claves y configuraciones con tokens) viven fuera de las carpetas que sincroniza Google Drive:
//   ~/secretos-oxohotel/<carpeta del proyecto>/<archivo>    (o la carpeta que indique la variable de entorno OXO_SECRETOS)
// Si el archivo no está ahí, se usa el de la carpeta del proyecto (equipos que todavía no lo movieron). Tarea 341, 26/12/2026.
const fs = require('fs'), path = require('path'), os = require('os');
module.exports = function rutaSecreta(raiz, nombre) {
  const fuera = path.join(process.env.OXO_SECRETOS || path.join(os.homedir(), 'secretos-oxohotel'), path.basename(path.resolve(raiz)), nombre);
  return fs.existsSync(fuera) ? fuera : path.join(raiz, nombre);
};
