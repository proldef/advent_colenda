import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createHash, timingSafeEqual } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { couponRedemptions, wishes } from "../db/schema.js";

const COUPON_DAYS = new Set([3, 7, 10, 14, 19, 25, 26]);
const MAX_WISH_LENGTH = 1000;
const MAX_NOTE_LENGTH = 500;

function isDayUnlocked(day: number): boolean {
  const earliestMidnight = Date.UTC(2026, 11, day) - 14 * 60 * 60 * 1000;
  return Date.now() >= earliestMidnight;
}

function isAdmin(key: string | undefined): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || !key) return false;
  const a = createHash("sha256").update(key).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

const app = new Hono();

// --- Публичная часть (для Вари) ---

app.get("/api/coupons", async (c) => {
  const rows = await db
    .select({ day: couponRedemptions.day, redeemedAt: couponRedemptions.redeemedAt })
    .from(couponRedemptions);
  return c.json({ redeemed: rows });
});

app.post("/api/coupons/:day/redeem", async (c) => {
  const day = Number(c.req.param("day"));
  if (!Number.isInteger(day) || !COUPON_DAYS.has(day)) {
    return c.json({ error: "Такого купона нет" }, 404);
  }
  if (!isDayUnlocked(day)) {
    return c.json({ error: "Этот купон ещё не открылся" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE_LENGTH) : "";

  const inserted = await db
    .insert(couponRedemptions)
    .values({ day, note })
    .onConflictDoNothing()
    .returning();

  if (inserted.length === 0) {
    return c.json({ error: "Купон уже использован" }, 409);
  }
  return c.json({ ok: true, redeemedAt: inserted[0].redeemedAt }, 201);
});

app.get("/api/wishes/count", async (c) => {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(wishes);
  return c.json({ count: row?.count ?? 0 });
});

app.post("/api/wishes", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return c.json({ error: "Записка пустая" }, 400);
  if (text.length > MAX_WISH_LENGTH) {
    return c.json({ error: `Максимум ${MAX_WISH_LENGTH} символов` }, 400);
  }
  await db.insert(wishes).values({ text });
  return c.json({ ok: true }, 201);
});

// --- Секретная часть (для тебя) ---

app.use("/api/admin/*", async (c, next) => {
  if (!process.env.ADMIN_PASSWORD) {
    return c.json({ error: "Пароль администратора не настроен" }, 503);
  }
  if (!isAdmin(c.req.header("x-admin-key"))) {
    return c.json({ error: "Неверный пароль" }, 401);
  }
  await next();
});

app.get("/api/admin/summary", async (c) => {
  const [coupons, allWishes] = await Promise.all([
    db.select().from(couponRedemptions).orderBy(desc(couponRedemptions.redeemedAt)),
    db.select().from(wishes).orderBy(desc(wishes.createdAt)),
  ]);
  return c.json({ coupons, wishes: allWishes });
});

app.post("/api/admin/mark-seen", async (c) => {
  await Promise.all([
    db.update(couponRedemptions).set({ seen: true }).where(eq(couponRedemptions.seen, false)),
    db.update(wishes).set({ seen: true }).where(eq(wishes.seen, false)),
  ]);
  return c.json({ ok: true });
});

app.delete("/api/admin/coupons/:day", async (c) => {
  const day = Number(c.req.param("day"));
  if (!Number.isInteger(day)) return c.json({ error: "Неверный день" }, 400);
  await db.delete(couponRedemptions).where(eq(couponRedemptions.day, day));
  return c.json({ ok: true });
});

app.delete("/api/admin/wishes/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id)) return c.json({ error: "Неверный id" }, 400);
  await db.delete(wishes).where(eq(wishes.id, id));
  return c.json({ ok: true });
});

app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

// Раздача сайта (index.html, admin.html и музыки из папки public)
app.use("/*", serveStatic({ root: "./public" }));

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Что-то пошло не так" }, 500);
});

const port = Number(process.env.PORT) || 3000;
console.log(`Сервер запущен на порту ${port}`);
serve({ fetch: app.fetch, port });
