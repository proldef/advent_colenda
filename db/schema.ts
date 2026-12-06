import { pgTable, serial, text, timestamp, integer, boolean } from "drizzle-orm/pg-core";

// Использованные купоны из адвент-календаря (один купон = один день декабря)
export const couponRedemptions = pgTable("coupon_redemptions", {
  day: integer().primaryKey(),
  note: text().notNull().default(""),
  redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow(),
  seen: boolean().notNull().default(false),
});

// «Банка желаний»: записки от Вари
export const wishes = pgTable("wishes", {
  id: serial().primaryKey(),
  text: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  seen: boolean().notNull().default(false),
});
