import { App, Page } from '@averyano/core'
import { historyRouter } from '@averyano/core/router/history'

const DURATION = 400

class States extends Page {
	constructor() {
		super({ element: '.stage', elements: { slots: '.slot', status: '.status' } })
		this.transitions = 0
	}

	create() {
		this.place(this.route.params.id ?? null, false)
	}

	async onRoute(to, from, ctx) {
		this.transitions += 1
		this.elements.status.textContent = `${ctx.trigger} ${ctx.direction ?? ''} → ${to.params.id ?? 'all'}`
		await this.place(to.params.id ?? null, true)
	}

	place(openId, animate) {
		const slots = [...this.elements.slots]
		const animations = slots.map((slot, i) => {
			const open = slot.dataset.id === openId
			slot.classList.toggle('is-open', open)
			const x = openId ? (open ? 240 : -400) : 40 + i * 160
			const y = openId ? (open ? 80 : 40 + i * 140) : 120
			const frame = { transform: `translate(${x}px, ${y}px) scale(${open ? 1.6 : 1})` }
			if (!animate) {
				slot.style.transform = frame.transform
				return null
			}
			const animation = slot.animate([{ transform: getComputedStyle(slot).transform }, frame], {
				duration: DURATION,
				easing: 'cubic-bezier(.6,0,.2,1)',
				fill: 'forwards',
			})
			return animation.finished.then(() => {
				slot.style.transform = frame.transform
				animation.cancel()
			})
		})
		return Promise.all(animations)
	}
}

const app = new App({
	router: historyRouter(),
	routes: [
		{
			path: '/states/:id?',
			page: States,
			title: (to) => (to.params.id ? `State ${to.params.id.toUpperCase()} · Avery example` : 'States · Avery example'),
		},
	],
})

window.__app = app
app.start()
