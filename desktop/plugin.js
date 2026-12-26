// Plain ESM: Hermes supplies the UI components, React and the active gateway connection.
import { createElement as h, useEffect, useState } from 'react'
import {
  Button, ConfirmDialog, CopyButton, Dialog, DialogContent, DialogDescription,
  DialogHeader, DialogTitle, host, usePluginI18n, useQuery, useQueryClient, useValue
} from '@hermes/plugin-sdk'

const ID = 'hermes-codex-pool'
const verificationURL = 'https://auth.openai.com/codex/device'
// Hermes resolves the active locale and falls back to this plugin's English copy.
// Keep reset times in the device time zone, not the gateway time zone.
const dateOptions = {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}
const formatTime = locale => {
  const fmt = new Intl.DateTimeFormat(locale, dateOptions)
  return seconds => fmt.format(new Date(seconds * 1000))
}

const en = {
  weekly: 'Weekly limit',
  session: 'Short-term limit',
  resetUnknown: 'Reset time unavailable',
  loadingUsage: 'Loading usage…',
  expiredAuth: 'Sign-in expired or needs refreshing.',
  usageError: 'Usage is unavailable. Your sign-in hasn’t changed.',
  next: 'Next in line',
  ready: 'Available',
  unavailable: 'Unavailable',
  primary: 'Primary',
  makePrimary: 'Make primary',
  moveUp: 'Move up',
  demote: 'Make backup',
  moveDown: 'Move down',
  remove: 'Remove',
  removeTitle: 'Remove from Hermes',
  protected: 'Keep at least one available account.',
  signIn: 'Sign in with OpenAI',
  copy: 'Copy device code',
  retryStatus: 'Can’t check sign-in status yet. Retrying…',
  waiting: 'The gateway will add the account once you approve access.',
  openLink: 'Open auth.openai.com/codex/device ↗',
  cancelSignIn: 'Cancel sign-in',
  add: 'Add account',
  removeAccount: 'Remove account',
  reorder: 'Change priority',
  addPrompt: 'Use a different OpenAI account. It will go last in the list. Signing in again with an existing account may invalidate its current login. Never share your device code.',
  stale: 'The account list changed. Close this dialog and refresh.',
  startError: 'Couldn’t start sign-in. Check whether another sign-in is in progress or device codes are available.',
  writeError: 'Couldn’t confirm the change. Refresh to check the order and account status.',
  pageTitle: 'Codex accounts',
  poolTitle: 'Codex account pool',
  refreshing: 'Refreshing…',
  refresh: 'Refresh',
  intro: 'Shared on the gateway’s default profile. Reordering won’t force existing sessions to switch accounts. Times are local to this device.',
  connectionError: 'Can’t reach the account pool. Check that this plugin is enabled on the gateway’s default profile.',
  loading: 'Loading accounts…',
  fallback: 'The primary account is unavailable. Hermes will try an available backup next.',
  noneReady: 'No accounts are available right now.',
  empty: 'No Codex accounts yet. Select “Add account” to sign in.',
  footer: 'Only limits reported by OpenAI are shown. Usage is cached for one minute. The last available account can’t be removed.',
  getCode: 'Get device code',
  cancel: 'Cancel',
  added: 'Account added. Existing priorities are unchanged.',
  expired: 'The device code expired. Start sign-in again.',
  cancelled: 'Sign-in cancelled.',
  duplicate: 'This account is already in the pool. Check that its existing login still works.',
  invalid: 'OpenAI did not return a valid, separate login.',
  failed: 'Couldn’t add the account. Refresh the list and check your sign-in.',
  cancelUnknown: 'Cancellation could not be confirmed. Don’t approve access. Refresh the list later.',
  removed: 'Account removed from the pool.',
  moved: 'Priority updated. It takes effect the next time Hermes selects an account.',
  refreshList: 'Refresh the account list.',
  working: 'Working…',
  done: 'Done',
  time: formatTime('en-GB'),
  meter: title => `${title} remaining`,
  remaining: value => `${value}% left`,
  resets: time => `Resets ${time}`,
  cooldown: time => `Limited until ${time}`,
  backup: n => `Backup ${n}`,
  removeLabel: name => `Remove ${name}`,
  deviceHint: time => `Use a different account. Keep this device code private. It expires at ${time}.`,
  removePrompt: name => `Remove the saved login for ${name} from Hermes? Active requests may be interrupted. You’ll need to sign in again to use it.`,
  movePrompt: (name, n) => `Move ${name} to position ${n}? This won’t force existing conversations to switch accounts.`,
  strategy: name => `The ${name} strategy doesn’t use a fixed order. Priority controls are unavailable.`
}

