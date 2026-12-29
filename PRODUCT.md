# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Families buying everyday homemade snacks, and people putting together snack gifts in Kerala.

## Product Purpose

Mama Coco sells homemade cookies, bars, choco treats and mixes from a home-based unit in Chelamattom, Ernakulam, Kerala. The site lets people discover the snacks, fill a cart or a gift hamper, and send the order on WhatsApp.

## Positioning

Homemade with love. Small-batch homemade treats, crafted for the moments worth sharing.

## Brand Commitments

- Keep the supplied Mama mascot and hand-lettered wordmark as drawn.
- Palette: warm cream, deep cocoa, chocolate, honey yellow, terracotta, muted sage.
- Direction pinned by the owner: brutalist artisanal luxury. Oversized condensed type, asymmetry, real product photography, handwritten notes.

## Capabilities and Constraints

- Catalogue, weights and prices: `src/data/products.js`. Prices, weights and ingredients come from Mama Coco's WhatsApp catalogue (wa.me/c/917558888422, read on 3 December 2026). Homestyle Wheat Cookies and Wheat Cookies are not in that catalogue, so the site asks for the price on WhatsApp. The catalogue's struck-out prices are not shown. Masala Biscuits carry the brown non-veg mark and list eggs, so every place that sells them says so. The large Milky Confection is 60g, as its wrapper prints (confirmed by the owner on 10 December 2026); the WhatsApp catalogue still says 65g.
- Orders go to the WhatsApp number in `src/data/site.js`. No online payment.
- Allergens, storage, best before, claims and nutrition amounts: `src/data/labels.js`, from the label PDFs. The owner asked for these on 23 December 2026, knowing some printed numbers are wrong, so the % RDA column is left out. "Gluten Free" is printed on the Protein Mix jar but not shown, because the mix contains wheat.
- Traditional Protein Mix and Homemade Ghee come from the same PDFs. The owner removed Wheat Cookies and turned down Dark Confection 60g on 23 December 2026. No price is printed, so the site asks on WhatsApp, and they show the label because there is no photo.
- No discounts, offers, certifications, other nutrition figures, health claims or testimonials unless Mama Coco confirms them.

## Assumptions

Written from the owner's brief and the existing storefront, without a separate interview.
