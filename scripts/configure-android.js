import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
const javaPath = 'android/app/src/main/java/com/oswaldo/recordatorios';
const mainActivityPath = `${javaPath}/MainActivity.java`;
const whisperCommit = '2eeeba56e9edd762b4b38467bab96c2517163158'; // whisper.cpp v1.8.3
const cppPath = 'android/app/src/main/cpp';
const whisperPath = `${cppPath}/whisper.cpp`;
const voiceAssets = 'android/app/src/main/assets/luna-voice';
const permissions = [
  '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.USE_EXACT_ALARM" />',
  '<uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />',
  '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
  '<uses-permission android:name="android.permission.VIBRATE" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
  '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />'
];
const components = `
        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths" />
        </provider>
        <!-- Alarma nativa para tareas de prioridad alta -->
        <activity android:name=".AlarmActivity" android:exported="false" android:showWhenLocked="true" android:turnScreenOn="true" android:excludeFromRecents="true" android:theme="@style/AppTheme.NoActionBar" />
        <service android:name=".AlarmService" android:exported="false" android:foregroundServiceType="mediaPlayback" />
        <receiver android:name=".AlarmReceiver" android:exported="false" />
        <receiver android:name=".AlarmActionReceiver" android:exported="false" />
        <receiver android:name=".BootReceiver" android:enabled="true" android:exported="true">
            <intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /></intent-filter>
        </receiver>
`;

