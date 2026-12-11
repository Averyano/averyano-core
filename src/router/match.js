const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function compilePath(path) {
	if (path === '*') return { regex: /^(.*)$/, keys: ['wildcard'] }
	const keys = []
	let pattern = ''
	for (const segment of path.split('/').filter(Boolean)) {
		if (segment === '*') {
			keys.push('wildcard')
			pattern += '(?:/(.*))?'
		} else if (segment.startsWith(':')) {
			const optional = segment.endsWith('?')
			keys.push(segment.slice(1, optional ? -1 : undefined))
			pattern += optional ? '(?:/([^/]+))?' : '/([^/]+)'
		} else {
			pattern += '/' + escape(encodeURI(segment))
		}
	}
	return { regex: new RegExp(`^${pattern}/?$`), keys }
}

export function compileRoutes(routes = []) {
	return routes.map((route) => {
		const paths = Array.isArray(route.path) ? route.path : [route.path]
		return { route, patterns: paths.map(compilePath) }
	})
}

const decode = (value) => {
	try {
		return decodeURIComponent(value)
	} catch {
		return value
	}
}

export function splitLocale(pathname, locales) {
	if (!locales?.codes?.length) return { locale: null, path: pathname }
	const [, first, rest = ''] = pathname.match(/^\/([^/]+)(\/.*)?$/) ?? []
	if (first && locales.codes.includes(first)) return { locale: first, path: rest || '/' }
	return { locale: locales.fallback ?? null, path: pathname }
}

export function localize(path, locale, locales) {
	if (!locale || !locales?.codes?.length) return path
	const { path: bare } = splitLocale(path, locales)
	if (locale === locales.fallback && !locales.prefixFallback) return bare
	return `/${locale}${bare === '/' ? '' : bare}`
}

export function matchUrl(input, compiled, { locales, base = location.href } = {}) {
	const url = new URL(input, base)
	if (url.origin !== new URL(base).origin) return null
	const { locale, path } = splitLocale(url.pathname, locales)
	for (const { route, patterns } of compiled) {
		for (const { regex, keys } of patterns) {
			const found = regex.exec(path)
			if (!found) continue
			const params = {}
			keys.forEach((key, i) => {
				if (found[i + 1] !== undefined) params[key] = decode(found[i + 1])
			})
			return {
				url: url.href,
				pathname: url.pathname,
				path,
				params,
				query: Object.fromEntries(url.searchParams),
				search: url.search,
				hash: url.hash,
				locale,
				route,
				name: route.name ?? null,
			}
		}
	}
	return null
}