const zh = {
  weekly: '周额度',
  session: '短期额度',
  resetUnknown: '未提供重置时间',
  loadingUsage: '正在读取额度…',
  expiredAuth: '授权已失效或需要刷新',
  usageError: '暂时无法读取额度，未更改登录状态。',
  next: '下次首选',
  ready: '可用',
  unavailable: '当前不可用',
  primary: '主用',
  makePrimary: '设为主用',
  moveUp: '上移',
  demote: '降为备用',
  moveDown: '下移',
  remove: '移除',
  removeTitle: '从 Hermes 移除',
  protected: '保留最后一个可用账号',
  signIn: '在 OpenAI 完成授权',
  copy: '复制设备码',
  retryStatus: '暂时无法获取结果，正在重试。',
  waiting: '完成授权后，网关会自动添加账号。',
  openLink: '打开 auth.openai.com/codex/device ↗',
  cancelSignIn: '取消添加',
  add: '添加账号',
  removeAccount: '移除账号',
  reorder: '调整顺序',
  addPrompt: '仅添加不同的 OpenAI 账号，新增账号排在最后。重复登录可能使原登录失效。请勿向他人分享设备码。',
  stale: '列表有变化，请关闭弹窗并刷新。',
  startError: '无法开启授权。请检查是否已有登录在进行，或设备码授权是否可用。',
  writeError: '操作未确认，请刷新后核对顺序和可用状态。',
  pageTitle: 'Codex 账号管理',
  poolTitle: 'Codex 账号池',
  refreshing: '读取中…',
  refresh: '刷新',
  intro: '默认配置 · 网关共享。调序不强制切换已有会话。重置时间按设备时区显示。',
  connectionError: '无法连接账号池。请检查当前网关的 default 配置是否已启用此插件。',
  loading: '正在读取账号…',
  fallback: '主用暂不可用，下一次将优先选择可用的备用账号。',
  noneReady: '目前没有可用账号。',
  empty: '还没有 Codex 账号。点击「添加账号」开始授权。',
  footer: '仅显示 OpenAI 返回的额度窗口，查询结果缓存 1 分钟。保留最后一个可用账号。',
  getCode: '获取设备码',
  cancel: '取消',
  added: '已添加账号，原有优先级保持不变。',
  expired: '设备码已过期，请重新开始授权。',
  cancelled: '已取消添加。',
  duplicate: '这个账号已在池中，未重复添加。请检查原授权是否仍有效。',
  invalid: '未获得有效的独立授权。',
  failed: '添加未完成，请刷新账号列表并检查授权。',
  cancelUnknown: '无法确认是否取消。请勿再授权，稍后刷新列表。',
  removed: '已从账号池移除。',
  moved: '优先级已更新，下次选用账号时生效。',
  refreshList: '请刷新账号列表。',
  working: '处理中…',
  done: '完成',
  time: formatTime('zh-CN'),
  meter: title => `${title}剩余`,
  remaining: value => `剩余 ${value}%`,
  resets: time => `${time} 重置`,
  cooldown: time => `限额至 ${time}`,
  backup: n => `备 ${n}`,
  removeLabel: name => `移除 ${name}`,
  deviceHint: time => `请使用另一个账号。设备码仅供本人使用，${time} 前有效。`,
  removePrompt: name => `移除 ${name} 的本地登录。使用中的请求可能受影响，再次使用需要重新授权。`,
  movePrompt: (name, n) => `将 ${name} 移到第 ${n} 位。已在进行的对话不会被强制切换。`,
  strategy: name => `当前策略 ${name} 不按固定顺序选择，暂不支持调序。`
}

