import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'khaanax.sqlite');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('customer', 'owner')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      cuisine TEXT NOT NULL,
      city_area TEXT NOT NULL,
      description TEXT NOT NULL,
      rating REAL NOT NULL DEFAULT 4.7,
      prep_time_mins INTEGER NOT NULL DEFAULT 28,
      cost_for_two INTEGER NOT NULL DEFAULT 600,
      is_pure_veg INTEGER NOT NULL DEFAULT 0,
      is_open INTEGER NOT NULL DEFAULT 1,
      hero_image TEXT NOT NULL,
      map_x INTEGER NOT NULL DEFAULT 260,
      map_y INTEGER NOT NULL DEFAULT 220,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      price_inr INTEGER NOT NULL,
      is_veg INTEGER NOT NULL DEFAULT 1,
      spice_level TEXT NOT NULL DEFAULT 'Medium' CHECK (spice_level IN ('Mild', 'Medium', 'Fiery')),
      is_available INTEGER NOT NULL DEFAULT 1,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      tracking_token TEXT NOT NULL,
      customer_id INTEGER,
      restaurant_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'placed' CHECK (
        status IN ('placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered', 'declined')
      ),
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      pincode TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      subtotal_inr INTEGER NOT NULL,
      gst_inr INTEGER NOT NULL,
      delivery_fee_inr INTEGER NOT NULL,
      total_inr INTEGER NOT NULL,
      dest_x INTEGER NOT NULL,
      dest_y INTEGER NOT NULL,
      rider_name TEXT NOT NULL DEFAULT '',
      rider_phone TEXT NOT NULL DEFAULT '',
      route_progress REAL NOT NULL DEFAULT 0,
      eta_mins INTEGER NOT NULL DEFAULT 32,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_item_id INTEGER,
      item_name TEXT NOT NULL,
      unit_price_inr INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      is_veg INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE,
      method TEXT NOT NULL CHECK (method IN ('upi', 'card', 'cod')),
      status TEXT NOT NULL CHECK (status IN ('paid', 'pending_cod', 'refunded')),
      reference_code TEXT NOT NULL UNIQUE,
      masked_detail TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      processed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT 'Home',
      recipient_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      street_address TEXT NOT NULL,
      pincode TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  seedRestaurantsIfEmpty();
}

