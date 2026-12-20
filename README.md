# PuzzleTube Cipher Generator

A browser-based generator of 3D-printable STL files for the **PuzzleTube** mechanical cipher. Enter a code, and the app engraves its characters into four rotatable rings. Each character is recessed into the outer surface of its ring; when a ring is turned so that the engraving lines up with the slot window, the character becomes visible and the cipher is "open".

The app runs entirely in the browser: geometry is generated on the client, previewed in 3D, and exported as binary STL files ready for slicing.

This project is a generator for the **[Puzzle Tube for Gifting Cash](https://makerworld.com/ru/models/2023265-puzzle-tube-for-gifting-cash#profileId-2180974)** model created by **N33 Designs** on MakerWorld. Huge thanks to N33 Designs for this great model!

## Features

- Live 3D preview of the assembled tube and all four rings (Three.js).
- Engraving of up to four Unicode characters, one per ring, into an 8-cell grid on each ring.
- Automatic cell fill from the code:
  - digits cycle `0–9`;
  - Russian letters cycle `А–Я` with `Ё`, preserving case;
  - Latin letters cycle `A–Z` / `a–z`, preserving case;
  - any other character repeats.
- Manually editable cells; the window cell (the one visible through the slot) is fixed by the code.
- Adjustable engraving depth from `0.1` to `1.0 mm` (default `0.6 mm`).
- Per-ring STL export and download of the blank middle part.
- Watertight meshes produced with CSG booleans via `manifold-3d`.
- CLI scripts for batch ring export and mesh verification.

## Requirements

- A modern browser with WebGL and ES module / import map support.
- Any static HTTP server (for example, Python 3).
- [Node.js](https://nodejs.org/) for the CLI scripts.

No `npm install` is required: the Node scripts use the vendored libraries in `vendor/`. The browser loads Three.js and the vendored libraries through the import map in `index.html`, so an internet connection is needed for the CDN-hosted modules.

## Getting Started

Start a static server from the repository root:

```bash
python -m http.server 8080
```

Then open [http://localhost:8080/](http://localhost:8080/).

The page must be served over HTTP; opening `index.html` directly as a `file://` URL will not work because the app fetches STL models and ES modules.

## Usage

1. Enter a code in the **Code** field (up to four characters). The default is `2027`.
2. Check the **Cell grid**. The first cell of each ring is the window cell at `φ = 180°` and receives the corresponding code character. The remaining seven cells are filled automatically and can be edited individually.
3. Adjust **Engraving depth** if needed. The preview updates automatically.
4. Click **Apply engraving** to force a preview refresh.
5. Export the result:
   - **Export Ring 1–4** downloads `ring<N>_code_<symbol>.stl`;
   - **Download middle STL** downloads `PuzzleTubeV2_blank_middle.stl`.

Exporting rings requires a four-character code. If a character has no glyph in the bundled font, the app shows a warning and skips that cell during engraving. Characters outside the font's coverage (including most emoji) will therefore not be engraved.

## CLI

Run the engraving test (checks that generated meshes are watertight and prints an ASCII view of each groove):

```bash
npm test
```

Export four engraved rings for a code:

```bash
node export_rings.mjs 2027 stl_out
```

- First argument: code (up to four characters; missing characters are padded with `0`). Default: `2027`.
- Second argument: output directory. Default: `stl_out` (ignored by Git).

The script writes `ring1_code_<symbol>.stl` through `ring4_code_<symbol>.stl` using an engraving depth of `0.5 mm`.

## Project Structure

```text
.
├── index.html              # UI, import map, and styles
├── js/
│   ├── app.js              # 3D viewer, UI state, preview, and browser export
│   ├── engrave.js          # Glyph extrusion and CSG engraving pipeline
│   ├── symbols.js          # Code parsing and automatic cell fill
│   ├── fonts.js            # Font loading and glyph contour extraction
│   ├── manifold3d.js       # manifold-3d initialization and mesh conversion
│   └── stl.js              # Binary STL parser and writer
├── fonts/
│   └── LiberationSans-Bold.ttf
├── stlModels/              # Blank PuzzleTube V2 middle part and four rings
├── vendor/                 # Vendored manifold-3d and opentype.js builds
├── licenses/               # Full license texts for third-party components
├── export_rings.mjs        # CLI ring export
├── test_engrave.mjs        # Engraving and watertightness test
├── LICENSE                 # CC0 1.0 Universal (project code and docs)
├── THIRD_PARTY_NOTICES.md  # Third-party licenses and model attribution
└── package.json
```

## How It Works

1. A character is converted to vector contours with `opentype.js` and scaled to the target engraving size.
2. The contours are extruded into a prism and wrapped onto the cylindrical outer surface of a ring.
3. The prism is subtracted from the ring mesh with `manifold-3d`. A cylindrical core is subtracted from the tool first so the groove bottom follows the ring's curvature.
4. The result is converted back to triangles and written as a binary STL (50 bytes per triangle).

Each ring has 8 cells spaced by 45°. Cell 0 is centered at `φ = 180°`, at the slot window, and the other cells follow in increasing angle. In the browser, characters are rotated 90° inside their cells.

The geometry constants in `js/engrave.js` and `js/app.js` are tuned to the blank models in `stlModels/` (`PuzzleTubeV2_blank_middle.stl` and `PuzzleTubeV2_blank_ring1.stl`–`ring4.stl`). Using different models may require updating those constants.

## Third-Party Libraries

- [Three.js](https://threejs.org/) — 3D rendering (loaded from jsDelivr in the browser).
- [manifold-3d](https://github.com/elalish/manifold) — robust mesh booleans.
- [opentype.js](https://opentype.js.org/) — font parsing and glyph outlines.
- [Liberation Sans Bold](https://github.com/liberationfonts/liberation-fonts) — bundled engraving font.

## License

This project's own source code and documentation are released under **CC0 1.0 Universal** — see [LICENSE](LICENSE). You can use, modify, and distribute it for any purpose, including commercial use, without asking permission and without any attribution requirement.

Third-party components remain under their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the `licenses/` directory. The blank STL models in `stlModels/` belong to the original **Puzzle Tube for Gifting Cash** model by **N33 Designs** on MakerWorld and are governed by that model's terms.
