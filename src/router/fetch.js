import { linkFromEvent, popStateIndex, stateIndex, writeHistory } from './links.js'

export const defaultHead = [
	'meta[name="description"]',
	'meta[name="robots"]',
	'meta[name="theme-color"]',
	'meta[property^="og:"]',
	'meta[name^="twitter:"]',
	'link[rel="canonical"]',
	'link[rel="alternate"][hreflang]',
]

export class NavigationError extends Error {
	constructor(message, { url, status } = {}) {
		super(message)
		this.name = 'NavigationError'
		this.url = url
		this.status = status
	}
}

const withoutHash = (url) => url.split('#')[0]

export function fetchRouter({
	container = '.content',
	wrapper = null,
	head = defaultHead,
	prefetch = 'hover',
	cache = 20,
	maxAge = 5 * 60 * 1000,
	scroll = 'restore',
	links,
	ignore,
	reuse = false,
	fetch: fetcher = (url, init) => fetch(url, init),
} = {}) {
	let router = null
	let controller = null
	let index = 0
	let previousRestoration = null
	let scrollTimer = 0
	let hoverTimer = 0
	const store = new Map()

	const forget = (key) => store.delete(key)

	const cached = (key) => {
		const hit = store.get(key)
		if (!hit) return null
		if (Date.now() - hit.time > maxAge) {
			forget(key)
			return null
		}
		store.delete(key)
		store.set(key, hit)
		return hit.promise
	}

	const remember = (key, promise) => {
		if (cache <= 0) return promise
		store.delete(key)
		store.set(key, { promise, time: Date.now() })
		while (store.size > cache) store.delete(store.keys().next().value)
		promise.catch(() => forget(key))
		return promise
	}

	const fetchDocument = async (key, signal) => {
		const response = await fetcher(key, { signal, headers: { Accept: 'text/html' }, credentials: 'same-origin' })
		if (!response.ok) throw new NavigationError(`HTTP ${response.status}`, { url: key, status: response.status })
		const type = response.headers.get('content-type') ?? ''
		if (type && !type.includes('text/html')) throw new NavigationError(`Not HTML: ${type}`, { url: key })
		const finalUrl = response.redirected && response.url ? response.url : null
		if (finalUrl && new URL(finalUrl).origin !== location.origin) {
			throw new NavigationError(`Redirected to another origin: ${finalUrl}`, { url: key })
		}
		const html = await response.text()
		const doc = new DOMParser().parseFromString(html, 'text/html')
		if (!doc.querySelector(container)) throw new NavigationError(`No ${container} in ${key}`, { url: key })
		return { html, url: finalUrl }
	}

	const request = (url, signal) => {
		const key = withoutHash(url)
		const hit = cached(key)
		if (hit) return hit
		const promise = fetchDocument(key, signal)
		return signal ? promise : remember(key, promise)
	}

	const saveScroll = () => {
		clearTimeout(scrollTimer)
		if (scroll !== 'restore') return
		history.replaceState({ ...history.state, scroll: { x: window.scrollX, y: window.scrollY } }, '')
	}

	const onScroll = () => {
		clearTimeout(scrollTimer)
		scrollTimer = setTimeout(saveScroll, 150)
	}

	const restoreScroll = () => {
		const saved = history.state?.scroll
		window.scrollTo(saved?.x ?? 0, saved?.y ?? 0)
	}

	const scrollAfter = (to, ctx) => {
		if (!scroll) return
		if (ctx.trigger === 'popstate' && scroll === 'restore') return restoreScroll()
		const target = to.hash && document.getElementById(decodeURIComponent(to.hash.slice(1)))
		if (target) target.scrollIntoView()
		else window.scrollTo(0, 0)
	}

	const swapHead = (doc) => {
		if (doc.title) document.title = doc.title
		for (const selector of head) {
			for (const el of document.head.querySelectorAll(selector)) el.remove()
			for (const el of doc.head.querySelectorAll(selector)) document.head.append(document.importNode(el, true))
		}
		for (const attr of ['lang', 'dir']) {
			const value = doc.documentElement.getAttribute(attr)
			if (value === null) document.documentElement.removeAttribute(attr)
			else document.documentElement.setAttribute(attr, value)
		}
	}

	const swapContent = (doc) => {
		const next = doc.querySelector(container)
		const current = document.querySelector(container)
		const imported = document.importNode(next, true)
		current.replaceWith(imported)
		const host = (wrapper && document.querySelector(wrapper)) || imported.parentElement
		const template = imported.getAttribute('data-template')
		if (host && template) host.setAttribute('data-page', template)
		else host?.removeAttribute('data-page')
		return imported
	}

	const onClick = (event) => {
		const link = linkFromEvent(event, { links, ignore })
		if (!link || !router.match(link.url.href)) return
		event.preventDefault()
		router.navigate(link.url.href, {
			trigger: 'link',
			history: link.anchor.dataset.routerHistory === 'replace' ? 'replace' : 'push',
		})
	}

	const onPopState = (event) => {
		clearTimeout(scrollTimer)
		const { next, direction, stamped } = popStateIndex(event.state, index)
		if (!stamped) writeHistory('replace', location.href, next, event.state)
		index = next
		router.navigate(location.href, { trigger: 'popstate', history: false, direction })
	}

	const onHover = (event) => {
		const link = linkFromEvent({ target: event.target, button: 0 }, { links, ignore })
		if (!link || !router.match(link.url.href) || router.isSamePage(link.url.href)) return
		clearTimeout(hoverTimer)
		hoverTimer = setTimeout(() => adapter.prefetch(link.url.href), 60)
	}

	const adapter = {
		reuse,

		start(r) {
			router = r
			controller = new AbortController()
			const { signal } = controller
			index = stateIndex(history.state)
			writeHistory('replace', location.href, index, history.state)
			if (scroll === 'restore' && 'scrollRestoration' in history) {
				previousRestoration = history.scrollRestoration
				history.scrollRestoration = 'manual'
			}
			document.addEventListener('click', onClick, { signal })
			window.addEventListener('popstate', onPopState, { signal })
			if (scroll === 'restore') {
				window.addEventListener('scroll', onScroll, { signal, passive: true })
				const offLeave = router.app.on('beforeLeave', (ctx) => ctx.trigger !== 'popstate' && saveScroll())
				signal.addEventListener('abort', offLeave)
			}
			if (prefetch === 'hover') {
				document.addEventListener('mouseover', onHover, { signal, passive: true })
				document.addEventListener('touchstart', onHover, { signal, passive: true })
			}
		},

		init(to, ctx) {
			const current = document.querySelector(container)
			ctx.template = current?.getAttribute('data-template') ?? null
			const host = (wrapper && document.querySelector(wrapper)) || current?.parentElement
			if (host && ctx.template) host.setAttribute('data-page', ctx.template)
		},

		async load(to, { signal } = {}) {
			const result = await request(to.url, cache > 0 ? undefined : signal)
			if (result.url) {
				const target = router.match(result.url + (to.hash ?? ''))
				if (!target || (target.route !== to.route && target.route.page !== to.route.page)) {
					throw new NavigationError(`Redirect to ${result.url} changes page`, { url: to.url })
				}
				Object.assign(to, target)
			}
			return { doc: new DOMParser().parseFromString(result.html, 'text/html'), url: result.url }
		},

		commit(to, loaded, ctx) {
			const url = to.url
			if (ctx.history === 'push' && url !== location.href) {
				index += 1
				writeHistory('push', url, index, ctx.state)
			} else if (ctx.history === 'replace') {
				writeHistory('replace', url, index, ctx.state)
			} else if (location.href !== url) {
				writeHistory('replace', url, index, { ...ctx.state, scroll: history.state?.scroll })
			}
			if (!loaded) return
			swapHead(loaded.doc)
			ctx.template = swapContent(loaded.doc).getAttribute('data-template')
			scrollAfter(to, ctx)
		},

		hash(to, ctx) {
			if (ctx.trigger === 'popstate') {
				if (scroll === 'restore') restoreScroll()
				return
			}
			document.getElementById(decodeURIComponent(to.hash.slice(1)))?.scrollIntoView()
		},

		fail(to, error, ctx) {
			if (ctx?.trigger === 'popstate') location.reload()
			else location.assign(to.url)
		},

		prefetch(url) {
			return request(new URL(url, location.href).href).catch(() => null)
		},

		clearCache() {
			store.clear()
		},

		get index() {
			return index
		},

		get cacheSize() {
			return store.size
		},

		destroy() {
			clearTimeout(hoverTimer)
			clearTimeout(scrollTimer)
			controller?.abort()
			controller = null
			if (previousRestoration !== null) history.scrollRestoration = previousRestoration
			previousRestoration = null
			store.clear()
			router = null
		},
	}

	return adapter
}
