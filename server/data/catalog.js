/* ==========================================================================
   Furnora — Catalogue seed data (loaded into PostgreSQL by server/seed.js)

   PRICES ARE IN PKR: converted from the original dollar catalogue at
   Rs 75 per dollar and rounded to the nearest Rs 500 (an exact halfway
   case rounds down, e.g. 1890 -> Rs 141,500). Launch city: Lahore.

   3D MODELS
   Models credited to a person are CC0 (public domain) assets from Poly Haven
   (https://polyhaven.com/models); attribution is not required by the licence
   but is shown on each product page. They were converted to single-file GLB
   with 1024px WebP textures. Real-world sizes are measured from the models
   (server/data/model-dims.json: model id -> [x, y, z] in cm).

   Studio images of the new pieces are renders of those same models, so the
   picture always matches the 3D view.
   ========================================================================== */
const fs = require("node:fs");
const path = require("node:path");

let DIMS = {};
try {
  DIMS = JSON.parse(fs.readFileSync(path.join(__dirname, "model-dims.json"), "utf8"));
} catch {
  /* dimensions are optional at seed time */
}

const rooms = [
  { id: "living-room", label: "Living Room", image: "assets/images/rooms/living-room.webp" },
  { id: "bedroom", label: "Bedroom", image: "assets/images/rooms/bedroom.webp" },
  { id: "dining-room", label: "Dining Room", image: "assets/images/rooms/dining-room.webp" },
  { id: "office", label: "Office", image: "assets/images/rooms/office.webp" },
  { id: "outdoor", label: "Outdoor", image: "assets/images/rooms/outdoor.webp" },
];

const categories = [
  { id: "sofas", label: "Sofas & Couches", description: "Sofas, settees and daybeds for easy living." },
  { id: "chairs", label: "Chairs & Recliners", description: "Lounge, rocking and accent chairs." },
  { id: "dining-chairs", label: "Dining Chairs & Stools", description: "Seating for the table and the bar." },
  { id: "benches", label: "Benches & Ottomans", description: "Extra seating and footrests." },
  { id: "coffee-tables", label: "Coffee & Side Tables", description: "Low tables for the living room." },
  { id: "dining-tables", label: "Dining Tables", description: "Tables for dining indoors and out." },
  { id: "desks", label: "Desks & Office", description: "Desks and storage for focused work." },
  { id: "beds", label: "Beds & Daybeds", description: "Frames and daybeds for the bedroom." },
  { id: "cabinets", label: "Wardrobes & Cabinets", description: "Cabinets and bedside storage." },
  { id: "sideboards", label: "Sideboards & TV Units", description: "Low storage and media consoles." },
  { id: "shelving", label: "Bookshelves & Storage", description: "Open shelving for books and objects." },
  { id: "lighting", label: "Lighting", description: "Pendants and lamps." },
  { id: "decor", label: "Decorative Pieces", description: "Mirrors, vases, plants and finishing touches." },
];

const POLY = "Poly Haven (CC0)";

/** Real size from the model, "W 120 × D 60 × H 39 cm" (width = longer horizontal side). */
function size(key) {
  const d = DIMS[key];
  if (!d) return null;
  const [x, y, z] = d;
  return { w: Math.max(x, z), d: Math.min(x, z), h: y };
}

let day = 0; // each new piece is a day older than the last, so "Newest" has a stable order
function newest() {
  return new Date(Date.UTC(2026, 10, 30 - day++)).toISOString().slice(0, 10);
}

/** Build a product around a Poly Haven model. `key` is the model id; the product id is the slug of its name. */
function piece(key, author, p) {
  const s = size(key);
  const dimensions = s ? `W ${s.w} × D ${s.d} × H ${s.h} cm` : p.dimensions;
  const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return {
    id: slug,
    name: p.name,
    shortName: p.name.split(" ")[0],
    room: p.room,
    category: p.category,
    type: p.type,
    finish: p.finish,
    price: p.price,
    rating: p.rating,
    reviews: p.reviews,
    added: newest(),
    image: `assets/images/products/${slug}.webp`,
    roomImage: rooms.find((r) => r.id === p.room).image,
    description: p.description,
    dimensions,
    materials: p.materials,
    finishes: ["natural"],
    specs: [["Overall size", dimensions], ...p.specs],
    keywords: p.keywords,
    modelKey: key,
    model: { src: `assets/models/${slug}.glb`, credit: `${author} · ${POLY}`, cameraOrbit: p.orbit || "-35deg 76deg auto", ...(p.model || {}) },
  };
}

