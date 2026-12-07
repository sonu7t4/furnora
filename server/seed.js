/* Loads server/data/catalog.js into PostgreSQL (idempotent upsert). Run: npm run seed */
const db = require("./db");

function searchText(product, room, category) {
  return [product.name, product.shortName, product.finish, product.type, product.materials, product.description, room.label, category.label, ...product.keywords]
    .join(" ")
    .toLowerCase();
}

async function seed({ onlyIfEmpty = false } = {}) {
  const catalog = require("./data/catalog");
  if (onlyIfEmpty) {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM products");
    if (rows[0].n > 0) return; // later catalogue changes: run `npm run seed`
  }

  const rooms = new Map(catalog.rooms.map((r) => [r.id, r]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));

  const client = await db.getPool().connect();
  try {
    await client.query("BEGIN");
    for (const [i, r] of catalog.rooms.entries()) {
      await client.query(
        "INSERT INTO rooms (id, label, image, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET label=$2, image=$3, sort_order=$4 WHERE rooms.origin = 'catalog'",
        [r.id, r.label, r.image, i]
      );
    }
    for (const [i, c] of catalog.categories.entries()) {
      await client.query(
        "INSERT INTO categories (id, label, description, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET label=$2, description=$3, sort_order=$4 WHERE categories.origin = 'catalog'",
        [c.id, c.label, c.description, i]
      );
    }
    for (const p of catalog.products) {
      const room = rooms.get(p.room);
      const category = categories.get(p.category);
      if (!room || !category) throw new Error(`Product ${p.id} references an unknown room/category`);
      await client.query(
        `INSERT INTO products (id,name,short_name,room_id,category_id,type,finish,price,rating,reviews,added,image,room_image,description,dimensions,materials,finishes,specs,keywords,model,search_text,stock_qty)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO UPDATE SET name=$2,short_name=$3,room_id=$4,category_id=$5,type=$6,finish=$7,price=$8,rating=$9,reviews=$10,added=$11,image=$12,
           room_image=$13,description=$14,dimensions=$15,materials=$16,finishes=$17,specs=$18,keywords=$19,model=$20,search_text=$21,stock_qty=$22
         WHERE products.origin = 'catalog'`,
        [p.id, p.name, p.shortName, p.room, p.category, p.type, p.finish, p.price, p.rating, p.reviews, p.added, p.image, p.roomImage, p.description, p.dimensions, p.materials,
         p.finishes, JSON.stringify(p.specs), p.keywords, p.model ? JSON.stringify(p.model) : null, searchText(p, room, category), p.stock]
      );
    }
    // Remove catalogue products that were dropped from the catalogue (cart/wishlist rows cascade). Admin-managed rows stay.
    await client.query("DELETE FROM products WHERE origin = 'catalog' AND id <> ALL($1::text[])", [catalog.products.map((p) => p.id)]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  console.log(`Seeded ${catalog.products.length} products, ${catalog.categories.length} categories, ${catalog.rooms.length} rooms.`);
}

module.exports = { seed, searchText };

if (require.main === module) {
  require("./config");
  seed()
    .then(() => db.close())
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
