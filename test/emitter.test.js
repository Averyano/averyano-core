import { describe, test, expect, vi } from 'vitest'
import { Emitter } from '../src/Emitter.js'

describe('Emitter', () => {
	test('on / emit passes arguments', () => {
		const e = new Emitter()
		const fn = vi.fn()
		e.on('x', fn)
		expect(e.emit('x', 1, 2)).toBe(true)
		expect(fn).toHaveBeenCalledWith(1, 2)
	})

	test('emit without listeners returns false', () => {
		expect(new Emitter().emit('nothing')).toBe(false)
	})

	test('on returns an off function', () => {
		const e = new Emitter()
		const fn = vi.fn()
		const off = e.on('x', fn)
		off()
		e.emit('x')
		expect(fn).not.toHaveBeenCalled()
		expect(e.listenerCount()).toBe(0)
	})

	test('same function registered twice is called once', () => {
		const e = new Emitter()
		const fn = vi.fn()
		e.on('x', fn)
		e.on('x', fn)
		e.emit('x')
		expect(fn).toHaveBeenCalledTimes(1)
	})

	test('once fires a single time and can be cancelled', () => {
		const e = new Emitter()
		const a = vi.fn()
		const b = vi.fn()
		e.once('x', a)
		const off = e.once('x', b)
		off()
		e.emit('x', 'v')
		e.emit('x', 'w')
		expect(a).toHaveBeenCalledTimes(1)
		expect(a).toHaveBeenCalledWith('v')
		expect(b).not.toHaveBeenCalled()
	})

	test('removing a listener during emit does not skip others', () => {
		const e = new Emitter()
		const calls = []
		let offB
		e.on('x', () => {
			calls.push('a')
			offB()
		})
		offB = e.on('x', () => calls.push('b'))
		e.on('x', () => calls.push('c'))
		e.emit('x')
		expect(calls).toEqual(['a', 'b', 'c'])
		e.emit('x')
		expect(calls).toEqual(['a', 'b', 'c', 'a', 'c'])
	})

	test('clear by name and all', () => {
		const e = new Emitter()
		e.on('a', () => {})
		e.on('b', () => {})
		e.clear('a')
		expect(e.listenerCount('a')).toBe(0)
		expect(e.listenerCount('b')).toBe(1)
		e.clear()
		expect(e.listenerCount()).toBe(0)
	})

	test('rejects non-function listeners', () => {
		expect(() => new Emitter().on('x', null)).toThrow(TypeError)
	})
})