try {
  let manifest = await readFile(manifestPath, 'utf8');
  for (const permission of permissions) {
    const name = permission.match(/android\.permission\.[A-Z_]+/)?.[0];
    if (name && !manifest.includes(name)) manifest = manifest.replace(/<manifest([^>]*)>/, `<manifest$1>\n    ${permission}`);
  }
  if (!manifest.includes('.AlarmService')) manifest = manifest.replace('</application>', `${components}\n    </application>`);
  if (!manifest.includes('.fileprovider')) manifest = manifest.replace('</application>', `        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true"><meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths" /></provider>\n    </application>`);
  manifest = manifest.replace(/(<application\b[^>]*>)/, (_, opening) => opening
    .replace(/\bandroid:icon="[^"]*"/, 'android:icon="@mipmap/luna_launcher"')
    .replace(/\bandroid:roundIcon="[^"]*"/, 'android:roundIcon="@mipmap/luna_launcher"'));
  if (!manifest.includes('android.intent.action.SEND"')) {
    const share = `<intent-filter>
            <action android:name="android.intent.action.SEND" />
            <category android:name="android.intent.category.DEFAULT" />
            <data android:mimeType="text/plain" />
        </intent-filter>`;
    manifest = manifest.replace(/(<activity\b[^>]*android:name="[^"]*MainActivity"[^>]*>)/, '$1\n        '+share);
    if(!manifest.includes(share)) throw Error('No se encontró MainActivity');
  }
  await writeFile(manifestPath, manifest);

  await mkdir(javaPath, { recursive: true });
  for (const file of ['AlarmPlugin.java','AlarmScheduler.java','AlarmReceiver.java','AlarmActionReceiver.java','AlarmService.java','AlarmActivity.java','BootReceiver.java','BackupStoragePlugin.java','SecureVaultPlugin.java','MicrophonePermissionPlugin.java','LocalVoicePlugin.java','LocalLanguagePlugin.java','LunaConnectPlugin.java'])
    await cp(`native/android/${file}`, `${javaPath}/${file}`);
  await mkdir('android/app/src/main/res/xml', { recursive: true });
  await cp('native/android/file_paths.xml', 'android/app/src/main/res/xml/file_paths.xml');
  await cp('native/android/res', 'android/app/src/main/res', { recursive: true });

  let activity = await readFile(mainActivityPath, 'utf8');
  if (!activity.includes('registerPlugin(AlarmPlugin.class)')) {
    activity = activity.replace('import com.getcapacitor.BridgeActivity;', 'import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;');
    activity = activity.replace(/public class MainActivity extends BridgeActivity\s*\{[^}]*\}/s,
      'public class MainActivity extends BridgeActivity {\n    @Override public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(AlarmPlugin.class);\n        registerPlugin(BackupStoragePlugin.class);\n        registerPlugin(SecureVaultPlugin.class);\n        registerPlugin(MicrophonePermissionPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n}');
    await writeFile(mainActivityPath, activity);
  } else if (!activity.includes('registerPlugin(BackupStoragePlugin.class)')) {
    activity = activity.replace('registerPlugin(AlarmPlugin.class);', 'registerPlugin(AlarmPlugin.class);\n        registerPlugin(BackupStoragePlugin.class);');
    await writeFile(mainActivityPath, activity);
  }
  if (!activity.includes('registerPlugin(SecureVaultPlugin.class)')) {
    activity = activity.replace('registerPlugin(BackupStoragePlugin.class);', 'registerPlugin(BackupStoragePlugin.class);\n        registerPlugin(SecureVaultPlugin.class);');
    await writeFile(mainActivityPath, activity);
  }
  if (!activity.includes('registerPlugin(MicrophonePermissionPlugin.class)')) {
    activity = activity.replace('registerPlugin(SecureVaultPlugin.class);', 'registerPlugin(SecureVaultPlugin.class);\n        registerPlugin(MicrophonePermissionPlugin.class);');
    await writeFile(mainActivityPath, activity);
  }
  if (!activity.includes('registerPlugin(LocalVoicePlugin.class)')) {
    activity = activity.replace('registerPlugin(MicrophonePermissionPlugin.class);', 'registerPlugin(MicrophonePermissionPlugin.class);\n        registerPlugin(LocalVoicePlugin.class);');
    await writeFile(mainActivityPath, activity);
  }
  if(!activity.includes('registerPlugin(LunaConnectPlugin.class)')){
    activity=activity.replace('registerPlugin(LocalVoicePlugin.class);','registerPlugin(LocalVoicePlugin.class);\n        registerPlugin(LunaConnectPlugin.class);');
    await writeFile(mainActivityPath,activity);
  }
  if (!activity.includes('registerPlugin(LocalLanguagePlugin.class)')) {
    activity=activity.replace('registerPlugin(LocalVoicePlugin.class);','registerPlugin(LocalVoicePlugin.class);\n        registerPlugin(LocalLanguagePlugin.class);');
    await writeFile(mainActivityPath,activity);
  }
  const gradlePath = 'android/app/build.gradle';
  let gradle = await readFile(gradlePath, 'utf8');
  if (!gradle.includes('androidx.biometric:biometric')) {
    gradle = gradle.replace('dependencies {', "dependencies {\n    implementation 'androidx.biometric:biometric:1.1.0'");
  }
  if(!gradle.includes('androidx.webkit:webkit:')){
    gradle=gradle.replace('dependencies {',"dependencies {\n    implementation 'androidx.webkit:webkit:1.12.1'");
  }
  if (!gradle.includes('luna_voice_native')) {
    gradle = gradle.replace('android {', `android {
    // luna_voice_native
    ndkVersion "28.2.13676358"
    externalNativeBuild { cmake { path file("src/main/cpp/CMakeLists.txt"); version "3.22.1" } }
    defaultConfig {
        // Only build this engine for 64-bit. Other app libraries can still serve older devices.
        externalNativeBuild { cmake { abiFilters "arm64-v8a", "x86_64" } }
    }`);
  }
  await writeFile(gradlePath, gradle);
  await mkdir(cppPath, { recursive: true });
  await mkdir(voiceAssets, { recursive: true });
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  let current;
  try { await readFile(`${whisperPath}/.git/HEAD`); current = git('-C', whisperPath, 'rev-parse', 'HEAD'); }
  catch { /* not installed */ }
  if (current !== whisperCommit) {
    await mkdir(whisperPath, { recursive: true });
    git('-C', whisperPath, 'init', '-q');
    git('-C', whisperPath, 'fetch', '--depth', '1', 'https://github.com/ggml-org/whisper.cpp.git', whisperCommit);
    git('-C', whisperPath, 'checkout', '--detach', whisperCommit);
  }
  for (const file of ['CMakeLists.txt', 'luna_voice.cpp']) await cp(`native/android/cpp/${file}`, `${cppPath}/${file}`);
  await cp(`${whisperPath}/LICENSE`, `${voiceAssets}/WHISPER-CPP-LICENSE.txt`);
  for (const file of ['OPENAI-WHISPER-LICENSE.txt', 'benchmark-es.pcm']) await cp(`native/android/cpp/${file}`, `${voiceAssets}/${file}`);
  await import('./build-language.mjs');
  console.log('IA local, alarmas, icono y transcriptor local de Luna configurados en Android.');
} catch (error) {
  console.error('No se pudo configurar Android:', error.message);
  console.error('Primero genera Android con: npm run cap:add:android');
  process.exitCode = 1;
}
