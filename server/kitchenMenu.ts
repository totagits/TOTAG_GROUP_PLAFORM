import { randomUUID } from "node:crypto";
import { z } from "zod";
import { KITCHEN_CATALOG, type KitchenProduct } from "../shared/kitchenCatalog";
import { pool } from "./db";

const imageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const maxPhotoBytes = 4 * 1024 * 1024;
export const kitchenMenuId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
export const kitchenMenuInput = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(1).max(800),
  category: z.enum(["meal", "tray", "juice"]),
  sidesEligible: z.boolean(),
  published: z.boolean(),
  revision: z.number().int().nonnegative(),
  variants: z.array(z.object({
    id: kitchenMenuId,
    label: z.string().trim().min(1).max(80),
    priceCents: z.number().int().positive().max(20_000_000).nullable(),
  }).strict()).min(1).max(12).refine(choices => choices.length === new Set(choices.map(choice => choice.id)).size),
  photo: z.object({
    type: z.enum(imageTypes),
    data: z.string().min(16).max(Math.ceil(maxPhotoBytes / 3) * 4),
  }).strict().optional(),
}).strict();

type MenuInput = z.infer<typeof kitchenMenuInput>;
type MenuRow = { id: string; product: KitchenProduct; published: boolean; revision: number; photoType: string | null };
export type KitchenMenuEntry = KitchenProduct & { published: boolean; revision: number };

let schemaReady: Promise<void> | undefined;
function ensureMenuTable() {
  schemaReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS kitchen_menu_items (
      id TEXT PRIMARY KEY, product JSONB NOT NULL, published BOOLEAN NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1, photo_type TEXT, photo BYTEA,
      updated_by INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `).then(() => {}).catch(error => { schemaReady = undefined; throw error; });
  return schemaReady;
}

function entry(row: MenuRow): KitchenMenuEntry {
  return {
    ...row.product,
    id: row.id,
    imageUrl: row.photoType ? `/api/kitchen/catalog/photos/${row.id}?v=${row.revision}` : row.product.imageUrl,
    published: row.published,
    revision: row.revision,
  };
}

export async function readKitchenMenu() {
  await ensureMenuTable();
  const { rows } = await pool.query<MenuRow>(`
    SELECT id, product, published, revision, photo_type AS "photoType"
    FROM kitchen_menu_items ORDER BY id
  `);
  const menu = new Map<string, KitchenMenuEntry>(KITCHEN_CATALOG.map(product => [
    product.id, { ...product, published: true, revision: 0 },
  ]));
  for (const row of rows) menu.set(row.id, entry(row));
  return [...menu.values()];
}

export function decodeKitchenMenuPhoto(photo: NonNullable<MenuInput["photo"]>) {
  const data = Buffer.from(photo.data, "base64");
  if (data.length > maxPhotoBytes || data.toString("base64") !== photo.data) return null;
  if (photo.type === "image/jpeg") {
    return data.subarray(0, 3).equals(Buffer.from([255, 216, 255])) &&
      data.subarray(-2).equals(Buffer.from([255, 217])) ? data : null;
  }
  if (photo.type === "image/png") {
    return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      data.toString("ascii", 12, 16) === "IHDR" ? data : null;
  }
  return data.length >= 20 && data.toString("ascii", 0, 4) === "RIFF" &&
    data.toString("ascii", 8, 12) === "WEBP" && data.readUInt32LE(4) + 8 === data.length ? data : null;
}

export async function saveKitchenMenuItem(id: string | undefined, input: MenuInput, photo: Buffer | null, staffId: number) {
  await ensureMenuTable();
  const productId = id ?? randomUUID();
  const base = KITCHEN_CATALOG.find(product => product.id === productId);
  if ((id && input.revision === 0 && !base) || (!id && input.revision !== 0)) return null;
  const product: KitchenProduct = {
    id: productId, name: input.name, description: input.description, category: input.category,
    variants: input.variants, sidesEligible: input.sidesEligible, emoji: base?.emoji ?? "", imageUrl: base?.imageUrl,
  };
  const values = [productId, JSON.stringify(product), input.published, input.photo?.type ?? null, photo, staffId];
  const returning = 'RETURNING id, product, published, revision, photo_type AS "photoType"';
  const result = input.revision === 0
    ? await pool.query<MenuRow>(`
        INSERT INTO kitchen_menu_items (id, product, published, photo_type, photo, updated_by)
        VALUES ($1, $2::jsonb, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING ${returning}
      `, values)
    : await pool.query<MenuRow>(`
        UPDATE kitchen_menu_items SET product=$2::jsonb, published=$3, photo_type=COALESCE($4, photo_type),
          photo=COALESCE($5, photo), revision=revision+1, updated_by=$6, updated_at=now()
        WHERE id=$1 AND revision=$7 ${returning}
      `, [...values, input.revision]);
  return result.rows[0] ? entry(result.rows[0]) : null;
}

export async function readKitchenMenuPhoto(id: string) {
  await ensureMenuTable();
  const result = await pool.query<{ photo: Buffer; type: string }>(`
    SELECT photo, photo_type AS type FROM kitchen_menu_items WHERE id=$1 AND published AND photo IS NOT NULL
  `, [id]);
  return result.rows[0];
}
