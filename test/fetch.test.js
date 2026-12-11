import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { App, Page, fetchRouter, NavigationError } from '../src/index.js'

const at = (path) => history.replaceState(null, '', path)
const flush = async (n = 3) => {
	for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0))
}

const pageHtml = (template, { title = template, description = `${template} page`, lang = 'en', body = '' } = {}) => `<!doctype html>
<html lang="${lang}"><head><title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${title}">
<link rel="canonical" href="https://site.example/${template}">
</head><body><main class="wrapper"><div class="content" data-template="${template}"><h1>${template}</h1>${body}</div></main></body></html>`

const site = {
	'/': pageHtml('home', { body: '<a id="to-about" href="/about">about</a><a id="to-case" href="/cases/one">case</a>' }),
	'/about': pageHtml('about', { lang: 'fr', body: '<a id="to-home" href="/">home</a><section id="team"></section>' }),
	'/cases/one': pageHtml('case', { title: 'Case one' }),
	'/cases/two': pageHtml('case', { title: 'Case two' }),
	'/moved': pageHtml('about'),
}

const response = (body, { status = 200, type = 'text/html; charset=utf-8', url = '', redirected = false } = {}) => ({
	ok: status >= 200 && status < 300,
	status,
	redirected,
	url,
	headers: new Headers({ 'content-type': type }),
	text: async () => body,
})

const makeFetch = () =>
	vi.fn(async (url) => {
		const { pathname } = new URL(url, location.href)
		if (pathname === '/redirect') return response(site['/moved'], { redirected: true, url: `${location.origin}/moved` })
		if (pathname === '/away') return response(site['/moved'], { redirected: true, url: 'https://elsewhere.example/x' })
		if (pathname === '/to-case') return response(site['/cases/one'], { redirected: true, url: `${location.origin}/cases/one` })
		if (pathname === '/plain') return response('<html><body><main class="wrapper"><div class="content"><h1>plain</h1></div></main></body></html>')
		if (pathname === '/json') return response('{}', { type: 'application/json' })
		if (pathname === '/empty') return response('<html><body><p>no container</p></body></html>')
		if (pathname === '/offline') throw new TypeError('Failed to fetch')
		if (!site[pathname]) return response('missing', { status: 404 })
		return response(site[pathname])
	})

const loadInitial = (path) => {
	at(path)
	const doc = new DOMParser().parseFromString(site[path], 'text/html')
	document.title = doc.title
	document.head.innerHTML = doc.head.innerHTML
	document.body.innerHTML = doc.body.innerHTML
}

class Recorder extends Page {
	static log = []
	create() {
		Recorder.log.push(`create ${this.template ?? this.element?.dataset.template}`)
	}
}

let app
let fetcher
const startApp = async (options = {}, routes) => {
	fetcher = makeFetch()
	app = new App({
		ticker: false,
		router: fetchRouter({ fetch: fetcher, ...options }),
		routes: routes ?? [
			{ path: '/', page: class extends Recorder { constructor() { super({ element: '.content' }) } } },
			{ path: '/about', page: class extends Recorder { constructor() { super({ element: '.content', elements: { team: '#team' } }) } } },
			{ path: '/cases/:id', page: Recorder },
			{ path: ['/redirect', '/moved', '/json', '/empty', '/offline', '/gone', '/away', '/to-case', '/plain'], page: Recorder },
		],
	})
	await app.start()
	return app
}

beforeEach(() => {
	Recorder.log = []
	loadInitial('/')
})

afterEach(() => {
	app?.destroy()
	app = null
})

