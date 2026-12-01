<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Edit2, Eye, Plus, Printer, ScanLine, Trash2 } from 'lucide-vue-next'
import api from '@/api/client'
import { useToast } from '@/stores/toast'
import { useAuth } from '@/stores/auth'
import { apiErrorMessage } from '@/lib/apiError'
import { formatMoney } from '@/utils/money'
import PageHeader from '@/components/ui/PageHeader.vue'
import SectionCard from '@/components/ui/SectionCard.vue'
import Button from '@/components/ui/Button.vue'
import Badge from '@/components/ui/Badge.vue'
import Modal from '@/components/ui/Modal.vue'

type Status = 'DRAFT' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED'
type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID'

interface Supplier { id: string; name: string; phone?: string | null; contact?: string | null }
interface Medicine {
  id: string; name: string; strength?: string | null; unit?: string | null
  purchasePrice: number; sellingPrice: number; packUnit?: string | null
  unitsPerPack: number; packPurchasePrice?: number | null; barcode?: string | null
}
interface Pack { name: string; conversionFactor: number }
interface PurchaseLine {
  id?: string; medicineId: string; medicine?: string; purchaseUnit: string
  conversionFactor: number; quantity: number; freeQuantity: number
  receivedQuantity: number; receivedFreeQuantity: number; unitCost: number
  discountPercent: number; taxRate: number; lineTotal: number
}
interface LineForm {
  medicineId: string; purchaseUnit: string; conversionFactor: number
  quantity: number; freeQuantity: number; unitCost: number
  discountPercent: number; taxRate: number; packs: Pack[]; lastPrice: number | null
}
interface ReceiptLine {
  purchaseItemId: string; quantity: number; freeQuantity: number
  batchNo: string; expiryDate: string; unitCost: number
}
interface Purchase {
  id: string; purchaseNo: string; supplier: string; supplierId: string
  status: Status; items: number; itemDetails?: PurchaseLine[]
  subtotal: number; discountTotal: number; taxTotal: number; total: number
  receivedTotal: number; amountPaid: number; paymentStatus: PaymentStatus
  date: string; expectedDelivery: string | null; supplierInvoiceNo?: string | null
  notes?: string | null; createdBy?: string; receipts?: any[]
  payments?: any[]; auditLogs?: any[]
}

const { t } = useI18n()
const toast = useToast()
const auth = useAuth()

const purchases = ref<Purchase[]>([])
const suppliers = ref<Supplier[]>([])
const medicines = ref<Medicine[]>([])
const summary = ref({ openCount: 0, openValue: 0, receivedThisMonth: 0, unpaid: 0 })

const search = ref('')
const statusFilter = ref('ALL')
const supplierFilter = ref('ALL')
const dateFrom = ref('')
const dateTo = ref('')
const sortKey = ref<'date' | 'total' | 'supplier'>('date')
const sortDir = ref<'asc' | 'desc'>('desc')
const page = ref(1)
const pageSize = 10

const showEditor = ref(false)
const showReceive = ref(false)
const showDetail = ref(false)
const editing = ref<Purchase | null>(null)
const selected = ref<Purchase | null>(null)
const busy = ref(false)
const dirty = ref(false)
const scanBarcode = ref('')
const supplierSearch = ref('')
const showSupplierOptions = ref(false)
const newSupplierName = ref('')
const showNewSupplier = ref(false)

const form = reactive({
  supplierId: '', orderDate: new Date().toISOString().slice(0, 10),
  expectedDelivery: '', supplierInvoiceNo: '', notes: '',
  discountTotal: 0, taxTotal: 0, amountPaid: 0, paymentMethod: 'CASH',
  lines: [] as LineForm[],
})
const receiveLines = ref<ReceiptLine[]>([])

const filteredSuppliers = computed(() => {
  const query = supplierSearch.value.toLowerCase()
  return suppliers.value.filter((supplier) => supplier.name.toLowerCase().includes(query))
})

function matchesFilters(purchase: Purchase) {
  const query = search.value.toLowerCase()
  const matchesText = !query || purchase.purchaseNo.toLowerCase().includes(query) || purchase.supplier.toLowerCase().includes(query)
  const matchesStatus = statusFilter.value === 'ALL' || purchase.status === statusFilter.value
  const matchesSupplier = supplierFilter.value === 'ALL' || purchase.supplierId === supplierFilter.value
  const matchesDates = (!dateFrom.value || purchase.date >= dateFrom.value) && (!dateTo.value || purchase.date <= dateTo.value)
  return matchesText && matchesStatus && matchesSupplier && matchesDates
}

function sortValue(purchase: Purchase) {
  if (sortKey.value === 'total') return purchase.total
  if (sortKey.value === 'supplier') return purchase.supplier
  return purchase.date
}

