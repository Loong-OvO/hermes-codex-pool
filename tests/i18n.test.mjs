// Exercise the shipped ESM without installing React or starting a gateway.
// node --experimental-vm-modules --test tests/i18n.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SourceTextModule, SyntheticModule } from 'node:vm'

const source = readFileSync(new URL('../desktop/plugin.js', import.meta.url), 'utf8')
const mod = new SourceTextModule(source)
await mod.link(name => {
  assert.ok(['react', '@hermes/plugin-sdk'].includes(name))
  const names = name === 'react' ? ['createElement', 'useEffect', 'useState'] : [
    'Button', 'ConfirmDialog', 'CopyButton', 'Dialog', 'DialogContent', 'DialogDescription',
    'DialogHeader', 'DialogTitle', 'host', 'usePluginI18n', 'useQuery', 'useQueryClient', 'useValue'
  ]
  // Registration must not call a React hook or make a REST request.
  return new SyntheticModule(names, () => {})
})
await mod.evaluate()
const plugin = mod.namespace.default

function register() {
  let locale = 'en', bundles, changed, page
  plugin.register({
    i18n: {
      register: value => { bundles = value },
      t: key => (bundles[locale] ?? bundles.en)[key],
      onLocaleChange: listener => { changed = listener }
    },
    registerSettingsPage(value) {
      assert.equal(page, undefined, 'old page was not disposed')
      page = value
      return () => { page = undefined }
    }
  })
  return { bundles, page: () => page, switchTo: id => { locale = id; changed() } }
}

const statuses = ['added', 'expired', 'cancelled', 'duplicate', 'invalid', 'failed',
  'cancelUnknown', 'removed', 'moved', 'refreshList']

test('both catalogs cover UI calls and asynchronous result messages', () => {
  const { en, zh } = register().bundles
  const used = new Set([...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]))
  for (const status of statuses) used.add(status)
  assert.deepEqual(new Set(Object.keys(en)), used)
  assert.deepEqual(new Set(Object.keys(zh)), used)
  for (const key of used) {
    assert.equal(typeof en[key], typeof zh[key], key)
    if (typeof en[key] === 'function') assert.equal(en[key].length, zh[key].length, key)
    for (const [language, value] of [['en', en[key]], ['zh', zh[key]]]) {
      const text = typeof value === 'function' ? value(1800000000, 2) : value
      assert.ok(text.trim(), key)
      assert.doesNotMatch(text, /undefined|Invalid Date|NaN/, key)
      if (language === 'en') assert.doesNotMatch(text, /\p{Script=Han}/u, key)
    }
  }
})

test('the settings route survives locale changes without duplicate labels', () => {
  const ctx = register()
  const first = ctx.page()
  assert.equal(first.title, 'Codex accounts')
  for (const [locale, title] of [['zh', 'Codex 账号管理'], ['zh-hant', 'Codex 账号管理'], ['fr', 'Codex accounts']]) {
    ctx.switchTo(locale)
    assert.equal(ctx.page().title, title)
    assert.equal(ctx.page().id, 'accounts')
    assert.equal(ctx.page().render, first.render)
  }
})

test('time uses the device zone, and dynamic arguments keep their meaning', () => {
  const { en, zh } = register().bundles
  const local = new Date(2030, 0, 2, 0, 5).getTime() / 1000
  assert.match(zh.time(local), /1月2日.*00:05/)
  assert.match(en.time(local), /2 Jan.*00:05/)
  assert.equal(zh.remaining(37.5), '剩余 37.5%')
  assert.equal(en.remaining(37.5), '37.5% left')
  for (const copy of [en, zh]) {
    assert.match(copy.movePrompt('Sample', 2), /Sample.*2/)
    assert.ok(copy.deviceHint(copy.time(local)).includes(copy.time(local)))
    assert.ok(copy.cooldown(copy.time(local)).includes(copy.time(local)))
    assert.ok(copy.resets(copy.time(local)).includes(copy.time(local)))
  }
})