describe('fetchRouter', () => {
	test('a link swaps the container, head, html lang and wrapper data-page', async () => {
		await startApp()
		document.getElementById('to-about').click()
		await flush()
		expect(location.pathname).toBe('/about')
		expect(document.querySelector('.content').dataset.template).toBe('about')
		expect(document.querySelectorAll('.content')).toHaveLength(1)
		expect(document.querySelector('.wrapper').dataset.page).toBe('about')
		expect(document.title).toBe('about')
		expect(document.querySelector('meta[name="description"]').content).toBe('about page')
		expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1)
		expect(document.querySelector('meta[property="og:title"]').content).toBe('about')
		expect(document.querySelector('link[rel="canonical"]').href).toBe('https://site.example/about')
		expect(document.documentElement.lang).toBe('fr')
		expect(app.page.elements.team).not.toBe(null)
		expect(Recorder.log).toEqual(['create home', 'create about'])
	})

	test('same page class on another document is remounted with the new DOM', async () => {
		await startApp()
		await app.go('/cases/one')
		const first = app.page
		await app.go('/cases/two')
		expect(app.page).not.toBe(first)
		expect(document.title).toBe('Case two')
		expect(Recorder.log.filter((l) => l.startsWith('create case'))).toHaveLength(2)
	})

	test('back restores the previous document and scroll position', async () => {
		const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
		await startApp()
		Object.defineProperty(window, 'scrollY', { value: 420, configurable: true })
		await app.go('/about')
		expect(history.state.__avery).toBe(1)
		const homeState = { __avery: 0, scroll: { x: 0, y: 420 } }
		history.replaceState(homeState, '', '/')
		window.dispatchEvent(new PopStateEvent('popstate', { state: homeState }))
		await flush()
		expect(document.querySelector('.content').dataset.template).toBe('home')
		expect(scrollTo).toHaveBeenLastCalledWith(0, 420)
		expect(app.route.pathname).toBe('/')
		scrollTo.mockRestore()
		Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
	})

	test('new pages start at the top, or at the hash target', async () => {
		const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
		const into = vi.fn()
		const original = Element.prototype.scrollIntoView
		Element.prototype.scrollIntoView = into
		await startApp()
		await app.go('/cases/one')
		expect(scrollTo).toHaveBeenLastCalledWith(0, 0)
		await app.go('/about#team')
		expect(into).toHaveBeenCalled()
		Element.prototype.scrollIntoView = original
		scrollTo.mockRestore()
	})

	test('documents are cached; hover prefetch warms the cache', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
		await startApp()
		const link = document.getElementById('to-about')
		link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
		vi.advanceTimersByTime(80)
		vi.useRealTimers()
		await flush()
		expect(fetcher).toHaveBeenCalledTimes(1)
		await app.go('/about')
		await app.go('/')
		await app.go('/about')
		expect(fetcher.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/about', '/'])
	})

	test('cache: 0 always fetches; cache size is bounded', async () => {
		await startApp({ cache: 0 })
		await app.go('/about')
		await app.go('/')
		await app.go('/about')
		expect(fetcher).toHaveBeenCalledTimes(3)
		app.destroy()
		await startApp({ cache: 2 })
		await app.go('/about')
		await app.go('/cases/one')
		await app.go('/cases/two')
		expect(app.router.adapter.cacheSize).toBe(2)
	})

	test('redirects keep the final url', async () => {
		await startApp()
		await app.go('/redirect')
		expect(location.pathname).toBe('/moved')
	})

	test.each([
		['/gone', 404],
		['/json', null],
		['/empty', null],
		['/offline', null],
	])('%s falls back to a full page load', async (path) => {
		const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
		await startApp()
		const result = await app.go(path)
		expect(result.failed).toBe(true)
		expect(assign).toHaveBeenCalledWith(`${location.origin}${path}`)
		await app.go('/about')
		expect(location.pathname).toBe('/about')
		assign.mockRestore()
	})

	test('a failed back navigation reloads instead of adding an entry', async () => {
		const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
		await startApp()
		history.replaceState({ __avery: 0 }, '', '/gone')
		window.dispatchEvent(new PopStateEvent('popstate', { state: { __avery: 0 } }))
		await flush()
		expect(reload).toHaveBeenCalled()
		reload.mockRestore()
	})

	test('NavigationError carries status and url', () => {
		const error = new NavigationError('HTTP 404', { url: '/x', status: 404 })
		expect(error).toBeInstanceOf(Error)
		expect(error.status).toBe(404)
	})

	test('scroll restoration is manual while running and restored on destroy', async () => {
		history.scrollRestoration = 'auto'
		await startApp()
		expect(history.scrollRestoration).toBe('manual')
		app.destroy()
		app = null
		expect(history.scrollRestoration).toBe('auto')
	})

	test('50 navigations leave one content element, one description and no bus listeners', async () => {
		await startApp()
		for (let i = 0; i < 50; i++) await app.go(i % 2 ? '/' : '/about')
		expect(document.querySelectorAll('.content')).toHaveLength(1)
		expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1)
		expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
		app.destroy()
		expect(app.listenerCount()).toBe(0)
		app = null
	})

	test('the scroll position of the page being left is saved while scrolling', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
		await startApp()
		Object.defineProperty(window, 'scrollY', { value: 640, configurable: true })
		window.dispatchEvent(new Event('scroll'))
		vi.advanceTimersByTime(200)
		vi.useRealTimers()
		expect(history.state.scroll).toEqual({ x: 0, y: 640 })
		Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
	})

	test('scroll is saved before the leave animation on a link navigation', async () => {
		const seen = []
		await startApp()
		app.page.hide = async () => {
			seen.push(history.state.scroll?.y)
		}
		Object.defineProperty(window, 'scrollY', { value: 300, configurable: true })
		await app.go('/about')
		expect(seen).toEqual([300])
		Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
	})

	test('a redirect to another origin falls back to a full load', async () => {
		const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
		await startApp()
		const result = await app.go('/away')
		expect(result.failed).toBe(true)
		expect(assign).toHaveBeenCalledWith(`${location.origin}/away`)
		assign.mockRestore()
	})

	test('a redirect is matched again: other page falls back, same page updates the route', async () => {
		const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
		await startApp(
			{},
			[
				{ path: '/', page: Recorder },
				{ path: ['/to-case', '/redirect'], page: class extends Recorder {} },
				{ path: ['/cases/:id', '/moved'], page: Recorder },
			],
		)
		expect((await app.go('/to-case')).failed).toBe(true)
		assign.mockRestore()
		app.destroy()
		await startApp({}, [
			{ path: '/', page: class extends Recorder {} },
			{ path: ['/redirect', '/moved'], page: Recorder },
		])
		await app.go('/redirect')
		expect(app.route.pathname).toBe('/moved')
		expect(location.pathname).toBe('/moved')
	})

	test('back pressed while a push is loading cancels the push', async () => {
		let release
		fetcher = makeFetch()
		const slowFetch = vi.fn(async (url) => {
			if (new URL(url).pathname === '/about') await new Promise((r) => (release = r))
			return fetcher(url)
		})
		app = new App({
			ticker: false,
			router: fetchRouter({ fetch: slowFetch }),
			routes: [
				{ path: '/', page: class extends Recorder {} },
				{ path: '/about', page: class extends Recorder {} },
				{ path: '/cases/:id', page: Recorder },
			],
		})
		history.replaceState(null, '', '/cases/one')
		loadInitial('/cases/one')
		await app.start()
		await app.go('/')
		const indexBefore = history.state.__avery
		const push = app.go('/about')
		await flush()
		history.replaceState({ __avery: indexBefore - 1 }, '', '/cases/one')
		window.dispatchEvent(new PopStateEvent('popstate', { state: { __avery: indexBefore - 1 } }))
		release()
		expect((await push).cancelled).toBe(true)
		await flush(6)
		expect(location.pathname).toBe('/cases/one')
		expect(app.route.pathname).toBe('/cases/one')
		expect(document.querySelector('.content').dataset.template).toBe('case')
		expect(app.router.adapter.index).toBe(indexBefore - 1)
	})

	test('cached documents expire after maxAge', async () => {
		const now = vi.spyOn(Date, 'now')
		now.mockReturnValue(1000)
		await startApp({ maxAge: 500 })
		await app.go('/about')
		await app.go('/')
		now.mockReturnValue(2000)
		await app.go('/about')
		expect(fetcher.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/about', '/', '/about'])
		now.mockRestore()
	})

	test('a document without the container is not cached', async () => {
		const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
		await startApp()
		await app.go('/empty')
		await app.go('/empty')
		expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/empty'))).toHaveLength(2)
		expect(app.router.adapter.cacheSize).toBe(0)
		assign.mockRestore()
	})

	test('a hash-only back restores the saved scroll', async () => {
		const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
		await startApp()
		await app.go('/#part')
		const state = { __avery: 0, scroll: { x: 0, y: 120 } }
		history.replaceState(state, '', '/')
		window.dispatchEvent(new PopStateEvent('popstate', { state }))
		await flush()
		expect(scrollTo).toHaveBeenLastCalledWith(0, 120)
		scrollTo.mockRestore()
	})

	test('a page without data-template clears data-page on the wrapper', async () => {
		await startApp()
		expect(document.querySelector('.wrapper').dataset.page).toBe('home')
		await app.go('/plain')
		expect(document.querySelector('.wrapper').hasAttribute('data-page')).toBe(false)
	})
})
