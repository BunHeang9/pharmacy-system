<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Beaker, Ruler, Plus, Pencil, Trash2, Boxes, Settings2 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import api from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useToast } from '@/stores/toast'
import { apiErrorMessage } from '@/lib/apiError'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatCard from '@/components/ui/StatCard.vue'
import SectionCard from '@/components/ui/SectionCard.vue'
import Button from '@/components/ui/Button.vue'
import TextInput from '@/components/ui/TextInput.vue'
import Modal from '@/components/ui/Modal.vue'
import ConfirmModal from '@/components/ui/ConfirmModal.vue'
import EmptyState from '@/components/ui/EmptyState.vue'

const props = defineProps<{ kind: 'types' | 'units'; typeMode?: 'FORM' | 'CLASSIFICATION' }>()
const { t } = useI18n()
const auth = useAuth()
const toast = useToast()
const isType = computed(() => props.kind === 'types')
const typeKind = computed(() => props.typeMode ?? 'FORM')
const title = computed(() => isType.value ? (typeKind.value === 'FORM' ? 'Medicine Kinds' : 'Medicine Types') : 'Units')
const subtitle = computed(() => isType.value
  ? typeKind.value === 'FORM' ? 'Manage medicine kinds such as oral tablets and capsules.' : 'Manage medicine types such as household medicine and prescription.'
  : 'Maintain the units used to count medicines and their packages, such as tablets, bottles, boxes, and packs.')
const detail = computed(() => isType.value
  ? typeKind.value === 'FORM' ? 'Kind describes the medicine form, such as oral tablet, oral capsule, syrup, or ointment.' : 'Type groups medicines by a classification, such as household medicine or prescription.'
  : 'Stock units define how you count or sell medicine. For example, a Capsule medicine can be counted in capsules, sold as strips, and purchased by the box.')
const icon = computed(() => isType.value ? Beaker : Ruler)
const endpoint = computed(() => `/catalog-data/${props.kind}`)
const canEdit = computed(() => auth.user?.role !== 'PHARMACY_CLERK')

interface CatalogValue { id: string; name: string; medicineCount: number }
interface ConversionMedicine {
  id: string; name: string; strength: string | null; unit: string; packUnit: string | null; unitsPerPack: number
  packLevels: { id: string; name: string; conversionFactor: number }[]
}
const rows = ref<CatalogValue[]>([])
const conversionMedicines = ref<ConversionMedicine[]>([])
const loading = ref(false)
const modalOpen = ref(false)
const conversionOpen = ref(false)
const saving = ref(false)
const editing = ref<CatalogValue | null>(null)
const name = ref('')
const deleteTarget = ref<CatalogValue | null>(null)
const confirmDelete = ref(false)
const conversionMedicine = ref<ConversionMedicine | null>(null)
const saleUnit = ref('')
const unitsPerSalePack = ref('1')
const purchasePacks = ref<{ name: string; conversionFactor: string }[]>([])

