<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, type Ref } from 'vue'
import { useRoute } from 'vue-router'
import { Plus, Eye, Edit2, Trash2, Pill, Barcode, ImagePlus, Upload, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import api from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useToast } from '@/stores/toast'
import { apiErrorMessage } from '@/lib/apiError'
import { formatMoney } from '@/utils/money'

import PageHeader from '@/components/ui/PageHeader.vue'
import SectionCard from '@/components/ui/SectionCard.vue'
import SearchInput from '@/components/ui/SearchInput.vue'
import SelectInput from '@/components/ui/SelectInput.vue'
import TextInput from '@/components/ui/TextInput.vue'
import Button from '@/components/ui/Button.vue'
import DataTable from '@/components/ui/DataTable.vue'
import TableRow from '@/components/ui/TableRow.vue'
import TableCell from '@/components/ui/TableCell.vue'
import Badge from '@/components/ui/Badge.vue'
import Modal from '@/components/ui/Modal.vue'
import ConfirmModal from '@/components/ui/ConfirmModal.vue'
import FormGrid from '@/components/ui/FormGrid.vue'
import DetailRow from '@/components/DetailRow.vue'

interface Medicine {
  id: string
  name: string
  generic: string
  brand: string
  category: string | null
  categoryId: string
  supplier: string | null
  supplierId: string | null
  form: string
  medicineClass: string | null
  strength: string
  unit: string
  packUnit: string
  unitsPerPack: number
  packPurchasePrice: number | null
  packSellingPrice: number | null
  barcode: string | null
  sku: string | null
  manufacturer: string
  purchasePrice: number
  sellingPrice: number
  taxRate: number
  minStock: number
  imageUrl: string | null
  barcodeImageUrl: string | null
}
interface Option { id: string; name: string }

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const auth = useAuth()

// ບໍ່ໃຫ້ Pharmacy Clerk ເພີ່ມ/ແກ້ໄຂ/ລຶບຢາ — backend ກັນໄວ້ແລ້ວ, ນີ້ແມ່ນເສີມ UX
const canEdit = computed(() => auth.user?.role !== 'PHARMACY_CLERK')

const medicines = ref<Medicine[]>([])
const categories = ref<Option[]>([])
const suppliers = ref<Option[]>([])
const medicineTypes = ref<Option[]>([])
const classifications = ref<Option[]>([])
const units = ref<Option[]>([])
const loading = ref(false)

async function loadAll() {
  loading.value = true
  try {
    const [medsRes, catsRes, typesRes, classesRes, unitsRes] = await Promise.all([
      api.get<Medicine[]>('/medicines'),
      api.get<Option[]>('/categories'),
      api.get<Option[]>('/catalog-data/types', { params: { kind: 'FORM' } }),
      api.get<Option[]>('/catalog-data/types', { params: { kind: 'CLASSIFICATION' } }),
      api.get<Option[]>('/catalog-data/units'),
    ])
    medicines.value = medsRes.data
    categories.value = catsRes.data
    medicineTypes.value = typesRes.data
    classifications.value = classesRes.data
    units.value = unitsRes.data

    // Pharmacy Clerk ເຫັນ /suppliers ບໍ່ໄດ້ (backend ກັນໄວ້) — ບໍ່ຕ້ອງການເນື່ອງຈາກລາວເພີ່ມ/ແກ້ໄຂຢາບໍ່ໄດ້ຢູ່ແລ້ວ
    if (canEdit.value) {
      const supsRes = await api.get<Option[]>('/suppliers')
      suppliers.value = supsRes.data
    }
  } catch {
    toast.show(t('toasts.medicines.loadFailed'), 'error')
  } finally {
    loading.value = false
  }
}
onMounted(loadAll)

const search = ref('')
const categoryFilter = ref((route.query.category as string) || 'All Categories')
const formFilter = ref('All Forms')
const classificationFilter = ref('All Types')

const showAdd = ref(false)
const editing = ref<Medicine | null>(null)
const viewMed = ref<Medicine | null>(null)
const deleteMed = ref<Medicine | null>(null)
const showDelete = ref(false)

