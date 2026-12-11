export class Emitter {
	#events = new Map()

	on(name, fn) {
		if (typeof fn !== 'function') throw new TypeError(`Emitter.on("${name}") needs a function`)
		let set = this.#events.get(name)
		if (!set) this.#events.set(name, (set = new Set()))
		set.add(fn)
		return () => this.off(name, fn)
	}

	once(name, fn) {
		const off = this.on(name, (...args) => {
			off()
			fn(...args)
		})
		return off
	}

	off(name, fn) {
		const set = this.#events.get(name)
		if (!set) return
		set.delete(fn)
		if (set.size === 0) this.#events.delete(name)
	}

	emit(name, ...args) {
		const set = this.#events.get(name)
		if (!set) return false
		for (const fn of [...set]) if (set.has(fn)) fn(...args)
		return true
	}

	listenerCount(name) {
		if (name === undefined) {
			let total = 0
			for (const set of this.#events.values()) total += set.size
			return total
		}
		return this.#events.get(name)?.size ?? 0
	}

	clear(name) {
		if (name === undefined) this.#events.clear()
		else this.#events.delete(name)
	}
}
