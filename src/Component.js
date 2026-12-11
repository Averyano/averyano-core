import { Emitter } from './Emitter.js'
import { resolveElement, resolveElements } from './dom.js'

export class Component extends Emitter {
	#controller = null
	#cleanups = new Set()
	#pendingBus = []
	#dynamic = new WeakSet()

	constructor({ element = null, elements = {}, components } = {}) {
		super()
		this.selector = element
		this.selectorChildren = elements
		this.element = null
		this.elements = {}
		this.parent = null
		this.app = null
		this.children = new Set()
		this.isMounted = false
		if (components) this.components = components
	}

	get isReady() {
		return this.isMounted
	}

	mount(parent = null) {
		if (this.isMounted) return this
		this.parent = parent
		this.app = parent?.app ?? null
		this.query()
		this.#addDeclared()
		this.isMounted = true
		this.#bindPendingBus()
		for (const child of [...this.children]) child.mount(this)
		this.create()
		this.addEventListeners()
		if (this.app?.viewport) this.onResize(this.app.viewport)
		return this
	}

	destroy() {
		if (!this.isMounted) return
		this.isMounted = false
		for (const child of [...this.children].reverse()) child.destroy()
		this.removeEventListeners()
		this.#controller?.abort()
		this.#controller = null
		const cleanups = [...this.#cleanups].reverse()
		this.#cleanups.clear()
		for (const fn of cleanups) {
			try {
				fn()
			} catch (error) {
				console.error(error)
			}
		}
		if (this.parent instanceof Component) this.parent.#detach(this)
		else this.parent?.children?.delete?.(this)
		this.parent = null
		this.app = null
	}

	create() {}

	addEventListeners() {}

	removeEventListeners() {}

	onResize() {}

	get scope() {
		return this.selector ? this.element : document
	}

	query() {
		this.element = resolveElement(this.selector)
		this.elements = resolveElements(this.selectorChildren, this.scope)
		return this
	}

	refresh() {
		return this.query()
	}

	$(selector) {
		return this.scope?.querySelector(selector) ?? null
	}

	$$(selector) {
		return this.scope ? [...this.scope.querySelectorAll(selector)] : []
	}

	add(child) {
		const component = typeof child === 'function' ? new child() : child
		if (component.parent && component.parent !== this) component.parent.remove(component)
		else if (component.isMounted && component.parent !== this) component.destroy()
		this.children.add(component)
		if (this.isMounted) {
			this.#dynamic.add(component)
			component.mount(this)
		}
		return component
	}

	remove(child) {
		if (!this.children.has(child)) return
		if (child.isMounted) child.destroy()
		this.children.delete(child)
		this.#dynamic.delete(child)
	}

	walk(fn) {
		fn(this)
		for (const child of this.children) if (child.isMounted) child.walk(fn)
	}

	listen(target, type, fn, options = {}) {
		if (!this.isMounted) return () => {}
		const targets = typeof target?.addEventListener === 'function' ? [target] : [...(target ?? [])]
		this.#controller ??= new AbortController()
		const opts = typeof options === 'boolean' ? { capture: options } : options
		for (const t of targets) t.addEventListener(type, fn, { ...opts, signal: this.#controller.signal })
		return () => {
			for (const t of targets) t.removeEventListener(type, fn, opts)
		}
	}

	onCleanup(fn) {
		if (!this.isMounted) {
			fn()
			return fn
		}
		this.#cleanups.add(fn)
		return fn
	}

	$on(name, fn) {
		if (this.app) {
			const unsubscribe = this.app.on(name, fn)
			const off = () => {
				this.#cleanups.delete(off)
				unsubscribe()
			}
			this.#cleanups.add(off)
			return off
		}
		const pending = { name, fn, off: null }
		this.#pendingBus.push(pending)
		return () => {
			const i = this.#pendingBus.indexOf(pending)
			if (i >= 0) this.#pendingBus.splice(i, 1)
			pending.off?.()
		}
	}

	$once(name, fn) {
		const off = this.$on(name, (...args) => {
			off()
			fn(...args)
		})
		return off
	}

	$emit(name, ...args) {
		return this.app ? this.app.emit(name, ...args) : false
	}

	#bindPendingBus() {
		if (!this.app) return
		for (const pending of this.#pendingBus) {
			pending.off = this.app.on(pending.name, pending.fn)
			this.#cleanups.add(pending.off)
		}
	}

	#detach(child) {
		if (this.isMounted || this.#dynamic.has(child)) {
			this.children.delete(child)
			this.#dynamic.delete(child)
		}
	}

	#addDeclared() {
		const declared = this.components
		if (!declared || typeof declared !== 'object') return
		for (const [key, value] of Object.entries(declared)) {
			if (typeof value === 'function' && value.prototype instanceof Component) declared[key] = this.add(value)
			else if (value instanceof Component) this.add(value)
		}
	}
}
