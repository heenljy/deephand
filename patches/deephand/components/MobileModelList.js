// Keep model selection in the same session store as the composer picker.
function MobileModelList(){
  const h=react.createElement;
  const [snapshot,setSnapshot]=react.useState(null);
  const [error,setError]=react.useState('');
  const [saving,setSaving]=react.useState(false);
  react.useEffect(()=>{
    const read=()=>{
      const request={};
      window.dispatchEvent(new CustomEvent('deephand-model-list',{detail:request}));
      setSnapshot(request.value||null);
    };
    window.addEventListener('deephand-model-change',read);
    read();
    return ()=>window.removeEventListener('deephand-model-change',read);
  },[]);
  if(!snapshot?.models.length)return null;
  const pick=async item=>{
    if(saving||item.active)return;
    setSaving(true);setError('');
    try{
      const result=await snapshot.pick(item.index);
      if(!result?.ok)setError('当前会话暂时无法切换模型，请稍后再试。');
    }catch{setError('切换失败，请重新选择。')}
    finally{setSaving(false)}
  };
  return h('div',{className:'dh-model-list'},
    snapshot.models.map((m,i)=>h(react.Fragment,{key:m.index},
      (!i||m.provider!==snapshot.models[i-1].provider)&&h('div',{className:'dh-caption'},m.provider),
      h('button',{className:'dh-model-row',key:m.index,type:'button',
      'aria-pressed':m.active,disabled:saving||snapshot.locked,onClick:()=>pick(m)},
      h('span',{className:'dh-marker','aria-hidden':true},m.active?'✓':''),
      h('span',null,m.name)))),
    snapshot.locked&&h('small',null,'当前任务结束后可以切换模型'),
    error&&h('div',{role:'alert'},error),
    h('div',{className:'dh-caption'},'模型服务'));
}
