package com.oswaldo.recordatorios;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Process;
import android.os.SystemClock;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "LocalVoice")
public class LocalVoicePlugin extends Plugin {
    private static final String REVISION = "5359861c739e955e79d9a303bcbc70fb988958b1";
    private static final int MAX_BYTES = 45 * 16000 * 2;
    private enum Model {
        TINY("tiny", 32152673L, "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7", 230),
        BASE("base", 59707625L, "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898", 340),
        SMALL("small", 190085487L, "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb", 680);
        final String id, sha;
        final long bytes, headroom;
        Model(String id, long bytes, String sha, long memoryMiB) {
            this.id = id; this.bytes = bytes; this.sha = sha; this.headroom = memoryMiB << 20;
        }
        String filename() { return "ggml-" + id + "-q5_1.bin"; }
    }
    private static boolean loadEngine() {
        try { System.loadLibrary("luna_voice"); return true; }
        catch (LinkageError | SecurityException error) { return false; }
    }
    private static final boolean READY = loadEngine();
    private static native long nativeJob();
    private static native void nativeCancel(long token);
    private static native void nativeFree(long token);
    private static native byte[] nativeTranscribe(long token, String model, byte[] pcm, int threads, boolean precise);

    private final Object lock = new Object();
    private final ExecutorService compute = Executors.newSingleThreadExecutor();
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private Model activeModel, downloading;
    private long activeJob;
    private volatile boolean cancelDownload;

    private File file(Model model) {
        return new File(new File(getContext().getNoBackupFilesDir(), "voice"), model.filename());
    }
    private boolean installed(Model model) {
        File file = file(model);
        return file.isFile() && file.length() == model.bytes;
    }
    private Model model(PluginCall call) {
        String id = call.getString("model");
        for (Model model : Model.values()) if (model.id.equals(id)) return model;
        call.reject("Modelo local desconocido.", "MODEL");
        return null;
    }
    private ActivityManager activityManager() {
        return (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
    }
    private ActivityManager.MemoryInfo memory() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        activityManager().getMemoryInfo(info);
        return info;
    }
    private boolean enoughMemory(Model model, ActivityManager.MemoryInfo info) {
        return !info.lowMemory && info.availMem - info.threshold >= model.headroom
            && (model == Model.TINY || !activityManager().isLowRamDevice());
    }
    private int threads(Model model) {
        int cap = model == Model.TINY ? 2 : model == Model.BASE ? 3 : 4;
        if (activityManager().isLowRamDevice()) cap = 2;
        return Math.min(cap, Math.max(1, Runtime.getRuntime().availableProcessors() - 1));
    }

    @PluginMethod public void status(PluginCall call) {
        ActivityManager.MemoryInfo info = memory();
        JSArray models = new JSArray();
        synchronized (lock) {
            for (Model model : Model.values()) {
                JSObject json = new JSObject();
                json.put("id", model.id);
                json.put("bytes", model.bytes);
                json.put("installed", installed(model));
                json.put("fits", enoughMemory(model, info));
                json.put("downloading", downloading == model);
                models.put(json);
            }
        }
        JSObject result = new JSObject();
        result.put("available", READY);
        result.put("models", models);
        call.resolve(result);
    }

    @PluginMethod public void download(PluginCall call) {
        Model model = model(call);
        if (model == null) return;
        if (!READY) { call.reject("Este equipo no admite el motor local.", "UNAVAILABLE"); return; }
        synchronized (lock) {
            if (installed(model)) { call.resolve(); return; }
            if (downloading != null) { call.reject("Ya hay una descarga en curso.", "BUSY"); return; }
            downloading = model;
            cancelDownload = false;
            try { downloads.execute(() -> downloadModel(call, model)); }
            catch (RejectedExecutionException error) { downloading = null; call.reject("La descarga no está disponible."); }
        }
    }
    private void emitProgress(Model model, long bytes) {
        JSObject event = new JSObject();
        event.put("id", model.id);
        event.put("received", bytes);
        event.put("total", model.bytes);
        notifyListeners("modelProgress", event);
    }
    private void downloadModel(PluginCall call, Model model) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        File target = file(model);
        File dir = target.getParentFile();
        File part = new File(dir, model.filename() + ".part");
        HttpsURLConnection connection = null;
        String error = null;
        try {
            if ((!dir.isDirectory() && !dir.mkdirs()) || dir.getUsableSpace() < model.bytes + (16L << 20))
                throw new IOException("No hay espacio suficiente para descargar el modelo.");
            if (cancelDownload) throw new IOException();
            URL url = new URL("https://huggingface.co/ggerganov/whisper.cpp/resolve/" + REVISION + "/" + model.filename());
            connection = (HttpsURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(15000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (connection.getResponseCode() != 200) throw new IOException("El servidor no entregó el modelo.");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long bytes = 0, lastUpdate = 0;
            emitProgress(model, 0);
            try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(part)) {
                byte[] buffer = new byte[64 * 1024];
                int count;
                while (!cancelDownload && (count = input.read(buffer)) != -1) {
                    bytes += count;
                    if (bytes > model.bytes) throw new IOException("El archivo tiene un tamaño inesperado.");
                    output.write(buffer, 0, count);
                    digest.update(buffer, 0, count);
                    long now = SystemClock.elapsedRealtime();
                    if (now - lastUpdate >= 200) { emitProgress(model, bytes); lastUpdate = now; }
                }
            }
            StringBuilder hash = new StringBuilder();
            for (byte b : digest.digest()) hash.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
            if (bytes != model.bytes || !hash.toString().equals(model.sha)) throw new IOException("La descarga está incompleta o no pasó la verificación.");
            synchronized (lock) {
                if (cancelDownload) throw new IOException();
                if (!part.renameTo(target)) throw new IOException("No se pudo instalar el modelo.");
            }
            emitProgress(model, bytes);
        } catch (Exception failure) {
            error = failure instanceof IOException && failure.getMessage() != null
                ? failure.getMessage() : "No se pudo descargar el modelo.";
        } finally {
            if (connection != null) connection.disconnect();
            if (part.exists()) part.delete();
            synchronized (lock) {
                if (error != null && cancelDownload) error = "Descarga cancelada.";
                downloading = null;
            }
        }
        if (error == null) call.resolve(); else call.reject(error, "DOWNLOAD");
    }
    @PluginMethod public void cancelDownload(PluginCall call) {
        cancelDownload = true;
        // The timeout or the next read releases the worker; never disconnect on the UI thread.
        call.resolve();
    }
    @PluginMethod public void remove(PluginCall call) {
        Model model = model(call);
        if (model == null) return;
        synchronized (lock) {
            if (activeModel == model || downloading == model) {
                call.reject("El modelo está en uso.", "BUSY");
                return;
            }
            File file = file(model);
            if (file.exists() && !file.delete()) { call.reject("No se pudo eliminar el modelo."); return; }
        }
        call.resolve();
    }

