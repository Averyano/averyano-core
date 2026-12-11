import { describe, test, expect, vi, beforeEach } from 'vitest'
import { Component } from '../src/Component.js'
import { Emitter } from '../src/Emitter.js'

class Host extends Emitter {
	viewport = { width: 800, height: 600, dpr: 1 }
	get app() {
		return this
	}
}

beforeEach(() => {
	document.body.innerHTML = `
		<section class="card">
			<h2 class="title">T</h2>
			<button class="btn">a</button><button class="btn">b</button>
			<div class="inner"><span class="label">L</span></div>
		</section>
		<p class="outside">O</p>`
})

describe('Component query', () => {
	test('resolves element and child selectors on mount, not in the constructor', () => {
		const c = new Component({ element: '.card', elements: { title: '.title', btns: '.btn', none: '.nope' } })
		expect(c.element).toBe(null)
		c.mount()
		expect(c.element.classList.contains('card')).toBe(true)
		expect(c.elements.title.textContent).toBe('T')
		expect(c.elements.btns.length).toBe(2)
		expect(c.elements.none).toBe(null)
	})

	test('nested objects keep their own keys, arrays map in order', () => {
		const c = new Component({
			element: '.card',
			elements: { group: { label: '.label', title: '.title' }, list: ['.title', '.label'] },
		}).mount()
		expect(c.elements.group.label.textContent).toBe('L')
		expect(c.elements.group.title.textContent).toBe('T')
		expect(c.elements.list.map((el) => el.textContent)).toEqual(['T', 'L'])
	})

	test('queries the document when there is no root element', () => {
		const c = new Component({ elements: { outside: '.outside' } }).mount()
		expect(c.elements.outside.textContent).toBe('O')
	})

	test('a missing root element gives empty results instead of document matches', () => {
		const c = new Component({ element: '.missing', elements: { title: '.title' } }).mount()
		expect(c.element).toBe(null)
		expect(c.elements.title).toBe(null)
		expect(c.$('.title')).toBe(null)
		expect(c.$$('.btn')).toEqual([])
	})

	test('child queries are scoped to the root element', () => {
		const c = new Component({ element: '.inner', elements: { title: '.title' } }).mount()
		expect(c.elements.title).toBe(null)
	})

	test('accepts elements and node lists as given', () => {
		const el = document.querySelector('.outside')
		const list = document.querySelectorAll('.btn')
		const c = new Component({ element: el, elements: { list } }).mount()
		expect(c.element).toBe(el)
		expect(c.elements.list).toBe(list)
	})

	test('$ and $$ query inside the root', () => {
		const c = new Component({ element: '.card' }).mount()
		expect(c.$('.label').textContent).toBe('L')
		expect(c.$$('.btn')).toHaveLength(2)
	})

	test('refresh re-queries after DOM changes', () => {
		const c = new Component({ element: '.card', elements: { extra: '.extra' } }).mount()
		expect(c.elements.extra).toBe(null)
		c.element.insertAdjacentHTML('beforeend', '<i class="extra"></i>')
		c.refresh()
		expect(c.elements.extra).not.toBe(null)
	})
})

