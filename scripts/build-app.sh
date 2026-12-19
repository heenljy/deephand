#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
cd "$repo"
. ./VERSION
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}
export BUILD_TOOLS=${BUILD_TOOLS:-$sdk/build-tools/29.0.3}
export ANDROID_JAR=${ANDROID_JAR:-$sdk/platforms/android-30/android.jar}
export D8_BIN=${D8_BIN:-$sdk/build-tools/35.0.0/d8}
export OUT="$repo/out/deephand-$APP_VERSION.apk"
test -f "$ANDROID_JAR" && test -x "$D8_BIN" && test -x "$BUILD_TOOLS/aapt2" || { echo "Check Android SDK paths (README §8)" >&2; exit 1; }
(cd deps && sha256sum -c SHA256SUMS)
base=$(mktemp -d /tmp/deephand.XXXXXXXX)
trap 'rm -rf "$base"' EXIT
export KS_ALIAS=${KS_ALIAS:-dshandroid}
if [[ -z ${KEYSTORE:-} ]]; then
 export KEYSTORE="$base/test.jks"
 export KS_PASS=$(python3 -c 'import secrets;print(secrets.token_hex(24))')
else
 test -f "$KEYSTORE" || exit 1
 export KEYSTORE=$(realpath "$KEYSTORE")
 export KS_PASS="${KS_PASS:?provide the signing password via environment}"
fi
ui=$repo/patches/deephand
cp -r app VERSION "$base/"
cp scripts/package-apk.sh "$base/build-app.sh"
cd "$base"
mkdir -p kernel backup app/assets/plugins
cp "$repo"/kernel/package*.json kernel/
(cd kernel && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
module=$base/kernel/node_modules
patch --batch -d "$module" -p1 < "$ui/android.patch"
rm -rf "$module/sharp"
cp -r "$ui/overlay/." "$module/"
rt=app/asset-stage/runtime
mkdir -p "$rt"/{tmp,home,dsh} app/jni
cp -r "$repo/deps/android" app/libs
cp "$repo/deps/THIRD-PARTY-NOTICES.md" "$rt/"
for dir in usr ocr; do tar xzf "$repo/deps/$dir.tar.gz" -C "$rt"; done
tar xzf "$repo/deps/jni.tar.gz" -C app/jni
install -m755 "$repo"/deps/bin/dsh* "$rt/usr/bin/"
install -m755 "$repo/deps/bin/tessrun" "$rt/ocr/bin/"
python3 - <<'PY'
import pathlib,shutil,os
origin=pathlib.Path('kernel/node_modules')
omit={'node-addon-require-builtin-linux-x64-musl','sharp-libvips-linuxmusl-x64','sharp-linuxmusl-x64','dsh-deephand-preview','dsh-speech-sherpa','.bin','libreoffice-kit-linux-x64-glibc','sherpa-onnx-linux-x64','ripgrep-linux-x64','sharp-linux-x64','sharp-libvips-linux-x64'}
def ignore(directory,files):
 return [f for f in files if f in omit or f.endswith(('.d.ts','.map')) or os.path.islink(os.path.join(directory,f))]
shutil.copytree(origin,'app/asset-stage/runtime/dsh/node_modules',ignore=ignore)
# npm ci may record optional host binaries that were excluded above.
import json
from pathlib import Path
lock = Path('app/asset-stage/runtime/dsh/node_modules/.package-lock.json')
data = json.loads(lock.read_text())
for name in ('@img/sharp-libvips-linuxmusl-x64', '@img/sharp-linuxmusl-x64',
             'node-addon-require-builtin-linux-x64-musl'):
    data['packages'].pop('node_modules/' + name, None)
lock.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
PY
rgdir="$rt/dsh/node_modules/@vscode/ripgrep-android-arm64/bin"
mkdir -p "$rgdir"
ln -s ../../../../../usr/bin/rg "$rgdir/rg"
for name in dsh-deephand-preview dsh-speech-sherpa; do
 mkdir -p "plugins/$name"
 cp -r "$repo/plugins/$name" "plugins/$name/package"
 version=$(node -p "require('./plugins/$name/package/package.json').version")
 tar -czf "app/assets/plugins/$name-$version.tgz" -C "plugins/$name" package
done
python3 "$ui/flow-port.py" "$base"
python3 "$ui/mobile-components.py" "$base"
python3 "$ui/strip-telemetry.py" "$base"

lib=app/asset-stage/runtime/dsh/node_modules/@deepseek-ai
for pkg in dsh-agent dsh-agent-loop dsh-client-ui-open-in-app;do
 file=index
 if [ "$pkg" = dsh-client-ui-open-in-app ];then file=client;fi
 node --check "$lib/$pkg/lib/$file.js"
done
node - "$lib/dsh-agent/lib/index.js" <<'JS'
const data=require('node:fs').readFileSync(process.argv[2],'utf8'),assert=require('node:assert/strict')
const i=data.indexOf('const turnBoundaryProjectionDefinition = ')
const def=data.slice(i,data.indexOf('\n};',i))
const obj=Function('return {'+def.slice(def.indexOf('init:'))+'}')()
let state=obj.init()
for(const [type,seq,turn,step,want] of [['turn/start',1,1,0,0],['step/start',2,1,1,1],['step/start',3,1,2,2],['step/start',4,1,1,2],['turn/end',5,1,0,2],['turn/start',6,2,0,0]]){
 state=obj.apply(state,{type,seq,data:{turn,step}})
 assert.equal(state.lastStep,want)
}
console.log('PASS turn boundaries')
JS
node --check app/assets/ui-default.js
if grep -qE '40963|USB 测试源|本机升级验证' app/src/com/dsh/android/SelfUpdater.java;then echo "unexpected update transport";exit 1;fi
grep -q 'ReleasePolicy.trusted(url)' app/src/com/dsh/android/SelfUpdater.java
node --check app/asset-stage/runtime/dsh/node_modules/@deepseek-ai/dsh-client-ui-agent-preset/lib/client.js
node --check app/asset-stage/runtime/dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js
node --check app/asset-stage/runtime/dsh/node_modules/@deepseek-ai/dsh-client-ui-chat/lib/client.js
node --check plugins/dsh-deephand-preview/package/lib/client.js

bash build-app.sh
"$BUILD_TOOLS/aapt" dump badging "$OUT" | sed -n '1p' | grep -F "package: name='com.deephand.app' versionCode='$APP_VERSION_CODE' versionName='$APP_VERSION+dsh.$DSH_VERSION'"
sha256sum "$OUT"
