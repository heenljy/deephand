"""Android phone components for the pinned rc.3 client. Run after flow-port.py.
Apply edits to the compiled React modules supplied by the npm distribution.
Fail on a changed upstream anchor instead of silently shipping a partial patch.
"""
from pathlib import Path
import sys, subprocess
src=Path(__file__).parent
root=Path(sys.argv[1])
lib=root/'app/asset-stage/runtime/dsh/node_modules'
def module(name):
    return Path('dsh-web-mobile' if name=='mobile' else '@deepseek-ai/dsh-client-ui-'+name)/'lib/client.js'
def read(name,ported=False):
    base=lib if ported else root/'kernel/node_modules'
    return (base/module(name)).read_text()
def write(name,s):
    target=lib/module(name)
    target.write_text(s)
    subprocess.run(['node','--check',str(target)],check=True)
def edit(s,old,new,n=1):
    if s.count(old)!=n: raise ValueError((old[:105],s.count(old),n))
    return s.replace(old,new)
def insert(s,before,code):
    return edit(s,before,code+'\n'+before)
def include(name):
    return (src/'components'/name).read_text()
def css(s,selector,filename):
    sheet=include(filename)
    assert '`' not in sheet and '$'+'{' not in sheet
    return insert(s,selector,sheet)

# Keep independent profile and wallet results. A forbidden profile is not a revoked grant.
account=Path('@deepseek-ai/dsh-deepseek-account/lib/index.js')
a=(root/'kernel/node_modules'/account).read_text()
a=insert(a,'if (response.status === 401 && new Headers(init.headers).has("x-dsh-auth-token")) {','''if (path === "/auth-api/v0/users/current" && response.status === 403) {
        await response.body?.cancel();
        throw new PlatformAuthError("profile-forbidden");
    }''')
a=edit(a,'if (error instanceof AccountUnauthorizedError) throw error;\n\t\treturn { status: "failed" };','''if (error instanceof AccountUnauthorizedError) throw error;
        if (field==="profile" && error?.code==="profile-forbidden") return {status:"failed",reason:"forbidden"};
        return { status: "failed" };''')
(lib/account).write_text(a)
subprocess.run(['node','--check',str(lib/account)],check=True)
# AccountMenu owns both authentication and provider onboarding.
# Preserve the host data-icon, className, dimensions and button state. Only the
# line artwork changes. Selected reactions, progress, spinners and brand marks stay native.
import json
glyph=include('MobileGlyph.js')
paths=json.loads(glyph.split('const mobilePaths=')[1].split(';')[0])
icons={
 "branch-outline":"branch",
 "like-fill":"like",
 "dislike-fill":"like",
 "layers-outline": "layers",
 "new-chat-outline": "newChat",
 "search-outline": "search",
 "eye-outline": "lens",
 "panel-left-outline": "menu",
 "ellipsis-outline": "dots",
 "plus-outline": "plus",
 "check-outline": "check",
 "chevron-down-outline": "down",
 "chevron-left-outline": "back",
 "chevron-right-outline": "next",
 "chevron-up-outline": "chevUp",
 "close-outline": "close",
 "copy-outline": "copy",
 "refresh-outline": "refresh",
 "like-outline": "like",
 "dislike-outline": "like",
 "share-outline": "share",
 "edit-outline": "edit",
 "agent-preset-outline": "agent",
 "link-outline": "link",
 "right-up-outline": "external",
 "user-outline": "user",
 "paperclip-outline": "clip",
 "download-outline": "download",
 "play-outline": "play",
 "speaker-outline": "sound",
 "code-outline": "code",
 "project-add-outline": "folderPlus",
 "folder-open-outline": "folderOpen",
 "folder-open": "folderOpen",
 "folder-close": "folder",
 "light-outline": "sun",
 "data-outline": "db",
 "database-outline": "db",
 "clock-outline": "schedules",
 "gauge-outline": "gauge",
 "send-outline": "send",
 "info-outline": "info",
 "sliders-two-outline": "sliders",
 "microphone-outline": "mic",
 "remote-connection-outline": "link",
 "cordis-plugin-outline": "plugins",
 "archive-outline": "archive",
 "trash-outline": "trash",
 "pin-outline": "pin"
}
s=read('primitives')
for name in icons:
    assert 'productIcon(`'+name+'`' in s,name
p={name:[key,paths[key]] for name,key in icons.items()}
s=insert(s,'function productIcon(glyph,weight){','const phoneArt='+json.dumps(p,separators=(',',':'))+';')
s=edit(s,'const id=iconSymbolId(glyph,weight);return({size=defaultSize,className})=>','''const id=iconSymbolId(glyph,weight);
const art=phoneArt[glyph];
if(art)return({size=defaultSize,className})=>react_jsx_runtime.jsx("svg",{
    width:size,height:size,className,"data-icon":id,"data-dh-glyph":art[0],"aria-hidden":true,
    viewBox:"0 0 24 24",fill:glyph.endsWith("-fill")?"currentColor":"none",stroke:"currentColor",strokeWidth:art[0]==="dots"?3.2:1.65,
    strokeLinecap:"round",strokeLinejoin:"round",children:react_jsx_runtime.jsx("path",{
      d:art[1],transform:glyph.startsWith("dislike-")?"rotate(180 12 12)":undefined})});
return({size=defaultSize,className})=>''')
write('primitives',s)

s=read('settings-account')
s=insert(s,'const closeSignOut=(0,react.useCallback)',"""
(0,react.useEffect)(()=>{
    function state(event){event.detail.signedIn=signedIn}
    window.addEventListener('deephand-auth-state',state);
    window.dispatchEvent(new Event('deephand-auth-change'));
    function connect(event){
        if (event.detail?.refresh) {event.detail.pending=refreshAccount();return}
        if (event.detail==='require' && signedIn) return;
        event.preventDefault();
        setOpen(false);
        if(event.detail==='api') signInWithApiKey();
        else if(signedIn) openSettings('account');
        else showLogin(true);
    }
    window.addEventListener('deephand-account',connect);
    return ()=>{window.removeEventListener('deephand-auth-state',state);window.removeEventListener('deephand-account',connect)};
},[signedIn,showLogin,signInWithApiKey,openSettings,refreshAccount]);
""")
# Keep real profile, wallet and pending auth states. Omit redundant notices and manual refresh.
s=edit(s,'signedIn?profile?.contact??t(details?.profile===void 0?`loading`:`profileUnavailable`)', 'signedIn?profile?.contact??(details?.profile===void 0?t(`loading`):"")')
s=edit(s,'className:AccountSection_module_css_default.section,','className:AccountSection_module_css_default.section,"data-dh-account":true,')
s=edit(s,'className:AccountSection_module_css_default.balanceCard,','className:AccountSection_module_css_default.balanceCard,"data-dh-wallet":true,')
s=edit(s,'children:[t(`accountInfo`),','"aria-label":t(`accountInfo`),children:["账号信息",')
s=edit(s,'(0,react_jsx_runtime.jsx)(`span`,{className:AccountSection_module_css_default.secondary,children:t(`more`)}),','')
s=edit(s,'className:AccountSection_module_css_default.amount,children:wallets.map','className:AccountSection_module_css_default.amount,"data-dh-amount":true,children:wallets.map')
write('settings-account',s)

