# 微信机器人管理台 · 设计交付

## 打开交付物

- **Brilliant 源稿**：在本机 Brilliant 打开 `wechat_bot` 项目，选择 `main` 画布（项目目录 `C:\Users\hi\Brilliant\wechat_bot`）。26 张画板，规格均为 1920 × 1080，包含浅色和深色主界面、流程与异常状态，以及账号后台各侧栏模块。
- **可点击原型**：用桌面浏览器打开 [index.html](./index.html)，无需启动服务或安装依赖。演示账号 `admin`，密码 `demo123`。示例扫码、管理员登录、备注和移除均为本地模拟；只有外观偏好保留到下次打开，账号样例仅在当前页面内存中。
- **静态预览**：[账号列表](./previews/accounts-light.png) · [浅色工作台](./previews/manage-light.png) · [深色工作台](./previews/manage-dark.png) · [待办事项](./previews/tasks-light.png) · [数据分析](./previews/analytics-dark.png) · [账号设置](./previews/settings-light.png)

## 原型验收

1. 在登录页选择黑暗模式与青绿，登录后应先进入独立的账号列表，外观偏好保持不变。首行并排五个头像，第六个头像应出现在第二行。
2. 连续两次选择「添加账号 → 模拟已扫码 → 模拟确认成功 → 完成」，确认两个头像同时出现在列表顶部。试用「过期」和「失败」查看对应的刷新或重试入口。
3. 点击「北辰 · 通知」的「管理此账号」进入该账号工作台。左侧栏始终展示当前账号，可以切换工作台、待办事项、数据分析和账号设置。
4. 勾选一条待办，查看完成状态和侧栏数量。数据分析可在近 7 天与近 30 天间切换。返回账号列表，选择另一账号，确认待办和统计独立；切回北辰确认原待办状态未丢失。
5. 在账号设置中验证重新登录、编辑备注和移除确认。切换至靛紫或深色，确认不会退出当前模块。

## 开发交接

| 画板           | Element Plus 组件                                                                |
| -------------- | -------------------------------------------------------------------------------- |
| 管理员登录     | `ElForm`、`ElInput`、`ElButton`                                                  |
| 账号选择页     | `ElCard`、`ElAvatar`、`ElTag`、`ElPagination`；五列网格，添加账号从此页进入      |
| 账号后台       | `ElContainer`、`ElAside`、`ElMenu`、`ElCard`、`ElTag`；侧栏与操作绑定所选账号 ID |
| 待办事项       | `ElCheckbox`、`ElTag`；支持完成/撤销和筛选                                       |
| 数据分析       | `ElCard`、`ElSegmented` 与消息趋势图；近 7 天/近 30 天为账号独立的演示数据       |
| 添加与重新登录 | `ElDialog`、`ElSteps`、`ElAlert`                                                 |
| 账号详情与移除 | `ElDrawer`、`ElAvatar`、`ElDescriptions`、`ElMessageBox`                         |
| 外观设置       | `ElPopover`、`ElRadioGroup`，主题色与显示模式独立存储                            |

默认蓝沿用 `#409EFF`。主题变量画板标注页面、表面、边框和文字在浅深模式下的值；`--wx-accent-text` 是用于链接与选中项文字的项目变量，不是 Element Plus 内建变量。原型用独立的 HTML、CSS 和 JavaScript 演示，不是生产环境的 Element Plus 实现。

实际前端的管理员认证和微信扫码接口见[仓库 README](../../README.md)；本目录的离线原型仍为模拟，不读写 `.wx-data`，不向微信或后端发送请求。
