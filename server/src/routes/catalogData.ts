import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma'
import { requireAuth, requireRole, NOT_CLERK } from '../middleware/auth'
import { asyncHandler } from '../lib/asyncHandler'

export const catalogDataRouter = Router()
catalogDataRouter.use(requireAuth)

const schemas = {
  types: { model: 'medicineType', label: 'medicine type' },
  units: { model: 'unit', label: 'unit' },
} as const

type Kind = keyof typeof schemas
function getKind(value: string): Kind | null {
  return value === 'types' || value === 'units' ? value : null
}

const bodySchema = z.object({ name: z.string().trim().min(1).max(80) })
const typeKind = z.enum(['FORM', 'CLASSIFICATION'])

catalogDataRouter.get('/conversions', asyncHandler(async (_req, res) => {
  const medicines = await prisma.medicine.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: {
      id: true, name: true, strength: true, unit: true, packUnit: true, unitsPerPack: true,
      packLevels: { where: { isActive: true }, orderBy: { conversionFactor: 'asc' }, select: { id: true, name: true, conversionFactor: true } },
    },
  })
  res.json(medicines.map((medicine) => ({
    ...medicine,
    unit: medicine.unit || 'unit',
    unitsPerPack: medicine.unitsPerPack || 1,
  })))
}))

catalogDataRouter.put('/conversions/:medicineId', requireRole(...NOT_CLERK), asyncHandler(async (req, res) => {
  const parsed = z.object({
    saleUnit: z.string().trim().max(80).default(''),
    unitsPerSalePack: z.coerce.number().int().positive().default(1),
    purchasePacks: z.array(z.object({ name: z.string().trim().min(1).max(80), conversionFactor: z.coerce.number().int().positive() })).default([]),
  }).safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ code: 'INVALID_INPUT', error: 'Enter a valid unit and conversion quantity' })
  const medicine = await prisma.medicine.findUnique({ where: { id: req.params.medicineId }, select: { id: true, unit: true } })
  if (!medicine) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Medicine not found' })
  const names = [...new Set([parsed.data.saleUnit, ...parsed.data.purchasePacks.map((pack) => pack.name)].filter(Boolean))]
  if (new Set(parsed.data.purchasePacks.map((pack) => pack.name)).size !== parsed.data.purchasePacks.length) {
    return void res.status(400).json({ code: 'DUPLICATE_UNIT', error: 'Each purchase unit can only be listed once' })
  }
  const knownUnits = await prisma.unit.findMany({ where: { name: { in: names } }, select: { name: true } })
  if (knownUnits.length !== names.length) return void res.status(400).json({ code: 'UNKNOWN_UNIT', error: 'Add each unit to the Units list before using it in a conversion' })
  if (parsed.data.saleUnit && parsed.data.saleUnit === (medicine.unit || 'unit') && parsed.data.unitsPerSalePack !== 1) {
    return void res.status(400).json({ code: 'INVALID_CONVERSION', error: 'The sale unit cannot convert to itself by more than one' })
  }
  const matchingSalePack = parsed.data.purchasePacks.find((pack) => pack.name === parsed.data.saleUnit)
  if (matchingSalePack && matchingSalePack.conversionFactor !== parsed.data.unitsPerSalePack) {
    return void res.status(400).json({ code: 'INVALID_CONVERSION', error: 'The same package must use the same conversion for sales and purchases' })
  }
  const purchaseNames = parsed.data.purchasePacks.map((pack) => pack.name)
  await prisma.$transaction(async (tx) => {
    await tx.medicine.update({
      where: { id: medicine.id },
      data: { packUnit: parsed.data.saleUnit || null, unitsPerPack: parsed.data.saleUnit ? parsed.data.unitsPerSalePack : 1 },
    })
    await tx.medicinePackLevel.updateMany({ where: { medicineId: medicine.id, isActive: true, name: { notIn: purchaseNames } }, data: { isActive: false } })
    for (const pack of parsed.data.purchasePacks) {
      await tx.medicinePackLevel.upsert({
        where: { medicineId_name: { medicineId: medicine.id, name: pack.name } },
        create: { medicineId: medicine.id, ...pack, isActive: true },
        update: { conversionFactor: pack.conversionFactor, isActive: true },
      })
    }
  })
  res.json({ ok: true })
}))