# Keep the upstream preference store, including the "system" choice.
s=read('theme')
# Put the appearance picker before language in both visual and keyboard order.
s=edit(s,'id:`appearance`,order:10,','id:`appearance`,order:-100,')
i=s.index('function AppearanceRow({')
j=s.index('function isNullable(',i)
s=s[:i]+include('MobileAppearance.js')+s[j:]
i=s.index('function FontSizeRow({')
j=s.index('var FontSettingsGroup_module_css_default=',i)
s=s[:i]+include('MobileFont.js')+s[j:]
write('theme',s)

# The copy handler still owns the full URL. Do not expose login tokens in DOM previews.
remote=Path('@deepseek-ai/dsh-client-remote-connection/lib/client.js')
s=(root/'kernel/node_modules'/remote).read_text()
s=edit(s,'children:confirmed?credentialUrl??deployment.url:link.pageOrigin','children:mobileOrigin(confirmed?deployment.url:link.pageOrigin)')
s=insert(s,'function AccessAddressCard({','''function mobileOrigin(value) {
  try {
    const u=new URL(value);
    return ["localhost","127.0.0.1","[::1]"].includes(u.hostname)?"仅限本机 · "+u.host:u.origin;
  }catch{return "暂不可用"}
}''')
(lib/remote).write_text(s)
subprocess.run(['node','--check',str(lib/remote)],check=True)

s=read('settings-models')
s=insert(s,'function ModelsGuideLink(props)',include('MobileModelList.js'))
s=edit(s,'className:ModelsSection_module_css_default[`sectionHeader`],children:[','className:ModelsSection_module_css_default[`sectionHeader`],children:[react.createElement(MobileModelList),')
write('settings-models',s)

s=read('agent-preset',True)
s=edit(s,'children:t(`sectionIntro`)', 'children:"点按设为新会话默认模式。点右侧查看预设内容。"')
s=edit(s,'className:AgentPresetSection_module_css_default.cardMain,','className:AgentPresetSection_module_css_default.cardMain,"data-dh-preset":row.id,')
s=edit(s,'children:t(builtIn?`builtInGroup`:`customGroup`)','children:!builtIn&&rows.every(r=>["work","chat"].includes(r.id))?"可用模式":t(builtIn?`builtInGroup`:`customGroup`)')
s=edit(s,'(0,react_jsx_runtime.jsx)(CardDescription,{text:display.description??t(`noDescription`)})','''(0,react_jsx_runtime.jsx)(CardDescription,{text:row.id==="chat"?"聊天、联网搜索和读取文件，不写入文件或执行命令。":row.id==="work"?"读写工作区文件、执行命令，完成多步任务。":display.description??t(`noDescription`)})''')
write('agent-preset',s)

# Android uses one navigable column and the real host directory service.
s=read('directory-picker-browse')
s=insert(s,'function DirectoryBrowser({', include('MobileDirectory.js'))
s=insert(s,'const[parent,setParent]=', '''const [storage,setStorage]=react.useState(mobileStorageRoot);
react.useEffect(()=>{
  if(!open)return;
  const refresh=()=>setStorage(mobileStorageRoot());
  refresh();
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)};
},[open]);''')
s=edit(s,'setShowHidden(false);navigate();return','setShowHidden(false);navigate(storage||undefined);return')
s=edit(s,'[open,navigate,supersede]','[open,navigate,supersede,storage]')
i=s.index('if(displayCrumbs(target,')
j=s.index('},reason=>{if(seq!==requestSeq.current)return;setLoading(false);if(options.announce)',i)
s=s[:i]+'landSingle()'+s[j:]
s=edit(s,'setChild(next);setLoading(false)','setParent(next);setSelected(null);setChild(null);setLoading(false)')
s=edit(s,'const twoPane=selected!==null;', 'const twoPane=false;')
s=edit(s,'const crumbs=crumbSource===null?[]:displayCrumbs(crumbSource,labels.home);','const crumbs=mobileCrumbs(crumbSource,storage,labels.home);')
s=insert(s,'if(!open)return null;const twoPane=', '''react.useLayoutEffect(()=>{
  const column=millerRowRef.current?.querySelector('[role=list]');
  if(column)column.scrollTop=0;
},[crumbTail]);''')
s=insert(s,'(0,react_jsx_runtime.jsx)(`div`,{className:DirectoryBrowser_module_css_default.crumbBar,', '''react_jsx_runtime.jsx(MobileDirectoryRoots,{root:storage,crumbs,navigate,disabled:parentInert}),''')
s=insert(s,'(0,react_jsx_runtime.jsx)(`span`,{className:DirectoryBrowser_module_css_default.crumbTrail,', '''crumbs.length>1&&react_jsx_runtime.jsx("button",{type:"button",className:"dh-dir-up","aria-label":"上一级",disabled:parentInert,onClick:()=>navigate(crumbs.at(-2).path),children:react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronRightOutlineRegular,{size:16})}),''')
s=edit(s,'onOpen(targetPath)},[onOpen,targetPath]', '''if(storage && (targetPath===storage || targetPath.startsWith(storage+"/")))
    window.location.href="deephand://workspace-selected?path="+encodeURIComponent(targetPath);
  onOpen(targetPath)},[onOpen,targetPath,storage]''')
write('directory-picker-browse',s)

