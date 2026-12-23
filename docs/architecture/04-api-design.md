# API Design

## Authentication

POST   /auth/register

POST   /auth/login

POST   /auth/verify-otp

POST   /auth/logout

POST /auth/refresh

---------------------------

## Roles

GET    /roles

GET    /roles/:id

POST   /roles

PATCH  /roles/:id

DELETE /roles/:id

----------------------------

## Sellers

GET    /seller/profile

PATCH  /seller/profile

GET    /seller/products

PATCH  /seller/inventory/:productId

GET    /seller/orders

GET    /seller/orders/:id

PATCH  /seller/orders/:id/received

----------------------------

## Admin - User Management

GET    /admin/users

GET    /admin/users/:id

PATCH  /admin/users/:id

PATCH  /admin/users/:id/suspend

PATCH  /admin/users/:id/activate

----------------------------

## Admin - Order Management

GET    /admin/orders

PATCH  /admin/orders/:id/status

PATCH  /admin/orders/:id/ship

PATCH  /admin/orders/:id/deliver

----------------------------

## Users

GET     /users/profile

PATCH   /users/profile

GET     /users/addresses

POST    /users/addresses

PATCH   /users/addresses/:id

DELETE  /users/addresses/:id

-----------------------------

## Products

Customer

GET   /products

GET   /products/:id

-----------------------------

Seller

POST   /seller/products

PATCH  /seller/products/:id

DELETE /seller/products/:id

GET    /seller/products

-----------------------------

Admin

GET    /admin/products

PATCH  /admin/products/:id

DELETE /admin/products/:id

-----------------------------

## Categories

POST   /admin/categories

GET    /categories

GET    /categories/:id

PATCH  /admin/categories/:id

DELETE /admin/categories/:id

------------------------------

## Inventory

GET    /products/:productId/inventory

PATCH  /seller/inventory/:productId

PATCH  /admin/inventory/:productId

------------------------------

## Cart

GET    /cart

POST   /cart/items

PATCH  /cart/items/:id

DELETE /cart/items/:id

DELETE /cart/clear

------------------------------

## Orders

GET    /orders

GET    /orders/:id

POST   /orders

PATCH  /orders/:id/cancel

POST   /orders/:id/coupon

DELETE /orders/:id/coupon

-------------------------------

## Payments

POST   /payments/:orderId

GET    /payments/verify

POST   /payments/callback

-------------------------------

## Reviews

Customer

POST   /reviews

GET    /products/:productId/reviews

PATCH  /reviews/:id

DELETE /reviews/:id

-------------------------------

Admin

GET    /admin/reviews

PATCH  /admin/reviews/:id/approve

PATCH  /admin/reviews/:id/reject

--------------------------------

## Discounts

Admin

GET    /admin/discounts

Seller

GET    /seller/discounts

POST   /seller/discounts

POST   /seller/discounts/:discountId/products/:productId

PATCH  /seller/discounts/:id

DELETE /seller/discounts/:id

--------------------------------

## Coupons

Admin

GET    /admin/coupons

GET    /admin/coupons/:id

POST   /admin/coupons

PATCH  /admin/coupons/:id

DELETE /admin/coupons/:id

Customer

POST   /orders/:id/coupon

DELETE /orders/:id/coupon

Notes:

- Apply/remove coupon endpoints require authentication.
- Coupons can only be applied to the customer's own orders.
- Coupons can only be applied while the order status is PENDING_PAYMENT.
- POST /orders/:id/coupon request body: { "code": "SUMMER20" }
- Applying a coupon updates orders.final_price based on orders.total_price.
- Removing a coupon resets orders.coupon_id to null and restores final_price to total_price.

--------------------------------

## Support Chat

POST   /support-chat

Notes:

- Authentication is optional.
- Guests and customers can send messages.
- An invalid or expired access token returns 401.
- Request body: { "message": "چه محصولاتی دارید؟", "conversationId": "optional-uuid" }
- message is required, trimmed, and limited to 2000 characters.
- conversationId continues an existing conversation.
- Omitting conversationId starts a new conversation.
- Response data: { "reply": "...", "conversationId": "uuid" }
- Guests receive an HTTP-only cookie named support_chat_guest.
- The raw guest token is never returned in the JSON body.
- A conversation can be continued only by its owner.
- Accessing another owner's conversation returns 403.
- Product answers use active catalog data, including out-of-stock products.
- An empty active catalog returns a fixed reply and does not call the AI model.
- AI failures return 503.

--------------------------------

## Notifications

GET    /notifications

PATCH  /notifications/:id/read

--------------------------------

## Articles

Public

GET    /articles

GET    /articles/:slug

Admin

GET    /admin/articles

GET    /admin/articles/:id

POST   /admin/articles

PATCH  /admin/articles/:id

POST   /admin/articles/:id/publish

POST   /admin/articles/:id/unpublish

DELETE /admin/articles/:id

POST   /admin/articles/:id/products/:productId

DELETE /admin/articles/:id/products/:productId

Notes:

- Public endpoints return only published articles.
- Admin endpoints require authentication and the ADMIN role.
- Article slug must be unique.
- New articles are created as drafts (is_published = false).
- POST /admin/articles/:id/publish sets published_at only on the first publication.
- POST /admin/articles/:id/unpublish hides the article but preserves published_at.
- DELETE soft-deletes the article (sets deleted_at).
- Product attach/remove endpoints manage the article_products junction table.
- An article can be linked to many products; a product can appear in many articles.

--------------------------------

## Dashboard

Admin

GET    /admin/dashboard/statistics

GET    /admin/dashboard/sales

Seller

GET    /seller/dashboard

Notes:

- Dashboard endpoints require authentication.
- Admin endpoints require the ADMIN role.
- Seller endpoints require the SELLER role.
- Dashboard endpoints are read-only.
- Admin dashboard returns platform-wide metrics.
- Seller dashboard returns metrics only for the authenticated seller's own products and orders.
- GET /admin/dashboard/sales may accept optional query params such as from, to, and groupBy=day|month.
- Revenue is calculated from paid orders using final_price for orders with paidAt set.
- Sales analytics are grouped by paidAt.

--------------------------------

## Reports

Admin

GET    /admin/reports/orders

GET    /admin/reports/products

GET    /admin/reports/users

Seller

GET    /seller/reports/orders

GET    /seller/reports/products

Notes:

- Report endpoints require authentication.
- Admin endpoints require the ADMIN role.
- Seller endpoints require the SELLER role.
- Report endpoints are read-only.
- Admin reports may include platform-wide filtered listings.
- Seller reports must return only data related to the authenticated seller.
- Reports may accept optional query filters such as from, to, status, and pagination params.
- Dashboard provides overview metrics; Reports provide detailed listings.