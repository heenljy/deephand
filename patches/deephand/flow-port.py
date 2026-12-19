import sys,json,pathlib,re
from pathlib import Path
root=Path(sys.argv[1])
android=Path('app/src/com/dsh/android')
def change(s,a,b):
 if a not in s: raise RuntimeError(a)
 return s.replace(a,b)
for file in [*android.glob('*.java'),Path('app/AndroidManifest.xml'),Path('build-app.sh')]:
 s=file.read_text().replace('com.dsh.android','com.deephand.app').replace('/sdcard/DSH','/sdcard/deephand').replace('/storage/emulated/0/DSH','/storage/emulated/0/deephand')
 if file.name=='NodeServer.java':
  s=s.replace('PORT_START = 3220','PORT_START = 3320')
  s=change(s,'public static String currentUrl() {','static volatile File workRoot;\n    public static String currentUrl() {')
  s=change(s,'File workspace = home;', '''File workspace = new File(home, "Work");
        if (!workspace.isDirectory() && !workspace.mkdirs()) throw new IOException("cannot create work directory");''')
  s=change(s,'File cwd = canonical(workspace);','File cwd = canonical(workspace);\n        workRoot = cwd;')
 if file.name=='SelfUpdater.java':
  s=change(s,'        d.show();','''        d.show();
        // Keep the platform's install confirmation separate from in-app dialogs.
        android.view.Window w = d.getWindow();
        if (w != null) {
            android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
            android.content.res.TypedArray colors=d.getContext().obtainStyledAttributes(new int[]{android.R.attr.textColorPrimary});
            int ink=colors.getColor(0,android.graphics.Color.WHITE);
            colors.recycle();
            boolean dark=android.graphics.Color.red(ink)>140;
            bg.setColor(dark?0xff242424:0xffffffff);
            float dp=activity.getResources().getDisplayMetrics().density;
            bg.setCornerRadius(22 * dp);
            int edge=Math.round(18*dp);
            w.setBackgroundDrawable(new android.graphics.drawable.InsetDrawable(bg,edge));
            for (int id : new int[]{-1,-2,-3}) {
                android.widget.Button b=d.getButton(id);
                if (b!=null) b.setTextColor(dark?0xfffafafa:0xff151515);
            }
        }''')
 if file.name=='SessionFilesBridge.java':
  s=change(s,'return homeDir.getAbsolutePath();','File root = NodeServer.workRoot;\n        return (root == null ? new File(homeDir, "Work") : root).getAbsolutePath();')
  s=change(s,'if (!inside(home, dir) || !dir.isDirectory() || hidden(home, dir)) return null;', '''if (!dir.isDirectory()) return null;
            if (inside(home, dir)) return hidden(home,dir) ? null : dir;
            File shared = new File("/sdcard/deephand").getCanonicalFile();
            if ((!inside(shared, dir) || hidden(shared,dir)) && !chosenWorkspace(dir)) return null;''')
  s=change(s,'hidden(home, file)', 'hidden(dir, file)')
 if file.name=='MainActivity.java':
  s=change(s,'boolean darkIcons = night != android.content.res.Configuration.UI_MODE_NIGHT_YES;', 'boolean darkIcons = SplashView.light(this);')
  s=change(s,'splashView.setVisibility(View.GONE);','splashView.setVisibility(View.GONE);\n                    syncStatusBarFromPage();')
  anchor='public boolean shouldOverrideUrlLoading(WebView view, String url) {'
  s=change(s,anchor,'''public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view,android.webkit.WebResourceRequest request) {
                android.net.Uri uri = request.getUrl();
                if ("127.0.0.1".equals(uri.getHost()) && "/__deephand/whale.webp".equals(uri.getPath())) {
                    return new android.webkit.WebResourceResponse("image/webp",null,getResources().openRawResource(R.drawable.whale_splash));
                }
                return super.shouldInterceptRequest(view,request);
            }
            @Override
            '''+anchor)
  s=change(s,'if ("deephand://app-updates".equals(url)) {','if ("deephand://console".equals(url) || "deephand://app-updates".equals(url)) {')
  s=change(s,'                        checkForUpdate();','''                        if ("deephand://console".equals(url)) {
                            consolePinned = true;
                            showLog();
                        } else checkForUpdate();''')
 file.write_text(s)
lib=Path('app/asset-stage/runtime/dsh/node_modules')
assert json.loads((lib/'@deepseek-ai/dsh/package.json').read_text())['version']=='0.3.0-rc.3'
for p in ['sharp/jpeg.js','@vscode/ripgrep-android-arm64/bin/rg','node-addon-require-builtin/lib/index.js']:
 assert (lib/p).is_file(),p