const label = row => `${row.plan} · ${row.hint} #${row.id.slice(-4)}`
const css = `
.cx-pool{--line:var(--ui-stroke-secondary,var(--border));--ink:var(--ui-text-primary,var(--foreground));--sub:var(--ui-text-secondary,var(--muted-foreground));--quiet:var(--ui-bg-quaternary,var(--muted));--tone:var(--ui-accent,var(--primary));--warn:var(--ds-warning,var(--destructive));color:var(--ink);font-size:14px;line-height:1.55;font-variant-numeric:tabular-nums;min-width:0;container-type:inline-size;padding-block:4px 20px}
.cx-pool *{box-sizing:border-box}.cx-pool .cp-flex{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cx-pool .cp-wide{justify-content:space-between}.cx-pool .cp-meta{font-size:12px;color:var(--sub);overflow-wrap:anywhere}.cx-pool .cp-note{font-size:12px;color:var(--sub);padding-block:8px 0}.cx-pool .cp-title{font-weight:600;font-size:16px;letter-spacing:-.02em}.cx-pool .cp-row{padding:16px 0;border-bottom:1px solid var(--line)}.cx-pool .cp-order{display:inline-flex;align-items:center;justify-content:center;min-width:48px;border-radius:6px;background:var(--quiet);padding:4px 8px;color:var(--sub);font-size:12px;font-weight:500}.cx-pool .cp-primary{background:color-mix(in srgb,var(--tone) 12%,transparent);color:var(--tone)}.cx-pool .cp-next{font-size:12px;font-weight:500;color:var(--tone)}.cx-pool .cp-warn{color:var(--warn)}.cx-pool .cp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,196px),1fr));gap:12px 24px;margin:16px 0 4px}.cx-pool .cp-track{display:block;overflow:hidden;height:5px;background:var(--quiet);border-radius:6px;margin:6px 0}.cx-pool .cp-fill{display:block;background:var(--tone);height:100%;border-radius:inherit}.cx-pool .cp-low{background:var(--warn)}.cx-pool .cp-tools{margin-top:8px;gap:4px}.cx-pool button{min-height:40px;max-width:100%}.cx-pool .cp-note,.cx-pool .cp-notice{overflow-wrap:anywhere}.cx-pool .cp-notice{padding:10px 12px;margin-top:12px;background:var(--quiet);border-radius:6px;font-size:13px}.cx-pool .cp-list{border-top:1px solid var(--line);list-style:none;margin:16px 0 0;padding:0}.cx-pool .cp-limits{font-size:13px}.cx-pool .cp-gap{margin-top:12px}.cx-pool .cp-tools button:last-child{margin-inline-start:auto}
@container (max-width:420px){.cx-pool .cp-grid{grid-template-columns:1fr}.cx-pool .cp-tools{gap:2px}.cx-pool .cp-tools button{min-height:40px;padding-inline:8px}.cx-pool .cp-meta{font-size:12px}}
`
const button = (text, onClick, props = {}) => h(Button, {
  type: 'button', size: 'sm', variant: 'ghost', onClick, ...props
}, text)
const post = (ctx, path, body) => ctx.rest(path, { method: 'POST', body, timeoutMs: 30000 })

function WindowBar({ win }) {
  const t = usePluginI18n(ID)
  const title = win.kind === 'weekly' ? t('weekly') : t('session')
  return h('div', { className: 'cp-limits' },
    h('div', { className: 'cp-flex cp-wide' }, title,
      h('strong', { className: win.left <= 10 ? 'cp-warn' : '' }, t('remaining', win.left))),
    h('span', { className: 'cp-track', role: 'meter', 'aria-label': t('meter', title),
      'aria-valuenow': win.left, 'aria-valuemin': 0, 'aria-valuemax': 100 },
      h('span', { className: `cp-fill${win.left <= 10 ? ' cp-low' : ''}`, style: {width: `${win.left}%`} })),
    h('div', { className: 'cp-meta' }, win.reset ? t('resets', t('time', win.reset)) : t('resetUnknown')))
}

function Quota({ ctx, row, view, scope }) {
  const t = usePluginI18n(ID)
  const q = useQuery({
    queryKey: [ID, scope, 'usage', view, row.id],
    queryFn: () => post(ctx, '/usage', {view, id: row.id}),
    refetchInterval: query => query.state.data?.status === 'busy' ? 4000 : 90000,
    staleTime: 60000, gcTime: 120000, retry: false
  })
  const windows = q.data?.windows || []
  const notice = q.isPending || q.data?.status === 'busy' ? t('loadingUsage') :
    q.data?.status === 'auth' ? t('expiredAuth') : t('usageError')
  return windows.length ? h('div', {className: 'cp-grid'}, windows.map(win =>
    h(WindowBar, {win, key: win.kind}))) : h('div', {className: 'cp-meta cp-gap'}, notice)
}

