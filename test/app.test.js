import { describe, test, expect, vi, afterEach } from 'vitest'
import { App, Component, Page } from '../src/index.js'

const manualTicker = () => {
	const fns = new Set()
	return { add: (fn) => fns.add(fn), remove: (fn) => fns.delete(fn), size: () => fns.size }
}

let app
afterEach(() => app?.destroy())

describe('App', () => {
	test('start mounts persistent components (classes and instances) with the app', async () => {
		class A extends Component {}
		const b = new Component()
		app = new App({ components: [A, b], ticker: false })
		expect(b.isMounted).toBe(false)
		await app.start()
		const [a] = app.children
		expect(a).toBeInstanceOf(A)
		expect(a.app).toBe(app)
		expect(b.isMounted).toBe(true)
	})

	test('start is idempotent and emits start', async () => {
		app = new App({ ticker: false })
		const fn = vi.fn()
		app.on('start', fn)
		await app.start()
		await app.start()
		expect(fn).toHaveBeenCalledTimes(1)
	})

	test('tick calls update on components that define it, with delta in seconds', async () => {
		const frames = []
		class Moving extends Component {
			update(frame) {
				frames.push({ ...frame })
			}
		}
		class Still extends Component {}
		app = new App({ components: [Moving, Still], ticker: false })
		await app.start()
		app.tick(1000)
		app.tick(1016)
		expect(frames).toHaveLength(2)
		expect(frames[0].delta).toBe(0)
		expect(frames[1].delta).toBeCloseTo(0.016)
		expect(frames[1].time).toBeCloseTo(0.016)
	})

	test('delta never goes negative and is capped by maxDelta', async () => {
		const deltas = []
		class C extends Component {
			update({ delta }) {
				deltas.push(delta)
			}
		}
		app = new App({ components: [C], ticker: false, maxDelta: 0.05 })
		await app.start()
		app.tick(1000)
		app.tick(990)
		app.tick(5000)
		expect(deltas[1]).toBe(0)
		expect(deltas[2]).toBe(0.05)
	})

	test('updates reach nested children and the page', async () => {
		const seen = []
		class Leaf extends Component {
			update() {
				seen.push('leaf')
			}
		}
		class Holder extends Component {
			create() {
				this.add(Leaf)
			}
		}
		class P extends Page {
			update() {
				seen.push('page')
			}
		}
		app = new App({ components: [Holder], ticker: false })
		await app.start()
		app.page = new P().mount(app)
		app.tick(0)
		expect(seen).toEqual(['leaf', 'page'])
	})

	test('with a running ticker the first frame advances by the time since start', async () => {
		const deltas = []
		class C extends Component {
			update({ delta }) {
				deltas.push(delta)
			}
		}
		const ticker = manualTicker()
		app = new App({ components: [C], ticker, maxDelta: 0.05 })
		const started = performance.now()
		await app.start()
		app.tick(started + 30)
		expect(deltas[0]).toBeGreaterThan(0)
		expect(deltas[0]).toBeLessThanOrEqual(0.05)
	})

	test('a custom ticker is used and released on destroy', async () => {
		const ticker = manualTicker()
		app = new App({ ticker })
		await app.start()
		expect(ticker.size()).toBe(1)
		app.destroy()
		expect(ticker.size()).toBe(0)
	})

	test('raf ticker drives updates', async () => {
		const update = vi.fn()
		class C extends Component {
			update = update
		}
		app = new App({ components: [C] })
		await app.start()
		await new Promise((r) => setTimeout(r, 60))
		expect(update.mock.calls.length).toBeGreaterThan(0)
		app.destroy()
		const count = update.mock.calls.length
		await new Promise((r) => setTimeout(r, 60))
		expect(update.mock.calls.length).toBe(count)
	})

	test('window resize is coalesced and passed down with the viewport', async () => {
		const onResize = vi.fn()
		const busResize = vi.fn()
		class C extends Component {
			onResize = onResize
		}
		app = new App({ components: [C], ticker: false })
		await app.start()
		app.on('resize', busResize)
		onResize.mockClear()
		window.dispatchEvent(new Event('resize'))
		window.dispatchEvent(new Event('resize'))
		window.dispatchEvent(new Event('resize'))
		await new Promise((r) => setTimeout(r, 50))
		expect(onResize).toHaveBeenCalledTimes(1)
		expect(onResize.mock.calls[0][0]).toMatchObject({ width: window.innerWidth, height: window.innerHeight })
		expect(busResize).toHaveBeenCalledTimes(1)
	})

	test('resize sync option calls onResize inside the event', async () => {
		const onResize = vi.fn()
		class C extends Component {
			onResize = onResize
		}
		app = new App({ components: [C], ticker: false, resize: { sync: true } })
		await app.start()
		onResize.mockClear()
		window.dispatchEvent(new Event('resize'))
		expect(onResize).toHaveBeenCalledTimes(1)
	})

	test('resize debounce option waits for quiet', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
		const onResize = vi.fn()
		class C extends Component {
			onResize = onResize
		}
		app = new App({ components: [C], ticker: false, resize: { debounce: 100 } })
		await app.start()
		onResize.mockClear()
		window.dispatchEvent(new Event('resize'))
		vi.advanceTimersByTime(50)
		window.dispatchEvent(new Event('resize'))
		vi.advanceTimersByTime(99)
		expect(onResize).not.toHaveBeenCalled()
		vi.advanceTimersByTime(1)
		expect(onResize).toHaveBeenCalledTimes(1)
		vi.useRealTimers()
	})

	test('components added after start mount at once; remove destroys', async () => {
		app = new App({ ticker: false })
		await app.start()
		const c = app.add(new Component())
		expect(c.isMounted).toBe(true)
		app.remove(c)
		expect(c.isMounted).toBe(false)
		expect(app.children.has(c)).toBe(false)
	})

	test('add rejects non-components', () => {
		app = new App({ ticker: false })
		expect(() => app.add({})).toThrow(TypeError)
	})

	test('destroy tears down everything and leaves no listeners', async () => {
		const removed = vi.fn()
		class C extends Component {
			create() {
				this.$on('x', () => {})
			}
			removeEventListeners = removed
		}
		app = new App({ components: [C], ticker: false })
		await app.start()
		const [c] = app.children
		app.destroy()
		expect(removed).toHaveBeenCalled()
		expect(c.isMounted).toBe(false)
		expect(app.children.size).toBe(0)
		expect(app.listenerCount()).toBe(0)
		const onResize = vi.spyOn(c, 'onResize')
		window.dispatchEvent(new Event('resize'))
		await new Promise((r) => setTimeout(r, 30))
		expect(onResize).not.toHaveBeenCalled()
	})
})
