import { useState } from 'react'
import { Download, ExternalLink, FolderOpen, Globe, LockKeyhole } from 'lucide-react'
import { FILE_LIMIT, validateBrain } from './brain.ts'
import type { Brain } from './brain.ts'
import { libraryFilename, librarySnapshot, validLibraryFile } from './librarySnapshot.ts'
import type { Slot } from './storage.ts'

const repository = 'https://github.com/hassanraza-ai/ai-brain'
const files = import.meta.glob<string>('../library/*.brain.json', { query: '?url', import: 'default', eager: true })
const catalog = Object.entries(files).flatMap(([path, url]) => {
  const filename = path.split('/').at(-1)!
  if (!validLibraryFile(filename)) return []
  const title = filename.replace(/\.brain\.json$/, '').split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ')
  return [{ filename, title, url }]
}).sort((a, b) => a.title.localeCompare(b.title))

export function downloadBrain(brain: Brain, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(brain)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function NetworkLibrary({ slots, active, running, save, open, snapshot, importCopy }: {
  slots: Slot[]
  active: Slot
  running: boolean
  save: (name: string) => Promise<unknown>
  open: (id: string) => Promise<void>
  snapshot: () => Promise<Brain>
  importCopy: (brain: Brain, name: string) => Promise<void>
}) {
  const [name, setName] = useState(active.name)
  const [publicName, setPublicName] = useState(active.name)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState('')
  const [file, setFile] = useState('')
  const busy = working || running

  async function run(action: () => Promise<void>) {
    if (working) return
    setWorking(true)
    setNotice('')
    try { await action() }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not open the network.') }
    finally { setWorking(false) }
  }

  return <div className="network-library">
    {notice && <p role="status" className="library-notice">{notice}</p>}
    <section aria-labelledby="my-networks">
      <h3 id="my-networks"><LockKeyhole size={16} /> Private networks</h3>
      <label className="field-label">Saved networks
        <select value={active.id} disabled={busy} onChange={event => {
          const id = event.target.value
          void run(() => open(id))
        }}>
          {slots.map(slot => <option value={slot.id} key={slot.id}>{slot.name} · {slot.capacity.toLocaleString()} hidden</option>)}
        </select>
      </label>
      <form className="library-save" onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          await save(name.trim())
        })
      }}>
        <label className="field-label">Name this copy
          <input value={name} onChange={event => setName(event.target.value)} maxLength={80} required />
        </label>
        <button className="primary" disabled={busy || !name.trim()}>Save private copy</button>
      </form>
    </section>

    <section aria-labelledby="public-networks">
      <h3 id="public-networks"><Globe size={17} /> Public library</h3>
      {catalog.length ? <ul className="library-list">
        {catalog.map(entry => <li key={entry.filename}>
          <div><strong>{entry.title}</strong>
            <a className="library-link" href={repository + '/blob/main/library/' + entry.filename} target="_blank" rel="noreferrer">
              GitHub file <ExternalLink size={12} />
            </a>
          </div>
          <button className="secondary" disabled={busy} aria-label={'Open a copy of ' + entry.title} onClick={() => void run(async () => {
            const response = await fetch(entry.url)
            if (!response.ok) throw new Error('The public network could not be downloaded.')
            const payload = await response.blob()
            if (payload.size > FILE_LIMIT) throw new Error('The public network file is too large.')
            const model = validateBrain(JSON.parse(await payload.text()))
            await importCopy(model, entry.title)
          })}><FolderOpen size={15} /> Open copy</button>
        </li>)}
      </ul> : <p>No approved networks have been published yet.</p>}

      <details className="library-publish">
        <summary>Submit this network for publication</summary>
        <p>The public file includes the graph arrangement, weights, input names, labels, and numeric preprocessing for all three skills.
          Training examples stay in your browser. GitHub forks and pull requests are public, so check names and labels before uploading.</p>
        <form className="library-save" onSubmit={event => {
          event.preventDefault()
          void run(async () => {
            const filename = libraryFilename(publicName)
            if (!filename) throw new Error('Use at least one English letter or digit in the public name.')
            if (catalog.some(entry => entry.filename === filename)) throw new Error('A public network already has that name. Choose a different name.')
            downloadBrain(librarySnapshot(await snapshot()), filename)
            setFile(filename)
          })
        }}>
          <label className="field-label">Public name
            <input value={publicName} onChange={event => { setPublicName(event.target.value); setFile('') }} maxLength={80} required />
          </label>
          <button className="secondary" disabled={busy || !publicName.trim()}><Download size={15} /> Download public file</button>
        </form>
        {file && <div className="library-submit">
          <p>Upload <strong>{file}</strong> to <code>library/</code> in your GitHub fork and open a pull request. The network appears here after review and merge.</p>
          <a className="library-link" href={repository + '/fork'} target="_blank" rel="noreferrer">Fork on GitHub <ExternalLink size={13} /></a>
          <a className="library-link" href={repository + '#publishing-a-network'} target="_blank" rel="noreferrer">Submission instructions <ExternalLink size={13} /></a>
        </div>}
      </details>
      <details className="library-publish">
        <summary>Remove a public listing</summary>
        <p>Open its GitHub file and propose deleting it in a pull request. Once merged, the listing disappears.
          Previously downloaded copies and GitHub history may still contain the network.</p>
      </details>
    </section>
  </div>
}
