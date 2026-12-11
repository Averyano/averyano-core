import { App, Component, Page } from '@averyano/core'
import { fetchRouter } from '@averyano/core/router/fetch'

const hueFor = (path) => [...path].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360

class Orb extends Component {
	constructor() {
		super({ element: '.orb' })
		this.hue = 220
		this.targetHue = 220
		this.frames = 0
	}

	create() {
		this.context = this.element.getContext('2d')
		this.$on('afterEnter', ({ to }) => {
			this.targetHue = hueFor(to.path)
		})
	}

	onResize({ width, height, dpr }) {
		this.width = width
		this.height = height
		this.element.width = width * dpr
		this.element.height = height * dpr
		this.context.setTransform(dpr, 0, 0, dpr, 0, 0)
	}

	update({ time, delta }) {
		this.frames += 1
		this.hue += (this.targetHue - this.hue) * Math.min(1, delta * 4)
		const { context, width, height } = this
		context.clearRect(0, 0, width, height)
		const x = width * (0.5 + Math.cos(time * 0.4) * 0.25)
		const y = height * (0.55 + Math.sin(time * 0.7) * 0.15)
		const gradient = context.createRadialGradient(x, y, 0, x, y, Math.min(width, height) * 0.35)
		gradient.addColorStop(0, `hsla(${this.hue}, 80%, 60%, 0.55)`)
		gradient.addColorStop(1, 'hsla(0, 0%, 0%, 0)')
		context.fillStyle = gradient
		context.fillRect(0, 0, width, height)
	}
}

class FadePage extends Page {
	constructor(options = {}) {
		super({ element: '.content', ...options })
	}

	async show(ctx) {
		if (ctx.initial) return
		await this.element.animate(
			[
				{ opacity: 0, transform: 'translateY(12px)' },
				{ opacity: 1, transform: 'none' },
			],
			{ duration: 320, easing: 'ease-out' },
		).finished
	}

	async hide() {
		await this.element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished
	}
}

class Home extends FadePage {
	constructor() {
		super({ elements: { counter: '.counter', count: '.counter span' } })
		this.count = 0
	}

	addEventListeners() {
		this.listen(this.elements.counter, 'click', () => {
			this.count += 1
			this.elements.count.textContent = String(this.count)
		})
	}
}

const app = new App({
	router: fetchRouter(),
	components: [Orb],
	routes: [
		{ path: '/', page: Home },
		{ path: '/about', page: FadePage },
		{ path: '/cases/:id', page: FadePage },
	],
})

window.__app = app
app.start()