/* ---- Original Furnora collection ---- */
const original = [
  {
    id: "sora-lounge-chair", name: "Sora Lounge Chair", shortName: "Sora", room: "living-room", category: "chairs", type: "Seating",
    finish: "Natural oak / Oatmeal bouclé", price: 51000, rating: 4.8, reviews: 48, added: "2026-10-28",
    image: "assets/images/products/sora-lounge-chair.webp", roomImage: "assets/images/editorial/ar-room-preview.webp",
    description: "A softer place to land. Sora pairs a sculptural oak frame with generous oatmeal bouclé cushions, bringing an easy warmth to your reading corner or living room.",
    dimensions: "W 78 × D 82 × H 76 cm", materials: "Solid oak, bouclé", finishes: ["oatmeal", "taupe", "olive"],
    specs: [["Overall size", "W 78 × D 82 × H 76 cm"], ["Seat height", "42 cm"], ["Frame", "Solid natural oak"], ["Upholstery", "Oatmeal bouclé"], ["Care", "Vacuum gently; spot clean with care."]],
    keywords: ["armchair", "lounge", "bouclé", "oak", "reading chair", "accent chair"],
    model: { src: "assets/models/sora-lounge-chair.glb" },
  },
  {
    id: "forma-sofa", name: "Forma Sofa", shortName: "Forma", room: "living-room", category: "sofas", type: "Seating",
    finish: "Sand linen / Oak", price: 141500, rating: 4.9, reviews: 36, added: "2026-10-21",
    image: "assets/images/products/forma-sofa.webp", roomImage: "assets/images/rooms/living-room.webp",
    description: "Low, generous and quietly confident. Forma wraps deep sand linen cushions around a solid oak base, made for long conversations and slow Sunday afternoons.",
    dimensions: "W 228 × D 96 × H 72 cm", materials: "Solid oak, linen", finishes: ["oatmeal", "taupe", "olive"],
    specs: [["Overall size", "W 228 × D 96 × H 72 cm"], ["Seat height", "41 cm"], ["Frame", "Solid natural oak"], ["Upholstery", "Sand washed linen"], ["Care", "Removable covers; dry clean only."]],
    keywords: ["sofa", "couch", "linen", "three seater", "oak"], model: null,
  },
  {
    id: "pebble-coffee-table", name: "Pebble Coffee Table", shortName: "Pebble", room: "living-room", category: "coffee-tables", type: "Tables",
    finish: "Natural oak", price: 31500, rating: 4.7, reviews: 24, added: "2026-10-14",
    image: "assets/images/products/pebble-coffee-table.webp", roomImage: "assets/images/rooms/living-room.webp",
    description: "A soft, organic silhouette carved in warm oak. Pebble sits low and easy beside any sofa, with rounded edges that invite you to gather around it.",
    dimensions: "W 110 × D 70 × H 36 cm", materials: "Solid oak", finishes: ["oatmeal", "taupe"],
    specs: [["Overall size", "W 110 × D 70 × H 36 cm"], ["Top thickness", "6 cm"], ["Frame", "Solid natural oak"], ["Finish", "Natural oil"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["coffee table", "oak", "organic", "rounded"], model: null,
  },
  {
    id: "aalto-sideboard", name: "Aalto Sideboard", shortName: "Aalto", room: "living-room", category: "sideboards", type: "Storage",
    finish: "Natural oak", price: 84000, rating: 4.8, reviews: 19, added: "2026-10-07",
    image: "assets/images/products/aalto-sideboard.webp", roomImage: "assets/images/rooms/dining-room.webp",
    description: "Four flat oak doors, finely fluted and softly rounded. Aalto keeps everyday clutter out of sight while bringing calm structure to a living or dining room.",
    dimensions: "W 160 × D 45 × H 75 cm", materials: "Solid oak, oak veneer", finishes: ["oatmeal", "taupe"],
    specs: [["Overall size", "W 160 × D 45 × H 75 cm"], ["Storage", "Two adjustable shelves"], ["Frame", "Solid natural oak"], ["Doors", "Push-to-open, soft close"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["sideboard", "cabinet", "storage", "tv unit", "fluted", "oak"],
    // Closest available CC0 model (fluted wooden doors on slim legs). Proportions differ from the photographed piece.
    model: { src: "assets/models/aalto-sideboard.glb", credit: `Patrik Pangerl · ${POLY} (representative model)`, cameraOrbit: "-35deg 76deg auto", approximate: true },
  },
  {
    id: "noma-bed", name: "Noma Bed", shortName: "Noma", room: "bedroom", category: "beds", type: "Beds",
    finish: "Natural oak / Ivory linen", price: 108500, rating: 4.9, reviews: 28, added: "2026-09-30",
    image: "assets/images/products/noma-bed.webp", roomImage: "assets/images/rooms/bedroom.webp",
    description: "Low, grounded and gently curved. Noma's oak frame and upholstered linen headboard turn the bedroom into a place you look forward to returning to.",
    dimensions: "W 170 × L 215 × H 85 cm", materials: "Solid oak, linen", finishes: ["oatmeal", "taupe", "olive"],
    specs: [["Overall size", "W 170 × L 215 × H 85 cm"], ["Mattress size", "160 × 200 cm"], ["Frame", "Solid natural oak"], ["Headboard", "Ivory linen"], ["Care", "Vacuum gently; spot clean with care."]],
    keywords: ["bed", "bedroom", "headboard", "king", "linen", "oak"], model: null,
  },
  {
    id: "miro-dining-table", name: "Miro Dining Table", shortName: "Miro", room: "dining-room", category: "dining-tables", type: "Tables",
    finish: "Natural oak", price: 73500, rating: 4.8, reviews: 31, added: "2026-09-23",
    image: "assets/images/products/miro-dining-table.webp", roomImage: "assets/images/rooms/dining-room.webp",
    description: "An oval oak top on two sculptural bases. Miro seats six with ease and keeps the room open, so every meal feels relaxed and generous.",
    dimensions: "W 200 × D 95 × H 75 cm", materials: "Solid oak", finishes: ["oatmeal", "taupe"],
    specs: [["Overall size", "W 200 × D 95 × H 75 cm"], ["Seats", "6 people"], ["Frame", "Solid natural oak"], ["Finish", "Natural oil"], ["Care", "Wipe with a soft, damp cloth."]],
    keywords: ["dining table", "oval", "oak", "six seater"], model: null,
  },
  {
    id: "etta-dining-chair", name: "Etta Dining Chair", shortName: "Etta", room: "dining-room", category: "dining-chairs", type: "Seating",
    finish: "Natural oak / Oatmeal", price: 19500, rating: 4.7, reviews: 22, added: "2026-09-16",
    image: "assets/images/products/etta-dining-chair.webp", roomImage: "assets/images/rooms/dining-room.webp",
    description: "A gently curved oak backrest and an oatmeal upholstered seat. Etta is light enough to move around and comfortable enough to linger at the table.",
    dimensions: "W 52 × D 54 × H 78 cm", materials: "Solid oak, wool blend", finishes: ["oatmeal", "taupe", "olive"],
    specs: [["Overall size", "W 52 × D 54 × H 78 cm"], ["Seat height", "46 cm"], ["Frame", "Solid natural oak"], ["Upholstery", "Oatmeal wool blend"], ["Care", "Vacuum gently; spot clean with care."]],
    keywords: ["dining chair", "chair", "oak", "upholstered"], model: null,
  },
  {
    id: "linea-desk", name: "Linea Desk", shortName: "Linea", room: "office", category: "desks", type: "Desks",
    finish: "Natural oak", price: 55500, rating: 4.8, reviews: 16, added: "2026-09-09",
    image: "assets/images/products/linea-desk.webp", roomImage: "assets/images/rooms/office.webp",
    description: "A thin oak top on slender tapered legs, with a shallow drawer for the essentials. Linea makes a calm, focused corner in any room.",
    dimensions: "W 130 × D 60 × H 75 cm", materials: "Solid oak", finishes: ["oatmeal", "taupe"],
    specs: [["Overall size", "W 130 × D 60 × H 75 cm"], ["Drawer", "One shallow drawer"], ["Frame", "Solid natural oak"], ["Finish", "Natural oil"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["desk", "office", "work from home", "oak", "drawer"], model: null,
  },
];

/* ---- Heritage & studio collection (each piece is built around a real 3D model) ---- */
const added = [
  piece("sofa_02", "Kirill Sannikov", {
    name: "Vesper Sofa", room: "living-room", category: "sofas", type: "Seating", finish: "Black leather / Walnut stain", price: 161000, rating: 4.7, reviews: 14,
    description: "A button-tufted, rolled-back settee in deep black leather, raised on sweeping walnut-stained legs. Vesper brings a lounge-bar drama to a quiet living room.",
    materials: "Leather, stained hardwood", specs: [["Seats", "2–3 people"], ["Upholstery", "Button-tufted leather"], ["Legs", "Carved stained hardwood"], ["Care", "Wipe with a soft cloth; condition leather yearly."]],
    keywords: ["sofa", "couch", "chesterfield", "tufted", "leather", "settee", "loveseat"],
  }),
  piece("sofa_03", "Fran Calvente", {
    name: "Castello Sofa", room: "living-room", category: "sofas", type: "Seating", finish: "Tapestry / Brown leather", price: 216500, rating: 4.6, reviews: 9,
    description: "A grand carved-frame sofa with rolled brown leather arms, a patterned tapestry seat and scatter cushions. Castello is a statement piece for a traditional or maximalist room.",
    materials: "Leather, tapestry fabric, carved hardwood", specs: [["Seats", "3–4 people"], ["Upholstery", "Tapestry fabric with leather arms"], ["Cushions", "Scatter cushions as modelled"], ["Care", "Vacuum gently; spot clean fabric."]],
    keywords: ["sofa", "couch", "ornate", "traditional", "carved", "tapestry", "three seater"],
  }),
  piece("painted_wooden_sofa", "Kirill Sannikov", {
    name: "Harbour Settee", room: "outdoor", category: "sofas", type: "Seating", finish: "Slate blue paint", price: 93000, rating: 4.5, reviews: 11,
    description: "A softly curved settee in weathered slate-blue paint with a loose seat cushion. Harbour suits a covered porch, conservatory or a hallway that deserves a place to sit.",
    materials: "Painted hardwood, upholstered cushion", orbit: "-30deg 76deg auto", specs: [["Seats", "2–3 people"], ["Frame", "Painted hardwood, distressed finish"], ["Use", "Covered outdoor or indoor"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["settee", "bench", "porch", "outdoor sofa", "blue", "painted", "farmhouse"],
  }),
  piece("modern_arm_chair_01", "Vibrant Nordic", {
    name: "Halden Armchair", room: "living-room", category: "chairs", type: "Seating", finish: "Black leather / Natural wood", price: 40500, rating: 4.8, reviews: 33,
    description: "A clean-lined armchair with a slim natural-wood frame and padded black leather seat and back. Halden is equally at home in a living room or a home office.",
    materials: "Solid wood, leather", specs: [["Seat", "Padded leather seat and back"], ["Frame", "Natural-finish solid wood"], ["Arms", "Open wooden arms"], ["Care", "Wipe with a soft cloth."]],
    keywords: ["armchair", "accent chair", "leather", "modern", "scandinavian", "office chair"],
  }),
  piece("mid_century_lounge_chair", "Kuutti Siitonen", {
    name: "Tove Lounge Chair", room: "living-room", category: "chairs", type: "Seating", finish: "Cognac leather / Walnut", price: 103500, rating: 4.9, reviews: 41,
    description: "A moulded plywood shell cradles soft cognac leather cushions on a four-star swivel base. Tove is a mid-century-inspired lounge chair built for long evenings with a book.",
    materials: "Moulded plywood, leather, steel", orbit: "-40deg 76deg auto", specs: [["Base", "Four-star polished steel swivel base"], ["Shell", "Moulded walnut-veneer plywood"], ["Upholstery", "Cognac leather"], ["Care", "Wipe with a soft cloth."]],
    keywords: ["lounge chair", "armchair", "mid century", "swivel", "leather", "recliner", "reading chair"],
  }),
  piece("Rockingchair_01", "Jorge Camacho", {
    name: "Bram Rocking Chair", room: "living-room", category: "chairs", type: "Seating", finish: "Dark stained wood", price: 34500, rating: 4.7, reviews: 18,
    description: "A classic spindle-back rocking chair in dark stained wood with a woven seat and gently curved runners. Bram is made for the nursery, the porch or a quiet corner.",
    materials: "Stained hardwood, woven seat", specs: [["Frame", "Solid hardwood, dark stain"], ["Seat", "Woven"], ["Style", "Spindle back with open arms"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["rocking chair", "rocker", "nursery", "spindle", "classic", "chair"],
  }),
  piece("GreenChair_01", "Kirill Sannikov", {
    name: "Fern Salon Chair", room: "living-room", category: "chairs", type: "Seating", finish: "Moss green / Dark carved wood", price: 51500, rating: 4.6, reviews: 12,
    description: "A salon chair with a carved dark-wood frame and a moss green upholstered back. Fern adds a period accent beside a fireplace or a writing desk.",
    materials: "Carved hardwood, upholstery", specs: [["Frame", "Carved dark-stained hardwood"], ["Upholstery", "Moss green fabric"], ["Style", "Louis-inspired salon chair"], ["Care", "Vacuum gently."]],
    keywords: ["accent chair", "salon", "green", "carved", "velvet", "antique", "chair"],
  }),
  piece("dining_chair_02", "James Ray Cock", {
    name: "Ravel Dining Chair", room: "dining-room", category: "dining-chairs", type: "Seating", finish: "Brown tufted leather / Black legs", price: 24000, rating: 4.7, reviews: 27,
    description: "A tall, button-tufted dining chair in rich brown leather. Ravel gives the table a library-like presence and stays comfortable through a long dinner.",
    materials: "Leather, hardwood", orbit: "-40deg 76deg auto", specs: [["Upholstery", "Tufted brown leather"], ["Style", "High back"], ["Care", "Wipe with a soft cloth."]],
    keywords: ["dining chair", "leather", "tufted", "high back", "chair"],
  }),
  piece("painted_wooden_chair_01", "Kuutti Siitonen", {
    name: "Cottage Dining Chair", room: "dining-room", category: "dining-chairs", type: "Seating", finish: "White painted wood", price: 10500, rating: 4.5, reviews: 36,
    description: "A simple farmhouse dining chair in softly worn white paint with a shaped splat back. Cottage is light, easy to move and easy to mix with any table.",
    materials: "Painted solid wood", specs: [["Frame", "Solid wood, painted white"], ["Seat", "Solid wood"], ["Style", "Farmhouse"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["dining chair", "farmhouse", "white", "painted", "kitchen chair", "wooden chair"],
  }),
  piece("bar_chair_round_01", "Dairon Sanchez", {
    name: "Marlow Bar Stool", room: "dining-room", category: "dining-chairs", type: "Seating", finish: "Dark wood / White top", price: 15500, rating: 4.6, reviews: 21,
    description: "A tall round bar stool with turned dark-wood legs, a low backrest and a pale top. Marlow brings pub-room character to a kitchen island or home bar.",
    materials: "Stained wood", specs: [["Frame", "Stained hardwood"], ["Style", "Round, three-leg stool"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["bar stool", "stool", "kitchen", "counter", "pub", "round"],
  }),
  piece("Ottoman_01", "Caspian Fortune", {
    name: "Hale Leather Ottoman", room: "living-room", category: "benches", type: "Seating", finish: "Espresso leather", price: 29000, rating: 4.7, reviews: 25,
    description: "A deep, cushioned ottoman in espresso leather. Hale works as a footrest, extra seat or a coffee table with a tray on top.",
    materials: "Leather, foam, hardwood", specs: [["Upholstery", "Espresso leather"], ["Use", "Footrest, seat or low table"], ["Cushion", "Foam, firm"], ["Care", "Wipe with a soft cloth."]],
    keywords: ["ottoman", "footstool", "footrest", "pouf", "leather", "bench"],
  }),
  piece("painted_wooden_bench", "Kirill Sannikov", {
    name: "Chapel Bench", room: "outdoor", category: "benches", type: "Seating", finish: "Weathered red paint", price: 27000, rating: 4.4, reviews: 8,
    description: "A pew-style bench with a scrolled back and a lower shelf, in weathered red paint. Chapel suits an entryway, a mudroom or a sheltered garden corner.",
    materials: "Painted solid wood", specs: [["Seats", "2 people"], ["Frame", "Solid wood, distressed paint"], ["Use", "Entry, covered outdoor"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["bench", "pew", "entryway", "hallway", "red", "outdoor bench", "farmhouse"],
  }),
  piece("modern_coffee_table_01", "Amin", {
    name: "Terra Coffee Table", room: "living-room", category: "coffee-tables", type: "Tables", finish: "Stone-effect top / Natural wood", price: 42000, rating: 4.7, reviews: 29,
    description: "A slate-grey stone-effect top with chevron wooden inlays, resting on warm natural wood sled legs. Terra grounds a seating area with texture and colour.",
    materials: "Stone-effect top, solid wood", orbit: "-30deg 70deg auto", specs: [["Top", "Stone-effect surface with wood inlay"], ["Legs", "Solid wood sled base"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["coffee table", "stone", "wood", "modern", "inlay", "rectangular"],
  }),
  piece("modern_coffee_table_02", "Amin", {
    name: "Atlas Coffee Table", room: "living-room", category: "coffee-tables", type: "Tables", finish: "Black / Natural wood", price: 58500, rating: 4.8, reviews: 17,
    description: "A square black table with a carved geometric lattice of warm wood set into the top. Atlas is a sculptural centrepiece that doubles as a conversation starter.",
    materials: "Wood, black lacquer", orbit: "-35deg 62deg auto", specs: [["Shape", "Square"], ["Top", "Geometric wood lattice"], ["Base", "Black lacquered block"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["coffee table", "square", "geometric", "lattice", "statement", "black"],
  }),
  piece("coffee_table_round_01", "Ulan Cabanilla", {
    name: "Orbit Coffee Table", room: "living-room", category: "coffee-tables", type: "Tables", finish: "White marble-effect / Black steel", price: 48000, rating: 4.8, reviews: 31,
    description: "A round marble-effect top floating above ribbon-shaped black steel legs. Orbit is light, graphic and easy to walk around.",
    materials: "Marble-effect top, powder-coated steel", orbit: "-35deg 68deg auto", specs: [["Shape", "Round"], ["Top", "Marble-effect"], ["Base", "Black steel ribbon legs"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["coffee table", "round", "marble", "steel", "modern"],
  }),
  piece("side_table_01", "James Ray Cock", {
    name: "Nook Side Table", room: "living-room", category: "coffee-tables", type: "Tables", finish: "Natural teak", price: 13500, rating: 4.6, reviews: 39,
    description: "A compact two-shelf side table in honey-toned wood. Nook slides beside a sofa or bed for a lamp, a book and a cup of tea.",
    materials: "Solid wood", specs: [["Shelves", "Two open shelves"], ["Frame", "Solid wood, oil finish"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["side table", "end table", "bedside", "teak", "wood", "shelf"],
  }),
  piece("dining_table", "Aron Łyczek", {
    name: "Farmhouse Dining Table", room: "dining-room", category: "dining-tables", type: "Tables", finish: "Aged wood / Gingham cloth", price: 88500, rating: 4.7, reviews: 15,
    description: "A long rustic table on tapered legs, shown with a checked cloth. Farmhouse seats eight comfortably and ages beautifully with everyday use.",
    materials: "Solid wood", specs: [["Seats", "8 people"], ["Frame", "Solid wood, tapered legs"], ["Includes", "Gingham tablecloth as modelled"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["dining table", "farmhouse", "rustic", "long table", "wood", "eight seater"],
  }),
  piece("round_wooden_table_01", "Ulan Cabanilla", {
    name: "Bellamy Round Table", room: "dining-room", category: "dining-tables", type: "Tables", finish: "Dark mahogany / White top", price: 64500, rating: 4.7, reviews: 13,
    description: "A round table on a turned pedestal with three carved feet and a polished pale top. Bellamy suits a breakfast nook or a small dining room.",
    materials: "Stained hardwood", orbit: "-35deg 70deg auto", specs: [["Shape", "Round, pedestal base"], ["Seats", "4 people"], ["Frame", "Stained hardwood"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["round table", "dining table", "pedestal", "breakfast", "mahogany", "wooden table"],
  }),
  piece("wooden_picnic_table", "Ulan Cabanilla", {
    name: "Meadow Picnic Table", room: "outdoor", category: "dining-tables", type: "Tables", finish: "Weathered timber", price: 66500, rating: 4.6, reviews: 22,
    description: "A classic picnic table with attached benches in sturdy weathered timber. Meadow brings the whole family to the garden table.",
    materials: "Treated timber", orbit: "-35deg 62deg auto", specs: [["Seats", "6–8 people"], ["Frame", "Treated timber, bolted"], ["Use", "Outdoor"], ["Care", "Re-oil yearly."]],
    keywords: ["picnic table", "outdoor table", "garden", "bench", "patio", "timber"],
  }),
  piece("outdoor_table_chair_set_01", "James Ray Cock", {
    name: "Terrace Bistro Set", room: "outdoor", category: "dining-tables", type: "Tables", finish: "Teak slats / Black steel", price: 31500, rating: 4.6, reviews: 44,
    description: "A folding bistro table with two matching chairs in teak-toned slats and black steel. Terrace tucks away when you need the space back.",
    materials: "Wood slats, powder-coated steel", orbit: "-35deg 64deg auto", specs: [["Includes", "1 table, 2 chairs"], ["Folding", "Table and chairs fold flat"], ["Use", "Outdoor and balcony"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["bistro set", "balcony", "folding", "patio", "outdoor", "table and chairs"],
  }),
  piece("metal_office_desk", "Ulan Cabanilla", {
    name: "Foundry Steel Desk", room: "office", category: "desks", type: "Desks", finish: "Grey steel", price: 64500, rating: 4.6, reviews: 12,
    description: "A double-pedestal steel desk with six drawers and a durable top. Foundry brings workshop-grade storage to a home office.",
    materials: "Steel", orbit: "-35deg 66deg auto", specs: [["Drawers", "Six, across two pedestals"], ["Frame", "Steel, powder-coated finish"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["desk", "steel", "metal", "office", "industrial", "drawers", "pedestal desk"],
  }),
  piece("vintage_wooden_drawer_01", "James Ray Cock", {
    name: "Archive Drawer Chest", room: "office", category: "desks", type: "Storage", finish: "Honey oak / Brass", price: 72500, rating: 4.7, reviews: 10,
    description: "A wide chest of drawers in honey-toned wood with brass cup pulls. Archive keeps files, stationery and paperwork in order, and works as a low console.",
    materials: "Wood, brass", orbit: "-30deg 70deg auto", specs: [["Drawers", "Six"], ["Hardware", "Brass cup pulls"], ["Frame", "Solid wood"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["drawers", "chest", "filing", "office storage", "brass", "console", "dresser"],
  }),
  piece("GothicBed_01", "Kirill Sannikov", {
    name: "Aldous Bed", room: "bedroom", category: "beds", type: "Beds", finish: "Dark stained oak", price: 178500, rating: 4.7, reviews: 7,
    description: "A four-poster bed with carved gothic arcading and spired posts in dark stained wood. Aldous makes the bed the centre of the bedroom.",
    materials: "Stained hardwood", orbit: "-40deg 74deg auto", specs: [["Style", "Four-poster, gothic arcading"], ["Frame", "Stained hardwood"], ["Mattress", "Not included"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["bed", "four poster", "gothic", "carved", "double bed", "bedroom"],
  }),
  piece("vintage_day_bed", "Aron Łyczek", {
    name: "Fleur Daybed", room: "bedroom", category: "beds", type: "Beds", finish: "Floral tapestry / Aged wood", price: 117000, rating: 4.6, reviews: 9,
    description: "A daybed with a floral needlepoint seat and a curved wooden back. Fleur is a bench by day and a guest bed by night.",
    materials: "Wood, upholstered fabric", orbit: "-35deg 72deg auto", specs: [["Use", "Daybed / guest bed"], ["Upholstery", "Floral tapestry"], ["Frame", "Aged wood"], ["Care", "Vacuum gently."]],
    keywords: ["daybed", "bed", "guest bed", "floral", "bench", "chaise"],
  }),
  piece("drawer_cabinet", "Ulan Cabanilla", {
    name: "Loft Storage Unit", room: "office", category: "cabinets", type: "Storage", finish: "Black steel / Pine", price: 39000, rating: 4.5, reviews: 14,
    description: "A tall storage unit with a slim black frame, two open wooden shelves and three drawers below. Loft is useful in a home office, utility space or studio.",
    materials: "Steel, wood", specs: [["Storage", "Two open shelves, three drawers"], ["Frame", "Black powder-coated steel"], ["Shelf material", "Wood"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["cabinet", "storage", "shelves", "drawer", "industrial", "steel"],
  }),
  piece("painted_wooden_cabinet_02", "Kirill Sannikov", {
    name: "Marin Tall Cabinet", room: "dining-room", category: "cabinets", type: "Storage", finish: "Distressed blue paint", price: 81500, rating: 4.7, reviews: 16,
    description: "A tall display cabinet in distressed blue paint with open shelving above and closed storage below. Marin keeps crockery and linens close to the table.",
    materials: "Painted solid wood", orbit: "-30deg 80deg auto", specs: [["Storage", "Open upper shelves, closed lower cupboard"], ["Frame", "Solid wood, distressed paint"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["cabinet", "cupboard", "dresser", "blue", "painted", "farmhouse", "display"],
  }),
  piece("ClassicNightstand_01", "Kirill Sannikov", {
    name: "Regency Nightstand", room: "bedroom", category: "cabinets", type: "Storage", finish: "Dark carved wood / Marble top", price: 36000, rating: 4.7, reviews: 19,
    description: "A bedside table in dark carved wood with a pale marble top, an open cubby and cabriole legs. Regency pairs with a four-poster or any classic bed.",
    materials: "Stained hardwood, marble", specs: [["Storage", "Open compartment"], ["Top", "Marble"], ["Legs", "Carved cabriole legs"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["nightstand", "bedside table", "side table", "marble", "carved", "bedroom"],
  }),
  piece("chinese_console_table", "Kirill Sannikov", {
    name: "Jin Console Table", room: "living-room", category: "sideboards", type: "Storage", finish: "Dark carved wood / White top", price: 66000, rating: 4.7, reviews: 11,
    description: "A long, slim console with carved panel ends and a pale top. Jin lines a hallway or sits below a window, and holds a low media setup.",
    materials: "Stained hardwood", specs: [["Style", "Altar console with carved panel ends"], ["Top", "Pale polished top"], ["Frame", "Stained hardwood"], ["Care", "Wipe with a soft, dry cloth."]],
    keywords: ["console", "hallway", "entryway", "tv stand", "carved", "narrow table", "sideboard"],
  }),
  piece("wooden_display_shelves_01", "James Ray Cock", {
    name: "Pine Cube Bookcase", room: "living-room", category: "shelving", type: "Storage", finish: "Natural pine / White boxes", price: 21500, rating: 4.5, reviews: 52,
    description: "A pine cube bookcase with open compartments and three white storage boxes. Pine Cube turns books, plants and baskets into a display.",
    materials: "Pine, fabric boxes", specs: [["Compartments", "Open cubes plus white boxes"], ["Frame", "Solid pine"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["bookcase", "bookshelf", "shelves", "cube", "storage", "pine"],
  }),
  piece("steel_frame_shelves_03", "Ulan Cabanilla", {
    name: "Forge Shelving Unit", room: "living-room", category: "shelving", type: "Storage", finish: "Black steel / Natural wood", price: 55500, rating: 4.7, reviews: 26,
    description: "A wide shelving unit with a black steel frame, wooden shelves and a low drawer unit. Forge works as a room divider or a full wall of storage.",
    materials: "Steel, solid wood", orbit: "-30deg 80deg auto", specs: [["Shelves", "Open shelves plus low drawers"], ["Frame", "Black powder-coated steel"], ["Shelf material", "Solid wood"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["shelving", "bookcase", "bookshelf", "room divider", "industrial", "steel", "storage"],
  }),
  piece("painted_wooden_shelves", "Kirill Sannikov", {
    name: "Tavern Wall Shelf", room: "dining-room", category: "shelving", type: "Storage", finish: "Weathered red paint", price: 12000, rating: 4.4, reviews: 13,
    description: "A narrow tiered shelf with a shaped back and hanging hole, in weathered red paint. Tavern holds cookbooks, spices or small plants.",
    materials: "Painted solid wood", specs: [["Tiers", "Three"], ["Mounting", "Wall hung or freestanding"], ["Frame", "Solid wood, distressed paint"], ["Care", "Wipe with a damp cloth."]],
    keywords: ["shelf", "wall shelf", "spice rack", "kitchen", "red", "farmhouse", "storage"],
  }),
  piece("modern_ceiling_lamp_01", "James Ray Cock", {
    name: "Globe Pendant Light", room: "dining-room", category: "lighting", type: "Lighting", finish: "Opal glass / Chrome", price: 12000, rating: 4.7, reviews: 45,
    description: "A frosted opal glass globe hung from a slim cord with a chrome cap. Globe gives soft, even light over a dining table or kitchen island.",
    materials: "Opal glass, chrome", model: { ar: false }, orbit: "-35deg 80deg auto", specs: [["Light", "Single bulb (not included)"], ["Shade", "Opal glass globe"], ["Mounting", "Ceiling, hanging"], ["Care", "Wipe the glass with a soft cloth."]],
    keywords: ["pendant", "ceiling lamp", "light", "globe", "glass", "lighting"],
  }),
  piece("desk_lamp_arm_01", "Yann Kervran & Kuutti Siitonen", {
    name: "Arc Desk Lamp", room: "office", category: "lighting", type: "Lighting", finish: "Orange enamel", price: 9000, rating: 4.8, reviews: 58,
    description: "An articulated desk lamp with a bright orange enamel shade and a weighted base. Arc swings over a keyboard, a drawing board or a bedside book.",
    materials: "Enamelled steel", orbit: "-40deg 72deg auto", specs: [["Light", "Single bulb (not included)"], ["Arm", "Articulated, adjustable"], ["Base", "Weighted"], ["Care", "Wipe with a dry cloth."]],
    keywords: ["desk lamp", "lamp", "orange", "task light", "articulated", "light", "lighting"],
  }),
  piece("vintage_oil_lamp", "Monsta3D", {
    name: "Parlour Oil Lamp", room: "living-room", category: "lighting", type: "Lighting", finish: "Brass / Floral porcelain", price: 7000, rating: 4.5, reviews: 20,
    description: "A tall oil-lamp-style table lamp with a floral porcelain font on a brass foot and a slim black chimney. Parlour is a decorative table lamp for a mantel or sideboard.",
    materials: "Brass, glass", specs: [["Style", "Traditional oil lamp"], ["Material", "Brass and porcelain"], ["Note", "Decorative; use only as the manufacturer directs."], ["Care", "Polish with a soft cloth."]],
    keywords: ["oil lamp", "lantern", "lamp", "brass", "vintage", "mantel", "lighting"],
  }),
  piece("Chandelier_01", "Kirill Sannikov", {
    name: "Cathedral Chandelier", room: "dining-room", category: "lighting", type: "Lighting", finish: "Antique brass / Cream shades", price: 55500, rating: 4.7, reviews: 6,
    description: "A multi-arm brass chandelier with cream fabric shades and delicate scrolled arms. Cathedral makes a formal dining room feel like an occasion.",
    materials: "Brass-finish metal", model: { ar: false }, specs: [["Style", "Eight-arm shaded chandelier"], ["Finish", "Antique brass"], ["Mounting", "Ceiling, hanging"], ["Care", "Dust with a soft cloth."]],
    keywords: ["chandelier", "ceiling light", "brass", "ornate", "formal", "lighting", "pendant"],
  }),
  piece("ornate_mirror_01", "James Ray Cock", {
    name: "Gilded Arch Mirror", room: "living-room", category: "decor", type: "Decor", finish: "Gold leaf frame", price: 31500, rating: 4.8, reviews: 34,
    description: "An arched mirror in a gilded frame with a rope-twist edge and a scrolled crest. Gilded lifts a hallway, a mantel or a dressing area.",
    materials: "Gilded wood, mirror glass", model: { placement: "wall" }, orbit: "-20deg 82deg auto", specs: [["Mounting", "Wall hung"], ["Frame", "Gold-finish carved frame"], ["Glass", "Mirror"], ["Care", "Clean glass with a soft cloth."]],
    keywords: ["mirror", "wall mirror", "gold", "gilded", "arch", "hallway", "decor"],
  }),
  piece("ceramic_vase_01", "James Ray Cock", {
    name: "Lune Vase", room: "living-room", category: "decor", type: "Decor", finish: "White glaze", price: 5000, rating: 4.7, reviews: 63,
    description: "A slender ceramic vase with a round body, a long neck and a flared mouth in white glaze. Lune carries a few stems or stands alone as a sculpture.",
    materials: "Glazed ceramic", orbit: "-30deg 82deg auto", specs: [["Finish", "Glossy white glaze"], ["Care", "Hand wash."]],
    keywords: ["vase", "ceramic", "white", "flowers", "decor", "table decor"],
  }),
  piece("potted_plant_01", "Rico Cilliers", {
    name: "Trailing Ivy Plant", room: "living-room", category: "decor", type: "Decor", finish: "Green foliage / Terracotta", price: 6500, rating: 4.6, reviews: 30,
    description: "A leafy trailing plant in a terracotta pot. Ivy softens a shelf, a corner or a window ledge.",
    materials: "Terracotta pot, foliage", orbit: "-25deg 80deg auto", specs: [["Pot", "Terracotta"], ["Note", "Plant stock varies by delivery area."], ["Care", "Bright, indirect light."]],
    keywords: ["plant", "potted plant", "ivy", "greenery", "houseplant", "decor", "pot"],
  }),
  piece("stone_fire_pit", "Sebastian Platen", {
    name: "Hearth Stone Fire Pit", room: "outdoor", category: "decor", type: "Decor", finish: "Natural stone", price: 48000, rating: 4.7, reviews: 17,
    description: "A ring of rough natural stones forming a garden fire pit. Hearth is the focus for a patio evening in cooler months.",
    materials: "Natural stone", orbit: "-35deg 64deg auto", specs: [["Style", "Stacked stone ring"], ["Use", "Outdoor, open fire"], ["Note", "Follow local fire regulations."]],
    keywords: ["fire pit", "garden", "patio", "stone", "outdoor", "fire"],
  }),
];

// Real stock quantities: 12 unless listed here. 0 = out of stock; 1-5 shows "Only N left".
const STOCK = { "castello-sofa": 0, "noma-bed": 0, "harbour-settee": 0, "sora-lounge-chair": 3, "tove-lounge-chair": 2, "lune-vase": 4 };
const DEFAULT_STOCK = 12;

const products = [...original, ...added].map(({ modelKey, ...p }) => ({ ...p, stock: STOCK[p.id] ?? DEFAULT_STOCK }));

/** Used by the asset scripts: [{ id (product slug), key (Poly Haven model id) }]. */
const modelKeys = added.map((p) => ({ id: p.id, key: p.modelKey }));

module.exports = { rooms, categories, products, modelKeys };
