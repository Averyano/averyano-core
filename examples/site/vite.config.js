import { defineConfig } from 'vite'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = import.meta.dirname
const core = resolve(root, '../../src')

const htmlEntries = (dir, out = {}) => {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name)
		if (name === 'node_modules' || name === 'dist' || name === 'src') continue
		if (statSync(full).isDirectory()) htmlEntries(full, out)
		else if (name === 'index.html') out[full.slice(root.length + 1).replace(/\/?index\.html$/, '') || 'home'] = full
	}
	return out
}

const cleanUrls = (base) => (req, res, next) => {
	const [path, query = ''] = req.url.split('?')
	if (path.includes('.') || path.startsWith('/@') || path.startsWith('/node_modules')) return next()
	const dir = base()
	const candidate = path.startsWith('/states') ? '/states/index.html' : `${path.replace(/\/$/, '')}/index.html`
	if (existsSync(join(dir, candidate))) req.url = candidate + (query ? `?${query}` : '')
	next()
}

export default defineConfig({
	root,
	appType: 'mpa',
	resolve: {
		alias: [
			{ find: '@averyano/core/router/fetch', replacement: `${core}/router/fetch.js` },
			{ find: '@averyano/core/router/history', replacement: `${core}/router/history.js` },
			{ find: '@averyano/core', replacement: `${core}/index.js` },
		],
	},
	plugins: [
		{
			name: 'clean-urls',
			configureServer(server) {
				server.middlewares.use(cleanUrls(() => root))
			},
			configurePreviewServer(server) {
				server.middlewares.use(cleanUrls(() => resolve(root, 'dist')))
			},
		},
	],
	build: {
		rolldownOptions: { input: htmlEntries(root) },
	},
})
