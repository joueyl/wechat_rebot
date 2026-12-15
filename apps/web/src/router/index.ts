import { createRouter, createWebHistory } from 'vue-router';
import { verifyAdminSession } from './admin-session';

const router = createRouter({
  history: createWebHistory(document.body.dataset.routerBase || '/'),
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    if (to.path !== from.path) return { top: 0 };
  },
  routes: [
    { path: '/', redirect: { name: 'accounts' } },
    {
      path: '/login',
      name: 'login',
      component: () => import('../features/admin-login/AdminLogin.vue'),
    },
    {
      path: '/accounts',
      component: () => import('../features/wx-accounts/WxAccountsLayout.vue'),
      meta: { requiresAdmin: true },
      children: [
        {
          path: '',
          name: 'accounts',
          component: () => import('../features/wx-accounts/WxAccountList.vue'),
        },
        {
          path: ':accountId',
          component: () =>
            import('../features/wx-accounts/WxWorkspaceRoute.vue'),
          children: [
            {
              path: '',
              name: 'account-overview',
              component: () =>
                import('../features/wx-accounts/pages/WorkspaceOverview.vue'),
            },
            {
              path: 'tasks',
              name: 'account-tasks',
              component: () =>
                import('../features/wx-accounts/pages/WorkspaceTasks.vue'),
            },
            {
              path: 'analytics',
              name: 'account-analytics',
              component: () =>
                import('../features/wx-accounts/pages/WorkspaceAnalytics.vue'),
            },
            {
              path: 'settings',
              name: 'account-settings',
              component: () =>
                import('../features/wx-accounts/pages/WorkspaceSettings.vue'),
            },
            {
              path: 'contacts',
              name: 'account-contacts',
              component: () =>
                import('../features/bot/BotConversationList.vue'),
              props: { kind: 'direct' },
            },
            {
              path: 'groups',
              name: 'account-groups',
              component: () =>
                import('../features/bot/BotConversationList.vue'),
              props: { kind: 'group' },
            },
            {
              path: 'personas',
              name: 'account-personas',
              alias: 'bot/personas',
              component: () => import('../features/bot/BotConsole.vue'),
              props: { section: 'personas' },
            },
            {
              path: 'knowledge',
              name: 'account-knowledge',
              alias: 'bot/knowledge',
              component: () => import('../features/bot/BotConsole.vue'),
              props: { section: 'knowledge' },
            },
            {
              path: 'providers',
              name: 'account-providers',
              component: () => import('../features/bot/BotProviders.vue'),
            },
            {
              path: 'rag',
              name: 'account-rag',
              component: () => import('../features/bot/BotRag.vue'),
            },
            {
              path: 'embeddings',
              name: 'account-embeddings',
              component: () => import('../features/bot/BotEmbeddings.vue'),
            },
            {
              path: 'bot/:section(rules|commands|preview|logs|models)',
              name: 'account-bot',
              component: () => import('../features/bot/BotConsole.vue'),
              props: true,
            },
          ],
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: { name: 'accounts' } },
  ],
});

export function adminDestination(value: unknown) {
  if (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//')
  ) {
    const target = router.resolve(value);
    if (target.meta.requiresAdmin) return target.fullPath;
  }
  return { name: 'accounts' };
}

router.beforeEach(async (to) => {
  const admin = await verifyAdminSession();
  if (to.meta.requiresAdmin && !admin) {
    return { name: 'login', query: { redirect: to.fullPath }, replace: true };
  }
  if (to.name === 'login' && admin) return adminDestination(to.query.redirect);
});

export default router;
