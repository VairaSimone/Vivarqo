import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";

export function createSpeciesCatalogRouter() {
  const router = Router();
  router.get("/", requireSession, async (req, res) => {
    const auth = res.locals.auth as AuthContext;
    void auth;
    const parsed = z.object({
      q: z.string().trim().min(1).max(120),
      category: z.enum(["reptiles", "fish", "birds"]).optional(),
    }).safeParse(req.query);
    if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", "Enter a species name to search");
    const query = parsed.data.q;
    const species = await prisma.speciesCatalog.findMany({
      where: {
        ...(parsed.data.category ? { category: parsed.data.category } : {}),
        OR: [
          { scientificName: { contains: query, mode: "insensitive" } },
          { commonName: { contains: query, mode: "insensitive" } },
          { synonyms: { some: { name: { contains: query, mode: "insensitive" } } } },
        ],
      },
      orderBy: [{ scientificName: "asc" }],
      take: 15,
      include: { synonyms: { select: { name: true }, orderBy: { name: "asc" } } },
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).json({ species });
  });
  return router;
}
