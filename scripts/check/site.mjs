import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PORT = 4179
const BASE = `http://localhost:${PORT}`

const results = []
const check = (name, ok, detail = '') => {
	results.push({ name, ok })
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const run = (cmd, args) =>
	new Promise((done, fail) => {
		const child = spawn(cmd, args, { cwd: root, stdio: 'inherit' })
		child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`${cmd} ${args.join(' ')} exited ${code}`))))
	})

const startPreview = async () => {
	const child = spawn('bunx', ['vite', 'preview', '--config', 'examples/site/vite.config.js', '--port', String(PORT), '--strictPort'], {
		cwd: root,
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	for (let i = 0; i < 100; i++) {
		try {
			if ((await fetch(BASE)).ok) return child
		} catch {}
		await new Promise((r) => setTimeout(r, 100))
	}
	child.kill()
	throw new Error('preview server did not start')
}

const settle = (page) => page.waitForFunction(() => window.__app && !window.__app.router.isNavigating)

const state = (page) =>
	page.evaluate(() => ({
		path: location.pathname,
		hash: location.hash,
		route: window.__app.route?.pathname,
		template: document.querySelector('.content, .stage')?.dataset.template,
		pageTemplate: window.__app.page?.template,
		contents: document.querySelectorAll('.content').length,
		title: document.title,
		description: document.querySelector('meta[name="description"]')?.content,
		descriptions: document.querySelectorAll('meta[name="description"]').length,
		scrollY: window.scrollY,
	}))

const listenerCounts = async (page, cdp) => {
	const count = async (expression) => {
		const { result } = await cdp.send('Runtime.evaluate', { expression })
		const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })
		return listeners.length
	}
	return { window: await count('window'), document: await count('document'), bus: await page.evaluate(() => window.__app.listenerCount()) }
}

await run('bunx', ['vite', 'build', '--config', 'examples/site/vite.config.js', '--logLevel', 'warn'])
const server = await startPreview()
const browser = await chromium.launch({ channel: 'chrome', headless: true })

