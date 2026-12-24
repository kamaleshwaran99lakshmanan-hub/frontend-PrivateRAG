import { useCallback, useEffect, useState } from 'react'
import type { DocumentSummary, HealthResponse } from '../../shared/contracts'
import { api, errorMessage } from './api'
import { loadSampleFiles } from './sample'

export function useHealth(): HealthResponse | null {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  useEffect(() => {
    // The document list surfaces connection problems, so a failure here stays quiet.
    api.health().then(setHealth, () => {})
  }, [])
  return health
}

export function useDocuments() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])

  const refresh = useCallback(async () => {
    try {
      setDocuments(await api.documents())
    } catch (error) {
      setDocuments((current) => current ?? [])
      setErrors([errorMessage(error)])
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const run = useCallback(
    async (label: string, action: () => Promise<string[]>) => {
      setBusy(label)
      setErrors([])
      let problems: string[]
      try {
        problems = await action()
      } catch (error) {
        problems = [errorMessage(error)]
      }
      await refresh()
      setErrors((current) => [...problems, ...current])
      setBusy(null)
      return problems.length === 0
    },
    [refresh],
  )

  const upload = useCallback(
    (files: File[]) =>
      run(files.length === 1 ? `Indexing ${files[0].name}…` : `Indexing ${files.length} files…`, async () => {
        const problems: string[] = []
        // One request per file keeps each under the host's body limit.
        for (const file of files) {
          const { failed } = await api.ingest([file])
          problems.push(...failed.map((item) => `${item.filename}: ${item.error}`))
        }
        return problems
      }),
    [run],
  )

  const loadSample = useCallback(
    () =>
      run('Indexing the sample documents…', async () => {
        const { failed } = await api.ingest(await loadSampleFiles())
        return failed.map((item) => `${item.filename}: ${item.error}`)
      }),
    [run],
  )

  const remove = useCallback(
    (docId: string) => run('Deleting…', () => api.deleteDocument(docId).then(() => [])),
    [run],
  )

  return { documents, busy, errors, refresh, upload, loadSample, remove }
}
