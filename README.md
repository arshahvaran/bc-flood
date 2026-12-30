<p align="center">
  <img src="assets/logo.png" alt="BC Flood Susceptibility Explorer" width="150">
</p>

<h1 align="center">BC Flood Susceptibility Explorer</h1>

<p align="center">
  <a href="https://ee-arshahvaran.projects.earthengine.app/view/bc-flood"><img src="https://img.shields.io/badge/Live%20app-Earth%20Engine-1b2a7a" alt="Live app"></a>
  <a href="https://github.com/arshahvaran/bc-flood/tags"><img src="https://img.shields.io/badge/version-1.1-informational" alt="Version"></a>
  <a href="https://creativecommons.org/licenses/by-nc/4.0/"><img src="https://img.shields.io/badge/License-CC%20BY--NC%204.0-lightgrey.svg" alt="CC BY-NC 4.0"></a>
</p>

**An Earth Engine app that puts two flood susceptibility maps of British Columbia, Canada, side by side, cell by cell.**

**Live app:** https://ee-arshahvaran.projects.earthengine.app/view/bc-flood

![The app with the two maps compared at one cell](assets/screenshot.png)

## Why two maps

Floods are often recorded where people live and travel. A map trained on flood records can therefore reflect access (roads, buildings and people) as well as flooding. The app shows two maps from the same study.

| Map | Predictors |
| --- | --- |
| Main map | nine predictors, with land cover, human modification and the distances to roads and built-up land |
| Second map | made without the access predictors and land cover |

A comparison of the two maps shows how the scores change when the model is made without the access predictors and land cover. The second map is not corrected for flood reporting.

## What it shows

Each map comes as five products at 100 m (EPSG:3005):

| Product | Meaning |
| --- | --- |
| Five classes | classes of equal land area, from very low to very high |
| Score | relative score of recorded flood occurrence, 0 to 1 |
| Spread | standard deviation of the scores of five models |
| Prediction set | recorded flood, no recorded flood or undecided, at a 90% target |
| Area of Applicability | cells with predictor values that are similar to the training data, and cells outside |

## Tools

- **Inspect** compares the two maps at a clicked cell and lists the nine predictor values of the main map, including the height above nearest drainage (HAND).
- **Transect** plots both scores along a drawn line, at up to 400 points and at least 100 m apart. The chart can be saved as a CSV file.
- **Polygon** gives the mean and median score, the shares of the five classes and the uncertainty of both maps within a drawn area.

The app runs in a browser. It needs no installation, account or sign-in.

## Please read before use

- The score ranks places. It is not the probability of a flood in a year.
- Between places with similar access, a flood site scored above 68% of its matched places on average with the main map, 62% with the second map and 63% with HAND alone (50% by chance). The lead of the main map over HAND is uncertain. We recommend reading both maps together with HAND.
- Neither map replaces an engineering floodplain map. They give no flood depth, extent or return period.
- The predictor rasters are not distributed. Their values are shown for a clicked cell only.

## Files

| File | Content |
| --- | --- |
| [`app/app.js`](app/app.js) | source of the app (Earth Engine Code Editor JavaScript) |
| [`assets/`](assets) | logo and screenshot |
| [`CITATION.cff`](CITATION.cff) | citation of the software |

## How to cite

*The reference of the paper will be added here once it is published.* To cite the app, please use the "Cite this repository" button, which reads [`CITATION.cff`](CITATION.cff).

## License

[Creative Commons Attribution-NonCommercial 4.0 International](https://creativecommons.org/licenses/by-nc/4.0/) (see [`LICENSE`](LICENSE)). The basemaps in the app and in the screenshot belong to Google.