try {
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
	const page = await context.newPage()
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))

	await page.goto(`${BASE}/`)
	await settle(page)
	await page.evaluate(() => {
		window.__marker = 'same-document'
		window.__orb = [...window.__app.children][0]
	})
	const framesAtStart = await page.evaluate(() => window.__orb.frames)
	await page.waitForTimeout(300)
	const framesLater = await page.evaluate(() => window.__orb.frames)
	check('persistent component updates every frame', framesLater > framesAtStart, `${framesAtStart} → ${framesLater}`)

	await page.click('.counter')
	await page.click('.counter')
	check('home counter counts once per click', (await page.textContent('.counter span')) === '2')

	await page.click('nav a[href="/about"]')
	await settle(page)
	let s = await state(page)
	check('nav link swaps to /about', s.path === '/about' && s.template === 'about' && s.route === '/about', JSON.stringify(s))
	check('head swapped (title, single description)', s.title === 'About · Avery example' && s.description === 'About the example.' && s.descriptions === 1)
	check('one .content after swap', s.contents === 1)
	check('persistent component survives navigation', await page.evaluate(() => [...window.__app.children][0] === window.__orb && window.__orb.isMounted))
	check('no full document load for client navigation', (await page.evaluate(() => window.__marker)) === 'same-document')

	await page.evaluate(() => window.scrollTo(0, 700))
	await page.waitForTimeout(50)
	await page.evaluate(() => document.querySelector('#team a[href="/cases/one"]').click())
	await settle(page)
	s = await state(page)
	check('new page starts at the top', s.path === '/cases/one' && s.scrollY === 0, `scrollY ${s.scrollY}`)

	await page.goBack()
	await settle(page)
	await page.waitForTimeout(50)
	s = await state(page)
	check('back restores /about and its scroll position', s.path === '/about' && Math.abs(s.scrollY - 700) < 2, `scrollY ${s.scrollY}`)

	await page.goForward()
	await settle(page)
	s = await state(page)
	check('forward returns to /cases/one', s.path === '/cases/one' && s.template === 'case')

	await page.click('a[href="/about#team"]')
	await settle(page)
	await page.waitForTimeout(50)
	const teamVisible = await page.evaluate(() => {
		const r = document.getElementById('team').getBoundingClientRect()
		return r.top >= -2 && r.top < innerHeight
	})
	s = await state(page)
	check('hash link lands on the target section', s.path === '/about' && s.hash === '#team' && teamVisible)

	await page.click('nav a[href="/"]')
	await settle(page)
	check('home counter is a fresh page instance', (await page.textContent('.counter span')) === '0')
	await page.click('.counter')
	check('home listeners are not duplicated after returning', (await page.textContent('.counter span')) === '1')

	await page.click('nav a[href="/cases/two"]')
	await page.evaluate(() => history.back())
	await settle(page)
	await page.waitForTimeout(400)
	await settle(page)
	s = await state(page)
	const templateFor = (path) => (path === '/' ? 'home' : path === '/about' ? 'about' : 'case')
	const consistent = s.route === s.path && s.contents === 1 && s.template === templateFor(s.path)
	check('back pressed mid-transition leaves url, route and DOM in step', consistent, JSON.stringify(s))

	for (const href of ['/about', '/cases/one', '/cases/two', '/', '/about']) await page.click(`nav a[href="${href}"]`, { noWaitAfter: true })
	await settle(page)
	await page.waitForTimeout(300)
	await settle(page)
	s = await state(page)
	check('rapid clicks end on the last link', s.path === '/about' && s.route === '/about' && s.template === 'about' && s.contents === 1, JSON.stringify(s))

	const popupPromise = context.waitForEvent('page', { timeout: 3000 }).catch(() => null)
	await page.click('nav a[href="/cases/one"]', { modifiers: ['Meta'] })
	const popup = await popupPromise
	await page.waitForTimeout(100)
	s = await state(page)
	check('cmd-click opens a new tab and leaves this one alone', popup !== null && s.path === '/about', popup ? popup.url() : 'no popup')
	await popup?.close()

	const cdp = await context.newCDPSession(page)
	for (let i = 0; i < 10; i++) await page.evaluate((path) => window.__app.go(path), i % 2 ? '/about' : '/cases/one')
	const after10 = await listenerCounts(page, cdp)
	for (let i = 0; i < 50; i++) await page.evaluate((path) => window.__app.go(path), i % 2 ? '/about' : '/cases/one')
	const after60 = await listenerCounts(page, cdp)
	check('50 more navigations add no window/document/bus listeners', JSON.stringify(after10) === JSON.stringify(after60), `${JSON.stringify(after10)} vs ${JSON.stringify(after60)}`)
	s = await state(page)
	check('still one .content and one description after 60 navigations', s.contents === 1 && s.descriptions === 1)

	const deep = await context.newPage()
	deep.on('pageerror', (error) => errors.push(error.message))
	await deep.goto(`${BASE}/cases/two`)
	await settle(deep)
	const deepState = await state(deep)
	check('deep link mounts the right page', deepState.title === 'Case two · Avery example' && deepState.pageTemplate === 'case')
	await deep.close()

	const states = await context.newPage()
	states.on('pageerror', (error) => errors.push(error.message))
	await states.goto(`${BASE}/states/b`)
	await settle(states)
	const openOnLoad = await states.evaluate(() => document.querySelector('.slot.is-open')?.dataset.id)
	check('states deep link opens B without a transition', openOnLoad === 'b' && (await states.evaluate(() => window.__app.page.transitions)) === 0)
	check('states title from route', (await states.title()) === 'State B · Avery example')

	await states.click('nav a[href="/states/a"]')
	await settle(states)
	check('states link runs onRoute and swaps the open slot', (await states.evaluate(() => document.querySelector('.slot.is-open')?.dataset.id)) === 'a')

	await states.goBack()
	await settle(states)
	const status = await states.textContent('.status')
	check('states back reports popstate back', status.startsWith('popstate back') && (await states.evaluate(() => location.pathname)) === '/states/b', status)

	await states.click('nav a[href="/states/c"]', { noWaitAfter: true })
	await states.evaluate(() => history.back())
	await states.evaluate(() => history.forward())
	await states.waitForTimeout(1500)
	await settle(states)
	const statesFinal = await states.evaluate(() => ({
		path: location.pathname,
		route: window.__app.route.pathname,
		open: document.querySelector('.slot.is-open')?.dataset.id ?? null,
	}))
	const expectedOpen = statesFinal.path.split('/')[2] ?? null
	check('back/forward spam during onRoute settles in step', statesFinal.path === statesFinal.route && statesFinal.open === expectedOpen, JSON.stringify(statesFinal))

	await states.evaluate(() => (window.__marker = 'states-document'))
	await Promise.all([states.waitForURL(`${BASE}/`), states.click('nav a[data-router-ignore]')])
	await settle(states)
	check('data-router-ignore link does a full load', (await states.evaluate(() => window.__marker)) === undefined)
	await states.close()

	check('no console or page errors', errors.length === 0, errors.join(' | '))
} finally {
	await browser.close()
	server.kill()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
