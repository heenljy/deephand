function TurnErrorItem({node,t}){
  const h=react.createElement;
  const auth=node.code==='ACCOUNT_SIGN_IN_REQUIRED'||node.code==='ACCOUNT_SIGNED_OUT';
  const [ready,setReady]=react.useState(false);
  react.useEffect(()=>{
    if(!auth)return;
    const refresh=()=>{
      const query={};
      window.dispatchEvent(new CustomEvent('deephand-auth-state',{detail:query}));
      setReady(!!query.signedIn);
    };
    window.addEventListener('deephand-auth-change',refresh);
    refresh();
    return ()=>window.removeEventListener('deephand-auth-change',refresh);
  },[auth]);
  const stopped=node.code==='INTERRUPTED';
  const connect=detail=>window.dispatchEvent(new CustomEvent('deephand-account',{detail,cancelable:true}));
  const message=failureMessage(node.message,node.code,t);
  return h('section',{role:'status',className:'dh-issue','data-dh-issue':auth?'account':'request'},
    h('strong',null,ready?'这条消息未发送成功':auth?'需要登录或配置模型':stopped?t('message.taskStopped'):t('message.turnError')),
    h('p',null,ready?'发送时尚未登录。现在已登录，可以重新发送。':auth?'登录 DeepSeek 或添加 API 密钥后，再发送这条消息。':message),
    auth&&!ready&&h('div',{className:'dh-issue-actions'},
      h('button',{type:'button',onClick:()=>connect('login')},'登录 DeepSeek'),
      h('button',{type:'button',onClick:()=>connect('api')},'添加 API 密钥')),
    !stopped&&node.code&&h('details',null,h('summary',null,'错误详情'),
      auth&&h('p',null,message),h('code',null,node.code)));
}