function Account({ ctx, pool, row, scope, act, pending }) {
  const t = usePluginI18n(ID)
  const first = row.position === 0, ordered = pool.strategy === 'fill_first'
  const state = row.state === 'ready' ? (row.id === pool.next ? t('next') : t('ready')) :
    row.state === 'cooldown' ? t('cooldown', t('time', row.reset)) : t('unavailable')
  const move = position => act({kind: 'move', row, position, view: pool.view})
  const remove = () => act({kind: 'remove', row, view: pool.view})
  return h('li', {className:'cp-row', 'aria-label':label(row)},
    h('div', {className:'cp-flex cp-wide'},
      h('div', {className:'cp-flex'},
        h('span', {className:`cp-order ${first && ordered ? 'cp-primary' : ''}`},
          ordered ? (first ? t('primary') : t('backup', row.position)) : `#${row.position + 1}`),
        h('strong', {className:'cp-title'}, row.plan),
        h('span', {className:'cp-meta'}, `${row.hint === row.plan ? '' : row.hint + ' · '}#${row.id.slice(-4)}`)),
      h('span', {className:row.state !== 'ready' ? 'cp-meta cp-warn' : row.id === pool.next ? 'cp-next' : 'cp-meta'}, state)),
    h(Quota, {ctx, row, view:pool.view, scope}),
    h('div', {className:'cp-flex cp-tools'},
      !first && ordered && button(t('makePrimary'), () => move(0), {variant:'secondary', disabled:pending}),
      ordered && row.position > 1 && button(t('moveUp'), () => move(row.position - 1), {disabled:pending}),
      ordered && row.position + 1 < pool.accounts.length && button(first ? t('demote') : t('moveDown'), () => move(row.position + 1), {disabled:pending}),
      button(t('remove'), remove, {disabled:pending || !row.removable, title:row.removable ? t('removeTitle') : t('protected'), 'aria-label': t('removeLabel', label(row))})))
}

// Store keys rather than translated notices so a language change also updates the last result.
const loginResults = new Set(['added', 'expired', 'cancelled', 'duplicate', 'invalid', 'failed'])
const loginNotice = state => loginResults.has(state) ? state : 'refreshList'

function SignIn({ ctx, login, finish }) {
  const t = usePluginI18n(ID)
  const [stopping, setStopping] = useState(false)
  const q = useQuery({
    queryKey:[ID, 'signin', login.expires],
    queryFn:() => post(ctx, '/login/status', {ticket:login.ticket}),
    gcTime:0, refetchInterval:3000, retry:false
  })
  const state = q.data?.state
  useEffect(() => { if (state && state !== 'pending') finish(loginNotice(state)) }, [state])
  async function cancel() {
    if (stopping) return
    setStopping(true)
    try {
      const result = await post(ctx, '/login/cancel', {ticket:login.ticket})
      finish(loginNotice(result.state))
    } catch { finish('cancelUnknown') }
  }
  return h(Dialog, {open:true, onOpenChange: open => { if (!open) void cancel() }},
    h(DialogContent, null,
      h(DialogHeader, null, h(DialogTitle, null, t('signIn')),
        h(DialogDescription, null, t('deviceHint', t('time', login.expires)))),
      h('div', {style:{display:'flex', alignItems:'center', gap:12}},
        h('code', {style:{fontSize:20, letterSpacing:'0.08em', userSelect:'all'}}, login.code),
        h(CopyButton, {text:login.code, label:t('copy')})),
      h('p', {role:'status'}, q.isError ? t('retryStatus') : t('waiting')),
      h('a', {href:verificationURL, target:'_blank', rel:'noopener noreferrer', style:{textDecoration:'underline'}}, t('openLink')),
      button(t('cancelSignIn'), cancel, {disabled:stopping, variant:'outline'})))
}

