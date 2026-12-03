/**
 * dsh-model-two-level — the composer model seat, reorganised into two levels.
 *
 * The shipped seat (`@deepseek-ai/dsh-client-ui-model-selection`) renders one
 * long list holding every provider's models at once. This bundle shadows that
 * `conversation.input.model` cell (a lower `priority` wins a `single` cell) and
 * renders the same session directory as: pick a provider first, then that
 * provider's models. The directory service (`ctx.modelDirectories`) is the one
 * the `/model` popup also uses, so a switch made here is what every entry shows
 * next, and the `/model` command remains untouched as a fallback.
 *
 * Known trade-off: entries contributed into `conversation.input.model.label`
 * and `conversation.input.model.options` render inside the shipped seat, so
 * shadowing this cell does not render them. The `/model` popup keeps working.
 */

window.__ModuleLoader__.load({
  id: 'dsh-model-two-level',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useState, useRef, useEffect, useLayoutEffect } = React

    const ACCOUNT_PROVIDER = 'deepseek-account'
    /**
     * Channel-level capability notes. The豆包 plugin's own backends are text-only,
     * so a host-side bridge transcribes images into text before they reach Doubao;
     * the label says so instead of pretending Doubao sees pixels.
     */
    const PROVIDER_NOTES = { doubao: '看图：自动转文字' }
    /** Module version, echoed by the host half's status route. */
    const VERSION = '0.2.3'
    /** Lower than any shipped registration, so this entry wins the `single` cell. */
    const PRIORITY = -100

/**
 * 模型席位后面的额度读数：按当前 provider 去各插件的现有路由取实时额度。
 * 取不到就整块不显示（绝不占位、不报错）。
 */
const QUOTA_CSS = [
  '.mtl-quota {',
  '  flex-shrink: 0;',
  '  font-size: 11px;',
  '  line-height: 16px;',
  '  padding: 0 6px;',
  '  border-radius: 999px;',
  '  background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.14));',
  '  color: var(--dsw-alias-label-secondary, inherit);',
  '  white-space: nowrap;',
  '}',
  '.mtl-dot {',
  '  flex-shrink: 0;',
  '  width: 7px;',
  '  height: 7px;',
  '  border-radius: 4px;',
  '  margin-right: 7px;',
  '  display: inline-block;',
  '}',
].join('\n')

/**
 * opencode 免费模型的实时状态（红绿灯数据源）。
 * 与设置页读同一个宿主路由，所以两边永远一致。
 * 20 秒缓存 + 打开面板时刷新，避免每渲染一行就打一次接口。
 */
const OPENCODE_STATUS_URL = '/plugins/dsh-connect-opencode/status'
let opencodeStatusCache = { at: 0, value: null }
async function opencodeStatus() {
  const now = Date.now()
  if (opencodeStatusCache.value !== null && now - opencodeStatusCache.at < 20000) return opencodeStatusCache.value
  try {
    const r = await fetch(OPENCODE_STATUS_URL, { headers: { Accept: 'application/json' } })
    const j = await r.json()
    const health = (j && j.bridge && j.bridge.health) || {}
    const value = { quota: health.quota || null, models: health.modelStatus || {} }
    opencodeStatusCache = { at: now, value }
    return value
  } catch {
    return opencodeStatusCache.value
  }
}

/** 一个模型该亮什么灯：绿=最近一次可用，红=最近一次失败或额度用完，灰=还没测过 */
function opencodeLight(status, modelId) {
  if (!status) return null
  const record = (status.models || {})[modelId]
  if (record) {
    if (record.ok === true) return { color: '#2bb673', title: '最近一次可用' }
    const quota = record.error === 'provider.free-limit'
    return { color: '#e05252', title: quota ? '额度用完' : '最近一次失败：' + (record.error || '未知') }
  }
  if (status.quota && status.quota.limited === true) return { color: '#e05252', title: '免费额度已用完' }
  return { color: 'rgba(128,128,128,.45)', title: '还没测过，可在设置页「全部测试」' }
}

/** DeepSeek 官方 API 余额（插件宿主代理 /balance，key 不出机器）。 */
async function deepseekBalance() {
  const r = await fetch('/dsh-model-two-level/balance')
  const j = await r.json()
  if (!j || j.ok !== true || !j.balance) return null
  const total = Number(j.balance.total)
  if (!Number.isFinite(total)) return null
  const unit = j.balance.currency === 'CNY' ? '\u00a5' : (j.balance.currency || '')
  return {
    text: '\u4f59\u989d ' + unit + total.toFixed(2),
    title: 'DeepSeek API \u4f59\u989d ' + unit + total.toFixed(2)
      + (j.balance.granted && Number(j.balance.granted) > 0 ? ' \u00b7 \u8d60\u91d1 ' + j.balance.granted : ''),
  }
}

const QUOTA_SOURCES = {
  'deepseek-account': deepseekBalance,
  deepseek: deepseekBalance,
  workbuddy: async () => {
    const r = await fetch('/plugins/dsh-connect-workbuddy/account-credits')
    const j = await r.json()
    const list = Array.isArray(j.accounts) ? j.accounts : []
    const acc = list.find(a => a.selected) || list[0]
    if (!acc) return null
    const credits = Number(acc.credits)
    if (!Number.isFinite(credits)) return null
    return {
      text: '积分 ' + (credits >= 100 ? credits.toFixed(0) : credits.toFixed(1)),
      title: (acc.accountName ? acc.accountName + ' · ' : '') + '剩余积分 ' + credits,
    }
  },
  tabbit: async () => {
    const r = await fetch('/plugins/dsh-connect-tabbit/status')
    const j = await r.json()
    const usage = j && j.account ? j.account.usagePercentage : null
    if (usage === null || usage === undefined) return null
    const used = Number.parseFloat(String(usage))
    const left = Number.isFinite(used) ? Math.max(0, Math.round(100 - used)) : null
    const hours = j.account.resetHours === null || j.account.resetHours === undefined
      ? null
      : Math.round(Number(j.account.resetHours))
    return {
      text: left === null ? '额度 ' + usage : '余 ' + left + '%',
      title: '本周已用 ' + usage + (hours === null ? '' : ' · ' + hours + ' 小时后重置'),
    }
  },
  doubao: async () => {
    const r = await fetch('/plugins/dsh-connect-doubaowork/status')
    const j = await r.json()
    const accounts = Array.isArray(j.accounts) ? j.accounts : []
    if (accounts.length === 0) return null
    return { text: '已登录 ' + accounts.length, title: '豆包账号 ' + accounts.length + ' 个' }
  },
}

function quotaSourceOf(provider) {
  if (provider === 'tabbit-task') return QUOTA_SOURCES.tabbit
  return QUOTA_SOURCES[provider]
}
    /** Stable no-op subscription and snapshot for a seat whose directory is unavailable. */
    const NOOP_SUBSCRIBE = () => () => {}
    const GET_UNDEFINED = () => undefined
    const EMPTY_STATE = { current: null, routable: null, groups: [], failures: [], status: 'ready', pending: null, error: null }

    const CSS = `
.mtl-root { position: relative; min-width: 0; }
.mtl-trigger {
  display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 360px;
  height: 28px; padding: 0 4px 0 8px; border: none; border-radius: 6px; outline: none;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 13px; line-height: 20px; font-weight: 400; cursor: pointer;
}
@media (hover: hover) { .mtl-trigger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); } }
.mtl-trigger:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.mtl-trigger:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.mtl-trigger-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mtl-trigger-effort { flex-shrink: 1000; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-caption); }
.mtl-chevron { flex: 0 0 auto; color: var(--dsw-alias-label-caption); }
.mtl-menu {
  box-sizing: border-box; position: fixed; z-index: 1200;
  display: flex; flex-direction: column; width: fit-content; height: fit-content;
  min-width: min(240px, calc(100vw - 24px)); max-width: min(420px, calc(100vw - 24px));
  max-height: min(360px, calc(100dvh - 96px)); overflow: hidden; padding: 4px;
  border: 0; border-radius: 10px;
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-module-platform));
  box-shadow: var(--dsw-elevation-prominent); color: var(--dsw-alias-label-primary);
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
}
.mtl-scroll:not([hidden]) { min-height: 0; overflow-x: hidden; overflow-y: auto; }
.mtl-head { display: flex; align-items: center; gap: 4px; padding: 2px 2px 4px; }
.mtl-back {
  display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
  padding: 0; border: none; border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer;
}
@media (hover: hover) { .mtl-back:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.mtl-head-title {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px;
}
.mtl-row {
  box-sizing: border-box; display: flex; align-items: center; gap: 6px;
  width: auto; min-width: 100%; min-height: 34px; padding: 5px 7px;
  border: none; border-radius: 8px; outline: none; background: transparent;
  color: inherit; text-align: left; cursor: pointer;
}
.mtl-row:focus-visible, .mtl-row[data-active] { background: var(--dsw-alias-interactive-bg-hover); }
@media (hover: hover) { .mtl-row:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); } }
.mtl-row:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.mtl-copy { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.mtl-name { overflow: hidden; font-size: 13px; line-height: 18px; font-weight: 400; text-overflow: ellipsis; white-space: nowrap; }
.mtl-sub { overflow: hidden; color: var(--dsw-alias-label-caption); font-size: 11px; line-height: 15px; text-overflow: ellipsis; white-space: nowrap; }
.mtl-count { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.mtl-check { display: grid; place-items: center; flex: 0 0 14px; color: var(--dsw-alias-label-primary); }
.mtl-caret { flex: 0 0 auto; color: var(--dsw-alias-menu-icon); }
.mtl-sep { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }
.mtl-status { padding: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.mtl-row-static { cursor: default; }
@media (hover: hover) { .mtl-row-static:hover { background: transparent; } }
.mtl-switch {
  position: relative; flex: 0 0 auto; width: 34px; height: 20px; padding: 0;
  border: none; border-radius: 10px; background: var(--dsw-alias-border-l1);
  cursor: pointer; transition: background 120ms ease;
}
.mtl-switch-on { background: var(--dsw-alias-state-business-primary); }
.mtl-switch:disabled { opacity: 0.5; cursor: default; }
.mtl-switch-knob {
  position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
  background: #fff; transition: transform 120ms ease;
}
.mtl-switch-on .mtl-switch-knob { transform: translateX(14px); }
.mtl-error {
  margin-bottom: 3px; padding: 6px 7px; border-radius: 8px;
  background: var(--dsw-alias-interactive-bg-hover-danger);
  color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 16px;
}
`

    function Chevron(props) {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, className: props.className },
        h('path', { d: 'M6 3l5 5-5 5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function ArrowLeft(props) {
      return h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, className: props.className },
        h('path', { d: 'M10 3L5 8l5 5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function Check() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 8.5l3.2 3.2L13 5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function providerLabel(group) {
      return group.id === ACCOUNT_PROVIDER ? 'DeepSeek 账号' : group.name
    }

    function effortLabelOf(model, selection) {
      if (model === undefined || model === null) return undefined
      const reasoning = model.reasoning
      const effort = selection && selection.reasoningEffort !== undefined
        ? selection.reasoningEffort
        : reasoning && reasoning.defaultEffort
      if (effort === undefined) return undefined
      if (reasoning === undefined) return effort
      const found = (reasoning.efforts || []).find(level => level.id === effort)
      return found ? found.name : effort
    }

    function ModelSeat(props) {
      // Tolerate a seat whose injected directory is missing: hooks still run in a
      // fixed order, and the unavailable branch below renders nothing.
      const subscribe = typeof props.subscribe === 'function' ? props.subscribe : NOOP_SUBSCRIBE
      const getSnapshot = typeof props.getSnapshot === 'function' ? props.getSnapshot : () => EMPTY_STATE
      const state = React.useSyncExternalStore(subscribe, getSnapshot)
      const locked = props.locked === true

      // Agent Teams switch: read the Session's own projection face, toggled through
      // the same remote method the shipped options row calls.
      const teamPair = React.useMemo(() => {
        const face = props.teamFace
        if (face === undefined || face === null) return undefined
        if (typeof face.subscribe !== 'function' || typeof face.getSnapshot !== 'function') return undefined
        return { subscribe: listener => face.subscribe(listener), getSnapshot: () => face.getSnapshot() }
      }, [props.teamFace])
      const teamMode = React.useSyncExternalStore(
        teamPair === undefined ? NOOP_SUBSCRIBE : teamPair.subscribe,
        teamPair === undefined ? GET_UNDEFINED : teamPair.getSnapshot,
      )
      const [teamPending, setTeamPending] = useState(false)
      const [teamError, setTeamError] = useState(null)
      const toggleTeamMode = () => {
        const enabled = teamMode !== undefined && teamMode !== null && teamMode.enabled === true
        setTeamPending(true)
        setTeamError(null)
        Promise.resolve(props.setTeamMode(!enabled)).then(failure => {
          if (failure !== null && failure !== undefined) setTeamError(String(failure))
        }).catch(error => { setTeamError(String(error?.message ?? error)) })
          .finally(() => { setTeamPending(false) })
      }

      const [open, setOpen] = useState(false)
      const [pane, setPane] = useState('provider')
      const [pickedProvider, setPickedProvider] = useState(null)
      const [anchor, setAnchor] = useState(null)
      const [quota, setQuota] = useState(null)
      const quotaProvider = state.current ? state.current.provider : undefined
      React.useEffect(() => {
        let alive = true
        const source = quotaProvider ? quotaSourceOf(quotaProvider) : undefined
        if (!source) {
          setQuota(null)
          return () => { alive = false }
        }
        const load = () => {
          source().then(value => { if (alive) setQuota(value || null) }).catch(() => { if (alive) setQuota(null) })
        }
        load()
        const timer = setInterval(load, 5 * 60 * 1000)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [quotaProvider])

      // opencode 免费模型的实时状态：打开面板时拉一次，之后 30 秒刷新
      const [ocStatus, setOcStatus] = useState(null)
      useEffect(() => {
        let alive = true
        const load = () => {
          opencodeStatus().then(value => { if (alive) setOcStatus(value) }).catch(() => {})
        }
        load()
        const timer = setInterval(load, 30000)
        return () => {
          alive = false
          clearInterval(timer)
        }
      }, [open])

      const rootRef = useRef(null)
      const triggerRef = useRef(null)
      const menuRef = useRef(null)

      const groups = state.groups || []
      const current = state.current
      const pending = state.pending
      const busy = pending !== null && pending !== undefined

      const currentGroup = current ? groups.find(group => group.id === current.provider) : undefined
      const currentModel = currentGroup ? (currentGroup.models || []).find(model => model.id === current.model) : undefined
      const efforts = currentModel && currentModel.reasoning ? (currentModel.reasoning.efforts || []) : []
      const shownEffort = effortLabelOf(currentModel, current)
      const currentEffortId = current
        ? (current.reasoningEffort !== undefined
          ? current.reasoningEffort
          : (currentModel && currentModel.reasoning ? currentModel.reasoning.defaultEffort : undefined))
        : undefined

      const position = () => {
        const trigger = triggerRef.current
        if (trigger === null) return
        const rect = trigger.getBoundingClientRect()
        setAnchor({
          right: Math.max(12, window.innerWidth - rect.right),
          bottom: Math.max(12, window.innerHeight - rect.top + 8),
        })
      }

      const close = () => {
        setOpen(false)
        setPane('provider')
        setPickedProvider(null)
      }

      const openMenu = () => {
        if (locked) return
        position()
        setPane('provider')
        setPickedProvider(null)
        setOpen(true)
        props.load()
      }

      useLayoutEffect(() => {
        if (open) position()
      }, [open])

      useEffect(() => {
        if (!open) return undefined
        const onOutside = event => {
          const target = event.target
          if (rootRef.current !== null && rootRef.current.contains(target)) return
          if (menuRef.current !== null && menuRef.current.contains(target)) return
          close()
        }
        const onKey = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            if (pane === 'model' || pane === 'effort') {
              setPane('provider')
              setPickedProvider(null)
            } else {
              close()
            }
            return
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const items = menuRef.current
            ? Array.from(menuRef.current.querySelectorAll('button:not([disabled])'))
            : []
          if (items.length === 0) return
          event.preventDefault()
          const active = items.indexOf(document.activeElement)
          const step = event.key === 'ArrowDown' ? 1 : -1
          const next = active === -1 ? (step > 0 ? 0 : items.length - 1) : (active + step + items.length) % items.length
          items[next].focus()
        }
        document.addEventListener('mousedown', onOutside)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onOutside)
          document.removeEventListener('keydown', onKey)
        }
      }, [open, pane])

      const submit = selection => {
        const result = props.submit(selection)
        if (result && typeof result.then === 'function') {
          result.then(outcome => {
            if (outcome && outcome.ok === true) close()
          })
        }
      }

      const chooseModel = model => {
        if (current && current.provider === pickedProvider && current.model === model.id) {
          close()
          return
        }
        const selection = { provider: pickedProvider, model: model.id }
        const defaultEffort = model.reasoning ? model.reasoning.defaultEffort : undefined
        if (defaultEffort !== undefined) selection.reasoningEffort = defaultEffort
        submit(selection)
      }

      const chooseEffort = effort => {
        if (!current) {
          close()
          return
        }
        if (effort === currentEffortId) {
          close()
          return
        }
        const selection = { provider: current.provider, model: current.model }
        if (effort !== undefined) selection.reasoningEffort = effort
        submit(selection)
      }

      if (props.unavailable === true) return null

      const triggerLabel = currentModel ? currentModel.name : '选择模型'

      const rows = []

      if (pane === 'provider') {
        for (const group of groups) {
          const models = group.models || []
          const selected = current && current.provider === group.id
          const note = PROVIDER_NOTES[group.id]
          const subtitle = note !== undefined ? note : (selected && currentModel ? currentModel.name : null)
          rows.push(h('button', {
            key: 'p:' + group.id,
            type: 'button',
            className: 'mtl-row',
            disabled: busy,
            onClick: () => {
              setPickedProvider(group.id)
              setPane('model')
            },
          },
          h('span', { className: 'mtl-copy' },
            h('span', { className: 'mtl-name' },
              group.id === 'opencode'
                ? (() => {
                    const states = Object.values((ocStatus && ocStatus.models) || {})
                    const anyOk = states.some(item => item && item.ok === true)
                    const allBad = states.length > 0 && states.every(item => item && item.ok === false)
                    const limited = !!(ocStatus && ocStatus.quota && ocStatus.quota.limited === true)
                    const color = anyOk ? '#2bb673' : (allBad || limited) ? '#e05252' : 'rgba(128,128,128,.45)'
                    const title = limited ? '免费额度已用完' : anyOk ? '至少一个模型可用' : allBad ? '最近测试全部失败' : '还没测过'
                    return h('span', { className: 'mtl-dot', style: { background: color }, title })
                  })()
                : null,
              providerLabel(group)),
            subtitle === null ? null : h('span', { className: 'mtl-sub' }, subtitle)),
          h('span', { className: 'mtl-count' }, String(models.length)),
          selected ? h('span', { className: 'mtl-check' }, h(Check)) : null,
          h(Chevron, { className: 'mtl-caret' })))
        }
        if (efforts.length > 0 && currentModel) {
          rows.push(h('div', { key: 'sep', className: 'mtl-sep' }))
          rows.push(h('button', {
            key: 'effort',
            type: 'button',
            className: 'mtl-row',
            disabled: busy,
            onClick: () => setPane('effort'),
          },
          h('span', { className: 'mtl-copy' }, h('span', { className: 'mtl-name' }, '推理强度')),
          h('span', { className: 'mtl-count' }, shownEffort === undefined ? '' : String(shownEffort)),
          h(Chevron, { className: 'mtl-caret' })))
        }
        if (teamMode !== undefined && teamMode !== null) {
          const teamEnabled = teamMode.enabled === true
          rows.push(h('div', { key: 'sep-team', className: 'mtl-sep' }))
          rows.push(h('div', { key: 'team', className: 'mtl-row mtl-row-static' },
            h('span', { className: 'mtl-copy' }, h('span', { className: 'mtl-name' }, '智能团队')),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': teamEnabled,
              'aria-label': '智能团队',
              className: teamEnabled ? 'mtl-switch mtl-switch-on' : 'mtl-switch',
              disabled: teamPending,
              onClick: toggleTeamMode,
            }, h('span', { className: 'mtl-switch-knob' }))))
        }
      }

      if (pane === 'model') {
        const group = groups.find(item => item.id === pickedProvider)
        const models = group ? (group.models || []) : []
        rows.push(h('div', { key: 'head', className: 'mtl-head' },
          h('button', {
            type: 'button',
            className: 'mtl-back',
            'aria-label': '返回模式列表',
            onClick: () => {
              setPane('provider')
              setPickedProvider(null)
            },
          }, h(ArrowLeft)),
          h('span', { className: 'mtl-head-title' }, group ? providerLabel(group) : '')))
        for (const model of models) {
          const selected = current && current.provider === pickedProvider && current.model === model.id
          rows.push(h('button', {
            key: 'm:' + model.id,
            type: 'button',
            className: 'mtl-row',
            disabled: busy,
            title: model.name,
            onClick: () => chooseModel(model),
          },
          pickedProvider === 'opencode' ? (() => {
            const light = opencodeLight(ocStatus, model.id)
            return light === null ? null : h('span', { className: 'mtl-dot', style: { background: light.color }, title: light.title })
          })() : null,
          h('span', { className: 'mtl-copy' }, h('span', { className: 'mtl-name' }, model.name)),
          h('span', { className: 'mtl-check' }, selected ? h(Check) : null)))
        }
        if (models.length === 0) rows.push(h('div', { key: 'empty', className: 'mtl-status' }, '该模式暂无可选模型'))
      }

      if (pane === 'effort') {
        rows.push(h('div', { key: 'head', className: 'mtl-head' },
          h('button', {
            type: 'button',
            className: 'mtl-back',
            'aria-label': '返回模式列表',
            onClick: () => setPane('provider'),
          }, h(ArrowLeft)),
          h('span', { className: 'mtl-head-title' }, currentModel ? currentModel.name : '')))
        for (const level of efforts) {
          const selected = currentEffortId === level.id
          rows.push(h('button', {
            key: 'e:' + level.id,
            type: 'button',
            className: 'mtl-row',
            disabled: busy,
            onClick: () => chooseEffort(level.id),
          },
          h('span', { className: 'mtl-copy' }, h('span', { className: 'mtl-name' }, level.name)),
          h('span', { className: 'mtl-check' }, selected ? h(Check) : null)))
        }
      }

      return h('div', { className: 'mtl-root', ref: rootRef },
        h('style', { 'data-plugin-css': 'dsh-model-two-level' }, CSS),
        h('style', { 'data-plugin-css': 'dsh-model-two-level-quota' }, QUOTA_CSS),
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'mtl-trigger',
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          title: shownEffort === undefined ? triggerLabel : triggerLabel + ' · ' + shownEffort,
          disabled: locked,
          onClick: () => { if (open) close(); else openMenu() },
        },
        h('span', { className: 'mtl-trigger-label' }, triggerLabel),
        shownEffort === undefined ? null : h('span', { className: 'mtl-trigger-effort' }, shownEffort),
        quota ? h('span', { className: 'mtl-quota', title: quota.title }, quota.text) : null,
        busy
          ? h('span', { className: 'mtl-chevron' }, '…')
          : h(Chevron, { className: 'mtl-chevron' })),
        open ? ReactDOM.createPortal(h('div', {
          ref: menuRef,
          className: 'mtl-menu',
          role: 'menu',
          'aria-label': '选择模型',
          style: { right: anchor ? anchor.right : 12, bottom: anchor ? anchor.bottom : 12 },
          onMouseDown: event => {
            if (event.target instanceof Element && event.target.closest('button') !== null) event.preventDefault()
          },
        },
        state.error ? h('div', { className: 'mtl-error' }, String(state.error)) : null,
        teamError !== null ? h('div', { className: 'mtl-error' }, teamError) : null,
        state.status === 'loading' && groups.length === 0 ? h('div', { className: 'mtl-status' }, '正在加载模型…') : null,
        h('div', { className: 'mtl-scroll' }, rows)), document.body) : null)
    }

    /**
     * Resolve the session model directory service (`ctx.modelDirectories`).
     * Resolved at apply time and again defensively; an absent service leaves the
     * shipped seat in place instead of shadowing it with a broken cell.
     * @param {object} ctx client root context.
     * @returns {object|undefined} the directory resolver, when the service exists.
     */
    function resolveModelDirectories(ctx) {
      try {
        if (ctx.modelDirectories) return ctx.modelDirectories
      } catch { /* service not injected: fall through to the lookup below */ }
      try {
        const service = ctx.get('modelDirectories')
        if (service) return service
      } catch { /* no such service: the shipped seat stays */ }
      return undefined
    }

    /** Report the browser half's mount to the host half (a 404 before the next restart is harmless). */
    function reportAlive(payload) {
      try {
        const body = JSON.stringify(payload)
        void fetch('/dsh-model-two-level/alive', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }).catch(() => { /* host route not mounted yet */ })
      } catch { /* a blocked fetch never breaks the seat */ }
    }

    /** Register the two-level seat over the shipped per-session model directory. */
    function apply(ctx) {
      // 目录服务可能比本插件晚就绪：用注入等它，而不是 apply 时抓一次就放弃。
      ctx.inject(['modelDirectories'], injected => {
        const lookup = name => {
          try {
            return injected.get(name)
          } catch {
            return undefined
          }
        }
        let modelDirectories
        try {
          modelDirectories = injected.modelDirectories
        } catch {
          modelDirectories = lookup('modelDirectories')
        }
        if (modelDirectories === undefined) {
          reportAlive({ version: VERSION, slotRegistered: false, error: 'modelDirectories 注入后仍为空' })
          return
        }
        const sessions = lookup('sessions')
        const remote = lookup('remote')
        injected.slots.inject('conversation.input.model', () => injected.slots.register({
        name: 'conversation.input.model',
        priority: PRIORITY,
        inject: sessionId => {
          let directory
          try {
            directory = modelDirectories.directoryFor(sessionId)
          } catch {
            return { unavailable: true }
          }
          // The Agent Teams switch lives in the shipped seat's options slot, which a
          // shadowed cell cannot render; read the same projection and call the same
          // remote method so the control stays available in this menu.
          let teamFace
          try {
            const binding = typeof sessions?.binding === 'function' ? sessions.binding(sessionId) : undefined
            teamFace = binding?.session?.projections?.faceOf?.('agentTeam')
          } catch {
            teamFace = undefined
          }
          return {
            unavailable: false,
            subscribe: listener => directory.store.subscribe(listener),
            getSnapshot: () => directory.store.getSnapshot(),
            load: () => { directory.load().catch(() => { /* surfaced on the store */ }) },
            submit: selection => directory.select(selection),
            teamFace,
            setTeamMode: enabled => {
              try {
                const teams = remote?.agentTeams
                if (teams === undefined || typeof teams.setEnabled !== 'function') {
                  return Promise.resolve('智能团队不可用')
                }
                return Promise.resolve(teams.setEnabled(sessionId, enabled))
                  .then(response => (response !== null && response !== undefined && response.ok === true
                    ? null
                    : (response?.error?.message ?? '设置失败')))
                .catch(error => String(error?.message ?? error))
              } catch (error) {
                return Promise.resolve(String(error?.message ?? error))
              }
            },
          }
        },
        }, ModelSeat))
        reportAlive({ version: VERSION, slotRegistered: true, priority: PRIORITY })
      })
    }

    return {
      inject: ['slots'],
      apply,
    }
  },
})