const filtered = computed(() => {
  const direction = sortDir.value === 'asc' ? 1 : -1
  return purchases.value.filter(matchesFilters).sort((a, b) => {
    const left = sortValue(a)
    const right = sortValue(b)
    return (left < right ? -1 : left > right ? 1 : 0) * direction
  })
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

const subtotal = computed(() => form.lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0))
const lineDiscount = computed(() => form.lines.reduce((sum, line) => sum + line.quantity * line.unitCost * line.discountPercent / 100, 0))
const lineTax = computed(() => form.lines.reduce((sum, line) => sum + line.quantity * line.unitCost * (1 - line.discountPercent / 100) * line.taxRate / 100, 0))
const total = computed(() => Math.max(0, subtotal.value - lineDiscount.value - form.discountTotal + lineTax.value + form.taxTotal))
const costColumnHeading = computed(() => {
  const units = [...new Set(form.lines.map((line) => line.purchaseUnit.trim()).filter(Boolean))]
  if (units.length === 1) return `Cost per ${units[0]} (₭)`
  if (units.length > 1) return 'Cost per selected unit (₭)'
  return 'Cost (₭)'
})

async function load() {
  try {
    const [purchaseRes, supplierRes, medicineRes, summaryRes] = await Promise.all([
      api.get<Purchase[]>('/purchases'),
      api.get<Supplier[]>('/purchases/suppliers'),
      api.get<Medicine[]>('/medicines'),
      api.get('/purchases/summary'),
    ])
    purchases.value = purchaseRes.data
    suppliers.value = supplierRes.data
    medicines.value = medicineRes.data
    summary.value = summaryRes.data
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || t('toasts.purchases.loadFailed'), 'error')
  }
}

onMounted(() => {
  void load()
  window.addEventListener('keydown', scannerKeydown)
})
onUnmounted(() => {
  window.removeEventListener('keydown', scannerKeydown)
  window.clearTimeout(scannerTimer)
})

function blankLine(): LineForm {
  return {
    medicineId: '', purchaseUnit: '', conversionFactor: 0, quantity: 1,
    freeQuantity: 0, unitCost: 0, discountPercent: 0, taxRate: 0,
    packs: [], lastPrice: null,
  }
}

function closeEditor() {
  if (dirty.value && !window.confirm('Discard unsaved purchase changes?')) return
  showEditor.value = false
  dirty.value = false
}
watch(() => ({ ...form }), () => {
  if (showEditor.value) dirty.value = true
}, { deep: true })

function resetForm() {
  Object.assign(form, {
    supplierId: '', orderDate: new Date().toISOString().slice(0, 10),
    expectedDelivery: '', supplierInvoiceNo: '', notes: '',
    discountTotal: 0, taxTotal: 0, amountPaid: 0, paymentMethod: 'CASH',
    lines: [blankLine()],
  })
}
function openNew() {
  editing.value = null
  supplierSearch.value = ''
  resetForm()
  dirty.value = false
  showEditor.value = true
}

function fallbackPrice(line: LineForm) {
  const medicine = medicines.value.find((item) => item.id === line.medicineId)
  return medicine ? medicine.packPurchasePrice ?? medicine.purchasePrice * line.conversionFactor : 0
}
async function refreshLastPrice(line: LineForm) {
  if (!line.medicineId || !line.purchaseUnit) return
  try {
    const { data } = await api.get<{ unitCost: number | null }>(
      `/purchases/medicines/${line.medicineId}/last-price`,
      { params: { unit: line.purchaseUnit } },
    )
    line.lastPrice = data.unitCost ?? fallbackPrice(line)
  } catch {
    line.lastPrice = fallbackPrice(line)
  }
}
async function loadPackLevels(line: LineForm) {
  const medicine = medicines.value.find((item) => item.id === line.medicineId)
  if (!medicine) return
  try {
    const { data } = await api.get<Pack[]>(`/purchases/medicines/${medicine.id}/pack-levels`)
    line.packs = data
  } catch {
    line.packs = [{ name: medicine.unit || 'unit', conversionFactor: 1 }]
  }
  const pack = line.packs.find((item) => item.name === medicine.packUnit) || line.packs[0]
  if (pack) {
    line.purchaseUnit = pack.name
    line.conversionFactor = pack.conversionFactor
  }
  await refreshLastPrice(line)
  line.unitCost = line.lastPrice ?? 0
}
function selectPack(line: LineForm) {
  const pack = line.packs.find((item) => item.name === line.purchaseUnit)
  line.conversionFactor = pack?.conversionFactor ?? 0
  void refreshLastPrice(line).then(() => { line.unitCost = line.lastPrice ?? 0 })
}
function addLine() { form.lines.push(blankLine()) }
function removeLine(index: number) {
  if (form.lines.length === 1) form.lines[0] = blankLine()
  else form.lines.splice(index, 1)
}
function setLineTotal(line: LineForm, event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  const divisor = line.quantity * (1 - line.discountPercent / 100)
  if (divisor > 0 && Number.isFinite(value)) line.unitCost = Number((value / divisor).toFixed(2))
}

