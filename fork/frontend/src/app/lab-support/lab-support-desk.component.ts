import { Component, ElementRef, type OnInit, type OnDestroy, ViewChild, inject, ChangeDetectionStrategy } from '@angular/core'
import { HttpClient } from '@angular/common/http'
import { environment } from '../../environments/environment'
import { MatCardModule } from '@angular/material/card'
import { MatButtonModule } from '@angular/material/button'

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-lab-support-desk',
  imports: [MatCardModule, MatButtonModule],
  template: `
    <mat-card appearance="outlined">
      <mat-card-title>Podpora</mat-card-title>
      <mat-card-content>
        @for (ticket of tickets; track ticket.id) {
          <button type="button" class="ticket-open" (click)="open(ticket.id)">Ticket {{ ticket.id }}</button>
        }
        <iframe #frame id="ticket-frame" title="Ticket" [hidden]="selected.startsWith('invoice/')"></iframe>
        <h3>Reklamace faktur</h3>
        @for (invoice of invoices; track invoice.id) {
          <button type="button" class="invoice-open" (click)="openInvoice(invoice)">Reklamace {{ invoice.id }}</button>
        }
        @if (selected.startsWith('invoice/')) {
          <p id="invoice-message">{{ invoiceMessage }}</p>
        }
        @if (attachment) {
          <p id="staff-attachment-metadata">{{ attachment.originalName }} ({{ attachment.size }} B)</p>
          <button mat-stroked-button type="button" id="staff-attachment-download" (click)="downloadAttachment()">Stáhnout přílohu</button>
          @if (previewUrl) {
            <p><img id="staff-attachment-preview" [src]="previewUrl" alt="Příloha" style="max-width: 100%; max-height: 480px"></p>
          }
        }
        <p id="staff-attachment-status">{{ attachmentStatus }}</p>
      </mat-card-content>
    </mat-card>
  `
})
export class LabSupportDeskComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient)
  @ViewChild('frame') frame?: ElementRef<HTMLIFrameElement>
  tickets: any[] = []
  invoices: any[] = []
  selected = ''
  invoiceMessage = ''
  attachment: { originalName: string, size: number, declaredMime: string, previewStatus: string } | null = null
  attachmentStatus = ''
  previewUrl = ''

  ngOnInit () {
    this.http.get<any>(`${environment.hostServer}/rest/support/tickets`).subscribe({
      next: (body) => { this.tickets = body.data ?? [] },
      error: (err) => { console.log(err) }
    })
    this.http.get<any>(`${environment.hostServer}/rest/support/invoices`).subscribe({
      next: (body) => { this.invoices = body.data ?? [] },
      error: (err) => { console.log(err) }
    })
  }

  ngOnDestroy () {
    this.selected = ''
    this.clearPreview()
  }

  private clearPreview () {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl)
    this.previewUrl = ''
  }

  private select (source: 'ticket' | 'invoice', id: number) {
    this.clearPreview()
    this.selected = `${source}/${id}`
    this.attachment = null
    this.attachmentStatus = ''
    const selection = this.selected
    const base = this.attachmentBase(source, id)
    this.http.get<any>(base).subscribe({
      next: (body) => {
        if (this.selected !== selection) return
        this.attachment = body.data
        const info = this.attachment
        if (!info || info.previewStatus !== 'ready' || !['image/png', 'image/jpeg', 'image/jpg'].includes(info.declaredMime)) return
        this.http.get(`${base}/download`, { responseType: 'blob' }).subscribe({
          next: (blob) => {
            if (this.selected !== selection) return
            this.clearPreview()
            this.previewUrl = URL.createObjectURL(blob.slice(0, blob.size, info.declaredMime === 'image/png' ? 'image/png' : 'image/jpeg'))
          },
          error: () => { if (this.selected === selection) this.attachmentStatus = 'Náhled není dostupný' }
        })
      },
      error: (err) => {
        if (this.selected === selection) this.attachmentStatus = err.status === 404 ? 'Bez dostupné přílohy' : 'Přílohu nelze načíst'
      }
    })
  }

  private attachmentBase (source: 'ticket' | 'invoice', id: number) {
    return `${environment.hostServer}/rest/support/${source === 'ticket' ? 'tickets' : 'invoices'}/${id}/attachment`
  }

  openInvoice (invoice: { id: number, message: string }) {
    this.invoiceMessage = invoice.message
    this.select('invoice', invoice.id)
  }

  downloadAttachment () {
    if (!this.attachment) return
    const [source, id] = this.selected.split('/')
    const name = this.attachment.originalName
    const selection = this.selected
    this.http.get(`${this.attachmentBase(source === 'ticket' ? 'ticket' : 'invoice', Number(id))}/download`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        if (this.selected !== selection) return
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      },
      error: () => { if (this.selected === selection) this.attachmentStatus = 'Stažení se nezdařilo' }
    })
  }

  open (id: number) {
    this.select('ticket', id)
    const selection = this.selected
    this.http.get(`${environment.hostServer}/rest/support/tickets/${id}?format=html`, { responseType: 'text' }).subscribe({
      next: (html) => {
        if (this.selected === selection && this.frame) this.frame.nativeElement.srcdoc = html
      },
      error: (err) => { console.log(err) }
    })
  }
}
