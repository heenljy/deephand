// Upgrade-only cleanup. Never infer emptiness from the list projection or
// title. Reject everything except complete v4 startup records in one log.
import {readFile as readPristineFile} from 'node:fs/promises';
const setupAttributes = {
    'permission/preset': 'preset', 'sandbox/mode': 'mode',
    'approval/policy': 'policy', 'agent-preset/selected': 'agentPreset'
};
function onlySetup(header, events, id, cwd) {
    if(header.version!==4 || !Number.isFinite(header.createdAt) ||
       header.id!==id || header.cwd!==cwd || !['chat','work'].includes(header.agentPreset) ||
       header.isSeeded!==false || header.delegationDepth!==0 ||
       Object.keys(header).some(k=>!['version','id','createdAt','cwd','isSeeded','delegationDepth','agentPreset'].includes(k)))return false;
    return events.every((e,i)=>{
        if(!Number.isFinite(e.time) || e.seq!==i || !e.data || typeof e.data!=='object' || Array.isArray(e.data) ||
           Object.keys(e).some(k=>!['seq','type','time','data'].includes(k)))return false;
        if(e.type==='session/end-seed')return !Object.keys(e.data).length;
        if(!Object.hasOwn(setupAttributes,e.type))return false;
        const key=setupAttributes[e.type];
        return Object.keys(e.data).length===1 && typeof e.data[key]==='string' &&
            /^[a-z][a-z0-9-]{0,39}$/.test(e.data[key]);
    });
}
async function quarantinePristine(deps, header, dir, root, workspaces) {
    const id=header.id, registry=deps.workspaceRegistry;
    const skipped={status:200,ok:true,skipped:true};
    const safe=()=>!deps.sessions.get(id)&&!deps.agents.get(id)&&!creating.has(id)&&
        !registry.archivedSessionIds.includes(id)&&!registry.pinnedSessionIds.includes(id)&&
        workspaces.filter(w=>w.sessionIds.includes(id)).length===1&&
        workspaces.some(w=>w.sessionIds.includes(id)&&w.path===header.cwd);
    if (!/^session-[0-9a-f-]{36}$/.test(id) || !safe() || !inside(root,dir))return skipped;
    await plainDirectory(join(root,projectKey(header.cwd)));
    await plainDirectory(dir);
    const lease=await deps.persistence.acquireWriteLease(header);
    try{
        const payload='session.v4.jsonl.zstd';
        const entries=await readdir(dir,{withFileTypes:true});
        if(!entries.some(e=>e.name===payload&&e.isFile()) ||
           entries.some(e=>!(e.isFile()&&[payload,'session.lock'].includes(e.name)) &&
               !(e.isDirectory()&&e.name==='session.lock.d')))return skipped;
        const path=join(dir,payload);
        const before=await lstat(path);
        if(!before.isFile()||before.nlink!==1||before.size>65536)return skipped;
        const bytes=await readPristineFile(path);
        // Use the kernel's complete multi-frame scan. A one-shot Zstd decode
        // may only yield the header frame, even for a conversation with messages.
        const log=await deps.persistence.readZstdPrefix(bytes);
        if(log.tornTruncateTo!==undefined || log.salvaged!==false || log.inheritedEventCount!==0 ||
           log.recoveredTail.length || !onlySetup(log.meta,log.events,id,header.cwd))return skipped;
        const after=await lstat(path);
        if(before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs||!safe())return skipped;
        await moveToTrash(root,dir,header.cwd,id);
        for(const w of workspaces)if(w.sessionIds.includes(id))await w.detachSession(id);
        return {status:200,ok:true,deleted:id};
    }finally{await lease.release()}
}

