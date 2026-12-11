export const defaultLinkOptions = { links: 'a[href]', ignore: '[data-router-ignore]' }

export function linkFromEvent(event, { links = defaultLinkOptions.links, ignore = defaultLinkOptions.ignore } = {}) {
	if (event.defaultPrevented || event.button !== 0) return null
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
	const start = event.target?.nodeType === 1 ? event.target : event.target?.parentElement
	const anchor = start?.closest?.(links)
	if (!anchor || (ignore && anchor.closest(ignore))) return null
	const href = anchor.getAttribute('href')
	if (!href) return null
	const target = anchor.getAttribute('target')
	if (target && target !== '_self') return null
	if (anchor.hasAttribute('download')) return null
	if ((anchor.getAttribute('rel') ?? '').split(/\s+/).includes('external')) return null
	const url = new URL(href, location.href)
	if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null
	if (url.pathname === location.pathname && url.search === location.search && (url.hash || href.trim().startsWith('#'))) return null
	return { anchor, url }
}

export const STATE_KEY = '__avery'

export const hasIndex = (state) => typeof state?.[STATE_KEY] === 'number'

export const stateIndex = (state, fallback = 0) => (hasIndex(state) ? state[STATE_KEY] : fallback)

export function popStateIndex(state, current) {
	if (!hasIndex(state)) return { next: current + 1, direction: null, stamped: false }
	const next = state[STATE_KEY]
	return { next, direction: next < current ? 'back' : next > current ? 'forward' : null, stamped: true }
}

export function writeHistory(mode, url, index, state = null) {
	const data = { ...(state ?? {}), [STATE_KEY]: index }
	if (mode === 'push' && url !== location.href) history.pushState(data, '', url)
	else history.replaceState(data, '', url)
}
