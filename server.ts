import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  generateOrderCode,
  generateTrackingToken,
  generatePaymentReference,
  isValidEmail,
  isValidIndianPhone,
  isValidPincode,
  isValidUpiId,
  isValidLuhnCard,
  isValidCardExpiry,
  isValidCvv,
  buildStreetRoute,
  interpolateRoute,
  deriveDestinationCoords,
  getKitchenLatLng,
  deriveDestinationLatLng,
  buildGeoRoute,
  interpolateGeoRoute,
} from './server/security.ts';

initDatabase();

interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'customer' | 'owner';
}

interface AuthedRequest extends Request {
  user?: AuthUser;
}

const VALID_CUISINES = [
  'North Indian',
  'South Indian',
  'Biryani',
  'Street Chaat',
  'Coastal',
  'Mughlai',
  'Regional Thali',
];

const RIDERS = [
  { name: 'Arjun Nair', phone: '+91 98451 20419' },
  { name: 'Karthik Gowda', phone: '+91 99002 61844' },
  { name: 'Rohan Kulkarni', phone: '+91 97410 38592' },
  { name: 'Farhan Siddiqui', phone: '+91 96115 74208' },
  { name: 'Deepak Verma', phone: '+91 98863 51927' },
];

const HERO_IMAGES = [
  '/src/assets/images/kitchen_saffron_clay_1795974609819.jpg',
  '/src/assets/images/kitchen_dakshin_tiffin_1795974609497.jpg',
  '/src/assets/images/kitchen_nizam_biryani_1795974611449.jpg',
  '/src/assets/images/kitchen_bombay_chaat_1795974610760.jpg',
  '/src/assets/images/kitchen_malabar_coast_1795974610322.jpg',
];

const STATUS_TRANSITIONS: Record<string, string[]> = {
  placed: ['accepted', 'declined'],
  accepted: ['preparing', 'declined'],
  preparing: ['out_for_delivery'],
  out_for_delivery: ['delivered'],
  delivered: [],
  declined: [],
};

// WebSocket room registries
const orderRooms = new Map<string, Set<WebSocket>>();
const restaurantRooms = new Map<number, Set<WebSocket>>();
const activeDispatchTimers = new Map<number, NodeJS.Timeout>();

function addToRoom<K>(map: Map<K, Set<WebSocket>>, key: K, ws: WebSocket) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(ws);
}

function removeFromAllRooms(ws: WebSocket) {
  for (const [k, set] of orderRooms.entries()) {
    set.delete(ws);
    if (set.size === 0) orderRooms.delete(k);
  }
  for (const [k, set] of restaurantRooms.entries()) {
    set.delete(ws);
    if (set.size === 0) restaurantRooms.delete(k);
  }
}

function broadcastToOrder(orderCode: string, event: string, payload: unknown) {
  const clients = orderRooms.get(orderCode);
  if (!clients) return;
  const msg = JSON.stringify({ event, payload });
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function broadcastToRestaurant(restaurantId: number, event: string, payload: unknown) {
  const clients = restaurantRooms.get(restaurantId);
  if (!clients) return;
  const msg = JSON.stringify({ event, payload });
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••••${digits.slice(-4)}`;
}

function getOrderSnapshotById(orderId: number, includeFullContact = false) {
  const order = db
    .prepare(
      `SELECT o.*, r.name AS restaurant_name, r.slug AS restaurant_slug, r.cuisine AS restaurant_cuisine,
              r.city_area AS restaurant_area, r.map_x AS kitchen_x, r.map_y AS kitchen_y,
              p.method AS payment_method, p.status AS payment_status,
              p.reference_code AS payment_reference, p.masked_detail AS payment_masked_detail
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       LEFT JOIN payment_transactions p ON p.order_id = o.id
       WHERE o.id = ?`
    )
    .get(orderId) as Record<string, any> | undefined;

  if (!order) return null;

  const items = db
    .prepare(
      `SELECT id, menu_item_id, item_name, unit_price_inr, quantity, is_veg
       FROM order_items WHERE order_id = ?`
    )
    .all(orderId);

  const route = buildStreetRoute(
    Number(order.kitchen_x),
    Number(order.kitchen_y),
    Number(order.dest_x),
    Number(order.dest_y)
  );
  const progress =
    order.status === 'delivered'
      ? 1
      : order.status === 'out_for_delivery'
        ? Number(order.route_progress)
        : 0;
  const riderPos = interpolateRoute(route, progress);

  const kitchenLatLng = getKitchenLatLng(
    String(order.restaurant_slug || ''),
    String(order.restaurant_area || ''),
    Number(order.kitchen_x),
    Number(order.kitchen_y)
  );
  const destLatLng = deriveDestinationLatLng(
    String(order.delivery_address || ''),
    String(order.pincode || ''),
    kitchenLatLng
  );
  const routeLatLng = buildGeoRoute(kitchenLatLng, destLatLng);
  const riderLatLng = interpolateGeoRoute(routeLatLng, progress);

  return {
    id: order.id,
    orderCode: order.order_code,
    restaurantId: order.restaurant_id,
    restaurantName: order.restaurant_name,
    restaurantCuisine: order.restaurant_cuisine,
    restaurantArea: order.restaurant_area,
    status: order.status,
    customerName: order.customer_name,
    customerPhone: includeFullContact ? order.customer_phone : maskPhone(order.customer_phone),
    deliveryAddress: order.delivery_address,
    pincode: order.pincode,
    instructions: order.instructions,
    subtotalInr: order.subtotal_inr,
    gstInr: order.gst_inr,
    deliveryFeeInr: order.delivery_fee_inr,
    totalInr: order.total_inr,
    kitchenCoords: { x: order.kitchen_x, y: order.kitchen_y },
    destCoords: { x: order.dest_x, y: order.dest_y },
    kitchenLatLng,
    destLatLng,
    routeLatLng,
    riderLatLng,
    route,
    routeProgress: progress,
    riderPosition: riderPos,
    riderName: order.rider_name,
    riderPhone: order.rider_phone,
    etaMins: order.eta_mins,
    payment: {
      method: order.payment_method,
      status: order.payment_status,
      referenceCode: order.payment_reference,
      maskedDetail: order.payment_masked_detail,
    },
    items,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}

function getOrderSnapshotByCode(orderCode: string) {
  const row = db
    .prepare('SELECT id FROM orders WHERE UPPER(order_code) = UPPER(?)')
    .get(orderCode.trim()) as { id: number } | undefined;
  if (!row) return null;
  return getOrderSnapshotById(row.id);
}

/**
 * Advances a dispatched delivery rider along server-computed street waypoints
 * and broadcasts real WebSocket updates to every client tracking the order.
 */
function startServerDispatchTracking(orderId: number) {
  if (activeDispatchTimers.has(orderId)) {
    clearInterval(activeDispatchTimers.get(orderId)!);
    activeDispatchTimers.delete(orderId);
  }

  const updateProgressStmt = db.prepare(
    `UPDATE orders SET route_progress = ?, eta_mins = ?, updated_at = datetime('now') WHERE id = ?`
  );
  const markDeliveredStmt = db.prepare(
    `UPDATE orders SET status = 'delivered', route_progress = 1, eta_mins = 0, updated_at = datetime('now') WHERE id = ?`
  );
  const markCodPaidStmt = db.prepare(
    `UPDATE payment_transactions SET status = 'paid' WHERE order_id = ? AND method = 'cod'`
  );

  const timer = setInterval(() => {
    const current = db
      .prepare('SELECT id, order_code, restaurant_id, status, route_progress FROM orders WHERE id = ?')
      .get(orderId) as
      | { id: number; order_code: string; restaurant_id: number; status: string; route_progress: number }
      | undefined;

    if (!current || current.status !== 'out_for_delivery') {
      clearInterval(timer);
      activeDispatchTimers.delete(orderId);
      return;
    }

    const nextProgress = Math.min(1, Number((current.route_progress + 0.05).toFixed(3)));
    const nextEta = Math.max(1, Math.ceil((1 - nextProgress) * 16));

    if (nextProgress >= 1) {
      markDeliveredStmt.run(orderId);
      markCodPaidStmt.run(orderId);
      clearInterval(timer);
      activeDispatchTimers.delete(orderId);
      const snap = getOrderSnapshotById(orderId);
      if (snap) {
        broadcastToOrder(snap.orderCode, 'order:status_updated', snap);
        broadcastToRestaurant(snap.restaurantId, 'order:status_updated', snap);
      }
      return;
    }

    updateProgressStmt.run(nextProgress, nextEta, orderId);
    const snap = getOrderSnapshotById(orderId);
    if (snap) {
      broadcastToOrder(snap.orderCode, 'rider:location_updated', {
        orderCode: snap.orderCode,
        status: snap.status,
        routeProgress: snap.routeProgress,
        riderPosition: snap.riderPosition,
        riderLatLng: snap.riderLatLng,
        etaMins: snap.etaMins,
        updatedAt: new Date().toISOString(),
      });
    }
  }, 1500);

  activeDispatchTimers.set(orderId, timer);
}

// Helper to resolve bearer token into AuthUser
function resolveUserFromToken(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND datetime(s.expires_at) > datetime('now')`
    )
    .get(token) as AuthUser | undefined;
  return row ?? null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in or create an account to continue.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const user = resolveUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.user = user;
  next();
}