catalogDataRouter.get('/:kind', asyncHandler(async (req, res) => {
  const kind = getKind(req.params.kind)
  if (!kind) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Catalog not found' })
  if (kind === 'types') {
    const requestedKind = typeKind.safeParse(req.query.kind)
    const rows = await prisma.medicineType.findMany({
      where: requestedKind.success ? { kind: requestedKind.data } : {},
      orderBy: { name: 'asc' },
    })
    return void res.json(await Promise.all(rows.map(async (row) => {
      const medicineCount = row.kind === 'CLASSIFICATION'
        ? await prisma.medicine.count({ where: { medicineClass: row.name, isActive: true } })
        : await prisma.medicine.count({ where: { form: row.name, isActive: true } })
      return { ...row, medicineCount }
    })))
  }
  const rows = await prisma.unit.findMany({ orderBy: { name: 'asc' } })
  const medicines = await prisma.medicine.findMany({ where: { isActive: true }, select: { unit: true, packUnit: true } })
  const data = await Promise.all(rows.map(async (row) => ({
    ...row,
    medicineCount: medicines.filter((medicine) => medicine.unit === row.name || medicine.packUnit === row.name).length
      + await prisma.medicinePackLevel.count({ where: { name: row.name, isActive: true } }),
  })))
  return void res.json(data)
}))

catalogDataRouter.post('/:kind', requireRole(...NOT_CLERK), asyncHandler(async (req, res) => {
  const kind = getKind(req.params.kind)
  const parsed = bodySchema.extend({ kind: typeKind.default('FORM') }).safeParse(req.body)
  if (!kind) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Catalog not found' })
  if (!parsed.success) return void res.status(400).json({ code: 'INVALID_INPUT', error: 'Enter a name' })
  const model: any = prisma[schemas[kind].model]
  const { kind: valueKind, ...data } = parsed.data
  const row = await model.create({ data: kind === 'types' ? { ...data, kind: valueKind } : data })
  res.status(201).json({ ...row, medicineCount: 0 })
}))

catalogDataRouter.put('/:kind/:id', requireRole(...NOT_CLERK), asyncHandler(async (req, res) => {
  const kind = getKind(req.params.kind)
  const parsed = bodySchema.extend({ kind: typeKind.optional() }).safeParse(req.body)
  if (!kind) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Catalog not found' })
  if (!parsed.success) return void res.status(400).json({ code: 'INVALID_INPUT', error: 'Enter a name' })
  const model: any = prisma[schemas[kind].model]
  const before = await model.findUnique({ where: { id: req.params.id } })
  if (!before) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Record not found' })
  await prisma.$transaction(async (tx) => {
    if (kind === 'types') {
      if (before.kind === 'CLASSIFICATION') {
        await tx.medicine.updateMany({ where: { medicineClass: before.name }, data: { medicineClass: parsed.data.name } })
      } else {
        await tx.medicine.updateMany({ where: { form: before.name }, data: { form: parsed.data.name } })
      }
    }
    else {
      await tx.medicine.updateMany({ where: { unit: before.name }, data: { unit: parsed.data.name } })
      await tx.medicine.updateMany({ where: { packUnit: before.name }, data: { packUnit: parsed.data.name } })
      await tx.medicinePackLevel.updateMany({ where: { name: before.name }, data: { name: parsed.data.name } })
    }
    const catalogModel: any = tx[schemas[kind].model]
    const { kind: _kind, ...data } = parsed.data
    await catalogModel.update({ where: { id: req.params.id }, data })
  })
  const updated = await model.findUnique({ where: { id: req.params.id } })
  let medicineCount: number
  if (kind === 'types') {
    medicineCount = before.kind === 'CLASSIFICATION'
      ? await prisma.medicine.count({ where: { medicineClass: parsed.data.name, isActive: true } })
      : await prisma.medicine.count({ where: { form: parsed.data.name, isActive: true } })
  } else {
    medicineCount = await prisma.medicine.count({ where: { isActive: true, OR: [{ unit: parsed.data.name }, { packUnit: parsed.data.name }] } })
      + await prisma.medicinePackLevel.count({ where: { name: parsed.data.name, isActive: true } })
  }
  res.json({ ...updated, medicineCount })
}))

catalogDataRouter.delete('/:kind/:id', requireRole(...NOT_CLERK), asyncHandler(async (req, res) => {
  const kind = getKind(req.params.kind)
  if (!kind) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Catalog not found' })
  const model: any = prisma[schemas[kind].model]
  const row = await model.findUnique({ where: { id: req.params.id } })
  if (!row) return void res.status(404).json({ code: 'NOT_FOUND', error: 'Record not found' })
  let medicineCount: number
  if (kind === 'types') {
    medicineCount = row.kind === 'CLASSIFICATION'
      ? await prisma.medicine.count({ where: { medicineClass: row.name, isActive: true } })
      : await prisma.medicine.count({ where: { form: row.name, isActive: true } })
  } else {
    medicineCount = await prisma.medicine.count({ where: { isActive: true, OR: [{ unit: row.name }, { packUnit: row.name }] } })
      + await prisma.medicinePackLevel.count({ where: { name: row.name, isActive: true } })
  }
  if (medicineCount) return void res.status(409).json({ code: 'CATALOG_IN_USE', count: medicineCount, error: `This ${schemas[kind].label} is used by ${medicineCount} medicine(s)` })
  await model.delete({ where: { id: req.params.id } })
  res.json({ ok: true })
}))
