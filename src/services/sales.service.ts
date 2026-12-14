import { Resend } from "resend";
import { Order } from "../models/order.model";
import { storeUrl } from "../utils/storeUrl";

// Only newly approved orders enter the queue. Old purchases never trigger a notification.
export async function flushSales(orderNumber?: string) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  const key = process.env.RESEND_API_KEY?.trim();
  const to = [...new Set((process.env.SALE_ALERT_TO || "").split(",").map(s => s.trim()).filter(Boolean))];
  if (!key || !to.length) throw new Error("Missing RESEND_API_KEY or SALE_ALERT_TO");
  const resend = new Resend(key);
  const failures: string[] = [];
  for (let i = 0; i < (orderNumber ? 1 : 10); i++) {
    const now = new Date();
    const order = await Order.findOneAndUpdate(
      { ...(orderNumber ? { orderNumber } : {}), status: "paid", alertDue: { $lte: now, $type: "date" } },
      { $set: { alertDue: new Date(now.getTime() + 60000) } },
      { sort: { alertDue: 1 }, new: true, timestamps: false },
    );
    if (!order) break;
    const text = [
      "Pago aprobado por PayPhone", "Pedido " + order.orderNumber, "",
      ...order.items.map(item => item.quantity + " × " + item.name.replace(/[\r\n]+/g, " ")),
      "Total USD " + order.total.toFixed(2), "",
      "Revisa los datos del pedido y la entrega en " + storeUrl() + "/admin",
    ].join("\n");
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await resend.emails.send({
          from: process.env.RESEND_FROM?.trim() || "Bruval Flores <team@bruval.ec>",
          to, subject: "Venta confirmada | " + order.orderNumber, text,
        }, { idempotencyKey: "sale/" + order.orderNumber });
        if (result.error || !result.data?.id) throw new Error("Resend rejected sale alert");
        await Order.updateOne({ _id: order._id }, { $unset: { alertDue: 1 }, $set: { alertId: result.data.id } }, { timestamps: false });
        break;
      } catch {
        if (attempt === 2) {
          failures.push(order.orderNumber);
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
  }
  if (failures.length) throw new Error("Sale alerts pending: " + failures.join(", "));
}
