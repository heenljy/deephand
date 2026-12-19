// Keep DSH's package cards and controls so displayed status is always authoritative.
function useMobilePlugins({ordered,mine,items,resolveText,highlight,main}){
  const [query,setQuery]=react.useState("");
  const [filter,setFilter]=react.useState("all");
  const normalized=query.trim().toLowerCase();
  const matches=(...parts)=>!normalized||parts.join(" ").toLowerCase().includes(normalized);
  function matchPkg(pkg){
    const {title,description}=packageText(pkg,resolveText);
    return matches(title,description,pkg.name,...pkg.rows.map(r=>r.moduleName));
  }
  const built=["all","basic"].includes(filter)?items.filter(item=>matches(item.id,item.label,mobileHints[item.id])):[];
  const official=ordered.filter(matchPkg);
  const experimental=filter==="extensions"?official:filter!=="all"?[]:
    normalized?official:official.filter((pkg,i)=>i<3||pkg.enabled||pkg.error||pkg.name===highlight);
  const installed=filter==="bundles"?[...mine,...ordered.filter(p=>p.installed)].filter(matchPkg):
    filter==="all"?mine.filter(matchPkg):[];
  const showMore=filter==="all"&&experimental.length<official.length;
  react.useEffect(()=>{if(highlight){setQuery("");setFilter("all")}},[highlight]);
  const choose=next=>{
    setFilter(next);
    document.querySelector("[data-plugin-body]")?.scrollTo(0,0);
  };
  const h=react.createElement;
  const search=main&&h("label",{className:"dh-plugin-search"},
    mobileGlyph("search",18),
    h("input",{type:"search","aria-label":"搜索插件",placeholder:"搜索插件",value:query,onChange:e=>setQuery(e.currentTarget.value)}));
  const segments=main&&h("div",{className:"dh-plugin-tabs",role:"group","aria-label":"插件分类"},
    [["all","全部"],["basic","内置"],["extensions","实验性"],["bundles","已安装"]].map(([id,name])=>
      h("button",{type:"button",key:id,"aria-pressed":filter===id,onClick:()=>choose(id)},name)));
  const extra=["all","basic"].includes(filter)&&matches("更多内置功能","清单 文档预览 本机语音识别");
  const empty=!extra&&!built.length&&!experimental.length&&!installed.length;
  return {built,experimental,installed,showMore,search,segments,empty,extra,choose,query:normalized,
    noResults:normalized?"没有匹配的插件":filter==="bundles"?"暂无已安装的插件":"暂无插件",
    showAll:()=>choose("extensions")};
}
function mobileBuiltinIcon(id){
  const icons={
    "subagent":"M14 20v-2c0-2-2-4-5-4H7c-3 0-5 2-5 4v2M12 7.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4a4 4 0 0 1 0 7M17 14c3 0 5 2 5 5",
    "web-search":"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
    "agent-loop":"M20 9a8.5 8.5 0 1 0 0 6M20 4v6h-6",
    "shell":"M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM6 9l3 3-3 3m7 0h4"
  };
  if(!Object.hasOwn(icons,id))return null;
  return react.createElement("svg",{width:21,height:21,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.65,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},react.createElement("path",{d:icons[id]}));
}

const mobileHints={
  subagent:"限制递归层级、并行数量和模型",
  "web-search":"选择搜索服务和请求预算",
  "agent-loop":"管理工具并发与待办提醒",
  shell:"设置超时时间和输出上限"
};
function mobilePackageArt(name){
  if(name.includes("voice-input"))return mobileGlyph("mic",21);
  if(name.includes("plugin-market"))return mobileGlyph("plugins",21);
  if(name.includes("auto-review"))return mobileGlyph("read",21);
  if(name.includes("read-aloud"))return react.createElement("svg",{viewBox:"0 0 24 24",width:21,height:21,fill:"none",stroke:"currentColor",strokeWidth:1.65,strokeLinejoin:"round",strokeLinecap:"round"},
    react.createElement("path",{d:"M11 4 5 9H2v6h3l6 5ZM15 8q4 4 0 8M18 5q7 7 0 14"}));
  return null;
}
function mobileSettings(detail){
  window.dispatchEvent(new CustomEvent("deephand-plugins-settings",{detail}));
}
function MobilePluginLinks({mobile,ordered,openPackage,tabs,setTab,refresh,refreshing}){
  if(mobile.query)return null;
  const h=react.createElement;
  const market=ordered.find(p=>p.name.endsWith("plugin-market-bundle"));
  const link=(icon,name,click,disabled=false)=>h("button",{type:"button",onClick:click,disabled,key:name},
    mobileGlyph(icon,18),name);
  return h("section",{className:"dh-plugin-manage"},
    h("h3",null,"管理"),h("div",null,
      link("more","已安装与异常",()=>mobile.choose("bundles")),
      tabs.map(t=>link("plugins",t.label,()=>setTab(t.id))),
      market&&!tabs.some(t=>/市场|market/i.test(t.label))&&link("plugins","插件市场",()=>openPackage(market)),
      link("refresh",refreshing?"正在刷新…":"刷新列表",()=>refresh(),refreshing)));
}
function MobileMoreBuiltins(){
  const h=react.createElement;
  return h("li",{className:"dh-more-builtins"},h("button",{type:"button",onClick:()=>mobileSettings("builtins")},
    h("span",null,mobileGlyph("more",21)),h("span",null,"更多内置功能",h("small",null,"文档预览、语音识别和清单"))));
}