async function load() {
  loading.value = true
  try {
    const { data } = await api.get<CatalogValue[]>(endpoint.value, isType.value ? { params: { kind: typeKind.value } } : undefined)
    rows.value = data
    if (props.kind === 'units') {
      const conversions = await api.get<ConversionMedicine[]>('/catalog-data/conversions')
      conversionMedicines.value = conversions.data
    }
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || `Could not load ${title.value.toLowerCase()}.`, 'error')
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(() => [props.kind, props.typeMode], () => void load())
function openAdd() {
  editing.value = null
  name.value = ''
  modalOpen.value = true
}
function openEdit(row: CatalogValue) {
  editing.value = row
  name.value = row.name
  modalOpen.value = true
}
async function save() {
  const value = name.value.trim()
  if (!value || saving.value) return
  saving.value = true
  try {
    if (editing.value) await api.put(`${endpoint.value}/${editing.value.id}`, { name: value, ...(isType.value ? { kind: typeKind.value } : {}) })
    else await api.post(endpoint.value, { name: value, ...(isType.value ? { kind: typeKind.value } : {}) })
    toast.show(`${title.value.slice(0, -1)} ${editing.value ? 'updated' : 'added'}.`, 'success')
    modalOpen.value = false
    await load()
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || `Could not save ${title.value.toLowerCase()}.`, 'error')
  } finally {
    saving.value = false
  }
}
async function remove() {
  if (!deleteTarget.value) return
  try {
    await api.delete(`${endpoint.value}/${deleteTarget.value.id}`)
    toast.show(`${title.value.slice(0, -1)} deleted.`, 'success')
    deleteTarget.value = null
    await load()
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || `Could not delete ${title.value.toLowerCase()}.`, 'error')
  }
}
function openConversions(medicine: ConversionMedicine) {
  conversionMedicine.value = medicine
  saleUnit.value = medicine.packUnit || ''
  unitsPerSalePack.value = String(medicine.unitsPerPack || 1)
  purchasePacks.value = medicine.packLevels.map((pack) => ({ name: pack.name, conversionFactor: String(pack.conversionFactor) }))
  conversionOpen.value = true
}
function addPurchasePack() {
  purchasePacks.value.push({ name: '', conversionFactor: '1' })
}
async function saveConversions() {
  if (!conversionMedicine.value || saving.value) return
  saving.value = true
  try {
    await api.put(`/catalog-data/conversions/${conversionMedicine.value.id}`, {
      saleUnit: saleUnit.value,
      unitsPerSalePack: Number(unitsPerSalePack.value || 1),
      purchasePacks: purchasePacks.value
        .filter((pack) => pack.name.trim())
        .map((pack) => ({ name: pack.name, conversionFactor: Number(pack.conversionFactor) })),
    })
    toast.show('Medicine unit conversions saved.', 'success')
    conversionOpen.value = false
    await load()
  } catch (error) {
    toast.show(apiErrorMessage(error, t) || 'Could not save unit conversions.', 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <PageHeader :title="title" :subtitle="subtitle">
      <template #actions>
        <Button v-if="canEdit" @click="openAdd"><Plus class="w-4 h-4" /> Add {{ isType ? (typeKind === 'FORM' ? 'Kind' : 'Type') : 'Unit' }}</Button>
      </template>
    </PageHeader>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <StatCard :title="`Total ${title}`" :value="rows.length" :color="isType ? 'purple' : 'teal'">
        <template #icon><component :is="icon" class="w-5 h-5" /></template>
      </StatCard>
      <StatCard title="Medicines using these values" :value="rows.reduce((sum, row) => sum + row.medicineCount, 0)" color="blue">
        <template #icon><Boxes class="w-5 h-5" /></template>
      </StatCard>
    </div>

    <SectionCard>
      <div class="flex items-start gap-3 border-b border-slate-100 dark:border-slate-700 px-5 py-4">
        <div class="rounded-lg bg-blue-50 dark:bg-blue-500/10 p-2 text-blue-600 dark:text-blue-400"><component :is="icon" class="w-4 h-4" /></div>
        <p class="text-sm text-slate-600 dark:text-slate-300">{{ detail }}</p>
      </div>
      <div v-if="loading" class="py-12 text-center text-sm text-slate-400">Loading...</div>
      <div v-else-if="rows.length === 0" class="py-12 text-center">
        <EmptyState :message="`No ${isType ? (typeKind === 'FORM' ? 'kinds' : 'types') : 'units'} yet. Add one to use it when entering medicine details.`" />
        <Button v-if="canEdit" class="-mt-8" @click="openAdd"><Plus class="w-4 h-4" /> Add first {{ isType ? (typeKind === 'FORM' ? 'kind' : 'type') : 'unit' }}</Button>
      </div>
      <div v-else class="divide-y divide-slate-100 dark:divide-slate-700">
        <div v-for="row in rows" :key="row.id" class="flex items-center gap-4 px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-700/20 transition">
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300"><component :is="icon" class="w-5 h-5" /></div>
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-slate-800 dark:text-slate-100">{{ row.name }}</div>
            <div class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              <template v-if="isType && typeKind === 'FORM'">Kind for {{ row.medicineCount }} medicine{{ row.medicineCount === 1 ? '' : 's' }}</template>
              <template v-else-if="isType">Type for {{ row.medicineCount }} medicine{{ row.medicineCount === 1 ? '' : 's' }}</template>
              <template v-else>Stock or package unit for {{ row.medicineCount }} medicine{{ row.medicineCount === 1 ? '' : 's' }}</template>
            </div>
          </div>
          <div v-if="canEdit" class="flex gap-1">
            <button class="rounded-lg p-2 text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10" aria-label="Edit" @click="openEdit(row)"><Pencil class="w-4 h-4" /></button>
            <button class="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10" aria-label="Delete" @click="deleteTarget = row; confirmDelete = true"><Trash2 class="w-4 h-4" /></button>
          </div>
        </div>
      </div>
    </SectionCard>

    <SectionCard v-if="!isType" title="Medicine packaging conversions">
      <div class="border-b border-slate-100 dark:border-slate-700 px-5 py-4 text-sm text-slate-600 dark:text-slate-300">
        Conversions are medicine-specific. For example, one Box may contain 10 Strips (100 tablets), while a Strip contains 10 tablets.
      </div>
      <div v-if="conversionMedicines.length" class="divide-y divide-slate-100 dark:divide-slate-700">
        <div v-for="medicine in conversionMedicines" :key="medicine.id" class="flex flex-wrap items-center gap-3 px-5 py-4">
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-slate-800 dark:text-slate-100">{{ medicine.name }} <span v-if="medicine.strength" class="font-normal text-slate-500">· {{ medicine.strength }}</span></div>
            <div class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Base: {{ medicine.unit }}
              <span v-if="medicine.packUnit"> · Sell {{ medicine.packUnit }} = {{ medicine.unitsPerPack }} {{ medicine.unit }}<template v-if="medicine.packLevels.length"> · </template></span>
              <span v-for="(pack, index) in medicine.packLevels" :key="pack.id">{{ index ? ', ' : '' }}Buy {{ pack.name }} = {{ pack.conversionFactor }} {{ medicine.unit }}</span>
              <span v-if="!medicine.packUnit && !medicine.packLevels.length"> · No pack conversions set</span>
            </div>
          </div>
          <Button v-if="canEdit" variant="outline" @click="openConversions(medicine)"><Settings2 class="w-4 h-4" /> Configure</Button>
        </div>
      </div>
      <div v-else class="px-5 py-10 text-center text-sm text-slate-400">Add medicines first to configure their pack conversions.</div>
    </SectionCard>

    <Modal v-model:open="modalOpen" :title="`${editing ? 'Edit' : 'Add'} ${isType ? (typeKind === 'FORM' ? 'Medicine Kind' : 'Medicine Type') : 'Unit'}`" size="sm">
      <div class="space-y-5">
        <TextInput v-model="name" :label="isType ? (typeKind === 'FORM' ? 'Kind name' : 'Type name') : 'Unit name'" :placeholder="isType ? (typeKind === 'FORM' ? 'e.g. Oral tablet, Oral capsule' : 'e.g. Household medicine, Prescription') : 'e.g. tablet, bottle, box'" required @keyup.enter="save" />
        <p class="text-xs text-slate-500 dark:text-slate-400">{{ isType ? (typeKind === 'FORM' ? 'Enter the medicine form, such as oral tablet or oral capsule.' : 'Enter the medicine type, such as household medicine or prescription.') : 'Use the name staff will select when recording stock and package details.' }}</p>
        <div class="flex justify-end gap-2"><Button variant="outline" @click="modalOpen = false">{{ t('common.cancel') }}</Button><Button :disabled="saving || !name.trim()" @click="save">{{ saving ? t('common.saving') : t('common.save') }}</Button></div>
      </div>
    </Modal>
    <Modal v-model:open="conversionOpen" title="Medicine unit conversions" size="lg">
      <div v-if="conversionMedicine" class="space-y-5">
        <div class="rounded-xl bg-slate-50 dark:bg-slate-700/40 px-4 py-3">
          <div class="font-semibold text-slate-800 dark:text-slate-100">{{ conversionMedicine.name }} <span v-if="conversionMedicine.strength" class="font-normal text-slate-500">· {{ conversionMedicine.strength }}</span></div>
          <div class="mt-1 text-xs text-slate-500">Base stock unit: {{ conversionMedicine.unit }}</div>
        </div>
        <div class="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div><h4 class="text-sm font-semibold text-slate-800 dark:text-slate-100">Selling package</h4><p class="text-xs text-slate-500 mt-1">The package size used by the point of sale. Leave blank to sell only by the base unit.</p></div>
          <div class="grid grid-cols-2 gap-3">
            <select v-model="saleUnit" class="w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm"><option value="">Sell by base unit only</option><option v-for="unit in rows" :key="unit.id" :value="unit.name">{{ unit.name }}</option></select>
            <TextInput v-model="unitsPerSalePack" label="Base units per sale package" type="number" placeholder="1" />
          </div>
          <p v-if="saleUnit" class="text-xs text-blue-600 dark:text-blue-300">1 {{ saleUnit }} = {{ unitsPerSalePack || 1 }} {{ conversionMedicine.unit }}</p>
        </div>
        <div class="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div class="flex items-start justify-between gap-3"><div><h4 class="text-sm font-semibold text-slate-800 dark:text-slate-100">Purchase packages</h4><p class="text-xs text-slate-500 mt-1">Add every supplier package and its total number of base units.</p></div><Button variant="outline" @click="addPurchasePack"><Plus class="w-4 h-4" /> Add package</Button></div>
          <div v-if="purchasePacks.length" class="space-y-2">
            <div v-for="(pack, index) in purchasePacks" :key="index" class="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
              <div><label class="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Purchase unit</label><select v-model="pack.name" class="w-full rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm"><option value="">Choose unit</option><option v-for="unit in rows" :key="unit.id" :value="unit.name">{{ unit.name }}</option></select></div>
              <TextInput v-model="pack.conversionFactor" label="Base units per package" type="number" placeholder="1" />
              <button class="mb-0.5 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remove package" @click="purchasePacks.splice(index, 1)"><Trash2 class="w-4 h-4" /></button>
            </div>
          </div>
          <p v-else class="text-xs text-slate-400">No purchase packages configured.</p>
        </div>
        <div class="flex justify-end gap-2"><Button variant="outline" @click="conversionOpen = false">{{ t('common.cancel') }}</Button><Button :disabled="saving" @click="saveConversions">{{ saving ? t('common.saving') : t('common.saveChanges') }}</Button></div>
      </div>
    </Modal>
    <ConfirmModal v-model:open="confirmDelete" :title="`Delete ${isType ? 'medicine type' : 'unit'}?`" :message="`Delete ${deleteTarget?.name}? Values in use by medicines cannot be deleted.`" @confirm="remove" />
  </div>
</template>