describe('Component lifecycle', () => {
	test('mount runs create, addEventListeners, onResize in order with the viewport', () => {
		const calls = []
		class C extends Component {
			create() {
				calls.push('create')
			}
			addEventListeners() {
				calls.push('listeners')
			}
			onResize(v) {
				calls.push(['resize', v.width])
			}
		}
		const host = new Host()
		const c = new C().mount(host)
		expect(calls).toEqual(['create', 'listeners', ['resize', 800]])
		expect(c.isMounted).toBe(true)
		expect(c.isReady).toBe(true)
		expect(c.app).toBe(host)
	})

	test('mount and destroy are idempotent', () => {
		const create = vi.fn()
		const removed = vi.fn()
		class C extends Component {
			create = create
			removeEventListeners = removed
		}
		const c = new C()
		c.mount()
		c.mount()
		c.destroy()
		c.destroy()
		expect(create).toHaveBeenCalledTimes(1)
		expect(removed).toHaveBeenCalledTimes(1)
	})

	test('destroy calls removeEventListeners and the cleanups in reverse order', () => {
		const calls = []
		class C extends Component {
			create() {
				this.onCleanup(() => calls.push('first'))
				this.onCleanup(() => calls.push('second'))
			}
			removeEventListeners() {
				calls.push('remove')
			}
		}
		const c = new C().mount()
		c.destroy()
		expect(calls).toEqual(['remove', 'second', 'first'])
	})

	test('a failing cleanup does not stop the others', () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
		const after = vi.fn()
		const c = new Component().mount()
		c.onCleanup(after)
		c.onCleanup(() => {
			throw new Error('boom')
		})
		c.destroy()
		expect(after).toHaveBeenCalled()
		expect(spy).toHaveBeenCalled()
		spy.mockRestore()
	})

	test('a destroyed component mounts again and re-runs create', () => {
		const create = vi.fn()
		class C extends Component {
			create = create
		}
		const c = new C()
		c.mount()
		c.destroy()
		c.mount()
		expect(create).toHaveBeenCalledTimes(2)
		expect(c.isMounted).toBe(true)
	})
})

describe('Component children', () => {
	test('declared components mount before the parent create, classes are instantiated', () => {
		const order = []
		class Child extends Component {
			create() {
				order.push('child')
			}
		}
		class Parent extends Component {
			constructor() {
				super()
				this.components = { a: Child, b: new Child() }
			}
			create() {
				order.push(this.components.a instanceof Child ? 'parent sees instance' : 'parent sees class')
			}
		}
		const p = new Parent().mount(new Host())
		expect(order).toEqual(['child', 'child', 'parent sees instance'])
		expect(p.components.a.parent).toBe(p)
		expect(p.components.a.app).toBe(p.app)
	})

	test('children added in create mount at once, destroy runs children first in reverse', () => {
		const order = []
		const make = (name) =>
			new (class extends Component {
				destroy() {
					if (this.isMounted) order.push(name)
					super.destroy()
				}
			})()
		class Parent extends Component {
			create() {
				this.a = this.add(make('a'))
				this.b = this.add(make('b'))
			}
			removeEventListeners() {
				order.push('parent')
			}
		}
		const p = new Parent().mount()
		expect(p.a.isMounted).toBe(true)
		p.destroy()
		expect(order).toEqual(['b', 'a', 'parent'])
		expect(p.children.size).toBe(0)
	})

	test('declared children come back on remount', () => {
		class Child extends Component {}
		class Parent extends Component {
			constructor() {
				super({ components: { c: new Child() } })
			}
		}
		const p = new Parent().mount()
		p.destroy()
		expect(p.components.c.isMounted).toBe(false)
		p.mount()
		expect(p.components.c.isMounted).toBe(true)
		expect(p.children.size).toBe(1)
	})

	test('add before mount waits for the parent, remove destroys', () => {
		const p = new Component()
		const c = p.add(new Component())
		expect(c.isMounted).toBe(false)
		p.mount()
		expect(c.isMounted).toBe(true)
		p.remove(c)
		expect(c.isMounted).toBe(false)
		expect(p.children.has(c)).toBe(false)
	})

	test('moving a child to another parent detaches it from the first', () => {
		const a = new Component().mount()
		const b = new Component().mount()
		const c = a.add(new Component())
		b.add(c)
		expect(a.children.has(c)).toBe(false)
		expect(c.parent).toBe(b)
		expect(c.isMounted).toBe(true)
	})

	test('adding a standalone mounted component remounts it under the parent', () => {
		const host = new Host()
		const p = new Component().mount(host)
		const c = new Component().mount()
		p.add(c)
		expect(c.parent).toBe(p)
		expect(c.app).toBe(host)
	})

	test('walk visits mounted components parent first', () => {
		const p = new Component().mount()
		const a = p.add(new Component())
		const b = a.add(new Component())
		const seen = []
		p.walk((c) => seen.push(c))
		expect(seen).toEqual([p, a, b])
	})
})

