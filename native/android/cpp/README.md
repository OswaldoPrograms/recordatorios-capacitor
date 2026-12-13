# Transcripción local de Luna

Se eligió [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.8.3) (MIT), revisión fijada `2eeeba56e9edd762b4b38467bab96c2517163158`. El proyecto incluye ejemplos de Android y una API de cancelación que se integra con el puente JNI. La app utiliza los [pesos Whisper](https://github.com/openai/whisper/blob/main/README.md#license) (MIT), en [GGML multilingüe Q5_1](https://huggingface.co/ggerganov/whisper.cpp/tree/5359861c739e955e79d9a303bcbc70fb988958b1). Los avisos MIT se incluyen en el APK.

- [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx) tiene licencia Apache-2.0 para el motor, ejemplos Android y muchas familias de modelos, incluidas opciones en streaming. La licencia de cada modelo depende de sus pesos. Para esta versión de clips breves, el puente propio sobre Whisper.cpp permite usar los tres pesos GGML y su cancelación sin añadir ONNX Runtime. No se hizo una comparación de velocidad cabeza a cabeza en Android.
- [Vosk](https://github.com/alphacep/vosk-api) también ofrece dictado Android y un [modelo pequeño en español](https://alphacephei.com/vosk/models); se prefirió mantener la misma familia Tiny/Base/Small para comparar coste y precisión.
- El [paper de Whisper, tabla 10](https://arxiv.org/abs/2212.04356), reporta en español MLS 19.2%, 12.8% y 7.8% de error de palabra para Tiny, Base y Small originales, respectivamente. Estos valores no son mediciones de los pesos cuantizados ni una garantía para nombres, ruido o fechas.

La grabación se conserva como WebM/Opus cuando está disponible. El navegador integrado prepara PCM mono de 16 kHz y pasa solo esos datos al plugin. El motor se ejecuta en un hilo de fondo, limita los hilos de cálculo, reduce el contexto para clips breves, comprueba memoria y libera el modelo al terminar. No se guardan grabaciones en disco. El benchmark incluye carga e inferencia.

`benchmark-es.pcm` es una muestra sintética generada para este proyecto, sin datos personales: «Recuerda llamar a María el lunes a las tres.». Se generó con meSpeak 2.0.2, voz `es-la`, velocidad 142, con 350 ms de silencio inicial y 300 ms al final, convertida a PCM mono de 16 kHz, 16 bits little-endian. Solo se distribuye la muestra, no el sintetizador.

## Verificación en un teléfono

1. Descarga los modelos que quieras comparar y ejecuta **Probar rendimiento**. No es necesario instalar los tres.
2. En modo avión, dicta una solicitud con nombre y hora. Revisa el texto antes de enviarlo al chat.
3. Inicia otro dictado y cancela durante el procesamiento. No debería aparecer texto ni ofrecerse la API.
4. Reactiva internet, selecciona un modelo que no esté instalado y verifica que rechazar el aviso no envíe audio. Aceptarlo debe enviar únicamente esa grabación.
5. Elimina un modelo en Ajustes y comprueba que vuelve a ofrecerse su descarga.
