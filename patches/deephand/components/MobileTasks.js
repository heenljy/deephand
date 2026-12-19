function MobileTaskRow({record,selectedId,detailId,frequencyZone,now,t,onSelect,manager,catalog}){
  const h=react.createElement;
  const [pending,setPending]=react.useState(false),[error,setError]=react.useState("");
  const held=manager.useStore(s=>!!s.drafts["task:"+record.id]);
  const spaces=manager.useWorkspaces(s=>s.items);
  const cwd=record.target?.create?.cwd;
  const sid=taskSessionId(record);
  const workspace=spaces.find(w=>cwd?w.path===cwd:sid&&w.sessionIds?.includes(sid));
  const where=workspace?workspaceDisplayTitle(workspace.title,t("host.defaultProject")):
    cwd?.split("/").filter(Boolean).at(-1)||t("host.defaultProject");
  const active=record.status==="active", ended=record.status==="ended";
  const when=formatScheduleFrequency(record,t,frequencyZone);
  const next=active?nextRunParts(taskNextRunAt(record),t("time.locale"),now,t):null;
  const locked=ended||held||pending||record.executionActive||catalog.status!=="ready"||catalog.deleting.includes(record.id);
  async function toggle(){
    if(locked)return;
    setPending(true);setError("");
    try{
      const result=await manager.hostActions.edit({id:record.id,action:"update",
        patch:{active:!active},expectedUpdatedAt:record.updatedAt??null});
      if(result!=="saved")setError(result?.failed?t(result.failed):"更新失败，请重试");
    }catch{setError("更新失败，请重试")}finally{setPending(false)}
  }
  function open(event,tab){onSelect(record.id,event.currentTarget,tab)}
  return h("li",{className:"dh-task"},
    h("button",{type:"button",className:"dh-task-body","aria-controls":selectedId===record.id?detailId:undefined,
      "aria-expanded":selectedId===record.id,onClick:e=>open(e,"rule"),disabled:pending},
      h("span",{className:"dh-task-heading"},h("span",{className:"dh-task-mark"},mobileGlyph("schedules",17)),
        h("span",null,h("strong",null,taskName(record)),h("small",null,when))),
      h("span",{className:"dh-task-prompt"},record.prompt),
      next&&h("small",{className:"dh-task-next"},t("list.nextPrefix")," ",next.absolute," · ",next.relative)),
    ended?h("small",{className:"dh-task-ended"},t("status.ended")):
      h("button",{type:"button",className:"dh-task-switch",role:"switch","aria-checked":active,
        "aria-label":taskName(record)+" · "+t(active?"host.pause":"host.resume"),"aria-busy":pending,disabled:locked,onClick:toggle},h("i")),
    error&&h("small",{role:"alert"},error),
    h("div",{className:"dh-task-footer"},mobileGlyph("folder",17),
      h("span",null,where),h("button",{type:"button",onClick:e=>open(e,"records"),disabled:pending},
        t("detail.records"),mobileGlyph("next",17))))
}
function MobileTaskTemplates({manager,t,onCreate}){
  const h=react.createElement;
  const existing=manager.useStore(s=>s.drafts.new);
  function useTemplate(event,title,prompt,time,days){
    if(!existing){
      const initial=newTaskDraft();
      // Anchor to the next matching local calendar day, including across DST.
      const date=new Date();
      const [hour,minute]=time.split(":").map(Number);
      date.setHours(hour,minute,0,0);
      while(date.getTime()<=Date.now()||days&&!days.includes(date.getDay()||7))date.setDate(date.getDate()+1);
      const start=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,19);
      const draft={...initial,title,prompt,start,dailyTime:time,frequency:days?"weekly":"once",weekdays:days||initial.weekdays};
      manager.actions.setDraft("new",{initial,draft});
    }
    onCreate(event.currentTarget);
  }
  const template=(name,desc,time,days,icon,frequency)=>h("button",{type:"button",key:name,
    onClick:e=>useTemplate(e,name,desc,time,days)},h("span",{className:"dh-task-mark"},mobileGlyph(icon,21)),
    h("span",null,h("strong",null,name),h("small",null,frequency+" · "+time)));
  return h("section",{className:"dh-task-templates"},
    h("h2",null,existing?"未完成的任务":"从模板创建"),
    existing?h("button",{type:"button",onClick:e=>onCreate(e.currentTarget)},"继续编辑",existing.draft?.title?" · "+existing.draft.title:""):
      [template(t("recommend.dailyBrief.title"),t("recommend.dailyBrief.description"),"09:00",[1,2,3,4,5],"sun","工作日"),
       template(t("recommend.weeklyReview.title"),t("recommend.weeklyReview.description"),"18:00",[5],"calendar","每周五"),
       template("活动提醒","提醒我准备出发。","07:30",null,"bell","单次")]);
}

function MobileTaskEmpty({search,filter}){
  const h=react.createElement;
  return h("div",{className:"dh-list-empty",role:"status"},
    mobileGlyph(search.trim()?"search":"calendar",27),
    search.trim()?"没有匹配的结果":({all:"暂无任务",active:"暂无已开启的任务",paused:"暂无已暂停的任务",ended:"暂无已结束的任务"})[filter]);
}