const categoryFilterOptions = computed(() => [
  { value: 'All Categories', label: t('pages.medicines.allCategories') },
  ...categories.value.map((c) => ({ value: c.name, label: c.name })),
])
const formFilterOptions = computed(() => [
  { value: 'All Forms', label: t('pages.medicines.allForms') },
  ...medicineTypes.value.map((item) => ({ value: item.name, label: item.name })),
])
const classificationFilterOptions = computed(() => [
  { value: 'All Types', label: 'All Types' },
  ...classifications.value.map((item) => ({ value: item.name, label: item.name })),
])

const filtered = computed(() =>
  medicines.value.filter((m) => {
    if (search.value) {
      const q = search.value.toLowerCase()
      if (![m.name, m.generic, m.form, m.medicineClass ?? '', m.strength, m.brand].some((value) => value.toLowerCase().includes(q))) return false
    }
    if (categoryFilter.value !== 'All Categories' && m.category !== categoryFilter.value) return false
    if (formFilter.value !== 'All Forms' && m.form !== formFilter.value) return false
    if (classificationFilter.value !== 'All Types' && m.medicineClass !== classificationFilter.value) return false
    return true
  }),
)

function openView(m: Medicine) {
  viewMed.value = m
}

function askDelete(m: Medicine) {
  deleteMed.value = m
  showDelete.value = true
}

async function confirmDelete() {
  if (!deleteMed.value) return
  const id = deleteMed.value.id
  const name = deleteMed.value.name
  try {
    await api.delete(`/medicines/${id}`)
    medicines.value = medicines.value.filter((x) => x.id !== id)
    toast.show(t('toasts.medicines.deleted', { name }), 'success')
  } catch (e: any) {
    toast.show(apiErrorMessage(e, t) || t('toasts.medicines.deleteFailed'), 'error')
  } finally {
    deleteMed.value = null
  }
}

// ຟອມເພີ່ມຢາໃໝ່
const blankForm = {
  name: '', generic: '', brand: '',
  categoryId: '', supplierId: '',
  form: 'Tablet', strength: '', unit: 'tablet', manufacturer: '',
  medicineClass: '',
  barcode: '', sku: '',
  purchasePrice: '', sellingPrice: '', taxRate: '', minStock: '',
  packUnit: '',
  unitsPerPack: '1',
  packPurchasePrice: '',
  packSellingPrice: '',
}
const newMed = reactive({ ...blankForm })
const imageFile = ref<File | null>(null)
const imagePreview = ref('')
const imageInput = ref<HTMLInputElement | null>(null)
const imageDragging = ref(false)
const imageToView = ref<{ src: string; alt: string } | null>(null)
const barcodeImageFile = ref<File | null>(null)
const barcodeImagePreview = ref('')
const barcodeImageInput = ref<HTMLInputElement | null>(null)
const barcodeImageDragging = ref(false)

function clearProductImageSelection() {
  if (imagePreview.value.startsWith('blob:')) URL.revokeObjectURL(imagePreview.value)
  imageFile.value = null
  imagePreview.value = ''
  if (imageInput.value) imageInput.value.value = ''
}

function clearBarcodeImageSelection() {
  if (barcodeImagePreview.value.startsWith('blob:')) URL.revokeObjectURL(barcodeImagePreview.value)
  barcodeImageFile.value = null
  barcodeImagePreview.value = ''
  if (barcodeImageInput.value) barcodeImageInput.value.value = ''
}

function clearSelectedImage() {
  clearProductImageSelection()
  clearBarcodeImageSelection()
}

function selectUploadedImage(
  file: File | undefined,
  input: HTMLInputElement | undefined,
  fileState: Ref<File | null>,
  previewState: Ref<string>,
) {
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    toast.show(t('toasts.medicines.invalidImageType'), 'error')
    if (input) input.value = ''
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    toast.show(t('toasts.medicines.imageTooLarge'), 'error')
    if (input) input.value = ''
    return
  }
  if (previewState.value.startsWith('blob:')) URL.revokeObjectURL(previewState.value)
  fileState.value = file
  previewState.value = URL.createObjectURL(file)
}

