import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { type Request, type Response } from 'express'
import multer from 'multer'
import { acceptLabSession } from '../session'

const root = '/exchange'
const enabled = () => process.env.XPUP_LAB === '1' && process.env.XPUP_INVOICE_PREVIEW === '1'
const MAX_DOCUMENT_LENGTH = 180
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
let busy = false
let nextAllowed = 0

export const invoicePreviewUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4096, files: 1, fields: 0 } }).single('file')

export function invoicePreviewStatus (_req: Request, res: Response) {
  res.json({ enabled: enabled() })
}

export function previewInvoice (strict: boolean) {
  return async (req: Request, res: Response) => {
    if (!enabled()) { res.sendStatus(404); return }
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '') || req.cookies?.token
    if (!(await acceptLabSession(token))?.data?.id) { res.sendStatus(401); return }
    const file = req.file
    if (!file || path.extname(file.originalname).toLowerCase() !== '.json' || file.size === 0 || file.size > 4096) {
      res.status(400).json({ error: 'Invalid invoice document' }); return
    }
    let doc: any
    try { doc = JSON.parse(file.buffer.toString('utf8')) } catch {
      res.status(400).json({ error: 'Invalid invoice document' }); return
    }
    if (doc == null || typeof doc !== 'object' || Array.isArray(doc) ||
        doc.invoice !== 'TB-1042' || Object.keys(doc).some(k => k !== 'invoice' && k !== 'document')) {
      res.status(400).json({ error: 'Invalid invoice document' }); return
    }
    const document = doc.document
    if (typeof document !== 'string' || document.length < 1 || document.length > MAX_DOCUMENT_LENGTH || !/^[\x20-\x7e]+$/.test(document)) {
      res.status(400).json({ error: 'Invalid invoice document reference' }); return
    }
    // Before: the legacy worker interpolates the untrusted document reference in a shell.
    // After: strict processing validates it and invokes the processor with literal argv.
    if (strict && !/^inv-[0-9]{4}\.txt$/.test(document)) {
      res.status(400).json({ error: 'Unexpected document reference' }); return
    }
    const op = strict ? 'strictInvoice' : 'legacyInvoice'
    if (busy || Date.now() < nextAllowed) { res.status(429).json({ error: 'Processor busy' }); return }
    busy = true
    nextAllowed = Date.now() + 1000
    const id = crypto.randomBytes(16).toString('hex') + '.json'
    const request = path.join(root, 'in', id)
    const temp = request + '.tmp'
    const response = path.join(root, 'out', id)
    try {
      await fs.writeFile(temp, JSON.stringify({ operation: op, document }), { flag: 'wx', mode: 0o640 })
      await fs.rename(temp, request)
      const deadline = Date.now() + 7000
      while (Date.now() < deadline) {
        try {
          const info = await fs.lstat(response)
          if (!info.isFile() || info.size > 16384) throw new Error('Invalid processor response')
          const result = JSON.parse(await fs.readFile(response, 'utf8'))
          if (typeof result.ok !== 'boolean' || typeof result.output !== 'string' || result.output.length > 8192) throw new Error('Invalid processor response')
          res.json({ data: { ok: result.ok, output: result.output } }); return
        } catch (e: any) {
          if (e.code !== 'ENOENT') throw e
        }
        await pause(150)
      }
      res.status(504).json({ error: 'Invoice processor timeout' })
    } catch {
      res.status(503).json({ error: 'Invoice processor unavailable' })
    } finally {
      await fs.unlink(temp).catch(() => {})
      await fs.unlink(request).catch(() => {})
      busy = false
    }
  }
}
