# Luna Agenda

Asistente personal de agenda preparado como PWA y APK mediante Capacitor. Funciona sin conexión y guarda los datos localmente en el dispositivo.

## Funciones

- Crear, editar, completar y eliminar recordatorios.
- Fecha, hora, notas, prioridad y repetición diaria, semanal o mensual.
- Búsqueda, filtros y resumen de pendientes.
- Tema claro y oscuro.
- PWA instalable y funcionamiento sin conexión.
- Notificaciones locales al ejecutarse como aplicación Android.
- Alertas anticipadas configurables por tarea.
- Acciones para completar o posponer 10 minutos o una hora desde la notificación.
- Las tareas de prioridad alta activan una alarma nativa tipo despertador con sonido continuo, vibración y pantalla sobre el bloqueo.
- La alarma prioritaria permite detener o posponer 10 minutos y se detiene automáticamente después de 10 minutos.
- Las alarmas prioritarias pendientes se restauran después de reiniciar el teléfono.
- Calendario mensual con agenda por día.
- Perfiles de personas con relación, apodos, teléfono, correo, cumpleaños, dirección, empresa e información adicional.
- Búsqueda privada enriquecida para encontrar personas por sus datos, relación o contexto sin mostrar etiquetas internas en la interfaz.
- Notas independientes con búsqueda y colores.
- Asistente agéntico compatible con OpenAI, OpenRouter y APIs compatibles; puede consultar y actualizar la información de personas.
- Consultas de tareas por periodos reales, como hoy, mañana, esta semana, un día específico o un intervalo de fechas.
- Historial de conversación con opción para iniciar un chat nuevo.
- Asistente como pantalla principal, con encabezado y entrada fijos y desplazamiento limitado a los mensajes.
- Interfaz móvil moderna con navegación inferior para Chat, Tareas, Calendario, Personas, Notas y Ajustes.
- Dictado por voz por API o sin conexión en Android con Whisper.cpp.
- Base de datos SQLite nativa en Android, con respaldo de seguridad compatible en la versión web.

## Almacenamiento y migración

En la APK, las tareas, personas, notas, conversaciones y preferencias se guardan en SQLite. Al instalar esta actualización, la aplicación detecta los datos de versiones anteriores y los importa automáticamente una sola vez, sin borrar la copia anterior. Los respaldos manuales y de Drive continúan usando archivos JSON para que puedan restaurarse fácilmente.

Cada cambio se escribe primero en una copia local de recuperación y después en un lote transaccional de SQLite. Si una actualización anterior dejó una tabla vacía, la aplicación intenta reconstruirla automáticamente desde esa copia local.

Las llaves de IA y transcripción no se guardan en SQLite: en Android permanecen protegidas por Android Keystore.

## Configurar la inteligencia artificial

Abre **Configuración** dentro de la aplicación, selecciona el proveedor y captura endpoint, modelo y llave API. La llave no forma parte del código ni se sube al repositorio. El asistente puede crear y consultar tareas, completar tareas por ID, registrar personas y crear notas.

Para usar dictado, completa también la sección **Transcripción de voz**. De forma predeterminada utiliza el endpoint de audio de OpenAI y el modelo `whisper-1`, pero ambos campos son configurables. En el chat, toca el botón circular para comenzar a grabar y vuelve a tocarlo para transcribir.

### Dictado sin conexión

En **Ajustes → Transcripción de voz**, descarga un modelo multilingüe y elige el modo. La elección se guarda al cambiarla; **Guardar transcripción** sigue guardando la URL, el modelo y la llave de la API. Las instalaciones previas conservan la API hasta que se seleccione otro modo.

| Modo | Modelo | Descarga |
| --- | --- | ---: |
| Automático | Recomienda entre los instalados según memoria, velocidad y reconocimiento de la frase de prueba | — |
| Ligero | Whisper Tiny Q5_1 | 32.2 MB |
| Equilibrado | Whisper Base Q5_1 | 59.7 MB |
| Alta precisión | Whisper Small Q5_1 | 190.1 MB |
| API | Servicio configurado por el usuario | — |

**Probar rendimiento** procesa en el teléfono una muestra sintética en español («Recuerda llamar a María el lunes a las tres»); mide el tiempo y comprueba los datos clave. Es una orientación, no una evaluación general de precisión. Sin prueba, Automático prefiere Base si está disponible. El rendimiento depende del teléfono; en equipos con poca memoria conviene comenzar por Tiny.

Los pesos se descargan desde el repositorio de modelos de Hugging Face y Luna verifica tamaño y SHA-256 antes de instalarlos. No se empaquetan en el APK. El motor local de esta versión se compila para Android ARM64 y x86_64; la versión web conserva la API. El dictado local está pensado para indicaciones cortas y detiene la captura a los 40 segundos. Toca de nuevo el micrófono mientras se transcribe para cancelar. El texto queda en el cuadro de escritura; el chat y la IA remota siguen siendo independientes del dictado. Si el modo local falla y hay una API configurada, Luna pide permiso antes de enviar esa grabación.

> Para una APK personal la configuración se guarda localmente. Si se publica como web para varios usuarios, utiliza un backend intermediario para no exponer llaves API en el navegador.

En **Ajustes > Configuración rápida** puedes exportar o importar un archivo privado con los proveedores, modelos, memorias y llaves. Ese archivo contiene secretos: guárdalo fuera del repositorio y no lo compartas.

## Asistente local de Luna

En el primer inicio puedes elegir IA local o externa. La práctica local es opcional y no guarda tareas. Puedes cambiar el modo en **Configuración > Asistente de IA**. La IA externa se usa con conexión; sin conexión, quedan disponibles las funciones locales. El modo local no envía mensajes al proveedor de chat, aunque esté configurado.

