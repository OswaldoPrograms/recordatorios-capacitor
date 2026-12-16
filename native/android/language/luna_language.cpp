#include <jni.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <string>
#include <vector>
#include "llama.h"
#include <mutex>
#include <chrono>

namespace {
using Cancel = std::atomic_bool;
Cancel* token(jlong handle) { return reinterpret_cast<Cancel*>(handle); }
bool cancelled(void* data) { return static_cast<Cancel*>(data)->load(); }

// The model returns UTF-8 (not the modified UTF-8 expected by NewStringUTF).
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
Java_com_oswaldo_recordatorios_LocalLanguagePlugin_nativeJob(JNIEnv*, jclass) {
    return reinterpret_cast<jlong>(new Cancel(false));
}
extern "C" JNIEXPORT void JNICALL
Java_com_oswaldo_recordatorios_LocalLanguagePlugin_nativeCancel(JNIEnv*, jclass, jlong handle) {
    token(handle)->store(true);
}
extern "C" JNIEXPORT void JNICALL
Java_com_oswaldo_recordatorios_LocalLanguagePlugin_nativeFree(JNIEnv*, jclass, jlong handle) {
    delete token(handle);
}
namespace {
struct Limit {
    Cancel* cancel;
    std::chrono::steady_clock::time_point deadline;
};
bool stop(void* ptr){
    auto& job=*static_cast<Limit*>(ptr);
    return job.cancel->load() || std::chrono::steady_clock::now()>=job.deadline;
}
// Only proposals. No IDs, tool calls, flags for saving, arbitrary HTML or URL fields.
constexpr auto schema=R"GRAM(root ::= "{\"accion\":\"" action "\",\"titulo\":" value ",\"dia\":" value ",\"hora\":" value ",\"persona\":" value ",\"respuesta\":" value "}"
action ::= "crear" | "reagendar" | "consultar" | "buscar_nota" | "nota" | "persona" | "preguntar" | "conversar" | "no_actuar"
value ::= "\"" [^"\\\x00-\x1F<>]* "\""
)GRAM";
}
extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_oswaldo_recordatorios_LocalLanguagePlugin_nativeGenerate(
    JNIEnv* env,jclass,jlong handle,jstring path,jbyteArray input,jint threads){
    try {
        Limit job{token(handle),std::chrono::steady_clock::now()+std::chrono::seconds(55)};
        if(stop(&job))return nullptr;
        static std::once_flag once;
        std::call_once(once, [](){
            llama_log_set([](enum ggml_log_level, const char*, void*){},nullptr);
            llama_backend_init();
        });
        auto mp=llama_model_default_params();
        mp.n_gpu_layers=0;
        mp.use_mmap=true;
        mp.progress_callback=[](float,void * p){return !stop(p);};
        mp.progress_callback_user_data=&job;
        const char* name=env->GetStringUTFChars(path,nullptr);
        if(!name)return nullptr;
        auto raw=llama_model_load_from_file(name,mp);
        env->ReleaseStringUTFChars(path,name);
        std::unique_ptr<llama_model,decltype(&llama_model_free)> model(raw,llama_model_free);
        if(!model||stop(&job))return nullptr;
        const auto * vocab=llama_model_get_vocab(model.get());
        int bytes=env->GetArrayLength(input);
        std::string prompt(bytes,'\0');
        env->GetByteArrayRegion(input,0,bytes,reinterpret_cast<jbyte*>(prompt.data()));
        std::vector<llama_token> ids(1344);
        int n=llama_tokenize(vocab,prompt.data(),bytes,ids.data(),ids.size(),false,true);
        if(n<1||n>1344||stop(&job))return nullptr;
        auto cp=llama_context_default_params();
        cp.n_ctx=1536;
        cp.n_batch=128;
        cp.n_ubatch=128;
        cp.n_threads=cp.n_threads_batch=threads;
        cp.abort_callback=stop;
        cp.abort_callback_data=&job;
        std::unique_ptr<llama_context,decltype(&llama_free)> ctx(llama_init_from_model(model.get(),cp),llama_free);
        if(!ctx||stop(&job))return nullptr;
        auto chain=llama_sampler_chain_init(llama_sampler_chain_default_params());
        if(!chain)return nullptr;
        std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(chain,llama_sampler_free);
        auto grammar=llama_sampler_init_grammar(vocab,schema,"root");
        if(!grammar)return nullptr;
        llama_sampler_chain_add(chain,grammar);
        llama_sampler_chain_add(chain,llama_sampler_init_greedy());
        for(int i=0;i<n;i+=128){
            if(stop(&job)||llama_decode(ctx.get(),llama_batch_get_one(ids.data()+i,std::min(128,n-i)))!=0)return nullptr;
        }
        std::string output;
        for(int i=0;i<190 && !stop(&job);++i){
            auto id=llama_sampler_sample(chain,ctx.get(),-1);
            if(id<0 || llama_vocab_is_eog(vocab,id))break;
            char buf[512];
            int len=llama_token_to_piece(vocab,id,buf,sizeof(buf),0,false);
            if(len<0)return nullptr;
            output.append(buf,len);
            if(output.size()>2 && output.compare(output.size()-2,2,"\"}")==0)break;
            if(stop(&job)||llama_decode(ctx.get(),llama_batch_get_one(&id,1))!=0)return nullptr;
        }
        return stop(&job)||output.empty()?nullptr:utf8(env,output);
    } catch(...) {return nullptr;}
}
