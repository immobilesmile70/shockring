import { createReadStream } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Connect, Plugin } from 'vite'
import { audioLibraryFile, audioFolders } from '../src/config/audio'

const audioExtension = /\.(mp3|ogg|opus|wav|m4a|aac|flac|webm)$/i
const mime: Record<string, string> = {
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav',
  m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', webm: 'audio/webm',
}

function serveAudio(root: string, base: string): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
    const path = req.url.split('?')[0]
    const folder = Object.values(audioFolders).find((name) => path.startsWith(base + name + '/'))
    if (!folder) return next()
    try {
      const file = decodeURIComponent(path.slice((base + folder + '/').length))
      const extension = audioExtension.exec(file)?.[1]?.toLowerCase()
      if (!extension || file.startsWith('.') || /[\\/:\0]/.test(file)) return next()
      const location = resolve(root, folder, file)
      const stat = await lstat(location)
      if (!stat.isFile()) return next()
      const size = stat.size
      const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
      const partial = Boolean(range && (range[1] || range[2]))
      let start = 0, end = size - 1
      if (partial && range) {
        if (range[1]) {
          start = Number(range[1])
          if (range[2]) end = Math.min(end, Number(range[2]))
        } else start = Math.max(0, size - Number(range[2]))
        if (start > end || start >= size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + size })
          return res.end()
        }
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
      }
      res.writeHead(partial ? 206 : 200, {
        'Content-Type': mime[extension],
        'Content-Length': Math.max(0, end - start + 1),
        'Accept-Ranges': 'bytes',
      })
      if (req.method === 'HEAD' || size === 0) return res.end()
      const stream = createReadStream(location, { start, end })
      stream.on('error', () => res.destroy())
      res.on('close', () => stream.destroy())
      stream.pipe(res)
    } catch (error) {
      if (error instanceof URIError || (error as NodeJS.ErrnoException).code === 'ENOENT') return next()
      next(error)
    }
  }
}

export function audioLibraryPlugin(): Plugin {
  let publicDir: string
  let endpoint: string
  let base: string
  async function list(folder: string) {
    if (!publicDir) return []
    try {
      const entries = await readdir(resolve(publicDir, folder), { withFileTypes: true })
      return entries
        .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && audioExtension.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .map((name) => folder + '/' + encodeURIComponent(name))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
  async function library() {
    const [menu, race, crash] = await Promise.all([
      list(audioFolders.menu), list(audioFolders.race), list(audioFolders.crash),
    ])
    return JSON.stringify({ menu: menu.slice(0, 1), race, crash })
  }
  return {
    name: 'gridline-audio-library',
    configResolved(config) {
      publicDir = config.publicDir
      base = new URL(config.base, 'http://localhost').pathname
      endpoint = base + audioLibraryFile
    },
    configureServer(server) {
      if (publicDir) server.middlewares.use(serveAudio(publicDir, base))
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== endpoint) return next()
        try {
          const body = await library()
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(body)
        } catch (error) {
          next(error)
        }
      })
    },
    configurePreviewServer(server) {
      const { root, build } = server.config
      server.middlewares.use(serveAudio(resolve(root, build.outDir), base))
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: audioLibraryFile, source: await library() })
    },
  }
}