function seedRestaurantsIfEmpty(): void {
  const row = db.prepare('SELECT COUNT(*) as count FROM restaurants').get() as { count: number };
  if (row.count > 0) return;

  const insertRestaurant = db.prepare(`
    INSERT INTO restaurants (
      owner_id, name, slug, cuisine, city_area, description,
      rating, prep_time_mins, cost_for_two, is_pure_veg, is_open,
      hero_image, map_x, map_y
    ) VALUES (
      NULL, @name, @slug, @cuisine, @city_area, @description,
      @rating, @prep_time_mins, @cost_for_two, @is_pure_veg, 1,
      @hero_image, @map_x, @map_y
    )
  `);

  const insertMenu = db.prepare(`
    INSERT INTO menu_items (
      restaurant_id, name, description, category, price_inr,
      is_veg, spice_level, is_available, is_bestseller
    ) VALUES (
      @restaurant_id, @name, @description, @category, @price_inr,
      @is_veg, @spice_level, 1, @is_bestseller
    )
  `);

  const seedData = [
    {
      name: 'Saffron & Clay',
      slug: 'saffron-and-clay',
      cuisine: 'North Indian',
      city_area: 'Indiranagar 100ft Rd',
      description: 'Charcoal-fired tandoor platters, 24-hour slow-simmered black lentils, and heritage Punjabi curries cooked in hammered copper.',
      rating: 4.8,
      prep_time_mins: 28,
      cost_for_two: 850,
      is_pure_veg: 0,
      hero_image: '/src/assets/images/kitchen_saffron_clay_1795974609819.jpg',
      map_x: 260,
      map_y: 220,
      menu: [
        { name: 'Charcoal Paneer Tikka', description: 'House-churned malai paneer marinated in Kashmiri chili, hung curd, and ajwain, roasted over live embers.', category: 'Tandoor Starters', price_inr: 340, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Old Delhi Murgh Makhani', description: 'Tandoori chicken tikka simmered in velvety heirloom tomato gravy finished with white butter and kasuri methi.', category: 'Signature Curries', price_inr: 460, is_veg: 0, spice_level: 'Mild', is_bestseller: 1 },
        { name: '24-Hour Dal Makhani', description: 'Whole urad dal slow-cooked overnight on dying charcoal embers with cultured ghee and cream.', category: 'Signature Curries', price_inr: 360, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
        { name: 'Rogan Josh Kashmir', description: 'Tender slow-braised lamb shoulder infused with ratan jot, dry ginger, and fennel.', category: 'Signature Curries', price_inr: 540, is_veg: 0, spice_level: 'Medium', is_bestseller: 0 },
        { name: 'Smoked Garlic Butter Naan', description: 'Leavened clay-oven flatbread brushed with roasted garlic butter and fresh coriander.', category: 'Tandoor Breads', price_inr: 95, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
        { name: 'Chur Chur Lachha Paratha', description: 'Flaky multi-layered whole wheat paratha crushed by hand with toasted cumin salt.', category: 'Tandoor Breads', price_inr: 105, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
        { name: 'Saffron Pistachio Kulfi', description: 'Dense slow-reduced milk kulfi steeped with Pampore saffron strands and crushed green cardamom.', category: 'Desserts', price_inr: 180, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
      ],
    },
    {
      name: 'Dakshin Tiffin House',
      slug: 'dakshin-tiffin-house',
      cuisine: 'South Indian',
      city_area: 'Jayanagar 4th Block',
      description: 'Stone-ground fermented dosa batters, fragrant Udupi sambar, fresh coconut chutneys, and brass-tumbler Chikmagalur filter coffee.',
      rating: 4.9,
      prep_time_mins: 22,
      cost_for_two: 420,
      is_pure_veg: 1,
      hero_image: '/src/assets/images/kitchen_dakshin_tiffin_1795974609497.jpg',
      map_x: 195,
      map_y: 330,
      menu: [
        { name: 'Ghee Roast Masala Dosa', description: 'Crisp fermented rice crepe roasted in clarified butter, folded over tempered potato-onion palya.', category: 'Tiffin Classics', price_inr: 165, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
        { name: 'Guntur Podi Button Idli', description: 'Twelve pillowy mini idlis tossed in toasted lentil gunpowder and warm farm ghee.', category: 'Tiffin Classics', price_inr: 155, is_veg: 1, spice_level: 'Fiery', is_bestseller: 1 },
        { name: 'Maddur Vada & Coconut Chutney', description: 'Crunchy semolina, rice flour, and curry-leaf fritters served with two house chutneys.', category: 'Crisp Snacks', price_inr: 120, is_veg: 1, spice_level: 'Medium', is_bestseller: 0 },
        { name: 'Bisi Bele Bath Bowl', description: 'Spiced Karnataka rice and toor dal medley with seasonal vegetables, tamarind, and roasted cashews.', category: 'Rice & Meals', price_inr: 195, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Mysore Onion Rava Dosa', description: 'Lacy crisp semolina crepe studded with green chilies, ginger, and caramelized shallots.', category: 'Tiffin Classics', price_inr: 185, is_veg: 1, spice_level: 'Medium', is_bestseller: 0 },
        { name: 'Chikmagalur Degree Filter Coffee', description: 'Fresh brass-percolated 80:20 coffee-chicory decoction frothed with farm milk.', category: 'Beverages', price_inr: 85, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
      ],
    },
    {
      name: "Nizam's Dum Biryani",
      slug: 'nizams-dum-biryani',
      cuisine: 'Biryani',
      city_area: 'Koramangala 5th Block',
      description: 'Kacchi yakhni Hyderabadi biryanis sealed in terracotta handis over slow wood fire, paired with peanut-sesame mirchi ka salan.',
      rating: 4.8,
      prep_time_mins: 32,
      cost_for_two: 780,
      is_pure_veg: 0,
      hero_image: '/src/assets/images/kitchen_nizam_biryani_1795974611449.jpg',
      map_x: 560,
      map_y: 330,
      menu: [
        { name: 'Hyderabadi Kachche Gosht Biryani', description: 'Marinated tender mutton layered with aged Dehradun basmati, saffron milk, and fried birista.', category: 'Clay Handi Biryani', price_inr: 490, is_veg: 0, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Zafrani Murgh Dum Biryani', description: 'Bone-in chicken marinated in mint, yogurt, and shahi jeera steamed under dough seal with salan and raita.', category: 'Clay Handi Biryani', price_inr: 390, is_veg: 0, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Subz Jackfruit Dum Biryani', description: 'Young tender kathal and roasted root vegetables layered with aromatic saffron basmati.', category: 'Clay Handi Biryani', price_inr: 350, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Pathar Ka Gosht', description: 'Spiced mutton escalopes seared on a heated granite slab with black stone flower and cardamom.', category: 'Royal Kebabs', price_inr: 440, is_veg: 0, spice_level: 'Fiery', is_bestseller: 0 },
        { name: 'Haleem Bowl (Deccan Style)', description: 'Slow-pounded wheat, lentils, and spiced meat topped with fried onions, ghee, and lime.', category: 'Royal Kebabs', price_inr: 380, is_veg: 0, spice_level: 'Medium', is_bestseller: 0 },
        { name: 'Double Ka Meetha', description: 'Saffron-soaked royal bread pudding crowned with rabri and toasted almonds.', category: 'Desserts', price_inr: 190, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
      ],
    },
    {
      name: 'Bombay Chaat Atelier',
      slug: 'bombay-chaat-atelier',
      cuisine: 'Street Chaat',
      city_area: 'Lavelle Road',
      description: 'Crisp hand-rolled puris, cold-pressed mint-coriander teekha pani, jaggery-date chutneys, and elevated Mumbai Chowpatty classics.',
      rating: 4.7,
      prep_time_mins: 20,
      cost_for_two: 480,
      is_pure_veg: 1,
      hero_image: '/src/assets/images/kitchen_bombay_chaat_1795974610760.jpg',
      map_x: 410,
      map_y: 110,
      menu: [
        { name: 'Artisanal Pani Puri Kit (8 pcs)', description: 'Crisp semolina puris packed separately with spiced potato-ragda, chilled mint pani, and sweet tamarind.', category: 'Cold Chaat', price_inr: 160, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Juhu Sev Puri Platter', description: 'Flat crisp papdis layered with mashed potatoes, raw mango, three chutneys, nylon sev, and pomegranate.', category: 'Cold Chaat', price_inr: 175, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Butter Bhaji & Toasted Ladi Pav', description: 'Slow-mashed spiced vegetable bhaji topped with white butter and two griddled soft pav buns.', category: 'Hot Tawa', price_inr: 245, is_veg: 1, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Dahi Batata Puri', description: 'Stuffed crisp puris drenched in chilled sweetened curd, roasted cumin, and chaat masala.', category: 'Cold Chaat', price_inr: 185, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
        { name: 'Samosa Ragda Chaat', description: 'Flaky Punjabi samosa crushed over warm white pea ragda with ginger juliennes and chutneys.', category: 'Hot Tawa', price_inr: 195, is_veg: 1, spice_level: 'Medium', is_bestseller: 0 },
        { name: 'Kokum Kala Khatta Cooler', description: 'Tangy Konkan kokum infusion with roasted black salt and crushed mint.', category: 'Beverages', price_inr: 115, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
      ],
    },
    {
      name: 'Malabar Coast Kitchen',
      slug: 'malabar-coast-kitchen',
      cuisine: 'Coastal',
      city_area: 'HSR Layout Sector 2',
      description: 'First-press coconut milk curries, kudampuli tamarind fish stews, hand-beaten flaky parottas, and Tellicherry pepper roasts.',
      rating: 4.8,
      prep_time_mins: 30,
      cost_for_two: 820,
      is_pure_veg: 0,
      hero_image: '/src/assets/images/kitchen_malabar_coast_1795974610322.jpg',
      map_x: 560,
      map_y: 220,
      menu: [
        { name: 'Alleppey Seer Fish Curry', description: 'Line-caught seer fish simmered in raw green mango and first-press coconut milk tempered with curry leaves.', category: 'Coastal Curries', price_inr: 495, is_veg: 0, spice_level: 'Medium', is_bestseller: 1 },
        { name: 'Tellicherry Black Pepper Chicken Roast', description: 'Slow-caramelized shallots and crushed Tellicherry peppercorns tossed with tender chicken.', category: 'Roasts & Fries', price_inr: 420, is_veg: 0, spice_level: 'Fiery', is_bestseller: 1 },
        { name: 'Kottayam Vegetable Ishtu', description: 'Fragrant white coconut milk stew with baby potatoes, carrots, cinnamon bark, and whole black pepper.', category: 'Coastal Curries', price_inr: 320, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
        { name: 'Flaky Malabar Parotta (2 pcs)', description: 'Hand-whipped golden layered griddle bread ideal for mopping up rich gravies.', category: 'Breads & Hoppers', price_inr: 110, is_veg: 1, spice_level: 'Mild', is_bestseller: 1 },
        { name: 'Lacy Fermented Appam (2 pcs)', description: 'Crisp-edged rice and coconut milk hoppers with a soft spongy center.', category: 'Breads & Hoppers', price_inr: 120, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
        { name: 'Ada Pradhaman Payasam', description: 'Warm jaggery and coconut milk dessert studded with rice flakes and ghee-roasted coconut bits.', category: 'Desserts', price_inr: 175, is_veg: 1, spice_level: 'Mild', is_bestseller: 0 },
      ],
    },
  ];

  const tx = db.transaction(() => {
    for (const r of seedData) {
      const info = insertRestaurant.run({
        name: r.name,
        slug: r.slug,
        cuisine: r.cuisine,
        city_area: r.city_area,
        description: r.description,
        rating: r.rating,
        prep_time_mins: r.prep_time_mins,
        cost_for_two: r.cost_for_two,
        is_pure_veg: r.is_pure_veg,
        hero_image: r.hero_image,
        map_x: r.map_x,
        map_y: r.map_y,
      });
      const restaurantId = Number(info.lastInsertRowid);
      for (const m of r.menu) {
        insertMenu.run({
          restaurant_id: restaurantId,
          ...m,
        });
      }
    }
  });

  tx();
}
