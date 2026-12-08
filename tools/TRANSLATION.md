# ALTOS content localization

The previous UI dictionary is not a full website translation. The content engine now applies same-origin JSON dictionaries to actual body text, headings, FAQ, table cells, accessibility labels and newly generated comparison rows. Japanese remains the source of truth, and missing strings are explicitly counted instead of claiming full translation.

## Generate translations

1. Merge the implementation PR.
2. Open GitHub Actions → **Build website translations** → **Run workflow**. Choose a specific locale such as en, or all to generate all 65 non-Japanese locales. The latter launches many CPU-intensive jobs and can take considerable runner resources; run selected languages first if desired.
3. Download **altos-translation-dictionaries** from the run, review the machine translations, then commit the resulting JSON files under `docs/i18n/` through a pull request. Each locale is independently loadable. No model is downloaded to the visitor's browser.
4. Merge the reviewed dictionary changes to publish them through the existing Pages setup.

Alternatively, install the Python dependencies listed in the workflow and run `python tools/build_translations.py --locale en` from the repository root. The `--extract-only` flag lists the source strings without loading the models.

The generator uses facebook/m2m100_418M (MIT) for supported languages and google/madlad400-3b-mt (Apache-2.0) for additional languages/regional variants. The model weights are downloaded for local inference on the build machine; page visitors' text, form inputs, cookies and personal information are not sent to an external translator. Existing curated entries are preserved. Numeric-value checks reject translations that change digit sequences; review all remaining text, product names, support dates and legal terminology before publication.

The initial en.json contains curated translations of major product pages and selected labels/FAQ entries, not the complete site. Other language files are not generated yet. Missing translations remain Japanese, with the language notice visible.