    @PluginMethod public void transcribe(PluginCall call) { begin(call, false); }
    @PluginMethod public void benchmark(PluginCall call) { begin(call, true); }
    private void begin(PluginCall call, boolean benchmark) {
        Model model = model(call);
        if (model == null) return;
        if (!READY) { call.reject("Este equipo no admite el motor local.", "UNAVAILABLE"); return; }
        synchronized (lock) {
            if (activeJob != 0) { call.reject("Ya hay una transcripción o prueba en curso.", "BUSY"); return; }
            if (!installed(model)) { call.reject("Descarga primero el modelo en Ajustes.", "MISSING"); return; }
            if (!enoughMemory(model, memory())) { call.reject("No hay suficiente memoria libre para este modelo.", "MEMORY"); return; }
            if (!InferenceGate.slot.tryAcquire()) {call.reject("Espera a que termine la consulta de IA local.", "BUSY");return;}
            activeModel = model;
            long token = activeJob = nativeJob();
            try { compute.execute(() -> run(call, model, benchmark, token)); }
            catch (RejectedExecutionException error) {
                activeJob = 0; activeModel = null; nativeFree(token); InferenceGate.slot.release();
                call.reject("El transcriptor local no está disponible.");
            }
        }
    }
    private byte[] fixture() throws IOException {
        try (InputStream input = getContext().getAssets().open("luna-voice/benchmark-es.pcm");
             ByteArrayOutputStream result = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) result.write(buffer, 0, count);
            return result.toByteArray();
        }
    }
    private void run(PluginCall call, Model model, boolean benchmark, long token) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        JSObject result = new JSObject();
        String error = null;
        try {
            String encoded = benchmark ? null : call.getString("pcm");
            if (!benchmark && (encoded == null || encoded.length() > (MAX_BYTES + 2) / 3 * 4))
                throw new IOException("El dictado local admite hasta 45 segundos.");
            byte[] audio = benchmark ? fixture() : Base64.decode(encoded, Base64.NO_WRAP);
            if (audio.length < 3200 || audio.length > MAX_BYTES || audio.length % 2 != 0)
                throw new IOException("La grabación no tiene audio suficiente o no es válida.");
            long start = SystemClock.elapsedRealtime();
            byte[] raw = nativeTranscribe(token, file(model).getAbsolutePath(), audio, threads(model), model == Model.SMALL);
            if (raw == null) throw new IOException("No se pudo transcribir localmente o se canceló la operación.");
            result.put("elapsedMs", SystemClock.elapsedRealtime() - start);
            result.put("audioMs", audio.length / 32);
            result.put("text", new String(raw, StandardCharsets.UTF_8).trim());
        } catch (Exception failure) {
            error = failure instanceof IOException ? failure.getMessage() : "No se pudo procesar la grabación.";
        } finally {
            synchronized (lock) { activeJob = 0; activeModel = null; nativeFree(token); InferenceGate.slot.release(); }
        }
        if (error == null) call.resolve(result); else call.reject(error, "LOCAL");
    }
    @PluginMethod public void cancel(PluginCall call) {
        synchronized (lock) { if (activeJob != 0) nativeCancel(activeJob); }
        call.resolve();
    }
    @Override protected void handleOnDestroy() {
        synchronized (lock) {
            if (activeJob != 0) nativeCancel(activeJob);
            cancelDownload = true;
        }
        compute.shutdown();
        downloads.shutdown();
        super.handleOnDestroy();
    }
}
