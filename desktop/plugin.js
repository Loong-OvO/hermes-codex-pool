// Plain ESM: Hermes supplies the UI components, React and the active gateway connection.
import { createElement as h, useEffect, useState } from 'react'
import {
  Button, ConfirmDialog, CopyButton, Dialog, DialogContent, DialogDescription,
  DialogHeader, DialogTitle, host, useQuery, useQueryClient, useValue
} from '@hermes/plugin-sdk'

const ID = 'hermes-codex-pool'
const verificationURL = 'https://auth.openai.com/codex/device'
const time = seconds => seconds ? new Date(seconds * 1000).toLocaleString('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
}) : '未知'
const label = row => `${row.plan} · ${row.hint} #${row.id.slice(-4)}`
const css = `
.cx-pool{--line:var(--ui-stroke-secondary,var(--border));--ink:var(--ui-text-primary,var(--foreground));--sub:var(--ui-text-secondary,var(--muted-foreground));--quiet:var(--ui-bg-quaternary,var(--muted));--tone:var(--ui-accent,var(--primary));--warn:var(--ds-warning,var(--destructive));color:var(--ink);font-size:14px;line-height:1.55;font-variant-numeric:tabular-nums;min-width:0;container-type:inline-size;padding-block:4px 20px}
.cx-pool *{box-sizing:border-box}.cx-pool .cp-flex{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cx-pool .cp-wide{justify-content:space-between}.cx-pool .cp-meta{font-size:12px;color:var(--sub);overflow-wrap:anywhere}.cx-pool .cp-note{font-size:12px;color:var(--sub);padding-block:8px 0}.cx-pool .cp-title{font-weight:600;font-size:16px;letter-spacing:-.02em}.cx-pool .cp-row{padding:16px 0;border-bottom:1px solid var(--line)}.cx-pool .cp-order{display:inline-flex;align-items:center;justify-content:center;min-width:48px;border-radius:6px;background:var(--quiet);padding:4px 8px;color:var(--sub);font-size:12px;font-weight:500}.cx-pool .cp-primary{background:color-mix(in srgb,var(--tone) 12%,transparent);color:var(--tone)}.cx-pool .cp-next{font-size:12px;font-weight:500;color:var(--tone)}.cx-pool .cp-warn{color:var(--warn)}.cx-pool .cp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,196px),1fr));gap:12px 24px;margin:16px 0 4px}.cx-pool .cp-track{display:block;overflow:hidden;height:5px;background:var(--quiet);border-radius:6px;margin:6px 0}.cx-pool .cp-fill{display:block;background:var(--tone);height:100%;border-radius:inherit}.cx-pool .cp-low{background:var(--warn)}.cx-pool .cp-tools{margin-top:8px;gap:4px}.cx-pool button{min-height:36px}.cx-pool .cp-notice{padding:10px 12px;margin-top:12px;background:var(--quiet);border-radius:6px;font-size:13px}.cx-pool .cp-list{border-top:1px solid var(--line);list-style:none;margin:16px 0 0;padding:0}.cx-pool .cp-limits{font-size:13px}.cx-pool .cp-gap{margin-top:12px}.cx-pool .cp-tools button:last-child{margin-inline-start:auto}
@container (max-width:420px){.cx-pool .cp-grid{grid-template-columns:1fr}.cx-pool .cp-tools{gap:2px}.cx-pool .cp-tools button{min-height:40px;padding-inline:8px}.cx-pool .cp-meta{font-size:12px}}
`
const button = (text, onClick, props = {}) => h(Button, {
  type: 'button', size: 'sm', variant: 'ghost', onClick, ...props
}, text)
const post = (ctx, path, body) => ctx.rest(path, { method: 'POST', body, timeoutMs: 30000 })

function WindowBar({ win }) {
  const title = win.kind === 'weekly' ? '周额度' : '短期额度'
  return h('div', { className: 'cp-limits' },
    h('div', { className: 'cp-flex cp-wide' }, title,
      h('strong', { className: win.left <= 10 ? 'cp-warn' : '' }, `剩余 ${win.left}%`)),
    h('span', { className: 'cp-track', role: 'meter', 'aria-label': `${title}剩余`,
      'aria-valuenow': win.left, 'aria-valuemin': 0, 'aria-valuemax': 100 },
      h('span', { className: `cp-fill${win.left <= 10 ? ' cp-low' : ''}`, style: {width: `${win.left}%`} })),
    h('div', { className: 'cp-meta' }, win.reset ? `${time(win.reset)} 重置` : '未提供重置时间'))
}

