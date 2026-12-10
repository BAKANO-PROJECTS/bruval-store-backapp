import express, { Application } from "express";
import { completeOrderDelivery, confirmPayphonePayment, createOrder, getProductBySlug, listProducts, lookupOrders, productsSitemap } from "../controllers/store.controller";
import { relayMetaEvent } from "../controllers/meta.controller";
import { createAdminProduct, createAdminUser, deleteAdminProduct, listAdminProducts, listOrders, loginAdmin, updateAdminProduct, uploadAdminProductImage } from "../controllers/admin.controller";
import { authMiddleware } from "../middlewares/auth.middleware";

function routerApi(app: Application) {
  const router = express.Router();
  app.use("/api", router);

  router.get("/products", listProducts);
  router.get("/products/sitemap.xml", productsSitemap);
  router.get("/products/:slug", getProductBySlug);
  router.post("/meta/events", relayMetaEvent);
  router.post("/orders", createOrder);
  router.post("/orders/lookup", lookupOrders);
  router.post("/orders/:orderNumber/delivery", completeOrderDelivery);
  router.post("/payments/payphone/confirm", confirmPayphonePayment);
  router.post("/admin/login", loginAdmin);
  router.get("/admin/orders", authMiddleware, listOrders);
  router.post("/admin/users", authMiddleware, createAdminUser);
  router.get("/admin/products", authMiddleware, listAdminProducts);
  router.post("/admin/products/image", authMiddleware, uploadAdminProductImage);
  router.post("/admin/products", authMiddleware, createAdminProduct);
  router.patch("/admin/products/:id", authMiddleware, updateAdminProduct);
  router.delete("/admin/products/:id", authMiddleware, deleteAdminProduct);
}

export default routerApi;
