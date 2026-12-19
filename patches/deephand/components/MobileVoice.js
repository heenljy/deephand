function MobileVoice({phase,capture,cloud,message,pending,action,onAction,onCancel,onDone,onInsert,onRetry,canRetry,t}){
  const h=react.createElement, dialog=react.useRef(null);
  const [seconds,setSeconds]=react.useState(0);
  const recording=phase==="recording",feedback=phase==="feedback";
  react.useLayoutEffect(()=>{
    const box=dialog.current;
    if(!box.open)box.showModal();
    return ()=>box.close();
  },[]);
  react.useEffect(()=>{
    if(!recording)return;
    const start=Date.now();
    setSeconds(0);
    const timer=setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),250);
    return ()=>clearInterval(timer)
  },[recording]);
  const time=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  const label=cloud?"云端转写":"本机转写";
  const status=recording?"正在聆听":phase==="requesting"?"正在准备麦克风":feedback?message:"正在转写…";
  const button=(title,fn,attrs={})=>h("button",{type:"button",onClick:fn,...attrs},title);
  return h("dialog",{className:"dh-voice",ref:dialog,"aria-label":"语音输入","data-voice-activity":phase,onCancel:e=>{e.preventDefault();onCancel()}},
    h("div",{className:"dh-handle"}),
    h("div",{className:"dh-voice-heading"},button("‹",onCancel,{"aria-label":"返回"}),h("strong",null,"语音输入"),button("×",onCancel,{"aria-label":"关闭"})),
    h("small",null,label,"　",time),
    h("div",{className:"dh-audio-line"},recording?h(Waveform,{recording:capture,label:t("recording")}):h("i")),
    h("p",{role:"status"},pending||status),
    h("footer",null,button(pending?"放弃":"取消",onCancel,{"data-voice-cancel":true}),
      recording?button("✓　完成",onDone,{"aria-label":"结束录音","data-voice-done":true}):
      feedback&&pending?button("插入文字",onInsert):
      feedback&&action?button(action.kind==="sign-in"?t("signIn"):t("useLocal"),onAction):
      feedback?button("重新录音",onRetry,{disabled:!canRetry}):button("请稍候",null,{disabled:true})));
}