mobile=Path('dsh-web-mobile/lib/client.js')
s=(root/'kernel/node_modules'/mobile).read_text().replace('frame.firstElementChild','frame.querySelector(".pI_x6G_sidebarCol")').replace('[data-mobile-nav="frame"] > :first-child','[data-mobile-nav="frame"] > .pI_x6G_sidebarCol')
(lib/mobile).write_text(s)
preset=Path('@deepseek-ai/dsh-client-ui-agent-preset/lib/client.js')
s=(root/'kernel/node_modules'/preset).read_text()
anchor='const ready=state.options.length>0&&state.current!=='
assert 'select(id)},[select]);'+anchor in s
s=s.replace(anchor,'''(0,react.useEffect)(()=>{
 if(classes.trigger!=="cubgiG_seat")return;
 const pick=e=>{if(!state.busy&&options.some(x=>x.id===e.detail)&&state.current!==e.detail)selectPreset(e.detail)};
 window.addEventListener("deephand-select-mode",pick);
 return ()=>window.removeEventListener("deephand-select-mode",pick);
},[options,state.current,state.busy,selectPreset,classes.trigger]);'''+anchor,1)
s=s.replace('setOpen(false);select(id)},[select]);','setOpen(false);if(classes.trigger!=="cubgiG_seat"||!globalThis.__dshSwitchBlank?.(id))select(id)},[select,classes.trigger]);',1)
(lib/preset).write_text(s)

for name in ['dshdev','dshdev.js','dsh-open']:
 f=Path('app/asset-stage/runtime/usr/bin')/name
 f.write_text(f.read_text().replace('com.dsh.android','com.deephand.app'))

# Preserve the full activity/usage details while keeping the dock labels short.
client=Path('@deepseek-ai/dsh-client-ui-chat/lib/client.js')
s=(root/'kernel/node_modules'/client).read_text()
s=change(s,'...reading(counts,speed)','...reading(counts,null)')
s=change(s,'{count:formatTokens(total,t)}),cacheHitText)','{count:formatTokens(total,t)}),null)')
(lib/client).write_text(s)
client=Path('@deepseek-ai/dsh-client-ui-conversation/lib/client.js')
s=(root/'kernel/node_modules'/client).read_text()
anchor='const intakeFiles=(0,react.useCallback)((files,directories)=>{'
s=change(s,anchor,'''async function normalizeMobileImage(file){
 if(!file.slice || file.size<4 || isImageMediaType(file.type))return file;
 try{
 const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const ascii=String.fromCharCode(...b);
 const type=b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':
 b[0]===137&&ascii.slice(1,4)==='PNG'?'image/png':
 /^(GIF87a|GIF89a)/.test(ascii)?'image/gif':
 ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP'?'image/webp':null;
 if(type)return new File([file],file.name,{type,lastModified:file.lastModified});
 }catch(e){}
 return file
}
const intakeFiles=(0,react.useCallback)(async(files,directories)=>{''')
s=change(s,'addFiles===void 0||files.length===0)return;const rejected=', '''addFiles===void 0||files.length===0)return;
files=await Promise.all(files.map(f=>directories?.has(f)?f:normalizeMobileImage(f)));
const rejected=''')
s=change(s,'case`INVALID_IMAGE`:case`IMAGE_TYPE_MISMATCH`:', 'case`INVALID_IMAGE`:return document.documentElement.lang.startsWith("zh")?"图片解码失败，请尝试重新保存图片":"Cannot decode image. Try saving it again.";case`IMAGE_TYPE_MISMATCH`:')
(lib/client).write_text(s)

# Android has an Open intent but no desktop file-manager reveal action.
client=Path('@deepseek-ai/dsh-client-ui-open-in-app/lib/client.js')
s=(root/'kernel/node_modules'/client).read_text()
s=change(s,'applications.length+(kind===`file`?1:0)>1','applications.length>1')
s=change(s,'const revealDefault=kind===`file`&&preferred===void 0&&props.loading!==true;', 'const revealDefault=false;')
s=change(s,'const primaryLabel=preferred===void 0?t(`path.reveal`)','const primaryLabel=preferred===void 0?t(`path.open`)')
s=change(s,'footer:kind===`file`?[{id:`reveal`','footer:false?[{id:`reveal`')
s=change(s,'打开失败，请重试','无法打开文件，请确认文件存在且手机已安装对应应用')
(lib/client).write_text(s)
# Keep step numbers monotonic within the same turn, even after a resume.
agent=Path('@deepseek-ai/dsh-agent/lib/index.js')
s=(root/'kernel/node_modules'/agent).read_text()
s=change(s,'key: "turnBoundary",\n\tstateVersion: 2,','key: "turnBoundary",\n\tstateVersion: 3,')
i=s.index('const turnBoundaryProjectionDefinition = ')
j=s.index('\n};',i)
before,after=s[:i],s[j:]
s=s[i:j]
s=change(s,'lastTurn: z.number().int().nonnegative()', 'lastStep: z.number().int().nonnegative(),lastTurn: z.number().int().nonnegative()')
s=change(s,'lastTurn: 0','lastStep: 0,lastTurn: 0')
s=change(s,'lastTurn: event.data.turn','lastStep: 0,lastTurn: event.data.turn')
s=change(s,'lastStepStartSeq: event.seq,','lastStep: Math.max(state.lastStep,event.data.step),lastStepStartSeq: event.seq,')
(lib/agent).write_text(before+s+after)
loop=Path('@deepseek-ai/dsh-agent-loop/lib/index.js')
s=(root/'kernel/node_modules'/loop).read_text()
s=change(s,'this.loopCtx.sessionProjections.stateOf(this.session, "turnBoundary")','this.loopCtx.agents.turnBoundaryOf(this.session)')
(lib/loop).write_text(s)

