# Notes

Aplicación privada de notas con libretas, etiquetas, favoritos, papelera, editor enriquecido e importación de Evernote (ENEX). Identidad y almacenamiento en [LoboBase](https://github.com/johnlobo/LoboBase), con Rauthy y un PocketBase propio.

## Estado del proyecto

En producción con **[v0.1.18](https://github.com/johnlobo/notes/releases/tag/v0.1.18)**. Consulta el [estado actualizado del proyecto](docs/estado-proyecto.md) para ver las funcionalidades completadas, arquitectura, verificaciones y pendientes. Aplicación: https://notes.dp360.eu/admin.

## Desarrollo

Node 24. Las colecciones deben estar importadas previamente en la app de LoboBase.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Abre `http://localhost:3000/admin` y pulsa **Entrar con LoboBase**. El enlace redirige a LoboBase en la misma pestaña y regresa a `/auth/callback`, sin ventanas emergentes ni dependencia del canal SSE de PocketBase. No hay contraseñas propias, usuario simulado ni claves de administrador en la web. No se crean datos de ejemplo automáticamente.

`NEXT_PUBLIC_POCKETBASE_URL` es el endpoint público de la app (fijado al construir la web); `POCKETBASE_URL` permite cambiar el endpoint que usa el servidor; `PUBLIC_BASE_URL` debe coincidir exactamente con el origen del navegador para las comprobaciones CSRF. En desarrollo puedes apuntar a una app de pruebas para separar los datos.

## Sesión y datos

El servidor obtiene la configuración OIDC de PocketBase, conserva el verificador PKCE y un estado aleatorio en memoria durante cinco minutos y vincula el intento al navegador con una cookie opaca HttpOnly/SameSite=Lax (con prefijo `__Host-` y Secure en HTTPS). El callback valida y consume el estado una sola vez; canjea el código mediante `users.authWithOAuth2Code()` y guarda la sesión en una cookie HttpOnly/SameSite=Lax. Un reinicio o un intento caducado requiere volver a pulsar el enlace de acceso. Al arrancar y en las operaciones de API, el servidor valida y renueva la sesión mediante `users.authRefresh()`. Cada petición crea su propia instancia del SDK con el token del usuario; no se comparten sesiones entre usuarios ni se usan credenciales de administrador. Los errores de red no se confunden con una sesión caducada.

Los datos y adjuntos se guardan en PocketBase. Las reglas importadas controlan el propietario y las relaciones. El servidor sanea el HTML, valida los adjuntos referenciados y envía `X-Expected-Version` al guardar para evitar sobrescribir cambios de otra ventana. Si hay un conflicto, conserva el borrador y permite descargarlo antes de abrir la versión del servidor.

Las imágenes y descargas pasan por la API autenticada de Notes. El servidor solicita el token temporal del archivo a PocketBase; las notas solo conservan referencias estables `/api/attachments/<id>`. No se graban tokens caducables en el HTML. Al salir se borra la sesión de Notes; la sesión de Rauthy permanece abierta, como describe LoboBase.

Las notas nuevas muestran **Sin Titulo** como placeholder del título: desaparece al escribir y vuelve al dejar el campo vacío. En la lista, las notas sin título conservan la etiqueta **Sin título**. Al pulsar **Tab** desde el título, el foco pasa directamente al cuerpo de la nota; **Shift+Tab** mantiene la navegación habitual.

Antes de mover una nota a la papelera aparece un modal con su título. Pulsa **Mover a la papelera** para confirmar o **Cancelar** para conservarla; Escape y el cierre también cancelan. La nota se puede restaurar desde la papelera.

## Notas rápidas y bookmarklet

Abre **Notas rápidas** en la barra lateral y arrastra **Guardar en Notes** a la barra de marcadores del navegador. La instalación manual permite copiar el código y pegarlo como dirección de un marcador con ese nombre.

En una página web, selecciona el texto que quieras conservar y pulsa el marcador. Se abre una pestaña de Notes con el título, la URL y la selección en texto plano. Puedes corregirlos, añadir un comentario, elegir la libreta y pulsar **Guardar nota rápida**. No guarda nada hasta confirmar; **Ver nota** abre la nota creada en el editor. También se puede abrir `/capture` para una nota rápida vacía.

Si necesitas iniciar sesión, la captura se conserva en `sessionStorage` de esa pestaña durante 30 minutos y el acceso vuelve a `/capture`. Se elimina al guardar o cancelar. El bookmarklet usa el fragmento de la URL, que no se envía al servidor, y abre sin acceso a la página original. No descarga el artículo completo ni sus imágenes. Admite títulos de hasta 500 caracteres, enlaces HTTP/HTTPS de hasta 4096, selección de hasta 20 000 y comentarios de hasta 10 000. Las páginas internas del navegador, algunos lectores PDF y las restricciones de ventanas emergentes o scripts pueden impedir su uso.

La API `POST /api/captures` exige sesión y origen válido, valida la libreta del usuario y crea la nota completa en una sola operación, escapando el texto. No necesita nuevas colecciones, credenciales ni permisos CORS. El retorno OAuth acepta únicamente `/admin` y `/capture`.

## Dictado de notas

En la barra de formato, **Dictar nota** inicia directamente la grabación en español; permite el micrófono si el navegador lo solicita. Una barra junto al editor muestra el tiempo y el nivel del micrófono. Se detiene tras unos **dos segundos de silencio después de hablar**, al pulsar **Detener dictado** o al alcanzar un minuto. Si no detecta voz durante ocho segundos, detiene el micrófono sin enviar audio a transcribir. La detección local se basa en el nivel de sonido; un entorno ruidoso puede requerir detener manualmente.

La transcripción se inserta automáticamente en la posición original del cursor sin sustituir el texto seleccionado. Puedes corregirla directamente en la nota o deshacerla de una vez; usa el guardado habitual. El editor queda bloqueado mientras dura el dictado para conservar la posición. **Cancelar** detiene la captura y descarta el dictado pendiente.

La voz se captura mediante AudioWorklet, se remuestrea con Web Audio a PCM mono de 16 kHz y se envía al servidor de Notes. La API exige sesión, propiedad de la nota y origen válido, limita el audio a 60 segundos y permite una transcripción simultánea de Notes. `TINYASR_URL` es una variable solo de servidor (`http://tinyasr:8080` en la red Docker `proxy`). No se usan servicios de voz externos ni se crean registros de audio o adjuntos. TinyASR elimina sus archivos temporales al finalizar la petición.

Si falla la transcripción, **Reintentar transcripción** reutiliza la grabación que permanece en memoria en esa ventana y la inserta al completarse. **Cancelar** libera el audio; recargar la página lo pierde. Los permisos del micrófono y HTTPS son necesarios. No requiere cambios en las colecciones. El límite de un minuto se comprueba por número de muestras, además del contador de la interfaz. El servidor aplica un tiempo máximo de 45 segundos a TinyASR y distingue audio vacío, formato no válido y servicio ocupado.

## Libretas y notas fijadas

El botón **Gestionar libretas**, junto a LIBRETAS en la barra lateral, permite renombrar, subir o bajar y eliminar libretas vacías. No se puede borrar una libreta que contiene notas, incluidas las de la papelera, ni la última libreta.

**Seleccionar notas** en la cabecera de la lista activa las casillas. Selecciona hasta 100 notas y pulsa **Mover seleccionadas** para elegir una libreta de destino. Se conserva el contenido, los adjuntos, las etiquetas y la fijación. Las versiones se comprueban antes de mover; si una nota cambia durante la operación, se informa del resultado parcial y quedan seleccionadas las que no se pudieron mover.

El botón **Fijar nota** de la nota abierta es independiente de Favorito. Las fijadas aparecen primero en todas las listas, ordenadas por última edición dentro de cada grupo. Puedes **Desfijar nota** para volver al orden habitual. El orden de libretas y la fijación se guardan por usuario en LoboBase y se incluyen en los metadatos de exportación.

El despliegue añade únicamente `notebooks.position` y `notes.pinned`, con copia previa del esquema de esas dos colecciones y un administrador temporal que se elimina al terminar. No altera registros de notas existentes, permisos ni configuración OIDC. Para instalaciones manuales, importa el esquema actualizado con **Merge** activado antes de desplegar esta versión.

## Exportación

**Exportar notas** en la barra superior permite descargar una libreta o todas las notas; **Exportar esta nota** está en las acciones de la nota abierta. Los cambios pendientes se guardan antes de descargar. Puedes incluir la papelera de forma opcional al exportar una libreta o todas las notas.

El ZIP contiene `index.html`, un `metadata.json` versionado y una carpeta por nota con su HTML y sus adjuntos, incluidos los que ya no están insertados en el texto. Extrae el ZIP y abre `index.html`: las imágenes y enlaces a archivos funcionan sin iniciar sesión. Conserva títulos, libretas, etiquetas, favoritos, papelera, fechas, identificadores y dimensiones de las imágenes. Los adjuntos se transmiten de uno en uno para no cargar el archivo completo en la memoria del servidor. Si una nota cambia durante la descarga o falla un adjunto, la descarga se interrumpe; vuelve a exportar. Esta versión no incorpora restauración desde ZIP.

## Tamaño de imágenes

Selecciona una imagen y arrastra el tirador de su esquina inferior derecha, o usa **Ancho** en la barra de imagen. Se mantienen las proporciones. **Original** elimina las dimensiones personalizadas. Los tamaños se guardan con la nota, se pueden deshacer y se conservan en la exportación HTML; el archivo original no se modifica.

## Formato y tablas

El botón **Tachado** aplica o quita el formato al texto seleccionado (también Ctrl/Cmd+Mayús+S). **Insertar tabla** permite elegir entre 1 y 20 filas y columnas y añadir una primera fila de encabezado. Al situar el cursor dentro de una tabla aparecen los controles para añadir o eliminar filas y columnas, alternar el encabezado, combinar celdas seleccionadas, dividirlas y eliminar la tabla. Puedes arrastrar los bordes de las columnas para ajustar su ancho. Los cambios se guardan automáticamente y se pueden deshacer.

## Atajos de teclado

Con el foco en el contenido de la nota, los botones muestran el nombre en inglés y su atajo al pasar el ratón. Se mantienen los atajos habituales de Ctrl/Cmd.

| Acción | Atajo |
| --- | --- |
| Bold · Negrita | Alt+B |
| Italic · Cursiva | Alt+I |
| Underline · Subrayado | Alt+U |
| Strikethrough · Tachado | Alt+S |
| Heading · Título | Alt+H |
| Bullet list · Lista | Alt+L |
| Ordered list · Lista numerada | Alt+O |
| Checklist · Lista de tareas | Alt+C |
| Quote · Cita | Alt+Q |
| Link · Enlace | Alt+K |
| Table · Insertar tabla | Alt+T |
| Undo / Redo · Deshacer / Rehacer | Alt+Z / Alt+Y |

## Eliminar adjuntos

La papelera de cada archivo en **Adjuntos** permite eliminarlo definitivamente tras confirmar. Si sigue insertado en el texto, primero elimina la imagen o el enlace; quitarlo del texto conserva el archivo para deshacer. El borrado definitivo guarda antes los cambios pendientes y reinicia el historial de deshacer de esa nota para evitar recuperar referencias a archivos eliminados. Restaura las notas de la papelera antes de gestionar sus adjuntos.

## Pegar imágenes

Copia una imagen o captura al portapapeles, coloca el cursor en el contenido de una nota y pulsa **Ctrl+V** (o **Cmd+V** en Mac). Se pueden pegar varias imágenes; se suben como adjuntos privados y se insertan en la posición original del cursor. El editor muestra el progreso durante la subida y guarda el contenido automáticamente. El pegado de texto conserva su comportamiento habitual.

Al hacer clic en una imagen se selecciona con un contorno verde y aparecen **Copiar**, **Cortar** y **Borrar**. También funcionan **Ctrl/Cmd+C**, **Ctrl/Cmd+X**, **Ctrl/Cmd+V**, **Supr/Retroceso** y **Deshacer**. El botón **Pegar imagen** de la barra permite pegar desde el portapapeles. Cortar solo quita la imagen cuando se ha copiado correctamente. Las copias entre notas se guardan como adjuntos propios de la nota de destino. Borrar o cortar elimina la imagen del contenido, conservando el archivo adjunto para permitir deshacer y reutilizarlo.

Se admiten PNG, JPEG, GIF, WebP y AVIF de hasta 20 MiB por imagen. Copiar solamente una dirección de imagen pega la dirección como texto. Si una subida falla, se muestra el error y no se inserta una imagen rota; los archivos que se hayan subido correctamente permanecen como adjuntos de la nota.

## Evernote

Selecciona un archivo `.enex` de hasta 50 MiB y 2000 notas, revisa la vista previa y elige una libreta de destino. Se conservan etiquetas, fechas originales (`source_created` y `source_updated`) y adjuntos de hasta 20 MiB. El SHA-256 evita repetir una nota ya importada, incluso si está en la papelera. Los enlaces internos, el texto cifrado y las imágenes remotas se notifican para revisión.

Los adjuntos base64 se leen como bloques de texto, evitando agotar la memoria al abrir archivos ENEX con adjuntos grandes. La comprobación de duplicados de la vista previa consulta las huellas existentes por lotes. Los fallos HTTP del servidor muestran un mensaje específico, en lugar de confundirse con un error de conexión del navegador.

Las vistas previas se mantienen en memoria durante un máximo de una hora; se pierden al reiniciar el contenedor. Hay que volver a seleccionar el archivo si caducan. No se crean notas hasta confirmar. La importación se completa nota a nota: ante un fallo se intenta retirar la nota incompleta y se informa de los problemas; las notas completadas permanecen y se omiten al repetir la importación. No hay una transacción global entre notas, archivos y peticiones a PocketBase. Un cierre abrupto puede dejar una nota incompleta que habrá que revisar manualmente.

## Comprobaciones

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Con un binario oficial de PocketBase 0.40.6, se pueden ejecutar las pruebas contra una instancia local desechable. `--web` comprueba también la web compilada y el navegador. No accede a producción ni usa credenciales reales.

```bash
npx playwright install chromium
python3 scripts/check-pocketbase-schema.py --pocketbase /ruta/pocketbase --web
```

Estas pruebas usan usuarios y tokens locales; el acceso real mediante Rauthy en la misma pestaña debe probarse con una cuenta autorizada tras desplegar la web. No necesitan una contraseña de administrador de producción.

## Despliegue

- `Dockerfile`: Next.js standalone en Node 24, usuario sin privilegios, sin SQLite ni volumen local de notas.
- `compose.yml`: red externa `proxy`, sin publicar puertos al host.
- `deploy/notes.caddy`: sitio `notes.dp360.eu`, separado del API `notes.apps.vps1.digitalpartners.es`.
- GitHub Actions: comprobaciones en CI y, al publicar una release, imagen GHCR y despliegue SSH en `/home/ubuntu/docker/notes`.

La acción presupone un repositorio `johnlobo/notes` y los secretos `SSH_HOST`, `SSH_PORT`, `SSH_USER` y `SSH_PRIVATE_KEY`, además del entorno `production`. La release comprueba que los cuatro secretos SSH estén configurados antes de construir la imagen. El despliegue usa el método común de vps1: `~/bin/deploy-app notes` descarga la imagen y actualiza el contenedor. La acción comprueba después la URL HTTPS pública. Los cambios en `compose.yml`, Caddy o el esquema de PocketBase no se aplican solos: hay que hacerlos en el VPS antes de publicar la release (para el esquema, `deploy/migrate-organization.py`). No configura secretos ni modifica LoboBase.

Las copias de los datos corresponden a LoboBase (PocketBase y adjuntos). El contenedor web no contiene una segunda base de datos. No se migra automáticamente ningún archivo SQLite de la implementación anterior.

[Esquema e instrucciones de importación](docs/lobobase-schema.md).

### Clave SSH de despliegue

`SSH_PRIVATE_KEY` contiene una clave exclusiva de Notes (`gh-deploy-notes@vps1`). En el VPS está limitada con `restrict,command="/home/ubuntu/bin/deploy-app notes"`: solo puede lanzar este despliegue y se ignora cualquier otro comando. La parte privada nunca se guarda en el repositorio.

### Callback OIDC de Notes

El cliente Rauthy `app-notes` debe autorizar `https://notes.dp360.eu/auth/callback` además de la ruta original de PocketBase. El script `deploy/configure-login-callback.py`, que se ejecuta en el VPS como `ubuntu`, añade solo esa URL, con una copia previa de la configuración en el VPS y verificación de que se conservan los demás ajustes, incluida la restricción `notes-users`. La clave del panel se utiliza dentro del VPS y no sale en logs ni llega al navegador. No modifica `users`, colecciones, grupos ni usuarios de Rauthy.
