package com.oswaldo.recordatorios;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Process;
import android.os.SystemClock;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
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

@CapacitorPlugin(name = "LocalLanguage")
public class LocalLanguagePlugin extends Plugin {
    private enum Model {
        MINI("230M",149000000L,"e75f83268de11b2a1bcfab5f3b5c5c0c97569ddbbc0990aad88437e45b8ba292",420),
        LITE("350M",219000000L,"3d10b6ab8fc91a919534b9558e266255aca0bbc7f6d015963599aa9e74e05b1d",550),
        FULL("1.2B-Instruct",696000000L,"bb741ebb106d543e9de114b843a3d3d73d51c74b5801e69da2abde821a0cb3e1",1150);
        final String id, sha;
        final long bytes, headroom;
        Model(String id, long bytes, String sha, long memoryMiB) {
            this.id = id; this.bytes = bytes; this.sha = sha; this.headroom = memoryMiB << 20;
        }
        String filename() { return "LFM2.5-" + id + "-QAD-Q4_0.gguf"; }
    }
    private static boolean loadEngine() {
        try { System.loadLibrary("luna_language"); return true; }
        catch (LinkageError | SecurityException error) { return false; }
    }
    private static final boolean READY = loadEngine();
    private static native long nativeJob();
    private static native void nativeCancel(long token);
    private static native void nativeFree(long token);
    private static native byte[] nativeGenerate(long token, String model, byte[] prompt, int threads);

    private final Object lock = new Object();
    private final ExecutorService compute = Executors.newSingleThreadExecutor();
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private Model activeModel, downloading;
    private long activeJob;
    private volatile boolean cancelDownload;

    private File file(Model model) {
        return new File(new File(getContext().getNoBackupFilesDir(), "language"), model.filename());
    }
    private boolean installed(Model model) {
        File file = file(model);
        return file.isFile() && Math.abs(file.length()-model.bytes)<1000000L;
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
            && (model == Model.MINI || !activityManager().isLowRamDevice());
    }
    private int threads(Model model) {
        int cap = model == Model.MINI ? 2 : model == Model.LITE ? 3 : 4;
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
        result.put("totalMiB", info.totalMem >> 20);
        result.put("freeMiB", Math.max(0L,info.availMem-info.threshold) >> 20);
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
        File part = null;
        HttpsURLConnection connection = null;
        String error = null;
        try {
            if ((!dir.isDirectory() && !dir.mkdirs()) || dir.getUsableSpace() < model.bytes + (16L << 20))
                throw new IOException("No hay espacio suficiente para descargar el modelo.");
            if (cancelDownload) throw new IOException();
            part = File.createTempFile("language", ".part", dir);
            URL url = new URL("https://huggingface.co/LiquidAI/LFM2.5-" + model.id + "-GGUF/resolve/main/" + model.filename());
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
                    if (bytes > model.bytes+1000000L) throw new IOException("El archivo tiene un tamaño inesperado.");
                    output.write(buffer, 0, count);
                    digest.update(buffer, 0, count);
                    long now = SystemClock.elapsedRealtime();
                    if (now - lastUpdate >= 200) { emitProgress(model, bytes); lastUpdate = now; }
                }
            }
            StringBuilder hash = new StringBuilder();
            for (byte b : digest.digest()) hash.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
            if (Math.abs(bytes-model.bytes)>=1000000L || !hash.toString().equals(model.sha)) throw new IOException("La descarga está incompleta o no pasó la verificación.");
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
            if (part!=null && part.exists()) part.delete();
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

    @PluginMethod public void generate(PluginCall call) {
        Model model=model(call);
        if(model==null)return;
        String prompt=call.getString("prompt");
        if(prompt==null || prompt.length()>5500){call.reject("El mensaje es demasiado largo.");return;}
        if(!READY){call.reject("Este dispositivo no admite la IA local.");return;}
        synchronized(lock){
            if(activeJob!=0){call.reject("Hay una consulta en curso.","BUSY");return;}
            if(!installed(model)){call.reject("Descarga el modelo en Ajustes.");return;}
            if(!enoughMemory(model,memory())){call.reject("No hay suficiente memoria libre.","MEMORY");return;}
            if(!InferenceGate.slot.tryAcquire()){call.reject("Espera a que termine el dictado.","BUSY");return;}
            long token=activeJob=nativeJob();
            activeModel=model;
            try{compute.execute(()->run(call,model,prompt,token));}
            catch(RejectedExecutionException e){
                activeModel=null;activeJob=0;nativeFree(token);InferenceGate.slot.release();
                call.reject("IA local no disponible.");
            }
        }
    }
    private void run(PluginCall call,Model model,String prompt,long token){
        JSObject result=new JSObject();
        String error=null;
        try{
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
            long start=SystemClock.elapsedRealtime();
            byte[] raw=nativeGenerate(token,file(model).getAbsolutePath(),prompt.getBytes(StandardCharsets.UTF_8),threads(model));
            if(raw==null)throw new IOException();
            result.put("elapsedMs",SystemClock.elapsedRealtime()-start);
            result.put("text",new String(raw,StandardCharsets.UTF_8));
        }catch(Exception | LinkageError failure){
            error="No se completó la consulta local. Prueba un mensaje más corto o un modelo más ligero.";
        }finally{
            synchronized(lock){activeJob=0;activeModel=null;nativeFree(token);InferenceGate.slot.release();}
        }
        if(error==null)call.resolve(result);else call.reject(error,"LOCAL");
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

final class InferenceGate {
    static final java.util.concurrent.Semaphore slot=new java.util.concurrent.Semaphore(1);
    private InferenceGate(){}
}