s=read('workspace')
# A clean profile has no workspace. Leave the first directory choice to the user.
s=edit(s,'if(target===void 0&&workspaces.items.length===0&&sessions.ids.length===0){const prepared=await this.initializeDefaultWorkspace(navigation);if(navigation.aborted)return;target=prepared?.workspaceId}',
         'if(target===void 0&&workspaces.items.length===0&&sessions.ids.length===0)return;')
s=edit(s,'onClose,side,portal:true,anchorRef:anchorRef??absentAnchor','onClose,side:workOnly?"top":side,portal:true,anchorRef:anchorRef??absentAnchor')
# Only the hero picker excludes the private chat root. Keep sidebar history intact.
s=edit(s,'function WorkspacePickFlow({t,open,','function WorkspacePickFlow({workOnly=false,t,open,')
s=edit(s,'const workspaces=workspaceSnapshot.items;const showSearch=', '''const workspaces=react.useMemo(()=>workOnly?workspaceSnapshot.items.filter(w=>!String(w.path).endsWith('/.dsh-chat')):workspaceSnapshot.items,[workOnly,workspaceSnapshot.items]);const showSearch=''')
s=edit(s,'function surfaceFlow({t,open,','function surfaceFlow({workOnly,t,open,')
s=edit(s,'(WorkspacePickFlow,{t,open,anchorRef,useWorkspaces,createWorkspace,useDirectoryFlow,renderDirectoryFlow,selectedId,onPick,onClose})','(WorkspacePickFlow,{workOnly,t,open,anchorRef,useWorkspaces,createWorkspace,useDirectoryFlow,renderDirectoryFlow,selectedId,onPick,onClose})')
s=edit(s,'return surfaceFlow(props,owner=>renderSlot(`conversation.hero.workspace.directoryFlow`','return surfaceFlow({...props,workOnly:true},owner=>renderSlot(`conversation.hero.workspace.directoryFlow`')
# Explicit folder creation/selection must not inherit the generic chat default.
s=edit(s,'startSession(workspaceId,options){const{agentPreset,...draft}=options??{};', '''startSession(workspaceId,options){
  if(workspaceId==null && (options?.agentPreset??"chat")==="chat"){
    workspaceId=this.workspaces.list.getSnapshot().items.find(w=>w.path.endsWith("/.dsh-chat"))?.workspaceId;
  }
  const selected=workspaceId==null?null:this.workspaces.list.getSnapshot().items.find(w=>w.workspaceId===workspaceId);
  const defaultMode=selected?(selected.path.endsWith("/.dsh-chat")?"chat":"work"):"chat";
  const {agentPreset=defaultMode,...draft}=options??{};''')
# Reuse the host menu's session ID, keyboard navigation and dismissal. The
# archive view still needs its restore action. Folder menus are independent.
s=edit(s,'],resolve}),`ui-workspace: ${id} menu`)', '''],resolve:target=>{
  if(globalThis.__dhConfirmDelete && !archived(target) && !["pin","rename","delete"].includes(id)) return [];
  return resolve(target);
}}),`ui-workspace: ${id} menu`)''')
s=insert(s,'register(`read-state`,250,', '''register("delete",300,["workspace/archiveSession"],target=>{
 const confirm=globalThis.__dhConfirmDelete;
 if(!confirm||archived(target)||!allowed(target,"workspace/archiveSession"))return [];
 return [{id:"delete",label:confirm.label,icon:{key:"workspace.delete"},danger:true,separatorBefore:true,
   run:()=>confirm(target.sessionId,target.displayTitle)}];
});''')
# Never open an empty history item just because it has a recent timestamp.
s=edit(s,'if(session.blank&&session.id!==current)return false;', 'if(session.blank&&(globalThis.__dhDraftOwner?.(session.id)||!globalThis.__dhHasSavedDraft?.(session.id)))return false;')
s=edit(s,'summary.blank&&summary.cwd===workspace.path&&workspace.sessionIds.includes(id)', 'summary.blank&&globalThis.__dhHasSavedDraft?.(id)&&summary.cwd===workspace.path&&workspace.sessionIds.includes(id)')
s=edit(s,'sessionId=await this.restoreBlank(workspace.workspaceId,summary.id);','{if(globalThis.__dhHasSavedDraft?.(summary.id))sessionId=await this.restoreBlank(workspace.workspaceId,summary.id);}')
s=edit(s,'sessionId=await this.connectWorkspace(target);','sessionId=await this.connectWorkspace(target,{agentPreset:workspaces.items.find(w=>w.workspaceId===target)?.path.endsWith("/.dsh-chat")?"chat":"work"});')
write('workspace',s)

s=read('model-selection')
s=edit(s,'className:ModelSelect_module_css_default.trigger,','className:ModelSelect_module_css_default.trigger,"data-dh-model":currentChoice===void 0?"empty":"active","data-dh-provider":currentChoice?.selection.provider??state.current?.provider??"",')
s=edit(s,'children:currentChoice===void 0?modelLabel:renderModelLabel(currentChoice.group.provider,currentChoice.model,`trigger`,true)',"""children:currentChoice===void 0?(waiting?'加载中':'选模型'):modelLabel.replace(/^DeepSeek[- ](?:V[0-9.]+[- ])?/i,'')||modelLabel""")
s=edit(s,'onClick:()=>{if(open)close(true);else show()}',"""onClick:()=>{
    if(open){ close(true); return }
    if(!waiting&&!choices.length&&!currentChoice){
        const allowed=window.dispatchEvent(new CustomEvent('deephand-account',{detail:'require',cancelable:true}));
        if(!allowed)return;
    }
    show();
}""")
s=insert(s,'if(!available)return null;const show=()=>',include('MobileModelStore.js'))
write('model-selection',s)