function scanMedicine(code: string) {
  const medicine = medicines.value.find((item) => item.barcode?.trim() === code.trim())
  if (!medicine) {
    toast.show(`No medicine found for barcode: ${code}`, 'warning')
    return
  }
  let line = form.lines.find((item) => !item.medicineId)
  if (!line) {
    addLine()
    line = form.lines[form.lines.length - 1]
  }
  line.medicineId = medicine.id
  void loadPackLevels(line)
}
function isTextEntry(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}
let scannerBuffer = ''
let scannerTimer: number | undefined
function scannerKeydown(event: KeyboardEvent) {
  if (!showEditor.value || isTextEntry(event.target) || event.repeat) return
  if (event.key === 'Enter') {
    const code = scannerBuffer.trim()
    scannerBuffer = ''
    window.clearTimeout(scannerTimer)
    if (code.length >= 8) {
      event.preventDefault()
      scanMedicine(code)
    }
    return
  }
  if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) return
  scannerBuffer += event.key
  window.clearTimeout(scannerTimer)
  scannerTimer = window.setTimeout(() => { scannerBuffer = '' }, 100)
}

async function createSupplier() {
  const name = newSupplierName.value.trim()
  if (!name) return
  try {
    const { data } = await api.post<Supplier>('/purchases/suppliers', { name })
    suppliers.value.push(data)
    form.supplierId = data.id
    supplierSearch.value = data.name
    showNewSupplier.value = false
    newSupplierName.value = ''
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not add supplier', 'error')
  }
}
async function openEdit(purchase: Purchase) {
  try {
    const { data } = await api.get<Purchase>(`/purchases/${purchase.id}`)
    editing.value = purchase
    supplierSearch.value = data.supplier
    Object.assign(form, {
      supplierId: data.supplierId, orderDate: data.date,
      expectedDelivery: data.expectedDelivery || '', supplierInvoiceNo: data.supplierInvoiceNo || '',
      notes: data.notes || '', discountTotal: data.discountTotal, taxTotal: data.taxTotal,
      amountPaid: data.amountPaid, paymentMethod: 'CASH', lines: [],
    })
    for (const item of data.itemDetails || []) {
      const line = { ...blankLine(), ...item, lastPrice: null }
      await loadPackLevels(line)
      line.purchaseUnit = item.purchaseUnit
      line.conversionFactor = item.conversionFactor
      line.unitCost = item.unitCost
      form.lines.push(line)
    }
    if (!form.lines.length) addLine()
    dirty.value = false
    showEditor.value = true
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not open purchase', 'error')
  }
}

function validateOrder() {
  if (!form.supplierId) {
    toast.show('Choose a supplier', 'warning')
    return false
  }
  const invalidLine = form.lines.some((line) =>
    !line.medicineId || line.quantity <= 0 || line.conversionFactor <= 0 || !line.purchaseUnit,
  )
  if (!form.lines.length || invalidLine) {
    toast.show('Add at least one medicine and a valid purchase unit/quantity', 'warning')
    return false
  }
  return true
}
function orderPayload(confirm: boolean) {
  return {
    supplierId: form.supplierId, orderDate: form.orderDate,
    expectedDelivery: form.expectedDelivery || null, supplierInvoiceNo: form.supplierInvoiceNo,
    notes: form.notes, discountTotal: Number(form.discountTotal) || 0,
    taxTotal: Number(form.taxTotal) || 0, amountPaid: Number(form.amountPaid) || 0,
    paymentMethod: form.paymentMethod, confirm,
    items: form.lines.map((line) => ({
      medicineId: line.medicineId, purchaseUnit: line.purchaseUnit,
      conversionFactor: line.conversionFactor, quantity: Number(line.quantity),
      freeQuantity: Number(line.freeQuantity) || 0, unitCost: Number(line.unitCost),
      discountPercent: Number(line.discountPercent) || 0, taxRate: Number(line.taxRate) || 0,
    })),
  }
}
async function persistOrder(confirm: boolean) {
  const body = orderPayload(confirm)
  if (editing.value) {
    return (await api.put<Purchase>(`/purchases/${editing.value.id}`, body)).data
  }
  return (await api.post<Purchase>('/purchases', body)).data
}
async function save(confirm: boolean) {
  if (!validateOrder()) return
  busy.value = true
  try {
    const saved = await persistOrder(confirm)
    const index = purchases.value.findIndex((purchase) => purchase.id === saved.id)
    if (index < 0) purchases.value.unshift(saved)
    else purchases.value[index] = saved
    dirty.value = false
    showEditor.value = false
    await load()
    toast.show(confirm ? 'Purchase order confirmed' : 'Draft saved', 'success')
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not save purchase', 'error')
  } finally {
    busy.value = false
  }
}

