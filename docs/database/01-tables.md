# Tables

## users

- id
- name
- phone
- role_id
- is_verified
- is_active
- last_login_at
- created_at
- updated_at
- deleted_at

-------------------------

## roles

- id
- name
- description
- created_at
- updated_at
- deleted_at

-------------------------

## addresses

- id
- user_id
- title
- province
- city
- street
- postal_code
- created_at
- updated_at

-------------------------

## categories

- id
- name
- slug
- description
- parent_id
- sort_order
- is_active
- created_at
- updated_at
- deleted_at

-------------------------

## products

- id
- seller_id
- original_price
- product_type
- weight
- caffeine_level
- flavor_notes
- origin_country
- sold_count
- recommended
- warranty_description
- has_warranty
- how_to_use
- benefits
- ingredients
- rating
- title
- images
- thumbnail
- slug
- description
- price
- status
- created_at
- updated_at
- deleted_at

--------------------------

## product_categories

- product_id
- category_id

--------------------------

## inventories

- id
- product_id
- stock
- reserved_stock
- created_at
- updated_at

--------------------------

## carts

- id
- user_id
- status
- created_at
- updated_at

--------------------------

## cart_items

- id
- cart_id
- product_id
- quantity
- unit_price
- created_at
- updated_at

--------------------------

## orders

- id
- user_id
- coupon_id
- status
- total_price
- final_price
- shipping_address_id
- tracking_code
- shipped_at
- delivered_at
- paid_at
- created_at
- updated_at

--------------------------

## order_items

- id
- order_id
- product_id
- quantity
- unit_price
- created_at
- updated_at

--------------------------

## payments

- id
- order_id
- authority
- transaction_id
- amount
- status
- paid_at
- created_at

--------------------------

## reviews

- id
- user_id
- product_id
- rating
- is_approved
- comment
- created_at
- updated_at

---------------------------

## notifications

- id
- user_id
- title
- type
- message
- is_read
- created_at

---------------------------

## discounts

- id
- seller_id
- name
- type
- value
- description
- minimum_order_amount
- maximum_discount_amount
- usage_limit
- used_count
- is_active
- start_date
- end_date
- created_at
- updated_at

---------------------------

## product_discounts

- product_id
- discount_id

---------------------------

## coupons

- id
- code
- name
- type
- value
- description
- minimum_order_amount
- maximum_discount_amount
- usage_limit
- used_count
- is_active
- expires_at
- created_at
- updated_at

Field notes:

- code: unique coupon code entered by customers.
- type: PERCENTAGE or FIXED.
- value: percentage (0-100) or fixed discount amount.
- expires_at: coupon expiration timestamp.
- minimum_order_amount: optional minimum order total required to apply the coupon.
- maximum_discount_amount: optional cap for percentage-type coupons.

---------------------------

## articles

- id
- author_id
- title
- slug
- excerpt
- content
- thumbnail
- badge
- read_time
- is_published
- published_at
- created_at
- updated_at
- deleted_at

Field notes:

- author_id: admin user who created the article.
- slug: unique public identifier used in URLs.
- excerpt: short summary shown in article listings.
- content: full article body.
- thumbnail: optional cover image URL/path.
- badge: optional label shown on the article card (for example "Guide" or "New").
- read_time: estimated reading time in minutes.
- is_published: controls public visibility.
- published_at: timestamp set when the article is first published; null for drafts.
- deleted_at: soft delete timestamp; null for active articles.

----------------------------

## article_products

- article_id
- product_id

Field notes:

- Junction table for many-to-many links between articles and products.
- Composite unique key: (article_id, product_id).

----------------------------

## support_chat_conversations

- id
- owner_type
- owner_id
- status
- created_at
- updated_at
- expires_at

Field notes:

- id: application-generated conversation UUID.
- owner_type: guest or user.
- owner_id: guest identity id when owner_type is guest; user id when owner_type is user.
- owner_id is not a single foreign key because the owner table depends on owner_type.
- status: active or closed.
- expires_at: conversation expiration timestamp.
- Message text is not stored in this table.

----------------------------

## support_chat_guest_identities

- id
- token_hash
- created_at
- expires_at

Field notes:

- id: internal guest identity UUID.
- token_hash: SHA-256 hash of the guest cookie token; unique.
- The raw guest token is never stored.
- expires_at: guest identity expiration timestamp (30 days).

----------------------------