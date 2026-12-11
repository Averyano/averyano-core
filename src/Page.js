import { Component } from './Component.js'

export class Page extends Component {
	constructor(options) {
		super(options)
		this.route = null
		this.template = null
	}

	async show() {}

	async hide() {}

	async onRoute() {}
}
