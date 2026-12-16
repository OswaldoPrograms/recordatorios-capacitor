// Separate CMake trees: Whisper and llama.cpp each pin their own GGML.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const revision='3d1998634e62b3a9920ea549c920bfc356ac599e'; // ggml-org/llama.cpp b9500
const root=resolve('android/.luna-language'),src=join(root,'llama.cpp');
const android=process.env.ANDROID_SDK_ROOT||process.env.ANDROID_HOME;
if(!android)throw Error('Define ANDROID_HOME o ANDROID_SDK_ROOT para compilar la IA local.');
const exe=process.platform==='win32'?'.exe':'';
const bin=join(android,'cmake','3.22.1','bin');
const cmake=join(bin,'cmake'+exe),ninja=join(bin,'ninja'+exe);
const toolchain=join(android,'ndk','28.2.13676358','build','cmake','android.toolchain.cmake');
if(![toolchain,ninja,cmake].every(p=>existsSync(p)))throw Error('Instala NDK 28.2.13676358 y CMake 3.22.1 en Android SDK.');
await mkdir(src,{recursive:true});
const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8'}).trim();
if(!existsSync(join(src,'.git')))git('init','-q');
if(!existsSync(join(src,'include/llama.h'))||git('rev-parse','HEAD')!==revision){
  git('fetch','--depth','1','https://github.com/ggml-org/llama.cpp.git',revision);
  git('checkout','--detach',revision);
}
const run=(...args)=>execFileSync(cmake,args,{stdio:'inherit'});
for(const abi of ['arm64-v8a','x86_64']){
  const build=join(root,abi),out=resolve('android/app/src/main/jniLibs',abi);
  await mkdir(out,{recursive:true});
  run('-S',resolve('native/android/language'),'-B',build,'-G','Ninja',
    '-DCMAKE_MAKE_PROGRAM='+ninja,'-DCMAKE_TOOLCHAIN_FILE='+toolchain,
    '-DANDROID_ABI='+abi,'-DANDROID_PLATFORM=android-23','-DANDROID_STL=c++_static',
    '-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON','-DCMAKE_BUILD_TYPE=Release','-DLLAMA_DIR='+src.replaceAll('\\','/'));
  run('--build',build,'--target','luna_language','--parallel','4');
  await copyFile(join(build,'libluna_language.so'),join(out,'libluna_language.so'));
}
await copyFile(join(src,'LICENSE'),'android/app/src/main/assets/luna-voice/LLAMA-CPP-LICENSE.txt');
