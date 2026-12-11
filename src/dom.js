const isNodeList = (value) =>
	(typeof NodeList !== 'undefined' && value instanceof NodeList) ||
	(typeof HTMLCollection !== 'undefined' && value instanceof HTMLCollection)

export function resolveElement(selector, root = document) {
	if (!selector) return null
	if (selector instanceof Element) return selector
	if (typeof selector === 'string') return root.querySelector(selector)
	return null
}

export function resolveElements(spec, root) {
	if (spec == null) return null
	if (spec instanceof Element || isNodeList(spec)) return spec
	if (typeof spec === 'string') {
		if (!root) return null
		const found = root.querySelectorAll(spec)
		if (found.length === 0) return null
		if (found.length === 1) return found[0]
		return found
	}
	if (Array.isArray(spec)) return spec.map((entry) => resolveElements(entry, root))
	if (typeof spec === 'object') {
		const out = {}
		for (const [key, entry] of Object.entries(spec)) out[key] = resolveElements(entry, root)
		return out
	}
	return null
}
