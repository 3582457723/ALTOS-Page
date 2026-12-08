# ALTOS content localization

The previous UI dictionary is not a full website translation. The content engine now applies same-origin JSON dictionaries to actual body text, headings, FAQ, table cells, accessibility labels and newly generated comparison rows. Japanese remains the source of truth, and missing strings are explicitly counted instead of claiming full translation.

## Generate translations

1. Merge the implementation PR. The first merge of the workflow file to main automatically starts the full translation build. This launches 65 CPU-intensive locale jobs (at most 6 in parallel).
2. For updates, open GitHub Actions → **Build website translations** → **Run workflow** and choose a locale such as en, or all.
3. Successful jobs are bundled into **altos-translation-dictionaries**. The workflow attempts to push a separate translation review branch and create a pull request. If repository permissions prevent this, download the artifact and commit the JSON files under `docs/i18n/` manually. Failed jobs can be rerun. Each locale is independently loadable; visitors do not download a model.
4. Review the translations and merge the generated dictionary changes to publish them through the existing Pages setup.

Alternatively, install the Python dependencies listed in the workflow and run `python tools/build_translations.py --locale en` from the repository root. The `--extract-only` flag lists the source strings without loading the models.

The generator uses facebook/m2m100_418M (MIT) for supported languages and google/madlad400-3b-mt (Apache-2.0) for additional languages/regional variants. The model weights are downloaded for local inference on the build machine; page visitors' text, form inputs, cookies and personal information are not sent to an external translator. Existing curated entries are preserved. Numeric-value checks reject translations that change digit sequences; review all remaining text, product names, support dates and legal terminology before publication.

The initial en.json contains curated translations of major product pages, all 59 FAQ question/answer pairs, and all 87 comparison row labels, not the complete site. Chinese (simplified/traditional), Korean, French, German and Spanish contain initial translations of 13 key product sentences. Other language content files are not generated yet. Missing translations remain Japanese, with the language notice visible.
