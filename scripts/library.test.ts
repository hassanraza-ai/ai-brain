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
    const brain = validateBrain(JSON.parse(bytes.toString('utf8')))
    assert.deepEqual(brain, librarySnapshot(brain), file.name + ' must use the public export format without training examples')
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