function selectBarcodeImage(file?: File, input?: HTMLInputElement) {
  selectUploadedImage(file, input, barcodeImageFile, barcodeImagePreview)
}

function onBarcodeImageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  selectBarcodeImage(input.files?.[0], input)
}

function onBarcodeImageDrop(event: DragEvent) {
  barcodeImageDragging.value = false
  selectBarcodeImage(event.dataTransfer?.files[0])
}

function onBarcodeImageDragLeave(event: DragEvent) {
  const target = event.currentTarget
  if (target instanceof HTMLElement && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
  barcodeImageDragging.value = false
}

function onImageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  selectUploadedImage(input.files?.[0], input, imageFile, imagePreview)
}

function onImageDrop(event: DragEvent) {
  imageDragging.value = false
  selectUploadedImage(event.dataTransfer?.files[0], undefined, imageFile, imagePreview)
}

function onImageDragLeave(event: DragEvent) {
  const target = event.currentTarget
  if (target instanceof HTMLElement && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
  imageDragging.value = false
}

function openImagePreview(src: string | null | undefined, alt: string) {
  if (src) imageToView.value = { src, alt }
}

onBeforeUnmount(clearSelectedImage)

function openAdd() {
  clearSelectedImage()
  editing.value = null
  Object.assign(newMed, blankForm, { categoryId: categories.value[0]?.id ?? '' })
  showAdd.value = true
}

function openEdit(m: Medicine) {
  clearSelectedImage()
  editing.value = m
  Object.assign(newMed, {
    name: m.name,
    generic: m.generic,
    brand: m.brand,
    categoryId: m.categoryId,
    supplierId: m.supplierId ?? '',
    form: m.form,
    medicineClass: m.medicineClass ?? '',
    strength: m.strength,
    manufacturer: m.manufacturer,
    packUnit: m.packUnit ?? '',
    unitsPerPack: String(m.unitsPerPack ?? 1),
    packPurchasePrice: m.packPurchasePrice == null ? '' : String(m.packPurchasePrice),
    packSellingPrice: m.packSellingPrice == null ? '' : String(m.packSellingPrice),
    barcode: m.barcode ?? '',
    sku: m.sku ?? '',
    purchasePrice: String(m.purchasePrice),
    sellingPrice: String(m.sellingPrice),
    taxRate: String(m.taxRate),
    minStock: String(m.minStock),

  })
  showAdd.value = true
}

const saving = ref(false)

async function saveMedicine() {
  if (saving.value) return // ກັນກົດ Save ຊ້ຳຂະນະທີ່ request ທຳອິດຍັງບໍ່ສຳເລັດ
  if (!newMed.name || !newMed.generic || !newMed.sellingPrice || !newMed.categoryId) {
    toast.show(t('toasts.medicines.requiredFields'), 'warning')
    return
  }
  saving.value = true

  const body = {
    name: newMed.name,
    genericName: newMed.generic,
    brand: newMed.brand,
    categoryId: newMed.categoryId,
    supplierId: newMed.supplierId || null,
    form: newMed.form,
    medicineClass: newMed.medicineClass || null,
    strength: newMed.strength,
    manufacturer: newMed.manufacturer,
    packUnit: newMed.packUnit,
    unitsPerPack: Number(newMed.unitsPerPack || 1),
    packPurchasePrice: newMed.packPurchasePrice === '' ? null : Number(newMed.packPurchasePrice),
    packSellingPrice: newMed.packSellingPrice === '' ? null : Number(newMed.packSellingPrice),
    barcode: newMed.barcode || null,
    sku: newMed.sku || null,
    purchasePrice: Number(newMed.purchasePrice || 0),
    sellingPrice: Number(newMed.sellingPrice),
    taxRate: Number(newMed.taxRate || 0),
    minStock: Number(newMed.minStock || 0),
  }

  const wasEditing = Boolean(editing.value)
  try {
    let savedMedicine: Medicine
    if (editing.value) {
      const { data } = await api.put<Medicine>(`/medicines/${editing.value.id}`, body)
      savedMedicine = data
    } else {
      const { data } = await api.post<Medicine>('/medicines', body)
      savedMedicine = data
      editing.value = data
    }

    const existingIndex = medicines.value.findIndex((x) => x.id === savedMedicine.id)
    if (existingIndex === -1) medicines.value.unshift(savedMedicine)
    else medicines.value[existingIndex] = savedMedicine

    if (imageFile.value) {
      const { data } = await api.post<Medicine>(
        `/medicines/${savedMedicine.id}/image`,
        imageFile.value,
        { headers: { 'Content-Type': imageFile.value.type } },
      )
      savedMedicine = data
      const index = medicines.value.findIndex((x) => x.id === data.id)
      if (index !== -1) medicines.value[index] = data
    }

    if (barcodeImageFile.value) {
      const { data } = await api.post<Medicine>(
        `/medicines/${savedMedicine.id}/barcode-image`,
        barcodeImageFile.value,
        { headers: { 'Content-Type': barcodeImageFile.value.type } },
      )
      savedMedicine = data
      const index = medicines.value.findIndex((x) => x.id === data.id)
      if (index !== -1) medicines.value[index] = data
    }

    toast.show(wasEditing ? t('toasts.medicines.updated') : t('toasts.medicines.created'), 'success')
    clearSelectedImage()
    showAdd.value = false
  } catch (e: any) {
    toast.show(apiErrorMessage(e, t) || t('toasts.medicines.saveFailed'), 'error')
  } finally {
    saving.value = false
  }
}

const money = formatMoney
</script>

<template>
  <div class="space-y-5">
    <PageHeader :title="t('pages.medicines.title')" :subtitle="t('pages.medicines.subtitle')">
      <template #actions>
        <Button v-if="canEdit" class="font-display" @click="openAdd">
          <Plus class="w-4 h-4" /> {{ t('pages.medicines.addMedicine') }}
        </Button>
      </template>
    </PageHeader>

    <SectionCard>
      <div class="p-4 flex flex-wrap gap-3 items-center">
        <SearchInput v-model="search" :placeholder="t('pages.medicines.searchPlaceholder')" />
        <SelectInput v-model="categoryFilter" :options="categoryFilterOptions" />
        <SelectInput v-model="formFilter" :options="formFilterOptions" />
        <SelectInput v-model="classificationFilter" :options="classificationFilterOptions" />
        <span class="text-xs text-slate-500 dark:text-slate-400 ml-auto">{{ t('pages.medicines.medicinesFound', { n: filtered.length }) }}</span>
      </div>

      <DataTable
        :headers="[
          t('pages.medicines.colMedicineName'), t('pages.medicines.colGenericName'), t('common.category'),
          t('pages.medicines.colBrand'), t('pages.medicines.colForm'), 'Type', t('pages.medicines.colStrength'),
          t('pages.medicines.colPurchasePerUnit'), t('pages.medicines.colSellingPerUnit'), t('pages.dashboard.minStock'),
          t('common.actions'),
        ]"
      >
        <TableRow v-for="m in filtered" :key="m.id">
          <TableCell>
            <div class="flex items-center gap-2">
              <img v-if="m.imageUrl" :src="m.imageUrl" :alt="m.name" class="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
              <div v-else class="w-8 h-8 bg-blue-50 dark:bg-blue-500/15 rounded-lg flex items-center justify-center flex-shrink-0">
                <Pill class="w-4 h-4 text-blue-500" />
              </div>
              <div>
                <div class="font-medium text-slate-800 dark:text-slate-100 text-sm">{{ m.name }}</div>
              </div>
            </div>
          </TableCell>
          <TableCell><span class="text-slate-500 dark:text-slate-400 text-xs">{{ m.generic }}</span></TableCell>
          <TableCell><Badge variant="muted">{{ m.category }}</Badge></TableCell>
          <TableCell><span class="text-sm text-slate-600 dark:text-slate-300">{{ m.brand }}</span></TableCell>
          <TableCell><span class="text-sm text-slate-600 dark:text-slate-300">{{ m.form }}</span></TableCell>
          <TableCell><Badge v-if="m.medicineClass" variant="muted">{{ m.medicineClass }}</Badge><span v-else class="text-xs text-slate-400">—</span></TableCell>
          <TableCell><span class="font-mono text-xs text-slate-600 dark:text-slate-300">{{ m.strength }}</span></TableCell>
          <TableCell><span class="font-mono text-sm">{{ money(m.purchasePrice) }}</span></TableCell>
          <TableCell><span class="font-mono text-sm font-medium text-slate-800 dark:text-slate-100">{{ money(m.sellingPrice) }}</span></TableCell>
          <TableCell><span class="font-mono text-sm text-slate-500 dark:text-slate-400">{{ m.minStock }}</span></TableCell>
          <TableCell>
            <div class="flex items-center gap-1">
              <button class="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded text-blue-500 transition" @click="openView(m)">
                <Eye class="w-4 h-4" />
              </button>
              <button v-if="canEdit" class="p-1.5 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded text-amber-400 transition" @click="openEdit(m)">
                <Edit2 class="w-4 h-4" />
              </button>
              <button v-if="canEdit" class="p-1.5 hover:bg-red-50 dark:hover:bg-red-500/10 rounded text-red-400 transition" @click="askDelete(m)">
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </TableCell>
        </TableRow>
      </DataTable>

      <div v-if="filtered.length === 0" class="py-16 text-center text-slate-400 text-sm">
        {{ t('pages.medicines.noMatch') }}
      </div>

      <div class="px-4 py-3 border-t border-slate-100 dark:border-slate-700">
        <span class="text-xs text-slate-500 dark:text-slate-400">{{ t('pages.medicines.showingOf', { shown: filtered.length, total: medicines.length }) }}</span>
      </div>
    </SectionCard>

    <!-- ເພີ່ມ/ແກ້ໄຂຢາ -->
    <Modal v-model:open="showAdd" :title="editing ? t('pages.medicines.editMedicine') : t('pages.medicines.addNewMedicine')" size="xl">
      <div class="space-y-5">
        <div>
          <h4 class="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">{{ t('pages.medicines.sectionBasicInfo') }}</h4>
          <FormGrid :cols="2">
            <TextInput v-model="newMed.name" :label="t('pages.medicines.colMedicineName')" placeholder="e.g. Amoxicillin" required />
            <TextInput v-model="newMed.generic" :label="t('pages.medicines.colGenericName')" placeholder="e.g. Amoxicillin Trihydrate" required />
            <TextInput v-model="newMed.brand" :label="t('pages.medicines.brandName')" placeholder="e.g. Amoxil" />
            <SelectInput v-model="newMed.categoryId" :label="t('common.category')" :options="categories.map((c) => ({ value: c.id, label: c.name }))" />
          </FormGrid>
        </div>

        <div>
          <h4 class="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">{{ t('pages.medicines.sectionProductDetails') }}</h4>
          <FormGrid :cols="3">
            <SelectInput v-model="newMed.form" :label="t('pages.medicines.dosageForm')" :options="medicineTypes.map((item) => ({ value: item.name, label: item.name }))" />
            <SelectInput v-model="newMed.medicineClass" label="Type" :options="[{ value: '', label: 'Not classified' }, ...classifications.map((item) => ({ value: item.name, label: item.name }))]" />
            <TextInput v-model="newMed.strength" :label="t('pages.medicines.colStrength')" placeholder="e.g. 500mg" />
            <TextInput v-model="newMed.manufacturer" :label="t('pages.medicines.manufacturer')" placeholder="e.g. GSK" />
            <SelectInput v-model="newMed.unit" label="Stock base unit (count each)" :options="units.map((item) => ({ value: item.name, label: item.name }))" />
            <SelectInput
              v-model="newMed.supplierId"
              :label="t('common.supplier')"
              :options="[{ value: '', label: t('pages.medicines.noSupplier') }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]"
            />
            <TextInput v-model="newMed.barcode" :label="t('pages.medicines.barcode')" placeholder="8901030865068" />
            <TextInput v-model="newMed.sku" :label="t('pages.medicines.sku')" placeholder="AMX-500-CAP" />
            <div class="grid gap-3 md:col-span-3 md:grid-cols-2">
            <div class="space-y-2">
              <label for="medicine-barcode-image" class="block text-xs font-medium text-slate-700 dark:text-slate-300">{{ t('pages.medicines.barcodeImage') }}</label>
              <input
                id="medicine-barcode-image"
                ref="barcodeImageInput"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                class="sr-only"
                tabindex="-1"
                :aria-label="t('pages.medicines.barcodeImage')"
                @change="onBarcodeImageSelected"
              />
              <div
                v-if="!barcodeImageFile"
                role="button"
                tabindex="0"
                class="flex min-h-16 cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed px-3 py-2 text-left transition-colors"
                :class="barcodeImageDragging
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10'
                  : 'border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/60 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-500 dark:hover:bg-blue-500/10'"
                @click="barcodeImageInput?.click()"
                @keydown.enter.prevent="barcodeImageInput?.click()"
                @keydown.space.prevent="barcodeImageInput?.click()"
                @dragenter.prevent="barcodeImageDragging = true"
                @dragover.prevent="barcodeImageDragging = true"
                @dragleave.prevent="onBarcodeImageDragLeave"
                @drop.prevent="onBarcodeImageDrop"
              >
                <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  <Barcode v-if="!barcodeImageDragging" class="h-4 w-4" />
                  <Upload v-else class="h-4 w-4" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {{ barcodeImageFile ? t('pages.medicines.barcodeImageSelected') : t('pages.medicines.barcodeImagePrompt') }}
                  </p>
                  <p class="mt-0.5 text-[11px] leading-tight text-slate-500 dark:text-slate-400">{{ t('pages.medicines.barcodeImageHint') }}</p>
                </div>
                <span class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload class="h-3 w-3" />
                  {{ t('pages.medicines.chooseImage') }}
                </span>
              </div>
              <div
                v-if="barcodeImageFile || editing?.barcodeImageUrl"
                class="relative flex min-h-24 items-center justify-center rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <button
                  type="button"
                  class="flex w-full cursor-zoom-in items-center justify-center"
                  :aria-label="t('pages.medicines.barcodeImagePreview')"
                  @click="openImagePreview(barcodeImagePreview || editing?.barcodeImageUrl, t('pages.medicines.barcodeImagePreview'))"
                >
                  <img
                    :src="barcodeImagePreview || editing?.barcodeImageUrl || ''"
                    :alt="t('pages.medicines.barcodeImagePreview')"
                    class="h-auto max-h-64 w-full object-contain"
                  />
                </button>
                <button
                  v-if="barcodeImageFile"
                  type="button"
                  class="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-500 shadow-sm transition-colors hover:bg-red-50 hover:text-red-600 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                  :aria-label="t('pages.medicines.removeBarcodeImage')"
                  @click.stop="clearBarcodeImageSelection"
                >
                  <X class="h-3 w-3" />
                </button>
              </div>
            </div>
            <div class="space-y-2">
              <label for="medicine-image" class="block text-xs font-medium text-slate-700 dark:text-slate-300">{{ t('pages.medicines.image') }}</label>
              <input
                id="medicine-image"
                ref="imageInput"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                class="sr-only"
                tabindex="-1"
                :aria-label="t('pages.medicines.image')"
                @change="onImageSelected"
              />
              <div
                v-if="!imageFile"
                role="button"
                tabindex="0"
                class="flex min-h-16 cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed px-3 py-2 text-left transition-colors"
                :class="imageDragging
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10'
                  : 'border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/60 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-500 dark:hover:bg-blue-500/10'"
                @click="imageInput?.click()"
                @keydown.enter.prevent="imageInput?.click()"
                @keydown.space.prevent="imageInput?.click()"
                @dragenter.prevent="imageDragging = true"
                @dragover.prevent="imageDragging = true"
                @dragleave.prevent="onImageDragLeave"
                @drop.prevent="onImageDrop"
              >
                <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  <ImagePlus v-if="!imageDragging" class="h-4 w-4" />
                  <Upload v-else class="h-4 w-4" />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {{ imageFile ? t('pages.medicines.imageSelected') : t('pages.medicines.imagePrompt') }}
                  </p>
                  <p class="mt-0.5 text-[11px] leading-tight text-slate-500 dark:text-slate-400">{{ t('pages.medicines.imageHint') }}</p>
                </div>
                <span class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload class="h-3 w-3" />
                  {{ t('pages.medicines.chooseImage') }}
                </span>
              </div>
              <div
                v-if="imageFile || editing?.imageUrl"
                class="relative flex min-h-24 items-center justify-center rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <button
                  type="button"
                  class="flex w-full cursor-zoom-in items-center justify-center"
                  :aria-label="t('pages.medicines.imagePreview')"
                  @click="openImagePreview(imagePreview || editing?.imageUrl, t('pages.medicines.imagePreview'))"
                >
                  <img
                    :src="imagePreview || editing?.imageUrl || ''"
                    :alt="t('pages.medicines.imagePreview')"
                    class="h-auto max-h-64 w-full rounded object-contain"
                  />
                </button>
                <button
                  v-if="imageFile"
                  type="button"
                  class="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-500 shadow-sm transition-colors hover:bg-red-50 hover:text-red-600 dark:bg-slate-800/90 dark:text-slate-300 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                  :aria-label="t('pages.medicines.removeImage')"
                  @click.stop="clearProductImageSelection"
                >
                  <X class="h-3 w-3" />
                </button>
              </div>
            </div>
            </div>
          </FormGrid>
        </div>

        <div>
          <h4 class="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">{{ t('pages.medicines.sectionPricing') }}</h4>
          <FormGrid :cols="3">
            <TextInput v-model="newMed.purchasePrice" :label="t('pages.medicines.purchasePricePerUnit')" type="number" placeholder="0" />
            <TextInput v-model="newMed.sellingPrice" :label="t('pages.medicines.sellingPricePerUnit')" type="number" placeholder="0" required />
            <TextInput v-model="newMed.packPurchasePrice" :label="t('pages.medicines.packPurchasePrice')" type="number" placeholder="0" />
            <TextInput v-model="newMed.packSellingPrice" :label="t('pages.medicines.packSellingPrice')" type="number" placeholder="0" />
            <TextInput v-model="newMed.taxRate" :label="t('pages.medicines.taxPercent')" type="number" placeholder="0" />
            <TextInput v-model="newMed.minStock" :label="t('pages.medicines.minimumStock')" type="number" placeholder="10" />
          </FormGrid>
        </div>


        <!-- TODO: ຈຳນວນສະຕັອກ, batch, ວັນໝົດອາຍຸ ຈະເພີ່ມຕອນເຮັດ Batch/FEFO model (ຮອບຕໍ່ໄປ) -->

        <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-700">
          <Button variant="outline" @click="showAdd = false">{{ t('common.cancel') }}</Button>
          <Button :disabled="saving" @click="saveMedicine">{{ saving ? t('common.saving') : (editing ? t('common.saveChanges') : t('pages.medicines.saveMedicine')) }}</Button>
        </div>
      </div>
    </Modal>

    <Modal
      :open="imageToView !== null"
      :title="t('pages.medicines.imageViewerTitle')"
      size="2xl"
      @update:open="(open) => !open && (imageToView = null)"
    >
      <div v-if="imageToView" class="flex min-h-40 items-center justify-center rounded-lg bg-slate-50 p-2 dark:bg-slate-900">
        <img :src="imageToView.src" :alt="imageToView.alt" class="max-h-[75vh] max-w-full object-contain" />
      </div>
    </Modal>

    <!-- ລາຍລະອຽດຢາ -->
    <Modal :open="viewMed !== null" :title="t('pages.medicines.medicineDetails')" size="lg" @update:open="(v) => !v && (viewMed = null)">
      <div v-if="viewMed" class="space-y-5">
        <div class="flex items-start gap-4 pb-4 border-b border-slate-100 dark:border-slate-700">
          <div class="w-16 h-16 bg-blue-50 dark:bg-blue-500/15 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
            <img v-if="viewMed.imageUrl" :src="viewMed.imageUrl" :alt="viewMed.name" class="w-full h-full object-cover" />
            <Pill v-else class="w-8 h-8 text-blue-500" />
          </div>
          <div class="flex-1">
            <div class="flex items-center gap-2">
              <h2 class="text-lg font-bold text-slate-800 dark:text-slate-100 font-display">{{ viewMed.name }}</h2>
            </div>
            <p class="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{{ viewMed.generic }} · {{ viewMed.brand }}</p>
            <p class="text-xs text-slate-400 mt-1">{{ viewMed.form }} · {{ viewMed.strength }} · {{ viewMed.category }}<span v-if="viewMed.medicineClass"> · {{ viewMed.medicineClass }}</span></p>
          </div>
          <div class="text-right">
            <div class="text-2xl font-bold text-slate-800 dark:text-slate-100 font-display">{{ money(viewMed.sellingPrice) }}</div>
            <div class="text-xs text-slate-500 dark:text-slate-400">{{ t('pages.medicines.sellingPricePerUnit') }}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-5">
          <div class="space-y-3">
            <DetailRow :label="t('pages.medicines.barcode')" :value="viewMed.barcode || '—'" mono />
        <div v-if="viewMed.barcodeImageUrl" class="space-y-2">
          <div class="text-xs font-medium text-slate-500">Barcode image</div>
          <img :src="viewMed.barcodeImageUrl" :alt="`${viewMed.name} barcode`" class="max-h-24 max-w-full object-contain border rounded p-2" />
        </div>
            <DetailRow :label="t('pages.medicines.sku')" :value="viewMed.sku || '—'" mono />
            <DetailRow :label="t('pages.medicines.manufacturer')" :value="viewMed.manufacturer || '—'" />
            <DetailRow :label="t('common.supplier')" :value="viewMed.supplier || '—'" />
          </div>
          <div class="space-y-3">
            <DetailRow :label="t('pages.medicines.minimumStock')" :value="String(viewMed.minStock)" mono />
            <DetailRow :label="t('pages.medicines.purchasePricePerUnit')" :value="money(viewMed.purchasePrice)" mono />
            <DetailRow :label="t('pages.medicines.sellingPricePerUnit')" :value="money(viewMed.sellingPrice)" mono />
            <DetailRow :label="t('pages.medicines.packPurchasePrice')" :value="viewMed.packPurchasePrice == null ? '—' : money(viewMed.packPurchasePrice)" mono />
            <DetailRow :label="t('pages.medicines.packSellingPrice')" :value="viewMed.packSellingPrice == null ? '—' : money(viewMed.packSellingPrice)" mono />
            <DetailRow :label="t('pages.medicines.taxRate')" :value="`${viewMed.taxRate}%`" mono />
          </div>
        </div>

        <p class="text-xs text-slate-400 border-t border-slate-100 dark:border-slate-700 pt-3">
          {{ t('pages.medicines.historyNote') }}
        </p>
      </div>
    </Modal>

    <ConfirmModal
      v-model:open="showDelete"
      :title="t('pages.medicines.deleteTitle')"
      :message="t('pages.medicines.deleteMessage', { name: deleteMed?.name ?? '' })"
      @confirm="confirmDelete"
    />
  </div>
</template>
