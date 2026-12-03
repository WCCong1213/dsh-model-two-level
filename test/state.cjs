/**
 * State-machine harness for the two-level model seat (jsdom + real React 18).
 * Run: node test/state.cjs
 * Dependencies resolve through the sibling workspace-sidebar plugin's node_modules.
 */
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const depsDir = 'F:/2 工具/12-DeepSeek-Harness-插件/plugins/dsh-workspace-sidebar-dev'
const req = createRequire(depsDir + '/noop.cjs')
const { JSDOM } = req('jsdom')
const React = req('react')
const ReactDOMClient = req('react-dom/client')
const { act } = req('react-dom/test-utils')

const pluginDir = path.resolve(__dirname, '..')
const clientPath = path.join(pluginDir, 'client.js')

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
global.window = dom.window
global.document = dom.window.document
global.navigator = dom.window.navigator
global.Element = dom.window.Element
global.HTMLElement = dom.window.HTMLElement
global.Node = dom.window.Node
global.MouseEvent = dom.window.MouseEvent
global.KeyboardEvent = dom.window.KeyboardEvent
global.IS_REACT_ACT_ENVIRONMENT = true

let registration
dom.window.__ModuleLoader__ = {
  load: (entry) => { registration = entry },
}

const source = fs.readFileSync(clientPath, 'utf8')
// eslint-disable-next-line no-new-func
new Function('window', 'require', 'document', source)(dom.window, req, dom.window.document)

const moduleExports = registration.factory(spec => req(spec))
const results = []
function check(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  -> ' + detail))
}

function makeStore(initial) {
  let state = initial
  const listeners = new Set()
  return {
    getSnapshot: () => state,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    set: (next) => { state = next; for (const fn of listeners) fn() },
  }
}

const groups = [
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    models: [
      { id: 'hy4flash-free', name: 'Hy4 flash', reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } },
      { id: 'glm-5.4', name: 'GLM-5.4', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' } },
    ],
  },
  {
    id: 'doubao',
    name: '豆包',
    models: [
      { id: 'doubao-pro', name: 'Doubao-Pro' },
      { id: 'glm-5.4-db', name: 'GLM-5.4', reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } },
    ],
  },
  { id: 'deepseek-account', name: 'deepseek-account', models: [{ id: 'deepseek-flash', name: 'DeepSeek-Flash' }] },
]

const submitted = []
const store = makeStore({
  current: { provider: 'workbuddy', model: 'glm-5.4', reasoningEffort: 'high' },
  routable: true,
  groups,
  failures: [],
  status: 'ready',
  pending: null,
  error: null,
})
const directory = {
  store,
  load: async () => store.getSnapshot(),
  select: async (selection) => { submitted.push(selection); return { ok: true, value: undefined } },
}

let capturedOptions
let capturedComponent
let registerCount = 0

const teamStore = makeStore({ enabled: false })
const teamCalls = []
const fakeSessions = {
  binding: () => ({ session: { projections: { faceOf: (key) => (key === 'agentTeam' ? teamStore : undefined) } } }),
}
const fakeRemote = {
  agentTeams: {
    setEnabled: async (sessionId, enabled) => {
      teamCalls.push([sessionId, enabled])
      teamStore.set({ enabled })
      return { ok: true }
    },
  },
}

const fakeCtx = {
  slots: {
    inject: (_key, callback) => callback(),
    register: (options, component) => { capturedOptions = options; capturedComponent = component; registerCount += 1 },
  },
  modelDirectories: { directoryFor: () => directory },
  get: (name) => (name === 'sessions' ? fakeSessions : name === 'remote' ? fakeRemote : undefined),
  inject: (_deps, callback) => callback(fakeCtx),
}

function mount(injected) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = ReactDOMClient.createRoot(container)
  return { container, root }
}

async function render(view, injected) {
  const props = { ...injected, locked: false }
  await act(async () => { view.root.render(React.createElement(capturedComponent, props)) })
}

