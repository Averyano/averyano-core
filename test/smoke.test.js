import { test, expect } from 'vitest'
import * as core from '../src/index.js'

test('package entry loads', () => {
	expect(core).toBeTypeOf('object')
})
