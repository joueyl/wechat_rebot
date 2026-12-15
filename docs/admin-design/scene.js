// Absolute-positioned desktop artwork shared by the design and local demo.
window.wechatAdminDesign = (() => {
  const modes = {
    light: {
      bg: '#F4F6F9',
      surface: '#FFFFFF',
      raised: '#F7F8FA',
      line: '#E4E7ED',
      line2: '#EBEEF5',
      text: '#192430',
      muted: '#566474',
      hint: '#687587',
      on: '#10263D',
      green: '#397C27',
      greenBg: '#F0F9EB',
      gray: '#59677A',
      grayBg: '#F0F2F5',
      amber: '#945C14',
      amberBg: '#FDF6EC',
      red: '#AD3535',
      redBg: '#FEF0F0',
      hero: '#0E2441',
      heroText: '#ECF4FF',
      heroMuted: '#A0B9DA',
      heroLine: '#264466',
      heroPanel: '#142D4C',
      grid: '#1F3B59',
    },
    dark: {
      bg: '#101317',
      surface: '#191D23',
      raised: '#20252D',
      line: '#343C47',
      line2: '#2B333D',
      text: '#EFF3F8',
      muted: '#B4BFCD',
      hint: '#9DAABD',
      on: '#0C1C2D',
      green: '#A6DA8E',
      greenBg: '#243529',
      gray: '#B5BFCC',
      grayBg: '#2A3039',
      amber: '#F1C27C',
      amberBg: '#392D20',
      red: '#FFAAAA',
      redBg: '#432727',
      hero: '#101D2E',
      heroText: '#EDF4FF',
      heroMuted: '#ABBDDA',
      heroLine: '#2C4567',
      heroPanel: '#14273F',
      grid: '#223751',
    },
  };
  const themes = {
    blue: {
      label: '默认蓝',
      seed: '#409EFF',
      light: ['#0968C9', '#075BAB', '#ECF5FF', '#B5D9FF', '#FFFFFF'],
      dark: ['#6BB4FF', '#92C9FF', '#172E46', '#325677', '#101C2A'],
    },
    teal: {
      label: '青绿',
      seed: '#159D86',
      light: ['#087D6D', '#066457', '#E8F7F3', '#ACE1D5', '#FFFFFF'],
      dark: ['#63D4BC', '#8DE3CF', '#15342F', '#2A5850', '#0B2621'],
    },
    purple: {
      label: '靛紫',
      seed: '#7765E5',
      light: ['#654BC8', '#533AAD', '#F2EEFF', '#D9CDFB', '#FFFFFF'],
      dark: ['#AB9AFF', '#C0B3FF', '#2D2544', '#514575', '#211837'],
    },
  };
  const getP = (mode = 'light', theme = 'blue') => {
    const [a, hover, soft, focus, ink] = themes[theme][mode];
    return {
      ...modes[mode],
      a,
      hover,
      soft,
      focus,
      ink,
      mode,
      solid: mode === 'light' && theme === 'blue' ? '#409EFF' : a,
      solidInk: mode === 'light' && theme === 'blue' ? '#10263D' : ink,
    };
  };
  const sample = [
    [
      'a1',
      '阿禾 · 客服',
      '官方咨询号',
      '在线',
      '今天 09:42',
      '禾',
      '#DFF1E8',
      '#1B6B51',
      'service-a',
    ],
    [
      'a2',
      '小周 · 运营',
      '社群日常维护',
      '在线',
      '今天 09:28',
      '周',
      '#E6EEFF',
      '#285B9F',
      'ops-z',
    ],
    [
      'a3',
      '北辰 · 通知',
      '活动提醒',
      '离线',
      '昨天 18:06',
      '北',
      '#EEE8FA',
      '#604998',
      'notice-b',
    ],
    [
      'a4',
      '晚柚 · 内容',
      '内容小助手',
      '登录过期',
      '12-10 16:20',
      '柚',
      '#FAECDC',
      '#88572E',
      'content-y',
    ],
    [
      'a5',
      '山岚 · 值班',
      '周末值班号',
      '在线',
      '今天 08:36',
      '岚',
      '#DAEDF4',
      '#2B6379',
      'duty-l',
    ],
    [
      'a6',
      '白桥 · 测试',
      '联调备用',
      '离线',
      '12-09 11:52',
      '白',
      '#E9EDF3',
      '#53647A',
      'test-q',
    ],
  ];
  const icons = {
    logo: 'M3 11a7 6 0 0 1 12-4.2M3 11c0 2 1 3.5 3 4.6l-1 3 3.7-1.8M10 13a6 5 0 1 1 11 2c-.4.7-1 1.3-1.8 1.8l.8 2.3-3-1.2a6 5 0 0 1-7-4.9H10M13 12h.01M17 12h.01M6 10h.01M10 10h.01',
    users:
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-5-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',
    sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19m11-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    moon: 'M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11Z',
    monitor: 'M3 4h18v13H3zM8 21h8m-4-4v4',
    check: 'm5 12 4 4 10-10',
    circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    warning:
      'M12 8v5m0 3h.01M11 3 2.5 18a1 1 0 0 0 1 2h17a1 1 0 0 0 1-2L13 3a1.2 1.2 0 0 0-2 0Z',
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM16 16l4 4',
    plus: 'M12 5v14M5 12h14',
    left: 'm14 6-6 6 6 6',
    right: 'm10 6 6 6-6 6',
    down: 'm6 9 6 6 6-6',
    x: 'm6 6 12 12M18 6 6 18',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    refresh: 'M20 10a8 8 0 1 0 .2 5M20 4v6h-6',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
    eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-4h.01m0 4v4',
    logout: 'M12 5H4v14h8m1-7h9m-4-4 4 4-4 4',
    analytics: 'M4 4v16h16M8 16v-4m4 4V8m4 8V5',
    gear: 'M10 3h4l.6 2.3 2 .9 2.2-.9 2 3.4-1.6 1.6v2.5l1.6 1.7-2 3.4-2.2-.9-2 .9-.6 2.1h-4l-.6-2.1-2-.9-2.2.9-2-3.4 1.6-1.7v-2.5L3.2 9.7l2-3.4 2.2.9 2-.9L10 3Zm4.7 9a2.7 2.7 0 1 0-5.4 0 2.7 2.7 0 0 0 5.4 0Z',
  };
  const phosphor = {
    logo: 'chats-circle',
    users: 'users',
    sun: 'sun',
    moon: 'moon',
    monitor: 'monitor',
    check: 'check',
    circle: 'circle',
    warning: 'warning',
    search: 'magnifying-glass',
    plus: 'plus',
    left: 'caret-left',
    right: 'caret-right',
    down: 'caret-down',
    x: 'x',
    more: 'dots-three',
    refresh: 'arrow-clockwise',
    lock: 'lock-simple',
    eye: 'eye',
    info: 'info',
    logout: 'sign-out',
    analytics: 'chart-bar',
    gear: 'gear',
  };
  function scene(p) {
    const q = [];
    const r = (x, y, w, h, fill, opt = {}) =>
      q.push({ kind: 'r', x, y, w, h, fill, ...opt });
    const t = (x, y, w, h, text, size = 14, fill = p.text, opt = {}) =>
      q.push({ kind: 't', x, y, w, h, text, size, fill, ...opt });
    const i = (x, y, w, icon, fill = p.muted) =>
      q.push({ kind: 'i', x, y, w, h: w, icon, fill });
    const hit = (x, y, w, h, id, label, extra = {}) =>
      q.push({ kind: 'hit', x, y, w, h, id, label, ...extra });
    const box = (x, y, w, h, fill = p.surface, rad = 6, border = p.line) =>
      r(x, y, w, h, fill, { rad, border });
    const label = (x, y, w, h, text, size = 14, fill = p.text, weight = 400) =>
      t(x, y, w, h, text, size, fill, { weight });
    const btn = (x, y, w, h, text, id, style = 'plain', ic) => {
      const f =
        style === 'primary'
          ? p.solid
          : style === 'soft'
            ? p.soft
            : style === 'danger'
              ? p.redBg
              : style === 'disabled'
                ? p.raised
                : p.surface;
      const c =
        style === 'primary'
          ? p.solidInk
          : style === 'soft'
            ? p.a
            : style === 'danger'
              ? p.red
              : style === 'disabled'
                ? p.hint
                : p.muted;
      box(
        x,
        y,
        w,
        h,
        f,
        5,
        style === 'plain' || style === 'disabled' ? p.line : null,
      );
      if (ic) i(x + 12, y + (h - 16) / 2, 16, ic, c);
      t(x + (ic ? 33 : 0), y, w - (ic ? 43 : 0), h, text, 14, c, {
        align: 'c',
        weight: 600,
      });
      if (id && style !== 'disabled') hit(x, y, w, h, id, text);
    };
    const iconBtn = (x, y, ic, id, l) => {
      box(x, y, 34, 34, p.surface, 5);
      i(x + 8, y + 8, 18, ic);
      if (id) hit(x, y, 34, 34, id, l);
    };
    const line = (x, y, w) => r(x, y, w, 1, p.line2);
    const dot = (x, y, col) => r(x, y, 7, 7, col, { rad: 4 });
    const badge = (x, y, value) => {
      let [f, c, w] =
        value === '在线'
          ? [p.greenBg, p.green, 56]
          : value === '离线'
            ? [p.grayBg, p.gray, 56]
            : [p.amberBg, p.amber, 82];
      r(x, y, w, 26, f, { rad: 4 });
      dot(x + 9, y + 10, c);
      label(x + 22, y, w - 22, 26, value, 12, c, 600);
    };
    const brand = (x, y) => {
      r(x, y, 34, 34, p.a, { rad: 9 });
      i(x + 6, y + 6, 22, 'logo', p.ink);
      label(x + 44, y, 145, 21, '微信机器人', 17, p.text, 700);
      label(x + 44, y + 21, 145, 14, '管理台', 11, p.hint, 500);
    };
    const appearanceBtn = (x, y) =>
      btn(
        x,
        y,
        102,
        34,
        '外观设置',
        'appearance',
        'plain',
        p.mode === 'dark' ? 'moon' : 'sun',
      );
    const avatar = (x, y, a, s = 34) => {
      r(x, y, s, s, a[6], { rad: s / 2 });
      t(x, y, s, s, a[5], s > 40 ? 20 : 13, a[7], { weight: 700, align: 'c' });
    };
    return {
      q,
      r,
      t,
      i,
      hit,
      box,
      label,
      btn,
      iconBtn,
      line,
      dot,
      badge,
      brand,
      appearanceBtn,
      avatar,
      p,
    };
  }
  function login(s, state = {}) {
    const { p, r, i, hit, box, label, btn, line, dot, brand, appearanceBtn } =
      s;
    r(0, 0, 1440, 900, p.bg);
    r(0, 0, 1440, 72, p.surface);
    line(0, 71, 1440);
    brand(38, 19);
    appearanceBtn(1302, 19);
    r(36, 108, 710, 720, p.hero, { rad: 14, border: p.heroLine });
    for (let j = 0; j < 8; j++)
      for (let k = 0; k < 15; k++)
        r(65 + k * 45, 397 + j * 47, 2, 2, p.grid, { rad: 1 });
    r(78, 151, 115, 30, p.heroPanel, { rad: 4, border: p.heroLine });
    dot(90, 163, '#75D3AF');
    label(105, 151, 85, 30, '账号工作台', 13, p.heroText, 600);
    label(78, 219, 588, 59, '集中管理微信账号', 43, p.heroText, 700);
    label(
      79,
      299,
      582,
      30,
      '在同一个工作台添加账号、查看连接状态，',
      17,
      p.heroMuted,
    );
    label(
      79,
      331,
      582,
      30,
      '并为离线或登录过期的账号恢复登录。',
      17,
      p.heroMuted,
    );
    const nx = 90,
      ny = 456;
    r(nx + 44, ny + 100, 250, 2, '#355579');
    r(nx + 293, ny + 34, 2, 131, '#355579');
    for (const d of [34, 100, 165]) r(nx + 294, ny + d, 120, 2, '#355579');
    r(nx, ny + 61, 241, 79, p.heroPanel, { rad: 9, border: '#3B5E88' });
    r(nx + 15, ny + 79, 42, 42, '#214C77', { rad: 9 });
    i(nx + 24, ny + 88, 24, 'logo', '#B9DBFF');
    label(nx + 69, ny + 73, 163, 28, '微信机器人管理台', 16, p.heroText, 700);
    label(nx + 69, ny + 103, 160, 20, '多账号工作台', 12, p.heroMuted);
    [
      ['客服账号', '在线', '#94D8A7'],
      ['运营账号', '在线', '#94D8A7'],
      ['通知账号', '离线', '#B0BED0'],
    ].forEach(([n, v, c], idx) => {
      const x = nx + 355,
        y = ny + 9 + idx * 65;
      r(x, y, 230, 51, p.heroPanel, { rad: 7, border: '#365779' });
      r(x + 11, y + 11, 28, 28, '#223E61', { rad: 6 });
      i(x + 17, y + 17, 16, 'users', '#A5C6ED');
      label(x + 51, y, 100, 51, n, 14, p.heroText, 600);
      dot(x + 161, y + 23, c);
      label(x + 173, y, 55, 51, v, 12, c);
    });
    lineOn(78, 747, 624, p.heroLine);
    label(
      78,
      759,
      600,
      33,
      '后台登录与微信扫码登录分开进行',
      13,
      p.heroMuted,
      500,
    );
    function lineOn(x, y, w, fill) {
      r(x, y, w, 1, fill);
    }
    box(826, 193, 482, 538, p.surface, 12);
    r(869, 228, 42, 42, p.soft, { rad: 9 });
    i(879, 238, 22, 'lock', p.a);
    label(869, 287, 394, 47, '管理员登录', 32, p.text, 700);
    label(869, 337, 392, 26, '使用后台管理员账号登录管理台', 15, p.muted);
    label(869, 389, 392, 22, '管理员账号', 14, p.text, 600);
    box(869, 421, 396, 44, p.surface, 5, state.loginError ? p.red : p.line);
    label(883, 421, 350, 44, '请输入管理员账号', 14, p.hint);
    hit(869, 421, 396, 44, 'admin', '管理员账号', {
      input: 'text',
      hint: '请输入管理员账号',
    });
    label(869, 482, 392, 22, '密码', 14, p.text, 600);
    box(869, 513, 396, 44, p.surface, 5, state.loginError ? p.red : p.line);
    label(883, 513, 344, 44, '请输入密码', 14, p.hint);
    hit(869, 513, 355, 44, 'password', '密码', {
      input: 'password',
      hint: '请输入密码',
    });
    i(1235, 527, 16, 'eye', p.hint);
    hit(1228, 513, 37, 44, 'togglePassword', '显示或隐藏密码');
    if (state.loginError)
      label(
        869,
        561,
        395,
        25,
        '账号或密码错误。演示请使用 admin / demo123。',
        12,
        p.red,
      );
    btn(
      869,
      592,
      396,
      44,
      state.busy ? '登录中…' : '登录管理台',
      'login',
      state.busy ? 'disabled' : 'primary',
    );
    line(869, 657, 396);
    i(869, 675, 15, 'info', p.hint);
    label(892, 667, 370, 31, '演示账号：admin / demo123', 13, p.muted);
    label(37, 842, 540, 30, '微信机器人管理台  /  桌面原型', 12, p.hint);
  }
  function dashboard(s, state = {}) {
    const {
      p,
      r,
      t,
      i,
      hit,
      box,
      label,
      btn,
      iconBtn,
      line,
      dot,
      badge,
      brand,
      appearanceBtn,
      avatar,
    } = s;
    const rows = state.rows || sample;
    const matches = rows.filter(
      (a) =>
        (!state.filter || state.filter === a[3]) &&
        (!state.search ||
          [a[1], a[2], a[8]]
            .join(' ')
            .toLowerCase()
            .includes(state.search.toLowerCase())),
    );
    r(0, 0, 1440, 900, p.bg);
    r(0, 0, 224, 900, p.surface);
    r(223, 0, 1, 900, p.line);
    brand(24, 19);
    line(0, 71, 224);
    label(25, 103, 162, 20, '工作台', 12, p.hint, 600);
    box(14, 135, 195, 44, p.soft, 6);
    r(14, 145, 3, 24, p.a, { rad: 2 });
    i(29, 148, 18, 'users', p.a);
    label(58, 135, 145, 44, '微信账号管理', 14, p.a, 700);
    r(0, 833, 223, 1, p.line2);
    dot(25, 865, p.green);
    label(43, 849, 169, 38, '本地演示 · 未连接微信', 12, p.muted);
    r(224, 0, 1216, 72, p.surface);
    line(224, 71, 1216);
    label(256, 18, 512, 35, '工作台  /  微信账号管理', 14, p.muted);
    appearanceBtn(1161, 19);
    r(1284, 21, 31, 31, p.soft, { rad: 16 });
    t(1284, 21, 31, 31, '管', 12, p.a, { align: 'c', weight: 700 });
    label(1324, 19, 77, 34, '管理员', 13, p.text, 600);
    i(1390, 28, 16, 'logout', p.hint);
    hit(1280, 14, 126, 44, 'logout', '退出管理员登录');
    label(256, 96, 701, 46, '微信账号管理', 30, p.text, 700);
    label(
      257,
      145,
      722,
      26,
      '在一个列表中查看状态、添加微信账号并恢复登录。',
      14,
      p.muted,
    );
    btn(1240, 115, 168, 38, '添加微信账号', 'add', 'primary', 'plus');
    const stats = [
      ['账号总数', rows.length, '已添加的微信账号', 'users', p.soft, p.a],
      [
        '在线',
        rows.filter((a) => a[3] === '在线').length,
        '当前连接正常',
        'check',
        p.greenBg,
        p.green,
      ],
      [
        '离线',
        rows.filter((a) => a[3] === '离线').length,
        '可手动重新登录',
        'circle',
        p.grayBg,
        p.gray,
      ],
      [
        '登录过期',
        rows.filter((a) => a[3] === '登录过期').length,
        '需要重新扫码',
        'warning',
        p.amberBg,
        p.amber,
      ],
    ];
    stats.forEach(([n, v, d, ic, bg, f], j) => {
      const x = 256 + 292 * j;
      box(x, 191, 276, 119, p.surface, 8);
      label(x + 16, 204, 187, 23, n, 14, p.muted, 600);
      label(x + 16, 231, 189, 38, String(v).padStart(2, '0'), 29, p.text, 700);
      label(x + 16, 273, 230, 21, d, 12, p.hint);
      r(x + 220, 209, 38, 38, bg, { rad: 7 });
      i(x + 229, 218, 20, ic, f);
    });
    const page = Math.min(
        state.page || 0,
        Math.max(0, Math.ceil(matches.length / 6) - 1),
      ),
      visible = matches.slice(page * 6, page * 6 + 6);
    box(256, 331, 1152, 508, p.surface, 8);
    label(277, 344, 400, 30, '账号列表', 17, p.text, 700);
    label(277, 377, 380, 21, '共 ' + matches.length + ' 个账号', 12, p.hint);
    box(891, 352, 260, 36, p.surface, 5);
    i(904, 362, 16, 'search');
    label(
      929,
      352,
      213,
      36,
      state.search || '搜索昵称、备注或别名',
      13,
      state.search ? p.text : p.hint,
    );
    hit(926, 352, 218, 36, 'search', '搜索昵称、备注或别名', {
      input: 'search',
      hint: '搜索昵称、备注或别名',
      value: state.search || '',
    });
    box(1161, 352, 122, 36, p.surface, 5);
    label(1173, 352, 88, 36, state.filter || '全部状态', 13, p.muted);
    i(1260, 364, 12, 'down');
    hit(1161, 352, 122, 36, 'filter', '按连接状态筛选', { filter: true });
    btn(1294, 352, 94, 36, '刷新', 'refresh', 'plain', 'refresh');
    r(257, 413, 1150, 40, p.raised);
    line(257, 412, 1150);
    [
      [278, '微信昵称'],
      [514, '备注'],
      [771, '连接状态'],
      [949, '最近登录'],
      [1174, '操作'],
    ].forEach(([x, n]) => label(x, 413, 218, 40, n, 13, p.muted, 700));
    if (!visible.length) {
      r(810, 481, 44, 44, p.soft, { rad: 10 });
      i(822, 493, 20, state.listError ? 'warning' : 'users', p.a);
      t(
        526,
        533,
        600,
        36,
        state.listError
          ? '账号列表加载失败'
          : rows.length
            ? '未找到匹配的账号'
            : '还没有微信账号',
        18,
        p.text,
        { weight: 700, align: 'c' },
      );
      t(
        526,
        572,
        600,
        29,
        state.listError
          ? '请重试，或稍后再查看。'
          : rows.length
            ? '调整搜索关键词或状态筛选。'
            : '添加第一个微信账号后，即可在这里管理。',
        14,
        p.muted,
        { align: 'c' },
      );
      btn(
        752,
        621,
        152,
        38,
        state.listError ? '重试' : rows.length ? '清除筛选' : '添加微信账号',
        state.listError ? 'refresh' : rows.length ? 'clearFilter' : 'add',
        'primary',
      );
    }
    visible.forEach((a, j) => {
      const y = 453 + 52 * j;
      if (state.highlight === a[0] || (!state.rows && j === 2))
        r(257, y, 1150, 52, state.highlight === a[0] ? p.soft : p.raised);
      avatar(278, y + 9, a);
      label(323, y + 4, 182, 25, a[1], 14, p.text, 600);
      label(323, y + 28, 174, 18, a[8], 11, p.hint);
      label(514, y, 243, 52, a[2] || '—', 14, p.muted);
      badge(771, y + 13, a[3]);
      label(949, y, 192, 52, a[4], 13, p.muted);
      const act = a[3] === '在线' ? '查看' : '重新登录';
      label(1174, y, 112, 52, act, 14, p.a, 600);
      hit(
        1167,
        y + 8,
        110,
        36,
        (a[3] === '在线' ? 'detail:' : 'relogin:') + a[0],
        act + ' ' + a[1],
      );
      i(1307, y + 17, 20, 'more');
      hit(1297, y + 8, 42, 36, 'more:' + a[0], a[1] + ' 更多操作');
      line(257, y + 51, 1150);
    });
    label(
      278,
      790,
      260,
      34,
      '第 ' + (page + 1) + ' 页 · 每页 6 个账号',
      12,
      p.hint,
    );
    iconBtn(1267, 788, 'left', page ? 'prev' : null, '上一页');
    r(1311, 788, 34, 34, p.soft, { rad: 5 });
    t(1311, 788, 34, 34, String(page + 1), 13, p.a, {
      align: 'c',
      weight: 700,
    });
    iconBtn(
      1354,
      788,
      'right',
      (page + 1) * 6 < matches.length ? 'next' : null,
      '下一页',
    );
    label(258, 851, 480, 29, '微信机器人管理台  /  账号工作台', 12, p.hint);
    if (state.toast) {
      box(548, 82, 357, 38, p.greenBg, 6, p.green);
      i(562, 94, 15, 'check', p.green);
      label(585, 82, 315, 38, state.toast, 13, p.green, 600);
    }
  }
  function qrPattern() {
    const q = [];
    const cell = (x, y) => q.push([x, y]);
    for (const [ox, oy] of [
      [0, 0],
      [14, 0],
      [0, 14],
    ])
      for (let y = 0; y < 7; y++)
        for (let x = 0; x < 7; x++)
          if (
            x === 0 ||
            x === 6 ||
            y === 0 ||
            y === 6 ||
            (x >= 2 && x <= 4 && y >= 2 && y <= 4)
          )
            cell(x + ox, y + oy);
    for (let y = 0; y < 21; y++)
      for (let x = 0; x < 21; x++)
        if (
          !((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) &&
          (x === 6 || y === 6
            ? (x + y) % 2 === 0
            : (x * 43 + y * 31 + x * y * 13 + x * x + y * y) % 17 < 8)
        )
          cell(x, y);
    return q;
  }
  function qr(s, x, y, step) {
    s.r(x, y, step * 29, step * 29, '#FFFFFF', { rad: 5, border: '#DBE1EA' });
    for (const [a, b] of qrPattern())
      s.r(x + (a + 4) * step, y + (b + 4) * step, step, step, '#182537');
  }
  const steps = {
    scan: ['等待扫码', '打开微信，点击「扫一扫」扫描二维码。', '模拟已扫码'],
    approve: [
      '等待手机确认',
      '请在手机微信中确认登录，再回到此页面。',
      '模拟确认成功',
    ],
    success: ['登录成功', '该微信账号已在线，列表状态已更新。', '完成'],
    expired: [
      '二维码已过期',
      '刷新二维码后，重新使用微信扫一扫。',
      '刷新二维码',
    ],
    failure: ['登录失败', '本次登录未完成。你可以重新获取二维码再试。', '重试'],
  };
  function overlay(s) {
    s.r(0, 0, 1440, 900, '#08111D', { opacity: 0.58 });
  }
  function modal(s, state = {}) {
    const { p, r, t, i, hit, box, label, btn, iconBtn, line } = s;
    const step = state.step || 'scan',
      a = state.account;
    overlay(s);
    box(464, 147, 512, 606, p.surface, 10);
    label(
      489,
      165,
      414,
      37,
      a ? '重新登录微信账号' : '添加微信账号',
      21,
      p.text,
      700,
    );
    iconBtn(917, 165, 'x', 'close', '关闭扫码窗口');
    label(
      489,
      205,
      452,
      29,
      a ? '正在操作：' + a[1] : '将一个新的微信账号连接到管理台',
      14,
      p.muted,
    );
    line(464, 248, 512);
    const vals = [
      ['扫码', step === 'scan' || step === 'expired' || step === 'failure'],
      ['手机确认', step === 'approve'],
      ['完成', step === 'success'],
    ];
    r(571, 284, 296, 1, p.line);
    vals.forEach(([name, active], j) => {
      const x = 545 + j * 147;
      r(x + 54, 272, 24, 24, active ? p.a : p.raised, {
        rad: 12,
        border: active ? p.a : p.line,
      });
      t(x + 54, 272, 24, 24, String(j + 1), 12, active ? p.ink : p.muted, {
        align: 'c',
        weight: 700,
      });
      t(x, 302, 131, 26, name, 13, active ? p.a : p.muted, {
        align: 'c',
        weight: active ? 700 : 400,
      });
    });
    if (step === 'scan') qr(s, 633, 343, 6);
    else {
      const [ic, bg, fg] =
        step === 'approve'
          ? ['monitor', p.soft, p.a]
          : step === 'success'
            ? ['check', p.greenBg, p.green]
            : step === 'expired'
              ? ['refresh', p.amberBg, p.amber]
              : ['warning', p.redBg, p.red];
      r(632, 343, 176, 174, p.raised, { rad: 7, border: p.line });
      r(686, 395, 68, 68, bg, { rad: 34 });
      i(706, 415, 28, ic, fg);
    }
    t(
      505,
      526,
      430,
      29,
      step === 'scan'
        ? '示意码 · 不可扫描'
        : step === 'approve'
          ? '手机端待确认'
          : step === 'success'
            ? '微信账号已连接'
            : '需要重新获取二维码',
      12,
      p.hint,
      { align: 'c' },
    );
    const [ttl, desc, action] = steps[step];
    const bg =
      step === 'failure'
        ? p.redBg
        : step === 'expired'
          ? p.amberBg
          : step === 'success'
            ? p.greenBg
            : p.soft;
    const fg =
      step === 'failure'
        ? p.red
        : step === 'expired'
          ? p.amber
          : step === 'success'
            ? p.green
            : p.a;
    r(489, 568, 462, 74, bg, { rad: 6 });
    i(
      502,
      583,
      17,
      step === 'success'
        ? 'check'
        : step === 'expired' || step === 'failure'
          ? 'warning'
          : 'info',
      fg,
    );
    label(529, 576, 404, 28, ttl, 14, fg, 700);
    label(529, 606, 404, 23, desc, 13, p.muted);
    line(464, 663, 512);
    if (step === 'scan' || step === 'approve') {
      label(489, 674, 125, 24, '演示异常状态：', 11, p.hint);
      label(489, 698, 124, 26, '过期    /    失败', 12, p.a, 600);
      hit(486, 696, 39, 30, 'expire', '模拟二维码过期');
      hit(556, 696, 36, 30, 'fail', '模拟登录失败');
    }
    if (step !== 'success') btn(733, 684, 81, 38, '取消', 'close');
    btn(826, 684, 125, 38, action, 'advance', 'primary');
  }
  function drawer(s, state = {}) {
    const { p, r, i, hit, box, label, btn, iconBtn, line, badge, avatar } = s;
    const a = state.account || sample[2];
    overlay(s);
    r(981, 0, 459, 900, p.surface);
    label(1009, 28, 347, 42, '微信账号详情', 22, p.text, 700);
    iconBtn(1378, 31, 'x', 'close', '关闭详情');
    line(981, 84, 459);
    avatar(1009, 108, a, 60);
    label(1086, 111, 307, 32, a[1], 20, p.text, 700);
    label(1086, 148, 280, 22, a[8], 13, p.hint);
    label(1009, 207, 353, 35, '连接信息', 16, p.text, 700);
    box(1009, 257, 403, 165, p.surface, 6);
    r(1010, 258, 108, 163, p.raised);
    r(1118, 258, 1, 163, p.line2);
    [
      ['连接状态', a[3]],
      ['最近登录', a[4]],
      ['账号别名', a[8]],
    ].forEach(([k, v], j) => {
      const y = 258 + j * 54;
      if (j) line(1009, y, 403);
      label(1023, y, 95, 54, k, 13, p.muted, 600);
      if (j === 0) badge(1134, y + 14, v);
      else label(1134, y, 271, 54, v, 14, p.text);
    });
    label(1009, 460, 350, 27, '账号备注', 16, p.text, 700);
    label(1009, 493, 350, 23, '备注只在管理台显示。', 13, p.hint);
    box(1009, 531, 403, 48, p.surface, 6);
    label(1022, 531, 373, 48, a[2] || '添加备注', 14, p.muted);
    hit(1009, 531, 403, 48, 'remark', '账号备注', {
      input: 'text',
      hint: '添加备注',
      value: a[2] || '',
      max: 32,
    });
    btn(1304, 597, 108, 36, '保存备注', 'save', 'plain');
    if (state.drawerSaved)
      label(1009, 596, 220, 38, '备注已保存', 13, p.green, 600);
    r(1009, 673, 403, 57, p.soft, { rad: 6 });
    i(1023, 693, 16, 'info', p.a);
    label(1047, 679, 354, 44, '重新登录只影响这个微信账号。', 13, p.a);
    line(981, 817, 459);
    btn(1138, 842, 111, 38, '关闭', 'close');
    btn(1262, 842, 150, 38, '重新登录', 'drawerRelogin', 'primary');
  }
  function settings(s, modeSetting = 'light', theme = 'blue') {
    const { p, r, t, i, hit, box, label, iconBtn, line } = s;
    const isLogin = s.isLogin;
    const x = isLogin ? 1052 : 987,
      y = 79;
    box(x, y, 352, 319, p.surface, 8, p.line);
    label(x + 18, y + 12, 280, 32, '外观设置', 17, p.text, 700);
    iconBtn(x + 304, y + 11, 'x', 'close', '关闭外观设置');
    label(x + 18, y + 56, 309, 23, '显示模式', 13, p.muted, 600);
    [
      ['light', '浅色', 'sun'],
      ['dark', '黑暗', 'moon'],
      ['system', '跟随系统', 'monitor'],
    ].forEach(([k, n, ic], idx) => {
      const xx = x + 18 + 106 * idx,
        sel = modeSetting === k;
      box(xx, y + 88, 100, 70, sel ? p.soft : p.surface, 6, sel ? p.a : p.line);
      i(xx + 41, y + 100, 18, ic, sel ? p.a : p.hint);
      t(xx, y + 126, 100, 21, n, 13, sel ? p.a : p.muted, {
        align: 'c',
        weight: sel ? 700 : 400,
      });
      hit(xx, y + 88, 100, 70, 'mode:' + k, n, { pressed: sel });
    });
    label(x + 18, y + 175, 310, 24, '主题色', 13, p.muted, 600);
    Object.entries(themes).forEach(([k, d], idx) => {
      const xx = x + 18 + 106 * idx,
        sel = theme === k;
      box(
        xx,
        y + 207,
        100,
        40,
        sel ? p.soft : p.surface,
        5,
        sel ? p.a : p.line,
      );
      r(xx + 11, y + 220, 14, 14, d.seed, { rad: 7 });
      label(
        xx + 32,
        y + 207,
        66,
        40,
        d.label,
        13,
        sel ? p.a : p.muted,
        sel ? 700 : 400,
      );
      hit(xx, y + 207, 100, 40, 'theme:' + k, d.label, { pressed: sel });
    });
    line(x + 18, y + 265, 316);
    label(
      x + 18,
      y + 274,
      316,
      27,
      '偏好即时生效，并保留在当前浏览器。',
      12,
      p.hint,
    );
  }
  function more(s, state) {
    const { p, hit, box, label, line, btn, iconBtn } = s;
    const a = state.account;
    if (state.panel === 'remove') {
      overlay(s);
      box(490, 315, 460, 260, p.surface, 8);
      label(516, 333, 347, 48, '移除微信账号？', 21, p.text, 700);
      iconBtn(892, 333, 'x', 'close', '关闭移除确认');
      label(
        516,
        398,
        412,
        30,
        '将「' + a[1] + '」从演示列表移除。',
        14,
        p.muted,
      );
      label(516, 431, 412, 28, '其他微信账号不受影响。', 14, p.muted);
      line(490, 485, 460);
      btn(697, 505, 90, 39, '取消', 'close');
      btn(800, 505, 123, 39, '确认移除', 'removeConfirm', 'danger');
      return;
    }
    const y = Math.min(
      691,
      490 +
        52 *
          Math.max(
            0,
            (state.rows || sample).findIndex((row) => row[0] === a[0]) % 6,
          ),
    );
    box(1183, y, 173, 128, p.surface, 6);
    [
      ['查看详情', 'detail:', p.text],
      ['重新登录', 'relogin:', p.text],
      ['移除账号', 'remove:', p.red],
    ].forEach(([n, id, c], j) => {
      label(1199, y + 6 + 38 * j, 138, 38, n, 14, c);
      hit(1187, y + 6 + 38 * j, 164, 38, id + a[0], n);
    });
  }
  function make(
    screen,
    mode = 'light',
    theme = 'blue',
    state = {},
    onlyPanel = false,
  ) {
    const s = scene(getP(mode, theme));
    s.isLogin = screen === 'login';
    if (!onlyPanel) {
      if (s.isLogin) login(s, state);
      else dashboard(s, state);
    }
    if (state.panel && state.panel !== 'appearance') {
      const hitIds = new Set(
        state.panel === 'more' ? ['more:' + state.account[0]] : [],
      );
      if (state.panel !== 'more')
        s.q.splice(
          0,
          s.q.length,
          ...s.q.filter((o) => o.kind !== 'hit' || hitIds.has(o.id)),
        );
      if (state.panel === 'qr') modal(s, state);
      else if (state.panel === 'detail') drawer(s, state);
      else more(s, state);
    }
    if (state.panel === 'appearance')
      settings(s, state.modeSetting || mode, theme);
    return s.q;
  }
  return {
    make,
    scene,
    getP,
    themes,
    modes,
    sample,
    steps,
    icons,
    phosphor,
    qrPattern,
  };
})();