async function click(el) {
  if (el === null || el === undefined) throw new Error('click target missing')
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    await Promise.resolve()
  })
}

const rows = () => Array.from(document.querySelectorAll('.mtl-menu .mtl-row'))
const labels = () => rows().map((row) => row.textContent)

async function main() {
  moduleExports.apply(fakeCtx)

  check('registration name', capturedOptions.name === 'conversation.input.model', String(capturedOptions.name))
  check('registration priority shadows the builtin seat', capturedOptions.priority === -100, String(capturedOptions.priority))
  check('module injects only slots', JSON.stringify(moduleExports.inject) === '["slots"]', JSON.stringify(moduleExports.inject))

  const injected = capturedOptions.inject('session-1')
  check('inject exposes the store pair', typeof injected.subscribe === 'function' && typeof injected.getSnapshot === 'function', Object.keys(injected).join(','))
  check('inject exposes load/submit', typeof injected.load === 'function' && typeof injected.submit === 'function', Object.keys(injected).join(','))
  check('inject marks seat available', injected.unavailable === false, String(injected.unavailable))

  const view = mount()
  await render(view, injected)

  const trigger = () => view.container.querySelector('.mtl-trigger')
  check('trigger renders current model', trigger() !== null && trigger().textContent.includes('GLM-5.4'), trigger() ? trigger().textContent : 'missing')
  check('trigger shows effort label', trigger() !== null && trigger().textContent.includes('High'), trigger() ? trigger().textContent : 'missing')

  await click(trigger())
  check('provider level lists providers', labels().some(t => t.includes('WorkBuddy')) && labels().some(t => t.includes('豆包')), labels().join(' | '))
  check('provider level maps the account provider name', labels().some(t => t.includes('DeepSeek 账号')), labels().join(' | '))
  check('model rows are hidden before drilling', !labels().some(t => t.includes('Doubao-Pro')), labels().join(' | '))
  check('current provider is marked', rows().some(r => r.textContent.includes('WorkBuddy') && r.textContent.includes('GLM-5.4')), labels().join(' | '))
  check('text-only channel carries its capability note', rows().some(r => r.textContent.includes('豆包') && r.textContent.includes('看图：自动转文字')), labels().join(' | '))

  await click(rows().find(r => r.textContent.includes('豆包')))
  check('model level lists only the picked provider models', labels().some(t => t.includes('Doubao-Pro')), labels().join(' | '))
  check('model level hides other providers', !labels().some(t => t.includes('Hy4 flash')), labels().join(' | '))

  await click(rows().find(r => r.textContent.includes('Doubao-Pro')))
  const first = submitted[0]
  check('selecting a model submits provider+model', first && first.provider === 'doubao' && first.model === 'doubao-pro', JSON.stringify(first))
  check('model without reasoning omits effort', first && first.reasoningEffort === undefined, JSON.stringify(first))
  check('menu closes after a successful selection', document.querySelector('.mtl-menu') === null, 'menu still open')

  await click(trigger())
  await click(rows().find(r => r.textContent.includes('豆包')))
  await click(rows().find(r => r.textContent.includes('GLM-5.4')))
  const second = submitted[1]
  check('model with reasoning carries its default effort', second && second.provider === 'doubao' && second.model === 'glm-5.4-db' && second.reasoningEffort === 'high', JSON.stringify(second))

  // effort row for the current (workbuddy) model
  store.set({ ...store.getSnapshot(), current: { provider: 'workbuddy', model: 'glm-5.4', reasoningEffort: 'high' } })
  await click(trigger())
  const effortRow = rows().find(r => r.textContent.includes('推理强度'))
  check('effort row appears for a reasoning model', effortRow !== undefined, labels().join(' | '))
  await click(effortRow)
  const lowRow = rows().find(r => r.textContent.trim() === 'Low')
  check('effort level rows render', lowRow !== undefined, labels().join(' | '))
  const before = submitted.length
  await click(lowRow)
  const last = submitted[submitted.length - 1]
  check('choosing an effort keeps provider/model and swaps effort', submitted.length > before && last.provider === 'workbuddy' && last.model === 'glm-5.4' && last.reasoningEffort === 'low', JSON.stringify(last))

  // a model without reasoning metadata hides the effort row
  store.set({ ...store.getSnapshot(), current: { provider: 'doubao', model: 'doubao-pro' } })
  await click(trigger())
  check('no effort row for a model without reasoning', !rows().some(r => r.textContent.includes('推理强度')), labels().join(' | '))
  await click(trigger())

  // Agent Teams switch (the shipped seat rendered it in its options slot)
  store.set({ ...store.getSnapshot(), current: { provider: 'workbuddy', model: 'hy4flash-free', reasoningEffort: 'high' } })
  await click(trigger())
  const teamRow = rows().find(r => r.textContent.includes('智能团队'))
  check('team row renders when the session projects agentTeam', teamRow !== undefined, labels().join(' | '))
  const teamSwitch = () => document.querySelector('.mtl-switch')
  check('team switch starts off', teamSwitch() !== null && teamSwitch().getAttribute('aria-checked') === 'false', 'missing')
  await click(teamSwitch())
  check('toggling the team switch calls setEnabled', teamCalls.length === 1 && teamCalls[0][0] === 'session-1' && teamCalls[0][1] === true, JSON.stringify(teamCalls))
  check('team projection state drives the switch', teamSwitch() !== null && teamSwitch().getAttribute('aria-checked') === 'true', 'stale')
  await click(trigger())

  // a session without the agentTeam projection shows no team row
  capturedOptions = undefined
  const noTeamCtx = {
    slots: fakeCtx.slots,
    modelDirectories: fakeCtx.modelDirectories,
    get: (name) => (name === 'sessions'
      ? { binding: () => ({ session: { projections: { faceOf: () => undefined } } }) }
      : name === 'remote' ? fakeRemote : undefined),
  }
  noTeamCtx.inject = (_deps, callback) => callback(noTeamCtx)
  moduleExports.apply(noTeamCtx)
  const noTeamInjected = capturedOptions.inject('session-1')
  const noTeamView = mount()
  await render(noTeamView, noTeamInjected)
  const noTeamTrigger = () => noTeamView.container.querySelector('.mtl-trigger')
  await click(noTeamTrigger())
  check('no team row without the agentTeam projection', !rows().some(r => r.textContent.includes('智能团队')), labels().join(' | '))
  await click(noTeamTrigger())

  // unavailable path (addressed subagent session)
  capturedOptions = undefined
  const unavailableCtx = {
    slots: fakeCtx.slots,
    modelDirectories: { directoryFor: () => { throw new Error('no scope') } },
    get: () => undefined,
  }
  unavailableCtx.inject = (_deps, callback) => callback(unavailableCtx)
  moduleExports.apply(unavailableCtx)
  const unavailableInjected = capturedOptions.inject('subagent-1')
  check('directory failure degrades to unavailable', unavailableInjected.unavailable === true, JSON.stringify(unavailableInjected))
  const emptyView = mount()
  await render(emptyView, unavailableInjected)
  check('unavailable seat renders nothing', emptyView.container.querySelector('.mtl-trigger') === null, 'rendered a trigger')

  // a profile without the directory service must keep the shipped seat
  capturedOptions = undefined
  const beforeMissing = registerCount
  const bareCtx = { slots: fakeCtx.slots, get: () => undefined }
  bareCtx.inject = (_deps, callback) => callback(bareCtx)
  moduleExports.apply(bareCtx)
  check('missing directory service leaves the shipped seat alone', registerCount === beforeMissing && capturedOptions === undefined, 'registered over the shipped seat')

  const failed = results.filter(r => !r.ok)
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' passed')
  process.exit(failed.length === 0 ? 0 : 1)
}

main().catch((error) => { console.error(error); process.exit(1) })