s=read('chat',True)
i=s.index('function TurnErrorItem(')
j=s.index('function TurnMaxTokensItem(',i)
s=s[:i]+include('TurnErrorItem.js')+s[j:]
# Errors keep their own row. The tool trace can still be expanded independently.
s=edit(s,'reason===`interrupted`||reason===`error`','reason===`interrupted`',2)
s=edit(s,'reason===`error`?t(`message.turnProcess.failed`):duration===','reason===`error`?"处理过程":duration===')
s=edit(s,'if(stats.steps===0)return null;const counts=', 'if(stats.steps===0)return (0,react_jsx_runtime.jsx)(PlainPill,{stat:"activity",icon,...reading("暂无步骤",null)});const counts=')
s=edit(s,'if(mode===`compact`)return speed===null?null:', 'if(mode===`compact`&&speed!==null)return ')
s=edit(s,'billedInputTokens(usage)===0&&usage.outputTokens===0)return null;', '''billedInputTokens(usage)===0&&usage.outputTokens===0)return (0,react_jsx_runtime.jsx)(PlainPill,{stat:"usage",icon:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconDatabaseOutlineRegular,{}),label:"— tok",text:"本次尚无 Token 用量数据"});''')
s=edit(s,'if(mode===`compact`)return cacheHitText===null?null:', 'if(mode===`compact`&&cacheHitText!==null)return ')
s=edit(s,'padding:16px calc(var(--dsh-composer-side-clearance) + 16px);','padding:12px 20px;')
s=edit(s,'reason===`error`?t(`message.turnProcess.failed`):t(`message.turnProcess.worked`)', 'reason===`error`?"处理过程":t(`message.turnProcess.worked`)')
s=edit(s,'已注入上下文','已读取上下文')
s=css(s,'.Sixlwa_userRow{','chat.css')
write('chat',s)

s=read('conversation',True)
s=edit(s,'const sessionWorkspace=sessionId===void 0?void 0:workspaces.items.find(workspace=>workspace.sessionIds.includes(sessionId));','const sessionWorkspace=sessionId===void 0?void 0:workspaces.items.find(workspace=>workspace.sessionIds.includes(sessionId))??workspaces.items.find(w=>w.workspaceId===globalThis.__dhDraftOwner?.(sessionId));')
# A missing session or title during reconnection does not imply a new profile.
s=edit(s,'const inert=sessionId===void 0||hero&&chipTitle===void 0;', '''const emptyProfile=useSessions(s=>s.phase==="ready"&&s.ids.length===0);
const chooseFirst=hero&&sessionId===void 0&&emptyProfile&&pendingWorkspaceId===void 0&&workspaces.phase==="ready"&&workspaces.items.length===0;
const inert=sessionId===void 0;''')
s=edit(s,'...inert?{disabled:true,placeholder:t(`placeholder.workspace`),workspacePickerOpen:pickerOpen,onRequestWorkspace:()=>{setPickerOpen(true)}}:blocked?',
         '...inert?{disabled:true}:blocked?')
s=edit(s,'workspaceNavigation.openWorkspace(workspaceId,adopt)','workspaceNavigation.openWorkspace(workspaceId,adopt,{agentPreset:"work"})')
# Place actions outside the scrolling title's mask. Only the breadcrumb is clipped.
actions='(0,react_jsx_runtime.jsx)(`div`,{className:ConversationRoot_module_css_default.headerActions,children:renderSlot(`conversation.session.header.actions`,{})})'
s=edit(s,','+actions+']})',']}),'+actions)
s=insert(s,'const InputBar=(0,react.memo)',include('MobileComposer.js'))
# Keep the normal editor and its keyboard bindings out of the first-run directory prompt.
s=edit(s,'const inputBar=renderSlot(`conversation.composer.bar`,', '''const inputBar=chooseFirst?react_jsx_runtime.jsx("div",{
 className:"uV2eYG_root uV2eYG_hero dh-first-workspace",children:react_jsx_runtime.jsxs("button",{
 type:"button",className:"uV2eYG_card uV2eYG_cardWorkspaceTrigger","data-composer-card":true,
 "aria-haspopup":"dialog",onClick:()=>setPickerOpen(true),children:[
 react_jsx_runtime.jsx(_deepseek_ai_dsh_client_ui_primitives_client.IconFolderOpenRegular,{size:22}),
 react_jsx_runtime.jsx("span",{children:t("placeholder.workspace")}),
 react_jsx_runtime.jsx("svg",{width:16,height:16,viewBox:"0 0 24 24","aria-hidden":true,children:
 react_jsx_runtime.jsx("path",{d:"M9 6l6 6-6 6",stroke:"currentColor",strokeWidth:1.7,fill:"none",strokeLinecap:"round",strokeLinejoin:"round"})})]})})
 :renderSlot(`conversation.composer.bar`,''')
s=insert(s,'const placeholderText=placeholder??',"""const preset=useProjection('agentPreset');
const dhWork=preset==='work'||(preset==null&&window.__dshUiState?.().mode==='work');""")
s=edit(s,'t(`placeholder.plan`):t(`placeholder.default`));return','t(`placeholder.plan`):dhWork?"描述任务，或输入 / 调用指令":"发消息，或输入 @ 引用内容");return')
s=edit(s,'ref:rowRef,className:InputBar_module_css_default.row,','ref:rowRef,"data-dh-toolbar":true,role:"group","aria-label":"输入工具",className:InputBar_module_css_default.row,')
s=edit(s,'if(context===null)return null;const percent=context.percent;', '''if(context===null)return (0,react_jsx_runtime.jsx)("span",{className:"dh-context-empty","aria-label":"暂无上下文用量",children:"上下文 —"});const percent=context.percent;''')
s=edit(s,'activity?null:(0,react_jsx_runtime.jsx)(ContextMeter,{useProjection,t,Portal})','activity||variant!=="composer"||!sessionId?null:(0,react_jsx_runtime.jsx)(ContextMeter,{useProjection,t,Portal})')
s=edit(s,'const submission=Object.freeze({timestamp,mode,','if(state&&!state.running&&mobilePromptBlocked(state))return;const submission=Object.freeze({timestamp,mode,')
s=edit(s,'if(primaryRetries){retry(retryableFailure);return}', 'if(primaryRetries){if(!mobilePromptBlocked({}))retry(retryableFailure);return}')
s=edit(s,'hero?{placeholder:t(`placeholder.hero`)}:{}','{}')
s=css(s,'.uV2eYG_dock{justify-content:center;','composer.css')
s=insert(s,'const onToggleCommandMenu=()=>{',"""
react.useEffect(()=>{
  if(!commandMenuOpen||!keyboard||!toggleCommandMenu)return;
  const close=()=>toggleCommandMenu(keyboard.caretSpan());
  const outside=e=>{
    if(e.target.closest?.('.uV2eYG_add,._3e4SsG_menu,[data-composer-input]'))return;
    if(e.target.closest?.('[data-dh-toolbar],.dh-modes,[data-mobile-nav],.dh-mode-info,[data-composer-dock]'))close();
  };
  document.addEventListener("pointerdown",outside,true);
  window.addEventListener("deephand-close-commands",close);
  return ()=>{
    document.removeEventListener("pointerdown",outside,true);
    window.removeEventListener("deephand-close-commands",close)
  }
},[commandMenuOpen,keyboard,toggleCommandMenu]);
""")
s=edit(s,'const percent=context.percent;const reading=`${percent}%`;', '''const percent=Math.min(100,100*context.usedTokens/context.contextWindow);const reading=percent>0&&percent<1?"<1%":Math.round(percent)+"%";''')
# Replace only the legacy filled send arrow. Preserve stop, retry and pending states.
arrow=s.index('M8.3125 0.980183C8.66767')
i=s.rindex('(0,react_jsx_runtime.jsx)(`svg`',0,arrow)
j=s.index('fill:`currentColor`})})',arrow)+len('fill:`currentColor`})})')
s=s[:i]+'(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconSendOutlineRegular,{size:20})'+s[j:]
write('conversation',s)

