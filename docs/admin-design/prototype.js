(() => {
  'use strict';
  const design = window.wechatAdminDesign;
  const { desktop, width, height } = window.wechatAdminDesktop;
  const { workspace, tasksFor } = window.wechatAdminWorkspace;
  const completedByAccount = new Map();
  const app = document.querySelector('#app');
  const viewport = document.querySelector('#viewport');
  const media = matchMedia('(prefers-color-scheme: dark)');
  let screen = 'login';
  let sequence = 0;
  let busyTimer;
  let toastTimer;
  let returnFocus;
  let state = { rows: structuredClone(design.sample) };
  const credentials = { admin: '', password: '', passwordVisible: false };
  const storageKey = 'wechat-bot-design-appearance-v1';
  let modeSetting = 'light';
  let theme = 'blue';
  try {
    const result = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (['light', 'dark', 'system'].includes(result.mode))
      modeSetting = result.mode;
    if (Object.keys(design.themes).includes(result.theme)) theme = result.theme;
  } catch {
    /* File URLs may restrict storage. The flow still works in memory. */
  }
  const persist = () => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ mode: modeSetting, theme }),
      );
    } catch {
      /* in-memory fallback */
    }
  };
  const currentMode = () =>
    modeSetting === 'system' ? (media.matches ? 'dark' : 'light') : modeSetting;
  function fit() {
    const scale = Math.max(0.5, Math.min(innerWidth / width, 1));
    app.style.transform = 'scale(' + scale + ')';
    viewport.style.width = width * scale + 'px';
    viewport.style.height = height * scale + 'px';
  }
  const escape = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  function html(o) {
    const inset =
      'left:' +
      o.x +
      'px;top:' +
      o.y +
      'px;width:' +
      o.w +
      'px;height:' +
      o.h +
      'px;';
    if (o.kind === 'r')
      return (
        '<div class="shape" aria-hidden="true" style="' +
        inset +
        'background:' +
        o.fill +
        ';border-radius:' +
        (o.rad || 0) +
        'px;' +
        (o.border ? 'border:1px solid ' + o.border + ';' : '') +
        (o.opacity != null ? 'opacity:' + o.opacity : '') +
        '"></div>'
      );
    if (o.kind === 't')
      return (
        '<div class="label ' +
        (o.align === 'c' ? 'center' : '') +
        '" style="' +
        inset +
        'color:' +
        o.fill +
        ';font-size:' +
        o.size +
        'px;font-weight:' +
        (o.weight || 400) +
        '"><span>' +
        escape(o.text) +
        '</span></div>'
      );
    if (o.kind === 'i')
      return (
        '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" style="' +
        inset +
        '" fill="none" stroke="' +
        o.fill +
        '" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        design.icons[o.icon] +
        '"/></svg>'
      );
    const attrs =
      ' class="control" data-id="' +
      escape(o.id) +
      '" aria-label="' +
      escape(o.label) +
      '" style="' +
      inset +
      '"';
    if (o.input) {
      const type =
        o.id === 'password' && credentials.passwordVisible ? 'text' : o.input;
      const value = ['admin', 'password'].includes(o.id)
        ? credentials[o.id]
        : o.value;
      return (
        '<input' +
        attrs +
        ' type="' +
        type +
        '" value="' +
        escape(value) +
        '" placeholder="' +
        escape(o.hint) +
        '" autocomplete="off" spellcheck="false"' +
        (o.max ? ' maxlength="' + o.max + '"' : '') +
        (['admin', 'password'].includes(o.id) && state.loginError
          ? ' aria-invalid="true" aria-describedby="feedback"'
          : '') +
        '>'
      );
    }
    if (o.filter)
      return (
        '<select' +
        attrs +
        '>' +
        ['', '在线', '离线', '登录过期']
          .map(
            (v) =>
              '<option value="' +
              v +
              '"' +
              (v === (state.filter || '') ? ' selected' : '') +
              '>' +
              (v || '全部状态') +
              '</option>',
          )
          .join('') +
        '</select>'
      );
    return (
      '<button type="button"' +
      attrs +
      (typeof o.pressed === 'boolean'
        ? ' aria-pressed="' + o.pressed + '"'
        : '') +
      (o.current ? ' aria-current="page"' : '') +
      (o.id === 'appearance'
        ? ' aria-expanded="' + (state.panel === 'appearance') + '"'
        : '') +
      '></button>'
    );
  }
  const control = (id) =>
    Array.from(app.querySelectorAll('.control')).find(
      (e) => e.dataset.id === id,
    );
  const open = new Set(['appearance', 'more', 'qr', 'detail', 'remove']);
  const modal = new Set(['qr', 'detail', 'remove']);
  function draw(focus, options = {}) {
    const mode = currentMode();
    const p = design.getP(mode, theme);
    Object.entries({
      shell: p.bg,
      surface: p.surface,
      line: p.line,
      text: p.text,
      hint: p.hint,
      accent: p.a,
      focus: p.focus,
      danger: p.red,
    }).forEach(([k, v]) => document.body.style.setProperty('--' + k, v));
    document.documentElement.style.colorScheme = mode;
    app.dataset.screen = screen;
    app.dataset.mode = mode;
    app.dataset.theme = theme;
    const base =
      screen === 'login'
        ? desktop(
            design.make(screen, mode, theme, {
              ...state,
              panel: undefined,
              modeSetting,
            }),
            screen,
          )
        : workspace(screen, mode, theme, {
            ...state,
            selected: getAccount(state.selectedId),
            completed: completedByAccount.get(state.selectedId),
          });
    const decorated = state.panel
      ? desktop(
          design.make(screen, mode, theme, { ...state, modeSetting }, true),
          screen,
          state.panel,
        )
      : [];
    const isModal = modal.has(state.panel);
    const layers = state.panel
      ? '<div class="layer"' +
        (isModal ? ' inert aria-hidden="true"' : '') +
        '>' +
        base.map(html).join('') +
        '</div><section class="layer" data-panel="' +
        state.panel +
        '"' +
        (isModal
          ? ' role="dialog" aria-modal="true" aria-label="' +
            {
              qr: '微信扫码登录',
              detail: '微信账号详情',
              remove: '移除微信账号确认',
            }[state.panel] +
            '"'
          : '') +
        '>' +
        decorated.map(html).join('') +
        '</section>'
      : '<div class="layer">' + base.map(html).join('') + '</div>';
    const summary = state.loginError
      ? '账号或密码错误。演示请使用 admin / demo123。'
      : state.busy
        ? '正在登录'
        : state.toast ||
          (state.panel === 'qr'
            ? design.steps[state.step][0]
            : state.drawerSaved
              ? '备注已保存'
              : '');
    app.innerHTML =
      layers +
      '<div id="feedback" class="visually-hidden" role="status" aria-live="polite">' +
      escape(summary) +
      '</div>';
    const active = focus && control(focus);
    if (active) {
      active.focus({ preventScroll: true });
      if (
        typeof options.start === 'number' &&
        active.setSelectionRange &&
        active.type !== 'number'
      )
        active.setSelectionRange(options.start, options.end);
    }
    fit();
  }
  function show(panel, from, data = {}) {
    if (!open.has(panel)) return;
    if (!modal.has(state.panel)) returnFocus = from;
    Object.assign(state, { panel, drawerSaved: false }, data);
    draw(panel === 'more' ? 'detail:' + state.account[0] : 'close');
  }
  function close() {
    if (!state.panel) return;
    state.panel = undefined;
    state.account = undefined;
    state.step = undefined;
    draw(returnFocus);
    returnFocus = undefined;
  }
  function toast(msg) {
    state.toast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      state.toast = undefined;
      const active = document.activeElement;
      if (active?.matches('input') || state.panel) return;
      draw(active?.dataset.id);
    }, 2600);
  }
  function beginLogin() {
    if (state.busy) return;
    const ok =
      credentials.admin.trim() === 'admin' &&
      credentials.password === 'demo123';
    state.busy = true;
    state.loginError = false;
    draw();
    busyTimer = setTimeout(() => {
      state.busy = false;
      if (!ok) {
        state.loginError = true;
        credentials.password = '';
        draw('password');
        return;
      }
      screen = 'picker';
      credentials.password = '';
      credentials.passwordVisible = false;
      draw('add');
    }, 320);
  }
  function changeQr() {
    if (state.step === 'scan') state.step = 'approve';
    else if (state.step === 'approve') {
      state.step = 'success';
      if (state.account) {
        state.account[3] = '在线';
        state.account[4] = '刚刚';
        state.highlight = state.account[0];
        toast('「' + state.account[1] + '」已恢复在线');
      } else {
        const n = ++sequence;
        const a = [
          'added-' + n,
          '微信账号 ' + String(n).padStart(2, '0'),
          '新增演示账号',
          '在线',
          '刚刚',
          '微',
          '#DFF1E8',
          '#1B6B51',
          'demo-' + n,
        ];
        state.rows.unshift(a);
        state.highlight = a[0];
        state.page = 0;
        toast('已添加「' + a[1] + '」');
      }
    } else if (state.step === 'success') {
      const selected = state.highlight;
      close();
      if (selected?.startsWith('added-'))
        control('pick:' + selected)?.focus({ preventScroll: true });
      return;
    } else state.step = 'scan';
    draw('advance');
  }
  const getAccount = (id) => state.rows.find((a) => a[0] === id);
  app.addEventListener('click', (e) => {
    const el = e.target.closest('button.control');
    if (!el) {
      if (state.panel === 'appearance' || state.panel === 'more') close();
      return;
    }
    const id = el.dataset.id;
    const [key, param] = id.split(':');
    if (key === 'mode') {
      modeSetting = param;
      persist();
      draw(id);
      return;
    }
    if (key === 'theme') {
      theme = param;
      persist();
      draw(id);
      return;
    }
    if (key === 'appearance') {
      state.panel === 'appearance' ? close() : show('appearance', id);
      return;
    }
    if (key === 'close') {
      close();
      return;
    }
    if (state.panel === 'appearance') {
      state.panel = undefined;
    }
    switch (key) {
      case 'login':
        beginLogin();
        break;
      case 'togglePassword':
        credentials.passwordVisible = !credentials.passwordVisible;
        draw(id);
        break;
      case 'logout':
        clearTimeout(busyTimer);
        clearTimeout(toastTimer);
        screen = 'login';
        state = { rows: state.rows };
        draw('admin');
        break;
      case 'add':
        if (screen === 'picker')
          show('qr', id, { step: 'scan', account: undefined });
        break;
      case 'pick':
        if (screen === 'picker' && getAccount(param)) {
          screen = 'manage';
          state.selectedId = param;
          state.tab = 'overview';
          state.taskFilter = 'all';
          state.period = '7';
          state.highlight = undefined;
          draw('tab:overview');
        }
        break;
      case 'back': {
        const selectedId = state.selectedId;
        screen = 'picker';
        state.selectedId = undefined;
        draw('pick:' + selectedId);
        break;
      }
      case 'tab':
        if (
          screen === 'manage' &&
          ['overview', 'tasks', 'analytics', 'settings'].includes(param)
        ) {
          state.tab = param;
          draw('tab:' + param);
        }
        break;
      case 'taskFilter':
        if (
          screen === 'manage' &&
          state.tab === 'tasks' &&
          ['all', 'open', 'done'].includes(param)
        ) {
          state.taskFilter = param;
          draw(id);
        }
        break;
      case 'task': {
        if (screen !== 'manage' || state.tab !== 'tasks') break;
        const account = getAccount(state.selectedId);
        const task =
          account && tasksFor(account).find((item) => item[0] === param);
        if (!task) break;
        const done = completedByAccount.get(account[0]) || {};
        done[param] = !(done[param] ?? task[3]);
        completedByAccount.set(account[0], done);
        draw(
          state.taskFilter === 'all' ? id : 'taskFilter:' + state.taskFilter,
        );
        break;
      }
      case 'period':
        if (
          screen === 'manage' &&
          state.tab === 'analytics' &&
          ['7', '30'].includes(param)
        ) {
          state.period = param;
          draw(id);
        }
        break;
      case 'detail':
      case 'edit':
        if (
          screen === 'manage' &&
          param === state.selectedId &&
          getAccount(param)
        ) {
          show('detail', id, {
            account: getAccount(param),
          });
          if (key === 'edit') control('remark')?.focus();
        }
        break;
      case 'relogin':
        if (
          screen === 'manage' &&
          param === state.selectedId &&
          getAccount(param)
        )
          show('qr', id, {
            step: 'scan',
            account: getAccount(param),
          });
        break;
      case 'drawerRelogin':
        show('qr', id, { step: 'scan' });
        break;
      case 'remove':
        if (
          screen === 'manage' &&
          param === state.selectedId &&
          getAccount(param)
        )
          show('remove', id, { account: getAccount(param) });
        break;
      case 'removeConfirm': {
        const a = state.account;
        state.rows = state.rows.filter((v) => v !== a);
        completedByAccount.delete(a[0]);
        screen = 'picker';
        state.selectedId = undefined;
        state.page = Math.min(
          state.page || 0,
          Math.max(0, Math.ceil(state.rows.length / 10) - 1),
        );
        toast('已移除「' + a[1] + '」');
        close();
        control('add')?.focus();
        break;
      }
      case 'save':
        state.account[2] = control('remark').value.trim().slice(0, 32);
        state.drawerSaved = true;
        draw('save');
        break;
      case 'advance':
        changeQr();
        break;
      case 'expire':
        state.step = 'expired';
        draw('advance');
        break;
      case 'fail':
        state.step = 'failure';
        draw('advance');
        break;
      case 'refresh':
        toast('演示账号列表已刷新');
        draw(id);
        break;
      case 'prev':
        state.page = Math.max(0, (state.page || 0) - 1);
        draw('next');
        break;
      case 'next':
        state.page = (state.page || 0) + 1;
        draw('prev');
        break;
    }
  });
  app.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.id === 'admin' || el.dataset.id === 'password')
      credentials[el.dataset.id] = el.value;
  });
  app.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.panel) {
      e.preventDefault();
      close();
      return;
    }
    if (
      e.key === 'Enter' &&
      ['admin', 'password'].includes(e.target.dataset.id)
    ) {
      e.preventDefault();
      beginLogin();
      return;
    }
    if (e.key === 'Enter' && e.target.dataset.id === 'remark') {
      e.preventDefault();
      control('save')?.click();
      return;
    }
    if (e.key === 'Tab' && modal.has(state.panel)) {
      const nodes = app.querySelectorAll('section .control');
      if (!nodes.length) return;
      if (e.shiftKey && document.activeElement === nodes[0]) {
        e.preventDefault();
        nodes[nodes.length - 1].focus();
      } else if (
        !e.shiftKey &&
        document.activeElement === nodes[nodes.length - 1]
      ) {
        e.preventDefault();
        nodes[0].focus();
      }
    }
  });
  window.addEventListener('resize', fit);
  media.addEventListener('change', () => {
    if (modeSetting === 'system') draw(document.activeElement?.dataset.id);
  });
  draw();
})();
