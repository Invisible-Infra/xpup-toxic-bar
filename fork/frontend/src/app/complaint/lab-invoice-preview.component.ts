import { Component, type OnInit, inject, ChangeDetectionStrategy } from '@angular/core'
import { HttpClient } from '@angular/common/http'
import { MatButtonModule } from '@angular/material/button'
import { environment } from '../../environments/environment'

@Component({
  selector: 'app-lab-invoice-preview',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatButtonModule],
  template: `
    @if (enabled) {
      <section id="legacy-invoice-preview" aria-label="Náhled starší faktury">
        <h2>Náhled staršího formátu faktury</h2>
        <p>Import elektronického dokladu před odesláním reklamace.</p>
        <button mat-stroked-button type="button" id="legacy-invoice-sample" (click)="sample()">Stáhnout ukázku dokladu</button>
        <p><input id="legacy-invoice-file" type="file" accept=".json,application/json" (change)="choose($event)" aria-label="Elektronický doklad"></p>
        <button mat-raised-button type="button" id="legacy-invoice-process" (click)="process()" [disabled]="!file || busy">Zpracovat doklad</button>
        <p id="legacy-invoice-status" aria-live="polite">{{ status }}</p>
        <pre id="legacy-invoice-output" style="white-space: pre-wrap; overflow-wrap: anywhere">{{ output }}</pre>
      </section>
    }
  `
})
export class LabInvoicePreviewComponent implements OnInit {
  private readonly http = inject(HttpClient)
  private readonly base = environment.hostServer + '/rest/invoice/preview'
  enabled = false
  file: File | undefined
  busy = false
  status = ''
  output = ''

  ngOnInit () {
    this.http.get<{ enabled: boolean }>(this.base + '/status').subscribe({
      next: (res) => { this.enabled = res.enabled === true },
      error: () => { this.enabled = false }
    })
  }

  choose (event: Event) {
    this.file = (event.target as HTMLInputElement).files?.[0]
    this.status = ''
    this.output = ''
  }

  sample () {
    const blob = new Blob([JSON.stringify({ invoice: 'TB-1042', document: 'inv-1042.txt' }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'invoice-TB-1042.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  process () {
    if (!this.file || this.busy) return
    const form = new FormData()
    form.append('file', this.file)
    this.busy = true
    this.status = 'Zpracování…'
    this.output = ''
    this.http.post<{ data: { ok: boolean, output: string } }>(this.base + '/legacy', form).subscribe({
      next: (res) => {
        this.status = res.data.ok ? 'Doklad zpracován' : 'Zpracování neúspěšné'
        this.output = res.data.output
        this.busy = false
      },
      error: (err) => {
        this.status = typeof err.error?.error === 'string' ? err.error.error : 'Doklad nelze zpracovat'
        this.busy = false
      }
    })
  }
}
