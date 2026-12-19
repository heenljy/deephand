function mobilePromptBlocked(state){
  const button=document.querySelector('[data-dh-provider]');
  const provider=state.model?.provider||button?.dataset.dhProvider;
  // Only the account provider needs a DeepSeek sign-in. Custom keys remain independent.
  if(provider && provider!=='deepseek-account')return false;
  if(!provider && button?.dataset.dhModel==='active')return false;
  return !window.dispatchEvent(new CustomEvent('deephand-account',{cancelable:true,detail:'require'}));
}

