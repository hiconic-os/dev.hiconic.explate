# Static Explate site

The checked-in `public-demo-cases.zip` contains only the cases selected in
`public-cases.json`. To refresh it, export all demo cases from the server-bound
Explate case library. Then, from `explate-webapp`, run:

```sh
npm run prepare:public-cases -- /path/to/explate-cases.zip
npm run package:static
```

The ready-to-publish site is `dist/static-site/`. Its root contains
`index.html`, CSS and JavaScript. `cases/index.json` lists the published cases;
`cases/<case-id>.zip` contains each case's models, definition, example input,
functions and resources. The catalog loads the small index first and downloads
one case archive when that case is opened. File upload remains available for
other case archives. The site needs only static HTTP hosting and no API.
The index carries each archive's SHA-256 revision. The browser requests the
archive with that revision in its URL, so a newly deployed index cannot be
paired with an older browser-cached ZIP. The archive's size is checked before
it is opened; on secure origins its digest is checked too.

`public-cases.json` is the explicit publication selection. Keep the source
archive current when publishing; the packaging command fails if a selected
case is missing. All selected case data and resources become publicly
downloadable. The `modern-language` case appears publicly as **PlateScript
introduction** and shares the order demo model with `sample-order`.

The `Publish Explate demo` workflow builds the app from a selected Git ref and
packages the checked-in public archive. Pull requests produce a downloadable
preview artifact. Once the workflow is on the default branch, configure the
repository's Pages source as GitHub Actions and run the workflow manually
against the intended branch to deploy `dist/static-site/`. The included
`.nojekyll` and relative asset URLs allow the site to live below a repository
path.

The browser evaluates HTML and HTML visual cases locally. Word evaluation and
server-only experts are unavailable in the static edition.
