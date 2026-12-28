# Photos

Listed in `data/photos.json` and shown by `generate_drivers.py` as a photo plate on driver pages.

Rules for every photo here:

- **Credit line always shown**, exactly as the source gives it.
- **Shown as supplied.** Resized and cropped to fit the frame only: no filters, overlays, text or edits on the image.
- **Red Bull Content Pool** (`agency` field): editorial use only. Pages and articles are fine. Never use these in the Annual, merch, shop pages, ads or promo graphics (Instagram stories etc.); that needs a paid non-editorial licence.
- **Wikimedia Commons**: only CC BY, CC BY-SA, CC0 or public domain. Record `license` and `license_url`; set `"cropped": true` when the photo was cropped. CC BY-SA photos stay CC BY-SA 4.0 after cropping, and the credit line says so.

Files: `<code>.webp` at 1600 px wide and `<code>-800.webp` at 800 px, from the original download.
