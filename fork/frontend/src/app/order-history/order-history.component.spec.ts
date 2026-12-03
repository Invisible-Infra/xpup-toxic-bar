import { type ComponentFixture, TestBed } from '@angular/core/testing'
import { of, throwError } from 'rxjs'
import { OrderHistoryComponent } from './order-history.component'
import { BasketService } from '../Services/basket.service'
import { OrderHistoryService } from '../Services/order-history.service'
import { MatCardModule } from '@angular/material/card'

describe('OrderHistoryComponent', () => {
  let fixture: ComponentFixture<OrderHistoryComponent>
  let basketService: any
  let orderHistoryService: any

  beforeEach(async () => {
    basketService = { labOrders: vi.fn().mockReturnValue(of([])) }
    orderHistoryService = { get: vi.fn().mockReturnValue(of([])) }
    await TestBed.configureTestingModule({
      imports: [MatCardModule, OrderHistoryComponent],
      providers: [{ provide: BasketService, useValue: basketService }, { provide: OrderHistoryService, useValue: orderHistoryService }]
    }).compileComponents()
    fixture = TestBed.createComponent(OrderHistoryComponent)
  })

  it('shows the empty state when there are no lab orders', () => {
    fixture.detectChanges()
    expect(fixture.componentInstance.emptyState).toBe(true)
    expect((fixture.nativeElement as HTMLElement).querySelector('.emptyState')).toBeTruthy()
  })

  it('shows public id, status, total and paid amount', () => {
    basketService.labOrders.mockReturnValue(of([{ publicId: 'order-a-u', status: 'confirmed', total: 120, paidAmount: 0 }]))
    fixture.detectChanges()
    const text = (fixture.nativeElement as HTMLElement).textContent ?? ''
    expect(text).toContain('order-a-u')
    expect(text).toContain('confirmed')
    expect(text).toContain('120')
    expect(text).toContain('0')
  })

  it('shows both standard and XPUP orders without replacing the existing list', () => {
    basketService.labOrders.mockReturnValue(of([{ publicId: 'lab-order', status: 'confirmed', total: 120, paidAmount: 120 }]))
    orderHistoryService.get.mockReturnValue(of([{ orderId: 'standard-order', totalPrice: 2.99, delivered: false }]))
    fixture.detectChanges()
    const root = fixture.nativeElement as HTMLElement
    expect(root.querySelector('.lab-order-id')?.textContent).toContain('lab-order')
    expect(root.querySelector('.standard-order-id')?.textContent).toContain('standard-order')
    expect(root.querySelector('.standard-order-total')?.textContent).toContain('2.99')
    expect(fixture.componentInstance.emptyState).toBe(false)
  })

  it('logs an error from the lab order request', () => {
    basketService.labOrders.mockReturnValue(throwError(() => 'Error'))
    console.log = vi.fn()
    fixture.detectChanges()
    expect(console.log).toHaveBeenCalled()
  })
})
