# Business Rules

## Authentication

- Only authenticated users can place orders.
- Only authenticated users can submit reviews.
- Users can only manage their own profiles.

-------------------------------

## Products

- Products with zero stock cannot be purchased.
- Product prices cannot be left blank.
- Each product must belong to at least one category.
- Products cannot be purchased without registering.
- Only sellers can create products.
- Sellers can update only their own products.
- Sellers can delete only their own products.
- Product slug must be unique.
- Product title cannot be empty.
- Product price must be greater than zero.
- Product rating is calculated from approved reviews.
- Sold count increases only after successful payment.
- Archived products cannot be purchased.
- Inactive products are hidden from customers.

-------------------------------

## Shopping Cart

- A user can have only one active cart.
- An order cannot be created from an empty cart.
- The quantity of products in the cart cannot exceed the inventory.

-------------------------------

## Orders

- Orders are created from the user's active cart.
- After order creation, the active cart is marked COMPLETED.
- Orders must contain at least one product.
- An order must include a shipping address.
- Users can only view their own orders.
- Users can only cancel their own orders.
- An order can only be paid once.
- Inventory decreases only after successful payment.
- Orders cannot be canceled after shipment.
- Order total_price is the sum of order item prices at order creation.
- Order final_price is calculated from total_price after coupon discounts.
- Product-level discounts are applied before order creation and reflected in order item unit_price.

-------------------------------

## Payments

- Users can only pay for their own orders.
- Only orders with PENDING_PAYMENT status can be paid.
- An order can only have one successful payment.
- Successful payment marks the order as PAID.
- Failed payments do not mark the order as PAID.
- Inventory decreases only after successful payment.
- Sold count increases only after successful payment.

-------------------------------

## Discounts

- Only sellers can create product discounts.
- Sellers can manage only their own product discounts.
- Admins can view all product discounts.
- Only active discounts within start_date and end_date are applied.
- Expired discounts cannot be applied to products.
- A discount cannot make the product price less than zero.
- Product discounts are linked to products through product_discounts.

------------------------------

## Coupons

Order-level discount codes managed by administrators.

Difference from Discounts:

- Discounts are product-level and managed by sellers.
- Coupons are order-level and managed by admins.
- A product can have many discounts; an order can have at most one coupon.

Rules:

- Only admins can create, update, delete, and list coupons.
- Only customers can apply coupons to their own orders.
- Coupon codes must be unique.
- Coupon codes have expiration dates.
- Expired coupon codes cannot be applied.
- Only active coupons can be applied.
- Coupons can only be applied to orders with PENDING_PAYMENT status.
- An order can have at most one coupon.
- Coupon usage cannot exceed usage_limit.
- used_count increments only after successful payment.
- A coupon cannot reduce the final order price below zero.
- minimum_order_amount must be met before a coupon can be applied.
- maximum_discount_amount caps the discount for percentage-type coupons.
- Coupon type must be PERCENTAGE or FIXED.
- Removing a coupon from an unpaid order restores final_price to total_price.

------------------------------

## Reviews

- Customers can review a product only after purchasing it.
- A user can submit only one review per product.
- Users can only edit their own reviews.
- Users can only delete their own reviews.
- New reviews are not visible until approved.
- Only approved reviews are shown to customers.
- Product rating is calculated from approved reviews.
- Admins can approve or reject reviews.

------------------------------

## Notifications

- Users can only view their own notifications.
- Users can only mark their own notifications as read.
- New notifications are unread by default.
- Users receive a notification upon successful registration.
- Users receive a notification after a successful payment.
- Users receive a notification when their order status changes.

-------------------------------

## Categories

- A category name must be unique.
- A category slug must be unique.
- A category cannot be deleted if it contains products.

-------------------------------

## Articles

Content articles managed by administrators.

Rules:

- Only admins can create, update, delete, publish, and unpublish articles.
- Guests and customers can view only published articles.
- Article slug must be unique.
- Article title cannot be empty.
- Article content cannot be empty.
- Draft articles (is_published = false) are hidden from public endpoints.
- New articles are created as drafts.
- published_at is set when an article is published for the first time.
- Unpublishing an article hides it from public views without deleting it.
- Soft-deleted articles are hidden from both public and admin queries.
- An article belongs to one author (admin user).
- An article can be linked to many products through article_products.
- A product can appear in many articles.
- Attaching a product requires the product to exist.
- The same product cannot be attached to the same article more than once.

-------------------------------

## Support Chat

AI support conversations for guests and customers.

Rules:

- Guests and authenticated customers can send support messages.
- Authentication is optional.
- Guests are identified by the HTTP-only cookie support_chat_guest.
- Only the SHA-256 hash of a guest token is stored.
- Raw guest tokens are never stored and never returned in the JSON response.
- A guest identity expires after 30 days.
- A conversation belongs to one owner: a guest identity or an authenticated user.
- A requester can continue only a conversation they own.
- A new conversation is created when conversationId is omitted.
- Conversation ownership is stored in PostgreSQL.
- Conversation turns, state, and referenced products are stored in Redis.
- Redis conversation data expires after 24 hours.
- Only the newest 20 messages are kept for the model context.
- Product answers must use database records.
- Active products are included, including products with zero available stock.
- Available stock is stock minus reserved stock.
- Missing inventory must be described as unknown, not as zero stock.
- The model must not invent products or stock quantities.
- Product identifiers are not sent to the model.
- An empty active catalog returns a fixed reply without calling the model.

-------------------------------

## Seller

- Sellers can view and update only their own profile.
- Sellers can manage only their own products.
- Sellers can view only their own orders.
- Sellers cannot access other sellers' information.
- Sellers can confirm only delivered orders.
- Sellers can manage only their own product discounts.

-------------------------------

## Inventory

- Each product must have one inventory.
- Stock cannot be negative.
- Reserved stock cannot be greater than stock.
- Products with zero available stock cannot be purchased.
- Only product owner seller can update inventory.
- Admin can update any inventory.
- Inventory changes must be tracked.

-------------------------------

## Dashboard

Read-only overview analytics for administrators and sellers.

Rules:

- Only admins can access admin dashboard endpoints.
- Only sellers can access seller dashboard endpoints.
- Dashboard endpoints are read-only and must not mutate business data.
- Admin dashboard metrics are platform-wide.
- Seller dashboard metrics must be scoped to the authenticated seller only.
- Revenue is calculated from paid orders using final_price (orders with paidAt set).
- Pending payment orders are not counted as revenue.
- Shipped and delivered orders remain included in revenue because payment was completed.
- Low-stock metrics are based on available inventory for active products.
- GET /admin/dashboard/sales groups by paidAt using groupBy=day|month.

-------------------------------

## Reports

Read-only detailed reports for administrators and sellers.

Rules:

- Only admins can access admin report endpoints.
- Only sellers can access seller report endpoints.
- Report endpoints are read-only and must not mutate business data.
- Admin reports may include platform-wide data.
- Seller reports must include only the authenticated seller's products and related orders.
- Reports may support date range and status filters.
- Dashboard and Reports are separate concerns: overview metrics versus detailed listings.