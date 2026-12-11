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
	#running = null
	#pending = null

	constructor(app, { routes = [], adapter, locales = null } = {}) {
		this.app = app
		this.routes = routes
		this.locales = locales
		this.adapter = adapter ?? staticRouter()
		this.#compiled = compileRoutes(routes)
		this.isStarted = false
	}

	get isNavigating() {
		return this.#running !== null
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
		if (!to) return
		await this.#queue(() => this.#initial(to))
	}

	destroy() {
		this.isStarted = false
		this.#pending?.resolve({ superseded: true })
		this.#pending = null
		this.adapter.destroy?.()
	}

	go(url, options = {}) {
		if (this.adapter.go) return this.adapter.go(url, options, this)
		return this.navigate(url, options)
	}

	navigate(url, options = {}) {
		if (this.#running) {
			this.#pending?.resolve({ superseded: true })
			let resolve
			const promise = new Promise((r) => (resolve = r))
			this.#pending = { url, options, resolve }
			return promise
		}
		return this.#queue(() => this.#perform(url, options))
	}

	context(to, { trigger = 'api', history = 'push', direction = null, state = null, initial = false } = {}) {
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

	async enter(ctx) {
		const { app } = this
		const page = await this.#createPage(ctx)
		app.route = ctx.to
		if (!page) return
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
		let result
		const run = (async () => {
			try {
				result = await task()
			} catch (error) {
				await this.#error(error)
			}
		})()
		this.#running = run
		await run
		this.#running = null
		const next = this.#pending
		this.#pending = null
		if (next && this.isStarted) {
			this.navigate(next.url, next.options).then(next.resolve)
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
		const loading = this.adapter.load
			? Promise.resolve().then(() => this.adapter.load(to, { signal: controller.signal, ctx }))
			: Promise.resolve(null)
		loading.catch(() => {})
		await this.leave(ctx)
		let loaded
		try {
			loaded = await loading
		} catch (error) {
			return this.#fail(to, error, ctx)
		}
		await this.adapter.commit?.(to, loaded, ctx)
		this.#applyTitle(to)
		await this.enter(ctx)
		return { to }
	}

	#reuses(from, to) {
		if (!from.route || !to.route) return false
		const samePage = from.route === to.route || (from.route.page && from.route.page === to.route.page)
		if (!samePage) return false
		return to.route.reuse ?? this.adapter.reuse ?? !this.adapter.load
	}

	async #createPage(ctx) {
		let page = ctx.to.route.page
		if (!page) return null
		if (typeof page === 'function' && !isComponentClass(page)) {
			const loaded = await page(ctx)
			page = loaded?.default ?? loaded
			ctx.to.route.page = page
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
		const handled = this.app.hooks?.error || this.app.listenerCount('error') > 0
		if (this.app.hooks?.error) await this.app.hooks.error(error)
		this.app.emit('error', error)
		if (!handled) console.error(error)
	}
}
