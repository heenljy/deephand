/* deephand UI adapter. Uses public services shipped in the Android rc.2 runtime. */
window.__ModuleLoader__.load({
  id: 'dsh-deephand-preview',
  factory: require => {
    const inject = ['sidebarRight', 'sessions', 'workspaces', 'uiWorkspace']

    function apply(ctx) {
      let stopEvents = null
      let chatWorkspaceId = null
      let lastWorkWorkspaceId = null
      let ensuringChatWorkspace = null
      let reconcilePromise = null
      let reconcileAgain = false
      let watchedSessionId = null
      let watchedBinding = null
      let active = true
      const workspaceReadyWaiters = new Set()
      const pendingModes = new Map()
      const draftByFolder = new Map()
      const opening = new Map()
      const draftOwner = id => {
        for(const [folder, key] of draftByFolder) if(key===id) return folder
      }
      const hasSavedDraft = id => {
        try {
          if(localStorage.getItem('dsh.composer-draft-attachments-unloaded.'+id)!==null)return true
          const raw = localStorage.getItem('dsh.conversation.'+id)
          if(raw===null)return false
          const saved = JSON.parse(raw)
          if (saved.view != null || saved.viewRequest != null ||
              Object.keys(saved).some(k=>!['draft','view','viewRequest'].includes(k)))return true
          const draft = saved.draft
          if(typeof draft==='string')return draft.length>0
          if(!draft||typeof draft.text!=='string')return true
          return !!(draft.text || draft.command != null ||
            [draft.references,draft.quotes].some(v=>v!==undefined && (!Array.isArray(v)||v.length)) ||
            Object.keys(draft).some(k=>!['text','references','quotes','command'].includes(k)))
        } catch {return true}
      }
      globalThis.__dhDraftOwner=draftOwner
      globalThis.__dhHasSavedDraft=hasSavedDraft

      const rows = () => ctx.sessions.list.getSnapshot().byId

      function currentSession() {
        const byId = rows()
        for (const [id, row] of Object.entries(byId)) {
          if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return { id, row }
        }
        return null
      }

      function modeOf(id, row) {
        const projected = row && row.projectionValues && row.projectionValues.agentPreset
        if (typeof projected === 'string' && projected) {
          pendingModes.delete(id)
          return projected
        }
        return pendingModes.get(id) || 'chat'
      }

      function workspaceSnapshot() {
        return ctx.workspaces.list.getSnapshot()
      }

      function isChatWorkspace(workspace) {
        return !!workspace && (workspace.workspaceId === chatWorkspaceId || /[\\/]\.dsh-chat$/.test(workspace.path))
      }

      function ownerOf(sessionId) {
        return workspaceSnapshot().items.find(workspace => workspace.sessionIds.includes(sessionId) || workspace.workspaceId===draftOwner(sessionId))
      }

      function refreshWorkspaceIds() {
        const items = workspaceSnapshot().items
        const chat = items.find(isChatWorkspace)
        chatWorkspaceId = chat ? chat.workspaceId : null
        const current = currentSession()
        const currentOwner = current && ownerOf(current.id)
        if (currentOwner && !isChatWorkspace(currentOwner)) lastWorkWorkspaceId = currentOwner.workspaceId
        if (!lastWorkWorkspaceId || !items.some(item => item.workspaceId === lastWorkWorkspaceId)) {
          const regular = items.find(item => !isChatWorkspace(item))
          lastWorkWorkspaceId = regular ? regular.workspaceId : null
        }
      }

      function waitForWorkspaceReady() {
        if (workspaceSnapshot().phase === 'ready') return Promise.resolve(true)
        return new Promise(resolve => {
          let timer = null
          let stop = () => {}
          const finish = ready => {
            if (!workspaceReadyWaiters.delete(finish)) return
            if (timer !== null) clearTimeout(timer)
            stop()
            resolve(ready)
          }
          workspaceReadyWaiters.add(finish)
          stop = ctx.workspaces.list.subscribe(() => {
            if (workspaceSnapshot().phase === 'ready') finish(true)
          })
          timer = setTimeout(() => finish(false), 5000)
        })
      }

      async function ensureChatWorkspace() {
        refreshWorkspaceIds()
        if (chatWorkspaceId) return chatWorkspaceId
        if (ensuringChatWorkspace) return ensuringChatWorkspace
        ensuringChatWorkspace = (async () => {
          if (!await waitForWorkspaceReady() || !active) return null
          refreshWorkspaceIds()
          const existing = workspaceSnapshot().items.find(isChatWorkspace)
          if (existing) {
            chatWorkspaceId = existing.workspaceId
            return chatWorkspaceId
          }
          const base = workspaceSnapshot().items.find(item => item.workspaceId === lastWorkWorkspaceId)
            || workspaceSnapshot().items.find(item => !isChatWorkspace(item))
          if (!base) {
            const files = globalThis.dshSessionFiles
            const root = files && files.root()
            if (!root) return null
            const initial = await ctx.workspaces.create({path:root})
            lastWorkWorkspaceId = initial.workspaceId
          }
          const bridge = globalThis.dshSessionFiles
          const ensured = bridge && typeof bridge.ensureChatWorkspace === 'function'
            ? bridge.ensureChatWorkspace()
            : ''
          const nativeRoot = bridge && typeof bridge.root === 'function' ? bridge.root() : ''
          const path = typeof ensured === 'string' && ensured
            ? ensured
            : (typeof nativeRoot === 'string' && nativeRoot
                ? nativeRoot.replace(/[\\/]+$/, '') + '/.dsh-chat'
                : base.path.replace(/[\\/]+$/, '') + '/.dsh-chat')
          const workspace = await ctx.workspaces.create({ path })
          chatWorkspaceId = workspace.workspaceId
          if (workspace.title !== '对话') {
            try { await ctx.workspaces.rename(workspace.workspaceId, '对话') }
            catch (error) { console.warn('chat workspace rename failed:', error) }
          }
          return workspace.workspaceId
        })().catch(error => {
          console.warn('chat workspace registration failed:', error)
          return null
        }).finally(() => { ensuringChatWorkspace = null })
        return ensuringChatWorkspace
      }

      async function targetWorkspace(mode, preferred) {
        refreshWorkspaceIds()
        if (mode === 'chat') {
          const chat = await ensureChatWorkspace()
          if (chat) return chat
        }
        const items = workspaceSnapshot().items
        const requested = items.find(item => item.workspaceId === preferred)
        if (requested && !isChatWorkspace(requested)) {
          lastWorkWorkspaceId = requested.workspaceId
          return requested.workspaceId
        }
        const remembered = items.find(item => item.workspaceId === lastWorkWorkspaceId)
        const regular = remembered || items.find(item => !isChatWorkspace(item))
        if (regular) lastWorkWorkspaceId = regular.workspaceId
        return regular ? regular.workspaceId : null
      }

      const originalCreate = ctx.sessions.create
      const ownCreate = Object.prototype.hasOwnProperty.call(ctx.sessions, 'create')
      async function routedCreate(options = {}) {
        // DSH may reuse a blank session on startup or New. Its directory is immutable.
        if (options.sessionId && options.cwd === undefined) {
          const owner = ownerOf(options.sessionId)
          if (owner) {
            const id = await originalCreate.call(ctx.sessions, { ...options, workspaceId: owner.workspaceId })
            if (!rows()[id]?.projectionValues?.agentPreset) {
              pendingModes.set(id, options.agentPreset || (isChatWorkspace(owner) ? 'chat' : 'work'))
            }
            return id
          }
        }
        if (options.cwd !== undefined) return await originalCreate.call(ctx.sessions, options)
        const named = options.sessionId && rows()[options.sessionId]
        const mode = options.agentPreset
          || (named && modeOf(options.sessionId, named))
          || 'chat'
        const workspaceId = await targetWorkspace(mode, options.workspaceId)
        if (!workspaceId) return await originalCreate.call(ctx.sessions, options)
        const request = { ...options, workspaceId, agentPreset:mode }
        if(options.sessionId || !['chat','work'].includes(mode))return originalCreate.call(ctx.sessions,request)
        if(!draftByFolder.has(workspaceId)){
          try {
            const prior=localStorage.getItem('deephand.draft.'+workspaceId)
            const row=prior&&rows()[prior]
            if(row?.blank && !row.running && !ownerOf(prior) &&
              workspaceSnapshot().items.some(w=>w.workspaceId===workspaceId&&w.path===row.cwd))draftByFolder.set(workspaceId,prior)
          } catch {}
        }
        const cached=draftByFolder.get(workspaceId)
        if(cached && rows()[cached]?.blank && !rows()[cached]?.running &&
          !workspaceSnapshot().items.some(w=>w.sessionIds.includes(cached))) return cached
        if(opening.has(workspaceId))return opening.get(workspaceId)
        const attempt=(async()=>{
          const id=await originalCreate.call(ctx.sessions,request)
          pendingModes.set(id,mode)
          draftByFolder.set(workspaceId,id)
          // Keep unsent text/references across process restarts even though the
          // editor's temporary binding changes. Never copy a sent conversation.
          try {
            const key='deephand.draft.'+workspaceId
            const old=localStorage.getItem(key)
            if (old && old!==id && !rows()[old] && hasSavedDraft(old) &&
              !workspaceSnapshot().items.some(w=>w.sessionIds.includes(old)) &&
              !localStorage.getItem('dsh.conversation.'+id)) {
              localStorage.setItem('dsh.conversation.'+id,localStorage.getItem('dsh.conversation.'+old))
            }
            localStorage.setItem(key,id)
          } catch {}
          return id
        })().finally(()=>opening.delete(workspaceId))
        opening.set(workspaceId,attempt)
        return attempt
      }
      ctx.sessions.create = routedCreate

      const state = () => {
        const current = currentSession()
        const sessionId = current && current.id
        const row = current && current.row
        return {
          sessionId: sessionId || null,
          cwd: row && typeof row.cwd === 'string' ? row.cwd : null,
          mode: row ? modeOf(sessionId, row) : null,
          expanded: !!sessionId && ctx.sidebarRight.isExpanded(),
        }
      }

      const notify = () => window.dispatchEvent(new CustomEvent('dsh-state-changed'))

      function currentBinding(sessionId) {
        return typeof ctx.sessions.binding === 'function' ? ctx.sessions.binding(sessionId) : undefined
      }

      function watchCurrentSession() {
        const sessionId = state().sessionId
        const binding = sessionId && currentBinding(sessionId)
        if (sessionId === watchedSessionId && binding === watchedBinding) {
          notify()
          return
        }
        if (stopEvents) stopEvents()
        stopEvents = null
        watchedSessionId = sessionId
        watchedBinding = binding
        if (binding && binding.eventSource && typeof binding.eventSource.subscribe === 'function') {
          stopEvents = binding.eventSource.subscribe(notify)
        }
        notify()
      }

      // A preset switch must not rewrite the blank attached to the old directory.
      // Ask the workspace controller to reuse its own compatible blank instead.
      let switching = false
      function switchBlank(mode) {
        const source = currentSession()
        if (!source?.row.blank || (mode !== 'chat' && mode !== 'work')) return false
        if (switching || mode === modeOf(source.id, source.row)) return true
        switching = true
        globalThis.__dshSwitchingBlank = true
        const valid = () => {
          const latest = currentSession()
          return active && latest?.id === source.id && latest.row.blank
        }
        ;(async () => {
          const desired = await targetWorkspace(mode, ownerOf(source.id)?.workspaceId)
          if (!desired || !valid()) return
          const nextId = await ctx.uiWorkspace.connectWorkspace(desired, { agentPreset: mode })
          if (valid()) ctx.uiWorkspace.openSession(nextId)
        })().catch(error => console.warn('blank mode switch failed:', error))
          .finally(() => {
            switching = false
            if (active) requestAnimationFrame(() => {
              if (!active || switching) return
              delete globalThis.__dshSwitchingBlank
              notify()
            })
          })
        return true
      }

      async function reconcileModeWorkspace() {
        if (!active) return
        refreshWorkspaceIds()
        // Do not auto-register Work or .dsh-chat before the first directory choice.
        const snapshot = workspaceSnapshot()
        if (snapshot.phase !== 'ready' || !snapshot.items.length) return
        await ensureChatWorkspace()
        if (!active) return
        const current = currentSession()
        if (!current || !current.row.blank) return
        const sourceId = current.id
        const mode = modeOf(current.id, current.row)
        const owner = ownerOf(current.id)
        const desired = await targetWorkspace(mode, owner && owner.workspaceId)
        if (!active) return
        const latest = currentSession()
        if (!latest || latest.id !== sourceId || !latest.row.blank || modeOf(latest.id, latest.row) !== mode) return
        if (!desired || (owner && owner.workspaceId === desired)) return
        try {
          const nextId = await ctx.uiWorkspace.connectWorkspace(desired, { agentPreset: mode })
          pendingModes.set(nextId, mode)
          const stillCurrent = currentSession()
          if (!active || !stillCurrent || stillCurrent.id !== sourceId || !stillCurrent.row.blank
            || modeOf(stillCurrent.id, stillCurrent.row) !== mode) return
          ctx.uiWorkspace.openSession(nextId)
        } catch (error) {
          console.warn('mode workspace switch failed:', error)
        }
      }

      function scheduleReconcile() {
        for(const [folder,id] of draftByFolder) {
          if(workspaceSnapshot().items.some(w=>w.sessionIds.includes(id)) || rows()[id]?.blank===false) {
            draftByFolder.delete(folder)
            try {localStorage.removeItem('deephand.draft.'+folder)} catch {}
          }
        }
        notify()
        watchCurrentSession()
        reconcileAgain = true
        if (reconcilePromise) return
        reconcilePromise = Promise.resolve().then(async () => {
          while (active && reconcileAgain) {
            reconcileAgain = false
            await reconcileModeWorkspace()
          }
        }).finally(() => {
          reconcilePromise = null
          if (active && reconcileAgain) scheduleReconcile()
        })
      }

      async function completeEventWindow(sessionId, binding) {
        let complete = true
        for (let page = 0; page < 100; page += 1) {
          if (state().sessionId !== sessionId || currentBinding(sessionId) !== binding) {
            return { entries: [], complete: false, stale: true }
          }
          const before = binding.eventSource.getSnapshot()
          if (!before.hasMore) return { entries: before.entries, complete }
          await binding.session.loadOlder()
          const after = binding.eventSource.getSnapshot()
          if (after.revision === before.revision && after.hasMore) {
            complete = false
            return { entries: after.entries, complete }
          }
        }
        return { entries: binding.eventSource.getSnapshot().entries, complete: false }
      }

      function nonBlank(value) {
        return typeof value === 'string' && value.trim() ? value : null
      }

      function mutationArgument(name, raw) {
        let args
        try { args = typeof raw === "string" ? JSON.parse(raw) : raw } catch (error) { return null }
        if (!args || typeof args !== 'object' || Array.isArray(args)) return null
        if (['write','edit','read','read_file','write_file','edit_file','view'].includes(name)) return nonBlank(args.file_path) || nonBlank(args.path) || nonBlank(args.filePath)
        if (name === 'str_replace_editor') {
          return nonBlank(args.path) || nonBlank(args.file_path)
        }
        return null
      }

      function durablePaths(entries) {
        const calls = new Map()
        const paths = []
        const changesByTurn = new Map()
        for (const entry of entries) {
          const event = entry && entry.type === 'event' ? entry.event : null
          if (!event) continue
          if (event.type === 'tool/call') {
            calls.set(String(event.data.callId), mutationArgument(event.data.name, event.data.arguments))
            continue
          }
          if (event.type === 'tool/result' && event.data.message && event.data.message.isError !== true) {
            const source = event.data.message.source
            const callId = source && String(source.callId)
            if (!callId || !calls.has(callId)) continue
            const fallback = calls.get(callId)
            const recorded = event.data.meta && nonBlank(event.data.meta.path)
            if (recorded || fallback) paths.push(recorded || fallback)
            continue
          }
          if (event.type === 'deliverables/presented' && event.data && Array.isArray(event.data.files)) {
            for (const file of event.data.files) {
              const presented = file && nonBlank(file.path)
              if (presented) paths.push(presented)
            }
            continue
          }
          if (event.type === 'workspace/changes' && event.data && Number.isSafeInteger(event.data.turn)) {
            changesByTurn.set(event.data.turn, event.seq)
          }
        }
        return { paths, changeSeqs: [...changesByTurn.values()] }
      }

      async function changedPaths(sessionId, seqs) {
        const groups = []
        let complete = true
        for (let start = 0; start < seqs.length; start += 8) {
          const batch = await Promise.all(seqs.slice(start, start + 8).map(async seq => {
            try {
              const query = new URLSearchParams({ sessionId, seq: String(seq) })
              const response = await fetch('api/changes.summary?' + query)
              if (!response.ok) { complete = false; return [] }
              const summary = await response.json()
              if (!Array.isArray(summary.files)) { complete = false; return [] }
              return summary.files.map(file => file && nonBlank(file.path)).filter(Boolean)
            } catch (error) { complete = false; return [] }
          }))
          groups.push(...batch)
        }
        return { paths: groups.flat(), complete }
      }

      async function sessionFiles(sessionId) {
        if (!sessionId || state().sessionId !== sessionId) {
          return { paths: [], complete: false, stale: true }
        }
        const binding = currentBinding(sessionId)
        if (!binding || !binding.eventSource || !binding.session) {
          return { paths: [], complete: false, error: '会话记录尚未就绪' }
        }
        const window = await completeEventWindow(sessionId, binding)
        if (window.stale) return window
        const durable = durablePaths(window.entries)
        const summarized = await changedPaths(sessionId, durable.changeSeqs)
        if (state().sessionId !== sessionId || currentBinding(sessionId) !== binding) {
          return { paths: [], complete: false, stale: true }
        }
        return {
          paths: [...new Set([...durable.paths, ...summarized.paths])],
          complete: window.complete && summarized.complete,
        }
      }

      const open = (address, sessionId) => {
        try {
          if (state().sessionId !== sessionId) return '会话已切换，请重新打开文件面板'
          ctx.sidebarRight.openResource(address)
          return ''
        } catch (error) { return String(error.message || error) }
      }
      const close = sessionId => {
        if (state().sessionId !== sessionId) return
        if (ctx.sidebarRight.isExpanded()) ctx.sidebarRight.toggleExpanded()
      }

      // A mounted shell is not a restored conversation. Native startup consumes
      // this live predicate; later deliberate navigation to the welcome page is
      // unaffected because the native handshake runs only while Splash is open.
      const startupReady = () => {
        if (!active || ensuringChatWorkspace || reconcilePromise || reconcileAgain) return false
        if (workspaceSnapshot().phase !== 'ready'
          || ctx.sessions.list.getSnapshot().phase !== 'ready') return false
        const current = currentSession()
        if (!current && !workspaceSnapshot().items.length && !ctx.sessions.list.getSnapshot().ids.length) return true
        return !!(current && current.row.cwd
          && current.row.projectionValues && current.row.projectionValues.agentPreset)
      }
      globalThis.__dshStartupReady = startupReady
      globalThis.__dshSwitchBlank = switchBlank
      globalThis.__dshUiState = state
      globalThis.__dshSessionFiles = sessionFiles
      globalThis.__dshOpenPreview = open
      globalThis.__dshClosePreview = close
      // Old app versions stored composer placeholders. Inspect the browser's
      // draft before offering a cold record to the host's stricter log check.
      let swept=false
      async function clearOldPlaceholders(){
        if (!active || swept || !globalThis.dshSessionFiles || !startupReady()) return
        swept=true
        const candidates=new Set(workspaceSnapshot().items.flatMap(w=>w.sessionIds))
        let changed=false
        for(const id of candidates) {
          if(!active)break
          const row=rows()[id], ws=workspaceSnapshot()
          if(!row || row.blank!==true || row.running || row.title?.trim() || row.origin || row.parentId ||
             row.retainedBy?.mainView || row.projectionValues?.sessionListMetadata?.blank!==true ||
             ws.archivedSessionIds.includes(id) || ws.pinnedSessionIds.includes(id) ||
             hasSavedDraft(id) || row.agentAvailable===true)continue
          try {
            const res=await fetch('/api/mobile-nav.session.delete',{method:'POST',
              headers:{'Content-Type':'application/json'},body:JSON.stringify({pristineSessionId:id})})
            if(res.ok && (await res.json()).deleted===id)changed=true
          } catch {}
        }
        if(changed&&active)await ctx.sessions.refresh()
      }
      const cleanupTimer=setInterval(()=>{
        if(!active || swept){clearInterval(cleanupTimer);return}
        clearOldPlaceholders().catch(()=>{})
      },1200)
      const stopList = ctx.sessions.list.subscribe(scheduleReconcile)
      const stopWorkspaces = ctx.workspaces.list.subscribe(scheduleReconcile)
      const stopSelection = ctx.sidebarRight.mounted.subscribe(watchCurrentSession)
      watchCurrentSession()
      scheduleReconcile()
      ctx.effect(() => () => {
        active = false
        clearInterval(cleanupTimer)
        stopList()
        stopWorkspaces()
        stopSelection()
        if (stopEvents) stopEvents()
        watchedSessionId = null
        watchedBinding = null
        if (ctx.sessions.create === routedCreate) {
          if (ownCreate) ctx.sessions.create = originalCreate
          else delete ctx.sessions.create
        }
        pendingModes.clear()
        for (const finish of [...workspaceReadyWaiters]) finish(false)
        if (globalThis.__dshUiState === state) {
          delete globalThis.__dshStartupReady
          delete globalThis.__dhDraftOwner
          delete globalThis.__dhHasSavedDraft
          delete globalThis.__dshSwitchingBlank
          delete globalThis.__dshSwitchBlank
          delete globalThis.__dshUiState
          delete globalThis.__dshSessionFiles
          delete globalThis.__dshOpenPreview
          delete globalThis.__dshClosePreview
          notify()
        }
      })
    }
    return { apply, inject }
  },
})