function requireOwner(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Partner Kitchen owner account required.' });
      return;
    }
    next();
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Basic security headers (no X-Frame-Options to preserve AI Studio iframe preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Public client configuration for Google Maps JS API (never exposes GEMINI_API_KEY)
  app.get('/api/config/maps', (_req: Request, res: Response) => {
    const apiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    res.json({ apiKey });
  });

  // =========================================================================
  // AUTH ROUTES
  // =========================================================================
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const { name, email, password, role, claimRestaurantId, newRestaurant } = req.body ?? {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanRole = role === 'owner' ? 'owner' : 'customer';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please enter a valid full name (2–80 characters).' });
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanPassword.length < 6 || cleanPassword.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(cleanPassword);
    const token = generateSessionToken();

    try {
      let createdUserId = 0;
      const tx = db.transaction(() => {
        const info = db
          .prepare('INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, ?, ?)')
          .run(cleanName, cleanEmail, cleanRole, passwordHash);
        createdUserId = Number(info.lastInsertRowid);

        db.prepare(
          `INSERT INTO sessions (token, user_id, expires_at)
           VALUES (?, ?, datetime('now', '+7 days'))`
        ).run(token, createdUserId);

        if (cleanRole === 'owner') {
          if (claimRestaurantId) {
            const targetId = Number(claimRestaurantId);
            const target = db
              .prepare('SELECT id, owner_id FROM restaurants WHERE id = ?')
              .get(targetId) as { id: number; owner_id: number | null } | undefined;
            if (target && target.owner_id === null) {
              db.prepare('UPDATE restaurants SET owner_id = ? WHERE id = ?').run(
                createdUserId,
                targetId
              );
            }
          } else if (newRestaurant && typeof newRestaurant.name === 'string' && newRestaurant.name.trim().length >= 2) {
            const rName = newRestaurant.name.trim().slice(0, 80);
            const rCuisine = VALID_CUISINES.includes(newRestaurant.cuisine)
              ? newRestaurant.cuisine
              : 'North Indian';
            const rArea =
              typeof newRestaurant.cityArea === 'string' && newRestaurant.cityArea.trim().length >= 2
                ? newRestaurant.cityArea.trim().slice(0, 80)
                : 'Indiranagar';
            const rDesc =
              typeof newRestaurant.description === 'string' && newRestaurant.description.trim().length >= 5
                ? newRestaurant.description.trim().slice(0, 260)
                : 'Authentic regional Indian dishes freshly prepared to order.';
            const slugBase = rName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            const slug = `${slugBase || 'kitchen'}-${Date.now().toString(36)}`;
            const hero = HERO_IMAGES[createdUserId % HERO_IMAGES.length];
            db.prepare(
              `INSERT INTO restaurants (
                owner_id, name, slug, cuisine, city_area, description,
                rating, prep_time_mins, cost_for_two, is_pure_veg, is_open,
                hero_image, map_x, map_y
              ) VALUES (?, ?, ?, ?, ?, ?, 4.6, 26, 600, ?, 1, ?, 410, 220)`
            ).run(createdUserId, rName, slug, rCuisine, rArea, rDesc, newRestaurant.isPureVeg ? 1 : 0, hero);
          }
        }
      });

      tx();

      res.status(201).json({
        token,
        user: { id: createdUserId, name: cleanName, email: cleanEmail, role: cleanRole },
      });
    } catch (err) {
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = req.body ?? {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPassword) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = db
      .prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?')
      .get(cleanEmail) as (AuthUser & { password_hash: string }) | undefined;

    if (!user || !verifyPassword(cleanPassword, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = generateSessionToken();
    db.prepare(
      `INSERT INTO sessions (token, user_id, expires_at)
       VALUES (?, ?, datetime('now', '+7 days'))`
    ).run(token, user.id);

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    const token = req.headers.authorization!.slice(7).trim();
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  // =========================================================================
  // PUBLIC STOREFRONT ROUTES
  // =========================================================================
  app.get('/api/restaurants/unclaimed', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, name, cuisine, city_area
         FROM restaurants WHERE owner_id IS NULL ORDER BY id ASC`
      )
      .all();
    res.json({ restaurants: rows });
  });

  app.get('/api/restaurants', (req: Request, res: Response) => {
    const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const vegOnly = req.query.vegOnly === '1' || req.query.vegOnly === 'true';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'rating';

    const where: string[] = [];
    const params: unknown[] = [];

    if (cuisine && cuisine !== 'All') {
      where.push('r.cuisine = ?');
      params.push(cuisine);
    }
    if (vegOnly) {
      where.push('r.is_pure_veg = 1');
    }
    if (q) {
      where.push(`(
        LOWER(r.name) LIKE ?
        OR LOWER(r.cuisine) LIKE ?
        OR LOWER(r.city_area) LIKE ?
        OR EXISTS (
          SELECT 1 FROM menu_items m
          WHERE m.restaurant_id = r.id AND LOWER(m.name) LIKE ?
        )
      )`);
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    let orderBy = 'r.is_open DESC, r.rating DESC, r.id ASC';
    if (sort === 'fast') orderBy = 'r.is_open DESC, r.prep_time_mins ASC';
    if (sort === 'cost_asc') orderBy = 'r.is_open DESC, r.cost_for_two ASC';

    const sql = `
      SELECT r.id, r.name, r.slug, r.cuisine, r.city_area, r.description,
             r.rating, r.prep_time_mins, r.cost_for_two, r.is_pure_veg,
             r.is_open, r.hero_image, r.map_x, r.map_y,
             (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_available = 1) AS available_dishes
      FROM restaurants r
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${orderBy}
    `;

    const restaurants = db.prepare(sql).all(...params);
    res.json({ restaurants });
  });

  app.get('/api/restaurants/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid restaurant ID.' });
      return;
    }

    const restaurant = db
      .prepare(
        `SELECT id, name, slug, cuisine, city_area, description,
                rating, prep_time_mins, cost_for_two, is_pure_veg,
                is_open, hero_image, map_x, map_y
         FROM restaurants WHERE id = ?`
      )
      .get(id);

    if (!restaurant) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }

    const menu = db
      .prepare(
        `SELECT id, restaurant_id, name, description, category, price_inr,
                is_veg, spice_level, is_available, is_bestseller
         FROM menu_items
         WHERE restaurant_id = ?
         ORDER BY is_bestseller DESC, category ASC, id ASC`
      )
      .all(id);

    res.json({ restaurant, menu });
  });

  // =========================================================================
  // ORDER & SECURE PAYMENT ROUTES (Sign-In Required)
  // =========================================================================
  app.post('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
    const {
      restaurantId,
      items,
      customerName,
      customerPhone,
      deliveryAddress,
      pincode,
      instructions,
      payment,
    } = req.body ?? {};

    const rId = Number(restaurantId);
    if (!Number.isInteger(rId) || rId <= 0) {
      res.status(400).json({ error: 'Please select a valid restaurant.' });
      return;
    }

    const restaurant = db
      .prepare('SELECT id, name, is_open, prep_time_mins, map_x, map_y FROM restaurants WHERE id = ?')
      .get(rId) as
      | { id: number; name: string; is_open: number; prep_time_mins: number; map_x: number; map_y: number }
      | undefined;

    if (!restaurant) {
      res.status(404).json({ error: 'Selected restaurant does not exist.' });
      return;
    }
    if (!restaurant.is_open) {
      res.status(400).json({ error: `${restaurant.name} is currently closed for orders.` });
      return;
    }

    if (!Array.isArray(items) || items.length === 0 || items.length > 40) {
      res.status(400).json({ error: 'Your bag is empty or contains too many items.' });
      return;
    }

    const cleanName = typeof customerName === 'string' ? customerName.trim() : '';
    const cleanPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
    const cleanAddress = typeof deliveryAddress === 'string' ? deliveryAddress.trim() : '';
    const cleanPincode = typeof pincode === 'string' ? pincode.trim() : '';
    const cleanInstructions =
      typeof instructions === 'string' ? instructions.trim().slice(0, 200) : '';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please enter a valid recipient name.' });
      return;
    }
    if (!isValidIndianPhone(cleanPhone)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (cleanAddress.length < 6 || cleanAddress.length > 240) {
      res.status(400).json({ error: 'Please enter a complete delivery street address.' });
      return;
    }
    if (!isValidPincode(cleanPincode)) {
      res.status(400).json({ error: 'Please enter a valid 6-digit Indian pincode.' });
      return;
    }

    // Validate payment method strictly on the server (never persist raw card numbers/CVV)
    const method = payment?.method;
    if (method !== 'upi' && method !== 'card' && method !== 'cod') {
      res.status(400).json({ error: 'Choose a valid payment method (UPI, Card, or Cash on Delivery).' });
      return;
    }

    let paymentStatus: 'paid' | 'pending_cod' = 'paid';
    let maskedDetail = '';

    if (method === 'upi') {
      const upiMode = payment?.upiMode === 'qr' ? 'qr' : 'vpa';
      if (upiMode === 'qr') {
        maskedDetail = 'Verified via KhaanaX Dynamic UPI QR';
      } else {
        const upiId = typeof payment?.upiId === 'string' ? payment.upiId.trim() : '';
        if (!isValidUpiId(upiId)) {
          res.status(400).json({ error: 'Enter a valid UPI ID (for example, name@okhdfcbank).' });
          return;
        }
        maskedDetail = `UPI · ${upiId}`;
      }
      paymentStatus = 'paid';
    } else if (method === 'card') {
      const cardHolder = typeof payment?.cardHolder === 'string' ? payment.cardHolder.trim() : '';
      const cardNumber = typeof payment?.cardNumber === 'string' ? payment.cardNumber : '';
      const cardExpiry = typeof payment?.cardExpiry === 'string' ? payment.cardExpiry : '';
      const cardCvv = typeof payment?.cardCvv === 'string' ? payment.cardCvv : '';

      if (cardHolder.length < 2) {
        res.status(400).json({ error: 'Enter the cardholder name.' });
        return;
      }
      if (!isValidLuhnCard(cardNumber)) {
        res.status(400).json({ error: 'Please enter a valid card number.' });
        return;
      }
      if (!isValidCardExpiry(cardExpiry)) {
        res.status(400).json({ error: 'Card expiry must be a valid future MM/YY date.' });
        return;
      }
      if (!isValidCvv(cardCvv)) {
        res.status(400).json({ error: 'Enter a valid 3- or 4-digit CVV.' });
        return;
      }
      const digits = cardNumber.replace(/\D/g, '');
      const last4 = digits.slice(-4);
      const network = digits.startsWith('4')
        ? 'Visa'
        : digits.startsWith('5')
          ? 'Mastercard'
          : digits.startsWith('6')
            ? 'RuPay'
            : 'Card';
      maskedDetail = `${network} •••• ${last4}`;
      paymentStatus = 'paid';
    } else {
      maskedDetail = 'Cash / UPI payable at doorstep';
      paymentStatus = 'pending_cod';
    }

    // Authoritative server-side price lookup & calculation from SQLite
    const menuLookup = db.prepare(
      `SELECT id, name, price_inr, is_veg, is_available
       FROM menu_items WHERE id = ? AND restaurant_id = ?`
    );

    const validatedItems: {
      menuItemId: number;
      name: string;
      unitPriceInr: number;
      quantity: number;
      isVeg: number;
    }[] = [];

    let subtotalInr = 0;

    for (const rawItem of items) {
      const menuItemId = Number(rawItem?.menuItemId);
      const quantity = Number(rawItem?.quantity);
      if (!Number.isInteger(menuItemId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        res.status(400).json({ error: 'Invalid dish quantity in bag.' });
        return;
      }
      const dish = menuLookup.get(menuItemId, rId) as
        | { id: number; name: string; price_inr: number; is_veg: number; is_available: number }
        | undefined;
      if (!dish) {
        res.status(400).json({ error: 'One or more dishes are no longer on this menu.' });
        return;
      }
      if (!dish.is_available) {
        res.status(400).json({ error: `${dish.name} is currently sold out. Please remove it from your bag.` });
        return;
      }
      validatedItems.push({
        menuItemId: dish.id,
        name: dish.name,
        unitPriceInr: dish.price_inr,
        quantity,
        isVeg: dish.is_veg,
      });
      subtotalInr += dish.price_inr * quantity;
    }

    const cleanCoupon =
      typeof req.body?.couponCode === 'string' ? req.body.couponCode.trim().toUpperCase() : '';
    let discountInr = 0;
    let deliveryFeeInr = subtotalInr >= 499 ? 0 : 45;

    if (cleanCoupon === 'KHAANA10') {
      discountInr = Math.min(150, Math.round(subtotalInr * 0.1));
    } else if (cleanCoupon === 'SPICE50' && subtotalInr >= 299) {
      discountInr = 50;
    } else if (cleanCoupon === 'FREEDEL') {
      deliveryFeeInr = 0;
    }

    const discountedSubtotal = Math.max(0, subtotalInr - discountInr);
    const gstInr = Math.round(discountedSubtotal * 0.05);
    const totalInr = discountedSubtotal + gstInr + deliveryFeeInr;

    const orderCode = generateOrderCode();
    const trackingToken = generateTrackingToken();
    const referenceCode = generatePaymentReference(method);
    const dest = deriveDestinationCoords(
      cleanAddress,
      cleanPincode,
      restaurant.map_x,
      restaurant.map_y
    );

    let createdOrderId = 0;
    const tx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO orders (
            order_code, tracking_token, customer_id, restaurant_id, status,
            customer_name, customer_phone, delivery_address, pincode, instructions,
            subtotal_inr, gst_inr, delivery_fee_inr, total_inr,
            dest_x, dest_y, eta_mins
          ) VALUES (?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderCode,
          trackingToken,
          req.user!.id,
          rId,
          cleanName,
          cleanPhone,
          cleanAddress,
          cleanPincode,
          cleanInstructions,
          subtotalInr,
          gstInr,
          deliveryFeeInr,
          totalInr,
          dest.x,
          dest.y,
          restaurant.prep_time_mins + 8
        );
      createdOrderId = Number(info.lastInsertRowid);

      const insertOrderItem = db.prepare(
        `INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price_inr, quantity, is_veg)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const it of validatedItems) {
        insertOrderItem.run(
          createdOrderId,
          it.menuItemId,
          it.name,
          it.unitPriceInr,
          it.quantity,
          it.isVeg
        );
      }

      db.prepare(
        `INSERT INTO payment_transactions (order_id, method, status, reference_code, masked_detail, amount_inr)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(createdOrderId, method, paymentStatus, referenceCode, maskedDetail, totalInr);
    });

    tx();

    const snapshot = getOrderSnapshotById(createdOrderId);
    if (snapshot) {
      broadcastToRestaurant(rId, 'order:created', snapshot);
    }

    res.status(201).json({ order: snapshot });
  });

  app.get('/api/orders/my', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 20')
      .all(req.user!.id) as { id: number }[];
    const orders = rows.map((r) => getOrderSnapshotById(r.id, true)).filter(Boolean);
    res.json({ orders });
  });

  // =========================================================================
  // SAVED ADDRESSES ROUTES (Authenticated User Scoped)
  // =========================================================================
  app.get('/api/addresses', requireAuth, (req: AuthedRequest, res: Response) => {
    const addresses = db
      .prepare(
        `SELECT id, label, recipient_name, phone, street_address, pincode, instructions, is_default, created_at
         FROM user_addresses
         WHERE user_id = ?
         ORDER BY is_default DESC, id DESC`
      )
      .all(req.user!.id);
    res.json({ addresses });
  });

  app.post('/api/addresses', requireAuth, (req: AuthedRequest, res: Response) => {
    const { label, recipientName, phone, streetAddress, pincode, instructions, isDefault } =
      req.body ?? {};

    const cleanLabel =
      typeof label === 'string' && label.trim().length >= 1
        ? label.trim().slice(0, 30)
        : 'Home';
    const cleanName = typeof recipientName === 'string' ? recipientName.trim() : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    const cleanStreet = typeof streetAddress === 'string' ? streetAddress.trim() : '';
    const cleanPin = typeof pincode === 'string' ? pincode.trim() : '';
    const cleanNote = typeof instructions === 'string' ? instructions.trim().slice(0, 200) : '';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please enter a valid recipient name.' });
      return;
    }
    if (!isValidIndianPhone(cleanPhone)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (cleanStreet.length < 6 || cleanStreet.length > 240) {
      res.status(400).json({ error: 'Please enter a complete street address.' });
      return;
    }
    if (!isValidPincode(cleanPin)) {
      res.status(400).json({ error: 'Please enter a valid 6-digit Indian pincode.' });
      return;
    }

    const existingCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM user_addresses WHERE user_id = ?').get(req.user!.id) as {
        cnt: number;
      }
    ).cnt;
    if (existingCount >= 12) {
      res.status(400).json({ error: 'You can save up to 12 delivery addresses.' });
      return;
    }

    const makeDefault = Boolean(isDefault) || existingCount === 0 ? 1 : 0;

    let createdId = 0;
    const tx = db.transaction(() => {
      if (makeDefault) {
        db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      }
      const info = db
        .prepare(
          `INSERT INTO user_addresses (
            user_id, label, recipient_name, phone, street_address, pincode, instructions, is_default
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user!.id,
          cleanLabel,
          cleanName,
          cleanPhone,
          cleanStreet,
          cleanPin,
          cleanNote,
          makeDefault
        );
      createdId = Number(info.lastInsertRowid);
    });
    tx();

    const address = db
      .prepare(
        `SELECT id, label, recipient_name, phone, street_address, pincode, instructions, is_default, created_at
         FROM user_addresses WHERE id = ? AND user_id = ?`
      )
      .get(createdId, req.user!.id);
    res.status(201).json({ address });
  });

  app.patch('/api/addresses/:id/default', requireAuth, (req: AuthedRequest, res: Response) => {
    const addrId = Number(req.params.id);
    if (!Number.isInteger(addrId) || addrId <= 0) {
      res.status(400).json({ error: 'Invalid address ID.' });
      return;
    }
    const owned = db
      .prepare('SELECT id FROM user_addresses WHERE id = ? AND user_id = ?')
      .get(addrId, req.user!.id);
    if (!owned) {
      res.status(404).json({ error: 'Address not found.' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
      db.prepare('UPDATE user_addresses SET is_default = 1 WHERE id = ? AND user_id = ?').run(
        addrId,
        req.user!.id
      );
    });
    tx();
    res.json({ ok: true });
  });

  app.delete('/api/addresses/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const addrId = Number(req.params.id);
    if (!Number.isInteger(addrId) || addrId <= 0) {
      res.status(400).json({ error: 'Invalid address ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, is_default FROM user_addresses WHERE id = ? AND user_id = ?')
      .get(addrId, req.user!.id) as { id: number; is_default: number } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Address not found.' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM user_addresses WHERE id = ? AND user_id = ?').run(addrId, req.user!.id);
      if (existing.is_default) {
        const nextRow = db
          .prepare('SELECT id FROM user_addresses WHERE user_id = ? ORDER BY id DESC LIMIT 1')
          .get(req.user!.id) as { id: number } | undefined;
        if (nextRow) {
          db.prepare('UPDATE user_addresses SET is_default = 1 WHERE id = ?').run(nextRow.id);
        }
      }
    });
    tx();
    res.json({ ok: true });
  });

  app.get('/api/orders/:orderCode', (req: Request, res: Response) => {
    const code = req.params.orderCode;
    if (!code || code.length > 24) {
      res.status(400).json({ error: 'Invalid order code.' });
      return;
    }
    const snapshot = getOrderSnapshotByCode(code);
    if (!snapshot) {
      res.status(404).json({ error: `Order ${code} was not found. Double-check your order code.` });
      return;
    }
    res.json({ order: snapshot });
  });

  // Allow diners to start live rider dispatch tracking for placed/preparing orders directly from Track Order
  app.post('/api/orders/:orderCode/dispatch-live', (req: Request, res: Response) => {
    const code = typeof req.params.orderCode === 'string' ? req.params.orderCode.trim() : '';
    if (!code || code.length > 24 || !/^KX-[A-Z0-9]+$/i.test(code)) {
      res.status(400).json({ error: 'Invalid order code.' });
      return;
    }

    const row = db
      .prepare('SELECT id, status FROM orders WHERE UPPER(order_code) = UPPER(?)')
      .get(code) as { id: number; status: string } | undefined;

    if (!row) {
      res.status(404).json({ error: `Order ${code} was not found.` });
      return;
    }

    if (row.status === 'placed' || row.status === 'accepted' || row.status === 'preparing') {
      const rider = RIDERS[row.id % RIDERS.length];
      db.prepare(
        `UPDATE orders
         SET status = 'out_for_delivery', rider_name = ?, rider_phone = ?,
             route_progress = 0.05, eta_mins = 16, updated_at = datetime('now')
         WHERE id = ?`
      ).run(rider.name, rider.phone, row.id);
      startServerDispatchTracking(row.id);
    }

    const snapshot = getOrderSnapshotById(row.id);
    if (snapshot) {
      broadcastToOrder(snapshot.orderCode, 'order:status_updated', snapshot);
      broadcastToRestaurant(snapshot.restaurantId, 'order:status_updated', snapshot);
    }

    res.json({ order: snapshot });
  });

  // =========================================================================
  // RESTAURANT OWNER PORTAL ROUTES (Authenticated + Ownership Verified)
  // =========================================================================
  app.get('/api/owner/restaurants', requireOwner, (req: AuthedRequest, res: Response) => {
    const owned = db
      .prepare(
        `SELECT id, name, slug, cuisine, city_area, description, rating,
                prep_time_mins, cost_for_two, is_pure_veg, is_open, hero_image, map_x, map_y
         FROM restaurants WHERE owner_id = ? ORDER BY id ASC`
      )
      .all(req.user!.id);
    const unclaimed = db
      .prepare(
        `SELECT id, name, cuisine, city_area
         FROM restaurants WHERE owner_id IS NULL ORDER BY id ASC`
      )
      .all();
    res.json({ restaurants: owned, unclaimed });
  });

  app.post('/api/owner/restaurants/:id/claim', requireOwner, (req: AuthedRequest, res: Response) => {
    const restaurantId = Number(req.params.id);
    if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
      res.status(400).json({ error: 'Invalid restaurant ID.' });
      return;
    }
    const result = db
      .prepare('UPDATE restaurants SET owner_id = ? WHERE id = ? AND owner_id IS NULL')
      .run(req.user!.id, restaurantId);
    if (result.changes === 0) {
      res.status(409).json({ error: 'This kitchen is already managed by an owner or does not exist.' });
      return;
    }
    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId);
    res.json({ restaurant });
  });

  app.post('/api/owner/restaurants', requireOwner, (req: AuthedRequest, res: Response) => {
    const { name, cuisine, cityArea, description, prepTimeMins, costForTwo, isPureVeg } = req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanArea = typeof cityArea === 'string' ? cityArea.trim() : '';
    const cleanDesc = typeof description === 'string' ? description.trim() : '';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Kitchen name must be 2–80 characters.' });
      return;
    }
    if (cleanArea.length < 2 || cleanArea.length > 80) {
      res.status(400).json({ error: 'Neighborhood / area is required.' });
      return;
    }
    const cleanCuisine = VALID_CUISINES.includes(cuisine) ? cuisine : 'North Indian';
    const prep = Math.max(12, Math.min(75, Number(prepTimeMins) || 28));
    const cost = Math.max(150, Math.min(4000, Number(costForTwo) || 600));
    const slug = `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kitchen'}-${Date.now().toString(36)}`;
    const hero = HERO_IMAGES[Math.floor(Math.random() * HERO_IMAGES.length)];

    const info = db
      .prepare(
        `INSERT INTO restaurants (
          owner_id, name, slug, cuisine, city_area, description,
          rating, prep_time_mins, cost_for_two, is_pure_veg, is_open,
          hero_image, map_x, map_y
        ) VALUES (?, ?, ?, ?, ?, ?, 4.7, ?, ?, ?, 1, ?, 410, 220)`
      )
      .run(
        req.user!.id,
        cleanName,
        slug,
        cleanCuisine,
        cleanArea,
        cleanDesc || 'Freshly prepared regional Indian specialties.',
        prep,
        cost,
        isPureVeg ? 1 : 0,
        hero
      );

    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ restaurant });
  });

  app.patch('/api/owner/restaurants/:id', requireOwner, (req: AuthedRequest, res: Response) => {
    const restaurantId = Number(req.params.id);
    const owned = db
      .prepare('SELECT * FROM restaurants WHERE id = ? AND owner_id = ?')
      .get(restaurantId, req.user!.id) as Record<string, any> | undefined;

    if (!owned) {
      res.status(404).json({ error: 'Restaurant not found or access denied.' });
      return;
    }

    const { name, cuisine, cityArea, description, prepTimeMins, costForTwo, isPureVeg, isOpen } =
      req.body ?? {};

    const nextName =
      typeof name === 'string' && name.trim().length >= 2 ? name.trim().slice(0, 80) : owned.name;
    const nextCuisine = VALID_CUISINES.includes(cuisine) ? cuisine : owned.cuisine;
    const nextArea =
      typeof cityArea === 'string' && cityArea.trim().length >= 2
        ? cityArea.trim().slice(0, 80)
        : owned.city_area;
    const nextDesc =
      typeof description === 'string' && description.trim().length >= 5
        ? description.trim().slice(0, 280)
        : owned.description;
    const nextPrep =
      prepTimeMins !== undefined ? Math.max(10, Math.min(90, Number(prepTimeMins) || owned.prep_time_mins)) : owned.prep_time_mins;
    const nextCost =
      costForTwo !== undefined ? Math.max(100, Math.min(5000, Number(costForTwo) || owned.cost_for_two)) : owned.cost_for_two;
    const nextVeg = isPureVeg !== undefined ? (isPureVeg ? 1 : 0) : owned.is_pure_veg;
    const nextOpen = isOpen !== undefined ? (isOpen ? 1 : 0) : owned.is_open;

    db.prepare(
      `UPDATE restaurants
       SET name = ?, cuisine = ?, city_area = ?, description = ?,
           prep_time_mins = ?, cost_for_two = ?, is_pure_veg = ?, is_open = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      nextName,
      nextCuisine,
      nextArea,
      nextDesc,
      nextPrep,
      nextCost,
      nextVeg,
      nextOpen,
      restaurantId,
      req.user!.id
    );

    const updated = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId);
    res.json({ restaurant: updated });
  });

  app.get('/api/owner/restaurants/:id/menu', requireOwner, (req: AuthedRequest, res: Response) => {
    const restaurantId = Number(req.params.id);
    const owned = db
      .prepare('SELECT id FROM restaurants WHERE id = ? AND owner_id = ?')
      .get(restaurantId, req.user!.id);
    if (!owned) {
      res.status(404).json({ error: 'Restaurant not found or access denied.' });
      return;
    }

    const menu = db
      .prepare(
        `SELECT id, restaurant_id, name, description, category, price_inr,
                is_veg, spice_level, is_available, is_bestseller
         FROM menu_items WHERE restaurant_id = ?
         ORDER BY category ASC, id DESC`
      )
      .all(restaurantId);
    res.json({ menu });
  });

  app.post('/api/owner/restaurants/:id/menu', requireOwner, (req: AuthedRequest, res: Response) => {
    const restaurantId = Number(req.params.id);
    const owned = db
      .prepare('SELECT id FROM restaurants WHERE id = ? AND owner_id = ?')
      .get(restaurantId, req.user!.id);
    if (!owned) {
      res.status(404).json({ error: 'Restaurant not found or access denied.' });
      return;
    }

    const { name, description, category, priceInr, isVeg, spiceLevel, isBestseller } = req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanDesc = typeof description === 'string' ? description.trim() : '';
    const cleanCat = typeof category === 'string' ? category.trim() : '';
    const price = Math.round(Number(priceInr));
    const spice = ['Mild', 'Medium', 'Fiery'].includes(spiceLevel) ? spiceLevel : 'Medium';

    if (cleanName.length < 2 || cleanName.length > 90) {
      res.status(400).json({ error: 'Dish name must be 2–90 characters.' });
      return;
    }
    if (cleanCat.length < 2 || cleanCat.length > 50) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    if (!Number.isFinite(price) || price < 20 || price > 5000) {
      res.status(400).json({ error: 'Price must be between ₹20 and ₹5,000.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO menu_items (
          restaurant_id, name, description, category, price_inr,
          is_veg, spice_level, is_available, is_bestseller
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        restaurantId,
        cleanName,
        cleanDesc.slice(0, 240) || 'Freshly prepared with house-ground spices.',
        cleanCat,
        price,
        isVeg ? 1 : 0,
        spice,
        isBestseller ? 1 : 0
      );

    const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(info.lastInsertRowid);
    broadcastToRestaurant(restaurantId, 'menu:updated', { restaurantId });
    res.status(201).json({ item });
  });

  app.put('/api/owner/menu/:itemId', requireOwner, (req: AuthedRequest, res: Response) => {
    const itemId = Number(req.params.itemId);
    const existing = db
      .prepare(
        `SELECT m.id, m.restaurant_id
         FROM menu_items m
         JOIN restaurants r ON r.id = m.restaurant_id
         WHERE m.id = ? AND r.owner_id = ?`
      )
      .get(itemId, req.user!.id) as { id: number; restaurant_id: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Dish not found or access denied.' });
      return;
    }

    const { name, description, category, priceInr, isVeg, spiceLevel, isBestseller, isAvailable } =
      req.body ?? {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanDesc = typeof description === 'string' ? description.trim() : '';
    const cleanCat = typeof category === 'string' ? category.trim() : '';
    const price = Math.round(Number(priceInr));
    const spice = ['Mild', 'Medium', 'Fiery'].includes(spiceLevel) ? spiceLevel : 'Medium';

    if (cleanName.length < 2 || cleanCat.length < 2 || !Number.isFinite(price) || price < 20 || price > 5000) {
      res.status(400).json({ error: 'Please provide valid dish name, category, and price (₹20–₹5,000).' });
      return;
    }

    db.prepare(
      `UPDATE menu_items
       SET name = ?, description = ?, category = ?, price_inr = ?,
           is_veg = ?, spice_level = ?, is_bestseller = ?, is_available = ?
       WHERE id = ?`
    ).run(
      cleanName.slice(0, 90),
      cleanDesc.slice(0, 240),
      cleanCat.slice(0, 50),
      price,
      isVeg ? 1 : 0,
      spice,
      isBestseller ? 1 : 0,
      isAvailable !== false ? 1 : 0,
      itemId
    );

    const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(itemId);
    broadcastToRestaurant(existing.restaurant_id, 'menu:updated', {
      restaurantId: existing.restaurant_id,
    });
    res.json({ item });
  });

  app.patch('/api/owner/menu/:itemId/availability', requireOwner, (req: AuthedRequest, res: Response) => {
    const itemId = Number(req.params.itemId);
    const existing = db
      .prepare(
        `SELECT m.id, m.restaurant_id, m.is_available
         FROM menu_items m
         JOIN restaurants r ON r.id = m.restaurant_id
         WHERE m.id = ? AND r.owner_id = ?`
      )
      .get(itemId, req.user!.id) as { id: number; restaurant_id: number; is_available: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Dish not found or access denied.' });
      return;
    }

    const nextAvailable =
      typeof req.body?.isAvailable === 'boolean'
        ? req.body.isAvailable
          ? 1
          : 0
        : existing.is_available
          ? 0
          : 1;

    db.prepare('UPDATE menu_items SET is_available = ? WHERE id = ?').run(nextAvailable, itemId);
    const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(itemId);
    broadcastToRestaurant(existing.restaurant_id, 'menu:updated', {
      restaurantId: existing.restaurant_id,
    });
    res.json({ item });
  });

  app.delete('/api/owner/menu/:itemId', requireOwner, (req: AuthedRequest, res: Response) => {
    const itemId = Number(req.params.itemId);
    const existing = db
      .prepare(
        `SELECT m.id, m.restaurant_id
         FROM menu_items m
         JOIN restaurants r ON r.id = m.restaurant_id
         WHERE m.id = ? AND r.owner_id = ?`
      )
      .get(itemId, req.user!.id) as { id: number; restaurant_id: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Dish not found or access denied.' });
      return;
    }

    db.prepare('DELETE FROM menu_items WHERE id = ?').run(itemId);
    broadcastToRestaurant(existing.restaurant_id, 'menu:updated', {
      restaurantId: existing.restaurant_id,
    });
    res.json({ ok: true });
  });

  app.get('/api/owner/restaurants/:id/orders', requireOwner, (req: AuthedRequest, res: Response) => {
    const restaurantId = Number(req.params.id);
    const owned = db
      .prepare('SELECT id FROM restaurants WHERE id = ? AND owner_id = ?')
      .get(restaurantId, req.user!.id);
    if (!owned) {
      res.status(404).json({ error: 'Restaurant not found or access denied.' });
      return;
    }

    const rows = db
      .prepare('SELECT id FROM orders WHERE restaurant_id = ? ORDER BY id DESC LIMIT 50')
      .all(restaurantId) as { id: number }[];
    const orders = rows.map((r) => getOrderSnapshotById(r.id, true)).filter(Boolean);
    res.json({ orders });
  });

  app.patch('/api/owner/orders/:orderId/status', requireOwner, (req: AuthedRequest, res: Response) => {
    const orderId = Number(req.params.orderId);
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';

    const existing = db
      .prepare(
        `SELECT o.id, o.order_code, o.restaurant_id, o.status
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.id = ? AND r.owner_id = ?`
      )
      .get(orderId, req.user!.id) as
      | { id: number; order_code: string; restaurant_id: number; status: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Order not found or access denied.' });
      return;
    }

    const allowed = STATUS_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      res.status(400).json({
        error: `Cannot move order from "${existing.status}" to "${nextStatus}".`,
      });
      return;
    }

    if (nextStatus === 'accepted') {
      db.prepare(
        `UPDATE orders SET status = 'accepted', eta_mins = 28, updated_at = datetime('now') WHERE id = ?`
      ).run(orderId);
    } else if (nextStatus === 'preparing') {
      db.prepare(
        `UPDATE orders SET status = 'preparing', eta_mins = 22, updated_at = datetime('now') WHERE id = ?`
      ).run(orderId);
    } else if (nextStatus === 'out_for_delivery') {
      const rider = RIDERS[orderId % RIDERS.length];
      db.prepare(
        `UPDATE orders
         SET status = 'out_for_delivery', rider_name = ?, rider_phone = ?,
             route_progress = 0.05, eta_mins = 16, updated_at = datetime('now')
         WHERE id = ?`
      ).run(rider.name, rider.phone, orderId);
      startServerDispatchTracking(orderId);
    } else if (nextStatus === 'delivered') {
      if (activeDispatchTimers.has(orderId)) {
        clearInterval(activeDispatchTimers.get(orderId)!);
        activeDispatchTimers.delete(orderId);
      }
      db.prepare(
        `UPDATE orders SET status = 'delivered', route_progress = 1, eta_mins = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(orderId);
      db.prepare(
        `UPDATE payment_transactions SET status = 'paid' WHERE order_id = ? AND method = 'cod'`
      ).run(orderId);
    } else if (nextStatus === 'declined') {
      db.prepare(
        `UPDATE orders SET status = 'declined', eta_mins = 0, updated_at = datetime('now') WHERE id = ?`
      ).run(orderId);
      db.prepare(
        `UPDATE payment_transactions SET status = 'refunded' WHERE order_id = ? AND status = 'paid'`
      ).run(orderId);
    }

    const snapshot = getOrderSnapshotById(orderId);
    if (snapshot) {
      broadcastToOrder(snapshot.orderCode, 'order:status_updated', snapshot);
      broadcastToRestaurant(snapshot.restaurantId, 'order:status_updated', snapshot);
    }

    res.json({ order: snapshot });
  });

  // =========================================================================
  // VITE MIDDLEWARE (DEV) OR STATIC BUILD SERVING (PROD)
  // =========================================================================
  let viteServerPromise: ReturnType<typeof createViteServer> | null = null;
  if (process.env.NODE_ENV !== 'production') {
    // Initialize Vite concurrently so port 3000 opens immediately and HMR port 24678 never conflicts
    viteServerPromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      viteServerPromise!
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // =========================================================================
  // HTTP SERVER + REAL-TIME ORDER TRACKING WEBSOCKET HUB (/ws)
  // =========================================================================
  const server = http.createServer(app);
  const orderWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/ws') {
      orderWss.handleUpgrade(request, socket, head, (ws) => {
        orderWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  orderWss.on('connection', (ws: WebSocket) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'subscribe_order' && typeof msg.orderCode === 'string') {
          const code = msg.orderCode.trim().toUpperCase();
          addToRoom(orderRooms, code, ws);
          const snap = getOrderSnapshotByCode(code);
          if (snap) {
            ws.send(JSON.stringify({ event: 'order:snapshot', payload: snap }));
          }
        } else if (msg.type === 'subscribe_restaurant' && Number.isInteger(Number(msg.restaurantId))) {
          const rId = Number(msg.restaurantId);
          const token = typeof msg.token === 'string' ? msg.token : undefined;
          const user = resolveUserFromToken(token);
          if (user && user.role === 'owner') {
            const owns = db
              .prepare('SELECT id FROM restaurants WHERE id = ? AND owner_id = ?')
              .get(rId, user.id);
            if (owns) {
              addToRoom(restaurantRooms, rId, ws);
              ws.send(JSON.stringify({ event: 'restaurant:subscribed', payload: { restaurantId: rId } }));
            }
          }
        } else if (
          msg.type === 'rider:update_coordinates' &&
          typeof msg.orderCode === 'string' &&
          typeof msg.token === 'string'
        ) {
          // Authenticated owner can push real GPS coordinates for an active delivery order
          const user = resolveUserFromToken(msg.token);
          const lat = Number(msg.lat);
          const lng = Number(msg.lng);
          if (
            user &&
            user.role === 'owner' &&
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            lat >= -90 &&
            lat <= 90 &&
            lng >= -180 &&
            lng <= 180
          ) {
            const code = msg.orderCode.trim().toUpperCase();
            const ownedOrder = db
              .prepare(
                `SELECT o.id, o.order_code, o.status, o.route_progress, o.eta_mins
                 FROM orders o
                 JOIN restaurants r ON r.id = o.restaurant_id
                 WHERE UPPER(o.order_code) = UPPER(?) AND r.owner_id = ?`
              )
              .get(code, user.id) as
              | { id: number; order_code: string; status: string; route_progress: number; eta_mins: number }
              | undefined;
            if (ownedOrder && ownedOrder.status === 'out_for_delivery') {
              const heading = Number.isFinite(Number(msg.heading)) ? Number(msg.heading) : 0;
              const nextProgress =
                Number.isFinite(Number(msg.routeProgress))
                  ? Math.max(0, Math.min(1, Number(msg.routeProgress)))
                  : ownedOrder.route_progress;
              const nextEta =
                Number.isFinite(Number(msg.etaMins))
                  ? Math.max(0, Math.round(Number(msg.etaMins)))
                  : ownedOrder.eta_mins;
              broadcastToOrder(ownedOrder.order_code, 'rider:location_updated', {
                orderCode: ownedOrder.order_code,
                status: ownedOrder.status,
                source: 'gps',
                routeProgress: nextProgress,
                riderLatLng: { lat, lng, heading },
                etaMins: nextEta,
                updatedAt: new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      removeFromAllRooms(ws);
    });
  });

  // Resume dispatch tracking for any orders that were already out_for_delivery before restart
  const inFlight = db
    .prepare(`SELECT id FROM orders WHERE status = 'out_for_delivery'`)
    .all() as { id: number }[];
  for (const row of inFlight) {
    startServerDispatchTracking(row.id);
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KhaanaX server listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    for (const timer of activeDispatchTimers.values()) {
      clearInterval(timer);
    }
    activeDispatchTimers.clear();
    orderWss.close();
    if (viteServerPromise) {
      viteServerPromise.then((v) => v.close()).catch(() => {});
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start KhaanaX server:', err);
  process.exit(1);
});
