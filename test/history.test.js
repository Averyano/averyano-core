import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { App, Page, historyRouter, linkFromEvent } from '../src/index.js'

const at = (path) => history.replaceState(null, '', path)
const flush = () => new Promise((r) => setTimeout(r, 0))

const click = (el, init = {}) => {
	const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init })
	el.dispatchEvent(event)
	return event
}

const popTo = (path, state) => {
	history.replaceState(state, '', path)
	window.dispatchEvent(new PopStateEvent('popstate', { state }))
}

class Projects extends Page {
	routes = []
	async onRoute(to, from, ctx) {
		this.routes.push({ to: to.pathname, from: from.pathname, trigger: ctx.trigger, direction: ctx.direction })
	}
}

let app
const startApp = async (options = {}) => {
	app = new App({
		ticker: false,
		router: historyRouter(options),
		routes: [
			{ path: '/projects/:id?', page: Projects, title: (to) => to.params.id ?? 'Projects' },
			{ path: '/about', page: Page, title: 'About' },
		],
	})
	await app.start()
	return app
}

beforeEach(() => {
	at('/projects')
	document.body.innerHTML = `
		<a id="warsaw" href="/projects/warsaw">W</a>
		<a id="greece" href="/projects/greece"><span id="inner">G</span></a>
		<a id="about" href="/about">A</a>
		<a id="replace" href="/projects/london" data-router-history="replace">L</a>
		<a id="blank" href="/projects/x" target="_blank">B</a>
		<a id="download" href="/projects/x" download>D</a>
		<a id="external" href="/projects/x" rel="noopener external">E</a>
		<a id="offsite" href="https://elsewhere.example/projects/x">O</a>
		<a id="mail" href="mailto:a@b.c">M</a>
		<a id="unknown" href="/not-routed">U</a>
		<a id="hash" href="#section">H</a>
		<a id="top" href="#">T</a>
		<div data-router-ignore><a id="ignored" href="/projects/y">I</a></div>
		<a id="optin" href="/projects/z" data-page-link>Z</a>
		<section id="section"></section>`
})

afterEach(() => {
	app?.destroy()
	app = null
})

describe('link rules', () => {
	test('plain internal link is taken', () => {
		const event = new MouseEvent('click', { bubbles: true, button: 0 })
		Object.defineProperty(event, 'target', { value: document.getElementById('inner') })
		expect(linkFromEvent(event).url.pathname).toBe('/projects/greece')
	})

	test.each([
		['blank', {}],
		['download', {}],
		['external', {}],
		['offsite', {}],
		['mail', {}],
		['hash', {}],
		['top', {}],
		['ignored', {}],
		['warsaw', { metaKey: true }],
		['warsaw', { ctrlKey: true }],
		['warsaw', { shiftKey: true }],
		['warsaw', { altKey: true }],
		['warsaw', { button: 1 }],
	])('%s %o is left to the browser', (id, init) => {
		const event = new MouseEvent('click', { bubbles: true, button: 0, ...init })
		Object.defineProperty(event, 'target', { value: document.getElementById(id) })
		expect(linkFromEvent(event)).toBe(null)
	})

	test('selector option limits links to opted-in ones', () => {
		const event = (id) => {
			const e = new MouseEvent('click', { bubbles: true, button: 0 })
			Object.defineProperty(e, 'target', { value: document.getElementById(id) })
			return e
		}
		expect(linkFromEvent(event('warsaw'), { links: '[data-page-link]' })).toBe(null)
		expect(linkFromEvent(event('optin'), { links: '[data-page-link]' })).not.toBe(null)
	})
})

