import { Emitter } from './Emitter.js'
import { Component } from './Component.js'
import { Router } from './router/Router.js'

const rafTicker = {
	add(fn) {
		let id = 0
		const loop = (now) => {
			id = requestAnimationFrame(loop)
			fn(now)
		}
		id = requestAnimationFrame(loop)
		this.stops.set(fn, () => cancelAnimationFrame(id))
	},
	remove(fn) {
		this.stops.get(fn)?.()
		this.stops.delete(fn)
	},
}

const createRafTicker = () => ({ ...rafTicker, stops: new Map() })

export class App extends Emitter {
	#ticker = null
	#lastTime = null
	#resizeQueued = false
	#resizeTimer = 0
	#controller = null
	#tick = () => this.tick(performance.now())
	#pendingComponents = []

	constructor({
		routes = [],
		router = null,
		locales = null,
		components = [],
		ticker = 'raf',
		maxDelta = 0.1,
		resize = {},
		hooks = {},
		...rest
	} = {}) {
		super()
		this.options = { ticker, maxDelta, resize, hooks, ...rest }
		this.hooks = hooks
		this.children = new Set()
		this.page = null
		this.route = null
		this.viewport = App.measure()
		this.frame = { time: 0, delta: 0, now: 0 }
		this.isStarted = false
		this.isDestroyed = false
		this.#pendingComponents = components
		this.router = new Router(this, { routes, adapter: router, locales })
	}

	get app() {
		return this
	}

	static measure() {
		return {
			width: window.innerWidth,
			height: window.innerHeight,
			dpr: window.devicePixelRatio || 1,
		}
	}

	async start() {
		if (this.isDestroyed) throw new Error('App was destroyed; create a new App to start again')
		if (this.isStarted) return this
		this.isStarted = true
		this.#controller = new AbortController()
		this.viewport = App.measure()
		for (const component of this.#pendingComponents) this.add(component)
		this.#pendingComponents = []
		window.addEventListener('resize', () => this.#queueResize(), { signal: this.#controller.signal })
		this.#startTicker()
		await this.router.start()
		this.emit('start', this)
		return this
	}

	go(url, options) {
		return this.router.go(url, options)
	}

	match(url) {
		return this.router.match(url)
	}

	add(component) {
		const instance = typeof component === 'function' ? new component() : component
		if (!(instance instanceof Component)) throw new TypeError('App.add needs a Component')
		this.children.add(instance)
		if (this.isStarted) instance.mount(this)
		return instance
	}

	remove(component) {
		if (!this.children.has(component)) return
		component.destroy()
		this.children.delete(component)
	}

	walk(fn) {
		for (const child of this.children) if (child.isMounted) child.walk(fn)
		if (this.page?.isMounted) this.page.walk(fn)
	}

	tick(now) {
		if (this.#lastTime === null) {
			this.#lastTime = now
		}
		const delta = Math.min(Math.max((now - this.#lastTime) / 1000, 0), this.options.maxDelta)
		this.#lastTime = Math.max(now, this.#lastTime)
		const frame = this.frame
		frame.delta = delta
		frame.time += delta
		frame.now = now
		this.walk((component) => {
			if (typeof component.update === 'function') component.update(frame)
		})
	}

	resize() {
		this.viewport = App.measure()
		this.walk((component) => component.onResize(this.viewport))
		this.emit('resize', this.viewport)
	}

	destroy() {
		if (!this.isStarted) return
		this.#stopTicker()
		this.#controller?.abort()
		clearTimeout(this.#resizeTimer)
		this.router.destroy()
		this.page?.destroy()
		this.page = null
		for (const child of [...this.children].reverse()) this.remove(child)
		this.isStarted = false
		this.isDestroyed = true
		this.emit('destroy', this)
		this.clear()
	}

	#queueResize() {
		if (this.options.resize.sync) return this.resize()
		const wait = this.options.resize.debounce ?? 0
		if (wait > 0) {
			clearTimeout(this.#resizeTimer)
			this.#resizeTimer = setTimeout(() => this.resize(), wait)
			return
		}
		if (this.#resizeQueued) return
		this.#resizeQueued = true
		requestAnimationFrame(() => {
			this.#resizeQueued = false
			if (this.isStarted) this.resize()
		})
	}

	#startTicker() {
		const { ticker } = this.options
		if (!ticker) return
		this.#ticker = ticker === 'raf' ? createRafTicker() : ticker
		this.#lastTime = performance.now()
		this.#ticker.add(this.#tick)
	}

	#stopTicker() {
		this.#ticker?.remove(this.#tick)
		this.#ticker = null
	}
}