En Android, un modelo de voz instalado permite mostrar avances del dictado local en fragmentos mientras grabas, si el dispositivo lo admite. Al detenerte, Luna transcribe la grabación completa y deja el texto editable. Los servicios de transcripción por API siguen respondiendo al terminar la grabación. La práctica no envía audio a ningún proveedor.

El chat usa primero un modelo pequeño entrenado con frases sintéticas en español. Sin llave API puede listar tareas de hoy, mañana o esta semana, buscar notas y preparar o reagendar recordatorios sencillos. Prueba «Tareas de hoy», «Busca la nota de Excel» o «Recuérdame revisar la balanza mañana a las 17:00». En Android, si ya descargaste un modelo de voz, también puedes dictar estos comandos sin Internet.

Luna pide los datos faltantes y una confirmación explícita antes de guardar los borradores locales. Sólo reasigna una tarea por nombre si identifica una coincidencia exacta y única; si hay duda, no elige por ti. La IA configurada en Ajustes sigue disponible con conexión para solicitudes que el asistente local no resuelve, como peticiones compuestas o fechas complejas. Los turnos procesados localmente no se añaden al historial que se envía al proveedor de IA. Esto no modifica las opciones existentes de respaldo.

Las referencias del chat también funcionan sin conexión. Tras consultar la agenda puedes preguntar «¿Y a qué hora era?», «¿Con quién era?» o decir «Muévela para mañana». Tras buscar una nota, puedes preguntar «¿Qué dice?». Luna conserva los identificadores de los resultados recientes en el orden mostrado y consulta el dato actualizado sólo si lo necesitas. Si hay varias coincidencias, pide elegir por nombre o número y conserva el horario que ya pediste. Para retomar un borrador usa «¿En qué quedamos?» o «Mejor pasado mañana».

Las respuestas locales se redactan con los datos ya verificados: una frase para un resultado, una lista breve para varios y una pregunta concreta cuando falta un dato. Una propuesta indica cómo quedaría el recordatorio; la confirmación de guardado sólo aparece después de escribirlo en la agenda. Esta redacción no llama a ningún servicio ni cambia el modelo local.

### Volver a entrenar el modelo

Con Node.js 18 o posterior, sin instalar dependencias:

```bash
node scripts/train-luna-intents.mjs train luna-intents.bin
node scripts/train-luna-intents.mjs predict luna-intents.bin "Recuérdame revisar las pólizas mañana"
```

Para entrenar en línea, abre `notebooks/entrenar-luna.ipynb` en Google Colab con el entorno CPU y sube `scripts/train-luna-intents.mjs` y `src/luna-intents-runtime.js` en la primera celda. No necesitas GPU, llaves API ni datos de tu cuenta de Luna. En Colab utiliza frases ficticias o anonimizadas, no tus contactos ni respaldos. Para trabajar con información privada, entrena localmente.

Para enseñar expresiones nuevas, añade ejemplos etiquetados en un JSON como este y vuelve a entrenar:

```json
[
  { "text": "Luna, ponme revisar la balanza el jueves", "intent": "crear" },
  { "text": "Pásame la revisión de la balanza para el lunes", "intent": "reagendar" },
  { "text": "Te cuento que quizá revise la balanza el lunes", "intent": "no_actuar" }
]
```

```bash
node scripts/train-luna-intents.mjs train luna-personalizado.bin ejemplos.json
```

Usa un nombre de salida distinto para cada intento: `train` no sobrescribe modelos anteriores. Para actualizar intencionalmente el modelo incluido en la app, usa `node scripts/train-luna-intents.mjs refresh src/luna-intents.bin` y vuelve a compilar. El reporte distingue la intención más probable de las recomendaciones que pasan los filtros. Las frases de evaluación son sintéticas; reserva expresiones reales anonimizadas aparte para medir qué tan bien entiende a usuarios nuevos.

La ronda de chat amplía el entrenamiento con abreviaturas, dictado, negaciones, fechas imprecisas y frases que sólo tienen sentido como respuesta a un borrador. `node scripts/evaluate-luna-chat.mjs src/luna-intents.bin --details` puntúa un conjunto adicional de 90 frases excluidas del entrenamiento; sólo mide la intención, no si el chat puede realizar toda la operación. Los borradores, fechas y confirmaciones se verifican aparte con `npm test`.

## Probar en navegador

```bash
npm run dev
```

Abre `http://localhost:4173`.

## Preparar Android y generar APK

Requiere Node.js, Git, Android Studio, JDK 21, Android NDK 28.2.13676358 y CMake 3.22.1. Al preparar Android se obtiene la revisión fijada de Whisper.cpp; no se descargan pesos durante la compilación.

```bash
npm install
npm run build
npm run cap:add:android
npm run cap:sync
npm run cap:open
```

En Android Studio selecciona **Build > Build APK(s)**. Después de modificar la web basta ejecutar `npm run cap:sync` antes de volver a compilar.

## Compilar sin Android Studio

Abre la pestaña **Actions** del repositorio, selecciona **Compilar APK** y pulsa **Run workflow**. Cuando termine, abre la ejecución y descarga el artefacto `recordatorios-apk`. El archivo ZIP contiene `app-debug.apk`, listo para instalar manualmente en Android.

El comando `npm run cap:add:android` instala automáticamente el componente nativo de alarma y sus permisos. Android 13 o superior solicitará autorización para mostrar notificaciones. Las tareas bajas y medias utilizan notificaciones locales; las de prioridad alta utilizan el volumen de alarmas del sistema y pueden despertar el dispositivo.

## Pruebas

```bash
npm test
```
