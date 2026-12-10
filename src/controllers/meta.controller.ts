import { NextFunction, Request, Response } from "express";
import { CustomError } from "../errors/customError.error";
import { Order } from "../models/order.model";
import { META_EVENTS, browserIds, clientInfo, hashPhone, hashValue, sendMetaEvent } from "../services/meta.service";
import { inBackground } from "../utils/background";
import { storeUrl } from "../utils/storeUrl";

/**
 * Recibe los eventos que el Pixel ya disparó en el navegador y los reenvía a la
 * Conversions API con el mismo event_id (Meta los deduplica). No incluye PII.
 */
export async function relayMetaEvent(req: Request, res: Response, next: NextFunction) {
  try {
    const { eventName, eventId, eventSourceUrl, customData, fbp, fbc } = req.body || {};
    if (typeof eventName !== "string" || !META_EVENTS.has(eventName)) throw new CustomError("Evento no permitido", 400);
    if (typeof eventId !== "string" || !/^[\w-]{6,80}$/.test(eventId)) throw new CustomError("Evento inválido", 400);

    res.status(202).json({ accepted: true });

    inBackground(sendMetaEvent({
      eventName,
      eventId,
      eventSourceUrl: typeof eventSourceUrl === "string" ? eventSourceUrl.slice(0, 500) : undefined,
      userData: { ...clientInfo(req), ...browserIds({ fbp, fbc }) },
      customData: customData && typeof customData === "object" ? customData : undefined,
    }), "Meta relay");
  } catch (error) {
    next(error);
  }
}

/** Purchase por Conversions API con datos del comprador (hasheados). Mismo event_id que el Pixel. */
export async function sendPurchaseToMeta(order: any, req: Request) {
  if (order.tracking?.purchaseSent) return;
  const [firstName, ...rest] = String(order.customer?.name || "").trim().split(/\s+/);
  await sendMetaEvent({
    eventName: "Purchase",
    eventId: order.orderNumber,
    eventSourceUrl: order.tracking?.eventSourceUrl || `${storeUrl()}/pay-response`,
    userData: {
      em: hashValue(order.customer?.email),
      ph: hashPhone(order.customer?.phone),
      fn: hashValue(firstName),
      ln: hashValue(rest.join(" ")),
      external_id: hashValue(order.orderNumber),
      fbp: order.tracking?.fbp,
      fbc: order.tracking?.fbc,
      ...clientInfo(req),
    },
    customData: {
      currency: "USD",
      value: order.total,
      order_id: order.orderNumber,
      content_type: "product",
      content_ids: order.items.map((item: any) => item.sku || item.name),
      contents: order.items.map((item: any) => ({ id: item.sku || item.name, quantity: item.quantity, item_price: item.price })),
      num_items: order.items.reduce((sum: number, item: any) => sum + item.quantity, 0),
    },
  });
  await Order.updateOne({ _id: order._id }, { $set: { "tracking.purchaseSent": true } }).catch(() => undefined);
}
