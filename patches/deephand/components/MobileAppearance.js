function AppearanceRow({t,setTheme,useStore}){
  const current=useStore(s=>s.preference), h=react.createElement;
  function preview(dark,half){
    return h("span",{className:"dh-mini"+(dark?" dark":"")+(half?" half":""),"aria-hidden":true},
      h("i"),h("span",{className:"dh-mini-bubble"}));
  }
  return h("div",{className:"dh-appearance",role:"group","aria-label":t("appearance.title")},
    CUBES.map(({id,labelKey})=>h("button",{key:id,type:"button","aria-pressed":current===id,
      onClick:()=>{
        if(id===current)return
        window.dispatchEvent(new Event("deephand-palette"))
        setTheme(id)
      }},
      h("span",{className:"dh-mini-screen"},preview(id==="dark",false),id==="system"&&preview(true,true)),
      h("span",{className:"dh-mini-label"},t(labelKey)))));
}