# The main action opens the phone form. Chat creation remains in the menu.
# Shared Android mark, rendered as an inline vector in the drawer.
from xml.etree import ElementTree
import json
mark=ElementTree.parse(root/'app/res/drawable/whale_mark.xml').getroot()[0].attrib['{http://schemas.android.com/apk/res/android}pathData']
s=read('sidebar')
i=s.index('const identity=')
j=s.index(';return darwinDesktop',i)
s=s[:i]+'''const identity=react.createElement("span",{className:"dh-drawer-brand"},
 react.createElement("svg",{width:27,height:27,viewBox:"0 0 256 256","aria-hidden":true},
 react.createElement("path",{d:''' + json.dumps(mark) + ''',fill:"currentColor",fillRule:"evenodd"})),
 "deephand")'''+s[j:]
s=insert(s,'function PanelRow({',glyph)
s=edit(s,'children:renderFactorySlot(`sidebar.panel.icon`,{id,size:wide?16:18,active})',
       'children:id==="plugins"||id==="schedules"?mobileGlyph(id,21):renderFactorySlot(`sidebar.panel.icon`,{id,size:wide?16:18,active})')
s=edit(s,'(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconAppsAddOutlineRegular,{size:wide?16:18})','mobileGlyph("more",21)')
write('sidebar',s)

s=read('permission-presets')
s=insert(s,'const permissionGlyphs=',glyph)
for kind,key in [('ReadOnly','read'),('WorkspaceWrite','write'),('FullAccess','full'),('AutoReview','auto')]:
    for role,weight in [('menu','Regular'),('trigger','Medium')]:
        s=edit(s,role+':(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.PermissionIcon'+kind+weight+',{})',
               role+':mobileGlyph("'+key+'",'+('18' if role=='menu' else '20')+')')
write('permission-presets',s)

# Keep the host's slot registry (including sections installed later).
s=read('settings-general')
s=edit(s,'className:GeneralSection_module_css_default.group,"aria-labelledby":id','className:GeneralSection_module_css_default.group,"data-dh-group":group.id,"aria-labelledby":id')
s=edit(s,'className:GeneralSection_module_css_default.groupTitle,children:group.label','className:GeneralSection_module_css_default.groupTitle,children:({general:"外观",display:"对话",interaction:"交互与快捷键",notifications:"通知",data:"数据与隐私"})[group.id]??group.label')
s=insert(s,'const{open,activeId}=useStore(state=>state);','''react.useEffect(()=>{
  const show=event=>{
    if(!["builtins","inventory"].includes(event.detail))return;
    window.__dhSettingsTarget=event.detail;
    actions.open();
  };
  window.addEventListener("deephand-plugins-settings",show);
  return ()=>window.removeEventListener("deephand-plugins-settings",show);
},[actions]);''')
write('settings-general',s)

# Search and filter the host catalogue without changing contributed tabs or installation state.
s=read('plugin-manager')
s=insert(s,'function PluginManagerPage(props){',glyph+include('MobilePlugins.js'))
s=edit(s,'function itemArtwork(id,icon){','function itemArtwork(id,icon){const mobile=mobileBuiltinIcon(id);if(mobile)return mobile;')
s=edit(s,'const basicCards=ledger.items.map','const mobile=useMobilePlugins({ordered,mine,items:ledger.items,resolveText,highlight,main:onInstalled});const basicCards=mobile.built.map')
s=edit(s,'const offersMore=id===`extensions`&&more.length>0','const offersMore=id===`extensions`&&mobile.showMore')
s=edit(s,'children:heading}),offersMore?', '''children:heading}),id==="basic"&&react.createElement("button",{type:"button",className:"dh-plugin-link",onClick:()=>window.dispatchEvent(new CustomEvent("deephand-plugins-settings",{detail:"inventory"}))},"清单 ›"),offersMore?''')
s=edit(s,'onClick:openMoreList,children:[t(`moreAction`)','onClick:mobile.showAll,children:["查看全部"')
s=edit(s,'view.from===`more`||openPkg!==void 0&&MORE_BUNDLES.includes(view.name)&&!pinned.has(view.name)','view.from===`more`')
s=edit(s,'basicCards.length===0&&official.length===0&&mine.length===0','!showsMoreList&&mobile.empty')
s=edit(s,'children:t(`empty`)','children:mobile.noResults')
s=edit(s,'renderGroup(`basic`,t(`basicTitle`),basicCards)','renderGroup(`basic`,"内置功能",basicCards)')
s=edit(s,'renderGroup(`extensions`,t(`extensionsTitle`),extensions.map(packageCard))','renderGroup(`extensions`,"实验性插件",mobile.experimental.map(packageCard))')
s=edit(s,'renderGroup(`bundles`,t(`bundlesTitle`),mine.map(packageCard))','renderGroup(`bundles`,"已安装",mobile.installed.map(packageCard))')
# Drop desktop auto-collapsing header measurements; keep the existing tabs and native menu.
i=s.index('showsMainList&&(0,react_jsx_runtime.jsx)(`div`,{className:`${PluginManagerPage_module_css_default.pageBar}')
j=s.index('updates===void 0?null:',i)
s=s[:i]+'''showsMainList&&(0,react_jsx_runtime.jsx)("div",{className:"dh-plugin-head",children:(0,react_jsx_runtime.jsxs)("header",{children:[
 react.createElement("div",{className:"dh-panel-bar"},react.createElement("h1",null,t("title")),react.createElement("button",{type:"button","aria-label":"关闭",onClick:()=>document.querySelector('[data-mobile-nav="fab"]')?.click()},mobileGlyph("close",18))),
 onInstalled&&react.createElement("div",{className:"dh-plugin-tools"},mobile.search,
 (0,react_jsx_runtime.jsxs)("div",{className:"dh-plugin-add",children:['''+s[j:]
