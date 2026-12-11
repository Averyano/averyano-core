import { linkFromEvent, hasIndex, stateIndex, writeHistory } from './links.js'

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
	const store = new Map()

	const remember = (key, promise) => {
		if (cache <= 0) return promise
		store.delete(key)
		store.set(key, promise)
		while (store.size > cache) store.delete(store.keys().next().value)
		promise.catch(() => store.delete(key))
		return promise
	}

	const request = (url, signal) => {
		const key = withoutHash(url)
		const cached = store.get(key)
		if (cached) {
			store.delete(key)
			store.set(key, cached)
			return cached
		}
		const promise = (async () => {
			const response = await fetcher(key, { signal, headers: { Accept: 'text/html' }, credentials: 'same-origin' })
			if (!response.ok) throw new NavigationError(`HTTP ${response.status}`, { url: key, status: response.status })
			const type = response.headers.get('content-type') ?? ''
			if (type && !type.includes('text/html')) throw new NavigationError(`Not HTML: ${type}`, { url: key })
			return { html: await response.text(), url: response.redirected && response.url ? response.url : null }
		})()
		return signal ? promise : remember(key, promise)
	}

	const saveScroll = () => {
		if (scroll !== 'restore') return
		history.replaceState({ ...history.state, scroll: { x: window.scrollX, y: window.scrollY } }, '')
	}

	const scrollAfter = (to, ctx) => {
		if (!scroll) return
		if (ctx.trigger === 'popstate' && scroll === 'restore') {
			const saved = history.state?.scroll
			window.scrollTo(saved?.x ?? 0, saved?.y ?? 0)
			return
		}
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
		if (!hasIndex(event.state)) writeHistory('replace', location.href, index, event.state)
		const next = stateIndex(event.state, index)
		const direction = next < index ? 'back' : next > index ? 'forward' : null
		index = next
		router.navigate(location.href, { trigger: 'popstate', history: false, direction })
	}

	let hoverTimer = 0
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
			if (prefetch === 'hover') {
				document.addEventListener('mouseover', onHover, { signal, passive: true })
				document.addEventListener('touchstart', onHover, { signal, passive: true })
			}
		},

		init(to, ctx) {
			ctx.template = document.querySelector(container)?.getAttribute('data-template') ?? null
		},

		async load(to, { signal } = {}) {
			const result = await request(to.url, cache > 0 ? undefined : signal)
			const doc = new DOMParser().parseFromString(result.html, 'text/html')
			if (!doc.querySelector(container)) throw new NavigationError(`No ${container} in ${to.url}`, { url: to.url })
			return { doc, url: result.url }
		},

		commit(to, loaded, ctx) {
			const url = loaded?.url ? loaded.url + (to.hash ?? '') : to.url
			if (ctx.history === 'push' && url !== location.href) {
				saveScroll()
				index += 1
				writeHistory('push', url, index, ctx.state)
			} else if (ctx.history === 'replace' || location.href !== url) {
				writeHistory('replace', url, index, { ...ctx.state, scroll: history.state?.scroll })
			}
			if (!loaded) return
			swapHead(loaded.doc)
			ctx.template = swapContent(loaded.doc).getAttribute('data-template')
			scrollAfter(to, ctx)
		},

		hash(to, ctx) {
			if (ctx.trigger === 'popstate') return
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