describe('historyRouter', () => {
	test('clicking a routed link pushes history and calls onRoute', async () => {
		await startApp()
		const event = click(document.getElementById('greece'))
		expect(event.defaultPrevented).toBe(true)
		await flush()
		expect(location.pathname).toBe('/projects/greece')
		expect(history.state.__avery).toBe(1)
		expect(document.title).toBe('greece')
		expect(app.page.routes).toEqual([{ to: '/projects/greece', from: '/projects', trigger: 'link', direction: null }])
	})

	test('links the browser should handle are not prevented', async () => {
		await startApp()
		const seen = {}
		const record = (e) => {
			seen[e.target.id] = e.defaultPrevented
			e.preventDefault()
		}
		window.addEventListener('click', record)
		for (const id of ['blank', 'download', 'external', 'ignored', 'unknown', 'hash', 'offsite', 'mail']) click(document.getElementById(id))
		click(document.getElementById('warsaw'), { metaKey: true })
		window.removeEventListener('click', record)
		await flush()
		expect(Object.values(seen).every((prevented) => prevented === false)).toBe(true)
		expect(Object.keys(seen)).toHaveLength(9)
		expect(location.pathname).toBe('/projects')
	})

	test('data-router-history="replace" replaces the entry', async () => {
		await startApp()
		const before = history.length
		click(document.getElementById('replace'))
		await flush()
		expect(location.pathname).toBe('/projects/london')
		expect(history.length).toBe(before)
	})

	test('popstate navigates without pushing and reports the direction', async () => {
		await startApp()
		click(document.getElementById('warsaw'))
		await flush()
		click(document.getElementById('greece'))
		await flush()
		const length = history.length
		popTo('/projects/warsaw', { __avery: 1 })
		await flush()
		popTo('/projects/greece', { __avery: 2 })
		await flush()
		expect(history.length).toBe(length)
		expect(app.page.routes.slice(2)).toEqual([
			{ to: '/projects/warsaw', from: '/projects/greece', trigger: 'popstate', direction: 'back' },
			{ to: '/projects/greece', from: '/projects/warsaw', trigger: 'popstate', direction: 'forward' },
		])
	})

	test('a page change through a link leaves and enters', async () => {
		await startApp()
		const first = app.page
		click(document.getElementById('about'))
		await flush()
		await flush()
		expect(first.isMounted).toBe(false)
		expect(app.page).not.toBe(first)
		expect(document.title).toBe('About')
	})

	test('app.go and replace option', async () => {
		await startApp()
		const before = history.length
		await app.go('/projects/a')
		await app.go('/projects/b', { history: 'replace' })
		expect(history.length).toBe(before + 1)
		expect(location.pathname).toBe('/projects/b')
	})

	test('a popstate that lands while a push is running keeps the url in step with the page', async () => {
		let release
		class Slow extends Page {
			async onRoute(to) {
				if (to.params.id === 'slow') await new Promise((r) => (release = r))
			}
		}
		app = new App({ ticker: false, router: historyRouter(), routes: [{ path: '/projects/:id?', page: Slow }] })
		await app.start()
		const slow = app.go('/projects/slow')
		await flush()
		popTo('/projects', { __avery: 0 })
		release()
		await slow
		await flush()
		await flush()
		expect(location.pathname).toBe('/projects')
		expect(app.route.pathname).toBe('/projects')
	})

	test('hash navigation through app.go scrolls to the target', async () => {
		await startApp()
		const target = document.getElementById('section')
		target.scrollIntoView = vi.fn()
		await app.go('/projects#section')
		expect(target.scrollIntoView).toHaveBeenCalled()
		expect(app.route.hash).toBe('#section')
	})

	test('scroll: top resets the window scroll on push', async () => {
		const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
		await startApp({ scroll: 'top' })
		await app.go('/projects/a')
		expect(spy).toHaveBeenCalledWith(0, 0)
		spy.mockRestore()
	})

	test('destroy removes the click and popstate listeners', async () => {
		await startApp()
		app.destroy()
		app = null
		const event = click(document.getElementById('warsaw'))
		expect(event.defaultPrevented).toBe(false)
		window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
	})

	test('50 navigations keep the bus and document listener-free after destroy', async () => {
		const spy = vi.spyOn(document, 'addEventListener')
		await startApp()
		for (let i = 0; i < 50; i++) await app.go(`/projects/${i % 2 ? 'a' : 'b'}`)
		expect(spy.mock.calls.filter(([type]) => type === 'click')).toHaveLength(1)
		app.destroy()
		expect(app.listenerCount()).toBe(0)
		spy.mockRestore()
		app = null
	})

	test('a popstate onto an entry the browser made itself counts it as a new entry', async () => {
		await startApp()
		await app.go('/projects/a')
		await app.go('/projects/b')
		history.pushState(null, '', '/projects/b#faq')
		window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
		await flush()
		expect(history.state.__avery).toBe(3)
		expect(app.router.adapter.index).toBe(3)
		popTo('/projects/a', { __avery: 1 })
		await flush()
		expect(app.page.routes.at(-1).direction).toBe('back')
	})
})
