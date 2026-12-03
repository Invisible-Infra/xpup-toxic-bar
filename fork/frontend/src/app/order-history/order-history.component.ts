/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { Component, type OnInit, inject, ChangeDetectionStrategy } from '@angular/core'
import { BasketService } from '../Services/basket.service'
import { OrderHistoryService } from '../Services/order-history.service'
import { MatCardModule, MatCardTitle, MatCardContent } from '@angular/material/card'

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-order-history',
  templateUrl: './order-history.component.html',
  styleUrls: ['./order-history.component.scss'],
  imports: [MatCardModule, MatCardTitle, MatCardContent]
})
export class OrderHistoryComponent implements OnInit {
  private readonly basketService = inject(BasketService)
  private readonly orderHistoryService = inject(OrderHistoryService)

  public orders: any[] = []
  public standardOrders: any[] = []

  get emptyState (): boolean {
    return this.orders.length === 0 && this.standardOrders.length === 0
  }

  ngOnInit (): void {
    this.basketService.labOrders().subscribe({
      next: (orders) => {
        this.orders = orders ?? []
      },
      error: (err) => { console.log(err) }
    })
    this.orderHistoryService.get().subscribe({
      next: (orders) => { this.standardOrders = orders ?? [] },
      error: (err) => { console.log(err) }
    })
  }
}