function Quota({ ctx, row, view, scope }) {
  const q = useQuery({
    queryKey: [ID, scope, 'usage', view, row.id],
    queryFn: () => post(ctx, '/usage', {view, id: row.id}),
    refetchInterval: query => query.state.data?.status === 'busy' ? 4000 : 90000,
    staleTime: 60000, gcTime: 120000, retry: false
  })
  const windows = q.data?.windows || []
  const notice = q.isPending || q.data?.status === 'busy' ? '正在读取额度…' :
    q.data?.status === 'auth' ? '授权已失效或需要刷新' : '暂时无法读取额度，未更改登录状态。'
  return windows.length ? h('div', {className: 'cp-grid'}, windows.map(win =>
    h(WindowBar, {win, key: win.kind}))) : h('div', {className: 'cp-meta cp-gap'}, notice)
}

function Account({ ctx, pool, row, scope, act, pending }) {
  const first = row.position === 0, ordered = pool.strategy === 'fill_first'
  const state = row.state === 'ready' ? (row.id === pool.next ? '下次首选' : '可用') :
    row.state === 'cooldown' ? `限额至 ${time(row.reset)}` : '当前不可用'
  const move = position => act({kind: 'move', row, position, view: pool.view})
  const remove = () => act({kind: 'remove', row, view: pool.view})
  return h('li', {className:'cp-row', 'aria-label':label(row)},
    h('div', {className:'cp-flex cp-wide'},
      h('div', {className:'cp-flex'},
        h('span', {className:`cp-order ${first && ordered ? 'cp-primary' : ''}`},
          ordered ? (first ? '主用' : `备 ${row.position}`) : `#${row.position + 1}`),
        h('strong', {className:'cp-title'}, row.plan),
        h('span', {className:'cp-meta'}, `${row.hint === row.plan ? '' : row.hint + ' · '}#${row.id.slice(-4)}`)),
      h('span', {className:row.state !== 'ready' ? 'cp-meta cp-warn' : row.id === pool.next ? 'cp-next' : 'cp-meta'}, state)),
    h(Quota, {ctx, row, view:pool.view, scope}),
    h('div', {className:'cp-flex cp-tools'},
      !first && ordered && button('设为主用', () => move(0), {variant:'secondary', disabled:pending}),
      ordered && row.position > 1 && button('上移', () => move(row.position - 1), {disabled:pending}),
      ordered && row.position + 1 < pool.accounts.length && button(first ? '降为备用' : '下移', () => move(row.position + 1), {disabled:pending}),
      button('移除', remove, {disabled:pending || !row.removable, title:row.removable ? '从 Hermes 移除' : '保留最后一个可用账号', 'aria-label': `移除 ${label(row)}`})))
}

const endings = {
  added:'已添加账号，原有优先级保持不变。', expired:'授权已过期，请重新开始。',
  cancelled:'已取消添加。', duplicate:'这个账号已在池中，未重复添加。请检查原授权是否仍有效。',
  invalid:'未获得有效的独立授权。', failed:'添加未完成，请刷新账号列表并检查授权。'
}

function SignIn({ ctx, login, finish }) {
  const [stopping, setStopping] = useState(false)
  const q = useQuery({
    queryKey:[ID, 'signin', login.expires],
    queryFn:() => post(ctx, '/login/status', {ticket:login.ticket}),
    gcTime:0, refetchInterval:3000, retry:false
  })
  const state = q.data?.state
  useEffect(() => { if (state && state !== 'pending') finish(endings[state]) }, [state])
  async function cancel() {
    if (stopping) return
    setStopping(true)
    try {
      const result = await post(ctx, '/login/cancel', {ticket:login.ticket})
      finish(endings[result.state])
    } catch { finish('无法确认是否取消。请勿再授权，稍后刷新列表。') }
  }
  return h(Dialog, {open:true, onOpenChange: open => { if (!open) void cancel() }},
    h(DialogContent, null,
      h(DialogHeader, null, h(DialogTitle, null, '在 OpenAI 完成授权'),
        h(DialogDescription, null, `请使用另一个账号。设备码仅供本人使用，${time(login.expires)} 前有效。`)),
      h('div', {style:{display:'flex', alignItems:'center', gap:12}},
        h('code', {style:{fontSize:20, letterSpacing:'0.08em', userSelect:'all'}}, login.code),
        h(CopyButton, {text:login.code, label:'复制设备码'})),
      h('p', {role:'status'}, q.isError ? '暂时无法获取结果，正在重试。' : '完成授权后，网关会自动添加账号。'),
      h('a', {href:verificationURL, target:'_blank', rel:'noopener noreferrer', style:{textDecoration:'underline'}}, '打开 auth.openai.com/codex/device ↗'),
      button('取消添加', cancel, {disabled:stopping, variant:'outline'})))
}

