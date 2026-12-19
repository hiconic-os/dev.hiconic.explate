# Explate webapp

The HTML playground offers two evaluation engines. **Server** uses the use case's registered Java template factory. **Browser** validates and evaluates with the sibling `platescript-js` package and the JSON example graph supplied by the catalog. The selected engine also handles the editor's debounced validation. Word preview always uses the server.

Browser evaluation currently covers modern PlateScript expressions, interpolation, script functions and control flow. Structural `%(...)` instructions, server registered experts, and output conversions without a TypeScript implementation return a local reason. Use Server for these templates. The editor's lexical tokenization, completion and hyperlink navigation still use the existing Explate catalog utilities so incomplete expressions remain navigable while typing.
