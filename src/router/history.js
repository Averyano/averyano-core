import { linkFromEvent, hasIndex, stateIndex, writeHistory } from './links.js'

export function historyRouter({ links, ignore, scroll = false } = {}) {
	let router = null
	let controller = null
	let index = 0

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

	return {
		reuse: true,

		start(r) {
			router = r
			controller = new AbortController()
			const { signal } = controller
			index = stateIndex(history.state)
			writeHistory('replace', location.href, index, history.state)
			document.addEventListener('click', onClick, { signal })
			window.addEventListener('popstate', onPopState, { signal })
		},

		commit(to, loaded, ctx) {
			if (ctx.history === 'push' && to.url !== location.href) {
				index += 1
				writeHistory('push', to.url, index, ctx.state)
			} else if (ctx.history === 'replace' || location.href !== to.url) {
				writeHistory('replace', to.url, index, ctx.state)
			}
			if (scroll === 'top' && ctx.trigger !== 'popstate' && !to.hash) window.scrollTo(0, 0)
		},

		hash(to, ctx) {
			if (ctx.trigger === 'popstate') return
			const id = decodeURIComponent(to.hash.slice(1))
			document.getElementById(id)?.scrollIntoView()
		},

		get index() {
			return index
		},

		destroy() {
			controller?.abort()
			controller = null
			router = null
		},
	}
}
