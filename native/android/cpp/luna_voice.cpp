#include <jni.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <string>
#include <vector>
#include "whisper.h"

namespace {
using Cancel = std::atomic_bool;
Cancel* token(jlong handle) { return reinterpret_cast<Cancel*>(handle); }
bool cancelled(void* data) { return static_cast<Cancel*>(data)->load(); }

// Whisper returns UTF-8 (not the modified UTF-8 expected by NewStringUTF).
jbyteArray utf8(JNIEnv* env, const std::string& text) {
    auto result = env->NewByteArray(static_cast<jsize>(text.size()));
    if (result && !text.empty()) {
        env->SetByteArrayRegion(result, 0, static_cast<jsize>(text.size()),
                               reinterpret_cast<const jbyte*>(text.data()));
    }
    return result;
}
} // namespace

extern "C" JNIEXPORT jlong JNICALL
Java_com_oswaldo_recordatorios_LocalVoicePlugin_nativeJob(JNIEnv*, jclass) {
    return reinterpret_cast<jlong>(new Cancel(false));
}
extern "C" JNIEXPORT void JNICALL
Java_com_oswaldo_recordatorios_LocalVoicePlugin_nativeCancel(JNIEnv*, jclass, jlong handle) {
    token(handle)->store(true);
}
extern "C" JNIEXPORT void JNICALL
Java_com_oswaldo_recordatorios_LocalVoicePlugin_nativeFree(JNIEnv*, jclass, jlong handle) {
    delete token(handle);
}
extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_oswaldo_recordatorios_LocalVoicePlugin_nativeTranscribe(
    JNIEnv* env, jclass, jlong handle, jstring path, jbyteArray pcm, jint threads, jboolean precise) {
    try {
        auto* cancel = token(handle);
        if (cancel->load()) return nullptr;
        const auto size = env->GetArrayLength(pcm);
        if (size < 2 || size % 2 || size > 45 * 16000 * 2) return nullptr;
        std::vector<jbyte> raw(size);
        env->GetByteArrayRegion(pcm, 0, size, raw.data());
        if (env->ExceptionCheck()) return nullptr;
        std::vector<float> samples(size / 2);
        for (jsize i = 0; i < size; i += 2) {
            int value = static_cast<unsigned char>(raw[i]) | (static_cast<unsigned char>(raw[i+1]) << 8);
            samples[i/2] = static_cast<float>(value >= 32768 ? value - 65536 : value) / 32768.0f;
        }
        auto cp = whisper_context_default_params();
        cp.use_gpu = false;
        const char* modelPath = env->GetStringUTFChars(path, nullptr);
        if (!modelPath) return nullptr;
        std::string model(modelPath);
        env->ReleaseStringUTFChars(path, modelPath);
        std::unique_ptr<whisper_context, decltype(&whisper_free)> ctx(
            whisper_init_from_file_with_params(model.c_str(), cp), whisper_free);
        if (!ctx || cancel->load()) return nullptr;

        auto p = whisper_full_default_params(precise ? WHISPER_SAMPLING_BEAM_SEARCH : WHISPER_SAMPLING_GREEDY);
        p.language = "es";
        p.n_threads = threads;
        // 50 context steps per second; retain padding on short commands.
        const auto audioContext = std::max(384, (static_cast<int>(samples.size()) + 319) / 320 + 100);
        if (audioContext < whisper_n_audio_ctx(ctx.get())) p.audio_ctx = audioContext;
        p.translate = false;
        p.no_context = true;
        p.no_timestamps = true;
        p.print_progress = p.print_realtime = p.print_timestamps = p.print_special = false;
        p.temperature_inc = 0.0f; // no repeated decoding rounds
        p.greedy.best_of = 1;
        p.beam_search.beam_size = 2;
        p.abort_callback = cancelled;
        p.abort_callback_user_data = cancel;
        if (whisper_full(ctx.get(), p, samples.data(), static_cast<int>(samples.size())) != 0 || cancel->load()) return nullptr;
        std::string text;
        for (int i = 0; i < whisper_full_n_segments(ctx.get()); ++i) text += whisper_full_get_segment_text(ctx.get(), i);
        return utf8(env, text);
    } catch (...) {
        return nullptr;
    }
}
