# Explate

Explate is a guide to modeled templates. A use case contributes a typed input,
available instructions and value descriptors, and an HTML example. The first
demo combines a short guide with a live view of the models and template experts
actually registered by the application. Registrable Markdown documentation is
planned for the next iteration.

The use case tab is the working surface: it keeps the input path while opening
type and function reference tabs, and it evaluates an editable HTML template
against a sample input. Source, generated HTML, and rendered HTML remain
separate views. HTML rendering must use a sandboxed iframe.

Artifacts are separated into a modeled API, an RX module API for the registry
contract, a service module, a webapp and its web module, and an independent demo
model/contribution. A contributor registers a use case through the RX contract;
modeled configuration can later feed the same registry without changing the
catalog API.

## Local demo

Build the artifacts with `hc install` in dependency order, ending with
`explate-demo-app`. Then run `explate-demo-app/dist/application/bin/run` and
open `http://localhost:8080/explate/`. The demo currently offers one sample
order with nested properties, line items, a custom greeting value descriptor,
and editable HTML evaluation. It uses no external services or database.
