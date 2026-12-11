import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { FILE_LIMIT, validateBrain } from '../src/brain.ts'
import { libraryFilename, librarySnapshot, validLibraryFile } from '../src/librarySnapshot.ts'

test('every public library file is a valid sanitized network', () => {
  const directory = new URL('../library/', import.meta.url)
  for (const file of readdirSync(directory, { withFileTypes: true })) {
    assert.ok(file.isFile() && validLibraryFile(file.name), 'Invalid library file ' + file.name)
    const bytes = readFileSync(new URL(file.name, directory))
    assert.ok(bytes.length <= FILE_LIMIT, file.name + ' exceeds the download limit')
    const source: unknown = JSON.parse(bytes.toString('utf8'))
    assert.deepEqual(source, librarySnapshot(validateBrain(source)), file.name + ' must use the public export format without training examples')
  }
})

test('public export excludes training examples and metadata outside the model schema', () => {
  const source = validateBrain(JSON.parse(readFileSync(new URL('../public/models/starter.brain.json', import.meta.url), 'utf8')))
  const brain = Object.assign(source, { custom: 'private note' })
  Object.assign(brain.networks.numeric.edges[0], { custom: 'private note' })
  const snapshot = librarySnapshot(brain)
  assert.ok(source.networks.numeric.examples.length)
  assert.ok(Object.values(snapshot.networks).every(network => !network.examples.length))
  assert.ok(!JSON.stringify(snapshot).includes('private note'))
  assert.equal(snapshot.networks.numeric.edges[0].weight, source.networks.numeric.edges[0].weight)
  assert.equal(libraryFilename('  Route (Rev 2)  '), 'route-rev-2.brain.json')
})


test('layout metadata is optional and only valid placements are exported', () => {
  const source = JSON.parse(readFileSync(new URL('../public/models/starter.brain.json', import.meta.url), 'utf8'))
  assert.equal(validateBrain(source).layouts, undefined)
  source.layouts = {
    drawing: {
      nodes: { h0: { x: 0.32, y: 0.74, note: 'private' }, h1: { x: -100, y: 1 }, h1000: { x: 0, y: 0 } },
      viewport: { x: 0.1, y: -0.1, zoom: 1.2, note: 'private' },
      focus: { layer: 1, page: 0, note: 'private' },
    },
    other: { nodes: {}, viewport: { x: 0, y: 0, zoom: 2 } },
  }
  const model = validateBrain(source)
  assert.deepEqual(librarySnapshot(model).layouts, {
    drawing: {
      nodes: { h0: { x: 0.32, y: 0.74 } },
      viewport: { x: 0.1, y: -0.1, zoom: 1.2 },
      focus: { layer: 1, page: 0 },
    },
  })
  assert.ok(model.networks.drawing.examples.length)
})
