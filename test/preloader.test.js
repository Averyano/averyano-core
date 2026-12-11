import { describe, test, expect, vi, beforeEach } from 'vitest'
import { App, Preloader } from '../src/index.js'

const deferred = () => {
	let resolve
	const promise = new Promise((r) => (resolve = r))
	return { promise, resolve }
}

beforeEach(() => {
	document.body.innerHTML = `
		<div class="preloader"></div>
		<main class="content">
			<img data-pre="/a.jpg" data-pre-webp="/a.webp" alt="">
			<div class="bg" data-pre="/b.jpg"></div>
			<img src="/c.jpg" alt="">
		</main>`
})

describe('Preloader', () => {
	test('loads every [data-pre], prefers webp, sets src / background and reports progress', async () => {
		const gates = { '/a.webp': deferred(), '/b.jpg': deferred() }
		const loadImage = vi.fn((url) => gates[url].promise)
		const app = new App({ ticker: false })
		await app.start()
		const preloader = app.add(new Preloader({ loadImage }))
		const seen = []
		preloader.on('progress', (p) => seen.push(p))
		const bus = vi.fn()
		app.on('preloader:complete', bus)
		const done = preloader.load(document.querySelector('.content'))
		expect(loadImage.mock.calls.map(([url]) => url)).toEqual(['/a.webp', '/b.jpg'])
		gates['/a.webp'].resolve()
		await Promise.resolve()
		await Promise.resolve()
		expect(preloader.progress).toBe(0.5)
		expect(document.querySelector('.preloader').dataset.progress).toBe('50')
		gates['/b.jpg'].resolve()
		expect(await done).toBe(2)
		expect(seen).toEqual([0, 0.5, 1])
		expect(document.querySelector('img').getAttribute('src')).toBe('/a.webp')
		expect(document.querySelector('.bg').style.backgroundImage).toContain('/b.jpg')
		expect(document.querySelectorAll('[data-pre]')).toHaveLength(0)
		expect(document.querySelector('.preloader').style.getPropertyValue('--progress')).toBe('1')
		expect(bus).toHaveBeenCalledWith(2)
		app.destroy()
	})

	test('nothing to load completes at once with progress 1', async () => {
		document.body.innerHTML = '<div class="preloader"></div>'
		const preloader = new Preloader({ loadImage: vi.fn() }).mount()
		const complete = vi.fn()
		preloader.on('complete', complete)
		expect(await preloader.load()).toBe(0)
		expect(preloader.progress).toBe(1)
		expect(complete).toHaveBeenCalledWith(0)
	})

	test('minDuration holds completion', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout'] })
		const preloader = new Preloader({ minDuration: 500, loadImage: async () => {} }).mount()
		let finished = false
		preloader.load().then(() => (finished = true))
		await vi.advanceTimersByTimeAsync(400)
		expect(finished).toBe(false)
		await vi.advanceTimersByTimeAsync(200)
		expect(finished).toBe(true)
		vi.useRealTimers()
	})
})
