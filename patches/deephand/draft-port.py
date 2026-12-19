# Used by mobile-components.py with its version-checked patch helpers.
def host(name, fn):
    file=Path('@deepseek-ai/dsh-'+name+'/lib/index.js')
    s=(root/'kernel/node_modules'/file).read_text()
    patched=fn(s)
    assert patched!=s
    (lib/file).write_text(patched)
    subprocess.run(['node','--check',str(lib/file)],check=True)

def controller(s):
    s=include('DraftHost.js')+'\n'+s
    s=edit(s,'created = await this.agents.createSession({','''created = workspace && request.sessionId === undefined && ["chat","work"].includes(request.agentPreset)
                ? await prepareInput(this.agents,workspace,request.agentPreset)
                : await this.agents.createSession({''')
    s=edit(s,'if (workspace !== void 0) try {\n\t\t\tawait workspace.attachSession(sessionId);','''if (workspace !== void 0 && !dhDrafts.has(sessionId)) try {
            await workspace.attachSession(sessionId);''')
    s=edit(s,'const binding = __addDisposableResource$5(env_2, this.ctx.fileUploads.bindPrompt', '''if (dhDrafts.has(agent.id)) {
                        if (!content.some(p=>p.type!=="text" || p.text?.trim())) throw new Error("Empty draft");
                        await publishInput(this.ctx,agent);
                        if (this.hasPromptRequest(agent.session, request.requestId)) return {accepted:true};
                    }
                    const binding = __addDisposableResource$5(env_2, this.ctx.fileUploads.bindPrompt''')
    return s
host('api-session-controller',controller)
host('session-data-persisted', lambda s:edit(s,'const handle = await persistence.create(log.header, {','''const draft=globalThis[Symbol.for("deephand.preparedInputs")]?.get(header.id);
        if (draft && parentSource===undefined) {
            draft.data = new PersistedSessionData(log,this);
            return draft.data;
        }
        const handle = await persistence.create(log.header, {'''))
def jsonl(s):
    # Register the writer and enqueue the whole setup prefix in the same turn:
    # no event can slip between snapshotting and live routing.
    s=edit(s,'if (seed === void 0) return handle;', '''if(options?.deephandInput){
            for(const event of options.deephandInput.snapshotEvents(SessionLogOffset(0)))
                handle.enqueueLive(event,()=>{});
        }
        if (seed === void 0) return handle;''')
    return edit(s,'yield ctx.on("session/disposed", (session) => {','''yield ctx.on("session/disposed", (session) => {
                globalThis[Symbol.for("deephand.preparedInputs")]?.delete(session.id);''')
host('session-persistence-jsonl',jsonl)


# Reuse the authenticated mobile route, per-ID lifecycle fence and recoverable
# trash. A guarded request can never fall back to ordinary manual deletion.
mobileServer=lib/'dsh-web-mobile/lib/index.js'
backend=edit(mobileServer.read_text(),"persistence: persistence,","persistence: persistence, pristine,")
backend=edit(backend,"const { sessionId } = body;", "const pristine=Object.hasOwn(body,'pristineSessionId'); const sessionId=pristine?body.pristineSessionId:body.sessionId;")
backend=edit(backend,"ok: true, deleted: result.deleted,", "ok: true, skipped: result.skipped, deleted: result.deleted,")
mobileServer.write_text(backend)
def cleanlogs(s):
    return include('PristineLogs.js')+'\n'+edit(s,'        const live = deps.sessions?.get(sessionId);','''        if(deps.pristine){
            try {
                if(!snapshot.cwd)return {status:200,ok:true,skipped:true};
                const base=resolve(root);
                return await quarantinePristine(deps,snapshot,join(base,projectKey(snapshot.cwd),encodeSegment(sessionId)),base,workspaces);
            } catch { return {status:200,ok:true,skipped:true}; }
        }
        const live = deps.sessions?.get(sessionId);''')
rel=Path('dsh-web-mobile/lib/delete-session.js')
(lib/rel).write_text(cleanlogs((root/'kernel/node_modules'/rel).read_text()))
for f in [mobileServer,lib/rel]:subprocess.run(['node','--check',str(f)],check=True)