i=s.index('(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.Tooltip,{label:t(`refresh`)',s.index('className:"dh-plugin-add"'))
j=s.index('state.install.requestId===void 0?',i)
s=s[:i]+'''refreshing&&react.createElement("small",{role:"status"},t("refresh")),'''+s[j:]
s=edit(s,'AddPluginMenu,{t,disabled:!loaded,openInstall:props.openInstall,renderSlot}', 'AddPluginMenu,{t,disabled:!loaded,openInstall:props.openInstall,renderSlot,refresh:props.refresh,refreshing}')
s=edit(s,'function AddPluginMenu({t,disabled,openInstall,renderSlot})','function AddPluginMenu({t,disabled,openInstall,renderSlot,refresh,refreshing})')
s=edit(s,'onKeyDown:openMenuOnArrowDown,children:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronDownOutlineRegular,{size:12,"aria-hidden":`true`})}),children:[','''onKeyDown:openMenuOnArrowDown,children:mobileGlyph("dots",18)}),children:[
 react.createElement(_deepseek_ai_dsh_client_ui_primitives_client.MenuItemButton,{disabled:refreshing,onSelect:()=>{onDismiss();refresh()}},t("refresh")),
 react.createElement(_deepseek_ai_dsh_client_ui_primitives_client.MenuItemButton,{onSelect:()=>{onDismiss();window.dispatchEvent(new CustomEvent("deephand-plugins-settings",{detail:"builtins"}))}},"内置插件"),''')
s=edit(s,'"aria-label":t(`chooseAddMethod`)','"aria-label":"更多插件操作"')
s=edit(s,'})]}),tabs.length>0?(0,react_jsx_runtime.jsx)(`div`,{className:PluginManagerPage_module_css_default.pageTabs','})]})),mobile.segments,tabs.length>0?(0,react_jsx_runtime.jsx)(`div`,{className:PluginManagerPage_module_css_default.pageTabs')
s=edit(s,'const renderGroup=(id,heading,cards)=>{','''if(mobile.extra)basicCards.push(react.createElement(MobileMoreBuiltins,{key:"builtin-options"}));
const renderGroup=(id,heading,cards)=>{''')
s=edit(s,'tags:(0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[beta?', 'tags:(0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[beta&&!pkg.official?')
s=edit(s,'description:renderSlot(`plugins.item`,{view:`summary`}', 'description:mobileHints[id]??renderSlot(`plugins.item`,{view:`summary`}')
s=edit(s,'icon:(0,react_jsx_runtime.jsx)(PackageArtwork,{src:pkg.meta?.icon},pkg.meta?.icon),tags:', 'icon:mobilePackageArt(pkg.name)??(0,react_jsx_runtime.jsx)(PackageArtwork,{src:pkg.meta?.icon},pkg.meta?.icon),tags:')
s=edit(s,'renderGroup(`bundles`,"已安装",mobile.installed.map(packageCard))','''renderGroup(`bundles`,"已安装",mobile.installed.map(packageCard)),
react.createElement(MobilePluginLinks,{mobile,ordered,openPackage,tabs,setTab,refresh:props.refresh,refreshing})''')
s=edit(s,'},"清单 ›"),offersMore?', '''},"清单 ›"),id==="bundles"&&react.createElement("button",{type:"button",className:"dh-plugin-link",onClick:()=>mobile.choose("bundles")},"管理 ›"),offersMore?''')
s=edit(s,'icon:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconPlusOutlineRegular,{size:13})','icon:mobileGlyph("plus",21)',2)
write('plugin-manager',s)

s=read('schedule')
s=edit(s,'onClick:onNewTask,children:t(`new.action`)','onClick:createFromEmptyState,children:t(`new.action`)')
s=edit(s,'className:TaskManagerPage_module_css_default.detailIconButton,"aria-label":t(task===void 0?', 'className:TaskManagerPage_module_css_default.detailIconButton,"data-dh-task-close":true,"aria-label":t(task===void 0?')
s=insert(s,'function TaskManagerPage(props){',glyph+include('MobileTasks.js'))
s=edit(s,'const[statusFilter,setStatusFilter]=(0,react.useState)(`active`)','const[statusFilter,setStatusFilter]=(0,react.useState)(`all`)')
s=edit(s,'[`active`,`paused`,`ended`,`all`].map(value=>','[`all`,`active`,`paused`,`ended`].map(value=>')
s=edit(s,'const showRecommendations=status===`ready`&&rows.length===0&&','const showRecommendations=status===`ready`&&')
s=edit(s,'function useTaskDetail(injected,catalog,taskId){','function useTaskDetail(injected,catalog,taskId,initialTab){')
s=edit(s,'setRetained(null);setTab(`rule`);setConfirmId(null)','setRetained(null);setTab(initialTab?.current??"rule");setConfirmId(null)')
s=edit(s,'const detail=useTaskDetail(props,catalog,selectedId??void 0)','const initialTab=react.useRef("rule");const detail=useTaskDetail(props,catalog,selectedId??void 0,initialTab)')
s=edit(s,'const selectRow=(0,react.useCallback)((id,trigger)=>{rowRef.current=trigger;setManualOpen(false);setSelectedId(id);setTab(`rule`)', 'const selectRow=(0,react.useCallback)((id,trigger,tab="rule")=>{initialTab.current=tab;rowRef.current=trigger;setManualOpen(false);setSelectedId(id);setTab(tab)')
s=edit(s,'setSelectedId(created.id);setTab(`rule`)','initialTab.current="rule";setSelectedId(created.id);setTab(`rule`)')
s=edit(s,'const createManually=(0,react.useCallback)(trigger=>{rowRef.current=trigger;', 'const createManually=(0,react.useCallback)(trigger=>{initialTab.current="rule";rowRef.current=trigger;')
s=edit(s,'showRecommendations&&(0,react_jsx_runtime.jsx)(ScheduleRecommendations,{t,onUse:onUseRecommendation}),','')
s=edit(s,'TaskRow,{record,selectedId,detailId,frequencyZone,now,t,onSelect:selectRow},record.id))})]','MobileTaskRow,{record,selectedId,detailId,frequencyZone,now,t,onSelect:selectRow,manager:props,catalog},record.id))}),showRecommendations&&react.createElement(MobileTaskTemplates,{manager:props,t,onCreate:createManually})]')
s=edit(s,'(0,react_jsx_runtime.jsx)(`h1`,{ref:headingRef,tabIndex:-1,children:t(`title`)})','''react.createElement("div",{className:"dh-panel-bar"},react.createElement("h1",{ref:headingRef,tabIndex:-1},t("title")),react.createElement("button",{type:"button","aria-label":"关闭",onClick:()=>document.querySelector('[data-mobile-nav="fab"]')?.click()},mobileGlyph("close",18)))''')
s=edit(s,'onClick:createFromEmptyState,children:t(`new.action`)','onClick:createFromEmptyState,"aria-label":t(`new.action`),children:null')
s=edit(s,'onClick:toggleCreateMenu,children:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconChevronDownOutlineRegular,{size:12})','onClick:toggleCreateMenu,children:mobileGlyph("dots",18)')
s=edit(s,'icon:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconPlusOutlineRegular,{size:13}),onClick:createFromEmptyState','icon:mobileGlyph("plus",21),onClick:createFromEmptyState')
s=edit(s,'const showRecommendations=status===`ready`&&search.trim()===``&&(statusFilter===`active`||statusFilter===`all`);',
       'const showRecommendations=status===`ready`&&search.trim()===``;const[showExamples,setShowExamples]=react.useState(false);')
