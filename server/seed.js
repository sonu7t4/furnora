/* Loads server/data/catalog.js into PostgreSQL (idempotent upsert). Run: npm run seed */
const db = require("./db");
const { hashPassword } = require("./security");

function searchText(product, room, category) {
  return [product.name, product.shortName, product.finish, product.type, product.materials, product.description, room.label, category.label, ...product.keywords]
    .join(" ")
    .toLowerCase();
}

/* ---- Marketplace seed sellers (Lahore) ----
   Seeded ONLY when no seller exists yet; reseeds never delete sellers.
   Ratings/reviews/sales for Ahmed are as specified; the other sellers'
   review/sales counts, phones and @furnora.local emails are plausible
   seed values. All six share the seed password 'furnora123' (change it
   after first sign-in; each stored hash uses its own random salt). */
const SELLERS = [
  { name: "Ahmed Furniture House", email: "ahmed@furnora.local", storeName: "Ahmed Furniture House", storePhone: "0321-1112233", rating: 4.8, reviews: 132, sales: 86, responseTime: "~1 hour", verified: true, topSeller: true },
  { name: "Lahore Wood Works", email: "woodworks@furnora.local", storeName: "Lahore Wood Works", storePhone: "0322-2223344", rating: 4.7, reviews: 98, sales: 64, responseTime: "~2 hours", verified: true, topSeller: false },
  { name: "Sheesham House Lahore", email: "sheesham@furnora.local", storeName: "Sheesham House Lahore", storePhone: "0333-3334455", rating: 4.9, reviews: 154, sales: 102, responseTime: "~1 hour", verified: true, topSeller: true },
  { name: "DHA Furniture Gallery", email: "dha@furnora.local", storeName: "DHA Furniture Gallery", storePhone: "0321-4445566", rating: 4.6, reviews: 87, sales: 57, responseTime: "~2 hours", verified: true, topSeller: false },
  { name: "Gulberg Home Furnishers", email: "gulberg@furnora.local", storeName: "Gulberg Home Furnishers", storePhone: "0332-5556677", rating: 4.5, reviews: 76, sales: 49, responseTime: "~2 hours", verified: false, topSeller: false },
  { name: "Model Town Furniture", email: "modeltown@furnora.local", storeName: "Model Town Furniture", storePhone: "0323-6667788", rating: 4.4, reviews: 61, sales: 38, responseTime: "~2 hours", verified: false, topSeller: false },
];

/* Catalogue positions sold as 'used' (8 of 47); the rest are 'new'. */
const USED_INDEXES = new Set([5, 11, 17, 23, 29, 35, 41, 46]);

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

    // Seed the six Lahore sellers only if no sellers exist yet.
    const existing = await client.query("SELECT count(*)::int AS n FROM users WHERE is_seller = true");
    let sellersSeeded = 0;
    if (existing.rows[0].n === 0) {
      for (const s of SELLERS) {
        // Skip if this email is already taken (e.g. by a non-seller account).
        const taken = await client.query("SELECT id FROM users WHERE lower(email) = $1", [s.email.toLowerCase()]);
        if (taken.rows.length) continue;
        await client.query(
          // Seeded stores hold 7-8 listings each, so they start on Pro (30 listings);
          // a brand-new seller still starts on Basic (3 listings) via the users.plan default.
          `INSERT INTO users (name, email, password_hash, is_seller, store_name, store_city, store_phone, whatsapp,
             seller_rating, seller_reviews, seller_sales, response_time, verified_seller, top_seller, plan)
           VALUES ($1,$2,$3,true,$4,'Lahore',$5,$5,$6,$7,$8,$9,$10,$11,'pro')`,
          [s.name, s.email, await hashPassword("furnora123"), s.storeName, s.storePhone, s.rating, s.reviews, s.sales, s.responseTime, s.verified, s.topSeller]
        );
        sellersSeeded++;
      }
    }
    const { rows: sellerRows } = await client.query("SELECT id FROM users WHERE is_seller = true ORDER BY id");
    const sellerIds = sellerRows.map((r) => r.id);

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
    for (const [i, p] of catalog.products.entries()) {
      const room = rooms.get(p.room);
      const category = categories.get(p.category);
      if (!room || !category) throw new Error(`Product ${p.id} references an unknown room/category`);
      // Round-robin across the sellers; all listings are Lahore, live, Rs 1,500 delivery in 2-3 days.
      const sellerId = sellerIds.length ? sellerIds[i % sellerIds.length] : null;
      const condition = USED_INDEXES.has(i) ? "used" : "new";
      await client.query(
        `INSERT INTO products (id,name,short_name,room_id,category_id,type,finish,price,rating,reviews,added,image,room_image,description,dimensions,materials,finishes,specs,keywords,model,search_text,stock_qty,seller_id,condition,city,delivery_charge,delivery_days,moderation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
         ON CONFLICT (id) DO UPDATE SET name=$2,short_name=$3,room_id=$4,category_id=$5,type=$6,finish=$7,price=$8,rating=$9,reviews=$10,added=$11,image=$12,
           room_image=$13,description=$14,dimensions=$15,materials=$16,finishes=$17,specs=$18,keywords=$19,model=$20,search_text=$21,stock_qty=$22,
           seller_id=$23,condition=$24,city=$25,delivery_charge=$26,delivery_days=$27,moderation=$28
         WHERE products.origin = 'catalog'`,
        [p.id, p.name, p.shortName, p.room, p.category, p.type, p.finish, p.price, p.rating, p.reviews, p.added, p.image, p.roomImage, p.description, p.dimensions, p.materials,
         p.finishes, JSON.stringify(p.specs), p.keywords, p.model ? JSON.stringify(p.model) : null, searchText(p, room, category), p.stock,
         sellerId, condition, "Lahore", 1500, "2-3 days", "live"]
      );
    }
    // Remove catalogue products that were dropped from the catalogue (cart/wishlist rows cascade). Admin-managed rows stay.
    await client.query("DELETE FROM products WHERE origin = 'catalog' AND id <> ALL($1::text[])", [catalog.products.map((p) => p.id)]);
    await client.query("COMMIT");
    console.log(`Seeded ${catalog.products.length} products, ${catalog.categories.length} categories, ${catalog.rooms.length} rooms, ${sellersSeeded} new sellers (${sellerIds.length} sellers total).`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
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