function Panel({ctx, scope}) {
  const t = usePluginI18n(ID)
  const client = useQueryClient()
  const [action, setAction] = useState(null)
  const [login, setLogin] = useState(null)
  const [notice, setNotice] = useState('')
  const key = [ID, scope, 'accounts']
  const q = useQuery({queryKey:key, queryFn:() => ctx.rest('/accounts'), refetchInterval:15000,
    refetchOnWindowFocus:true, staleTime:0, gcTime:0, retry:false})
  const refresh = () => client.invalidateQueries({queryKey:key})
  useEffect(() => host.onEvent(`plugin.${ID}.pool.changed`, () => { void refresh() }), [scope])
  const pool = q.data
  const adding = action?.kind === 'add', removing = action?.kind === 'remove'
  const verb = adding ? t('add') : removing ? t('removeAccount') : action?.position === 0 ? t('makePrimary') : t('reorder')
  const info = adding ? t('addPrompt') :
    removing ? t('removePrompt', label(action.row)) :
    action ? t('movePrompt', label(action.row), action.position + 1) : ''
  async function confirm() {
    if (action.view !== pool?.view || q.isError) throw new Error(t('stale'))
    const {view, row, position} = action
    setNotice('')
    try {
      if (adding) {
        const grant = await post(ctx, '/login/start', {view, confirm:'add'})
        setAction(null)
        setLogin(grant)
      }
      else {
        if (removing) await post(ctx, '/remove', {view, id:row.id, confirm:'remove'})
        else await post(ctx, '/move', {view, id:row.id, position})
        setNotice(removing ? 'removed' : 'moved')
      }
    } catch {
      throw new Error(adding ? t('startError') : t('writeError'))
    } finally { void refresh() }
  }
  function finish(message) { setLogin(null); setNotice(message || 'refreshList'); void refresh() }
  return h('section', {className:'cx-pool', 'aria-label':t('pageTitle')}, h('style', null, css),
    h('div', {className:'cp-flex cp-wide'},
      h('h2', {className:'cp-title'}, t('poolTitle')),
      h('div', {className:'cp-flex'},
        button(q.isFetching ? t('refreshing') : t('refresh'), () => client.invalidateQueries({queryKey:[ID,scope]}), {disabled:q.isFetching}),
        button(t('add'), () => setAction({kind:'add', view:pool.view}), {variant:'default',disabled: !pool || q.isError || !!action || !!login}))),
    h('p', {className:'cp-note'}, t('intro')),
    q.isError && h('div', {className:'cp-notice',role:'alert'}, t('connectionError')),
    q.isPending && h('p', {className:'cp-note',role:'status'}, t('loading')),
    notice && h('p', {className:'cp-notice',role:'status'}, t(notice)),
    pool && !q.isError && (pool.strategy !== 'fill_first' ? h('div', {className:'cp-notice'}, t('strategy', pool.strategy)) :
      pool.accounts.length > 0 && pool.next !== pool.accounts[0].id && h('div', {className:'cp-notice'}, pool.next ? t('fallback') : t('noneReady'))),
    pool && !q.isError && (pool.accounts.length ? h('ol', {className:'cp-list'}, pool.accounts.map(row =>
      h(Account, {key:row.id, ctx, pool, row, scope, act:setAction, pending:!!action || !!login}))) :
      h('p', {className:'cp-notice'}, t('empty'))),
    pool?.accounts.length > 0 && h('p', {className:'cp-note'}, t('footer')),
    action && h(ConfirmDialog, {open:true, title:verb, description:info, confirmLabel:adding ? t('getCode') : verb, busyLabel:t('working'), doneLabel:t('done'), cancelLabel:t('cancel'),
      destructive:removing, onClose:() => setAction(null), onConfirm:confirm}),
    login && h(SignIn, {ctx, login, finish}))
}

function Screen({ctx}) {
  const connection = useValue(host.state.connectionId)
  const profile = useValue(host.state.profile)
  const scope = JSON.stringify([connection, profile])
  return h(Panel, {ctx, scope, key:scope})
}

export default {
  id: ID,
  name: 'Hermes Codex Pool',
  version: '0.2.0',
  register(ctx) {
    ctx.i18n.register({en, zh, 'zh-hant': zh})
    // The SDK takes a static breadcrumb label. Keep the route and renderer stable.
    const render = () => h(Screen, {ctx})
    const registerPage = () => ctx.registerSettingsPage({
      id: 'accounts', title: ctx.i18n.t('pageTitle'), icon: 'account', render
    })
    let dispose = registerPage()
    ctx.i18n.onLocaleChange(() => {
      dispose()
      dispose = registerPage()
    })
  }
}
