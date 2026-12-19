// The native composer needs a live agent for model selection, file receipts,
// permissions and speech. Its draft owns neither a JSONL writer nor a workspace
// entry. Only a validated first submission may publish the session.
const dhDrafts = globalThis[Symbol.for("deephand.preparedInputs")] ??= new Map();
async function prepareInput(controller, workspace, mode) {
    const sessionId = brandString(`session-${randomUUID()}`);
    const draft = { workspaceId: workspace.id };
    dhDrafts.set(sessionId, draft);
    try {
        const composition = await controller.composeAgent(mode);
        const agent = await controller.createAgent(sessionId, workspace.path, composition);
        if (!draft.data) throw new Error("draft storage is unavailable");
        return controller.created(agent);
    } catch (error) {
        dhDrafts.delete(sessionId);
        throw error;
    }
}

async function publishInput(ctx, agent) {
    const session = agent.session;
    const draft = dhDrafts.get(agent.id);
    if (!draft) return;
    if (draft.publishing) return draft.publishing;
    draft.publishing = (async () => {
        const workspace = ctx.workspaceRegistry.get(draft.workspaceId);
        if (!workspace || ctx.agents.get(agent.id) !== agent) throw new Error("Draft workspace is no longer available");
        const store = ctx.get("sessionPersistence");
        if (!store) throw new Error("Cannot save this conversation");
        if (!draft.handle) {
            draft.handle = await store.create(session.header, { deephandInput: session });
            draft.data.handle = draft.handle;
        }
        await draft.handle.drainLive();
        await draft.handle.flush();
        if (ctx.agents.get(agent.id) !== agent) throw new Error("Draft is no longer active");
        await workspace.attachSession(agent.id);
        dhDrafts.delete(agent.id);
    })().finally(() => { draft.publishing = undefined; });
    return draft.publishing;
}