i=s.index('status===`ready`&&rows.length===0&&(0,react_jsx_runtime.jsxs)(`div`,{className:TaskManagerPage_module_css_default.empty')
j=s.index('(0,react_jsx_runtime.jsx)(`ul`,{className:TaskManagerPage_module_css_default.listRows',i)
s=s[:i]+'''status==="ready"&&rows.length===0&&react.createElement(MobileTaskEmpty,{search,filter:statusFilter}),
showExamples&&react.createElement(ScheduleRecommendations,{t,onUse:onUseRecommendation}),'''+s[j:]
# Keep all actions behind one overflow button even when the list has ended tasks.
i=s.index('statusFilter!==`active`&&endedCount>0&&(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.Menu,')
j=s.index(']}),(0,react_jsx_runtime.jsxs)(`div`,{className:clsx(TaskManagerPage_module_css_default.list,',i)
s=s[:i]+'null'+s[j:]
s=edit(s,'children:t(`host.manualCreate`)})]','''children:t(`host.manualCreate`)}),
react.createElement(_deepseek_ai_dsh_client_ui_primitives_client.MenuItemButton,{onSelect:()=>{closeCreateMenu();setShowExamples(!showExamples)}},showExamples?"收起会话模板":"更多会话模板"),
endedCount>0&&react.createElement(_deepseek_ai_dsh_client_ui_primitives_client.MenuItemButton,{disabled:clearing||status!=="ready",onSelect:()=>{closeCreateMenu();clearTriggerRef.current=createTriggerRef.current;openClearConfirm()}},t("clear.action"))]''')
write('schedule',s)

# rc.3 routes receive the peer after the webserver validates host and credentials.
# Keep the plugin's POST, Origin, payload and session lifecycle checks intact.
server=Path('dsh-web-mobile/lib/index.js')
backend=(root/'kernel/node_modules'/server).read_text()
backend=edit(backend,"""            path: '/api/mobile-nav.session.delete',
            handler: async (req, res) => {
                // DSHA host authentication remains authoritative for this exact route.
                const rejection = webCtx.connection.requestRejection(req);
                if (rejection !== undefined) {
                    respond(res, rejection,""","""            path: '/api/mobile-nav.session.delete',
            auth: 'required',
            handler: async (req, res, peer) => {
                if (peer == null) {
                    respond(res, 401,""")
# Tiny replies need no second compression layer over the host web server.
backend=edit(backend,"matches: (req) => Number.isInteger(webCtx.webServer.port)", "matches: (req) => req?.url !== '/api/mobile-nav.session.delete' && Number.isInteger(webCtx.webServer.port)")
(lib/server).write_text(backend)
subprocess.run(['node','--check',str(lib/server)],check=True)

s=read('mobile',True)
s=edit(s,'[class*="iWlSmW_triggerIcon"] svg {\n    width: 16px !important;\n    height: 16px !important;', '[class*="iWlSmW_triggerIcon"] svg {\n    width: 20px !important;\n    height: 20px !important;')
s=insert(s,'function ComposerFileButton({','const react=require("react");\n'+glyph)
s=edit(s,'(0, jsx_runtime_1.jsx)(icon_compat_ts_1.IconPaperclip, { size: 16 })','mobileGlyph("clip")')
s=edit(s,'            panelExit.exit();', '''            if (window.__dshUiTweak?.backToList?.()) return;
            panelExit.exit();''')
s=edit(s,'    margin-right: -4px;','    margin-right: 3px;')
s=edit(s,'addReconcilerTask((0, stats_line_ts_1.createStatsLineTask)()),','')
# The old phone rules assume an icon-only model switcher.
s=edit(s,'[class*="_7KE1Ra_trigger"] {','[class*="_7KE1Ra_trigger"]:not([data-dh-model]) {',2)
# Replace legacy DOM cloning / title matching with the exact context-menu target.
start=s.index('        // Host workspace-browser dictionary',s.index('function installSessionMenuDelete(ctx)'))
s=s[:start]+'''        let dialogHost = null;
        let closeDialogOnKey = null;
'''+s[s.index('        const closeDialog = () => {',start):]
start=s.index('        /** Show a non-destructive error card',start)
s=s[:start]+'''        const confirm = (sessionId,title) => {
            const row=ctx.sessions.list.getSnapshot().byId[sessionId];
            if (!row || dialogHost) return;
            showDeleteDialog(sessionId,String(title || row.displayTitle || ctx.locale.bind(WORKSPACE_NS)('session.new')));
        };
        confirm.label=navT('deleteSession');
        globalThis.__dhConfirmDelete=confirm;
        return () => {
            if(globalThis.__dhConfirmDelete===confirm) delete globalThis.__dhConfirmDelete;
            closeDialog();
        };
'''+s[s.index('    }, phone_chrome_ts_1.TOUCH_QUERY);',start):]
s=edit(s,"card.setAttribute('aria-modal', 'true');\n            card.innerHTML = `\n        <div data-mobile-nav=\"delete-confirm-title\">","""card.setAttribute('aria-modal', 'true');
            card.setAttribute('aria-labelledby','dh-delete-title');
            card.setAttribute('aria-describedby','dh-delete-desc');
            card.innerHTML = `
        <div id="dh-delete-title" data-mobile-nav="delete-confirm-title">""")
