import { mkdir, mkdtemp, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createProfileService } from './service'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return { ...fs, unlink: vi.fn(fs.unlink) }
})

const log = vi.fn()
let dir: string
let profile: ReturnType<typeof createProfileService>
/** Past the grace period for fresh files */
const later = () => new Date(Date.now() + 7_200_000)
const failOnce = (code: string) =>
  vi.mocked(unlink).mockRejectedValueOnce(Object.assign(new Error(code), { code }))

beforeEach(async () => {
  log.mockClear()
  dir = await mkdtemp(join(tmpdir(), 'dos-avatar-'))
  const db = { select: () => ({ from: () => ({ where: async () => [] }) }) }
  type Args = Parameters<typeof createProfileService>
  profile = createProfileService(db as unknown as Args[0], {
    uploadsDir: dir,
    lobby: {} as Args[1]['lobby'],
    mail: null,
    log,
  })
  await mkdir(profile.avatarDir)
  for (const name of ['a.webp', 'b.webp']) await writeFile(join(profile.avatarDir, name), 'Test')
})
afterEach(() => rm(dir, { recursive: true, force: true }))

it('zählt nur erfolgreiche Löschungen und holt die gesperrte Datei nach (#13)', async () => {
  failOnce('EBUSY')
  expect((await profile.maintainAvatars(later())).deleted).toBe(1)
  expect(await readdir(profile.avatarDir)).toHaveLength(1)
  expect(log).toHaveBeenCalledOnce()
  expect((await profile.maintainAvatars(later())).deleted).toBe(1)
  expect(await readdir(profile.avatarDir)).toHaveLength(0)
  expect((await profile.maintainAvatars(later())).deleted).toBe(0)
})

it('zählt eine schon verschwundene Datei nicht und meldet sie nicht als Fehler (#13)', async () => {
  failOnce('ENOENT')
  expect((await profile.maintainAvatars(later())).deleted).toBe(1)
  expect(log).not.toHaveBeenCalled()
})
