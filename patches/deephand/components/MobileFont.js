function FontSizeRow({t,role,setFontSize,useStore,expander}){
  const size=useStore(s=>s.fontSizes[role]);
  const {min,max}=FONT_SIZE_SPECS[role],h=react.createElement;
  const label=t("fontSize."+role+".title");
  const arrow=h("svg",{width:16,height:16,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
    strokeWidth:1.7,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},
    h("path",{d:"M6.5 9.5 12 15l5.5-5.5"}));
  return h(react.Fragment,null,
    h("label",{className:"dh-size-row"},h("span",null,label),
      h("span",{className:"dh-font-control"},
        h("select",{"aria-label":label,value:size,onChange:e=>setFontSize(Number(e.currentTarget.value))},
          Array.from({length:max-min+1},(_,i)=>h("option",{key:i,value:i+min},(min+i)+" px"))),arrow)),
    expander&&h("button",{className:"dh-font-expand",type:"button","aria-expanded":expander.open,
      "aria-controls":expander.controls,onClick:expander.onToggle},t("fontSize.more"),arrow));
}
