import { Component } from '../Component.js'

const defaultLoadImage = (url) =>
	new Promise((resolve) => {
		const image = new Image()
		image.onload = image.onerror = () => resolve(image)
		image.src = url
	})

const sourceOf = (el) => el.getAttribute('data-pre-webp') || el.getAttribute('data-pre')

export class Preloader extends Component {
	constructor({ element = '.preloader', selector = '[data-pre]', minDuration = 0, loadImage = defaultLoadImage } = {}) {
		super({ element })
		this.assets = selector
		this.minDuration = minDuration
		this.loadImage = loadImage
		this.progress = 0
		this.isLoading = false
	}

	async load(root = document) {
		const targets = [...root.querySelectorAll(this.assets)].filter((el) => sourceOf(el))
		const started = performance.now()
		this.isLoading = true
		let done = 0
		this.#report(targets.length ? 0 : 1)
		await Promise.all(
			targets.map(async (el) => {
				const url = sourceOf(el)
				await this.loadImage(url)
				if (el.tagName === 'IMG') el.src = url
				else el.style.backgroundImage = `url("${url}")`
				el.removeAttribute('data-pre')
				el.removeAttribute('data-pre-webp')
				done += 1
				this.#report(done / targets.length)
			}),
		)
		const wait = this.minDuration - (performance.now() - started)
		if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
		this.isLoading = false
		this.emit('complete', targets.length)
		this.$emit('preloader:complete', targets.length)
		return targets.length
	}

	#report(progress) {
		this.progress = progress
		if (this.element) {
			this.element.style.setProperty('--progress', String(progress))
			this.element.dataset.progress = String(Math.round(progress * 100))
		}
		this.emit('progress', progress)
		this.$emit('preloader:progress', progress)
	}
}