describe('Component cleanup helpers', () => {
	test('listen is removed on destroy', () => {
		const c = new Component().mount()
		const fn = vi.fn()
		const btn = document.querySelector('.btn')
		c.listen(btn, 'click', fn)
		btn.click()
		c.destroy()
		btn.click()
		expect(fn).toHaveBeenCalledTimes(1)
	})

	test('listen accepts node lists and returns its own off', () => {
		const c = new Component().mount()
		const fn = vi.fn()
		const off = c.listen(document.querySelectorAll('.btn'), 'click', fn)
		for (const b of document.querySelectorAll('.btn')) b.click()
		off()
		for (const b of document.querySelectorAll('.btn')) b.click()
		expect(fn).toHaveBeenCalledTimes(2)
	})

	test('listen works again after a remount', () => {
		const fn = vi.fn()
		class C extends Component {
			addEventListeners() {
				this.listen(window, 'x-test', fn)
			}
		}
		const c = new C().mount()
		c.destroy()
		c.mount()
		window.dispatchEvent(new Event('x-test'))
		expect(fn).toHaveBeenCalledTimes(1)
	})

	test('$on listens on the app bus and is removed on destroy', () => {
		const host = new Host()
		const fn = vi.fn()
		class C extends Component {
			create() {
				this.$on('ping', fn)
			}
		}
		const c = new C().mount(host)
		host.emit('ping', 1)
		c.destroy()
		host.emit('ping', 2)
		expect(fn).toHaveBeenCalledTimes(1)
		expect(fn).toHaveBeenCalledWith(1)
		expect(host.listenerCount()).toBe(0)
	})

	test('$on before mount binds on every mount', () => {
		const host = new Host()
		const fn = vi.fn()
		const c = new Component()
		c.$on('ping', fn)
		host.emit('ping')
		c.mount(host)
		host.emit('ping')
		c.destroy()
		host.emit('ping')
		c.mount(host)
		host.emit('ping')
		expect(fn).toHaveBeenCalledTimes(2)
	})

	test('$on off before mount cancels the pending listener', () => {
		const host = new Host()
		const fn = vi.fn()
		const c = new Component()
		const off = c.$on('ping', fn)
		off()
		c.mount(host)
		host.emit('ping')
		expect(fn).not.toHaveBeenCalled()
	})

	test('$emit reaches other components, $once fires once', () => {
		const host = new Host()
		const a = new Component().mount(host)
		const b = new Component().mount(host)
		const fn = vi.fn()
		b.$once('hello', fn)
		expect(a.$emit('hello', 'x')).toBe(true)
		a.$emit('hello', 'y')
		expect(fn).toHaveBeenCalledTimes(1)
		expect(fn).toHaveBeenCalledWith('x')
	})

	test('listen after destroy does nothing, onCleanup after destroy runs at once', () => {
		const c = new Component().mount()
		c.destroy()
		const fn = vi.fn()
		c.listen(window, 'x-late', fn)
		window.dispatchEvent(new Event('x-late'))
		expect(fn).not.toHaveBeenCalled()
		const cleanup = vi.fn()
		c.onCleanup(cleanup)
		expect(cleanup).toHaveBeenCalledTimes(1)
	})

	test('$emit without an app returns false', () => {
		expect(new Component().$emit('x')).toBe(false)
	})

	test('100 mount/destroy cycles leave no bus listeners behind', () => {
		const host = new Host()
		class C extends Component {
			create() {
				this.$on('a', () => {})
				this.$on('b', () => {})
				this.add(new (class extends Component {
					create() {
						this.$on('c', () => {})
					}
				})())
			}
		}
		const c = new C()
		for (let i = 0; i < 100; i++) {
			c.mount(host)
			c.destroy()
		}
		expect(host.listenerCount()).toBe(0)
	})
})
