function mobileStorageRoot() {
  try { return window.dshSessionFiles?.sharedRoot() || ""; }
  catch { return ""; }
}
function mobileCrumbs(listing,root,homeLabel) {
  if (!listing) return [];
  const index = listing.crumbs.findIndex(crumb=>crumb.path===root);
  if (index<0) return displayCrumbs(listing,homeLabel);
  return [{name:"手机存储",path:root,hidden:false},...listing.crumbs.slice(index+1)];
}
function MobileDirectoryRoots({root,crumbs,navigate,disabled}) {
  const shared = !!root && crumbs[0]?.path===root;
  const h=react_jsx_runtime.jsx;
  const button=(label,selected,onClick)=>h("button",{
    type:"button",disabled,"aria-pressed":selected,onClick,children:label
  },label);
  return h("div",{className:"dh-dir-roots",children:[
    button(root?"手机存储":"允许访问手机存储",shared,()=>{
      if(root) navigate(root);
      else window.location.href="deephand://storage-access";
    }),
    button("应用目录",!shared,()=>navigate())
  ]});
}