s=edit(s,'<div data-mobile-nav="delete-confirm-desc">','<div id="dh-delete-desc" data-mobile-nav="delete-confirm-desc">')
s=edit(s,'将删除「{title}」的完整会话记录，此操作不可恢复。','将删除「{title}」的全部消息，删除后无法在应用内恢复。')
s=edit(s,"if (event.target !== backdrop)\n                    return;\n                closeDialog();","if (event.target !== backdrop || yesButton?.disabled) return;\n                closeDialog();")
s=edit(s,"if (event.key === 'Escape')\n                    closeDialog();","if (event.key === 'Escape' && !yesButton?.disabled) closeDialog();")
s=edit(s,'dialogHost = { backdrop, card };','dialogHost = { backdrop, card };\n            noButton?.focus({preventScroll:true});')
s=edit(s,'const wasCurrent = (0, sessions_compat_ts_1.currentSessionIdOf)(ctx.sessions.list.getSnapshot()) === sessionId;', '''const navigation=ctx.get("uiWorkspace");
                const wasCurrent = navigation?.selection?.getSnapshot()?.sessionId===sessionId ||
                    (0, sessions_compat_ts_1.currentSessionIdOf)(ctx.sessions.list.getSnapshot()) === sessionId;
                const previous=ctx.get("workspaces")?.list.getSnapshot().items.find(w=>w.sessionIds.includes(sessionId));''')
a=s.index('                closeDialog();',s.index('const wasCurrent = navigation?.selection'))
b=s.index('            });\n            host.appendChild(backdrop);',a)
s=s[:a]+'''                // The delete is committed. Keep the pending dialog and drawer in place
                // until the replacement is bound. Never expose an empty main selection.
                try {
                    await ctx.sessions.refresh?.();
                    if (!wasCurrent || navigation?.selection?.getSnapshot()?.sessionId!==sessionId) return;
                    const folders=ctx.get("workspaces").list.getSnapshot().items;
                    const folder=folders.find(w=>w.workspaceId===previous?.workspaceId) ?? folders[0];
                    if (!folder) return;
                    const agentPreset=folder.path.endsWith("/.dsh-chat")?"chat":"work";
                    await navigation.openWorkspace(folder.workspaceId,undefined,{agentPreset});
                    const next=navigation.selection.getSnapshot().sessionId;
                    if (!next || next===sessionId) return;
                    const until=performance.now()+5000;
                    while(performance.now()<until){
                        await new Promise(resolve=>requestAnimationFrame(resolve));
                        if (navigation.selection.getSnapshot().sessionId!==next || dialogHost?.card!==card) return;
                        const editor=document.querySelector('[data-composer-input]');
                        if (editor && globalThis.__dshUiState?.().sessionId===next &&
                            globalThis.__dshStartupReady?.() && document.querySelector(".dh-whale img")) {
                            const frame=phone_chrome_ts_1.getFrame();
                            if (frame && !frame.hasAttribute("data-sidebar-collapsed") &&
                                window.matchMedia(phone_chrome_ts_1.MOBILE_QUERY).matches)
                                ctx.layout.toggleSidebar();
                            return;
                        }
                    }
                } catch (error) {
                    // Never retry a committed delete when opening the next session fails.
                    console.warn("Could not open a replacement session",error);
                } finally {
                    if (dialogHost?.card===card) closeDialog();
                }
'''+s[b:]
write('mobile',s)


voice=Path('@deepseek-ai/dsh-experimental-client-ui-voice-input/lib/client.js')
s=(root/'kernel/node_modules'/voice).read_text()
s=insert(s,"function VoiceInput({",glyph+include("MobileVoice.js"))
s=edit(s,'onClick:startOrSetup,children:(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconMicrophoneOutlineRegular,{size:18})','onClick:startOrSetup,children:mobileGlyph("mic")')
start=s.index('return(0,react_jsx_runtime.jsxs)(`div`,{className:VoiceInput_module_css_default.captureRow,')
end=s.index("}function createMicrophoneDeviceStore()",start)
s=s[:start]+'''return react.createElement(MobileVoice,{phase,capture:current.current?.capture,cloud,message,pending,action,onAction:action?.kind==="sign-in"?requestSignIn:applyActionProvider,onCancel:cancel,onDone:stopRecording,onInsert:insertPending,onRetry:retryRecording,canRetry:usable&&!locked,t})'''+s[end:]
s=edit(s,'音频在运行 DSH 的机器上识别。需要下载模型时，请确保该机器能访问所选下载源及其文件服务。如需代理，请在该机器上配置。','在本机识别，录音不会上传。首次使用需要联网下载模型。')
s=edit(s,'将在运行 DSH 的机器上下载本地模型，无需安装 Python 或编译工具。','首次使用时下载语音模型，完成后可离线识别。')
s=edit(s,'建议预留约 {gb} GB，包含模型、运行时和下载缓存','请预留足够空间用于模型和解压缓存')
s=edit(s,'模型加载后约 {gb} GB，识别时可能更高','按需加载，闲置时释放')
s=edit(s,'参考 {min}–{max} 分钟，取决于网络和机器性能','准备时间取决于网络和手机性能')
s=edit(s,'以上为估算；网络较慢时可能更久。已下载的资源会复用，默认在闲置后释放模型内存。','Android 本机模型约 163 MB，建议连接 Wi-Fi 下载。')
s=edit(s,'const decoded=await context.decodeAudioData(await blob.arrayBuffer());','''const decoded=await context.decodeAudioData(await blob.arrayBuffer()).catch(error=>{
  if(error?.name==="EncodingError")throw new RecordingError("empty");
  throw error
});''')
s=edit(s,'return encodeWave(resampled.getChannelData(0))','''const pcm=resampled.getChannelData(0);
if(!pcm.some(sample=>Math.abs(sample)>0.0001))throw new RecordingError("empty");
return encodeWave(pcm)''')
(lib/voice).write_text(s)
subprocess.run(['node','--check',str(lib/voice)],check=True)


exec((src/'draft-port.py').read_text())

