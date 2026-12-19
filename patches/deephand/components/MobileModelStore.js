(0,react.useLayoutEffect)(()=>{
  const provide=event=>{
    if(!triggerRef.current?.isConnected)return;
    event.detail.value={
      locked:!!locked||!available||state.busy===true,
      models:choices.map((c,index)=>({
        index,name:c.model.name||c.model.id,provider:c.group.provider.name||c.group.id,active:c===currentChoice
      })),
      pick:index=>select(choices[index].selection)
    };
  };
  window.addEventListener('deephand-model-list',provide);
  window.dispatchEvent(new Event('deephand-model-change'));
  return ()=>window.removeEventListener('deephand-model-list',provide);
},[choices,currentChoice,select,locked,available,state.busy]);
