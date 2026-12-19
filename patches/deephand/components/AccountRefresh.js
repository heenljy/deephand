function AccountRefresh(){
  const [status,setStatus]=react.useState('');
  const refresh=async()=>{
    const detail={refresh:true};
    setStatus("正在刷新…");
    try{
      window.dispatchEvent(new CustomEvent("deephand-account",{detail}));
      if(!detail.pending)throw Error("not available");
      await detail.pending;
      setStatus("");
    }catch{setStatus("重试刷新")}
  };
  return react.createElement("button",{type:"button",className:"dh-refresh-balance",disabled:status==="正在刷新…",onClick:refresh},status||"刷新账号与余额");
}
