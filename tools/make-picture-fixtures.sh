#!/bin/bash
# Maintainer tool: the small test pictures of test/fixtures/pictures (made with ImageMagick). q.png is the truth; every other file is
# the same picture in another format or variant, and test/images.test.js checks that our decoders give exactly q.png back.
set -e
cd "$(dirname "$0")/../test/fixtures/pictures"
python3 - <<'PY'
from PIL import Image, ImageDraw
im = Image.new('RGB', (41, 30), 'white'); d = ImageDraw.Draw(im)           # odd width: row padding
for x in range(41): d.line([(x, 0), (x, 29)], fill=(int(255 * x / 40), int(255 * (1 - x / 40)), 128))
d.rectangle([3, 3, 37, 26], outline='black'); d.ellipse([14, 8, 28, 22], fill='red'); d.polygon([(5, 25), (12, 12), (19, 25)], fill='blue')
im.save('src.png')
PY
convert src.png -colors 24 -type Palette PNG24:q.png
convert q.png -colorspace Gray -depth 8 PNG24:qgray.png
convert q.png gif:q.gif
convert q.png -interlace GIF gif:q_interlaced.gif
convert q.png tga:q.tga
convert q.png -compress RLE tga:q_rle.tga
convert q.png -type Palette tga:q_cmap.tga
convert qgray.png -colorspace Gray tga:q_gray.tga
convert q.png -compress RLE bmp3:q_rle8.bmp
convert q.png -colors 16 -type Palette -depth 4 PNG24:q16.png
convert q16.png -colors 16 -depth 4 -compress RLE bmp3:q_rle4.bmp
convert q.png bmp2:q_os2.bmp
convert q.png dcx:q.dcx
convert q.png -monochrome -type Bilevel -depth 1 PNG24:q1.png
convert q1.png -type Bilevel bmp3:q1.bmp
convert q1.png -type Bilevel pcx:q1.pcx
convert q1.png -type Bilevel dcx:q1.dcx
convert q1.png -type Bilevel -compress Group4 tif:q1_g4.tif
convert q1.png -type Bilevel -define quantum:polarity=min-is-white -depth 1 -compress Zip tif:q1_zip.tif
convert q.png -colorspace Gray -depth 8 -compress None tif:q8.tif
convert q.png wpg:q.wpg
convert q1.png -type Bilevel wpg:q1.wpg
convert q.png -colorspace Gray -depth 8 -compress Zip tif:q8_zip.tif
convert q.png -type TrueColor -compress Zip tif:q_zip.tif
convert q.png -type TrueColor -compress Zip -define tiff:predictor=2 tif:q_zip_pred.tif
rm src.png
ls -la
# q_rle8_abs.bmp and q_rle4_abs.bmp (RLE with absolute runs and delta moves) are made by tools/make-rle-fixtures.py
