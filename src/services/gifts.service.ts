import { model, Schema } from "mongoose";
import { Order } from "../models/order.model";

const GiftRanking = model("GiftRanking", new Schema({ cutoff: { type: Date, unique: true }, skus: [String] }));
const day = 86400000;
let cached: { cutoff: number; result: Promise<string[]> } | undefined;

// Guayaquil stays at UTC-5 all year. Refresh lazily as well if the scheduler is late.
export function giftRanking(now = Date.now()) {
  const cutoff = Math.floor((now - 13 * 3600000) / day) * day + 13 * 3600000;
  if (cached?.cutoff === cutoff) return cached.result;
  const result = rank(cutoff).catch(error => {
    if (cached?.cutoff === cutoff) cached = undefined;
    throw error;
  });
  cached = { cutoff, result };
  return result;
}

async function rank(end: number) {
  const cutoff = new Date(end);
  const saved = await GiftRanking.findOne({ cutoff }).lean();
  if (saved) return saved.skus;
  const rows = await Order.aggregate<{ _id: string; orders: number }>([
    { $match: { status: "paid", createdAt: { $gte: new Date(end - 30 * day), $lt: cutoff } } },
    { $unwind: "$items" },
    { $match: { "items.sku": { $in: ["RP40", "BVRAMO01", "BV0500"] } } },
    { $group: { _id: { order: "$_id", sku: "$items.sku" } } },
    { $group: { _id: "$_id.sku", orders: { $sum: 1 } } },
    { $sort: { orders: -1, _id: 1 } },
  ]).option({ maxTimeMS: 1500 });
  const skus = rows.filter(row => row.orders >= 3).map(row => row._id);
  const savedRank = await GiftRanking.findOneAndUpdate({ cutoff }, { $setOnInsert: { skus } }, { upsert: true, new: true });
  return savedRank.skus;
}
