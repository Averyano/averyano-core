import { linkFromEvent } from '@averyano/core'

export function barbaRouter(barba, { init = {} } = {}) {
	let router = null
	let controller = null

	const contextFor = (data) => {
		const to = router.match(data.next.url.href)
		const trigger = data.trigger === 'back' || data.trigger === 'forward' || data.trigger === 'popstate' ? 'popstate' : 'link'
		const direction = data.trigger === 'back' || data.trigger === 'forward' ? data.trigger : null
		return router.context(to, { trigger, direction, history: false })
	}

	const onSamePageClick = (event) => {
		const link = linkFromEvent(event)
		if (!link || !router.isSamePage(link.url.href)) return
		event.preventDefault()
		router.navigate(link.url.href, { trigger: 'link' })
	}

	return {
		reuse: true,

		start(r) {
			router = r
			controller = new AbortController()
			document.addEventListener('click', onSamePageClick, { capture: true, signal: controller.signal })
			barba.init({
				...init,
				prevent: (args) => !router.match(args.href) || router.isSamePage(args.href) || Boolean(init.prevent?.(args)),
				transitions: [
					{
						name: 'avery',
						async leave(data) {
							const ctx = contextFor(data)
							if (ctx.to) await router.leave(ctx)
						},
						async enter(data) {
							const ctx = contextFor(data)
							if (ctx.to) await router.enter(ctx)
						},
					},
				],
			})
		},

		commit(to, loaded, ctx) {
			if (ctx.history === 'push' && to.url !== location.href) barba.history.add(to.url, 'barba', 'push')
			else if (ctx.history === 'replace' || to.url !== location.href) barba.history.add(to.url, 'barba', 'replace')
		},

		go(url, options, r) {
			if (r.isSamePage(url)) return r.navigate(url, options)
			return barba.go(url)
		},

		destroy() {
			controller?.abort()
			barba.destroy?.()
			router = null
		},
	}
}
