'use strict';

window.wechatAdminWorkspace = (() => {
  const design = window.wechatAdminDesign;

  function workspace(screen, mode, theme, state = {}) {
    const s = design.scene(design.getP(mode, theme));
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
      badge,
      brand,
      avatar,
    } = s;
    r(0, 0, 1920, 1080, p.bg);
    r(0, 0, 1920, 80, p.surface);
    line(0, 79, 1920);
    brand(48, 22);
    btn(
      1618,
      23,
      106,
      35,
      '外观设置',
      'appearance',
      'plain',
      mode === 'dark' ? 'moon' : 'sun',
    );
    r(1750, 25, 32, 32, p.soft, { rad: 16 });
    t(1750, 25, 32, 32, '管', 12, p.a, { align: 'c', weight: 700 });
    label(1792, 23, 63, 37, '管理员', 13, p.text, 600);
    i(1856, 33, 16, 'logout');
    hit(1744, 17, 137, 49, 'logout', '退出管理员登录');
    if (screen === 'picker')
      label(
        144,
        1024,
        848,
        29,
        '微信机器人管理台  /  本地演示 · 未连接微信',
        12,
        p.hint,
      );
    if (state.toast) {
      box(767, 93, 386, 39, p.greenBg, 6, p.green);
      i(781, 105, 15, 'check', p.green);
      label(804, 93, 340, 39, state.toast, 13, p.green, 600);
    }
    if (screen === 'picker') {
      const rows = state.rows || design.sample;
      const count = Math.max(1, Math.ceil(rows.length / 10));
      const page = Math.min(state.page || 0, count - 1);
      label(144, 121, 1050, 27, '工作台  /  微信账号', 13, p.muted);
      label(144, 155, 1050, 57, '微信账号', 36, p.text, 700);
      label(
        144,
        217,
        900,
        28,
        '选择一个账号头像，进入对应的管理页。',
        15,
        p.muted,
      );
      btn(1618, 171, 158, 42, '添加账号', 'add', 'primary', 'plus');
      line(144, 267, 1632);
      const n = rows.length;
      label(
        144,
        282,
        575,
        34,
        '账号列表   ·   共 ' + n + ' 个账号',
        16,
        p.text,
        700,
      );
      if (!n || state.listError) {
        box(144, 335, 1632, 499, p.surface, 10);
        r(928, 459, 64, 64, p.soft, { rad: 16 });
        i(947, 478, 26, state.listError ? 'warning' : 'users', p.a);
        t(
          660,
          541,
          600,
          43,
          state.listError ? '账号列表加载失败' : '还没有微信账号',
          21,
          p.text,
          { align: 'c', weight: 700 },
        );
        t(
          620,
          589,
          680,
          36,
          state.listError
            ? '请重试，或稍后再查看。'
            : '添加第一个微信账号后，即可在这里选择并管理。',
          15,
          p.muted,
          { align: 'c' },
        );
        btn(
          886,
          651,
          148,
          40,
          state.listError ? '重试' : '添加账号',
          state.listError ? 'refresh' : 'add',
          'primary',
        );
      }
      rows.slice(page * 10, page * 10 + 10).forEach((a, j) => {
        const x = 144 + (j % 5) * 330,
          y = 335 + Math.floor(j / 5) * 253;
        const fresh = state.highlight === a[0];
        box(x, y, 312, 229, p.surface, 9, fresh ? p.a : p.line);
        if (fresh) r(x + 1, y + 1, 310, 3, p.a, { rad: 2 });
        avatar(x + 119, y + 20, a, 74);
        t(x + 15, y + 103, 282, 29, a[1], 17, p.text, {
          align: 'c',
          weight: 700,
        });
        t(x + 15, y + 133, 282, 22, a[8], 13, p.hint, { align: 'c' });
        badge(x + (a[3] === '登录过期' ? 115 : 128), y + 163, a[3]);
        t(x + 20, y + 194, 272, 25, '管理此账号  ›', 12, p.a, {
          align: 'c',
          weight: 600,
        });
        hit(
          x,
          y,
          312,
          229,
          'pick:' + a[0],
          '管理微信账号 ' + a[1] + ', ' + a[3],
        );
      });
      if (n > 0) {
        label(
          144,
          867,
          670,
          38,
          '第 ' + (page + 1) + ' / ' + count + ' 页  ·  每行 5 个账号',
          13,
          p.hint,
        );
        iconBtn(1644, 870, 'left', page > 0 ? 'prev' : null, '上一页');
        r(1693, 870, 34, 34, p.soft, { rad: 5 });
        t(1693, 870, 34, 34, String(page + 1), 13, p.a, {
          align: 'c',
          weight: 700,
        });
        iconBtn(1742, 870, 'right', page + 1 < count ? 'next' : null, '下一页');
      }
      return s.q;
    }

    const a = state.selected || design.sample[2];
    const tab = state.tab || 'overview';
    const demoTasks = tasksFor(a);
    const completed = state.completed || {};
    const pending = demoTasks.filter(
      (task) => !(completed[task[0]] ?? task[3]),
    ).length;
    const tabs = [
      ['overview', '工作台', 'monitor'],
      ['tasks', '待办事项', 'check'],
      ['analytics', '数据分析', 'analytics'],
      ['settings', '账号设置', 'gear'],
    ];
    const current = tabs.find(([id]) => id === tab) || tabs[0];

    r(0, 80, 264, 1000, p.surface);
    r(263, 80, 1, 1000, p.line);
    btn(24, 105, 216, 37, '返回账号列表', 'back', 'plain', 'left');
    label(25, 171, 212, 27, '当前账号', 12, p.hint, 700);
    box(24, 208, 216, 100, p.raised, 7);
    avatar(36, 224, a, 43);
    label(90, 217, 140, 30, a[1], 14, p.text, 700);
    label(90, 246, 140, 20, a[8], 11, p.hint);
    badge(90, 270, a[3]);
    label(25, 332, 214, 25, '账号后台', 12, p.hint, 700);
    tabs.forEach(([id, title, icon], jin) => {
      const y = 366 + jin * 57;
      const active = current[0] === id;
      if (active) {
        r(24, y, 216, 44, p.soft, { rad: 5 });
        r(24, y + 10, 3, 24, p.a, { rad: 2 });
      }
      i(38, y + 13, 18, icon, active ? p.a : p.muted);
      label(
        68,
        y,
        125,
        44,
        title,
        14,
        active ? p.a : p.text,
        active ? 700 : 500,
      );
      if (id === 'tasks' && pending) {
        r(199, y + 11, 27, 22, p.raised, { rad: 4 });
        t(199, y + 11, 27, 22, String(pending), 12, p.muted, {
          align: 'c',
          weight: 700,
        });
      }
      hit(24, y, 216, 44, 'tab:' + id, title, { current: active });
    });
    line(24, 1003, 216);
    i(24, 1023, 15, 'info', p.hint);
    label(46, 1015, 191, 32, '本地演示 · 未连接微信', 12, p.hint);

    label(
      304,
      115,
      880,
      28,
      '微信账号  /  ' + a[1] + '  /  ' + current[1],
      13,
      p.muted,
    );
    label(304, 155, 1160, 58, current[1], 35, p.text, 700);
    label(
      305,
      219,
      1110,
      28,
      {
        overview: '查看当前账号的连接情况、待办与消息概况。',
        tasks: '处理当前微信账号的待办，勾选后可随时撤销。',
        analytics: '查看当前微信账号的消息与会话统计。以下为演示数据。',
        settings: '管理当前账号的登录、详情、备注与移除。',
      }[current[0]],
      15,
      p.muted,
    );

    const x0 = 304,
      content = 1570;
    const history = statsFor(
      a,
      tab === 'analytics' && state.period === '30' ? 30 : 7,
    );
    const sent = history.reduce((sum, v) => sum + v.sent, 0);
    const received = history.reduce((sum, v) => sum + v.received, 0);
    const conversations = history.reduce((sum, v) => sum + v.sessions, 0);

    function metrics(items) {
      items.forEach(([name, value, note, icon], j) => {
        const x = x0 + j * 530;
        box(x, 278, 510, 119, p.surface, 8);
        label(x + 20, 290, 430, 27, name, 14, p.muted, 600);
        label(x + 20, 319, 430, 40, String(value), 28, p.text, 700);
        label(x + 20, 366, 450, 21, note, 12, p.hint);
        r(x + 450, 294, 39, 39, p.soft, { rad: 7 });
        i(x + 460, 304, 19, icon, p.a);
      });
    }
    function rows(target, x, y, w, hasActions) {
      if (!target.length) {
        i(x + w / 2 - 13, y + 24, 26, 'check', p.hint);
        t(x + 30, y + 63, w - 60, 37, '暂无待办事项', 17, p.text, {
          align: 'c',
          weight: 700,
        });
        t(
          x + 30,
          y + 102,
          w - 60,
          29,
          '当前分类下没有需要展示的事项。',
          13,
          p.hint,
          { align: 'c' },
        );
        return;
      }
      target.forEach((task, j) => {
        const yy = y + j * 76;
        const done = Boolean(completed[task[0]] ?? task[3]);
        box(
          x + 25,
          yy + 21,
          19,
          19,
          done ? p.a : p.surface,
          4,
          done ? p.a : p.line,
        );
        if (done) i(x + 27, yy + 23, 15, 'check', p.ink);
        label(x + 59, yy + 8, w - 313, 29, task[1], 14, p.text, 700);
        label(x + 59, yy + 38, w - 316, 25, task[2], 12, p.hint);
        r(x + w - 122, yy + 23, 96, 27, done ? p.greenBg : p.amberBg, {
          rad: 4,
        });
        t(
          x + w - 122,
          yy + 23,
          96,
          27,
          done ? '已完成' : '待处理',
          12,
          done ? p.green : p.amber,
          { align: 'c', weight: 600 },
        );
        line(x + 25, yy + 75, w - 50);
        if (hasActions)
          hit(
            x + 20,
            yy + 4,
            w - 40,
            67,
            'task:' + task[0],
            (done ? '恢复待办：' : '完成待办：') + task[1],
            { pressed: done },
          );
      });
    }
    if (tab === 'overview') {
      metrics([
        ['连接状态', a[3], '当前微信账号', 'users'],
        ['待处理事项', pending, '仅统计当前账号', 'check'],
        ['近 7 天收到的消息', received, '演示数据，不含真实消息', 'analytics'],
      ]);
      box(x0, 427, 994, 430, p.surface, 8);
      label(x0 + 25, 445, 720, 38, '待办事项', 20, p.text, 700);
      btn(x0 + 847, 444, 123, 36, '查看全部', 'tab:tasks');
      line(x0 + 25, 498, 944);
      const preview = demoTasks
        .filter((task) => !(completed[task[0]] ?? task[3]))
        .slice(0, 4);
      rows(preview, x0, 509, 994, false);
      box(1318, 427, 556, 430, p.surface, 8);
      label(1343, 445, 503, 38, '账号信息', 20, p.text, 700);
      line(1343, 498, 506);
      [
        ['连接状态', a[3]],
        ['最近登录', a[4]],
        ['备注', a[2] || '暂无备注'],
      ].forEach(([name, value], j) => {
        const y = 518 + j * 57;
        label(1343, y, 139, 41, name, 13, p.muted, 600);
        if (j === 0) badge(1481, y + 7, value);
        else label(1481, y, 362, 41, value, 14, p.text);
      });
      btn(1343, 719, 127, 39, '查看详情', 'detail:' + a[0]);
      btn(1481, 719, 135, 39, '账号设置', 'tab:settings');
    } else if (tab === 'tasks') {
      const filter = state.taskFilter || 'all';
      metrics([
        ['全部待办', demoTasks.length, '当前账号的事项总数', 'users'],
        ['待处理', pending, '尚未完成的事项', 'warning'],
        ['已完成', demoTasks.length - pending, '可重新标记为待处理', 'check'],
      ]);
      box(x0, 427, content, 472, p.surface, 8);
      label(x0 + 25, 447, 940, 38, '待办清单', 20, p.text, 700);
      [
        ['all', '全部'],
        ['open', '待处理'],
        ['done', '已完成'],
      ].forEach(([id, name], j) => {
        btn(
          1541 + j * 99,
          445,
          91,
          35,
          name,
          'taskFilter:' + id,
          filter === id ? 'soft' : 'plain',
        );
      });
      line(x0 + 25, 501, content - 50);
      rows(
        demoTasks.filter((item) => {
          const done = completed[item[0]] ?? item[3];
          return filter === 'all' || (filter === 'done' ? done : !done);
        }),
        x0,
        508,
        content,
        true,
      );
    } else if (tab === 'analytics') {
      const period = state.period === '30' ? '30' : '7';
      ['7', '30'].forEach((id, j) =>
        btn(
          1608 + j * 134,
          182,
          126,
          37,
          '近 ' + id + ' 天',
          'period:' + id,
          period === id ? 'soft' : 'plain',
        ),
      );
      metrics([
        ['接收消息', received, '所选时段 · 当前账号', 'logo'],
        ['发送消息', sent, '所选时段 · 当前账号', 'analytics'],
        ['会话次数', conversations, '各日会话次数合计', 'users'],
      ]);
      box(x0, 427, content, 487, p.surface, 8);
      label(x0 + 25, 446, 700, 38, '消息趋势', 20, p.text, 700);
      label(
        x0 + 25,
        489,
        700,
        27,
        '近 ' + period + ' 天 · 单位：条',
        13,
        p.hint,
      );
      r(1545, 459, 11, 11, p.a, { rad: 2 });
      label(1562, 450, 117, 29, '接收消息', 13, p.muted);
      r(1688, 459, 11, 11, p.focus, { rad: 2 });
      label(1705, 450, 139, 29, '发送消息', 13, p.muted);
      const cx = 389,
        cw = 1427,
        cy = 789,
        range = 205;
      const max = Math.max(
        20,
        Math.ceil(
          Math.max(...history.map((z) => Math.max(z.sent, z.received))) / 20,
        ) * 20,
      );
      for (let j = 0; j <= 4; j++) {
        const y = cy - (range * j) / 4;
        line(cx, y, cw);
        label(331, y - 11, 50, 22, String((max * j) / 4), 12, p.hint);
      }
      const group = cw / history.length;
      for (const [j, z] of history.entries()) {
        const x = cx + (j + 0.5) * group;
        const rh = (z.received / max) * range,
          sh = (z.sent / max) * range;
        if (rh) r(x - 39, cy - rh, 33, rh, p.a, { rad: 3 });
        if (sh) r(x + 6, cy - sh, 33, sh, p.focus, { rad: 3 });
        t(x - 60, cy + 14, 120, 27, z.label, 12, p.muted, { align: 'c' });
      }
      label(
        329,
        859,
        1450,
        29,
        '演示数据仅用于展示账号维度与图表交互，不代表真实微信消息。',
        13,
        p.hint,
      );
    } else {
      box(x0, 278, content, 205, p.surface, 10);
      avatar(x0 + 28, 326, a, 88);
      label(x0 + 143, 313, 960, 28, '当前账号', 13, p.a, 700);
      label(x0 + 143, 343, 960, 41, a[1], 27, p.text, 700);
      label(x0 + 143, 390, 960, 27, '账号别名：' + a[8], 14, p.muted);
      badge(x0 + 143, 430, a[3]);
      btn(
        1694,
        358,
        142,
        41,
        '重新登录',
        'relogin:' + a[0],
        'primary',
        'refresh',
      );
      box(x0, 513, 994, 344, p.surface, 8);
      label(x0 + 25, 531, 921, 39, '账号资料', 20, p.text, 700);
      line(x0 + 25, 584, 944);
      label(x0 + 25, 602, 193, 39, '最近登录', 14, p.muted, 600);
      label(x0 + 224, 602, 735, 39, a[4], 15, p.text);
      line(x0 + 25, 650, 944);
      label(x0 + 25, 665, 193, 39, '备注', 14, p.muted, 600);
      label(x0 + 224, 665, 735, 39, a[2] || '暂无备注', 15, p.text);
      btn(x0 + 25, 770, 128, 39, '查看详情', 'detail:' + a[0]);
      btn(x0 + 166, 770, 127, 39, '编辑备注', 'edit:' + a[0]);
      box(1318, 513, 556, 344, p.surface, 8);
      label(1343, 531, 502, 39, '账号操作', 20, p.text, 700);
      line(1343, 584, 506);
      label(1343, 611, 478, 35, '移除该微信账号', 16, p.text, 700);
      label(
        1343,
        665,
        503,
        30,
        '从账号列表移除当前账号，其他账号不受影响。',
        14,
        p.muted,
      );
      btn(1343, 770, 124, 39, '移除账号', 'remove:' + a[0], 'danger');
    }
    return s.q;
  }

  function tasksFor(account) {
    const descriptions = {
      a1: [
        ['reply', '跟进未回复咨询', '会话复核 · 客服'],
        ['labels', '核对咨询标签', '消息管理 · 标签'],
        ['notice', '更新常用回复', '账号运营 · 回复模板', true],
      ],
      a2: [
        ['calendar', '检查本周社群排期', '社群运营 · 排期'],
        ['feedback', '汇总社群反馈', '社群运营 · 反馈'],
        ['invite', '整理入群邀请', '社群运营 · 成员管理', true],
      ],
      a3: [
        ['connection', '检查账号连接状态', '账号维护 · 连接'],
        ['reminder', '核对活动提醒时间', '通知管理 · 活动'],
        ['audience', '确认通知名单', '通知管理 · 名单'],
        ['record', '整理上一轮通知记录', '通知管理 · 归档', true],
      ],
      a4: [
        ['queue', '核对内容发布队列', '内容管理 · 排期'],
        ['draft', '检查待发布素材', '内容管理 · 草稿'],
      ],
      a5: [
        ['handoff', '检查值班交接记录', '值班管理 · 交接'],
        ['alert', '复核值班提醒', '值班管理 · 通知', true],
      ],
      a6: [['qa', '核对本轮联调用例', '测试管理 · 验证']],
    };
    return descriptions[account[0]] || [];
  }

  function statsFor(account, days) {
    const index = design.sample.findIndex((item) => item[0] === account[0]);
    const labels =
      days === 30
        ? [
            '30–28 天前',
            '27–25 天前',
            '24–22 天前',
            '21–19 天前',
            '18–16 天前',
            '15–13 天前',
            '12–10 天前',
            '9–7 天前',
            '6–4 天前',
            '近 3 天',
          ]
        : ['6 天前', '5 天前', '4 天前', '3 天前', '2 天前', '昨天', '今天'];
    return labels.map((label, i) => {
      if (index < 0) return { label, received: 0, sent: 0, sessions: 0 };
      const start = days === 30 ? i * 3 : 23 + i;
      let received = 0,
        sent = 0,
        sessions = 0;
      for (let day = start; day < start + (days === 30 ? 3 : 1); day++) {
        const n =
          (day * day * 7 + day * (index + 5) * 13 + index * 17 + 67) % 47;
        received += n + 12 + index * 3;
        sent += Math.round(n * 0.63) + 7 + index;
        sessions += Math.round(n * 0.39) + 3;
      }
      return { label, received, sent, sessions };
    });
  }

  return Object.freeze({ workspace, tasksFor });
})();