async function startReceive(purchase: Purchase) {
  try {
    const { data } = await api.get<Purchase>(`/purchases/${purchase.id}`)
    selected.value = data
    receiveLines.value = (data.itemDetails || [])
      .filter((item) => item.quantity > item.receivedQuantity || item.freeQuantity > item.receivedFreeQuantity)
      .map((item) => ({
        purchaseItemId: item.id!, quantity: item.quantity - item.receivedQuantity,
        freeQuantity: item.freeQuantity - item.receivedFreeQuantity,
        batchNo: '', expiryDate: '', unitCost: item.unitCost,
      }))
    showReceive.value = true
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not open receiving', 'error')
  }
}
function validateReceipt() {
  const invalid = receiveLines.value.some((line) =>
    line.quantity + line.freeQuantity > 0 &&
    (!line.batchNo.trim() || !line.expiryDate || new Date(line.expiryDate) < new Date(new Date().toDateString())),
  )
  if (invalid) toast.show('Each received quantity needs a batch number and a non-expired expiry date', 'warning')
  return !invalid
}
function receiptPayload() {
  return { items: receiveLines.value.filter((line) => line.quantity > 0 || line.freeQuantity > 0), note: '' }
}
async function reviewSellingPrice(order: Purchase, line: ReceiptLine) {
  const medicineId = order.itemDetails?.find((item) => item.id === line.purchaseItemId)?.medicineId
  const medicine = medicines.value.find((item) => item.id === medicineId)
  if (!window.confirm('The received cost changed. Review this medicine selling price now?')) return
  if (!medicine || !['ADMIN', 'SUPER_ADMIN'].includes(auth.user?.role || '')) {
    toast.show('Ask an admin to review the selling price', 'warning')
    return
  }
  const price = window.prompt(`New selling price per ${medicine.unit || 'unit'} (₭):`, String(medicine.sellingPrice))
  if (price === null) return
  try {
    await api.put(`/purchases/medicines/${medicine.id}/selling-price`, {
      sellingPrice: Number(price), reason: `Reviewed after receiving ${order.purchaseNo}`,
    })
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Receipt posted, but selling price was not updated', 'warning')
  }
}
async function receive() {
  if (!selected.value || !validateReceipt()) return
  busy.value = true
  const order = selected.value
  const changedLine = receiveLines.value.find((line) => {
    const oldLine = order.itemDetails?.find((item) => item.id === line.purchaseItemId)
    return oldLine && Number(oldLine.unitCost) !== Number(line.unitCost)
  })
  try {
    await api.post(`/purchases/${order.id}/receive`, receiptPayload())
    showReceive.value = false
    await load()
    if (changedLine) await reviewSellingPrice(order, changedLine)
    toast.show('Stock receipt posted', 'success')
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not receive goods', 'error')
  } finally {
    busy.value = false
  }
}
function remainingQuantity(line: ReceiptLine) {
  const item = selected.value?.itemDetails?.find((entry) => entry.id === line.purchaseItemId)
  return item ? item.quantity - item.receivedQuantity : 0
}

async function openDetail(purchase: Purchase) {
  try {
    selected.value = (await api.get<Purchase>(`/purchases/${purchase.id}`)).data
    showDetail.value = true
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not load purchase', 'error')
  }
}
async function reverseReceipt(receipt: any) {
  if (!selected.value) return
  if (!window.confirm('Reverse this receipt? Stock from its batches must not have changed.')) return
  const reason = window.prompt('Reason for reversal')
  if (!reason?.trim()) return
  try {
    const { data } = await api.post<Purchase>(
      `/purchases/${selected.value.id}/receipts/${receipt.id}/reverse`, { reason },
    )
    selected.value = data
    await load()
    toast.show('Receipt reversed', 'success')
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not reverse receipt', 'error')
  }
}
async function addPayment() {
  if (!selected.value) return
  const amount = Number(window.prompt('Payment amount (₭)'))
  if (!Number.isFinite(amount) || amount <= 0) return
  try {
    await api.post(`/purchases/${selected.value.id}/payments`, { amount, method: 'CASH' })
    await openDetail(selected.value)
    await load()
    toast.show('Payment recorded', 'success')
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not record payment', 'error')
  }
}
async function cancel(purchase: Purchase) {
  if (!window.confirm(`Cancel ${purchase.purchaseNo}?`)) return
  try {
    await api.delete(`/purchases/${purchase.id}`)
    await load()
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not cancel order', 'error')
  }
}

