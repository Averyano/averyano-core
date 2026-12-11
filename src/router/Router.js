import { Component } from '../Component.js'
import { compileRoutes, matchUrl, localize } from './match.js'

const isComponentClass = (value) => typeof value === 'function' && value.prototype instanceof Component

export const staticRouter = () => ({
	reuse: false,
	go(url) {
		location.assign(url)
	},
})

export class Router {
	#compiled
	#running = false
	#pending = null
	#controller = null

	constructor(app, { routes = [], adapter, locales = null } = {}) {
		this.app = app
		this.routes = routes
		this.locales = locales
		this.adapter = adapter ?? staticRouter()
		this.#compiled = compileRoutes(routes)
		this.isStarted = false
	}

	get isNavigating() {
		return this.#running
	}

	match(url) {
		return matchUrl(url, this.#compiled, { locales: this.locales })
	}

	localize(path, locale = this.app.route?.locale) {
		return localize(path, locale, this.locales)
	}

	isSamePage(url, from = this.app.route) {
		const to = typeof url === 'string' ? this.match(url) : url
		return Boolean(to && from && this.#reuses(from, to))
	}

	async start() {
		if (this.isStarted) return
		this.isStarted = true
		await this.adapter.start?.(this)
		const to = this.match(location.href)
		if (!to) {
			this.app.emit('notfound', { url: location.href })
			return
		}
		await this.#queue(() => this.#initial(to))
	}

	destroy() {
		this.isStarted = false
		this.#controller?.abort()
		this.#pending?.resolve({ superseded: true })
		this.#pending = null
		this.adapter.destroy?.()
	}

	go(url, options = {}) {
		if (this.adapter.go) return this.adapter.go(url, options, this)
		return this.navigate(url, options)
	}

	navigate(url, options = {}) {
		if (!this.isStarted) return Promise.resolve({ cancelled: true })
		if (this.#running) {
			if (options.trigger === 'popstate') this.#controller?.abort()
			this.#pending?.resolve({ superseded: true })
			let resolve
			const promise = new Promise((r) => (resolve = r))
			this.#pending = { url, options, resolve }
			return promise
		}
		return this.#queue(() => this.#perform(url, options))
	}

	context(to, options = {}) {
		const { trigger = 'api', direction = null, state = null, initial = false } = options
		const history = options.history ?? (options.replace ? 'replace' : 'push')
		return { app: this.app, router: this, from: this.app.route, to, trigger, history, direction, state, initial, template: null }
	}

	async leave(ctx) {
		const { app } = this
		const page = app.page
		await this.#hook('beforeLeave', ctx)
		if (page) await page.hide(ctx)
		await this.#hook('afterLeave', ctx)
		page?.destroy()
		app.page = null
	}

	async enter(ctx, resolved) {
		const { app } = this
		app.route = ctx.to
		const page = resolved === undefined ? await this.#createPage(ctx.to) : resolved
		if (!page || !this.isStarted) return
		page.route = ctx.to
		page.template = ctx.to.route.name ?? ctx.template ?? null
		app.page = page
		page.mount(app)
		page.template ??= page.element?.dataset?.template ?? null
		await this.#hook('beforeEnter', ctx)
		await page.show(ctx)
		await this.#hook('afterEnter', ctx)
	}

	async update(ctx) {
		const { app } = this
		app.route = ctx.to
		if (app.page) app.page.route = ctx.to
		this.#applyTitle(ctx.to)
		app.emit('route', ctx)
		await app.page?.onRoute(ctx.to, ctx.from, ctx)
	}

	async #queue(task) {
		this.#running = true
		let result
		try {
			result = await task()
		} catch (error) {
			await this.#error(error)
		} finally {
			this.#running = false
			const next = this.#pending
			this.#pending = null
			if (next) {
				if (this.isStarted) this.navigate(next.url, next.options).then(next.resolve)
				else next.resolve({ cancelled: true })
			}
		}
		return result ?? {}
	}

	async #initial(to) {
		const ctx = this.context(to, { trigger: 'initial', history: false, initial: true })
		await this.adapter.init?.(to, ctx)
		this.#applyTitle(to)
		await this.enter(ctx)
		return { to }
	}

	async #perform(url, options) {
		const to = this.match(url)
		const from = this.app.route
		if (!to) return this.#fail({ url: new URL(url, location.href).href }, new Error(`No route for ${url}`))
		const ctx = this.context(to, options)

		if (from && from.pathname === to.pathname && from.search === to.search) {
			if (from.hash === to.hash) {
				this.app.emit('same', ctx)
				return { to, same: true }
			}
			await this.adapter.commit?.(to, null, ctx)
			this.app.route = to
			if (this.app.page) this.app.page.route = to
			await this.adapter.hash?.(to, ctx)
			this.app.emit('hash', ctx)
			return { to, hash: true }
		}

		if (from && this.#reuses(from, to)) {
			await this.adapter.commit?.(to, null, ctx)
			await this.update(ctx)
			return { to }
		}

		const controller = new AbortController()
		this.#controller = controller
		const loading = this.adapter.load
			? Promise.resolve().then(() => this.adapter.load(to, { signal: controller.signal, ctx }))
			: Promise.resolve(null)
		const resolving = this.#createPage(to)
		loading.catch(() => {})
		resolving.catch(() => {})
		await this.leave(ctx)
		let loaded
		let page
		try {
			;[loaded, page] = await Promise.all([loading, resolving])
		} catch (error) {
			if (controller.signal.aborted) return { to, cancelled: true }
			return this.#fail(to, error, ctx)
		} finally {
			if (this.#controller === controller) this.#controller = null
		}
		if (controller.signal.aborted || !this.isStarted) return { to, cancelled: true }
		await this.adapter.commit?.(to, loaded, ctx)
		this.#applyTitle(to)
		await this.enter(ctx, page)
		return { to }
	}

	#reuses(from, to) {
		if (!from.route || !to.route || !this.app.page) return false
		const samePage = from.route === to.route || (from.route.page && from.route.page === to.route.page)
		if (!samePage) return false
		return to.route.reuse ?? this.adapter.reuse ?? !this.adapter.load
	}

	async #createPage(to) {
		let page = to.route.page
		if (!page) return null
		if (typeof page === 'function' && !isComponentClass(page)) {
			const loaded = await page(to)
			page = loaded?.default ?? loaded
			to.route.page = page
		}
		return isComponentClass(page) ? new page() : page
	}

	#applyTitle(to) {
		const { title } = to.route
		if (title === undefined) return
		document.title = typeof title === 'function' ? title(to) : title
	}

	async #hook(name, ctx) {
		await this.app.hooks?.[name]?.(ctx)
		this.app.emit(name, ctx)
	}

	async #fail(to, error, ctx) {
		if (this.adapter.fail) await this.adapter.fail(to, error, ctx)
		else location.assign(to.url)
		return { to, failed: true, error }
	}

	async #error(error) {
		const { app } = this
		const handled = Boolean(app.hooks?.error) || app.listenerCount('error') > 0
		try {
			if (app.hooks?.error) await app.hooks.error(error)
			app.emit('error', error)
		} catch (secondary) {
			console.error(secondary)
		}
		if (!handled) console.error(error)
	}
}
