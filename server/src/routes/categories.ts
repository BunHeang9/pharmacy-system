import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { requireAuth, requireRole, NOT_CLERK } from "../middleware/auth";
import { asyncHandler } from "../lib/asyncHandler";
import { raw } from "express";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const categoriesRouter = Router();
categoriesRouter.use(requireAuth);

const bodySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().default(""),
  icon: z.string().optional().default("💊"),
});

const toDto = (c: any) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  icon: c.icon,
  imageUrl: c.imageUrl,
  medicines: c._count?.medicines ?? 0,
});
const imageDirectory = path.join(
  process.env.UPLOAD_DIR || path.resolve(process.cwd(), "uploads"),
  "categories",
);

const imageTypes: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
categoriesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        _count: { select: { medicines: { where: { isActive: true } } } },
      },
    });
    res.json(rows.map(toDto));
  }),
);

categoriesRouter.post(
  "/",
  requireRole(...NOT_CLERK),
  asyncHandler(async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "INVALID_INPUT", error: "Invalid data" });
      return;
    }

    const dup = await prisma.category.findUnique({
      where: { name: parsed.data.name },
    });
    if (dup) {
      res.status(409).json({
        code: "DUPLICATE_VALUE",
        field: "name",
        error: "A category with this name already exists",
      });
      return;
    }

    const c = await prisma.category.create({ data: parsed.data });
    res.status(201).json(toDto(c));
  }),
);

categoriesRouter.put(
  "/:id",
  requireRole(...NOT_CLERK),
  asyncHandler(async (req, res) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "INVALID_INPUT", error: "Invalid data" });
      return;
    }
    const c = await prisma.category.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json(toDto(c));
  }),
);

// ບໍ່ລຶບຈິງ — ປິດການໃຊ້ງານ, ແລະ ຫ້າມຖ້າຍັງມີຢາ
categoriesRouter.delete(
  "/:id",
  requireRole(...NOT_CLERK),
  asyncHandler(async (req, res) => {
    const count = await prisma.medicine.count({
      where: { categoryId: req.params.id, isActive: true },
    });
    if (count > 0) {
      res.status(409).json({
        code: "CATEGORY_HAS_MEDICINES",
        count,
        error: `Cannot delete — ${count} medicine(s) still in this category`,
      });
      return;
    }
    await prisma.category.update({
      where: { id: req.params.id },
      data: { isActive: false },
    });
    res.json({ ok: true });
  }),
);

categoriesRouter.post(
  "/:id/image",
  requireRole(...NOT_CLERK),
  raw({ type: Object.keys(imageTypes), limit: "5mb" }),
  asyncHandler(async (req, res) => {
    const contentType = req.headers["content-type"] || "";
    const extension = imageTypes[contentType];

    if (!extension || !Buffer.isBuffer(req.body)) {
      res
        .status(400)
        .json({ code: "INVALID_IMAGE", error: "Invalid image data" });
      return;
    }
    const category = await prisma.category.findUnique({
      where: { id: req.params.id },
    });
    if (!category || !category.isActive) {
      res
        .status(404)
        .json({ code: "CATEGORY_NOT_FOUND", error: "Category not found" });
      return;
    }

    const filename = `${randomUUID()}${extension}`;
    const filepath = path.join(imageDirectory, filename);
    await mkdir(imageDirectory, { recursive: true });
    await writeFile(filepath, req.body);

    let updated;
    try {
      updated = await prisma.category.update({
        where: { id: category.id },
        data: { imageUrl: `/uploads/categories/${filename}` },
        include: {
          _count: { select: { medicines: { where: { isActive: true } } } },
        },
      });
    } catch (error) {
      await rm(filepath, { force: true });
      throw error;
    }
    if (category.imageUrl?.startsWith("/uploads/categories/")) {
      await rm(path.join(imageDirectory, path.basename(category.imageUrl)), {
        force: true,
      });
    }

    res.json(toDto(updated));
  }),
);