function escapeHtml(value: unknown) {
  const replacements: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }
  return String(value ?? '').replace(/[&<>"']/g, (character) => replacements[character])
}
function printRows(items: PurchaseLine[]) {
  return items.map((item) => `
    <tr>
      <td>${escapeHtml(item.medicine)}</td><td>${escapeHtml(item.purchaseUnit)}</td>
      <td>${item.quantity}</td><td>${item.freeQuantity}</td>
      <td>${escapeHtml(money(item.unitCost))}</td><td>${escapeHtml(money(item.lineTotal))}</td>
    </tr>
  `).join('')
}
function printDocument(purchase: Purchase) {
  const rows = printRows(purchase.itemDetails || [])
  return `<!doctype html>
    <html><head><title>${escapeHtml(purchase.purchaseNo)}</title>
      <style>
        body { font: 14px Arial; margin: 32px; color: #111; }
        h1 { font-size: 22px; }
        table { width: 100%; border-collapse: collapse; margin-top: 24px; }
        th, td { padding: 10px; border: 1px solid #bbb; text-align: left; }
        th { background: #eee; }
        .total { text-align: right; font-size: 18px; margin-top: 24px; }
      </style></head><body>
      <h1>Purchase Order ${escapeHtml(purchase.purchaseNo)}</h1>
      <p>Supplier: ${escapeHtml(purchase.supplier)}<br>Order date: ${escapeHtml(purchase.date)}<br>
        Expected delivery: ${escapeHtml(purchase.expectedDelivery || '—')}<br>
        Invoice: ${escapeHtml(purchase.supplierInvoiceNo || '—')}<br>Status: ${purchase.status}</p>
      <table><thead><tr><th>Medicine</th><th>Pack / Unit</th><th>Qty</th><th>Free</th>
        <th>Cost per purchase unit (₭)</th><th>Line total (₭)</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="total">Grand total: ${escapeHtml(money(purchase.total))}</div>
      <script>window.onload=()=>window.print()<\/script>
    </body></html>`
}
async function printPO(purchase: Purchase) {
  try {
    const { data } = await api.get<Purchase>(`/purchases/${purchase.id}`)
    const popup = window.open('', '_blank', 'width=900,height=700')
    if (!popup) {
      toast.show('Allow pop-ups to print this purchase order', 'warning')
      return
    }
    popup.document.write(printDocument(data))
    popup.document.close()
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not prepare print view', 'error')
  }
}
function stateLabel(status: Status) { return status.replace(/_/g, ' ') }
const money = formatMoney

</script>

<template>
  <div class="space-y-5">
    <PageHeader :title="t('pages.purchases.title')" :subtitle="t('pages.purchases.subtitle')">
      <template #actions>
        <Button @click="openNew">
          <Plus class="w-4 h-4"/>
           New purchase order
        </Button>
      </template>
    </PageHeader>
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SectionCard>
        <div class="p-4">
          <div class="text-xs text-slate-500">
            Open POs
          </div>
          <div class="text-xl font-bold">
            {{summary.openCount}}
            <span class="text-sm font-medium">
              · {{money(summary.openValue)}}
            </span>
          </div>
        </div>
      </SectionCard>
      <SectionCard>
        <div class="p-4">
          <div class="text-xs text-slate-500">
            Received this month
          </div>
          <div class="text-xl font-bold">
            {{money(summary.receivedThisMonth)}}
          </div>
        </div>
      </SectionCard>
      <SectionCard>
        <div class="p-4">
          <div class="text-xs text-slate-500">
            Unpaid to suppliers
          </div>
          <div class="text-xl font-bold">
            {{money(summary.unpaid)}}
          </div>
        </div>
      </SectionCard>
      <SectionCard>
        <div class="p-4">
          <div class="text-xs text-slate-500">
            Purchase orders
          </div>
          <div class="text-xl font-bold">
            {{filtered.length}}
          </div>
        </div>
      </SectionCard>
    </div>
    <SectionCard>
      <div class="p-4 space-y-3">
        <div class="grid gap-2 md:grid-cols-3">
          <input v-model="search" placeholder="Search PO or supplier" class="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          <select v-model="statusFilter" class="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
            <option value="ALL">
              All statuses
            </option>
            <option v-for="s in ['DRAFT','ORDERED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED']" :key="s" :value="s">
              {{stateLabel(s as Status)}}
            </option>
          </select>
          <select v-model="supplierFilter" class="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
            <option value="ALL">
              All suppliers
            </option>
            <option v-for="s in suppliers" :key="s.id" :value="s.id">
              {{s.name}}
            </option>
          </select>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <label>
            From
            <input v-model="dateFrom" type="date" class="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label>
            To
            <input v-model="dateTo" type="date" class="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label>
            Sort
            <select v-model="sortKey" class="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
              <option value="date">
                Date
              </option>
              <option value="supplier">
                Supplier
              </option>
              <option value="total">
                Total
              </option>
            </select>
          </label>
          <button @click="sortDir=sortDir==='asc'?'desc':'asc'">
            {{sortDir==='asc'?'↑':'↓'}}
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-slate-200 dark:border-slate-700 text-left text-xs uppercase text-slate-500">
                <th class="p-2">
                  PO number
                </th>
                <th class="p-2">
                  Supplier
                </th>
                <th class="p-2">
                  Date
                </th>
                <th class="p-2">
                  Expected
                </th>
                <th class="p-2">
                  Items
                </th>
                <th class="p-2">
                  Total (₭)
                </th>
                <th class="p-2">
                  Payment
                </th>
                <th class="p-2">
                  Created by
                </th>
                <th class="p-2">
                  Status
                </th>
                <th class="p-2">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in paged" :key="p.id" class="border-b border-slate-100 dark:border-slate-700 last:border-0">
                <td class="p-2 font-mono text-blue-600">
                  {{p.purchaseNo}}
                </td>
                <td class="p-2">
                  {{p.supplier}}
                </td>
                <td class="p-2">
                  {{p.date}}
                </td>
                <td class="p-2">
                  {{p.expectedDelivery||'—'}}
                </td>
                <td class="p-2">
                  {{p.items}}
                </td>
                <td class="p-2 font-semibold">
                  {{money(p.total)}}
                </td>
                <td class="p-2">
                  {{p.paymentStatus}}
                </td>
                <td class="p-2">
                  {{p.createdBy||'—'}}
                </td>
                <td class="p-2">
                  <Badge :variant="p.status==='RECEIVED'?'success':p.status==='CANCELLED'?'muted':'warning'">
                    {{stateLabel(p.status)}}
                  </Badge>
                </td>
                <td class="p-2">
                  <div class="flex items-center gap-1">
                    <button title="View" @click="openDetail(p)">
                      <Eye class="w-4 h-4"/>
                    </button>
                    <button v-if="p.status==='DRAFT'" title="Edit draft" @click="openEdit(p)">
                      <Edit2 class="w-4 h-4"/>
                    </button>
                    <button v-if="['ORDERED','PARTIALLY_RECEIVED'].includes(p.status)" title="Receive goods" @click="startReceive(p)">
                      <ScanLine class="w-4 h-4"/>
                    </button>
                    <button title="Print / PDF" @click="printPO(p)">
                      <Printer class="w-4 h-4"/>
                    </button>
                    <button v-if="['DRAFT','ORDERED'].includes(p.status)" title="Cancel" @click="cancel(p)">
                      <Trash2 class="w-4 h-4 text-red-500"/>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="!paged.length" class="py-10 text-center text-sm text-slate-400">
          No purchase orders found
        </div>
        <div class="flex justify-end items-center gap-3 text-sm">
          <button :disabled="page<=1" @click="page--">
            Previous
          </button>
          <span>
            {{page}} / {{pageCount}}
          </span>
          <button :disabled="page>=pageCount" @click="page++">
            Next
          </button>
        </div>
      </div>
    </SectionCard>
    <Modal v-model:open="showEditor" :title="editing?'Edit draft purchase':'New purchase order'" size="2xl" :close-on-backdrop="false" :show-close-button="false" fixed-body>
      <div class="h-full flex flex-col gap-3">
        <div class="grid shrink-0 gap-2 md:grid-cols-3">
          <div class="relative">
            <label class="text-xs font-medium">
              Supplier *
            </label>
            <input v-model="supplierSearch" @focus="showSupplierOptions=true" placeholder="Search supplier" class="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
            <div v-if="showSupplierOptions" class="absolute z-20 mt-1 max-h-40 w-full overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white shadow dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
              <button v-for="s in filteredSuppliers" :key="s.id" class="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100" @click="form.supplierId=s.id;supplierSearch=s.name;showSupplierOptions=false">
                {{s.name}}
              </button>
              <button class="w-full px-3 py-2 text-left text-sm text-blue-600" @click="showNewSupplier=true;showSupplierOptions=false">
                + New supplier
              </button>
            </div>
            <p v-if="form.supplierId" class="text-xs text-emerald-600">
              Selected: {{suppliers.find(s=>s.id===form.supplierId)?.name}}
            </p>
          </div>
          <label class="text-xs font-medium">
            Order date
            <input v-model="form.orderDate" type="date" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs font-medium">
            Expected delivery
            <input v-model="form.expectedDelivery" type="date" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs font-medium">
            Supplier invoice #
            <input v-model="form.supplierInvoiceNo" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs font-medium">
            Notes
            <input v-model="form.notes" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
        </div>
        <div class="shrink-0 flex items-center gap-2">
          <ScanLine class="w-4 h-4 text-blue-600"/>
          <input v-model="scanBarcode" @keyup.enter="scanMedicine(scanBarcode);scanBarcode=''" placeholder="Scan barcode then press Enter" class="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
        </div>
        <div class="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table class="w-full min-w-[1050px] text-xs">
            <thead class="sticky top-0 bg-slate-100 dark:bg-slate-700">
              <tr>
                <th class="p-2 text-left">
                  Medicine
                </th>
                <th class="p-2">
                  Pack / Unit
                </th>
                <th class="p-2">
                  Qty
                </th>
                <th class="p-2">
                  Free
                </th>
                <th class="p-2">
                  {{ costColumnHeading }}
                </th>
                <th class="p-2">
                  Discount %
                </th>
                <th class="p-2">
                  Line total (₭)
                </th>
                <th>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(l,i) in form.lines" :key="i" class="border-t border-slate-100 dark:border-slate-700 align-top">
                <td class="p-2">
                  <select v-model="l.medicineId" @change="loadPackLevels(l)" class="w-56 rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
                    <option value="">
                      Choose medicine
                    </option>
                    <option v-for="m in medicines" :key="m.id" :value="m.id">
                      {{m.name}} {{m.strength||''}} ({{m.unit||'unit'}})
                    </option>
                  </select>
                  <div v-if="l.medicineId" class="mt-1 text-[11px] text-slate-500">
                    {{(l.quantity+l.freeQuantity)*l.conversionFactor}} {{medicines.find(m=>m.id===l.medicineId)?.unit||'units'}} base units; cost {{l.conversionFactor?money(l.unitCost/l.conversionFactor):'—'}} / base unit
                  </div>
                </td>
                <td class="p-2">
                  <div class="flex gap-1">
                    <select v-model="l.purchaseUnit" @change="selectPack(l)" class="w-28 rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
                      <option v-for="pack in l.packs" :key="pack.name" :value="pack.name">
                        {{pack.name}} ×{{pack.conversionFactor}}
                      </option>
                    </select>
                  </div>
                  <div v-if="l.lastPrice!==null" class="mt-1 text-[10px] text-slate-500">
                    Last {{money(l.lastPrice)}}
                    <span v-if="l.lastPrice>0&&Math.abs(l.unitCost-l.lastPrice)/l.lastPrice>=.2" class="text-amber-600">
                       · large price change
                    </span>
                  </div>
                </td>
                <td class="p-2">
                  <input v-model.number="l.quantity" type="number" min="1" class="w-20 rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
                </td>
                <td class="p-2">
                  <input v-model.number="l.freeQuantity" type="number" min="0" class="w-16 rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
                </td>
                <td class="p-2">
                  <div class="flex items-center">
                    <input
                      v-model.number="l.unitCost"
                      type="number"
                      min="0"
                      class="w-28 rounded-lg border border-slate-200 p-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </td>
                <td class="p-2">
                  <input v-model.number="l.discountPercent" type="number" min="0" max="100" class="w-16 rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
                </td>
                <td class="p-2">
                  <input type="number" min="0" :value="(l.quantity*l.unitCost*(1-l.discountPercent/100)).toFixed(2)" @input="setLineTotal(l,$event)" class="w-28 rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-right dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
                </td>
                <td class="p-2">
                  <button @click="removeLine(i)">
                    <Trash2 class="h-4 w-4 text-red-500"/>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          <button class="m-2 inline-flex items-center gap-1 text-sm text-blue-600" @click="addLine">
            <Plus class="h-4 w-4"/>
             Add item
          </button>
        </div>
        <div class="shrink-0 grid gap-3 border-t border-slate-200 dark:border-slate-700 pt-3 md:grid-cols-[1fr_auto]">
          <div class="flex flex-wrap items-end gap-2">
            <label class="text-xs">
              Order discount (₭)
              <input v-model.number="form.discountTotal" type="number" min="0" class="mt-1 block w-28 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
            </label>
            <label class="text-xs">
              Tax (₭)
              <input v-model.number="form.taxTotal" type="number" min="0" class="mt-1 block w-24 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
            </label>
            <label class="text-xs">
              Amount paid (₭)
              <input v-model.number="form.amountPaid" type="number" min="0" class="mt-1 block w-28 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
            </label>
            <label class="text-xs">
              Method
              <select v-model="form.paymentMethod" class="mt-1 block rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40">
                <option value="CASH">
                  Cash
                </option>
                <option value="CARD">
                  Card
                </option>
                <option value="QR">
                  QR
                </option>
                <option value="OTHER">
                  Other
                </option>
              </select>
            </label>
          </div>
          <div class="text-right text-xs">
            <div>
              Subtotal {{money(subtotal)}}
            </div>
            <div>
              Discount {{money(lineDiscount+form.discountTotal)}}
            </div>
            <div>
              Tax {{money(lineTax+form.taxTotal)}}
            </div>
            <div class="mt-1 text-base font-bold">
              Grand total {{money(total)}}
            </div>
          </div>
        </div>
        <div class="shrink-0 flex justify-end gap-2 border-t border-slate-200 dark:border-slate-700 pt-3">
          <Button variant="outline" @click="closeEditor">
            Cancel
          </Button>
          <Button variant="outline" :disabled="busy" @click="save(false)">
            Save Draft
          </Button>
          <Button :disabled="busy" @click="save(true)">
            Confirm Order
          </Button>
        </div>
      </div>
    </Modal>
    <Modal v-model:open="showNewSupplier" title="Add supplier" size="md">
      <div class="space-y-3">
        <label class="block text-sm">
          Supplier name
          <input v-model="newSupplierName" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
        </label>
        <div class="flex justify-end gap-2">
          <Button variant="outline" @click="showNewSupplier=false">
            Cancel
          </Button>
          <Button @click="createSupplier">
            Save supplier
          </Button>
        </div>
      </div>
    </Modal>
    <Modal v-model:open="showReceive" :title="`Receive goods · ${selected?.purchaseNo||''}`" size="2xl" :close-on-backdrop="false">
      <div class="space-y-3">
        <p class="text-sm text-slate-500">
          Enter the quantities arriving now. Batch number and a future expiry date are required for every received line.
        </p>
        <div v-for="r in receiveLines" :key="r.purchaseItemId" class="grid gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-3 md:grid-cols-6">
          <div class="md:col-span-2 font-medium">
            {{ selected?.itemDetails?.find((item) => item.id === r.purchaseItemId)?.medicine }}
            · remaining {{ remainingQuantity(r) }}
            {{ selected?.itemDetails?.find((item) => item.id === r.purchaseItemId)?.purchaseUnit }}
          </div>
          <label class="text-xs">
            Qty
            <input v-model.number="r.quantity" type="number" min="0" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs">
            Free
            <input v-model.number="r.freeQuantity" type="number" min="0" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs">
            Actual unit cost
            <input v-model.number="r.unitCost" type="number" min="0" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs">
            Batch no
            <input v-model="r.batchNo" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
          </label>
          <label class="text-xs">
            Expiry
            <input v-model="r.expiryDate" type="date" class="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 dark:bg-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"/>
            <span v-if="r.expiryDate&&new Date(r.expiryDate)<new Date(Date.now()+183*86400000)" class="text-amber-600">
              Expires within 6 months
            </span>
          </label>
        </div>
        <div class="flex justify-end gap-2">
          <Button variant="outline" @click="showReceive=false">
            Cancel
          </Button>
          <Button :disabled="busy" @click="receive">
            Post receipt
          </Button>
        </div>
      </div>
    </Modal>
    <Modal v-model:open="showDetail" :title="`Purchase · ${selected?.purchaseNo||''}`" size="xl">
      <div v-if="selected" class="space-y-3">
        <div class="grid gap-2 text-sm md:grid-cols-3">
          <div>
            Supplier:
            <b>
              {{selected.supplier}}
            </b>
          </div>
          <div>
            Status:
            <b>
              {{stateLabel(selected.status)}}
            </b>
          </div>
          <div>
            Created by:
            <b>
              {{selected.createdBy}}
            </b>
          </div>
          <div>
            Order date: {{selected.date}}
          </div>
          <div>
            Expected: {{selected.expectedDelivery||'—'}}
          </div>
          <div>
            Payment: {{selected.paymentStatus}}
          </div>
        </div>
        <div v-for="i in selected.itemDetails" :key="i.id" class="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-sm">
          {{i.medicine}} · {{i.quantity}} {{i.purchaseUnit}} + {{i.freeQuantity}} free · ×{{i.conversionFactor}} · {{money(i.unitCost)}} each = {{money(i.lineTotal)}}
        </div>
        <div class="flex items-center justify-end gap-3 text-right font-bold">
          Total {{money(selected.total)}} · received {{money(selected.receivedTotal)}} · unpaid {{money(Math.max(0,selected.receivedTotal-selected.amountPaid))}}
          <Button v-if="selected.status==='RECEIVED'||selected.status==='PARTIALLY_RECEIVED'" size="sm" @click="addPayment">
            Record payment
          </Button>
        </div>
        <h4 class="font-semibold">
          Receipts
        </h4>
        <div v-for="r in selected.receipts" :key="r.id" class="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-xs">
          <span>
            {{new Date(r.createdAt).toLocaleString()}} · {{money(r.total)}} · {{r.reversedAt?'Reversed':'Posted'}}
          </span>
          <Button v-if="!r.reversedAt&&(auth.user?.role==='ADMIN'||auth.user?.role==='SUPER_ADMIN')" size="sm" variant="outline" @click="reverseReceipt(r)">
            Reverse
          </Button>
        </div>
        <h4 class="font-semibold">
          Payments
        </h4>
        <div v-for="p in selected.payments" :key="p.id" class="text-xs text-slate-500">
          {{new Date(p.createdAt).toLocaleString()}} · {{money(Number(p.amount))}} · {{p.method}}
        </div>
        <h4 class="font-semibold">
          Audit history
        </h4>
        <div v-for="a in selected.auditLogs" :key="a.id" class="text-xs text-slate-500">
          {{new Date(a.createdAt).toLocaleString()}} · {{a.action}} · {{a.user?.name}}
        </div>
      </div>
    </Modal>
  </div>
</template>
