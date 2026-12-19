/*
 * deephand：悬浮按钮的定位 + 文件页返回按钮。
 *
 * CSS 已经负责外观（外框、圆角、图标 mask、主题色），这里只做两件事：
 *   1. 用内联 !important 强制定位/尺寸（站点对 top/width 用了 !important，外层的赢不了）
 *   2. 文件页时插入圆形返回按钮
 *
 * 颜色：从输入框卡片取底色，按亮度算描边，文字色当图标色，
 * 结果写进 --dsh-surface / --dsh-border / --dsh-icon 给 CSS 用。
 */
(function () {
  if (window.__dshUiTweak) { window.__dshUiTweak.apply(); return 'ok' }
  var cleanup = []
  var disposed = false
  // Apply the foreground, background and icon palette in one paint. A color
  // transition across opposite themes can make pressed controls disappear.
  var unlockTheme=0
  function syncPalette(){
    var root=document.documentElement
    root.classList.add('dh-palette-swap')
    cancelAnimationFrame(unlockTheme)
    unlockTheme=requestAnimationFrame(function(){
      unlockTheme=requestAnimationFrame(function(){root.classList.remove('dh-palette-swap')})
    })
  }
  var themeObserver=new MutationObserver(syncPalette)
  themeObserver.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['data-ds-dark-theme']})
  window.addEventListener('deephand-palette',syncPalette)
  var panelContext = null
  var fileRows = []
  var filesRequest = 0

  function sat() {
    var v = getComputedStyle(document.documentElement).getPropertyValue('--dsh-sat')
    return (v || '0px').trim()
  }

  function safePx(name) {
    return Math.max(0, parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0)
  }

  function parse(c) {
    var hex = /^#([0-9a-f]{6})$/i.exec(c || '')
    if (hex) return [0, 2, 4].map(function (i) { return parseInt(hex[1].slice(i, i + 2), 16) })
    var m = /rgba?\(([^)]+)\)/.exec(c || '')
    if (!m) return null
    var p = m[1].split(',').map(function (s) { return parseFloat(s) })
    return p.length >= 3 ? p : null
  }

  function luminance(c) {
    var p = parse(c)
    if (!p) return 255
    return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]
  }

  function mix(base, target, amount) {
    var a = parse(base)
    var b = parse(target)
    if (!a || !b) return base
    return 'rgb(' + [0, 1, 2].map(function (i) {
      return Math.round(a[i] + (b[i] - a[i]) * amount)
    }).join(',') + ')'
  }

  /* 把当前主题色写进 CSS 变量 */
  function publishVars() {
    var card = document.querySelector('[class*="uV2eYG_card"]')
    var cs = card ? getComputedStyle(card) : null
    var text = getComputedStyle(document.body).color || 'rgb(26,29,33)'
    var light = luminance(text) < 150   /* 文字是深色 → 浅色主题 */
    var bg = cs ? cs.backgroundColor : ''
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') {
      bg = light ? '#ffffff' : '#1c1c1e'
    }
    var border = mix(bg, light ? '#000000' : '#ffffff', light ? 0.22 : 0.22)
    /* 浮动按钮单独取色：浅色用淡灰边，深色用比底色更深的边，避免亮白描边。 */
    var floatBorder = mix(bg, '#000000', light ? 0.10 : 0.35)
    var s = document.documentElement.style
    s.setProperty('--dsh-surface', bg)
    s.setProperty('--dsh-border', border)
    s.setProperty('--dsh-float-border', floatBorder)
    s.setProperty('--dsh-float-shadow', light
      ? '0 1px 2px rgba(0,0,0,0.06)'
      : '0 1px 2px rgba(0,0,0,0.28)')
    s.setProperty('--dsh-icon', text)
  }

  /*
   * 站点把 top / width / height 写成了 !important（还在 cascade layer 里），
   * CSS 打不过，只能内联 !important。两个按钮尺寸必须在这里统一，
   * 否则会出现一个 40px、一个 36px 的情况。
   */
  function pin(btn, side) {
    if (!btn) return
    var s = btn.style
    s.setProperty('position', 'fixed', 'important')
    /*
     * 上边距按旧手机实测对齐：按钮上边缘约占屏高 6.2%。
     * 早先用 sat+8（新机 40px ≈ 5.1%）比旧机高了约 10px，
     * 用户对比两个页面都觉得位置偏，改成 sat+18。
     */
    s.setProperty('top', 'calc(' + sat() + ' + 18px)', 'important')
    s.setProperty(side, '16px', 'important')
    s.setProperty(side === 'left' ? 'right' : 'left', 'auto', 'important')
    s.setProperty('width', '40px', 'important')
    s.setProperty('height', '40px', 'important')
    s.setProperty('min-width', '40px', 'important')
    s.setProperty('min-height', '40px', 'important')
    s.setProperty('border-radius', '50%', 'important')
    s.setProperty('box-sizing', 'border-box', 'important')
    s.setProperty('z-index', '300', 'important')
    s.setProperty('display', 'inline-flex', 'important')
    /*
     * 校准：position:fixed 在某些容器里会被祖先的 padding 带偏
     * （会话页的 wSkVaW_header 有 padding-top，把按钮额外推下约 38px，
     * 首页没有这层，于是两个页面位置对不上）。
     * 设完样式后量一次真实位置，用负 margin 拉回目标点，谁推就抵消谁。
     */
    /*
     * 校准必须推迟到下一帧：同步读取时 React 还没把按钮挂进
     * wSkVaW_headerActions，包含块尚未生效，量到的是未偏移的位置
     * （dy 恒为 0）；等一帧后 header 的 padding 才把按钮推下去。
     */
    /* 只登记目标点；实际修正由下面那个 250ms 的校准循环持续完成 */
    /* 注意：sat() 返回的是 "32px" 字符串，必须用 safePx 转数字，
       否则 sat() + 18 会拼成 "32px18"，dy 变 NaN，补偿永远不触发。 */
    btn.__pinTarget = { top: safePx('--dsh-sat') + 18, side: side }
  }

  function hostState() {
    try { return typeof window.__dshUiState === 'function' ? window.__dshUiState() : {} } catch (e) { return {} }
  }
  function readMode() { return hostState().mode === 'work' ? 'work' : 'chat' }
  function validPanel() {
    var now = hostState()
    return panelContext && now.mode === 'work' && now.sessionId === panelContext.sessionId && now.cwd === panelContext.cwd
  }

  /*
   * 模式切换时站点要把会话从 .dsh-chat 换到工作区（或反向），
   * 这段时间 projectionValues.agentPreset 会抖几帧、DOM 也会重建。
   * 直接跟着 mode 改显隐，用户看到的就是文件夹/工作区胶囊闪几下。
   *
   * 这里给模式加一个稳定窗口：只有新值持续 MODE_SETTLE_MS 才真正生效，
   * 过渡期沿用上一次稳定值，并把相关控件临时藏起来（不显示中间态）。
   */
  var chromeMode = null
  var workSince = 0
  var showTimer = 0
  var SHOW_SETTLE_MS = 350

  /*
   * 模式相关的显隐，两个方向要区别对待（实测结论）：
   *
   *   chat → work：要「显示」文件夹/工作区胶囊。但会话这时正从 .dsh-chat 换到
   *                工作区，DOM 会先渲染一版旧数据再刷新——立刻显示就会闪。
   *                所以等状态稳定 SHOW_SETTLE_MS 再显示。
   *
   *   work → chat：要「隐藏」。隐藏没有副作用，必须立刻做；晚一帧用户就看见
   *                胶囊多赖了一会儿（上一版加 320ms 窗口就是这么闪的）。
   *
   *   mode 缺失（切换中间态）：沿用上一次的值，不动显隐。
   */
  function readChromeMode() {
    var raw = hostState().mode
    var now = Date.now()
    if (raw !== 'chat' && raw !== 'work') {
      return { mode: chromeMode || 'chat', settled: false }
    }
    if (raw === 'chat') {
      chromeMode = 'chat'
      workSince = 0
      return { mode: 'chat', settled: true }
    }
    /* raw === 'work' */
    if (chromeMode === null || chromeMode === 'work') {
      chromeMode = 'work'
      return { mode: 'work', settled: true }
    }
    if (!workSince) workSince = now
    if (now - workSince >= SHOW_SETTLE_MS) {
      chromeMode = 'work'
      workSince = 0
      return { mode: 'work', settled: true }
    }
    /* 等稳定期间不会有新的 DOM 变更，自己补一次重算，否则永远不显示 */
    if (!showTimer) {
      showTimer = setTimeout(function () {
        showTimer = 0
        schedule()
      }, SHOW_SETTLE_MS + 20)
    }
    return { mode: chromeMode, settled: false }
  }

  function applyHeader() {
    pin(document.querySelector('[data-mobile-nav="toggle"]'), 'left')
    pin(document.querySelector('[class*="pI_x6G_frame"] > button'), 'left')
    var chrome = readChromeMode()
    var showChrome = chrome.mode === 'work' && chrome.settled
    var heroActive=!!document.querySelector('.wSkVaW_composerHero,.wSkVaW_heroWorkspaceRow,.wSkVaW_root[data-phase=hero]')
    var showFiles=showChrome&&!heroActive&&!!hostState().sessionId
    var files = document.querySelector('[data-mobile-nav="files"]')
    var fallback=document.getElementById('dh-work-files')
    if (showFiles && !hostState().expanded && !files && document.querySelector('.uV2eYG_card')) {
      if(!fallback){
        fallback=document.createElement('button')
        fallback.id='dh-work-files'
        fallback.setAttribute('aria-label','本对话文件')
        fallback.innerHTML=dhIcon('folder')
        fallback.onclick=function(){ensureFilesPanel();openFilesPanel()}
        document.body.appendChild(fallback)
      }
      pin(fallback,'right')
    } else if(fallback)fallback.remove()
    if (files) {
      if (showFiles) {
        pin(files, 'right')
        files.style.removeProperty('display')
      } else {
        /* 对话模式、或正处在「切到工作模式」的过渡期：先不显示 */
        files.style.setProperty('display', 'none', 'important')
      }
    }
    var workspaceRow = document.querySelector('[class*="wSkVaW_heroWorkspaceRow"]')
    var workspaceChip = workspaceRow && workspaceRow.querySelector('button.pXSMma_workspace')
    if (workspaceChip) {
      /*
       * 只在「工作模式且状态已稳定」时显示。
       * 过渡期隐藏是必要的：站点这时会先用旧数据渲染一版，直接显示就会闪。
       */
      if (showChrome) workspaceChip.style.removeProperty('display')
      else workspaceChip.style.setProperty('display', 'none', 'important')
    }
  }

  function ensurePreviewBack() {
    var btn = document.getElementById('dsh-preview-back')
    if (!hostState().expanded) { if (btn) btn.remove(); return }
    if (btn) return
    btn = document.createElement('button')
    btn.id = 'dsh-preview-back'
    btn.setAttribute('aria-label', '返回')
    btn.className = 'dsh-preview-back'
    btn.addEventListener('click', function () {
      var state = hostState()
      if (typeof window.__dshClosePreview === 'function') window.__dshClosePreview(state.sessionId)
      applyAll()
    })
    document.body.appendChild(btn)
  }

  /*
   * 旧的文件浏览器返回键。
   *
   * 文件浏览器那套（点文件夹打开标签页）已经被砍掉，这个逻辑留着只会误伤：
   * 页面上常驻一个 0×0 的 _tabHost_，判定成立后就把工作模式的文件夹按钮
   * 隐藏了，用户看到的就是「文件夹按钮变成返回按钮」。
   * 现在返回键只由预览页自己提供（#dsh-preview-back），这里直接空转。
   */
  /*
   * 旧的「文件页返回键」逻辑已停用。
   * 它会给文件夹按钮写 display:none，把「工作模式显示文件夹」的规则顶掉，
   * 表现就是文件夹按钮变成返回按钮。预览页的返回由 #dsh-preview-back 负责。
   */
  function ensureBack() {
    var stale = document.getElementById('dsh-back')
    if (stale) stale.parentNode.removeChild(stale)
  }



  /*
   * 设置浮层：站点用自己的 !important 锁定 top，CSS 改不动（cascade layer），
   * 只能用内联 !important 把它推到状态栏下方。
   */
  var shapes={"menu":"M3 6h18M3 12h18M3 18h12","folder":"M2.5 7a2.5 2.5 0 0 1 2.5-2.5h4l2.8 3H19A2.5 2.5 0 0 1 21.5 10v7.5A2.5 2.5 0 0 1 19 20H5a2.5 2.5 0 0 1-2.5-2.5ZM3 10.5h18","plus":"M3.5 12h17M12 3.5v17","down":"M7 10L12 15 17 10","next":"M10 7L15 12 10 17","back":"M15 5L8 12 15 19","close":"M5.5 5.5l13 13m0-13-13 13","send":"M12 20.5v-17M4.5 11 12 3.5l7.5 7.5","wave":"M3 10V14M7.5 5V19M12 2V22M16.5 7V17M21 9V15","file":"M5 2H14L20 8V22H5ZM14 2V8H20M9 13H16M9 17H14","chat":"M4 17A10 9 0 1 1 8 20L3 21Z","edit":"M13 4H5Q3 4 3 6V19Q3 21 5 21H18Q20 21 20 19V12M9 15L10 11 19 2 22 5 13 14Z","check":"M4 13L9 18 20 6","dots":"M4.5 12h.1M12 12h.1M19.5 12h.1","download":"M12 3V16M6 10L12 16L18 10M4 17V21H20V17","copy":"M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2","sound":"M11 4L5 9H2V15H5L11 20ZM15 8Q19 12 15 16M18 5Q25 12 18 19","redo":"M20 9A9 9 0 1 0 20 16M20 3V9H14","user":"M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7M4 21Q4 14 12 14T20 21","sun":"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1","link":"M8 10L5 13A4 4 0 0 0 11 19L14 16M16 14L19 11A4 4 0 0 0 13 5L10 8M8 16L16 8","code":"M7 6L2 12L7 18M17 6L22 12L17 18M14 3L10 21","sliders":"M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z","play":"M6 3L21 12L6 21Z","stop":"M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1Z","pulse":"M2 12H7L10 4L14 20L17 12H22","search":"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6","alert":"M12 3L22 21H2ZM12 10V14M12 17V17.3","layers":"M2 7L12 2L22 7L12 12ZM2 12L12 17L22 12M2 17L12 22L22 17","clip":"M20.4 11.5 12.6 19.3a5.7 5.7 0 0 1-8.1-8.1l7.3-7.3a3.8 3.8 0 0 1 5.4 5.4l-7.3 7.3a1.9 1.9 0 0 1-2.7-2.7l7-7","db":"M3.5 6.4a8.5 3.4 0 1 0 17 0 8.5 3.4 0 1 0-17 0Zm0 0v11.2a8.5 3.4 0 0 0 17 0V6.4M3.5 12a8.5 3.4 0 0 0 17 0","trash":"M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7M14 10v7","pin":"M9 4H20L18 7L16 12L18 15L15 18L6 9L9 6ZM10 14L3 21","archive":"M3 4H21V9H3ZM5 9V20H19V9M10 13H14","share":"M12 15V2m-5 5 5-5 5 5M5 10H4a1 1 0 0 0-1 1v8a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8a1 1 0 0 0-1-1h-1","gauge":"M4 19a10 10 0 1 1 16 0M12 15l5-6M12 15h.2","mic":"M8 6.5a4 4 0 1 1 8 0V11a4 4 0 1 1-8 0ZM4.5 11a7.5 7.5 0 0 0 15 0M12 18.5v3","memory":"M12 21s-8-4-8-11V4h4q4 0 4 4v13ZM12 21s8-4 8-11V4h-4q-4 0-4 4M7.5 9l4.5 4.5L16.5 9","personCards":"M7 3h12a2 2 0 0 1 2 2v12M5 6h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM13 11.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM6.5 18c1-3.2 7-3.2 8 0","horizon":"M3 17h18M6 20h12M6 14a6 6 0 1 1 12 0M12 2v1M3 6l1 1M21 6l-1 1","feather":"M4 20 16 8M6 18l1-7 7-7a4 4 0 0 1 6 6l-4 4h-4l2 2-2 2Z","lens":"M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z","orbit":"M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM4 15C0 9 5 3 11 3M20 9c4 6-1 12-7 12M16 4h.1M8 20h.1","plugins":"M5 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm11 0h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM5 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Zm11 0h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z","schedules":"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6.5V12l4 2.5","more":"M2.5 7.5 12 3l9.5 4.5L12 12 2.5 7.5Zm0 4.5L12 16.5l9.5-4.5m-19 4.5L12 21l9.5-4.5","read":"M12 2.5 20.5 6v5c0 5-3.7 8.5-8.5 10.5C7.2 19.5 3.5 16 3.5 11V6ZM8.6 11.8l2.4 2.4 4.7-5","write":"M12 21.5C7.2 19.5 3.5 16 3.5 11V6L12 2.5 20.5 6v4M14 17l5.5-5.5 2 2L16 19l-3 1ZM8.5 9h6M8.5 13h2","full":"M12 2.5 20.5 6v5c0 5-3.7 8.5-8.5 10.5C7.2 19.5 3.5 16 3.5 11V6ZM12 7.6v5.1m0 3v.1","auto":"M12 2.5 20.5 6v5c0 5-3.7 8.5-8.5 10.5C7.2 19.5 3.5 16 3.5 11V6ZM13 7l-4 5h5l-3 4","calendar":"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18M7 15l3 3 6-5","bell":"M18 10a6 6 0 0 0-12 0c0 4-2 5-2 7h16c0-2-2-3-2-7M10 20q2 2 4 0","refresh":"M20 10a8.4 8.4 0 1 0 0 5M20 4v6h-6","folderOpen":"M3 18V7a2.5 2.5 0 0 1 2.5-2.5H9l3 3h6a2 2 0 0 1 2 2v1.5M3 18l2.3-6a1.5 1.5 0 0 1 1.4-1h14a1.3 1.3 0 0 1 1.2 1.8l-2.2 5.8a2 2 0 0 1-1.9 1.4H5a2 2 0 0 1-2-2Z","folderPlus":"M21 14v3.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h4l3 3h1M18.5 4v6m-3-3h6","newChat":"M20.8 12a8.8 8.8 0 0 1-12.5 8L3 21.2l1.2-5.3A8.8 8.8 0 1 1 20.8 12ZM8.5 12h7M12 8.5v7","agent":"M12 3v4M9.5 3h5M4 10a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Zm4.5 2.5v2m7-2v2M2 12v3m20-3v3","info":"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 11v5.5M12 7.5v.2","like":"M7 10H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h3m0-10v10h9.3a3 3 0 0 0 3-2.3L21 11.5A2 2 0 0 0 19 9h-5l.5-3.4Q15 2.5 12 2.5L10 7Z","manage":"M4 6a2 2 0 0 1 2-2h4a2.5 2.5 0 1 0 5 0h3a2 2 0 0 1 2 2v4a2.5 2.5 0 1 0 0 5v3a2 2 0 0 1-2 2h-3a2.5 2.5 0 1 0-5 0H6a2 2 0 0 1-2-2v-3a2.5 2.5 0 1 0 0-5Z","external":"M5 19 19 5M6 5h13v13","chevUp":"M7 14l5-5 5 5","branch":"M8 16.5V7.5m0 8c0-4.5 9-1.5 9-7.5M10.5 5A2.5 2.5 0 1 1 5.5 5a2.5 2.5 0 1 1 5 0ZM19.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm-9 14a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z"}
  function dhIcon(name) {
    return '<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" data-dh-glyph="'+name+'" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[name]+'"/></svg>'
  }
  function dhButton(label,icon,click,cls) {
    var b=document.createElement('button');b.type='button';b.className=cls||'dh-line'
    if(icon)b.innerHTML=dhIcon(icon)
    var t=document.createElement('span');t.textContent=label;b.appendChild(t)
    if(!cls)b.insertAdjacentHTML('beforeend',dhIcon('next'))
    b.onclick=click;return b
  }
  // Both states use the same artwork. Measure the free space above the mode bar
  // after the WebView insets are applied, including multi-line drafts.
  var heroSeat=null, whaleArt=null
  var heroObserver=new ResizeObserver(schedule)
  function positionWhale(art,row){
    var seat=row?.closest('.wSkVaW_composerSeat')||row
    if(heroSeat!==seat){
      heroObserver.disconnect()
      if(seat)heroObserver.observe(seat)
      heroSeat=seat
    }
    var sat=safePx('--dsh-sat'), kb=safePx('--dsh-kb')
    // The workspace row is briefly in transit when the main view is rebound.
    // Anchor the resting whale to the viewport, independent of that row.
    var limit=kb>80?row?.getBoundingClientRect().top:0
    if(!limit||limit<sat)limit=innerHeight-Math.max(kb,safePx('--dsh-sab'))-165
    var available=Math.max(0,limit-sat)
    var compact=kb>80||limit<innerHeight*.58+88
    var mid=compact?sat+available*.535:Math.min(innerHeight*.386,limit-140)
    art.classList.toggle('dh-compact',compact)
    art.style.setProperty('--whale-y',mid+'px')
    art.style.setProperty('--whale-room',Math.max(0,available-24)*1.6+'px')
  }
  function flowView(){
    document.documentElement.classList.toggle('dh-keyboard',safePx('--dsh-kb')>80)
    var hero=document.querySelector('.wSkVaW_composerHero .pXSMma_root')
    var work=readMode()==='work'
    if(hero){
      var mode=document.querySelector('.cubgiG_seat')
      if(mode&&mode.textContent.includes('工作模式'))work=true
      var row=document.querySelector('.wSkVaW_heroWorkspaceRow')
      if(!whaleArt){
        var art=document.createElement('div')
        art.className='dh-whale'
        art.innerHTML='<img alt="" src="/__deephand/whale.webp"><small></small><strong></strong>'
        whaleArt=art
      }
      var art=whaleArt
      var layer=hero.closest('.pI_x6G_mainPanel')||hero
      if(art.parentNode!==layer)layer.appendChild(art)
      var first=!!hero.closest('.wSkVaW_composerHero')?.querySelector('.dh-first-workspace')
      if(art.dataset.work!==String(work)||art.dataset.first!==String(first)){
        art.dataset.work=String(work)
        art.dataset.first=String(first)
        art.querySelector('small').textContent=first?'欢迎使用 deephand':work?'工作模式':'欢迎回来'
        art.querySelector('strong').textContent=first?'今天想做点什么？':work?'从什么任务开始？':'今天想聊点什么？'
      }
      if(row&&mode){
        if(!row.querySelector('.dh-modes')){
          var bar=document.createElement('div');bar.className='dh-modes'
          ;['chat','work'].forEach(function(id){
            bar.appendChild(dhButton(id==='chat'?'对话':'工作',id==='chat'?'chat':'folder',function(){
              if(this.getAttribute('aria-pressed')==='true'){mode.click();return}
              window.dispatchEvent(new CustomEvent('deephand-select-mode',{detail:id}))
            },'dh-mode'))
          })
          row.appendChild(bar)
          var hint=dhButton('了解模式','',function(){mode.click()},'dh-guide');row.appendChild(hint)
        }
        row.dataset.work=String(work)
        row.querySelectorAll('.dh-mode').forEach(function(b,i){b.setAttribute('aria-pressed',String(i===Number(work)))})
      }
      positionWhale(art,row)
    }else if(heroSeat&&!window.__dshSwitchingBlank){
      whaleArt?.remove()
      heroObserver.disconnect();heroSeat=null
    }
    var logo=document.querySelector('.hHd-Xa_logoRow')
    if(logo&&!logo.querySelector('.dh-drawer-close')){
      logo.append(dhButton('关闭侧栏','close',function(){
        document.querySelector('[data-mobile-nav="backdrop"]')?.click()
      },'dh-drawer-close'))
    }
  }
  function ensureSettings(){
    var panel=document.querySelector('.VOzbGW_panel')
    if(!panel)return
    var nav=panel.querySelector('.VOzbGW_navList')
    if(!nav)return
    var buttons=Array.from(nav.querySelectorAll('button'))
    var signature=buttons.map(b=>b.textContent.trim()).join('|')
    var shell=panel.querySelector('.dh-prefs')
    if(shell&&shell.dataset.key===signature)return
    if(shell)shell.remove()
    shell=document.createElement('div');shell.className='dh-prefs';shell.dataset.key=signature
    var title=document.createElement('div');title.className='dh-title'
    var box=document.createElement('div');box.className='dh-sections'
    shell.append(title,box);panel.appendChild(shell)
    function close(){panel.querySelector('.VOzbGW_close')?.click()}
    function heading(label,back){
      shell.dhBack=back||close
      title.replaceChildren()
      if(back)title.appendChild(dhButton('返回','back',back,'dh-round'))
      var h=document.createElement('strong');h.textContent=label;title.appendChild(h)
      title.appendChild(dhButton('关闭','close',close,'dh-round'))
      shell.dataset.child=back?'yes':'no'
    }
    function group(label){
      var h=document.createElement('div');h.className='dh-sub';h.textContent=label;box.appendChild(h)
    }
    function line(label,icon,handler,note){

      var row=dhButton(label,icon,handler)
      if(panel.dataset.dh==='hub'){
        var sub=''
        if(/账号|Account/.test(label)){
          row.classList.add('dh-account-link')
          const auth={}
          window.dispatchEvent(new CustomEvent('deephand-auth-state',{detail:auth}))
          const name=row.querySelector('span')
          name.textContent=auth.signedIn?'已登录 DeepSeek':'登录 DeepSeek'
          const hint=document.createElement('small');hint.textContent='账号与余额';name.append(hint)
        }else if(label==='模型')sub=document.querySelector('[data-dh-model=active]')?.innerText.trim()
        else if(label==='通用设置')sub=document.body.hasAttribute('data-ds-dark-theme')?'深色':'浅色'
        else if(label==='关于 deephand')sub='1.1.22'
        // A session's mode is independent of the default preset.
        if(sub){
          const note=document.createElement('small');note.className='dh-trailing'
          note.textContent=sub;row.insertBefore(note,row.lastElementChild)
        }
      }
      if(note){
        var hint=document.createElement('small');hint.textContent=note
        row.querySelector('span').appendChild(hint)
      }
      box.appendChild(row)
    }
    function page(label,parent){
      heading(label,parent||hub);box.replaceChildren();panel.dataset.dh='sheet';box.scrollTop=0
    }
    function text(value){var el=document.createElement('p');el.textContent=value;box.appendChild(el)}
    function intro(){page('首次使用',about);text('从「对话」开始提问，或切换到「工作」选择文件夹、读写文件。');text('在模型设置里配置自己的服务，或从侧栏登录 DeepSeek。');text('工作模式右上角的文件夹展示本次会话使用的文件。启动时连点标志五次可以打开诊断控制台。')}
    function about(){
      page('关于 deephand')
      var brand=document.createElement('div');brand.className='dh-about'
      brand.innerHTML='<b>deephand</b><small>1.1.22 · DSH 0.3.0-rc.3</small>'
      box.appendChild(brand)
      var link=document.createElement('a');link.className='dh-line'
      link.href='https://github.com/heenljy/dsh-android'
      link.innerHTML=dhIcon('link')+'<span>GitHub 仓库<small>github.com/heenljy/dsh-android</small></span>'+dhIcon('next')
      box.appendChild(link)
      line('首次使用','play',intro)
      line('诊断控制台','code',function(){location.href='deephand://console'})
    }
    function nativeItem(button){
      var label=button.textContent.trim()
      line(label,({'通用设置':'sliders','模型':'db','Agent 预设':'agent','远程连接':'link','账号与余额':'user','账号':'user','记忆':'memory','角色卡':'personCards'})[label]||'plugins',function(){
        heading(label==='模型'?'模型与服务':label,hub);panel.dataset.dh='native';button.click()
        var scroll=panel.querySelector('.VOzbGW_options');if(scroll)scroll.scrollTop=0
      })
    }
    function goPlugins(){close();if(document.querySelector('.X_2TxG_page'))return;requestAnimationFrame(()=>document.querySelector('.hHd-Xa_panelRow[aria-label="插件"],.hHd-Xa_panelRow[aria-label="Plugins"]')?.click())}
    function inventory(){
      page('内置插件清单',builtins)
      const entries={"global":[["移动端导航","dsh-web-mobile"],["语音转文字","@deepseek-ai/dsh-experimental-speech-to-text"],["DeepSeek 语音","@deepseek-ai/dsh-speech-to-text-deepseek"],["API 语音","@deepseek-ai/dsh-experimental-api-speech-to-text"],["语音输入","@deepseek-ai/dsh-experimental-client-ui-voice-input"],["默认模型","@deepseek-ai/dsh-agent-default-model"],["通用设置","@deepseek-ai/dsh-client-ui-settings-general"],["预设管理","@deepseek-ai/dsh-agent-preset-registry"],["外观","@deepseek-ai/dsh-client-ui-theme"],["DeepSeek API","@deepseek-ai/dsh-llm-deepseek-api-key"],["文档预览","dsh-deephand-preview"],["本机语音识别","dsh-speech-sherpa"]],"chat":[["角色设定","@deepseek-ai/dsh-persona"],["智能体指令","@deepseek-ai/dsh-agent-instructions"],["时间信息","@deepseek-ai/dsh-time-context"],["网页搜索与获取","@deepseek-ai/dsh-tool-web"],["询问用户","@deepseek-ai/dsh-tool-ask-user"],["文件与图片读取","@deepseek-ai/dsh-tool-fs"]],"work":[["角色设定","@deepseek-ai/dsh-persona"],["智能体指令","@deepseek-ai/dsh-agent-instructions"],["时间信息","@deepseek-ai/dsh-time-context"],["终端命令","@deepseek-ai/dsh-tool-bash"],["文件读写","@deepseek-ai/dsh-tool-fs"],["文件检索","@deepseek-ai/dsh-tool-fs-search"],["后台任务","@deepseek-ai/dsh-tool-jobs"],["定时任务","@deepseek-ai/dsh-tool-schedule"],["本地技能","@deepseek-ai/dsh-skill-filesystem"],["技能调用","@deepseek-ai/dsh-tool-skill"],["目标指令","@deepseek-ai/dsh-command-goal"],["目标管理","@deepseek-ai/dsh-tool-goal"],["计划模式","@deepseek-ai/dsh-plan-mode"],["上下文压缩","@deepseek-ai/dsh-compaction-basic"],["压缩指令","@deepseek-ai/dsh-command-compact"],["工具结果精简","@deepseek-ai/dsh-compaction-tool-result-pruner"],["子智能体管理","@deepseek-ai/dsh-tool-subagent-control"],["子智能体","@deepseek-ai/dsh-tool-subagent"],["工作流执行","@deepseek-ai/dsh-workflow-ptc"],["工作流工具","@deepseek-ai/dsh-tool-workflow"],["询问用户","@deepseek-ai/dsh-tool-ask-user"],["待办列表","@deepseek-ai/dsh-tool-todo"],["网页搜索与获取","@deepseek-ai/dsh-tool-web"]]}
      const search=document.createElement('input')
      search.type='search';search.placeholder='搜索名称或插件 ID';search.className='dh-find'
      search.setAttribute('aria-label',search.placeholder)
      const modes=document.createElement('div');modes.className='dh-filters'
      const list=document.createElement('div')
      let preset=readMode()==='work'?'work':'chat'
      function render(){
        list.replaceChildren()
        const filter=search.value.trim().toLowerCase()
        Array.from(modes.children).forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.id===preset)))
        let found=0
        for(const id of [preset,'global']){
          const items=entries[id].filter(pair=>pair.join(' ').toLowerCase().includes(filter))
          if(!items.length)continue
          found+=items.length
          const section=document.createElement('details')
          section.open=id===preset||!!filter
          const header=document.createElement('summary')
          header.textContent=(id===preset?'当前预设':'全局')+' · '+items.length
          section.appendChild(header)
          items.forEach(([label,code])=>{
            const row=document.createElement('div');row.className='dh-inv-item'
            const sub=document.createElement('small');sub.textContent=code
            row.append(label,sub);section.append(row)
          })
          list.append(section)
        }
        if(!found)list.textContent='没有匹配的插件'
      }
      ;['chat','work'].forEach(id=>{
        const btn=dhButton(id==='chat'?'对话':'工作',id==='chat'?'chat':'folder',()=>{preset=id;render()},'dh-mode')
        btn.dataset.id=id;modes.append(btn)
      })
      search.oninput=render
      list.className='dh-inventory';box.append(search,modes,list)
      render()
      text('按本版内置配置列出。切换预设只影响这份清单。')
    }
    function pluginDetails(name){
      goPlugins()
      const start=Date.now()
      function open(){
        const target=Array.from(document.querySelectorAll('button.X_2TxG_cardOpen')).find(b=>b.textContent.trim()===name&&b.offsetWidth)
        if(target){target.click();return}
        if(Date.now()-start<4000&&!document.querySelector('.VOzbGW_panel'))setTimeout(open,120)
        else if(document.querySelector('.X_2TxG_cardOpen'))toast('当前列表中未找到「'+name+'」')
      }
      setTimeout(open,250)
    }
    function builtins(){
      page('内置插件')
      line('插件清单','layers',inventory,'按对话模式、工作模式和全局查看')
      group('随应用提供')
      line('文档预览','file',function(){
        page('文档预览',builtins)
        group('deephand Preview · 0.3.4')
        text('在工作模式下，点右上角的文件夹查看本会话读取或生成的文件。点文件名打开预览，点右侧的下载按钮保存副本。')
        text('如果列表为空，请先让助手读取或生成文件。')
      },'deephand Preview · 0.3.4')
      line('本机语音识别','mic',function(){
        page('本机语音识别',builtins)
        group('Sherpa · 0.1.1')
        text('点击输入框旁的麦克风开始语音输入。使用本机识别时，语音由手机处理。')
        text('首次使用需要下载约 163 MB 的语音模型，并允许麦克风权限。点击完成后文字会填入输入框，可先编辑再发送。')
        line('识别服务与语言','sliders',()=>pluginDetails('语音输入'))
      },'Sherpa · 0.1.1')
      group('内核功能')
      ;[['子智能体','user'],['网页搜索与获取','search'],['Agent 循环','layers'],['终端','code']].forEach(([name,icon])=>line(name,icon,()=>pluginDetails(name)))
      group('管理')
      line('插件管理','manage',goPlugins)
    }
    function hub(){
      pageReset()
      var basic=buttons.filter(b=>/账号|通用|模型|Agent|General|Models|Account/.test(b.textContent))
      var remote=buttons.filter(b=>/远程|Remote/.test(b.textContent))
      group('偏好设置')
      if(!basic.some(b=>/账号|Account/.test(b.textContent)))line('账号与余额','user',function(){
        page('账号与余额')
        var profile=document.querySelector('.yHnPSG_trigger')
        var guest=!profile||profile.getAttribute('data-signed-out')==='true'
        var intro=document.createElement('div');intro.className='dh-about'
        var nameEl=document.createElement('b');nameEl.textContent=guest?'未登录':profile.innerText.trim()
        var desc=document.createElement('small');desc.textContent=guest?'登录 DeepSeek 后可查看账号信息。':'余额和用量以当前账号提供的信息为准。'
        intro.append(nameEl,desc);box.appendChild(intro)
        line(guest?'登录 DeepSeek':'查看账号','user',function(){
          close();requestAnimationFrame(function(){
            window.dispatchEvent(new CustomEvent('deephand-account',{detail:'login',cancelable:true}))
          })
        })
        var model=buttons.find(b=>/^(模型|Models)$/.test(b.textContent.trim()))
        if(model)line('配置 API 密钥','db',function(){heading('模型',hub);panel.dataset.dh='native';model.click()})
      })
      basic.forEach(nativeItem)
      var accountRow=box.querySelector('.dh-account-link')
      if(accountRow)box.prepend(accountRow)
      group('插件与扩展')
      buttons.filter(b=>!basic.includes(b)&&!remote.includes(b)).forEach(nativeItem)
      line('内置插件','plugins',builtins)
      line('插件管理','manage',goPlugins)
      group('应用');remote.forEach(nativeItem)
      line('应用更新','download',function(){location.href='deephand://app-updates'})
      line('关于 deephand','info',about)
    }
    function pageReset(){heading('设置',null);panel.dataset.dh='hub';box.replaceChildren();box.scrollTop=0}
    var requested=window.__dhSettingsTarget
    delete window.__dhSettingsTarget
    if(requested==='inventory')inventory()
    else if(requested==='builtins')builtins()
    else hub()
  }
  function applyKnownSafeInsets() {
    var top = safePx('--dsh-sat')
    var bottom = safePx('--dsh-sab')
    var kb = safePx('--dsh-kb')
    var frames = document.querySelectorAll('[class*="pI_x6G_frame"]')
    for (var i = 0; i < frames.length; i++) {
      frames[i].style.setProperty('padding-top', top + 'px', 'important')
      frames[i].style.setProperty('padding-bottom', Math.max(bottom, kb) + 'px', 'important')
      frames[i].style.setProperty('box-sizing', 'border-box', 'important')
    }
    var sidebars = document.querySelectorAll('[class*="hHd-Xa_root"]')
    for (var j = 0; j < sidebars.length; j++) {
      sidebars[j].style.setProperty('padding-top', top + 'px', 'important')
      sidebars[j].style.setProperty('padding-bottom', bottom + 'px', 'important')
      sidebars[j].style.setProperty('box-sizing', 'border-box', 'important')
    }
    var sessionless = document.querySelectorAll('[class*="wSkVaW_headerSessionless"]')
    for (var k = 0; k < sessionless.length; k++) {
      sessionless[k].style.setProperty('padding-top', top + 'px', 'important')
      sessionless[k].style.setProperty('box-sizing', 'border-box', 'important')
    }
    /*
     * 会话页顶栏必须保持「高度 0」的折叠状态。
     *
     * 站点切屏时会复用同一个 header 元素：class 从 headerSessionless 换成
     * header，但上面写过的内联 padding-top / box-sizing 不会被 class 变化清掉。
     * 结果折叠的顶栏被 padding 撑成 40px，露出背景色 —— 就是切屏后那条灰带。
     * 这里对「纯 header」显式清掉这两个内联属性。
     */
    var headers = document.querySelectorAll('[class*="wSkVaW_header"]')
    for (var h = 0; h < headers.length; h++) {
      var cls = ' ' + String(headers[h].className || '') + ' '
      if (cls.indexOf(' wSkVaW_header ') < 0) continue
      headers[h].style.removeProperty('padding-top')
      headers[h].style.removeProperty('box-sizing')
    }
  }

  /*
   * 记忆面板是独立 iframe（/memory?embed=1），里面的 .pill 按钮样式写死成深色：
   * 背景 rgba(255,255,255,0.07)、边框 rgba(255,255,255,0.18)、.solid 是白底，
   * 浅色主题下白底白字完全看不见。这里按当前主题给它补一套。
   */
  var FRAME_LIGHT = [
    '.pill{background:rgba(0,0,0,0.05)!important;color:#1a1d21!important;',
    'border-color:rgba(0,0,0,0.12)!important}',
    '.pill.solid{background:#1a1d21!important;color:#ffffff!important;',
    'border-color:#1a1d21!important}',
  ].join('')

  function ensureFrameStyles() {
    var light = luminance(getComputedStyle(document.body).color) < 150
    var frames = document.querySelectorAll('iframe')
    for (var i = 0; i < frames.length; i++) {
      var doc = null
      try {
        var url = new URL(frames[i].src, location.href)
        if (url.origin !== location.origin || url.pathname !== '/memory') continue
        doc = frames[i].contentDocument
      } catch (e) {
        continue
      }
      if (!doc || !doc.head) continue
      var st = doc.getElementById('dsh-frame-style')
      if (!st) {
        st = doc.createElement('style')
        st.id = 'dsh-frame-style'
        doc.head.appendChild(st)
      }
      var css = light ? FRAME_LIGHT : ''
      if (st.textContent !== css) st.textContent = css
    }
  }

  /* ============================================================
   * 本对话的文件面板（A11）
   *
   * 旧的文件浏览器面板整个不用了：点文件夹按钮时拦下事件，
   * 打开我们自己的列表，只列「工具写出来的文件」。
   * 路径来自当前 Session 的 workspace/changes 与成功写入事件；原生
   * SessionFilesBridge 只负责校验这些路径并读取当前文件元数据。
   * ============================================================ */
  function humanSize(bytes) {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  }

  function humanTime(ms) {
    var d = Math.max(0, Date.now() - ms)
    var m = Math.floor(d / 60000)
    if (m < 1) return '刚刚'
    if (m < 60) return m + ' 分钟前'
    var h = Math.floor(m / 60)
    if (h < 24) return h + ' 小时前'
    return Math.floor(h / 24) + ' 天前'
  }

  function renderFiles(list) {
    var box = document.getElementById('dsh-files-list')
    if (!box) return
    box.textContent = ''
    fileRows = Array.isArray(list) ? list : []
    if (!fileRows.length) {
      var empty = document.createElement('div')
      empty.className = 'dsh-files-empty'
      empty.textContent = '本对话还没有读取或生成文件'
      box.appendChild(empty)
    }
    fileRows.forEach(function (f, index) {
      var row = document.createElement('div')
      row.className = 'dsh-file-row'
      row.dataset.index = String(index)
      var open = document.createElement('button')
      open.className = 'dsh-file'
      var name = document.createElement('span')
      name.className = 'dsh-file-name'
      name.textContent = f.name
      var meta = document.createElement('span')
      meta.className = 'dsh-file-meta'
      meta.textContent = humanSize(f.size) + ' · ' + humanTime(f.mtime)
      var badge=document.createElement('span')
      badge.className='dh-file-kind'
      var suffix=/\.([a-z0-9]{1,5})$/i.exec(f.name)
      badge.textContent=suffix?suffix[1].toUpperCase():'文件'
      badge.setAttribute('aria-hidden','true')
      var details=document.createElement('span')
      details.className='dh-file-info';details.append(name,meta)
      open.append(badge,details);row.appendChild(open)
      var more=dhButton('更多操作','dots',null,'dh-file-more')
      more.setAttribute('aria-label','更多操作 · '+f.name)
      more.setAttribute('aria-expanded','false')
      row.append(more)
      var download = document.createElement('button')
      download.className = 'dsh-file-dl'
      download.setAttribute('aria-label', '下载')
      download.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v8M4.5 7L8 10.5 11.5 7M2.5 13.5h11"/></svg>'
      row.appendChild(download); box.appendChild(row)
    })
  }
  function renderFilesMessage(message) {
    var box = document.getElementById('dsh-files-list')
    if (!box) return
    box.textContent = ''
    var note = document.createElement('div')
    note.className = 'dsh-files-empty'
    note.textContent = message
    box.appendChild(note)
  }

  async function openFilesPanel() {
    var state = hostState()
    if (state.mode !== 'work' || !state.sessionId || !state.cwd) { toast('工作区尚未就绪'); return }
    var panel = document.getElementById('dsh-files')
    if (!panel) return
    panelContext = { sessionId: state.sessionId, cwd: state.cwd }
    var context = panelContext
    var request = ++filesRequest
    panel.classList.add('dsh-open')
    renderFilesMessage('正在读取本对话的文件…')
    try {
      if (typeof window.__dshSessionFiles !== 'function') throw new Error('会话文件服务尚未就绪')
      var recorded = await window.__dshSessionFiles(context.sessionId)
      if (request !== filesRequest || context !== panelContext || !validPanel() || recorded.stale) return
      if (recorded.error) throw new Error(recorded.error)
      var paths = Array.isArray(recorded.paths) ? recorded.paths : []
      var list = JSON.parse(window.dshSessionFiles.listSessionFiles(context.cwd, JSON.stringify(paths)))
      if (request !== filesRequest || context !== panelContext || !validPanel()) return
      renderFiles(list)
      if (recorded.complete === false) toast('较早的部分会话记录暂时不可用')
    } catch (e) {
      if (request === filesRequest && context === panelContext && validPanel()) {
        renderFilesMessage(e && e.message ? e.message : '读取会话文件失败')
      }
    }
  }

  function closeFileActions(){
    var menu=document.getElementById('dh-file-options')
    if(!menu)return false
    menu.remove()
    document.querySelector('#dsh-files .dh-file-more[aria-expanded=true]')?.setAttribute('aria-expanded','false')
    return true
  }
  function showFileActions(row,file){
    closeFileActions()
    var context=panelContext
    var actions=document.createElement('div');actions.id='dh-file-options'
    var more=row.querySelector('.dh-file-more');more.setAttribute('aria-expanded','true')
    function action(name,icon,fn){
      actions.append(dhButton(name,icon,()=>{
        closeFileActions()
        if(context===panelContext&&validPanel())fn()
      },'dh-action'))
    }
    action('预览','file',()=>row.querySelector('.dsh-file').click())
    action('复制路径','copy',async()=>{
      try{await navigator.clipboard.writeText(file.path);toast('路径已复制')}catch{toast('复制失败')}
    })
    action('用其他应用打开','share',()=>{
      try{
        var err=window.dshSessionFiles.openFile(context.cwd,file.path)
        if(err)toast(err)
      }catch{toast('无法打开文件')}
    })
    row.after(actions)
    actions.scrollIntoView({block:'nearest'})
  }
  function closeFilesPanel() {
    closeFileActions()
    filesRequest++
    panelContext = null
    var panel = document.getElementById('dsh-files')
    if (panel) panel.classList.remove('dsh-open')
  }

  function toast(msg) {
    if (disposed) return
    var el = document.getElementById('dsh-toast')
    if (!el) {
      el = document.createElement('div')
      el.id = 'dsh-toast'
      document.body.appendChild(el)
    }
    el.textContent = msg
    el.classList.add('dsh-toast-on')
    clearTimeout(window.__dshToastTimer)
    window.__dshToastTimer = setTimeout(function () {
      el.classList.remove('dsh-toast-on')
    }, 1600)
  }

  function fileAddress(file) {
    if (!validPanel() || !file.relative) return ''
    return 'dsh-resource://file/session/' + encodeURIComponent(panelContext.sessionId) + '/' + file.relative.split('/').map(encodeURIComponent).join('/')
  }
  function bindFileActions(box) {
    if (!box || box.__dshBound) return
    box.__dshBound = true
    var timer = null, longFired = false
    cleanup.push(function () { clearTimeout(timer) })
    function fileOf(node) {
      var row = node.closest ? node.closest('.dsh-file-row') : null
      return row ? fileRows[Number(row.dataset.index)] : null
    }
    box.addEventListener('pointerdown', function (ev) {
      clearTimeout(timer); longFired = false
      if (ev.target.closest && !ev.target.closest('.dsh-file')) return
      var x=ev.clientX,y=ev.clientY
      box.onpointermove=e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)clearTimeout(timer)}
      var file = fileOf(ev.target), context = panelContext
      if (!file || !validPanel()) return
      timer = setTimeout(function () {
        if (disposed || context !== panelContext || !validPanel()) return
        longFired = true
        if (!navigator.clipboard) { toast('复制不可用'); return }
        navigator.clipboard.writeText(file.path).then(function () { toast('路径已复制') }, function () { toast('复制失败') })
      }, 3000)
    })
    ;['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
      box.addEventListener(name, function () { clearTimeout(timer) })
    })
    box.addEventListener('click', function (ev) {
      var file = fileOf(ev.target)
      if (!file) return
      if (!validPanel()) { closeFilesPanel(); toast('会话已切换，请重新打开文件面板'); return }
      if (longFired) { longFired = false; return }
      var context = panelContext
      try {
        var more=ev.target.closest('.dh-file-more')
        if(more){if(more.getAttribute('aria-expanded')==='true')closeFileActions();else showFileActions(more.closest('.dsh-file-row'),file);return}
        closeFileActions()
        if (ev.target.closest('.dsh-file-dl')) { toast(window.dshSessionFiles.exportFile(context.cwd, file.path) || '下载失败'); return }
        var address = fileAddress(file)
        if (address && typeof window.__dshOpenPreview === 'function' && !window.__dshOpenPreview(address, context.sessionId)) {
          closeFilesPanel(); applyAll(); return
        }
        var error = window.dshSessionFiles.openFile(context.cwd, file.path)
        if (error) toast(error)
      } catch (e) { toast('文件操作失败') }
    })
  }

  function ensureFilesPanel() {
    if (document.getElementById('dsh-files')) return
    var panel = document.createElement('div')
    panel.id = 'dsh-files'
    panel.innerHTML =
      '<div class="dsh-files-mask"></div>' +
      '<div class="dsh-files-sheet">' +
      '<div class="dh-handle"></div><div class="dsh-files-head"><button class="dh-files-back" aria-label="返回">'+dhIcon('back')+'</button><span>本对话的文件</span>' +
      '<button class="dsh-files-close" aria-label="关闭">'+dhIcon('close')+'</button></div>' +
      '<div class="dsh-files-list" id="dsh-files-list"></div>' +
      '<div class="dsh-files-hint">点击打开 · 长按 3 秒复制路径</div>' +
      '</div>'
    document.body.appendChild(panel)
    panel.querySelector('.dsh-files-mask').addEventListener('click', closeFilesPanel)
    panel.querySelector('.dsh-files-close').addEventListener('click', closeFilesPanel)
    panel.querySelector('.dh-files-back').onclick=()=>{if(!closeFileActions())closeFilesPanel()}
    bindFileActions(panel.querySelector('.dsh-files-list'))
  }

  /* 拦下文件夹按钮：不让它打开原来的文件浏览器 */
  function onFilesClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-mobile-nav="files"]') : null
    if (!btn) return
    ev.preventDefault(); ev.stopPropagation()
    ensureFilesPanel(); openFilesPanel()
  }

  /*
   * 兜底：让所有「内容压到状态栏上」的浮层统统让开。
   *
   * 背景：安卓 WebView 里 env(safe-area-inset-top) 恒为 0（它只上报刘海，
   * 不上报状态栏），所以 Web 层自己的安全区逻辑拿不到值；页面又很多，
   * 逐个页面写选择器既慢又容易漏。
   *
   * 这里反过来做：找「全屏浮层 + 内部确实有内容画在状态栏带子里」的容器，
   * 给它们加 padding-top。已经让开的（padding >= sat）不会被动到。
   */
  function fixOverlaps() {
    var sat = safePx('--dsh-sat')
    var sab = safePx('--dsh-sab')
    var W = window.innerWidth
    var H = window.innerHeight
    var roots = Array.prototype.slice.call(document.querySelectorAll(
      'body > div, body > section, body > main, [role="dialog"], [data-dsh-safe-top], [data-dsh-safe-bottom]'))
    var seen = []
    for (var i = 0; i < roots.length; i++) {
      var el = roots[i]
      if (seen.indexOf(el) >= 0) continue
      seen.push(el)
      if (el.id === 'dsh-files' || el.id === 'dsh-toast' || el.id === 'dsh-back') continue
      var c = getComputedStyle(el)
      var positioned = c.position === 'fixed' || c.position === 'absolute'
      var visible = c.display !== 'none' && c.visibility !== 'hidden'
      var r = el.getBoundingClientRect()
      var large = r.width >= W * 0.85 || r.height >= H * 0.85
      var topMarked = el.hasAttribute('data-dsh-safe-top')
      var bottomMarked = el.hasAttribute('data-dsh-safe-bottom')
      var topNeeded = positioned && visible && large && r.top <= 2
        && sat > 2 && (topMarked || hasContentInBand(el, sat))
      var bottomNeeded = positioned && visible && large && r.bottom >= H - 2
        && sab > 2 && (bottomMarked || hasContentInBottomBand(el, sab))
      if (topNeeded) {
        var naturalTop = parseFloat(c.paddingTop) || 0
        if (topMarked || naturalTop < sat - 2) {
          el.style.setProperty('padding-top', sat + 'px', 'important')
          el.setAttribute('data-dsh-safe-top', '')
          el.style.setProperty('box-sizing', 'border-box', 'important')
        }
      } else if (topMarked) {
        el.style.removeProperty('padding-top')
        el.removeAttribute('data-dsh-safe-top')
      }
      if (bottomNeeded) {
        var naturalBottom = parseFloat(c.paddingBottom) || 0
        if (bottomMarked || naturalBottom < sab - 2) {
          el.style.setProperty('padding-bottom', sab + 'px', 'important')
          el.setAttribute('data-dsh-safe-bottom', '')
          el.style.setProperty('box-sizing', 'border-box', 'important')
        }
      } else if (bottomMarked) {
        el.style.removeProperty('padding-bottom')
        el.removeAttribute('data-dsh-safe-bottom')
      }
    }
  }

  function hasContentInBand(root, sat) {
    var nodes = root.querySelectorAll('*')
    for (var i = 0; i < nodes.length && i < 400; i++) {
      var el = nodes[i]
      var tag = el.tagName.toLowerCase()
      var hasText = false
      for (var k = 0; k < el.childNodes.length; k++) {
        var n = el.childNodes[k]
        if (n.nodeType === 3 && (n.nodeValue || '').trim()) {
          hasText = true
          break
        }
      }
      if (!hasText && tag !== 'svg' && tag !== 'img' && tag !== 'input') continue
      var c = getComputedStyle(el)
      if (c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0') continue
      var r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      if (r.top < sat - 2 && r.bottom > 0) return true
    }
    return false
  }

  function hasContentInBottomBand(root, sab) {
    var nodes = root.querySelectorAll('*')
    var edge = window.innerHeight - sab + 2
    for (var i = 0; i < nodes.length && i < 400; i++) {
      var el = nodes[i]
      var c = getComputedStyle(el)
      if (c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0') continue
      var r = el.getBoundingClientRect()
      if (r.width >= 2 && r.height >= 2 && r.bottom > edge) return true
    }
    return false
  }

  /*
   * 消息区整体下移，让第一条气泡从状态栏下方开始。
   *
   * 为什么不用 CSS：站点对滚动容器的 padding 也写了 !important（cascade layer），
   * 外部样式改不动，只能写内联 !important。
   * 空会话（有 hero）不加，否则会把鲸鱼和欢迎语一起往下推。
   */
  function padChatTop() {
    var sat = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dsh-sat')) || 0
    var body = document.querySelector('[class*="wSkVaW_scrollBody"]')
    if (!body) return
    var hero = document.querySelector('[class*="pXSMma_stack"]')
    /*
     * 留出悬浮按钮的高度：按钮占据 sat+8 ~ sat+48，
     * 内容从按钮下方开始（sat+56），视觉上才不挤。
     */
    var want = hero ? '0px' : '62px'
    if (body.style.getPropertyValue('padding-top') !== want) {
      body.style.setProperty('padding-top', want, 'important')
      body.style.setProperty('box-sizing', 'border-box', 'important')
    }
  }

  /*
   * 面板页（插件 / 自动化任务等）的标题行：
   *   1. 占满宽度（标题在左、按钮在右，不再换行堆叠）
   *   2. 让开悬浮的 ☰（站点给标题留的顶部间距不够，会压在按钮上）
   * 标题的 margin-left 被站点写在 cascade layer 里，外部 !important 压不住，只能内联。
   */
  function ensurePanelHeader() {
    var heads = document.querySelectorAll('[class*="_pageHead"]')
    for (var i = 0; i < heads.length; i++) {
      var head = heads[i]
      /* [class*] 会把 _pageHeading 也选进来，padding 会叠两次 */
      if (/(^|\s)[^\s]*_pageHeading(\s|$)/.test(head.className || '')) continue
      var r = head.getBoundingClientRect()
      if (r.width < 50 || r.height < 10) continue
      head.style.setProperty('width', '100%', 'important')
      head.style.setProperty('max-width', 'none', 'important')
      head.style.setProperty('margin', '0', 'important')
      head.style.setProperty('flex-wrap', 'nowrap', 'important')
      head.style.setProperty('align-items', 'flex-start', 'important')
      head.style.setProperty('padding-top', '24px', 'important')
      var kids = head.querySelectorAll('h1,h2,h3,[class*="_pageTitle"],[class*="_pageHeading"]')
      for (var k = 0; k < kids.length; k++) {
        kids[k].style.setProperty('margin-left', '0', 'important')
      }
    }
    /*
     * 有些面板没有 _pageHead 包裹（例如「自动化任务」），
     * 标题直接挂在 _pageHeading 下，需要单独给它留出顶部间距；
     * 同时统一去掉标题自身的左边距。
     */
    var headings = document.querySelectorAll('[class*="_pageHeading"]')
    for (var h = 0; h < headings.length; h++) {
      var heading = headings[h]
      if (heading.querySelector('.dh-panel-bar')) continue
      if (heading.closest('[class*="_pageHead"]:not([class*="_pageHeading"])')) continue
      heading.style.setProperty('padding-top', '24px', 'important')
      var own = heading.querySelectorAll('h1,h2,h3')
      for (var j = 0; j < own.length; j++) {
        own[j].style.setProperty('margin-left', '0', 'important')
      }
    }
  }

  function applyAll() {
    if (disposed || !document.body) return
    if (panelContext && !validPanel()) closeFilesPanel()
    publishVars()
    applyKnownSafeInsets()
    applyHeader()
    ensureBack()
    ensureSettings()
    flowView()
    ensureFrameStyles()
    ensureFilesPanel()
    ensurePanelHeader()
    padChatTop()

    ensurePreviewBack()
    fixOverlaps()
  }

  var frame = null
  function schedule() {
    if (!disposed && frame === null) frame = requestAnimationFrame(function () { frame = null; applyAll() })
  }
  var observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter:['data-ds-dark-theme'] })
  document.addEventListener('click', onFilesClick, true)
  window.addEventListener('dsh-state-changed', schedule)
  window.addEventListener('resize',schedule)
  window.addEventListener('dsh-safe-area-changed', schedule)
  function dispose() {
    disposed = true
    themeObserver.disconnect()
    window.removeEventListener('deephand-palette',syncPalette)
    cancelAnimationFrame(unlockTheme)
    document.documentElement.classList.remove('dh-palette-swap')
    closeFilesPanel()
    whaleArt?.remove(); whaleArt=null
    heroObserver.disconnect(); observer.disconnect(); clearTimeout(window.__dshToastTimer)
    cleanup.forEach(function (fn) { fn() })
    ;['dsh-files', 'dsh-preview-back', 'dsh-toast'].forEach(function (id) {
      var node = document.getElementById(id); if (node) node.remove()
    })
    if (frame !== null) cancelAnimationFrame(frame)
    document.removeEventListener('click', onFilesClick, true)
    window.removeEventListener('dsh-state-changed', schedule)
    window.removeEventListener('resize',schedule)
    window.removeEventListener('dsh-safe-area-changed', schedule)
    window.removeEventListener('pagehide', onPageHide)
    delete window.__dshUiTweak
  }
  function onPageHide(event) { if (!event.persisted) dispose() }
  window.addEventListener('pagehide', onPageHide)
  function backToList() {
    var back=document.querySelector('.X_2TxG_crumb,.t-XoWW_page [data-dh-task-close]')
    if (!back || document.querySelector('[role="dialog"][aria-modal="true"]:not([data-shortcut-modal="sidebar"])')) return false
    if (!back.disabled) back.click()
    return true
  }

  function handleBack() {
    if (disposed) return false
    function visible(el) {
      if (!el || !el.isConnected) return false
      var style = getComputedStyle(el)
      return style.display !== 'none' && style.visibility !== 'hidden'
        && style.opacity !== '0' && el.getClientRects().length > 0
    }
    const deleteCancel=document.querySelector('[data-mobile-nav="delete-confirm-no"]')
    if(visible(deleteCancel)){if(!deleteCancel.disabled)deleteCancel.click();return true}
    const voiceCancel=document.querySelector('.dh-voice[open] [data-voice-cancel]')
    if(visible(voiceCancel)){voiceCancel.click();return true}
    // The topmost prompt owns Back, including a create-folder dialog over the picker.
    var modal=Array.from(document.querySelectorAll('._7dXmda_dialog')).filter(visible).pop()
    if (visible(modal)) {
      var exit=modal.querySelector('.dh-dir-up')||modal.querySelector('button._76YFJG_close,button._7dXmda_close,button.zGbnIq_secondaryButton')
      if(!exit)exit=Array.from(modal.querySelectorAll('button')).find(b=>visible(b)&&/^(取消|关闭|稍后配置|Cancel|Close|Not now)$/i.test(b.textContent.trim()))
      if(visible(exit)&&!exit.disabled){exit.click();return true}
      modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
      return true
    }
    const expanded='[aria-expanded="true"]'
    const picker=document.querySelector('[data-dh-model]'+expanded)
    if(visible(picker)){
      picker.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
      return true
    }
    const usage=document.querySelector('button[aria-haspopup="dialog"]'+expanded+':is(.bOPqQW_pill,.JObwrW_trigger,.EvIC1a_column button,[data-composer-dock] button)')
    if(visible(usage)){usage.click();return true}
    const commands=document.querySelector('.uV2eYG_add'+expanded)
    if(visible(commands)){
      window.dispatchEvent(new Event('deephand-close-commands'))
      return true
    }
    var popup=document.querySelector('.hRNjzW_list.hRNjzW_portal,._3e4SsG_menu')
    if(visible(popup)){
      var target=popup.querySelector('button')||document.activeElement||popup
      target.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
      return true
    }
    var settings = document.querySelector('[data-shortcut-modal="settings"]')
    if (visible(settings)) {
      // A nested confirmation must retain ownership; never close its parent.
      var dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
      for (var i = 0; i < dialogs.length; i++) {
        if (dialogs[i] !== settings && dialogs[i].getAttribute('data-shortcut-modal') !== 'sidebar' && visible(dialogs[i])) return true
      }
      var flow=settings.querySelector('.dh-prefs'); if(flow){flow.dhBack();return true}
      var close = settings.querySelector('button.VOzbGW_close')
      if (visible(close) && !close.disabled) close.click()
      return true
    }
    var panel = document.getElementById('dsh-files')
    if (panel && panel.classList.contains('dsh-open')) { if(!closeFileActions())closeFilesPanel(); return true }
    if(backToList())return true
    var backdrop = document.querySelector('[data-mobile-nav="backdrop"]')
    if (visible(backdrop)) {
      // Reuse mobile's capture-phase handler, including its gesture guards.
      if (getComputedStyle(backdrop).pointerEvents !== 'none') backdrop.click()
      return true
    }
    var current = hostState()
    if (current.expanded && typeof window.__dshClosePreview === 'function') {
      window.__dshClosePreview(current.sessionId)
      schedule()
      return true
    }
    return false
  }
  // The shell can mount before the workspace and session lists arrive.
  // Optional plugin failure must never leave login or recovery behind the splash.
  var shellSince=0
  function startupReady(){
    var root=document.getElementById('root')
    if(!root?.childElementCount||document.querySelector('[data-dsh-boot]')){shellSince=0;return false}
    var pane=root.querySelector('.wSkVaW_root')
    if(!shellSince)shellSince=performance.now()
    if(!pane)return performance.now()-shellSince>5000
    if(pane.querySelector('.dh-first-workspace button'))return true
    try{
      if(pane.dataset.phase!=='settling'&&window.__dshStartupReady?.()===true)return true
    }catch(e){}
    return performance.now()-shellSince>5000
  }
  window.__dshUiTweak = { startupReady:startupReady, apply: applyAll, dispose: dispose, handleBack: handleBack, backToList: backToList }

  /*
   * 持续校准。
   *
   * pin() 想用 position:fixed 把按钮钉在 LEFT/TARGET 上，但 fixed 会被
   * 最近的定位祖先劫持包含块：会话页的 wSkVaW_header 就把按钮额外推下
   * 32px、右移 40px，首页没有这层于是看起来正常。React 的渲染时机又
   * 每次不同，定时器猜不准。
   *
   * 所以改成每 250ms 量一次实际位置，偏差超过 1px 就用负 margin 拉回。
   * 只处理 pin() 登记的按钮（两个），开销可以忽略。
   */
  setInterval(function () {
    var all = document.querySelectorAll('[data-mobile-nav="toggle"],[data-mobile-nav="files"],.pI_x6G_frame>button,#dh-work-files')
    for (var i = 0; i < all.length; i++) {
      var b = all[i]
      var t = b.__pinTarget
      if (!t) continue
      if (!b.isConnected) { b.__pinTarget = null; continue }
      try {
        var r = b.getBoundingClientRect()
        var dy = r.top - t.top
        var wantLeft = t.side === 'left' ? 16 : (document.documentElement.clientWidth - 16 - r.width)
        var dx = r.left - wantLeft
        if (Math.abs(dy) > 1) b.style.setProperty('margin-top', (-Math.round(dy)) + 'px', 'important')
        if (Math.abs(dx) > 1) b.style.setProperty('margin-left', (-Math.round(dx)) + 'px', 'important')
      } catch (e) {
        /* 忽略单个按钮的测量失败 */
      }
    }
  }, 250)

  applyAll()
  return 'ok'
})()