function Panel({ctx, scope}) {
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
  const verb = adding ? '添加账号' : removing ? '移除账号' : action?.position === 0 ? '设为主用' : '调整顺序'
  const info = adding ? '仅添加不同的 OpenAI 账号，新增账号排在最后。重复登录可能使原登录失效。请勿向他人分享设备码。' :
    removing ? `移除 ${label(action.row)} 的本地登录。使用中的请求可能受影响，再次使用需要重新授权。` :
    action ? `将 ${label(action.row)} 移到第 ${action.position + 1} 位。已在进行的对话不会被强制切换。` : ''
  async function confirm() {
    if (action.view !== pool?.view || q.isError) throw new Error('列表有变化，请关闭弹窗并刷新。')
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
        setNotice(removing ? '已从账号池移除。' : '优先级已更新，下次选用账号时生效。')
      }
    } catch {
      throw new Error(adding ? '无法开启授权。请检查是否已有登录在进行，或设备码授权是否可用。' : '操作未确认，请刷新后核对顺序和可用状态。')
    } finally { void refresh() }
  }
  function finish(message) { setLogin(null); setNotice(message || '请刷新账号列表。'); void refresh() }
  return h('section', {className:'cx-pool', 'aria-label':'Codex 账号管理'}, h('style', null, css),
    h('div', {className:'cp-flex cp-wide'},
      h('h2', {className:'cp-title'}, 'Codex 账号池'),
      h('div', {className:'cp-flex'},
        button(q.isFetching ? '读取中…' : '刷新', () => client.invalidateQueries({queryKey:[ID,scope]}), {disabled:q.isFetching}),
        button('添加账号', () => setAction({kind:'add', view:pool.view}), {variant:'default',disabled: !pool || q.isError || !!action || !!login}))),
    h('p', {className:'cp-note'}, '默认配置 · 网关共享。调序不强制切换已有会话。重置时间按设备时区显示。'),
    q.isError && h('div', {className:'cp-notice',role:'alert'}, '无法连接账号池。请检查当前网关的 default 配置是否已启用此插件。'),
    q.isPending && h('p', {className:'cp-note',role:'status'}, '正在读取账号…'),
    notice && h('p', {className:'cp-notice',role:'status'}, notice),
    pool && !q.isError && (pool.strategy !== 'fill_first' ? h('div', {className:'cp-notice'}, `当前策略 ${pool.strategy} 不按固定顺序选择，暂不支持调序。`) :
      pool.accounts.length > 0 && pool.next !== pool.accounts[0].id && h('div', {className:'cp-notice'}, pool.next ? '主用暂不可用，下一次将优先选择可用的备用账号。' : '目前没有可用账号。')),
    pool && !q.isError && (pool.accounts.length ? h('ol', {className:'cp-list'}, pool.accounts.map(row =>
      h(Account, {key:row.id, ctx, pool, row, scope, act:setAction, pending:!!action || !!login}))) :
      h('p', {className:'cp-notice'}, '还没有 Codex 账号。点击「添加账号」开始授权。')),
    pool?.accounts.length > 0 && h('p', {className:'cp-note'}, '仅显示 OpenAI 返回的额度窗口，查询结果缓存 1 分钟。保留最后一个可用账号。'),
    action && h(ConfirmDialog, {open:true, title:verb, description:info, confirmLabel:adding ? '获取设备码' : verb, cancelLabel:'取消',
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
  name: 'Codex 账号管理',
  version: '0.1.0',
  register(ctx) {
    ctx.registerSettingsPage({id:'accounts', title:'Codex 账号管理', icon:'account', render:() => h(Screen, {ctx})})
  }
}
